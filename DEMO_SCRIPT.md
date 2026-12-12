# Demo video — 2:30

Record at 1080p. Two windows only: the browser on the live site, and one terminal at 15pt.
No music. Korean narration, burned-in English subtitles (judges are international).

Pre-flight:
- [ ] `T3N_API_KEY` set in Vercel → `/api/status` shows `configured: true` (badge must read `TEE enclave 실행` on camera)
- [ ] Terminal font large enough to read `audit` lines
- [ ] `fixtures/golden` untouched; `npm test` green right before recording
- [ ] Sample tab already open; no other browser tabs visible

---

## 0:00–0:12 — The problem, in one sentence

**Screen:** the live site, hero only. No scrolling.

**Narration (KO):**
"회사에서 ChatGPT에 고객 데이터를 붙여넣지 말라고 합니다. 그런데 업무는 그걸로 하라고 합니다. 이 둘 사이에 아무것도 없는 게 문제입니다."

**Subtitle:** *Every company says "don't paste customer data into AI." Every job requires it. Nothing sits in between.*

---

## 0:12–0:50 — It works, on a real document

**Screen:** click the `근로계약서` sample → `검사하고 가리기`.

**Narration:**
"근로계약서입니다. 주민등록번호, 계좌번호, 주소, 연락처가 다 들어 있습니다. 세 초면 이렇게 됩니다."

**Screen:** point at the verdict banner (`가린 사본으로만 공유하세요 · 위험도 86`), then the masked copy.
Highlight `900101-1******` and `***-***-**6789`.

**Narration:**
"카드는 끝 네 자리, 계좌는 끝 네 자리, 주민번호는 생년월일과 성별 한 자리만 남습니다. 사람이 확인해야 하는 부분만 남기고 나머지는 되돌릴 수 없게 지웁니다."

**Screen:** click `복사` → paste into a text editor for half a second to show it is the masked copy.

**Subtitle:** *Only what a human needs to verify survives. The rest is unrecoverable.*

---

## 0:50–1:20 — Why you can believe the badge

**Screen:** result panel, zoom on the badge `TEE enclave 실행` and the `audit` line.

**Narration:**
"결과 아래에 실제로 어디서 실행됐는지 찍힙니다. 지금은 Terminal 3의 TEE 안에서 돌았습니다. 이 계약은 HTTP 인터페이스를 아예 import하지 않습니다. 즉 원문을 밖으로 보내는 코드가 로드될 수 없습니다."

**Screen:** switch to terminal. Run:

```bash
cd tee/contract && grep -A6 '^world' wit/world.wit
npm test -- --test-name-pattern="wasm"
```

Wait for:

```
ok 17 - wasm: the built contract imports no egress interface
```

**Subtitle:** *The compiled contract has no HTTP import. That is a property of the format, not a promise.*

---

## 1:20–1:55 — Where it actually gets used: CI and agents

**Screen:** terminal.

```bash
npx tsx cli/garim.ts check ./docs/*.txt; echo "exit=$?"
```

Show `exit=1` and the finding table.

**Narration:**
"터미널에서는 CI 게이트로 씁니다. 개인정보가 들어간 파일이 커밋되면 빌드가 깨집니다. 그리고 에이전트는 MCP 도구로 같은 계약을 부릅니다."

**Screen:** `npx tsx cli/garim.ts serve` is not needed on camera — instead show the MCP config JSON and one tool call result side by side (pre-rendered in the editor, or run `scripts/smoke.ts`).

**Subtitle:** *CI fails on PII. Agents call the same contract as a tool.*

---

## 1:55–2:20 — The market

**Screen:** back to the browser, CSV sample, one row.

**Narration:**
"실제로 이걸 먼저 쓰는 건 저희입니다. 매장 POS의 예약·결제 데이터가 전부 이 모양입니다. 다섯 개 매장에 넣고, 다음 달에는 문서 파싱까지 계약 안으로 넣습니다."

**Screen:** scroll to the 탐지 규칙 table, hover the 주민등록번호 row.

**Subtitle:** *Our own POS and parking operations are the first customers.*

---

## 2:20–2:30 — Close

**Screen:** hero + URL.

**Narration:**
"가림. AI에 넣기 전에, 개인정보부터 가립니다. garim-theta.vercel.app 입니다."

**Subtitle:** *Garim — mask it before the model sees it.* `garim-theta.vercel.app`

---

## Editing notes

- Cut every loading spinner; keep the `ms` in the proof row visible.
- Do not narrate the tech stack list. Show it once, in text at 1:15, and move on.
- If the enclave key is not available by recording time, do **not** fake the badge: record the local
  run and say "TEE 키를 받기 전이라 로컬 엔진으로 돌았습니다. 배지가 그걸 표시합니다" — that honesty is
  more convincing than a stitched demo, and the TEE run can be a second, shorter video.
