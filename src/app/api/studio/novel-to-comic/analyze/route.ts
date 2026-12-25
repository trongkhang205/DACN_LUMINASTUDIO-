import { getChapterText } from "@/lib/chapter-translation-cache";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { analyzeNovelExcerptToComic, splitChapterIntoPageChunks } from "@/lib/studio/comic-ai";
import { attachStoryboardEventBindings, buildServerProjectLedger } from "@/lib/studio/scene-continuity";
import { checkPromptSafety } from "@/lib/studio/styles";
import { z } from "zod";

const AnalyzeSchema = z.object({
  projectId: z.string().optional(),
  title: z.string().trim().max(200).optional(),
  artStyle: z.string().trim().default("manhwa_color"),
  panelCount: z.number().int().min(1).max(8).default(4),
  chapterId: z.string().optional(),
  targetComicChapterId: z.string().uuid().optional(),
  excerpt: z.string().trim().max(200_000).optional(),
  selectedCharacterIds: z.array(z.string()).optional(),
  pageNumber: z.number().int().min(1).max(8).optional().default(1),
  totalPages: z.number().int().min(1).max(8).optional().default(1),
  previousPageSummary: z.string().max(5_000).optional(),
  storyBibleVi: z.string().max(100_000).optional(),
  lockedEnvironmentAnchorEn: z.string().max(300).optional(),
  scriptQualityMode: z.enum(["mangaka_hybrid", "local_offline"]).optional().default("mangaka_hybrid"),
  voiceBible: z.any().optional(),
  continuityLedger: z.any().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để dùng Đạo diễn Truyện tranh AI." },
        { status: 401 }
      );
    }

    const rl = checkRateLimit(`studio-analyze:${userId}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Bạn phân tích quá nhanh, vui lòng chờ ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const parsed = AnalyzeSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu đầu vào chưa hợp lệ." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    let textToAnalyze = body.excerpt || "";
    let effectiveTitle = body.title || "";

    if (!textToAnalyze && body.chapterId) {
      const ch = await prisma.chapter.findUnique({
        where: { id: body.chapterId },
        include: { story: { select: { title: true } } },
      });
      if (ch) {
        const current = await getChapterText(ch.id);
        textToAnalyze = (current?.contentTranslated || current?.contentOriginal || "")
          .replace(/<[^>]+>/g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim()
          .slice(0, 24000);
        if (!effectiveTitle) {
          effectiveTitle = `${ch.story?.title || "Truyện"} — Chương ${ch.chapterNumber}`;
        }
      }
    }

    if (textToAnalyze.trim().length < 25) {
      return NextResponse.json(
        {
          success: false,
          message: "Vui lòng chọn chương truyện hoặc nhập ít nhất 25 ký tự nội dung tiểu thuyết.",
        },
        { status: 400 }
      );
    }

    const safety = checkPromptSafety(textToAnalyze);
    if (!safety.safe) {
      return NextResponse.json({ success: false, message: safety.reason }, { status: 400 });
    }

    // Nạp dàn nhân vật đã khóa ngoại hình từ Project hiện tại (nếu có)
    let existingCast: Array<{
      id: string;
      name: string;
      appearancePromptEn: string;
      personality?: string | null;
      avatarUrl?: string | null;
    }> = [];
    let effectiveStyle = body.artStyle;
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
        effectiveStyle = body.artStyle || project.artStyle;
        if (!projectStoryBible && project.description) {
          projectStoryBible = project.description;
        }
        const lowerExcerpt = textToAnalyze.toLowerCase();
        // CHỈ nạp nhân vật cũ khi người dùng CHỦ ĐỘNG chọn (selectedCharacterIds) HOẶC tên nhân vật đó thực sự có mặt trong đoạn tiểu thuyết!
        // Tránh lỗi nhân vật của bộ truyện cũ (như Hikari Shinra) tự nhảy vào truyện tiên hiệp khác!
        existingCast = project.characters
          .filter((c) => {
            if (body.selectedCharacterIds && body.selectedCharacterIds.length > 0) {
              return body.selectedCharacterIds.includes(c.id);
            }
            const charNameLow = (c.name || "").trim().toLowerCase();
            return charNameLow.length >= 2 && lowerExcerpt.includes(charNameLow);
          })
          .map((c) => ({
            id: c.id,
            name: c.name,
            appearancePromptEn: c.appearancePromptEn,
            personality: c.personality,
            avatarUrl: c.avatarUrl,
          }));
      }
    }

    // Chia chương dài thành đúng phân đoạn Trang pageNumber/totalPages để chuyển thể trọn chương không bị cắt bỏ!
    const chunks = splitChapterIntoPageChunks(textToAnalyze, body.totalPages);
    const activePageIdx = Math.max(0, Math.min(chunks.length - 1, (body.pageNumber || 1) - 1));
    const activeChunk = chunks[activePageIdx] || textToAnalyze.slice(0, 3800);
    const effectiveTotalPages = chunks.length;

    const script = await analyzeNovelExcerptToComic({
      excerpt: activeChunk,
      title:
        effectiveTotalPages > 1
          ? `${effectiveTitle || "Chuyển thể"} (Trang ${activePageIdx + 1}/${effectiveTotalPages})`
          : effectiveTitle || undefined,
      artStyleId: effectiveStyle,
      panelCount: body.panelCount,
      existingCast,
      pageNumber: activePageIdx + 1,
      totalPages: effectiveTotalPages,
      previousPageSummary: body.previousPageSummary,
      storyBibleVi: projectStoryBible || undefined,
      lockedEnvironmentAnchorEn: body.lockedEnvironmentAnchorEn || undefined,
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
      matchedCastCount: existingCast.length,
      pageNumber: activePageIdx + 1,
      totalPages: effectiveTotalPages,
      recommendedPages: Math.max(1, Math.min(5, Math.ceil(textToAnalyze.length / 1800))),
    });
  } catch (err) {
    console.error("[API Studio Analyze Novel] Error:", err);
    return NextResponse.json(
      { success: false, message: "AI phân tích tiểu thuyết gặp sự cố, vui lòng thử lại." },
      { status: 500 }
    );
  }
}
