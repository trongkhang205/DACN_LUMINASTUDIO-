import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateComicFromOnePrompt, slicePromptScriptForPage } from "@/lib/studio/comic-ai";
import { attachStoryboardEventBindings, buildServerProjectLedger } from "@/lib/studio/scene-continuity";
import { checkPromptSafety } from "@/lib/studio/styles";
import { z } from "zod";

const OnePromptSchema = z.object({
  ideaPromptVi: z
    .string()
    .trim()
    .min(6, "Hãy nhập ít nhất 1 câu ý tưởng truyện tranh (tối thiểu 6 ký tự).")
    .max(200_000, "Kịch bản quá lớn (tối đa 200.000 ký tự mỗi lần gửi)."),
  artStyle: z.string().trim().default("manhwa_color"),
  panelCount: z.number().int().min(1).max(8).default(4),
  projectId: z.string().optional(),
  targetComicChapterId: z.string().uuid().optional(),
  previousEpisodeSummary: z.string().max(5_000).optional(),
  storyBibleVi: z.string().max(100_000).optional(),
  lockedEnvironmentAnchorEn: z.string().max(300).optional(),
  episodeNumber: z.number().int().min(1).max(100).optional().default(1),
  pageNumber: z.number().int().min(1).max(8).optional().default(1),
  totalPages: z.number().int().min(1).max(8).optional().default(1),
  selectedCharacterIds: z.array(z.string()).optional(),
  scriptQualityMode: z.enum(["mangaka_hybrid", "local_offline"]).optional().default("mangaka_hybrid"),
  voiceBible: z.any().optional(),
  continuityLedger: z.any().optional(),
});

/**
 * 1-PROMPT COMIC FACTORY:
 * Chỉ từ 1 câu ý tưởng ngắn -> lumina-story:4b sáng tác trọn bộ kịch bản 4 hồi + dàn nhân vật
 * (hỗ trợ tạo Tập 2, Tập 3 liên hoàn giữ nguyên dàn diễn viên!)
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để dùng Xưởng Tạo Truyện Tranh từ 1 câu Prompt." },
        { status: 401 }
      );
    }

    const rl = checkRateLimit(`studio-1prompt:${userId}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Bạn thao tác quá nhanh, vui lòng chờ ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const parsed = OnePromptSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Ý tưởng không hợp lệ." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const safety = checkPromptSafety(body.ideaPromptVi);
    if (!safety.safe) {
      return NextResponse.json({ success: false, message: safety.reason }, { status: 400 });
    }

    let existingCast: Array<{
      id: string;
      name: string;
      appearancePromptEn: string;
      personality?: string | null;
    }> = [];

    let projectStoryBible = body.storyBibleVi || "";
    let serverLedgerData: ReturnType<typeof buildServerProjectLedger> | null = null;

    if (body.projectId) {
      const project = await prisma.studioProject.findUnique({
        where: { id: body.projectId },
        include: { characters: true, comicChapters: { orderBy: { chapterNumber: "asc" } } },
      });
      if (project && project.userId === userId) {
        serverLedgerData = buildServerProjectLedger({
          characters: project.characters,
          comicChapters: project.comicChapters,
        });
        if (!projectStoryBible && project.description) {
          projectStoryBible = project.description;
        }
        const lowerIdea = `${body.ideaPromptVi} ${body.previousEpisodeSummary || ""}`.toLowerCase();
        // CHỈ nạp nhân vật cũ khi người dùng CHỦ ĐỘNG chọn (selectedCharacterIds) HOẶC tên nhân vật có trong ý tưởng / tập trước!
        existingCast = project.characters
          .filter((c) => {
            if (body.selectedCharacterIds && body.selectedCharacterIds.length > 0) {
              return body.selectedCharacterIds.includes(c.id);
            }
            const nameLow = (c.name || "").trim().toLowerCase();
            return nameLow.length >= 2 && lowerIdea.includes(nameLow);
          })
          .map((c) => ({
            id: c.id,
            name: c.name,
            appearancePromptEn: c.appearancePromptEn,
            personality: c.personality,
          }));
      }
    }

    const sliced = slicePromptScriptForPage(
      body.ideaPromptVi,
      body.pageNumber || body.episodeNumber || 1,
      body.totalPages || 1
    );

    const script = await generateComicFromOnePrompt({
      ideaPromptVi: sliced.pageText,
      artStyleId: body.artStyle,
      panelCount: body.panelCount,
      existingCast,
      previousEpisodeSummary: body.previousEpisodeSummary,
      storyBibleVi: projectStoryBible || undefined,
      lockedEnvironmentAnchorEn: body.lockedEnvironmentAnchorEn || undefined,
      episodeNumber: body.episodeNumber,
      pageNumber: body.pageNumber,
      totalPages: body.totalPages,
      scriptQualityMode: body.scriptQualityMode,
      voiceBible: body.voiceBible || undefined,
      continuityLedger: body.continuityLedger || undefined,
    });

    const boundScript = {
      ...script,
      timelineVersion: serverLedgerData?.hasLedgerEvents ? serverLedgerData.serverTimelineVersion : null,
      panels: attachStoryboardEventBindings(script.panels || [], serverLedgerData, body.targetComicChapterId ?? null),
    };

    return NextResponse.json({
      success: true,
      script: boundScript,
      episodeNumber: body.episodeNumber,
      pageNumber: body.pageNumber,
      detectedPages: sliced.detectedPages,
    });
  } catch (err) {
    console.error("[API Studio One-Prompt Comic] Error:", err);
    return NextResponse.json(
      { success: false, message: "AI chưa tạo được kịch bản từ câu prompt này, vui lòng thử lại." },
      { status: 500 }
    );
  }
}
