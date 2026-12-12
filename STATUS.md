# 상태 — 2026-12-13

## 끝난 것

- 자격/규정 확인: 개인 참가 가능, 지역·학생 제한 없음. 제출물 = GitHub 링크 + 데모 영상.
- 심사 구조 확인: **Traction 80%** (T3 크레딧 소모량 × 고유 DID + 대시보드 증빙), **Visibility 20%**.
- 계약: `tee/contract` — Rust→WASM, 268 KB, world = tenant-base(HTTP import 없음). 함수 4개
  (`scan`/`redact`/`my-stats`/`forget`). `cargo test` 7개 통과.
- 엔진: `src/lib/garim` — TS 미러, `npm test` 17개 통과. 골든(`fixtures/golden`)을 두 언어가 공유.
- 표면: 웹(배포됨), CLI, MCP 서버.
- 배포: https://garim-theta.vercel.app (현재 로컬 엔진 모드 — 키 없음).
- 문서: README / SUBMISSION / DEMO_SCRIPT / REVIEW-redteam / assets(visibility, onboarding).
- git 저장소 초기화 + 커밋 5개 (로컬, `docs/` 데모 문서 포함). 원격 없음.
- **데모 영상 완성**: `video/garim-demo-1m58.mp4` (1:58, 1080p30, 7.1MB). 실화면 + 실제
  CLI/MCP 출력, 한국어 AI 내레이션 + 영문 자막. 제작·재현 방법은 `MEDIA.md`.
- 제출 요건 재확인(2026-12-13): 저장소 링크 + 데모 영상(URL) 필수, 영상 길이 제한 없음,
  AI 음성 금지 규정 없음. 폼·문안·키 발급 절차는 `handoffs/🤖-terminal-3-영상-제출-준비/DORAHACKS-SUBMIT.md`.

## 남은 것 (우선순위 순)

1. **T3N 키 발급** (사용자 동의 필요, `https://www.terminal3.io/claim-page`, aldursjrnf123@gmail.com)
   → 그다음:
   ```bash
   export T3N_API_KEY=0x...
   bash scripts/build-contract.sh
   npx tsx scripts/bootstrap.ts     # 등록 비용 10,000 크레딧
   npx tsx scripts/smoke.ts         # runtime: tee 확인
   ```
   → Vercel env 에 `T3N_API_KEY` 추가 후 재배포 → `/api/status` `configured:true`.
2. **GitHub 공개 저장소 + 푸시** (사용자 결정). 저장소는 커밋되어 있고 그대로 올리면 된다.
   `GITHUB_PUSH_TOKEN`이 vault에 있으니 승인되면 그 토큰으로 푸시 가능.
3. **데모 영상 호스팅** — 파일은 완성. DoraHacks 폼이 URL을 받으므로 YouTube(일부 공개)
   또는 Drive 업로드 승인 필요. 키 발급 후에는 배지 장면만 다시 찍으면 된다.
4. **가시성 실행** (`assets/visibility-pack.md`): TG 글 → X 스레드 → 한국어 글.
5. **트랙션**: 개발자 2~5명 온보딩 (`assets/onboarding.md`). 각자 키 = 각자 DID.
6. **DoraHacks 제출**: 로그인 필요. 필드: BUIDL 이름/설명(SUBMISSION.md), GitHub 링크, 데모 영상 링크.

## 알려진 한계

- 웹은 테넌트 DID 하나로 실행 → 웹만으로는 고유 DID가 늘지 않는다(설계상 CLI/MCP가 DID 축).
- PDF/DOCX 미지원, 6만 자 초과 시 로컬 폴백, 이름은 라벨/표 헤더가 있을 때만.
- 마감: 2026-12-24 15:59 UTC (2026-12-25 00:59 KST).
