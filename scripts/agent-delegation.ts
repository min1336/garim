/**
 * Prove the multi-DID shape the platform is built for: a data owner's tenant DID
 * authorises a separate agent DID for one contract, and the agent then invokes
 * that contract as itself (ledger rows: actor = agent, on_behalf_of = owner).
 *
 *   T3N_API_KEY=0x...        # the owner (tenant) key
 *   T3N_AGENT_KEY=0x...      # the agent's own key — claimed separately, its own DID
 *   npx tsx scripts/agent-delegation.ts [--revoke]
 *
 * Sandbox/testnet only. Nothing here is a production key path.
 */

import {
  NODE_URLS,
  T3nClient,
  TenantClient,
  createEthAuthInput,
  eth_get_address,
  loadWasmComponent,
  metamask_sign,
  resolveTrustAnchor,
  setEnvironment,
  withContractVersion,
} from "@terminal3/t3n-sdk";

import { SAMPLES } from "../src/lib/samples";
import { contractName, isConfigured } from "../src/lib/t3n";

type Env = "sandbox" | "testnet" | "production";

async function connectWith(key: string, label: string) {
  const env = ((process.env.T3N_ENV ?? "testnet").toLowerCase() === "production" ? "production" : "testnet") as Env;
  setEnvironment(env);
  const wasmComponent = await loadWasmComponent();
  const address = eth_get_address(key);
  const client = new T3nClient({
    trustAnchor: await resolveTrustAnchor(env),
    wasmComponent,
    handlers: { EthSign: metamask_sign(address, undefined, key) },
  });
  await client.handshake();
  const did = await client.authenticate(createEthAuthInput(address));
  const tenant = new TenantClient({ t3n: client, tenantDid: did.value, environment: env, baseUrl: NODE_URLS[env] });
  console.log(`${label}: ${did.value}`);
  return { client, tenant, did: did.value };
}

async function main(): Promise<void> {
  if (!isConfigured()) {
    console.error("T3N_API_KEY (owner) is required");
    process.exit(2);
  }
  const agentKey = process.env.T3N_AGENT_KEY;
  if (!agentKey || !agentKey.startsWith("0x")) {
    console.error("T3N_AGENT_KEY (the agent's own key) is required");
    process.exit(2);
  }

  const owner = await connectWith(process.env.T3N_API_KEY!, "owner");
  const agent = await connectWith(agentKey, "agent ");
  const contract = contractName(owner.did);
  console.log(`contract: ${contract}`);

  const revoke = process.argv.includes("--revoke");
  if (revoke) {
    const current = await owner.client.getMemberDelegation();
    console.log(`existing grants: ${JSON.stringify(current.grants ?? [])}`);
    await owner.tenant.revokeMemberDelegation(agent.did).catch(async (err: unknown) => {
      console.log(`tenant.revoke failed (${String((err as Error)?.message ?? err)}), trying client-level`);
      await owner.client.revokeMemberDelegationForOrg(owner.did);
    });
    console.log("revoked");
    return;
  }

  // 1. The owner authorises the agent, scoped to this one contract.
  const granted = await owner.client.updateMemberDelegation({
    grantee: agent.did,
    contract_id: contract,
    function: "*",
    scopes: [],
    allowed_hosts: [],
  });
  console.log(`grant written (preserved rows: ${granted.preservedRows.length})`);

  // 2. The agent calls the contract as itself.
  const text = SAMPLES[0].text;
  const version = await withContractVersion(NODE_URLS["testnet"], contract, async (v) => v);
  const raw = await agent.client.executeAndDecode({
    contract_id: contract,
    contract_version: version,
    function_name: "redact",
    input: { text, policy: "standard" },
  });
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  const report = (parsed as { report?: { verdict?: { status?: string; score?: number }; scan?: { by_category?: unknown }; redact?: { residual?: number; masked_text?: string } } }).report;
  if (!report?.redact?.masked_text) {
    console.error("agent call returned no report:", JSON.stringify(parsed).slice(0, 400));
    process.exit(1);
  }
  console.log("agent run OK");
  console.log(`  verdict:  ${report.verdict?.status} ${report.verdict?.score}`);
  console.log(`  residual: ${report.redact.residual}`);
  console.log(`  masked:   ${report.redact.masked_text.split("\n")[0].slice(0, 60)}…`);
  console.log("\nthe ledger now carries two DIDs — run `npx tsx scripts/evidence.ts` to see actor/on_behalf_of.");
}

main().catch((err) => {
  console.error(String((err as Error)?.message ?? err));
  process.exit(1);
});
