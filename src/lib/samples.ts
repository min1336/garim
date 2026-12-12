/**
 * Demo documents. Every name, number and address below is fictional — the
 * identifiers are structurally realistic so the detector has real work to do,
 * but none of them belong to a person.
 */

export interface Sample {
  id: string;
  label: string;
  text: string;
}

export const SAMPLES: Sample[] = [
  {
    id: "contract",
    label: "근로계약서",
    text: `근로계약서

사용자: 주식회사 오리오리 (사업자등록번호 123-45-67890)
근로자: 홍길동
주민등록번호: 900101-1234567
주소: 서울특별시 강남구 테헤란로 152
연락처: 010-1234-5678
이메일: hong@ori543.co.kr
급여 입금 계좌: 110-123-456789

제1조 (업무) 근로자는 POS 플러그인 개발 및 운영 업무를 수행한다.
제2조 (근무장소) 서울특별시 강남구 테헤란로 152, 3층
제3조 (임금) 월 320만원, 매월 25일 지급한다.

2026년 12월 1일`,
  },
  {
    id: "csv",
    label: "고객 목록 CSV",
    text: `고객명,연락처,이메일,주소,차량번호
홍길동,010-1234-5678,hong@example.com,서울특별시 강남구 테헤란로 152,12가3456
김철수,010-2222-3333,chul@example.net,경기도 성남시 분당구 판교로 100,34나5678
이영희,010-4444-5555,young@example.org,부산광역시 해운대구 센텀로 20,56다9012`,
  },
  {
    id: "message",
    label: "문자 내역",
    text: `[문자 내역]
2026-12-11 14:02  발신  010-9876-5432
  "카드 4111-1111-1111-1111 승인 45,000원. 문의 1588-1234"

2026-12-11 14:07  수신  010-9876-5432
  "입금 계좌 110-123-456789 로 보내주세요. 감사합니다."`,
  },
];
