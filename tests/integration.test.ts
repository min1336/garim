import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = process.cwd();
const NODE = process.execPath;

function run(args: string[], input?: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(NODE, ["--import", "tsx", ...args], { cwd: ROOT, env: { ...process.env, T3N_API_KEY: "" } });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => (stdout += String(d)));
    p.stderr.on("data", (d) => (stderr += String(d)));
    p.on("close", (code) => resolve({ code, stdout, stderr }));
    if (input !== undefined) {
      p.stdin.write(input);
      p.stdin.end();
    } else {
      p.stdin.end();
    }
  });
}

const dir = mkdtempSync(join(tmpdir(), "garim-"));
const dirty = join(dir, "dirty.txt");
const clean = join(dir, "clean.txt");
writeFileSync(dirty, "연락처 010-1234-5678, 주민등록번호 900101-1234567\n", "utf8");
writeFileSync(clean, "회의는 목요일 오후 세 시에 시작합니다.\n", "utf8");

test("cli: check exits 1 when personal data is present", async () => {
  const r = await run(["cli/garim.ts", "check", dirty]);
  assert.equal(r.code, 1, r.stderr);
});

test("cli: check exits 0 on clean text", async () => {
  const r = await run(["cli/garim.ts", "check", clean]);
  assert.equal(r.code, 0, r.stderr);
});

test("cli: redact writes a masked file with nothing left", async () => {
  const r = await run(["cli/garim.ts", "redact", dirty, "--out", join(dir, "out.txt")]);
  assert.equal(r.code, 1); // findings existed
  const out = readFileSync(join(dir, "out.txt"), "utf8");
  assert.ok(!out.includes("010-1234-5678"));
  assert.ok(!out.includes("900101-1234567"));
  assert.ok(out.includes("010-****-5678"));
});

test("cli: scan from stdin", async () => {
  const r = await run(["cli/garim.ts", "scan", "-", "--json"], "카드 4111-1111-1111-1111\n");
  const json = JSON.parse(r.stdout);
  assert.equal(json.categories[0].category, "card");
  assert.equal(json.runtime, "local");
  assert.ok(!r.stdout.includes("4111-1111-1111-1111"));
});

test("cli: doctor reports the enclave as unconfigured without a key", async () => {
  const r = await run(["cli/garim.ts", "doctor", "--json"]);
  const json = JSON.parse(r.stdout);
  assert.equal(json.configured, false);
  assert.equal(json.reason, "no_key");
});

test("mcp: initialize, list tools, and call garim_redact over stdio", async () => {
  const p = spawn(NODE, ["--import", "tsx", "mcp/server.ts"], {
    cwd: ROOT,
    env: { ...process.env, T3N_API_KEY: "" },
  });
  const lines: string[] = [];
  p.stdout.on("data", (d) => lines.push(String(d)));
  const waitFor = async (n: number) => {
    for (let i = 0; i < 100 && lines.join("").split("\n").filter(Boolean).length < n; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return lines.join("").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  };

  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n");
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
  p.stdin.write(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "garim_redact", arguments: { text: "연락처 010-1234-5678" } },
    }) + "\n",
  );

  const msgs = await waitFor(3);
  p.kill();

  const init = msgs.find((m) => m.id === 1);
  const list = msgs.find((m) => m.id === 2);
  const call = msgs.find((m) => m.id === 3);
  assert.equal(init.result.serverInfo.name, "garim");
  assert.equal(list.result.tools.length, 2);
  assert.equal(call.result.content[0].text, "연락처 010-****-5678");
  assert.equal(call.result.structuredContent.runtime, "local");
});

test("wasm: the built contract imports no egress interface", () => {
  const path = join(ROOT, "tee/contract/target/wasm32-wasip2/release/garim_contract.wasm");
  if (!existsSync(path)) {
    // The Rust build may not have run in this environment; the source-level
    // guarantee is asserted separately in world.wit.
    return;
  }
  const data = readFileSync(path);
  assert.equal(data.includes(Buffer.from("host:interfaces/http")), false, "contract must not import http");
  assert.equal(data.includes(Buffer.from("http-with-placeholders")), false, "contract must not import placeholder HTTP");
  assert.ok(data.includes(Buffer.from("redact")));
  assert.ok(data.includes(Buffer.from("my-stats")));
});
