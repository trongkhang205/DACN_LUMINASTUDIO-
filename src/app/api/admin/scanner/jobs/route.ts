import { NextRequest, NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { isSafeExternalUrl } from "@/lib/url-security";
import { CrawlJobManager } from "@/services/CrawlJobManager";

export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;

  const jobs = CrawlJobManager.list();
  return NextResponse.json({
    success: true,
    runningCount: jobs.filter((j) => j.status === "RUNNING").length,
    queuedCount: jobs.filter((j) => j.status === "QUEUED").length,
    jobs,
  });
}

export async function POST(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const body = await req.json();
    const {
      url,
      rebuild = false,
      customCookie = "",
      storyType = 0,
      customChapterSelector = "",
      customContentSelector = "",
      requireApproval = false,
    } = body;

    if (!url || typeof url !== "string") {
      return NextResponse.json({ success: false, message: "URL không được để trống" }, { status: 400 });
    }

    const urlCheck = await isSafeExternalUrl(url.trim());
    if (!urlCheck.safe) {
      return NextResponse.json(
        { success: false, message: `URL không được phép: ${urlCheck.reason}` },
        { status: 403 }
      );
    }

    const job = CrawlJobManager.enqueue({
      url: url.trim(),
      rebuild: Boolean(rebuild),
      customCookie: String(customCookie || ""),
      storyType: Number(storyType) === 1 ? 1 : 0,
      customChapterSelector: String(customChapterSelector || ""),
      customContentSelector: String(customContentSelector || ""),
      requireApproval: Boolean(requireApproval),
      userAgent: req.headers.get("user-agent") || undefined,
    });

    return NextResponse.json({
      success: true,
      message: "Đã đưa vào hàng đợi cào nền thành công!",
      job,
    });
  } catch (error) {
    console.error("[Scanner Jobs POST] Error:", error);
    return NextResponse.json({ success: false, message: "Không thể khởi tạo tác vụ cào nền" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const clearFinished = searchParams.get("clearFinished");

  if (clearFinished === "1") {
    const removed = CrawlJobManager.clearFinished();
    return NextResponse.json({ success: true, removed });
  }

  if (!id) {
    return NextResponse.json({ success: false, message: "Thiếu id tác vụ" }, { status: 400 });
  }

  const ok = CrawlJobManager.cancel(id);
  return NextResponse.json({ success: ok });
}
