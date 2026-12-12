/**
 * Live proof: run one document through the enclave and print what came back.
 *
 *   T3N_API_KEY=0x... npx tsx scripts/smoke.ts
 */

import { analyze } from "../src/lib/garim/engine";
import { SAMPLES } from "../src/lib/samples";
import { status } from "../src/lib/t3n";

async function main(): Promise<void> {
  if (process.env.T3N_API_KEY && !process.env.T3N_API_KEY.startsWith("0x")) {
    throw new Error("T3N_API_KEY must be a 0x-prefixed key (in bash: export T3N_API_KEY=0x...)");
  }

  const st = await status();
  console.log("enclave:", st.configured ? `connected · ${st.env} · ${st.tenant_did}` : `unavailable (${st.reason})`);
  if (!st.configured) {
    console.error("T3N_API_KEY 를 설정해야 실제 enclave 호출을 검증할 수 있습니다.");
    process.exit(2);
  }

  for (const sample of SAMPLES) {
    const { report, proof } = await analyze(sample.text, "standard", "tee");
    console.log("\n---", sample.label, "---");
    console.log("runtime:", proof.runtime, `(${proof.duration_ms}ms)`);
    console.log("verdict:", report.verdict.status, report.verdict.score);
    console.log("categories:", report.scan.by_category.map((c) => `${c.category}=${c.count}`).join(", ") || "none");
    console.log("passes:", report.redact.passes, "residual:", report.redact.residual);
    console.log("audit:", proof.audit);
    console.log("masked:\n" + report.redact.masked_text.split("\n").slice(0, 6).join("\n"));
    if (proof.runtime !== "tee") {
      throw new Error("enclave was expected but the local engine ran — check T3N_API_KEY / credits");
    }
  }

  console.log("\nOK: all samples ran inside the TEE contract.");
}

main().catch((err) => {
  console.error(String((err as Error)?.message ?? err));
  process.exit(1);
});
