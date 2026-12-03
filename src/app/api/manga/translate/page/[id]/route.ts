import { NextRequest, NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { MangaTranslationService } from "@/services/MangaTranslationService";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = await adminGuard();
    if (denied) return denied;
    const { id: pageId } = await params;
    const body = await req.json();
    const { jobId, bubbles } = body;

    if (!jobId || !bubbles) {
      return NextResponse.json({ success: false, message: "Thiếu thông tin jobId hoặc bubbles" }, { status: 400 });
    }

    const success = await MangaTranslationService.updatePageBubbles(jobId, pageId, bubbles);

    return NextResponse.json({
      success,
      message: success ? "Đã cập nhật bóng thoại thành công" : "Cập nhật thất bại",
    });
  } catch (error: any) {
    console.error("[API Manga Translate Page Update] Error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Lỗi cập nhật trang" },
      { status: 500 }
    );
  }
}
