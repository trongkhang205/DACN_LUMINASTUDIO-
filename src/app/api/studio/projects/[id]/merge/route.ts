import { ChapterTargetError, guardProjectWrite } from "@/lib/studio/chapter-target";
import { CatalogConflict } from "@/lib/studio/catalog-sync";
import { productionBusy } from "@/lib/studio/chapter-execution";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { validateProjectMergeCompatibility } from "@/lib/studio/chapter-rules";
import { z } from "zod";

const MergeProjectSchema = z.object({
  sourceProjectId: z.string().min(1),
  deleteSourceAfterMerge: z.boolean().optional().default(true),
  mergeAsNewChapter: z.boolean().optional().default(true),
  targetChapterId: z.string().optional().nullable(),
});

/**
 * [V37-T5.1] POST /api/studio/projects/[id]/merge
 * Gộp bộ truyện nguồn (`sourceProjectId`) vào bộ truyện đích (`[id]`) theo luật an toàn kiểu:
 * - COMIC_* ↔ COMIC_* (giữ nguyên các Chap hoặc gom thành Chap mới nối tiếp + gộp dàn nhân vật không trùng tên)
 * - NOVEL_ORIGINAL ↔ NOVEL_ORIGINAL (nối tiếp các chương tiểu thuyết)
 * - CHARACTER_PACK → COMIC_* (nạp dàn nhân vật khóa vào bộ truyện tranh đích)
 * - CẤM TUYỆT ĐỐI COMIC ↔ NOVEL!
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: targetProjectId } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const parsed = MergeProjectSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Thiếu bộ truyện nguồn cần gộp." }, { status: 400 });
    }
    const { sourceProjectId, deleteSourceAfterMerge, mergeAsNewChapter, targetChapterId } = parsed.data;
    if (sourceProjectId === targetProjectId) {
      return NextResponse.json({ success: false, message: "Không thể gộp bộ truyện vào chính nó." }, { status: 400 });
    }

    const [target, source] = await Promise.all([
      prisma.studioProject.findUnique({
        where: { id: targetProjectId },
        include: {
          comicChapters: { orderBy: { chapterNumber: "asc" } },
          pages: { orderBy: { pageNumber: "asc" } },
          novelChapters: { orderBy: { chapterNumber: "asc" } },
          characters: true,
        },
      }),
      prisma.studioProject.findUnique({
        where: { id: sourceProjectId },
        include: {
          comicChapters: {
            orderBy: { chapterNumber: "asc" },
            include: { pages: { orderBy: { pageNumber: "asc" } } },
          },
          pages: { orderBy: { pageNumber: "asc" } },
          novelChapters: { orderBy: { chapterNumber: "asc" } },
          characters: true,
        },
      }),
    ]);

    if (!target || !source) {
      return NextResponse.json({ success: false, message: "Không tìm thấy một trong hai bộ truyện." }, { status: 404 });
    }
    if (target.userId !== userId || source.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn chỉ có thể gộp các bộ truyện của chính mình." }, { status: 403 });
    }

    const production = await prisma.studioRenderJob.findMany({
      where:{projectId:{in:[source.id,target.id]},jobType:"chapter_production"},select:{status:true},
    });
    if (production.some(j=>productionBusy(j.status))) {
      return NextResponse.json({success:false,message:"Hãy hoàn tất hoặc hủy tác vụ Chap trước."},{status:409});
    }

    const compat = validateProjectMergeCompatibility(source.workType, target.workType);
    if (!compat.allowed) {
      return NextResponse.json({ success: false, message: compat.reason }, { status: 400 });
    }

    const summary = await prisma.$transaction(async (tx) => {
      for (const id of [source.id, target.id].sort()) await guardProjectWrite(tx, id,userId);
      const current = await tx.studioProject.findUnique({
        where: { id: source.id },
        select: { publishedStoryId: true, comicChapters: { where: { publishedChapterId: { not: null } }, take: 1 } },
      });
      if (!current || current.publishedStoryId || current.comicChapters.length) {
        throw new CatalogConflict("Không thể chuyển bộ truyện đã liên kết với Kho Chính sang bộ khác.");
      }
      const existingCharNames = new Set(target.characters.map((c) => c.name.trim().toLowerCase()));
      let movedChars = 0;
      let movedChapters = 0;
      let movedPages = 0;

      // 1. Gộp nhân vật không trùng tên
      for (const ch of source.characters) {
        const key = ch.name.trim().toLowerCase();
        if (existingCharNames.has(key)) continue;
        existingCharNames.add(key);
        if (compat.mode === "pack_to_comic" && !deleteSourceAfterMerge) {
          await tx.studioCharacter.create({
            data: {
              projectId: target.id,
              userId,
              name: ch.name,
              alias: ch.alias,
              role: ch.role,
              userPromptVi: ch.userPromptVi,
              personality: ch.personality,
              catchphrase: ch.catchphrase,
              appearancePromptEn: ch.appearancePromptEn,
              negativePromptEn: ch.negativePromptEn,
              avatarUrl: ch.avatarUrl,
              variantsJson: ch.variantsJson,
              seed: ch.seed,
              allowRemix: ch.allowRemix,
            },
          });
        } else {
          await tx.studioCharacter.update({
            where: { id: ch.id },
            data: { projectId: target.id },
          });
        }
        movedChars++;
      }

      // 2A. Gộp Truyện Tranh → Truyện Tranh
      if (compat.mode === "comic_to_comic") {
        let nextChapNum = Math.floor(
          target.comicChapters.reduce((m, c) => Math.max(m, c.chapterNumber), 0)
        ) + 1;
        let nextPageNum = target.pages.reduce((m, p) => Math.max(m, p.pageNumber), 0) + 1;

        if (!mergeAsNewChapter && targetChapterId) {
          const destChap = target.comicChapters.find((c) => c.id === targetChapterId);
          if (destChap) {
            for (const pg of source.pages) {
              await tx.studioComicPage.update({
                where: { id: pg.id },
                data: {
                  projectId: target.id,
                  chapterId: destChap.id,
                  chapterNumber: Math.max(0, destChap.chapterNumber),
                  pageNumber: nextPageNum++,
                },
              });
              movedPages++;
            }
          }
        } else if (source.comicChapters.length > 0) {
          for (const srcChap of source.comicChapters) {
            const assignedNum = nextChapNum++;
            const newChap = await tx.studioComicChapter.create({
              data: {
                projectId: target.id,
                userId,
                chapterNumber: assignedNum,
                chapterKind: srcChap.chapterKind,
                arcTitle: srcChap.arcTitle || source.title,
                readingMode: srcChap.readingMode,
                title: srcChap.title,
                summaryVi: srcChap.summaryVi,
                sourcePromptVi: srcChap.sourcePromptVi,
                colorMood: srcChap.colorMood,
                plannedPages: Math.max(1, srcChap.pages.length || srcChap.plannedPages),
                thumbnailUrl: srcChap.thumbnailUrl,
                status: srcChap.status,
                continuityLedgerJson: srcChap.continuityLedgerJson,
              },
            });
            for (const pg of srcChap.pages) {
              await tx.studioComicPage.update({
                where: { id: pg.id },
                data: {
                  projectId: target.id,
                  chapterId: newChap.id,
                  chapterNumber: assignedNum,
                  pageNumber: nextPageNum++,
                },
              });
              movedPages++;
            }
            movedChapters++;
          }
          // Các trang lẻ chưa có chapterId (nếu có)
          const loosePages = source.pages.filter((p) => !p.chapterId);
          if (loosePages.length > 0) {
            const assignedNum = nextChapNum++;
            const looseChap = await tx.studioComicChapter.create({
              data: {
                projectId: target.id,
                userId,
                chapterNumber: assignedNum,
                chapterKind: "MAIN",
                title: source.title,
                plannedPages: loosePages.length,
                thumbnailUrl: loosePages.find((p) => p.composedImageUrl)?.composedImageUrl || null,
                status: "COMPLETED",
              },
            });
            for (const pg of loosePages) {
              await tx.studioComicPage.update({
                where: { id: pg.id },
                data: {
                  projectId: target.id,
                  chapterId: looseChap.id,
                  chapterNumber: assignedNum,
                  pageNumber: nextPageNum++,
                },
              });
              movedPages++;
            }
            movedChapters++;
          }
        } else if (source.pages.length > 0) {
          const assignedNum = nextChapNum++;
          const newChap = await tx.studioComicChapter.create({
            data: {
              projectId: target.id,
              userId,
              chapterNumber: assignedNum,
              chapterKind: "MAIN",
              title: source.title,
              plannedPages: source.pages.length,
              thumbnailUrl: source.pages.find((p) => p.composedImageUrl)?.composedImageUrl || null,
              status: "COMPLETED",
            },
          });
          for (const pg of source.pages) {
            await tx.studioComicPage.update({
              where: { id: pg.id },
              data: {
                projectId: target.id,
                chapterId: newChap.id,
                chapterNumber: assignedNum,
                pageNumber: nextPageNum++,
              },
            });
            movedPages++;
          }
          movedChapters++;
        }
      }

      // 2B. Gộp Tiểu thuyết → Tiểu thuyết
      if (compat.mode === "novel_to_novel") {
        let nextNum = target.novelChapters.reduce((m, c) => Math.max(m, c.chapterNumber), 0) + 1;
        for (const nc of source.novelChapters) {
          await tx.studioNovelChapter.update({
            where: { id: nc.id },
            data: {
              projectId: target.id,
              chapterNumber: nextNum++,
            },
          });
          movedChapters++;
        }
      }

      // 3. Xóa bộ nguồn nếu được yêu cầu (trừ gói nhân vật giữ bản gốc)
      if (deleteSourceAfterMerge && compat.mode !== "pack_to_comic") {
        await tx.studioRenderJob.updateMany({where:{projectId:source.id},data:{projectId:null}});
        await tx.studioProject.delete({ where: { id: source.id } });
      }

      return { movedChapters, movedPages, movedChars };
    });

    return NextResponse.json({
      success: true,
      mode: compat.mode,
      ...summary,
      message:
        compat.mode === "pack_to_comic"
          ? `Đã nạp ${summary.movedChars} nhân vật từ "${source.title}" vào "${target.title}"!`
          : `Đã gộp "${source.title}" vào "${target.title}" (${summary.movedChapters} chap, ${summary.movedPages} trang, ${summary.movedChars} nhân vật)!`,
    });
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    if (err instanceof CatalogConflict) return err.response();
    console.error("[API Studio Project Merge] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể gộp bộ truyện lúc này." }, { status: 500 });
  }
}
