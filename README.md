# 가림 · Garim

**A privacy gate that runs inside a Terminal 3 TEE contract — the last thing that touches your text before an AI does.**

Korean personal data (주민등록번호, card numbers, bank accounts, phone numbers, addresses, plate numbers) gets detected and masked inside the enclave, and only the safe copy comes back. The raw text has no code path out of the contract: the WASM world it is built against imports `tenant-context`, `logging` and `kv-store` — and no HTTP interface at all.

```
원문  →  [ TEE contract: detect → mask → re-scan → verify ]  →  가린 사본 + 건수 + 감사 기록
```

Live demo: **https://garim-theta.vercel.app**

---

## Why this exists

Every team that puts customer data into an LLM today makes the same bet: *"trust our pipeline."* In Korea that bet has a price tag attached — 개인정보보호법 treats 주민등록번호/여권번호/운전면허번호 as 고유식별정보 that need a separate legal basis, and most companies' answer is a policy document telling employees not to paste customer data into ChatGPT.

Policies fail at 5pm on a Friday. A gate that runs where the data already is, and that **cannot** send the data anywhere, does not.

Garim is deliberately not another chatbot wrapper. It is the small, boring, always-on step that has to happen before the interesting part:

| Surface | Who uses it | What it gives them |
| --- | --- | --- |
| Web playground | anyone with a document | paste, get a shareable copy + a real audit line |
| CLI | developers, CI | `garim check` fails the build when PII is committed |
| MCP server | AI agents | `garim_redact` as a tool, before the text leaves the agent |

---

## The agent loop

Not a regex pass. Three steps, and the third one is what makes the output trustworthy:

1. **Detect** — a hand-written tokenizer and matchers, with structural validation: RRN checksum, business-number checksum, Luhn for cards, birth-date ranges. No regex engine, so the TypeScript engine and the Rust contract produce *identical* results.
2. **Mask** — per-category policy that keeps only what a human needs to verify: last 4 digits of a card or account, birth date + gender digit of an RRN, first letter of an email. Masked characters are unrecoverable.
3. **Verify** — the masked output is scanned again. Anything that survived is re-masked harder, up to 3 passes. A run is only marked `masked` when the residual count is `0`; otherwise it is `blocked` and the user is told to check the original by hand.

The report that comes back carries categories, counts and masked previews — never a raw value. The audit line is counts only:

```
kind=csv policy=standard findings=5 residual=0 passes=1 score=72 cats=[name=1,phone=1,email=1,address=1,vehicle=1]
```

---

## Why a TEE contract, specifically

The claim "we don't send your data anywhere" is testable here, not just asserted:

```bash
# The contract's entire capability set is its WIT imports.
$ cat tee/contract/wit/world.wit | sed -n '/^world/,/^}/p'
world garim {
  import host:tenant/tenant-context@2.0.0;
  import host:interfaces/logging@2.4.0;
  import host:interfaces/kv-store@2.4.0;

  export contracts;
}

# And the compiled component really has no HTTP import:
$ npm test        # tests/integration.test.ts asserts it on the built .wasm
ok 17 - wasm: the built contract imports no egress interface
```

A WASM component that does not import the host's HTTP interface cannot make an outbound call — the host refuses to load a contract that imports an interface its world does not provide. So the guarantee is structural: there is nothing to audit in a 40-line security review, because the exit does not exist.

Three more properties the platform gives us for free:

- **Per-DID accounting.** Counters live in the tenant's own KV map, keyed by `hex(calling_user_did)`, written inside the enclave. The contract refuses subjectless calls, so every metered run belongs to someone.
- **Right to erasure in the contract.** `forget` deletes the caller's row, refuses delegated (agent) calls, and emits an audit event for the deletion itself.
- **Audit that is not a log file.** `logging::audit` stamps subject, actor and outcome host-side; the guest supplies only content. Our content is the count summary above.

---

## Quickstart (30 seconds, no key needed)

```bash
npm install
npm test                      # 17 TS tests + 7 Rust tests
npm run dev                   # http://localhost:3000
```

Without `T3N_API_KEY` the app runs the **local engine** — same code path, same goldens — and every surface says so: the badge under the result reads `로컬 엔진 실행` and the API returns `runtime: "local"` with the reason. Nothing pretends a local run was confidential. The deployment at <https://garim-theta.vercel.app> does have a key, so the same build reports `TEE enclave 실행` and `runtime: "tee"` with the registered contract and the calling DID under every result.

### Attach it to your own DID (one command, no Rust)

The author's DID is not the adoption unit — yours is. Claim a free key at
<https://www.terminal3.io/claim-page> and run:

```bash
T3N_API_KEY=0x... npx tsx scripts/attach.ts   # or: npm run attach
```

It prints the DID you are, registers the prebuilt contract (`tee/contract/dist/garim_contract.wasm`,
262 KB) under `z:<your-tid>:garim`, runs one real document through the enclave, and fails if the
run fell back to the local engine. Each *person* who runs it is a distinct DID with its own usage in
the ledger — `npm run evidence` prints those rows back.

One thing worth knowing before you try it: a second key claimed from the same signed-in account
resolves to the **same** DID. Distinct DIDs come from distinct identities — another developer, or an
agent DID the platform provisions for you (`createDelegatedAgent`, or an org-owned agent created with
`createAgent` and funded through `fundAgent`). `scripts/agent-delegation.ts` shows the owner-side
grant and the agent-side call for the org-owned path.

### CLI

```bash
npx tsx cli/garim.ts doctor                  # is the enclave reachable?
npx tsx cli/garim.ts scan   계약서.txt        # report only
npx tsx cli/garim.ts redact 계약서.txt        # writes 계약서.masked.txt
npx tsx cli/garim.ts check  ./docs/*.txt     # exit 1 when PII is found → CI gate
echo "연락처 010-1234-5678" | npx tsx cli/garim.ts scan - --json
```

`--policy strict` also removes the district-level address. `--tee` refuses to fall back; `--local` never calls the enclave.

### MCP (for agents)

```json
{
  "mcpServers": {
    "garim": { "command": "npx", "args": ["tsx", "mcp/server.ts"] }
  }
}
```

Tools: `garim_scan` (categories + verdict, no text back) and `garim_redact` (the safe copy + proof).

---

## Enclave setup

```bash
# 1. Get a developer key — self-serve, no approval:
#    https://www.terminal3.io/claim-page   (key + test credits, shown once)
export T3N_API_KEY=0x...

# 2. Build the contract (Rust + wasm32-wasip2; needs a linker for build scripts)
bash scripts/build-contract.sh

# 3. Register it and create the KV map its counters live in
npx tsx scripts/bootstrap.ts

# 4. Prove the enclave path end to end
npx tsx scripts/smoke.ts
```

`bootstrap.ts` prints the tenant DID, registers `z:<tid>:garim`, creates the private `garim_stats` map readable/writable only by that contract id, and is safe to re-run (a re-registration moves the map ACL to the new contract id).

Registration is metered: the node quotes **10,000 credits** for one contract registration. The claim page's self-serve test credits cover it; if Terminal 3 handed out a campaign code for this grant, enter it there to get the larger grant.

For the web deployment, set `T3N_API_KEY` (and optionally `T3N_ENV`) as Vercel environment variables; `/api/status` then reports `configured: true` and every run is executed in the enclave.

---

## What is actually detected

| Category | Validation | Kept visible | Example |
| --- | --- | --- | --- |
| 주민등록번호 / 외국인등록번호 | 13-digit checksum + date range | birth date, gender digit | `900101-1******` |
| 카드번호 | 14–19 digits + Luhn | last 4 | `****-****-****-1111` |
| 계좌번호 | dash-separated, 10–16 digits | last 4 | `***-***-**6789` |
| 전화번호 | mobile / Seoul / regional / 070 / 15xx–18xx | area prefix + last 4 | `010-****-5678` |
| 이메일 | `local@domain.tld` shape | first letter of each label | `h***@e***.co.kr` |
| 사업자등록번호 | 10-digit checksum | first 3 | `123-**-*****` |
| 여권번호 | `[A-Z]{1,2}\d{7,8}` | prefix + last 2 | `M******78` |
| 운전면허번호 | `nn-nn-nnnnnn-nn` | first/last groups | `11-**-******-78` |
| 차량번호 | `nnn가nnnn` | region digits + Hangul | `12가****` |
| 성명 | only after a label (성명:, 담당자:) or in a table column headed 고객명/성명/이름 | first character | `홍**` |
| 주소 | 시/도 + 구/군 + 도로명·동 | 시/도 (+ 구 in standard) | `서울특별시 강남구 ***` |

Names are deliberately conservative: a bare Korean word is not a person, and a false mask is worse than a missed one because the user cannot see it. The label and table-header rules are the two cases where the document itself tells us.

---

## Threat model — stated plainly

| Path | The raw text passes through | Stored | Logged | Can leave the enclave |
| --- | --- | --- | --- | --- |
| Web playground (TEE) | browser → serverless request body → enclave | no | no (counts only) | no |
| Web playground (no key) | browser → serverless request body | no | no | n/a — never enters an enclave |
| CLI / MCP | your machine → enclave | no | no | no |
| Self-hosted | your server → enclave | no | no | no |

The web demo does relay the text through the app's own process, because `@terminal3/t3n-sdk` is a Node client and cannot run in the browser. We do not claim otherwise. If the operator's process itself is out of your trust model, use the CLI/MCP path or self-host — both talk to the enclave directly.

No database, no file writes, no analytics on text, no error body that echoes input.

---

## Repository layout

```
app/                     Next.js playground + API routes (Korean UI)
cli/garim.ts             CLI: check / redact / scan / stats / forget / doctor / serve
mcp/server.ts            MCP stdio server (garim_scan, garim_redact)
src/lib/garim/           the engine: tokenizer, matchers, masking, agent loop
src/lib/t3n.ts           the only file that talks to the platform
src/lib/garim/engine.ts  TEE-first, local-fallback, always-labelled
tee/contract/            Rust → WASM contract (world: tenant-base, no HTTP)
fixtures/golden/         hand-written goldens checked by BOTH engines
tests/                   engine, CLI, MCP and wasm-capability tests
scripts/                 build, bootstrap, smoke
```

---

## Tests

```bash
npm test                                   # 17 tests: engine, CLI, MCP, wasm
cd tee/contract && cargo test --target x86_64-unknown-linux-gnu   # 7 tests
```

Both suites read the same `fixtures/golden/*.json`. That is the parity guarantee: if the TypeScript engine and the Rust contract ever disagree about what a 주민등록번호 is, a test fails before a user sees it.

---

## Known limits (and what we do about them)

- **Text only.** PDF/DOCX/XLSX parsing is not in this build; the CLI reads UTF-8 text. Planned: a parser stage that runs *inside* the same contract so parsing never sees a network.
- **Names need context.** See above — label or table header only.
- **60,000 characters per enclave call.** Above that the app falls back to the local engine and says so. Chunked invocation is the next step.
- **No end-user accounts yet.** The web playground runs under the operator's tenant DID. Per-developer DIDs work today via the CLI/MCP with each developer's own key; per-end-user DIDs need the T3N first-party OAuth client (`UserSession`), which is an operator-registered client id — requested, not yet granted.
- **The local engine is not a security boundary.** It is the same logic, in a process you may not control. The UI never presents it as more than that.

---

## License

Apache-2.0.
