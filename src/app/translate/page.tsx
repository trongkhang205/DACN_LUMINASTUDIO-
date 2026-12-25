import { Suspense } from "react";
import { TranslateView } from "@/views/TranslateView";

import { personalMemoryEnabled } from "@/lib/v41-flags";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Lumina Dịch & Luyện Phát Âm AI | Lumina Studio",
  description:
    "Dịch nhanh văn bản và hình ảnh 11 ngôn ngữ, giải phẫu câu kèm phiên âm IPA/Romaji/Pinyin và luyện phát âm chấm điểm từng từ.",
};

export default function TranslatePage() {
  return (
    <Suspense fallback={<div className="min-h-screen lumina-shimmer" />}>
      <TranslateView personalMemory={personalMemoryEnabled()} />
    </Suspense>
  );
}
