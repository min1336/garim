import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "가림 Garim — AI에 넣기 전, 개인정보부터 가린다",
  description:
    "주민등록번호·카드·계좌·연락처·주소를 Terminal 3 TEE 안에서 탐지하고 마스킹합니다. 원문은 서버도, 모델도 보지 못합니다.",
  openGraph: {
    title: "가림 Garim",
    description: "AI에 넣기 전, 개인정보부터 가린다. TEE 안에서 도는 개인정보 가림막.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
