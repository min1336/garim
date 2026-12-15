/**
 * Collect the on-chain / ledger evidence the grant judges ask for:
 * credit balance, usage, and the tamper-evident activity log of every
 * contract dispatch. Writes `evidence/activity.json` and prints a summary.
 *
 *   T3N_API_KEY=0x... npx tsx scripts/evidence.ts
 *
 * Every number here comes from the platform, not from us: the balance and
 * usage from the billing endpoint, the rows from the append-only ledger.
 */

import { mkdir, writeFile } from "node:fs/promises";

import { session, status } from "../src/lib/t3n";

type Row = Record<string, unknown>;

async function main(): Promise<void> {
  const st = await status();
  console.log(`tenant:   ${st.tenant_did}`);
  console.log(`contract: ${st.contract}`);
  if (!st.configured) {
    console.error(`연결 실패: ${st.reason}`);
    process.exit(2);
  }

  const { client } = await session();

  const safe = async (label: string, fn: () => Promise<unknown>) => {
    try {
      return await fn();
    } catch (err) {
      console.log(`${label}: (실패) ${String((err as Error)?.message ?? err).slice(0, 160)}`);
      return null;
    }
  };

  const balance = await safe("balance", () => client.getBalance());
  const usage = await safe("usage", () => client.getUsage());
  const orgUsage = await safe("orgUsage", () => client.getOrgUsageReport());

  // Page the ledger until next_seq is null — a short page does not mean the end.
  const entries: Row[] = [];
  let cursor: number | undefined;
  for (let guard = 0; guard < 50; guard++) {
    const page = (await client.getActivityLog({
      limit: 200,
      ...(cursor !== undefined && { before_seq: cursor }),
    })) as { entries?: Row[]; next_seq?: number | null };
    const rows = page?.entries ?? [];
    entries.push(...rows);
    if (page?.next_seq === null || page?.next_seq === undefined) break;
    cursor = page.next_seq;
    if (rows.length === 0 && guard > 2) break;
  }

  const byActor = new Map<string, number>();
  const byFunction = new Map<string, number>();
  const byOutcome = new Map<string, number>();
  const byContract = new Map<string, number>();
  for (const row of entries) {
    const actor = String(row.actor ?? "?");
    byActor.set(actor, (byActor.get(actor) ?? 0) + 1);
    byFunction.set(String(row.function ?? "?"), (byFunction.get(String(row.function ?? "?")) ?? 0) + 1);
    byOutcome.set(String(row.outcome ?? "?"), (byOutcome.get(String(row.outcome ?? "?")) ?? 0) + 1);
    byContract.set(String(row.contract ?? "?"), (byContract.get(String(row.contract ?? "?")) ?? 0) + 1);
  }

  const summary = {
    collected_at: new Date().toISOString(),
    environment: st.env,
    tenant_did: st.tenant_did,
    contract: st.contract,
    balance,
    usage,
    org_usage: orgUsage,
    ledger: {
      rows: entries.length,
      unique_actors: [...byActor.keys()],
      by_actor: Object.fromEntries(byActor),
      by_function: Object.fromEntries(byFunction),
      by_outcome: Object.fromEntries(byOutcome),
      by_contract: Object.fromEntries(byContract),
      newest: entries[0] ?? null,
      oldest: entries[entries.length - 1] ?? null,
    },
  };

  await mkdir("evidence", { recursive: true });
  await writeFile("evidence/activity.json", JSON.stringify({ summary, entries }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
}

main().catch((err) => {
  console.error(String((err as Error)?.message ?? err));
  process.exit(1);
});
