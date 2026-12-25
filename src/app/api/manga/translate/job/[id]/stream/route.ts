import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { verifyChapterAccess } from "@/lib/auth-utils";
import { MangaTranslationService } from "@/services/MangaTranslationService";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
  }

  const { id } = await params;

  // [V37-H20] Xác thực quyền truy cập chương truyện trước khi mở SSE stream
  const initialJob =
    (await MangaTranslationService.getJob(id)) ||
    (await MangaTranslationService.getLatestJobByChapter(id));
  if (initialJob?.chapterId && initialJob.chapterId !== "comic_studio") {
    const access = await verifyChapterAccess(initialJob.chapterId);
    if (!access.allowed) {
      return NextResponse.json({ message: access.message || "Không có quyền truy cập" }, { status: 404 });
    }
  }

  const encoder = new TextEncoder();
  let closed = false;
  let interval: ReturnType<typeof setInterval> | null = null;
  let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;

  const safeClose = () => {
    if (closed) return;
    closed = true;
    if (interval) {
      clearInterval(interval);
      interval = null;
    }
    try {
      streamController?.close();
    } catch {}
  };

  const stream = new ReadableStream({
    async start(controller) {
      streamController = controller;

      const send = (payload: Record<string, unknown>) => {
        if (closed || req.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          safeClose();
        }
      };

      req.signal.addEventListener("abort", safeClose, { once: true });

      let ticks = 0;
      const maxTicks = 120;

      const poll = async () => {
        if (closed || req.signal.aborted) return true;
        try {
          ticks++;
          const job =
            (await MangaTranslationService.getJob(id)) ||
            (await MangaTranslationService.getLatestJobByChapter(id));

          if (closed || req.signal.aborted) return true;

          if (!job) {
            send({ status: "NOT_FOUND", progress: 0 });
            safeClose();
            return true;
          }

          const total = Math.max(1, job.totalPages || 0);
          const done = job.donePages || 0;
          const progress = Math.min(100, Math.round((done / total) * 100));

          send({
            jobId: job.id,
            status: job.status,
            donePages: done,
            totalPages: job.totalPages,
            progress,
            updatedAt: job.updatedAt,
          });

          if (
            job.status === "COMPLETED" ||
            job.status === "FAILED" ||
            job.status === "PARTIAL" ||
            ticks >= maxTicks
          ) {
            safeClose();
            return true;
          }
        } catch {
          send({ status: "ERROR", message: "Lỗi đồng bộ tiến trình dịch" });
          safeClose();
          return true;
        }
        return false;
      };

      const doneNow = await poll();
      if (doneNow || closed) return;

      interval = setInterval(async () => {
        const finished = await poll();
        if (finished && interval) {
          clearInterval(interval);
          interval = null;
        }
      }, 2500);
    },
    cancel() {
      // [V37-H20] Dọn sạch interval ngay lập tức khi client đóng stream, không để zombie Prisma poll!
      safeClose();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
