# Visibility pack — Visibility 20%

Copy-paste ready (2026-12-15, TEE 실행 반영). Post in this order: TG first (feedback), then X,
then the Korean write-up. Tag `@terminal3io` on X so they can amplify.

**Links to paste everywhere**
- Live: https://garim-theta.vercel.app
- Repo: https://github.com/min1336/garim
- Demo (1:58, unlisted): https://youtu.be/BGg62t4kB_U
- Contract: `z:d3215f1eee8a96e8f3b9fa3d22fc881c447890d9:garim` (id 1298)

---

## 1. Terminal 3 developer TG group (`@terminal3developer`)

> Hi all — I built **Garim**, a TEE contract for the one thing every Korean company gets wrong:
> pasting customer data (주민등록번호, cards, accounts) into an LLM.
>
> It runs the detection *and* the masking inside a tenant contract, then re-scans its own output
> until nothing identifiable is left. The world it's built against imports `tenant-context`,
> `logging`, `kv-store` — **no HTTP** — so the plaintext has no exit. `cargo test` + `npm test`
> share the same goldens, so the Rust contract and the TS engine can't drift.
>
> It's deployed and actually running in the enclave: contract id **1298** on testnet, and the site
> executes every request inside it (`runtime: "tee"` in the API, badge under each result naming the
> contract and the calling DID). `scan` / `redact` / `my-stats` / `forget` — erasure refuses
> delegated callers and audits itself.
>
> Repo: https://github.com/min1336/garim · Live: https://garim-theta.vercel.app
> Demo: https://youtu.be/BGg62t4kB_U
> Would love a hard look at the WIT world and the `forget` semantics — that's where I'd attack it.

---

## 2. X thread (English, 5 posts)

**1/**
Every company tells employees "don't paste customer data into ChatGPT."
Every job requires pasting customer data into ChatGPT.
Nothing sits in the middle. So I built the thing that does — inside a @terminal3io TEE contract. 🧵

**2/**
Garim takes a Korean document (contract, payroll, customer list), finds 주민등록번호 / cards /
accounts / phones / addresses / plate numbers, masks them, then **re-scans its own output** until
the residual count is 0.

Only then does it say "shareable copy".

**3/**
The part I care about: the contract is built against the `tenant-base` world —
`tenant-context`, `logging`, `kv-store`, and **no HTTP import at all**.

A WASM component that can't import HTTP can't exfiltrate. That's a property of the format, not a
promise in a privacy policy. There's a test that reads the compiled `.wasm` and asserts it.

**4/**
It's not a wrapper with a badge:
• CLI gate — `garim check` fails CI when PII is committed
• MCP tool — `garim_redact` before an agent's text leaves the agent
• Web — paste, get a shareable copy + an audit line with counts, never values

**5/**
Live proof on @terminal3io testnet: contract id 1298, registered under
`z:d3215f1e…:garim`. Every request on the deployed site runs inside it — `runtime: "tee"`, and the
badge under the result names the contract id and the calling DID. The tenant's activity ledger shows
each redact with its finding count, never the values.

Live: https://garim-theta.vercel.app
Repo: https://github.com/min1336/garim
Demo: https://youtu.be/BGg62t4kB_U

---

## 3. Korean write-up (블로그/브런치, 700자)

**제목: AI에 고객 데이터를 붙여넣기 전에 — 가림(Garim)**

회사는 "고객 정보를 생성형 AI에 붙여넣지 마세요"라고 공지합니다. 그런데 업무는 그걸로 합니다.
그 사이에 아무것도 없는 게 문제였습니다.

가림은 문서를 받아 주민등록번호·카드·계좌·연락처·주소·차량번호를 찾아 지우고, **가린 결과를 다시
스캔해서 남은 게 0건일 때만** 공유용 사본이라고 말합니다. 체크섬·Luhn·생년월일 범위로 검증하고,
마스킹은 사람이 확인해야 하는 부분만 남깁니다(카드 끝 4자리, 주민번호 생년월일과 성별 한 자리).

핵심은 이 처리가 Terminal 3의 TEE 계약 안에서 돈다는 점입니다. 이 계약은 외부 HTTP 인터페이스를
import하지 않습니다. 원문을 밖으로 보내는 코드가 애초에 로드될 수 없습니다. 컴파일된 WASM에 HTTP
import 문자열이 없는지 테스트가 검사합니다.

지금 데모 사이트(링크)는 실제로 그 계약 안에서 돕니다. 결과 아래 배지에 계약 id(1298)와 호출한
DID가 찍히고, API는 `runtime: "tee"`로 응답합니다. 서버조차 신뢰하고 싶지 않다면 CLI로 내 PC에서
계약을 직접 호출하면 됩니다.

터미널에서: `garim check ./docs/*.txt` — 개인정보가 있으면 종료코드 1. CI에 걸어 두면 커밋 단계에서
막힙니다. 에이전트에게는 MCP 도구로 같은 계약을 쥐여 줍니다.

한계도 적어 뒀습니다. PDF/이미지는 아직, 이름은 라벨이나 표 헤더가 있을 때만, 6만 자까지.
다음 단계는 파서를 계약 안으로 넣는 것입니다.

---

## 4. Posting checklist

- [ ] TG post with the repo link (ask for a hard look at WIT + `forget`)
- [ ] X thread with `@terminal3io` tagged, pin the last post
- [ ] `@terminal3io` 팔로우 (Visibility가 여기서 갈립니다)
- [ ] Korean write-up published, link back to the demo
- [ ] Reply to every comment within a day — impressions matter less than thread depth
- [x] Activity-log evidence collected → `evidence/activity.json` (`scripts/evidence.ts`)
