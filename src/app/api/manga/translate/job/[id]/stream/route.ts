import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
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
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      let ticks = 0;
      const maxTicks = 120; // Tối đa 5 phút SSE (poll mỗi 2.5s giảm 60% tải DB)

      const poll = async () => {
        try {
          ticks++;
          const job =
            (await MangaTranslationService.getJob(id)) ||
            (await MangaTranslationService.getLatestJobByChapter(id));

          if (!job) {
            send({ status: "NOT_FOUND", progress: 0 });
            controller.close();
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

          if (job.status === "COMPLETED" || job.status === "FAILED" || ticks >= maxTicks) {
            controller.close();
            return true;
          }
        } catch (err: any) {
          send({ status: "ERROR", message: err?.message || "SSE stream error" });
          controller.close();
          return true;
        }
        return false;
      };

      const doneNow = await poll();
      if (doneNow) return;

      const interval = setInterval(async () => {
        const finished = await poll();
        if (finished) clearInterval(interval);
      }, 2500);

      req.signal.addEventListener("abort", () => {
        clearInterval(interval);
        try {
          controller.close();
        } catch {}
      });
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
