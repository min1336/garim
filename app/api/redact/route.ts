import type { NextRequest } from "next/server";

import { analyze, TEE_MAX_CHARS } from "@/lib/garim/engine";
import type { Policy } from "@/lib/garim/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const HARD_LIMIT = 120_000;

/**
 * A tiny in-process limiter. This is a public demo endpoint that spends real
 * T3N credits, so it must not be free to hammer. Per-instance only — good
 * enough for a demo, replaced by an edge limiter in a paid deployment.
 */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const hits = new Map<string, number[]>();

function limited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5_000) hits.clear();
  return false;
}

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

export async function POST(req: NextRequest) {
  if (limited(clientKey(req))) {
    return Response.json({ error: "rate_limited", retry_after_seconds: 60 }, { status: 429 });
  }

  let body: { text?: unknown; policy?: unknown };
  try {
    body = (await req.json()) as { text?: unknown; policy?: unknown };
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text : "";
  const policy: Policy = body.policy === "strict" ? "strict" : "standard";

  if (!text.trim()) return Response.json({ error: "empty_text" }, { status: 400 });
  if (Array.from(text).length > HARD_LIMIT) {
    return Response.json({ error: "too_large", limit: HARD_LIMIT, tee_limit: TEE_MAX_CHARS }, { status: 413 });
  }

  try {
    const { report, proof } = await analyze(text, policy, "auto");
    return Response.json({
      proof,
      report: {
        doc_kind: report.doc_kind,
        policy: report.policy,
        verdict: report.verdict,
        scan: {
          chars: report.scan.chars,
          risk: report.scan.risk,
          by_category: report.scan.by_category,
          findings: report.scan.findings,
        },
        redact: {
          masked_text: report.redact.masked_text,
          passes: report.redact.passes,
          residual: report.redact.residual,
          masked_chars: report.redact.masked_chars,
        },
        steps: report.steps,
      },
    });
  } catch (err) {
    return Response.json({ error: "analysis_failed", detail: String((err as Error)?.message ?? err) }, { status: 502 });
  }
}
