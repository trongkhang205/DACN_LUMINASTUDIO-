import React, { Suspense } from "react";
import { CreateHubView } from "@/views/CreateHubView";

export const metadata = {
  title: "Xưởng Sáng Tạo (Truyện Tranh, Truyện Chữ AI & Nhân Vật) | LuminaNovel",
  description:
    "Sáng tác Truyện Tranh từ 1 câu Prompt, chuyển thể Tiểu thuyết sang Truyện Tranh, viết Truyện Chữ AI bằng lumina-story:4b và thiết kế nhân vật riêng.",
};

export default function CreatePage() {
  return (
    <Suspense
      fallback={
        <div className="h-screen flex items-center justify-center text-sm font-semibold">
          Đang mở Xưởng Sáng Tạo Lumina...
        </div>
      }
    >
      <CreateHubView />
    </Suspense>
  );
}
