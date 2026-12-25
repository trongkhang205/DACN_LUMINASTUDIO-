import React from "react";
import { MyWorksView } from "@/views/MyWorksView";

export const metadata = {
  title: "Kho Tác Phẩm Của Tôi | LuminaNovel",
  description:
    "Quản lý, đọc lại và phân loại toàn bộ Truyện Tranh Chuyển Thể, Truyện Tranh Tự Sáng Tác, Truyện Chữ AI và Bộ Nhân Vật của bạn.",
};

export default function MyWorksPage() {
  return <MyWorksView />;
}
