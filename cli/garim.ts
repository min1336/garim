#!/usr/bin/env node
/**
 * garim — put a privacy gate in front of anything that sends text to an AI.
 *
 *   garim check ./docs/*.txt      CI gate: exit 1 when personal data is found
 *   garim redact memo.txt         write memo.masked.txt (masked inside the TEE)
 *   garim scan memo.txt           report only, no output file
 *   garim stats | forget          your enclave counters (right to erasure)
 *   garim doctor                  is the enclave reachable?
 *   garim serve                   MCP server over stdio
 */

import { readFile, writeFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { stdin as input } from "node:process";

import { analyze, enclaveStats, eraseEnclaveStats, TEE_MAX_CHARS } from "../src/lib/garim/engine";
import { CATEGORY_LABELS } from "../src/lib/garim/types";
import type { AgentReport, Policy } from "../src/lib/garim/types";
import { status as teeStatus } from "../src/lib/t3n";

const C = {
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  blue: "\x1b[34m",
  reset: "\x1b[0m",
};

function usage(): void {
  process.stdout.write(`garim — TEE 개인정보 가림막

  garim check  <file...>        개인정보가 있으면 종료코드 1 (CI 게이트)
  garim redact <file>           가린 사본을 <file>.masked<ext> 로 저장
  garim scan   <file|->         탐지 결과만 출력 (stdin 은 -)
  garim stats                   내 enclave 카운터
  garim forget                  내 카운터 삭제
  garim doctor                  T3N 연결 상태
  garim serve                   MCP 서버 (stdio)

옵션
  --policy strict|standard      strict: 주소 상세까지 제거 (기본 standard)
  --json                        기계가 읽는 JSON 출력
  --tee | --local               실행 위치 강제 (기본 auto: TEE 우선)
  --out <path>                  redact 출력 경로 지정
  --quiet                       사람용 요약 숨김
`);
}

interface Args {
  cmd: string;
  files: string[];
  policy: Policy;
  json: boolean;
  mode: "auto" | "tee" | "local";
  out?: string;
  quiet: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { cmd: "", files: [], policy: "standard", json: false, mode: "auto", quiet: false };
  const rest = [...argv];
  a.cmd = rest.shift() ?? "";
  while (rest.length) {
    const t = rest.shift()!;
    if (t === "--policy") {
      const v = rest.shift();
      a.policy = v === "strict" ? "strict" : "standard";
    } else if (t === "--json") a.json = true;
    else if (t === "--tee") a.mode = "tee";
    else if (t === "--local") a.mode = "local";
    else if (t === "--out") a.out = rest.shift();
    else if (t === "--quiet") a.quiet = true;
    else a.files.push(t);
  }
  return a;
}

async function readInput(path: string): Promise<string> {
  if (path === "-") {
    const chunks: Buffer[] = [];
    for await (const chunk of input) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString("utf8");
  }
  return readFile(path, "utf8");
}

function printReport(report: AgentReport, runtime: string, audit: string): void {
  const { verdict, scan } = report;
  const color = verdict.status === "safe" ? C.green : verdict.status === "blocked" ? C.red : C.yellow;
  process.stdout.write(`\n${color}${C.bold}${verdict.headline}${C.reset}  ${C.dim}(위험도 ${verdict.score}/100 · ${runtime})${C.reset}\n`);
  process.stdout.write(`${C.dim}${verdict.reason}${C.reset}\n\n`);
  if (scan.by_category.length === 0) {
    process.stdout.write(`${C.dim}탐지된 항목 없음${C.reset}\n`);
  } else {
    for (const c of scan.by_category) {
      process.stdout.write(`  ${C.bold}${CATEGORY_LABELS[c.category]}${C.reset} ${c.count}건\n`);
    }
    process.stdout.write(`\n${C.dim}마스킹 검증 ${report.redact.passes}회 · 잔여 ${report.redact.residual}건${C.reset}\n`);
  }
  process.stdout.write(`${C.blue}audit${C.reset} ${C.dim}${audit}${C.reset}\n`);
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.cmd || ["-h", "--help", "help"].includes(args.cmd)) {
    usage();
    return 0;
  }

  if (args.cmd === "doctor") {
    const st = await teeStatus();
    if (args.json) {
      process.stdout.write(JSON.stringify(st, null, 2) + "\n");
    } else {
      process.stdout.write(`T3N 환경: ${st.env}\n`);
      process.stdout.write(`설정됨: ${st.configured ? "예" : "아니오"}${st.reason ? ` (${st.reason})` : ""}\n`);
      if (st.tenant_did) process.stdout.write(`tenant DID: ${st.tenant_did}\n`);
      if (st.contract) process.stdout.write(`contract: ${st.contract}\n`);
      if (!st.configured) {
        process.stdout.write(`\n${C.dim}TEE 없이도 로컬 엔진으로 동작합니다. TEE를 쓰려면 T3N_API_KEY를 설정하세요.${C.reset}\n`);
      }
    }
    return 0;
  }

  if (args.cmd === "serve") {
    const { serve } = await import("../mcp/server");
    await serve();
    return 0;
  }

  if (args.cmd === "stats") {
    const { runtime, stats } = await enclaveStats();
    if (args.json) {
      process.stdout.write(JSON.stringify({ runtime, stats }, null, 2) + "\n");
      return 0;
    }
    if (runtime !== "tee") {
      process.stdout.write("TEE가 설정되지 않아 개인 카운터가 없습니다.\n");
      return 0;
    }
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return 0;
  }

  if (args.cmd === "forget") {
    const r = await eraseEnclaveStats();
    process.stdout.write(args.json ? JSON.stringify(r) + "\n" : r.ok ? `삭제됨: ${r.deleted}\n` : "TEE가 설정되지 않았습니다.\n");
    return r.ok ? 0 : 1;
  }

  if (!["check", "redact", "scan"].includes(args.cmd)) {
    process.stderr.write(`알 수 없는 명령: ${args.cmd}\n`);
    usage();
    return 2;
  }

  if (args.files.length === 0) {
    process.stderr.write("파일 경로가 필요합니다 (stdin 은 -).\n");
    return 2;
  }

  let worst = 0;
  for (const path of args.files) {
    let text: string;
    try {
      text = await readInput(path);
    } catch (err) {
      process.stderr.write(`${path}: ${(err as Error).message}\n`);
      worst = Math.max(worst, 2);
      continue;
    }
    if (Array.from(text).length > TEE_MAX_CHARS && args.mode === "tee") {
      process.stderr.write(`${path}: ${TEE_MAX_CHARS.toLocaleString()}자 초과 — TEE 한도입니다. --local 로 실행하세요.\n`);
      worst = Math.max(worst, 2);
      continue;
    }

    const { report, proof } = await analyze(text, args.policy, args.mode);
    const found = report.scan.findings.length > 0;

    if (args.json) {
      process.stdout.write(
        JSON.stringify(
          {
            file: path,
            runtime: proof.runtime,
            fallback_reason: proof.fallback_reason,
            audit: proof.audit,
            duration_ms: proof.duration_ms,
            tenant_did: proof.tenant_did,
            contract: proof.contract,
            verdict: report.verdict,
            categories: report.scan.by_category,
            masked_text: args.cmd === "scan" ? undefined : report.redact.masked_text,
          },
          null,
          2,
        ) + "\n",
      );
    } else if (!args.quiet) {
      process.stdout.write(`${C.bold}${path}${C.reset}`);
      printReport(report, proof.runtime, proof.audit);
    }

    if (args.cmd === "redact") {
      const ext = extname(path);
      const out = args.out ?? `${basename(path, ext)}.masked${ext || ".txt"}`;
      await writeFile(out, report.redact.masked_text, "utf8");
      if (!args.quiet && !args.json) process.stdout.write(`${C.green}saved${C.reset} ${out}\n`);
    }

    if (found) worst = Math.max(worst, 1);
  }

  return worst;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    process.stderr.write(`${(err as Error)?.message ?? err}\n`);
    process.exit(2);
  });
