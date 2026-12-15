/**
 * Attach Garim to *your* DID in one command — no Rust, no build step.
 *
 *   T3N_API_KEY=0x... npx tsx scripts/attach.ts
 *
 * What it does, and why each step is there:
 *   1. authenticates with your key and prints the DID you are (did:t3n:…)
 *   2. registers the prebuilt contract under `z:<your-tid>:garim`, so the
 *      contract — and the credits it consumes — are yours, not the author's
 *   3. runs one real document through the enclave and refuses to pass if the
 *      run fell back to the local engine
 *
 * Every developer who runs this becomes a distinct DID with distinct usage in
 * the tenant ledger. That is the adoption unit the platform measures.
 */

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { analyze } from "../src/lib/garim/engine";
import { SAMPLES } from "../src/lib/samples";
import { currentVersion, ensureStatsMap, registerContract, session, status } from "../src/lib/t3n";

const WASM_CANDIDATES = [
  "tee/contract/dist/garim_contract.wasm",
  "tee/contract/target/wasm32-wasip2/release/garim_contract.wasm",
];

async function wasmPath(): Promise<string> {
  for (const rel of WASM_CANDIDATES) {
    const p = join(process.cwd(), rel);
    if (existsSync(p)) return p;
  }
  throw new Error("prebuilt wasm not found — run `bash scripts/build-contract.sh` first");
}

async function main(): Promise<void> {
  const st = await status();
  if (!st.configured) {
    console.error(`no usable T3N_API_KEY (${st.reason}). Claim one at https://www.terminal3.io/claim-page`);
    process.exit(2);
  }
  console.log(`you are:  ${st.tenant_did}`);
  console.log(`contract: ${st.contract}`);

  const { tenantDid } = await session();
  const path = await wasmPath();
  const wasm = new Uint8Array(await readFile(path));
  console.log(`wasm:     ${path} (${(wasm.byteLength / 1024).toFixed(0)} KiB)`);

  const versionArg = process.argv.indexOf("--version");
  const version = versionArg > -1 ? process.argv[versionArg + 1] : "0.1.0";
  const reg = await registerContract(wasm, version);
  if (reg.created) {
    console.log(`registered ${version} → contract_id ${reg.contractId}`);
    console.log(`map garim_stats: ${await ensureStatsMap(reg.contractId)}`);
  } else {
    console.log(`${version} is already registered under ${tenantDid} (contract_id ${reg.contractId ?? "unchanged"})`);
    if (reg.contractId !== undefined) console.log(`map garim_stats: ${await ensureStatsMap(reg.contractId)}`);
  }
  console.log(`current version: ${await currentVersion(st.contract!)}`);

  const sample = SAMPLES[0];
  const { report, proof } = await analyze(sample.text, "standard", "tee");
  console.log("\nenclave run");
  console.log(`  runtime:  ${proof.runtime} (${proof.duration_ms}ms)`);
  console.log(`  verdict:  ${report.verdict.status} ${report.verdict.score}`);
  console.log(`  cats:     ${report.scan.by_category.map((c) => `${c.category}=${c.count}`).join(", ") || "none"}`);
  console.log(`  residual: ${report.redact.residual}, passes ${report.redact.passes}`);
  console.log(`  audit:    ${proof.audit}`);

  if (proof.runtime !== "tee") {
    console.error("\nFAILED: the run did not happen inside the enclave (local fallback).");
    process.exit(1);
  }

  console.log(`\nOK — ${tenantDid} now consumes credits on ${st.contract}.`);
  console.log("next: npx tsx scripts/evidence.ts   # your own ledger rows");
}

main().catch((err) => {
  console.error(String((err as Error)?.message ?? err));
  process.exit(1);
});
