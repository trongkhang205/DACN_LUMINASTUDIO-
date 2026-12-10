import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { MangaPreTranslateManager } from "@/services/MangaPreTranslateManager";

// ═══ [V21-MangaPreTranslate] API Admin kích hoạt / theo dõi / dừng dịch sẵn toàn bộ truyện tranh 0ms ═══

export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  const jobId = searchParams.get("jobId");
  if (jobId) {
    const job = MangaPreTranslateManager.getJob(jobId);
    if (!job) {
      return NextResponse.json({ success: false, message: "Không tìm thấy tiến trình dịch sẵn." }, { status: 404 });
    }
    return NextResponse.json({ success: true, job });
  }

  return NextResponse.json({
    success: true,
    jobs: MangaPreTranslateManager.listJobs(),
  });
}

export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    const storyId = typeof body?.storyId === "string" ? body.storyId.trim() : "";
    const targetLang = typeof body?.targetLang === "string" && body.targetLang.trim() ? body.targetLang.trim() : "vi";
    const maxChapters = Number(body?.maxChapters) > 0 ? Math.min(200, Math.floor(Number(body.maxChapters))) : 0;

    if (!storyId) {
      return NextResponse.json({ success: false, message: "Thiếu mã bộ truyện (storyId)." }, { status: 400 });
    }

    const job = await MangaPreTranslateManager.startStoryPreTranslate({
      storyId,
      targetLang,
      maxChapters,
    });

    return NextResponse.json({ success: true, job });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || "Không thể khởi chạy dịch sẵn truyện tranh." },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  const jobId = searchParams.get("jobId") || "";
  if (!jobId) {
    return NextResponse.json({ success: false, message: "Thiếu jobId." }, { status: 400 });
  }
  const cancelled = MangaPreTranslateManager.cancelJob(jobId);
  return NextResponse.json({ success: cancelled });
}
