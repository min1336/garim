/**
 * T3N (Terminal 3 Network) integration — the only file that talks to the
 * platform. Everything the UI and the CLI need is behind these functions, so
 * the rest of the codebase works the same whether the enclave is reachable or
 * not (see `src/lib/garim/engine.ts`).
 *
 * The contract is registered under the tenant-local tail `garim`
 * (`z:<tenant-tid>:garim`) and is invoked with a real SemVer resolved at call
 * time — never `"latest"`, which the node cannot parse.
 */

import {
  NODE_URLS,
  T3nClient,
  TenantClient,
  createEthAuthInput,
  eth_get_address,
  getContractVersion,
  loadWasmComponent,
  metamask_sign,
  resolveTrustAnchor,
  setEnvironment,
  withContractVersion,
} from "@terminal3/t3n-sdk";

import type { AgentReport, Policy } from "./garim/types";

export type TeeEnv = "sandbox" | "testnet" | "production";

export interface TeeStatus {
  configured: boolean;
  reason?: string;
  env: TeeEnv;
  tenant_did?: string;
  contract?: string;
  client?: string;
}

export class TeeUnavailable extends Error {
  readonly reason: string;
  constructor(reason: string, message?: string) {
    super(message ?? reason);
    this.reason = reason;
    this.name = "TeeUnavailable";
  }
}

/** The tenant-local tail of our contract. */
export const CONTRACT_TAIL = "garim";

function env(): TeeEnv {
  const raw = (process.env.T3N_ENV ?? "testnet").toLowerCase();
  if (raw === "production" || raw === "mainnet") return "production";
  if (raw === "sandbox") return "sandbox";
  return "testnet";
}

export function contractName(tenantDid: string): string {
  return `z:${tenantDid.replace(/^did:t3n:/, "")}:${CONTRACT_TAIL}`;
}

export function isConfigured(): boolean {
  return Boolean(process.env.T3N_API_KEY && process.env.T3N_API_KEY.startsWith("0x"));
}

interface Conn {
  client: T3nClient;
  tenant: TenantClient;
  tenantDid: string;
  contract: string;
}

let connecting: Promise<Conn> | null = null;

async function connect(): Promise<Conn> {
  if (connecting) return connecting;
  connecting = (async () => {
    const key = process.env.T3N_API_KEY;
    if (!key) throw new TeeUnavailable("no_key", "T3N_API_KEY is not set");
    if (!key.startsWith("0x")) throw new TeeUnavailable("bad_key", "T3N_API_KEY must be a 0x-prefixed key");

    const e = env();
    setEnvironment(e);
    let wasmComponent;
    try {
      wasmComponent = await loadWasmComponent();
    } catch (err) {
      throw new TeeUnavailable("wasm_load_failed", String((err as Error).message));
    }
    const address = eth_get_address(key);
    const client = new T3nClient({
      trustAnchor: await resolveTrustAnchor(e),
      wasmComponent,
      handlers: { EthSign: metamask_sign(address, undefined, key) },
    });
    await client.handshake();
    const did = await client.authenticate(createEthAuthInput(address));
    // `baseUrl` is required by every control-plane call (maps, contracts, me).
    // Without it the SDK refuses with "requires config field(s): baseUrl".
    const tenant = new TenantClient({ t3n: client, tenantDid: did.value, environment: e, baseUrl: NODE_URLS[e] });
    return { client, tenant, tenantDid: did.value, contract: contractName(did.value) };
  })().catch((err) => {
    connecting = null;
    if (err instanceof TeeUnavailable) throw err;
    throw new TeeUnavailable("connect_failed", String((err as Error)?.message ?? err));
  });
  return connecting;
}

/** Node URLs, exposed so scripts can resolve the current contract version. */
export function nodeUrl(): string {
  const e = env();
  const urls = NODE_URLS as unknown as Record<string, string>;
  return urls[e];
}

/** Session handle for scripts that need the raw SDK client (evidence, balances). */
export async function session(): Promise<{ client: T3nClient; tenant: TenantClient; tenantDid: string; contract: string }> {
  return connect();
}

export async function status(): Promise<TeeStatus> {
  if (!isConfigured()) return { configured: false, reason: "no_key", env: env() };
  try {
    const c = await connect();
    return { configured: true, env: env(), tenant_did: c.tenantDid, contract: c.contract, client: c.client.constructor.name };
  } catch (err) {
    return {
      configured: false,
      reason: err instanceof TeeUnavailable ? err.reason : "connect_failed",
      env: env(),
    };
  }
}

/**
 * Contract responses come back either as the JSON value, a JSON string, or a
 * wrapper with the string under `result` / `response` / `data` depending on the
 * node build. Unwrap tolerantly — the shape is the node's, not ours.
 */
function unwrap<T>(raw: unknown): T {
  let v: unknown = raw;
  for (let i = 0; i < 4; i++) {
    if (typeof v === "string") {
      try {
        v = JSON.parse(v);
        continue;
      } catch {
        break;
      }
    }
    if (v && typeof v === "object") {
      const obj = v as Record<string, unknown>;
      if ("report" in obj || "scan" in obj || "stats" in obj || "ok" in obj) return v as T;
      const next = obj.result ?? obj.response ?? obj.data ?? obj.value;
      if (next !== undefined) {
        v = next;
        continue;
      }
    }
    break;
  }
  return v as T;
}

async function callContract<T>(functionName: string, input: unknown): Promise<T> {
  const c = await connect();
  try {
    const res = await withContractVersion(nodeUrl(), c.contract, async (version) =>
      c.client.executeAndDecode({
        contract_id: c.contract,
        contract_version: version,
        function_name: functionName,
        input,
      }),
    );
    const value = unwrap<{ ok?: boolean; report?: AgentReport; scan?: unknown; stats?: unknown }>(res);
    if (value && typeof value === "object" && "ok" in value && value.ok === false) {
      throw new TeeUnavailable("contract_refused", JSON.stringify(value).slice(0, 400));
    }
    return value as T;
  } catch (err) {
    const msg = String((err as Error)?.message ?? err);
    if (/InsufficientCredit|out of credit/i.test(msg)) throw new TeeUnavailable("no_credit", msg);
    if (/not found|unknown contract|ContractVersion/i.test(msg)) throw new TeeUnavailable("contract_missing", msg);
    if (err instanceof TeeUnavailable) throw err;
    throw new TeeUnavailable("invoke_failed", msg);
  }
}

export interface TeeRun {
  report: AgentReport;
  tenant_did: string;
  contract: string;
}

/** Run the full agent loop inside the enclave. */
export async function redactInTee(text: string, policy: Policy): Promise<TeeRun> {
  const c = await connect();
  const res = await callContract<{ report: AgentReport }>("redact", { text, policy });
  if (!res?.report?.redact?.masked_text) {
    throw new TeeUnavailable("bad_response", "contract returned no masked_text");
  }
  return { report: res.report, tenant_did: c.tenantDid, contract: c.contract };
}

export async function statsInTee(): Promise<Record<string, unknown>> {
  const res = await callContract<{ stats: Record<string, unknown> }>("my-stats", {});
  return res?.stats ?? {};
}

export async function forgetInTee(): Promise<boolean> {
  const res = await callContract<{ deleted: boolean }>("forget", {});
  return Boolean(res?.deleted);
}

/** Registration helper used by scripts/bootstrap.ts. */
export async function registerContract(wasm: Uint8Array, version: string): Promise<{ contractId?: number; contract: string; created: boolean }> {
  const c = await connect();
  try {
    const result = await c.tenant.contracts.register({ tail: CONTRACT_TAIL, version, wasm });
    return { contractId: result.contract_id, contract: c.contract, created: true };
  } catch (err) {
    if (/not higher than current version|already registered/i.test(String((err as Error).message))) {
      return { contract: c.contract, created: false };
    }
    throw err;
  }
}

export async function ensureStatsMap(contractId: number): Promise<"created" | "updated"> {
  const c = await connect();
  const acl = { writers: { only: [contractId] }, readers: { only: [contractId] } };
  try {
    await c.tenant.maps.create({ tail: "garim_stats", visibility: "private", ...acl });
    return "created";
  } catch (err) {
    if (!/already.?exists/i.test(String((err as Error).message))) throw err;
    await c.tenant.maps.update("garim_stats", acl);
    return "updated";
  }
}

export async function currentVersion(contract: string): Promise<string> {
  return getContractVersion(nodeUrl(), contract);
}
