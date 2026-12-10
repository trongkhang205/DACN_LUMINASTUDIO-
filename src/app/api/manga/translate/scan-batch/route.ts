import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { executeMangaScanBatch } from "@/lib/manga-scan-batch-core";

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const rl = checkRateLimit(`scan-batch:${(session.user as any).id}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Bạn thao tác quá nhanh, thử lại sau ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = await req.json();
    const pages = body?.pages;
    if (!Array.isArray(pages) || pages.length === 0 || pages.length > 6) {
      return NextResponse.json({ success: false, message: "Batch hợp lệ từ 1 đến 6 trang" }, { status: 400 });
    }

    const out = await executeMangaScanBatch({
      pages,
      sourceLang: body.sourceLang || "auto",
      targetLang: body.targetLang || "vi",
      storyId: body.storyId,
      chapterId: body.chapterId,
      qualityMode: body.qualityMode || "fast",
      forceRefresh: Boolean(body.forceRefresh),
      prevContext: body.prevContext || "",
      textStyle: body.textStyle || null,
      signal: req.signal,
    });

    return NextResponse.json({
      success: true,
      elapsedMs: out.elapsedMs,
      results: out.results,
    });
  } catch (error: any) {
    if (error?.name === "AbortError" || req.signal.aborted) {
      return NextResponse.json({ success: false, message: "Request aborted" }, { status: 499 });
    }
    console.error("[scan-batch] Error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Lỗi dịch lô truyện tranh" },
      { status: 500 }
    );
  }
}
