import { NextRequest, NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { MangaTranslationService } from "@/services/MangaTranslationService";

export async function POST(req: NextRequest) {
  try {
    const denied = await adminGuard();
    if (denied) return denied;
    const body = await req.json();
    const { chapterId, sourceLang = "ja", targetLang = "vi" } = body;

    if (!chapterId) {
      return NextResponse.json({ success: false, message: "Thiếu chapterId" }, { status: 400 });
    }

    const job = await MangaTranslationService.startChapterTranslation(chapterId, sourceLang, targetLang);

    return NextResponse.json({
      success: true,
      message: "Đã bắt đầu tiến trình dịch truyện tranh",
      job,
    });
  } catch (error: any) {
    console.error("[API Manga Translate Start] Error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Lỗi khởi chạy tiến trình dịch" },
      { status: 500 }
    );
  }
}
