/**
 * MCP server (stdio) — the gate as a tool any agent can call.
 *
 *   { "mcpServers": { "garim": { "command": "npx", "args": ["tsx", "mcp/server.ts"] } } }
 *
 * Two tools:
 *   garim_scan   → categories and counts only. Use before deciding anything.
 *   garim_redact → the safe copy. Use before the text leaves the agent.
 *
 * With T3N_API_KEY set, both run inside the T3N TEE contract. Without it they
 * run locally and the response says so (`runtime: "local"`).
 */

import { createInterface } from "node:readline";

import { analyze } from "../src/lib/garim/engine";
import type { Policy } from "../src/lib/garim/types";

type JsonRpcId = string | number | null;

interface RpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: "garim_redact",
    description:
      "Mask Korean personal data (주민등록번호, card, account, phone, email, address, vehicle, passport, driver licence) and return the safe copy. Runs inside a Terminal 3 TEE contract when configured, so the raw text never reaches the agent's own infrastructure, logs, or an upstream model. Use this before any text containing customer data is written to a log, a prompt, or a third-party API.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The text to mask." },
        policy: { type: "string", enum: ["standard", "strict"], description: "strict also removes the district-level address." },
      },
      required: ["text"],
    },
  },
  {
    name: "garim_scan",
    description:
      "Detect Korean personal data and return categories, counts and a risk verdict WITHOUT returning the text. Cheap pre-check: call it first, and only call garim_redact when something was found.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The text to inspect." },
        policy: { type: "string", enum: ["standard", "strict"] },
      },
      required: ["text"],
    },
  },
];

function send(msg: unknown): void {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function reply(id: JsonRpcId, result: unknown): void {
  send({ jsonrpc: "2.0", id, result });
}

function fail(id: JsonRpcId, code: number, message: string): void {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

async function callTool(name: string, args: Record<string, unknown>) {
  const text = typeof args.text === "string" ? args.text : "";
  if (!text) throw new Error("`text` is required");
  const policy = (args.policy === "strict" ? "strict" : "standard") as Policy;
  const { report, proof } = await analyze(text, policy, "auto");

  if (name === "garim_scan") {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            runtime: proof.runtime,
            verdict: report.verdict.status,
            score: report.verdict.score,
            categories: report.scan.by_category,
            findings: report.scan.findings.length,
            audit: proof.audit,
          }),
        },
      ],
    };
  }

  return {
    content: [{ type: "text", text: report.redact.masked_text }],
    structuredContent: {
      runtime: proof.runtime,
      fallback_reason: proof.fallback_reason,
      tenant_did: proof.tenant_did,
      contract: proof.contract,
      verdict: report.verdict,
      categories: report.scan.by_category,
      residual: report.redact.residual,
      passes: report.redact.passes,
      audit: proof.audit,
    },
  };
}

export async function serve(): Promise<void> {
  const rl = createInterface({ input: process.stdin });
  process.stderr.write("garim MCP server ready (stdio)\n");

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let req: RpcRequest;
    try {
      req = JSON.parse(trimmed) as RpcRequest;
    } catch {
      fail(null, -32700, "parse error");
      continue;
    }
    if (req.id === undefined) continue; // notification

    try {
      switch (req.method) {
        case "initialize":
          reply(req.id, {
            protocolVersion: "2024-11-05",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "garim", version: "0.1.0" },
          });
          break;
        case "ping":
          reply(req.id, {});
          break;
        case "tools/list":
          reply(req.id, { tools: TOOLS });
          break;
        case "tools/call": {
          const params = req.params ?? {};
          const name = String(params.name ?? "");
          const args = (params.arguments ?? {}) as Record<string, unknown>;
          if (!TOOLS.some((t) => t.name === name)) {
            fail(req.id, -32602, `unknown tool: ${name}`);
            break;
          }
          reply(req.id, await callTool(name, args));
          break;
        }
        default:
          fail(req.id, -32601, `method not found: ${req.method}`);
      }
    } catch (err) {
      reply(req.id, {
        content: [{ type: "text", text: `garim error: ${(err as Error).message}` }],
        isError: true,
      });
    }
  }
}

// Allow `tsx mcp/server.ts` to run it directly.
if (process.argv[1] && /server\.(ts|js)$/.test(process.argv[1])) {
  serve().catch((err) => {
    process.stderr.write(String(err) + "\n");
    process.exit(1);
  });
}
