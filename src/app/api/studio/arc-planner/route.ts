import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { checkPromptSafety } from "@/lib/studio/styles";
import {
  detectMetaArcPrompt,
  generateArcChapterScript,
  parseMetaArcBrief,
  ParsedMetaArcPlan,
} from "@/lib/studio/arc-planner";
import { z } from "zod";

const PlanArcSchema = z.object({
  action: z.literal("plan_arc"),
  promptVi: z.string().trim().min(20).max(200_000),
  projectId: z.string().optional(),
});

const WriteChapterSchema = z.object({
  action: z.literal("write_chapter"),
  arcPlan: z.any(),
  chapterNumber: z.number().int().min(1).max(30),
  previousChapterSummary: z.string().max(4_000).optional(),
  previousLedger: z.any().optional(),
  scriptQualityMode: z.enum(["mangaka_hybrid", "local_offline"]).optional().default("mangaka_hybrid"),
  pagesCount: z.number().int().min(1).max(6).optional(),
  panelsPerPage: z.number().int().min(3).max(5).optional(),
});

const ArcPlannerRequestSchema = z.discriminatedUnion("action", [
  PlanArcSchema,
  WriteChapterSchema,
]);

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để sử dụng Đạo diễn Đa Chương." },
        { status: 401 }
      );
    }

    const rl = checkRateLimit(`studio-arc-planner:${userId}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Thao tác quá nhanh, vui lòng chờ ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const parsed = ArcPlannerRequestSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu yêu cầu Đạo diễn Đa Chương chưa hợp lệ." },
        { status: 400 }
      );
    }

    const body = parsed.data;

    if (body.action === "plan_arc") {
      const safety = checkPromptSafety(body.promptVi);
      if (!safety.safe) {
        return NextResponse.json({ success: false, message: safety.reason }, { status: 400 });
      }

      const detection = detectMetaArcPrompt(body.promptVi);
      const arcPlan = parseMetaArcBrief(body.promptVi);

      // Nếu đang gắn với 1 bộ truyện cụ thể -> cập nhật Series Bible vào description (không đổi schema DB!)
      if (body.projectId) {
        const proj = await prisma.studioProject.findUnique({ where: { id: body.projectId } });
        if (proj && proj.userId === userId) {
          await prisma.studioProject
            .update({
              where: { id: proj.id },
              data: {
                description: arcPlan.seriesBibleVi.slice(0, 100_000),
              },
            })
            .catch(() => {});
        }
      }

      return NextResponse.json({
        success: true,
        detection,
        arcPlan,
      });
    }

    // action === "write_chapter"
    const arcPlan = body.arcPlan as ParsedMetaArcPlan;
    if (!arcPlan || !Array.isArray(arcPlan.chapters) || arcPlan.chapters.length === 0) {
      return NextResponse.json(
        { success: false, message: "Thiếu dữ liệu đề cương bộ truyện (arcPlan)." },
        { status: 400 }
      );
    }

    const result = await generateArcChapterScript({
      arcPlan,
      chapterNumber: body.chapterNumber,
      previousChapterSummary: body.previousChapterSummary,
      previousLedger: body.previousLedger || undefined,
      scriptQualityMode: body.scriptQualityMode,
      pagesCount: body.pagesCount,
      panelsPerPage: body.panelsPerPage,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    console.error("[API Studio Arc Planner] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể biên kịch chương này lúc này, vui lòng thử lại." },
      { status: 500 }
    );
  }
}
