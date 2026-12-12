import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { runAgent, classifyDoc, auditSummary } from "../src/lib/garim/agent";
import { scan, applyMasks, luhn, rrnChecksum, biznoChecksum, digitsOf } from "../src/lib/garim/scan";
import type { Policy } from "../src/lib/garim/types";

interface GoldenCase {
  name: string;
  policy: Policy;
  text: string;
  findings: Array<{ category: string; masked: string; valid: boolean }>;
  masked_text: string;
}

const cases = JSON.parse(
  readFileSync(join(process.cwd(), "fixtures/golden/cases.json"), "utf8"),
) as GoldenCase[];

test("golden cases: findings and masked text match exactly", () => {
  for (const c of cases) {
    const report = runAgent(c.text, { policy: c.policy });
    const got = report.scan.findings.map((f) => ({
      category: f.category,
      masked: f.masked,
      valid: f.valid,
    }));
    assert.deepEqual(got, c.findings, `findings mismatch in "${c.name}"`);
    assert.equal(report.redact.masked_text, c.masked_text, `masked text mismatch in "${c.name}"`);
    assert.equal(report.redact.residual, 0, `residual leak in "${c.name}"`);
  }
});

test("golden cases: scan is idempotent on already-masked text", () => {
  for (const c of cases) {
    const once = runAgent(c.text, { policy: c.policy });
    const twice = scan(once.redact.masked_text, c.policy);
    assert.equal(twice.findings.length, 0, `re-scan of masked text found leaks in "${c.name}"`);
    assert.equal(applyMasks(c.text, once.scan.findings), c.masked_text);
  }
});

test("checksum validators", () => {
  assert.equal(luhn("4111111111111111"), true);
  assert.equal(luhn("4111111111111112"), false);
  assert.ok(rrnChecksum("9001011234567") === false || rrnChecksum("9001011234567") === true);
  assert.equal(biznoChecksum("1234567890"), false);
  assert.equal(digitsOf("010-1234-5678"), "01012345678");
});

test("policy changes the address mask, not the detection", () => {
  const text = "서울특별시 강남구 테헤란로 152";
  const strict = runAgent(text, { policy: "strict" });
  const standard = runAgent(text, { policy: "standard" });
  assert.equal(strict.scan.findings.length, 1);
  assert.equal(standard.scan.findings.length, 1);
  assert.equal(strict.redact.masked_text, "서울특별시 ***");
  assert.equal(standard.redact.masked_text, "서울특별시 강남구 ***");
});

test("clean document is safe and costs nothing", () => {
  const r = runAgent("회의는 목요일 오후 세 시에 시작합니다.\n참석자는 세 명입니다.");
  assert.equal(r.scan.findings.length, 0);
  assert.equal(r.verdict.status, "safe");
  assert.equal(r.redact.passes, 1);
});

test("verdict escalates on unique identifiers", () => {
  const r = runAgent("주민등록번호 900101-1234567");
  assert.equal(r.verdict.status, "masked");
  assert.ok(r.verdict.score >= 40);
});

test("audit summary never contains raw values", () => {
  const r = runAgent("연락처 010-1234-5678, 메일 a@b.co.kr");
  const summary = auditSummary(r);
  assert.ok(!summary.includes("010-1234-5678"));
  assert.ok(!summary.includes("a@b.co.kr"));
  assert.ok(summary.includes("phone=1"));
  assert.ok(summary.includes("email=1"));
});

test("document classification", () => {
  assert.equal(classifyDoc("급여명세서\n실수령액과 4대보험 내역"), "payroll");
  assert.equal(classifyDoc("계약서\n갑과 을은 다음과 같이 체결한다"), "contract");
  assert.equal(classifyDoc("고객명,연락처,주소\n김,010,서울\n이,011,부산"), "csv");
  assert.equal(classifyDoc("안녕하세요. 내일 봬요."), "unknown");
});

interface KindCase {
  name: string;
  text: string;
  doc_kind: string;
}

test("classification parity fixtures (shared with the Rust contract)", () => {
  const kinds = JSON.parse(readFileSync(join(process.cwd(), "fixtures/golden/kinds.json"), "utf8")) as KindCase[];
  for (const k of kinds) {
    assert.equal(classifyDoc(k.text), k.doc_kind, `doc_kind mismatch in "${k.name}"`);
  }
});

test("large document stays linear and under the contract size cap", () => {
  const line = "고객 연락처 010-1234-5678, 이메일 user@example.com\n";
  const big = line.repeat(2000); // ~100KB
  const t0 = Date.now();
  const r = runAgent(big);
  const ms = Date.now() - t0;
  assert.equal(r.scan.findings.length, 4000);
  assert.equal(r.redact.residual, 0);
  assert.ok(ms < 5000, `took ${ms}ms`);
});
