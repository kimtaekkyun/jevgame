import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "인생은 객관식 — Jev 게임 룸",
  description: "Jev의 선택 확률로 물리 레이스를 즐기거나, Playground에서 직접 질문을 만들어 보세요.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
