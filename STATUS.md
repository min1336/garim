# 상태 — 2026-12-15

## 끝난 것

- 자격/규정 확인: 개인 참가 가능, 지역·학생 제한 없음. 제출물 = GitHub 링크 + 데모 영상.
- 심사 구조 확인: **Traction 80%** (T3 크레딧 소모량 × 고유 DID + 대시보드 증빙), **Visibility 20%**.
- 계약: `tee/contract` — Rust→WASM, 262 KiB, world = tenant-base(HTTP import 없음). 함수 4개
  (`scan`/`redact`/`my-stats`/`forget`). `cargo test` 7개 통과.
- 엔진: `src/lib/garim` — TS 미러, `npm test` 17개 통과. 골든(`fixtures/golden`)을 두 언어가 공유.
- 표면: 웹(배포됨), CLI, MCP 서버.
- **T3N 크레딧·키 발급 완료** (`terminal3.io/claim-page`, Google `aldursjrnf123@gmail.com`, 20,000 크레딧).
  키는 금고 `T3N_API_KEY`에 저장.
- **계약 등록 완료**: tenant `did:t3n:d3215f1eee8a96e8f3b9fa3d22fc881c447890d9`,
  `z:d3215f1eee8a96e8f3b9fa3d22fc881c447890d9:garim`, **contract id 1298**, KV map `garim_stats` 생성.
- **실제 enclave 실행 확인**: `scripts/smoke.ts` 3건 모두 `runtime: tee` (1085/618/680ms),
  residual 0. 마스킹 항목: 주민번호·계좌·카드·전화·주소·차량번호·사업자번호·이름·이메일.
- **배포가 TEE 모드**: Vercel env `T3N_API_KEY` 주입 후 재배포 → `/api/status` `configured:true`,
  `/api/redact` `runtime:"tee"`. 배지가 `TEE enclave 실행`으로 표시됨.
- **GitHub 공개**: https://github.com/min1336/garim (main, 8커밋 히스토리, 53파일, Apache-2.0).
- **데모 영상 재제작**: `video/garim-demo-1m58.mp4` (1:58, 1080p30) — TEE 배지가 켜진 실제 화면으로
  s3a 장면·내레이션·자막 갱신. YouTube 일부 공개: https://youtu.be/BGg62t4kB_U
- 증빙 수집 스크립트 `scripts/evidence.ts` → `evidence/activity.json` (잔액·원장·DID별 호출).

## 남은 것 (우선순위 순)

1. **DoraHacks 제출** — 로그인(GitHub `min1336`) 후 BUIDL 작성·제출. 문안은 이 폴더
   `handoffs/🤖-terminal-3-최종-제출/DORAHACKS-SUBMIT.md` §3 (TEE 실행 반영본).
2. **가시성 실행** (`assets/visibility-pack.md`): `@terminal3io` 팔로우, TG(`@terminal3developer`)
   참여·게시, X 스레드. X·TG는 계정 연결이 없어 사용자가 직접 게시해야 함.
3. **Traction 확대**: 개발자/에이전트별 고유 DID 온보딩(`assets/onboarding.md`, `npm run attach`).
   실측 결과 **같은 계정으로 claim-page에서 키를 한 번 더 받아도 DID는 동일**하다(2026-12-15 확인,
   ledger actor 1개). 고유 DID를 늘리는 경로는 (a) 다른 개발자가 자기 계정으로 attach,
   (b) `createDelegatedAgent`로 만드는 에이전트 DID, (c) org `createAgent` + `fundAgent`(조직 잔액 필요).
   `scripts/agent-delegation.ts`에 owner grant·agent 호출 경로를 넣어 두었고, agent 키는 금고
   `T3N_AGENT_KEY`(같은 DID)에 있다.
4. `--policy strict` 모드·PDF 파싱은 피드백에 따라.

## 알려진 한계

- 웹은 테넌트 DID 하나로 실행 → 웹만으로는 고유 DID가 늘지 않는다(설계상 CLI/MCP가 DID 축).
- PDF/DOCX 미지원, 6만 자 초과 시 로컬 폴백, 이름은 라벨/표 헤더가 있을 때만.
- 무료 크레딧은 등록 1회 + 호출분. 소진되면 앱이 로컬 엔진으로 떨어지고 배지가 그 사실을 표시한다.
- 마감: 2026-12-24 15:59 UTC (2026-12-25 00:59 KST).
