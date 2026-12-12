/**
 * The single entry point every surface uses (web API, CLI, MCP).
 *
 * `analyze()` prefers the TEE contract and falls back to the local engine
 * only when the enclave is not configured or refuses — and it always says
 * which one ran. Nothing in this product ever pretends a local run was a
 * confidential run.
 */

import { auditSummary, runAgent } from "./agent";
import type { AgentReport, Policy } from "./types";
import { TeeUnavailable, isConfigured, redactInTee, statsInTee, forgetInTee, type TeeRun } from "../t3n";

export type Runtime = "tee" | "local";
export type Mode = "auto" | "tee" | "local";

export interface Proof {
  runtime: Runtime;
  /** Why local ran, when it did. */
  fallback_reason?: string;
  tenant_did?: string;
  contract?: string;
  /** Log-safe summary — never contains a raw value. */
  audit: string;
  duration_ms: number;
  at: string;
}

export interface Analysis {
  report: AgentReport;
  proof: Proof;
}

export const TEE_MAX_CHARS = 60_000;

export async function analyze(text: string, policy: Policy = "standard", mode: Mode = "auto"): Promise<Analysis> {
  const started = Date.now();
  const at = new Date().toISOString();

  const mustUseTee = mode === "tee";
  const teeWanted = mode !== "local" && isConfigured();

  if (teeWanted && Array.from(text).length <= TEE_MAX_CHARS) {
    try {
      const run: TeeRun = await redactInTee(text, policy);
      return {
        report: withVerdictCopy(run.report),
        proof: {
          runtime: "tee",
          tenant_did: run.tenant_did,
          contract: run.contract,
          audit: auditSummary(run.report),
          duration_ms: Date.now() - started,
          at,
        },
      };
    } catch (err) {
      const reason = err instanceof TeeUnavailable ? err.reason : "invoke_failed";
      if (mustUseTee) throw err;
      const report = runAgent(text, { policy });
      return {
        report,
        proof: {
          runtime: "local",
          fallback_reason: reason,
          audit: auditSummary(report),
          duration_ms: Date.now() - started,
          at,
        },
      };
    }
  }

  const report = runAgent(text, { policy });
  return {
    report,
    proof: {
      runtime: "local",
      fallback_reason: mustUseTee
        ? "tee_not_configured"
        : text.length > TEE_MAX_CHARS
          ? "too_large_for_enclave"
          : teeWanted
            ? "not_attempted"
            : "tee_not_configured",
      audit: auditSummary(report),
      duration_ms: Date.now() - started,
      at,
    },
  };
}

/**
 * The contract returns status + score; the human sentence is composed here so
 * the copy lives in one place and the enclave stays language-agnostic.
 */
function withVerdictCopy(report: AgentReport): AgentReport {
  const v = report.verdict;
  if (v.headline && v.reason) return report;
  const copy =
    v.status === "safe"
      ? { headline: "그대로 공유해도 됩니다", reason: "탐지된 개인정보가 없습니다." }
      : v.status === "blocked"
        ? { headline: "공유하지 마세요", reason: "자동 마스킹이 끝까지 정리하지 못했습니다. 원본을 직접 확인하세요." }
        : v.score >= 40
          ? { headline: "가린 사본으로만 공유하세요", reason: "고유식별정보가 포함되어 있습니다. 원본은 외부 AI·메신저에 붙여넣지 마세요." }
          : { headline: "가린 사본을 쓰세요", reason: "연락처·식별 정보가 포함되어 있습니다. 아래 사본에는 남지 않습니다." };
  return { ...report, verdict: { ...v, ...copy } };
}

export async function enclaveStats(): Promise<{ runtime: Runtime; stats: Record<string, unknown> }> {
  if (!isConfigured()) return { runtime: "local", stats: {} };
  try {
    return { runtime: "tee", stats: await statsInTee() };
  } catch {
    return { runtime: "local", stats: {} };
  }
}

export async function eraseEnclaveStats(): Promise<{ ok: boolean; deleted: boolean }> {
  if (!isConfigured()) return { ok: false, deleted: false };
  try {
    return { ok: true, deleted: await forgetInTee() };
  } catch {
    return { ok: false, deleted: false };
  }
}
