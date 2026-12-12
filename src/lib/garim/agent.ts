/**
 * The Garim agent loop.
 *
 * A document comes in. The agent decides what kind of document it is, scans
 * it, masks it, then rescans its own output until nothing identifiable is
 * left. The report it returns is what the user sees and what the audit trail
 * records — it never contains a raw value.
 *
 * The same loop runs in two places:
 *  - `local`  : in the app process (preview mode, CLI without a T3N key)
 *  - `tee`    : inside the T3N TEE contract (see tee/contract/src/logic.rs)
 */

import type { AgentReport, DocKind, Finding, Policy, Verdict } from "./types";
import { CATEGORY_LABELS, RISK_WEIGHTS } from "./types";
import { applyMasks, scan } from "./scan";

const KIND_KEYWORDS: Array<[DocKind, string[]]> = [
  ["payroll", ["급여", "급여명세", "실수령", "4대보험", "소득세", "원천징수"]],
  ["contract", ["계약", "갑", "을", "계약서", "체결", "당사자", "조항"]],
  ["invoice", ["세금계산서", "공급가액", "부가세", "청구서", "결제금액", "입금"]],
  ["csv", ["고객명", "연락처", "주소", "이메일", "주문번호", "회원번호"]],
  ["message", ["카톡", "문자", "발신", "수신", "안내드립니다", "연락주세요"]],
  ["resume", ["이력서", "경력", "학력", "자격증", "지원동기"]],
];

export function classifyDoc(text: string): DocKind {
  const lower = text.toLowerCase();
  const commas = (text.match(/,/g) ?? []).length;
  let best: DocKind = "unknown";
  let bestScore = 0;
  for (const [kind, words] of KIND_KEYWORDS) {
    let s = 0;
    for (const w of words) if (lower.includes(w.toLowerCase())) s += 1;
    // A single comma-less sentence that happens to mention 연락처/주소 is not a
    // customer list. CSV needs actual columns.
    if (kind === "csv" && commas < 2) s = 0;
    if (s > bestScore) {
      bestScore = s;
      best = kind;
    }
  }
  if (bestScore >= 1) return best;
  const newlines = (text.match(/\n/g) ?? []).length;
  if (commas > newlines && newlines >= 1) return "csv";
  return "unknown";
}

const KIND_LABEL: Record<DocKind, string> = {
  contract: "계약서",
  payroll: "급여·정산 자료",
  invoice: "세금계산서·청구서",
  csv: "고객 목록(CSV)",
  message: "문자·메시지 내역",
  resume: "이력서",
  unknown: "일반 문서",
};

export interface RunOptions {
  policy?: Policy;
  /** Force a document kind (used by tests and the CLI --kind flag). */
  kind?: DocKind;
  /** Skip the self-verification loop (tests only). */
  maxPasses?: number;
}

function scoreOf(findings: Finding[]): number {
  let s = 0;
  for (const f of findings) s += RISK_WEIGHTS[f.category];
  return Math.min(100, s);
}

export function buildVerdict(score: number, findingCount: number, residual: number): Verdict {
  if (findingCount === 0) {
    return {
      status: "safe",
      headline: "그대로 공유해도 됩니다",
      reason: "탐지된 개인정보가 없습니다.",
      score: 0,
    };
  }
  if (residual > 0) {
    return {
      status: "blocked",
      headline: "공유하지 마세요",
      reason: "자동 마스킹이 끝까지 정리하지 못했습니다. 원본을 직접 확인하세요.",
      score,
    };
  }
  if (score >= 40) {
    return {
      status: "masked",
      headline: "가린 사본으로만 공유하세요",
      reason: "고유식별정보가 포함되어 있습니다. 원본은 외부 AI·메신저에 붙여넣지 마세요.",
      score,
    };
  }
  return {
    status: "masked",
    headline: "가린 사본을 쓰세요",
    reason: "연락처·식별 정보가 포함되어 있습니다. 아래 사본에는 남지 않습니다.",
    score,
  };
}

/** The full agent run: classify → scan → mask → verify → report. */
export function runAgent(text: string, opts: RunOptions = {}): AgentReport {
  const policy: Policy = opts.policy ?? "standard";
  const maxPasses = opts.maxPasses ?? 3;
  const steps: string[] = [];

  const doc_kind = opts.kind ?? classifyDoc(text);
  steps.push(`문서 분류: ${KIND_LABEL[doc_kind]}`);

  const first = scan(text, policy);
  steps.push(
    first.findings.length === 0
      ? "탐지: 개인정보 없음"
      : `탐지: ${first.findings.length}건 (${first.by_category.map((c) => `${CATEGORY_LABELS[c.category]} ${c.count}`).join(", ")})`,
  );

  let current = text;
  let findings = first.findings;
  let passes = 0;
  let residual = first.findings.length;

  while (passes < maxPasses) {
    passes += 1;
    current = applyMasks(current, findings);
    const re = scan(current, policy);
    residual = re.findings.length;
    findings = re.findings;
    if (residual === 0) break;
    // Escalate: mask whatever survived with a hard mask.
    findings = re.findings.map((f) => ({ ...f, masked: "*".repeat(Math.max(3, f.end - f.start)) }));
  }

  steps.push(
    residual === 0
      ? `마스킹 검증 통과 (${passes}회 검사 · 잔여 0건)`
      : `마스킹 검증 실패 (${passes}회 검사 · 잔여 ${residual}건)`,
  );

  const score = scoreOf(first.findings);
  const verdict = buildVerdict(score, first.findings.length, residual);
  steps.push(`판정: ${verdict.headline}`);

  return {
    doc_kind,
    policy,
    scan: first,
    redact: {
      ...first,
      findings: first.findings,
      masked_text: current,
      passes,
      residual,
      masked_chars: Array.from(current).length,
    },
    verdict,
    steps,
  };
}

/** A compact, log-safe summary — the only thing the agent is allowed to log. */
export function auditSummary(report: AgentReport): string {
  const cats = report.scan.by_category.map((c) => `${c.category}=${c.count}`).join(",");
  return `kind=${report.doc_kind} policy=${report.policy} findings=${report.scan.findings.length} residual=${report.redact.residual} passes=${report.redact.passes} score=${report.verdict.score} cats=[${cats}]`;
}
