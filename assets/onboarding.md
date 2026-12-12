# Attach Garim in 3 minutes (developer onboarding)

This is the message to send to a developer who will actually consume credits — one distinct DID each.

---

Hi — this is the tool I mentioned. It puts a gate between your code and any LLM: your app hands it
text, it hands back a masked copy. The masking runs inside a Terminal 3 TEE contract, and that
contract cannot make an outbound call, so the raw text has nowhere to go.

## 1. Get a key (30 seconds, free, no approval)

https://www.terminal3.io/claim-page → sign in with your email → copy the `0x…` key.
It's shown once. It is your DID's key, so your usage is your own — that's the point.

```bash
export T3N_API_KEY=0x...
```

## 2. Run it

```bash
git clone <repo> && cd garim
npm install
bash scripts/build-contract.sh          # needs Rust; if no cc: GARIM_CC='zig cc'
npx tsx scripts/bootstrap.ts            # registers z:<your-tid>:garim + its KV map
npx tsx scripts/smoke.ts                # proves the enclave path (must print runtime: tee)
```

## 3. Put it in your CI (this is the part that earns its keep)

```bash
npx tsx cli/garim.ts check ./docs/*.txt
# exit 0 = clean, exit 1 = personal data found
```

Add that to a pre-commit hook or a CI step. From then on nobody on the team can commit a customer
list with 주민등록번호 in it — the build stops them before a reviewer has to.

## 4. Or give it to your agent

```json
{
  "mcpServers": {
    "garim": { "command": "npx", "args": ["tsx", "mcp/server.ts"] }
  }
}
```

Two tools: `garim_scan` (is there anything? categories only) and `garim_redact` (the safe copy).
Call `garim_redact` before the text goes into a log line, a prompt, or a third-party API.

## What you'll see

```
$ npx tsx cli/garim.ts scan 계약서.txt
가린 사본으로만 공유하세요  (위험도 86/100 · tee)
고유식별정보가 포함되어 있습니다. 원본은 외부 AI·메신저에 붙여넣지 마세요.

  주민등록번호 1건
  계좌번호 1건
  주소 2건
  사업자등록번호 1건
  전화번호 1건
  이메일 1건

마스킹 검증 1회 · 잔여 0건
audit kind=contract policy=standard findings=7 residual=0 passes=1 score=86 cats=[rrn=1,account=1,...]
```

If the badge says `local` instead of `tee`, the enclave wasn't reachable (`garim doctor` says why) —
it never silently pretends.

Feedback I'd value most: which category it *missed* on your real documents. That is the only thing
that makes the rule set better.
