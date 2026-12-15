/**
 * One-time setup: register the WASM contract under your tenant and create the
 * KV map it writes its counters into.
 *
 *   T3N_API_KEY=0x... npx tsx scripts/bootstrap.ts [--version 0.1.0]
 *
 * Safe to re-run: an already-registered version is reported, and the map ACL is
 * moved to the newest contract id.
 */

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { CONTRACT_TAIL, currentVersion, ensureStatsMap, isConfigured, registerContract, status } from "../src/lib/t3n";

const WASM_CANDIDATES = [
  "tee/contract/dist/garim_contract.wasm",
  "tee/contract/target/wasm32-wasip2/release/garim_contract.wasm",
  "../tee/contract/target/wasm32-wasip2/release/garim_contract.wasm",
];

async function wasmPath(): Promise<string> {
  for (const rel of WASM_CANDIDATES) {
    const p = join(process.cwd(), rel);
    if (existsSync(p)) return p;
  }
  throw new Error(
    "빌드된 WASM을 찾지 못했습니다. 먼저 `bash scripts/build-contract.sh` 를 실행하세요.",
  );
}

async function main(): Promise<void> {
  if (!isConfigured()) {
    console.error("T3N_API_KEY 가 없습니다. https://www.terminal3.io/claim-page 에서 발급하세요.");
    process.exit(2);
  }

  const versionArg = process.argv.indexOf("--version");
  const version = versionArg > -1 ? process.argv[versionArg + 1] : "0.1.0";

  const st = await status();
  console.log(`tenant:   ${st.tenant_did ?? "(연결 실패)"}`);
  console.log(`contract: ${st.contract}`);
  if (!st.configured) {
    console.error(`연결 실패: ${st.reason}`);
    process.exit(2);
  }

  const path = await wasmPath();
  const wasm = new Uint8Array(await readFile(path));
  console.log(`wasm:     ${path} (${(wasm.byteLength / 1024).toFixed(0)} KiB)`);

  const reg = await registerContract(wasm, version);
  if (reg.created) {
    console.log(`registered ${version} → contract_id ${reg.contractId}`);
  } else {
    console.log(`${version} 은(는) 이미 등록되어 있습니다. 새 빌드는 --version 을 올려 주세요.`);
  }

  // The map ACL needs a contract id. If this run did not register, we cannot
  // learn the id afterwards (the node exposes no lookup), so we only update the
  // map when we just registered.
  if (reg.contractId !== undefined) {
    const r = await ensureStatsMap(reg.contractId);
    console.log(`map ${CONTRACT_TAIL === "garim" ? "garim_stats" : CONTRACT_TAIL}: ${r}`);
  } else {
    console.log("map: 기존 등록을 유지합니다 (ACL 변경 없음).");
  }

  console.log(`current version: ${await currentVersion(st.contract!)}`);
  console.log("\n다음:  npx tsx scripts/smoke.ts");
}

main().catch((err) => {
  console.error(String((err as Error)?.message ?? err));
  process.exit(1);
});
