# DoraHacks submission — Terminal 3 Build+Scale Agent Micro Grant

**Project:** 가림 (Garim) — a TEE-bound privacy gate for AI agents and the people who feed them
**Live:** https://garim-theta.vercel.app
**Repo:** https://github.com/min1336/garim (public, Apache-2.0)
**Demo video:** `video/garim-demo-1m58.mp4` — 1:58, 1080p30, real screen captures +
real CLI/MCP output, Korean narration with English subtitles (see `MEDIA.md`).
Hosting: https://youtu.be/BGg62t4kB_U (unlisted — DoraHacks takes the video as a URL).
**License:** Apache-2.0 · **Solo developer:** 김민혁 (min1336)

---

## The 30-second version

Garim sits between a Korean office and any AI model. You paste a contract, a payroll sheet or a
customer list; a Terminal 3 TEE contract finds 주민등록번호, card numbers, bank accounts, phone
numbers, addresses and plate numbers, masks them, then **re-scans its own output** until nothing
identifiable is left. What comes back is a shareable copy plus an audit line that contains counts,
never values.

The contract is built against the `tenant-base` world: `tenant-context`, `logging`, `kv-store` —
**no HTTP import**. A component that cannot import the host's HTTP interface cannot make an outbound
call, so "your data never leaves the enclave" is a property of the format, not a promise in a
privacy policy.

## Why this is a product and not a demo

The buyer exists and is easy to name: Korean SMEs that already pay for ChatGPT or Claude and have
been told (correctly) that pasting customer data into it is a 개인정보보호법 problem. Their current
solution is a slide in an onboarding deck. Garim is what actually runs: a CLI gate in CI, an MCP
tool for the agents they are building, and a web page for the people who won't touch a terminal.

We are building a real product line out of it, not a hackathon shell:

- **Week 1–2 (this grant period):** the engine, the contract, three surfaces, and the first
  deployments inside our own operations (ORI543 POS merchants, whose receipt and reservation data is
  exactly this kind of PII).
- **Next:** PDF/DOCX parsing inside the contract, per-customer DIDs through the T3N first-party
  OAuth client, and a paid "gate as a service" tier billed per redacted document.

## How Terminal 3 is used (specifics, not vibes)

| Platform capability | Where | Why it matters here |
| --- | --- | --- |
| Tenant TEE contract (`z:<tid>:garim`) | `tee/contract/` (Rust → `wasm32-wasip2`) | the only place the plaintext exists |
| WIT capability restriction | `wit/world.wit` | no `http`, no `http-with-placeholders` → no egress by construction |
| `host:tenant/tenant-context` | every function | `calling_user_did()` keys the counters; subjectless calls refused |
| `host:interfaces/kv-store` | `redact`, `my-stats`, `forget` | per-DID usage counters, written inside the enclave |
| `host:interfaces/logging::audit` | `redact`, `forget` | per-user audit events with content only (counts), identity stamped host-side |
| Member delegation semantics | `forget` | an agent can redact for a customer but cannot erase their records |
| ADK client (`@terminal3/t3n-sdk` 5.47) | `src/lib/t3n.ts` | real SemVer resolution per call (`withContractVersion`), tolerant response unwrapping |

Two functions besides `redact` matter for the compliance story: `my-stats` (the user can see their
own usage) and `forget` (the user can erase it — the right to erasure implemented as a contract call
that refuses delegated callers and audits itself).

## The engineering claim I would ask you to check

The single most important line in the repo is a test:

```
ok 17 - wasm: the built contract imports no egress interface
```

`tests/integration.test.ts` reads the compiled `.wasm` and asserts that the strings
`host:interfaces/http` and `http-with-placeholders` do not appear. The WIT world in `wit/world.wit`
makes that true at the source level; the test makes it true of the artifact that actually gets
registered. Everything else in the product is ordinary engineering on top of that property.

The second claim: **the same rules run in two languages and cannot drift.** `fixtures/golden/*.json`
is checked by the TypeScript engine (`npm test`) and by the Rust contract (`cargo test`). If they
ever disagree about what a 주민등록번호 is, CI fails before a user sees it.

The third: **the client path is verified against the live testnet**, not just typed. With a throwaway
key the SDK completes the trust-anchor check, handshake and SIWE-style login against `testnet`,
producing a real `did:t3n:…`; the tenant control plane then accepts the registration request and
refuses it only for credits (`InsufficientCredit: required 10,000, available 0`). In other words the
only unverified link in the chain is the one that needs a funded key.

## Traction (80% of the score) — what is true today

Being precise about this, because the criterion is adoption and not aesthetics:

- **Built and running:** contract compiles (268 KB), 17 TS tests + 7 Rust tests green, deployed at
  https://garim-theta.vercel.app, CLI and MCP server working locally.
- **Adoption path that exists:** any T3N developer claims a key at the claim page, runs
  `bash scripts/build-contract.sh && npx tsx scripts/bootstrap.ts`, and their own DID starts
  consuming credits through `garim redact` / `garim check` in their CI. Each participant is a
  distinct DID by construction — the tool is designed to be attached, not to route everyone through
  one tenant.
- **What does not exist yet:** the enclave key for this deployment (requested), the per-end-user
  login (needs a first-party OAuth client id from Terminal 3), and distribution beyond our own
  network.

The remaining days before the deadline are for exactly one thing: putting this in front of Korean
developers who already ship agents on customer data, and getting their DIDs onto the contract. The
launch plan is in `SUBMISSION.md#go-to-market-for-the-remaining-days` — a developer TG/X post per day,
a Korean write-up on the 법적 리스크 framing, and onboarding sessions with the ORI543 merchant group.

## Visibility (20%) — the plan

- Follow `@terminal3io`, join the developer TG group, and post the build there for feedback
  (tagging `@terminal3io` so it can be amplified).
- One X thread: "왜 AI에 고객 데이터를 붙여넣으면 안 되는가" — the legal framing, then the 40-second
  demo, then the "no HTTP import" proof.
- A short Korean technical post (the two-language parity test and the WIT capability argument) for
  the developers who will actually attach it.

## Go-to-market for the remaining days

1. **Day 1–2** — enclave key, `bootstrap.ts` run, `smoke.ts` green, Vercel env set. Re-record the
   demo with the TEE badge live.
2. **Day 3–5** — on-board 5 developers we already work with (ORI543, parking partners); each gets
   their own key and a `garim check` job in one repo. Ask each for one sentence of feedback we can
   quote.
3. **Day 6–9** — public X thread + TG post + Korean write-up; answer every comment; ship the
   `--policy strict` mode and PDF parsing if the feedback asks for it.
4. **Day 10–12** — submission packaging, numbers from `getActivityLog` on the tenant, final video.

## Submission requirements (verified on the event page, 2026-12-13)

| Requirement | Value |
| --- | --- |
| Repository link | required — GitHub/GitLab/Bitbucket |
| Demo video | required — supplied as a **URL** on DoraHacks, no length limit in the rules |
| AI narration / TTS | not restricted; the only AI caution is submitting AI-written code with no real execution or adoption |
| Judging | Traction 80% (credits consumed across unique DIDs + dashboard proof), Visibility 20% |
| Deadline | 2026-12-24 15:59 UTC = 2026-12-25 00:59 KST |

## Verified on the live testnet (2026-12-15)

These are the platform's numbers, not ours. Reproduce with `npx tsx scripts/evidence.ts`
(it writes `evidence/activity.json`).

| Fact | Value |
| --- | --- |
| Tenant DID | `did:t3n:d3215f1eee8a96e8f3b9fa3d22fc881c447890d9` |
| Registered contract | `z:d3215f1eee8a96e8f3b9fa3d22fc881c447890d9:garim`, contract id **1298**, wasm 262 KB |
| Deployment | `https://garim-theta.vercel.app` — `/api/status` returns `configured:true`, `/api/redact` returns `runtime:"tee"` |
| Ledger at collection | 13 dispatches, 8 of them `redact` on the garim contract, `success` on every contract call |
| Labels written by each redact | `findings`, `score`, `status` — counts, never values (e.g. `findings=15 score=100 status=masked`) |
| Balance after registration + calls | `available: 17,158,789,088` credit units, `credit_exhausted: false` |

`scripts/smoke.ts` pushes three real documents through the enclave end to end and fails if any
run falls back to the local engine. A judge can repeat it with their own key.

## What is not done yet (stated up front)

- **Per-end-user DIDs** need a first-party OAuth client registered by Terminal 3 (the `UserSession`
  flow). Until then, per-developer DIDs via the CLI and per-agent DIDs with member delegation are
  the adoption unit.
- **PDF/DOCX parsing** still happens outside the contract; text goes in, text comes out.
- **Credit headroom is finite** — one registration plus calls come out of the same sandbox grant,
  and the app falls back to the local engine (and says so) when it runs out.

## Team

김민혁 — solo developer in Seoul. Runs ORI543 (a youth start-up café with its own POS plugin) and
미스터 주차왕 (real-time parking availability), both of which handle exactly the data Garim masks.
That is why the first customers are not hypothetical: the gate goes into our own operations first.

Contact: aldursjrnf123@gmail.com · GitHub `min1336`
