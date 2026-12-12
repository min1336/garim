"use client";

import { useEffect, useMemo, useState } from "react";

import { SAMPLES } from "@/lib/samples";
import { CATEGORY_LABELS, type Category } from "@/lib/garim/types";

interface CategoryCount {
  category: Category;
  count: number;
  weight: number;
}

interface Finding {
  category: Category;
  start: number;
  end: number;
  masked: string;
  valid: boolean;
  length: number;
}

interface ApiResult {
  proof: {
    runtime: "tee" | "local";
    fallback_reason?: string;
    tenant_did?: string;
    contract?: string;
    audit: string;
    duration_ms: number;
    at: string;
  };
  report: {
    doc_kind: string;
    policy: string;
    verdict: { status: "safe" | "masked" | "blocked"; headline: string; reason: string; score: number };
    scan: { chars: number; risk: string; by_category: CategoryCount[]; findings: Finding[] };
    redact: { masked_text: string; passes: number; residual: number; masked_chars: number };
    steps: string[];
  };
}

const FALLBACK_REASON: Record<string, string> = {
  no_key: "TEE 키가 없어 로컬 엔진으로 실행",
  tee_not_configured: "TEE 키가 없어 로컬 엔진으로 실행",
  no_credit: "T3N 크레딧이 없어 로컬 엔진으로 실행",
  contract_missing: "계약이 아직 등록되지 않아 로컬 엔진으로 실행",
  invoke_failed: "enclave 호출 실패로 로컬 엔진으로 실행",
  too_large_for_enclave: "문서가 enclave 한도를 넘어 로컬 엔진으로 실행",
};

export default function Playground() {
  const [text, setText] = useState(SAMPLES[0].text);
  const [policy, setPolicy] = useState<"standard" | "strict">("standard");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [enclave, setEnclave] = useState<{ configured: boolean; env: string } | null>(null);

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((s) => setEnclave({ configured: Boolean(s.configured), env: String(s.env ?? "") }))
      .catch(() => setEnclave(null));
  }, []);

  // First result on load, so the page is never empty.
  useEffect(() => {
    void run(SAMPLES[0].text, "standard");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(input: string, p: "standard" | "strict") {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/redact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: input, policy: p }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error === "too_large" ? "문서가 너무 큽니다. 12만 자 이하로 나눠 주세요." : "분석에 실패했습니다.");
        setResult(null);
      } else {
        setResult(json as ApiResult);
      }
    } catch {
      setError("네트워크 오류로 분석하지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  const runtime = result?.proof.runtime;
  const masked = result?.report.redact.masked_text ?? "";
  const verdict = result?.report.verdict;
  const cats = result?.report.scan.by_category ?? [];

  const saved = useMemo(() => {
    if (!verdict || verdict.status === "safe") return 0;
    return result?.report.scan.findings.length ?? 0;
  }, [result, verdict]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(masked);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard can be blocked; the user can still select the text */
    }
  }

  function download() {
    const blob = new Blob([masked], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "garim-masked.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="playground">
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">원본 — 여기에 붙여넣기</span>
          <span className="samples">
            {SAMPLES.map((s) => (
              <button
                key={s.id}
                className="chip"
                onClick={() => {
                  setText(s.text);
                  void run(s.text, policy);
                }}
              >
                {s.label}
              </button>
            ))}
          </span>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="검사할 원문" />
        <div className="controls">
          <div className="segmented" role="group" aria-label="마스킹 정책">
            <button data-on={policy === "standard"} onClick={() => setPolicy("standard")}>
              표준
            </button>
            <button data-on={policy === "strict"} onClick={() => setPolicy("strict")}>
              강화 (주소 상세까지)
            </button>
          </div>
          <button className="primary" disabled={loading || !text.trim()} onClick={() => void run(text, policy)}>
            {loading ? (
              <>
                <span className="spin" />
                enclave에서 가리는 중
              </>
            ) : (
              "검사하고 가리기"
            )}
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">결과 — 공유해도 되는 사본</span>
          <span style={{ display: "flex", gap: 6 }}>
            <button className="ghost" onClick={() => void copy()} disabled={!masked}>
              {copied ? "복사됨" : "복사"}
            </button>
            <button className="ghost" onClick={download} disabled={!masked}>
              .txt 저장
            </button>
          </span>
        </div>

        {error && <div className="verdict" data-status="blocked"><h3>분석 실패</h3><p>{error}</p></div>}

        {verdict && (
          <>
            <div className="verdict" data-status={verdict.status}>
              <div>
                <h3>{verdict.headline}</h3>
                <p>{verdict.reason}</p>
              </div>
              <span className="score">위험도 {verdict.score}</span>
            </div>

            {cats.length > 0 && (
              <div className="cats">
                {cats.map((c) => (
                  <span className="cat" key={c.category}>
                    {CATEGORY_LABELS[c.category] ?? c.category} <b>{c.count}</b>
                  </span>
                ))}
              </div>
            )}

            <pre aria-label="가린 사본">{masked}</pre>

            <div className="proof">
              <span className="badge" data-rt={runtime}>
                {runtime === "tee" ? "TEE enclave 실행" : "로컬 엔진 실행"}
              </span>
              {runtime === "local" && result?.proof.fallback_reason && (
                <span>{FALLBACK_REASON[result.proof.fallback_reason] ?? result.proof.fallback_reason}</span>
              )}
              {result?.proof.contract && <span>{result.proof.contract}</span>}
              {result?.proof.tenant_did && <span>{result.proof.tenant_did.slice(0, 18)}…</span>}
              <span>{result?.proof.duration_ms}ms</span>
              <span>마스킹 검증 {result?.report.redact.passes}회 · 잔여 {result?.report.redact.residual}건</span>
              {saved > 0 && <span>{saved}개 항목 제거</span>}
            </div>
          </>
        )}

        {!verdict && !error && (
          <pre style={{ color: "var(--ink-3)" }}>
            {enclave?.configured
              ? "TEE enclave에 연결되어 있습니다. 원문을 붙여넣고 실행하세요."
              : "로컬 엔진으로 실행됩니다. 원문은 이 서버 밖으로 나가지 않지만, enclave 격리는 아닙니다."}
          </pre>
        )}
      </div>
    </div>
  );
}
