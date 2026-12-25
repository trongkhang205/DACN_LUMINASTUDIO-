import { ChapterTargetError, resolveChapterTarget, guardProjectWrite } from "@/lib/studio/chapter-target";
import { CatalogConflict, lockProject } from "@/lib/studio/catalog-sync";
import { pendingStatuses } from "@/lib/studio/chapter-execution";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deleteUnusedStudioImage } from "@/lib/studio/page-assets";
import { collectPageAssetUrls } from "@/lib/studio/page-payload";
import { z } from "zod";

const CreateChapterSchema = z.object({
  action: z.literal("create").default("create"),
  chapterNumber: z.number().min(0).max(9999).optional(),
  chapterKind: z.enum(["PROLOGUE", "MAIN", "EXTRA", "SPECIAL"]).default("MAIN"),
  arcTitle: z.string().trim().max(240).optional().nullable(),
  readingMode: z.enum(["manga_page", "webtoon_scroll"]).default("manga_page"),
  title: z.string().trim().min(1).max(200),
  summaryVi: z.string().trim().max(5000).optional().nullable(),
  sourcePromptVi: z.string().max(100_000).optional().nullable(),
  colorMood: z.string().trim().max(240).optional().nullable(),
  plannedPages: z.number().int().min(1).max(200).default(4),
  status: z.enum(["DRAFT", "STORYBOARDED", "RENDERING", "COMPLETED", "PUBLISHED"]).default("DRAFT"),
  continuityLedgerJson: z.string().max(40_000).optional().nullable(),
});

const SplitChapterSchema = z.object({
  action: z.literal("split"),
  chapterId: z.string().min(1),
  splitAtPageNumber: z.number().int().min(2),
  newChapterTitle: z.string().trim().min(1).max(200).optional(),
  newChapterNumber: z.number().min(0).max(9999).optional(),
  newChapterKind: z.enum(["PROLOGUE", "MAIN", "EXTRA", "SPECIAL"]).default("MAIN"),
});

const MergeChapterSchema = z.object({
  action: z.literal("merge"),
  sourceChapterId: z.string().min(1),
  targetChapterId: z.string().min(1),
});

const ReorderPagesSchema = z.object({
  action: z.literal("reorder_pages"),
  pageOrders: z
    .array(
      z.object({
        pageId: z.string().min(1),
        chapterId: z.string().min(1).optional().nullable(),
        pageNumber: z.number().int().min(1),
      })
    )
    .min(1)
    .max(500),
});

const UpdateChapterSchema = z.object({
  chapterId: z.string().min(1),
  chapterNumber: z.number().min(0).max(9999).optional(),
  chapterKind: z.enum(["PROLOGUE", "MAIN", "EXTRA", "SPECIAL"]).optional(),
  arcTitle: z.string().trim().max(240).optional().nullable(),
  readingMode: z.enum(["manga_page", "webtoon_scroll"]).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  summaryVi: z.string().trim().max(5000).optional().nullable(),
  sourcePromptVi: z.string().max(100_000).optional().nullable(),
  colorMood: z.string().trim().max(240).optional().nullable(),
  plannedPages: z.number().int().min(1).max(200).optional(),
  thumbnailUrl: z.string().max(1000).optional().nullable(),
  status: z.enum(["DRAFT", "STORYBOARDED", "RENDERING", "COMPLETED", "PUBLISHED"]).optional(),
  continuityLedgerJson: z.string().max(40_000).optional().nullable(),
});

const NovelSplitSchema = z.object({
  action: z.literal("split_novel"),
  novelChapterId: z.string().min(1),
  splitOffset: z.number().int().min(20),
  newTitle: z.string().trim().min(1).max(200).optional(),
});

const NovelMergeSchema = z.object({
  action: z.literal("merge_novel"),
  sourceNovelChapterId: z.string().min(1),
  targetNovelChapterId: z.string().min(1),
});

async function guardRemoval(tx: import("@prisma/client").Prisma.TransactionClient, projectId: string, id: string) {
  await lockProject(tx, projectId);
  const current = await tx.studioComicChapter.findFirst({ where: { id, projectId } });
  if (!current || current.publishedChapterId || current.status === "PUBLISHED") {
    throw new CatalogConflict("Không thể xóa hoặc gộp Chap đã liên kết với Kho Chính. Hãy giữ Chap này làm đích.");
  }
  // Removing a chapter renumbers pages across the whole project.
  if (await tx.studioRenderJob.count({where:{projectId,jobType:"chapter_production",status:{in:pendingStatuses}}})) {
    throw new CatalogConflict("Hãy hoàn tất hoặc hủy tác vụ Chap trước khi xóa hoặc gộp.");
  }
}

async function renumberProjectComicPages(tx: any, projectId: string) {
  const chapters = await tx.studioComicChapter.findMany({
    where: { projectId },
    orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }],
    include: {
      pages: { orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }] },
    },
  });
  let globalIdx = 1;
  for (const ch of chapters) {
    let firstThumb: string | null = null;
    for (const pg of ch.pages) {
      if (!firstThumb && pg.composedImageUrl) firstThumb = pg.composedImageUrl;
      if (pg.pageNumber !== globalIdx || pg.chapterNumber !== ch.chapterNumber) {
        await tx.studioComicPage.update({
          where: { id: pg.id },
          data: {
            pageNumber: globalIdx,
            chapterNumber: Math.max(0, ch.chapterNumber),
          },
        });
      }
      globalIdx++;
    }
    if (firstThumb && ch.thumbnailUrl !== firstThumb) {
      await tx.studioComicChapter.update({
        where: { id: ch.id },
        data: { thumbnailUrl: firstThumb },
      });
    }
  }
}

function buildPageVersion(pg: {
  id: string;
  chapterId?: string | null;
  pageNumber: number;
  title: string;
  layoutTemplate: string;
  composedImageUrl?: string | null;
  panelsJson: string;
  status: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      [
        pg.id,
        pg.chapterId || "",
        String(pg.pageNumber),
        pg.title,
        pg.layoutTemplate,
        pg.composedImageUrl || "",
        pg.status,
        pg.panelsJson,
      ].join("|")
    )
    .digest("hex")
    .slice(0, 16);
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    const { searchParams } = new URL(req.url);
    const chapterId = searchParams.get("chapterId");

    if (chapterId) {
      const projectMeta = await prisma.studioProject.findUnique({
        where: { id: projectId },
        select: {
          id: true,
          userId: true,
          isPublic: true,
          title: true,
          characters: { orderBy: { createdAt: "desc" } },
        },
      });
      if (!projectMeta) {
        return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
      }
      if (!projectMeta.isPublic && projectMeta.userId !== userId) {
        return NextResponse.json({ success: false, message: "Không có quyền truy cập." }, { status: 403 });
      }
      const chapter = await prisma.studioComicChapter.findFirst({
        where: { id: chapterId, projectId },
        include: { pages: { orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }] } },
      });
      if (!chapter) {
        return NextResponse.json({ success: false, message: "Không tìm thấy Chap." }, { status: 404 });
      }
      if (projectMeta.userId !== userId && chapter.status === "DRAFT") {
        return NextResponse.json({ success: false, message: "Không có quyền xem Chap nháp." }, { status: 403 });
      }

      const knownRaw = searchParams.get("versions") || "";
      const known = new Map<string, string>();
      if (knownRaw) {
        for (const pair of knownRaw.split(",")) {
          const [pid, ver] = pair.split(":");
          if (pid && ver) known.set(pid.trim(), ver.trim());
        }
      }

      const versioned = chapter.pages.map((pg) => ({
        ...pg,
        pageVersion: buildPageVersion(pg),
      }));
      const pageOrder = versioned.map((pg) => pg.id);
      const chapterVersion = crypto
        .createHash("sha256")
        .update(
          [chapter.id, chapter.updatedAt.toISOString(), ...versioned.map((p) => `${p.id}:${p.pageVersion}`)].join("|")
        )
        .digest("hex")
        .slice(0, 16);
      const changedPages = known.size
        ? versioned.filter((pg) => known.get(pg.id) !== pg.pageVersion)
        : versioned;

      const { pages: _omitPages, ...chapterInfo } = chapter;
      void _omitPages;
      return NextResponse.json({
        success: true,
        projectTitle: projectMeta.title,
        chapter: chapterInfo,
        chapterVersion,
        pageOrder,
        pages: changedPages,
        characters: projectMeta.characters,
      });
    }

    const project = await prisma.studioProject.findUnique({
      where: { id: projectId },
      include: {
        comicChapters: {
          orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }],
          include: {
            pages: { orderBy: { pageNumber: "asc" } },
          },
        },
        novelChapters: { orderBy: { chapterNumber: "asc" } },
      },
    });

    if (!project) {
      return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
    }
    if (!project.isPublic && project.userId !== userId) {
      return NextResponse.json({ success: false, message: "Không có quyền truy cập." }, { status: 403 });
    }

    const isOwner = project.userId === userId;
    const visibleComicChapters = isOwner
      ? project.comicChapters
      : project.comicChapters.filter((ch) => ch.status !== "DRAFT");

    return NextResponse.json({
      success: true,
      comicChapters: visibleComicChapters,
      novelChapters: project.novelChapters,
    });
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    console.error("[API Studio Chapters GET] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi tải danh sách chap." }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const project = await prisma.studioProject.findUnique({
      where: { id: projectId },
      include: {
        comicChapters: { orderBy: { chapterNumber: "asc" } },
      },
    });
    if (!project) {
      return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
    }
    if (project.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không sở hữu bộ truyện này." }, { status: 403 });
    }

    const rawBody = await req.json().catch(() => ({}));
    const action = rawBody?.action || "create";

    if (action === "create") {
      const parsed = CreateChapterSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, message: parsed.error.issues[0]?.message || "Thông tin chap chưa hợp lệ." },
          { status: 400 }
        );
      }
      const data = parsed.data;
      const maxNum = project.comicChapters.reduce((m, c) => Math.max(m, c.chapterNumber), 0);
      const nextNum =
        data.chapterNumber !== undefined
          ? data.chapterNumber
          : data.chapterKind === "PROLOGUE" && !project.comicChapters.some((c) => c.chapterNumber === 0)
          ? 0
          : Math.floor(maxNum) + 1;

      const clash = project.comicChapters.find((c) => c.chapterNumber === nextNum);
      if (clash) {
        return NextResponse.json(
          { success: false, message: `Chap ${nextNum} đã tồn tại trong bộ truyện này (hãy chọn số khác, ví dụ ${nextNum}.5).` },
          { status: 409 }
        );
      }

      // Tự động kế thừa sổ trí nhớ continuityLedgerJson từ chap liền trước nếu chưa truyền
      const prevChapter = [...project.comicChapters]
        .filter((c) => c.chapterNumber < nextNum && Boolean(c.continuityLedgerJson))
        .pop();

      const chapter = await prisma.studioComicChapter.create({
        data: {
          projectId: project.id,
          userId,
          chapterNumber: nextNum,
          chapterKind: data.chapterKind,
          arcTitle: data.arcTitle || null,
          readingMode: data.readingMode,
          title: data.title,
          summaryVi: data.summaryVi || null,
          sourcePromptVi: data.sourcePromptVi || null,
          colorMood: data.colorMood || null,
          plannedPages: data.plannedPages,
          status: data.status,
          continuityLedgerJson: data.continuityLedgerJson ?? prevChapter?.continuityLedgerJson ?? null,
        },
      });
      return NextResponse.json({ success: true, chapter }, { status: 201 });
    }

    if (action === "split") {
      const parsed = SplitChapterSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json({ success: false, message: "Thông số tách chap chưa hợp lệ." }, { status: 400 });
      }
      const { chapterId, splitAtPageNumber, newChapterTitle, newChapterNumber, newChapterKind } = parsed.data;
      const sourceChap = await prisma.studioComicChapter.findUnique({
        where: { id: chapterId },
        include: { pages: { orderBy: { pageNumber: "asc" } } },
      });
      if (!sourceChap || sourceChap.projectId !== project.id) {
        return NextResponse.json({ success: false, message: "Không tìm thấy chap nguồn." }, { status: 404 });
      }
      const pagesToMove = sourceChap.pages.filter((p) => p.pageNumber >= splitAtPageNumber);
      if (pagesToMove.length === 0 || pagesToMove.length === sourceChap.pages.length) {
        return NextResponse.json(
          { success: false, message: "Điểm tách trang phải nằm giữa danh sách trang của chap này." },
          { status: 400 }
        );
      }

      // Tính số chap mới an toàn (vd 1.5 hoặc N+1 nếu không truyền)
      let candidateNum = newChapterNumber;
      if (candidateNum === undefined) {
        const nextExisting = project.comicChapters.find((c) => c.chapterNumber > sourceChap.chapterNumber);
        if (!nextExisting) {
          candidateNum = Math.floor(sourceChap.chapterNumber) + 1;
        } else {
          const mid = Number(((sourceChap.chapterNumber + nextExisting.chapterNumber) / 2).toFixed(2));
          candidateNum = mid !== sourceChap.chapterNumber && mid !== nextExisting.chapterNumber
            ? mid
            : project.comicChapters.reduce((m, c) => Math.max(m, c.chapterNumber), 0) + 1;
        }
      }

      const newChapter = await prisma.$transaction(async (tx) => {
        await resolveChapterTarget(tx,{projectId:project.id,userId,chapterId});
        const live = await tx.studioComicPage.findMany({where:{projectId:project.id,chapterId},
          orderBy:{pageNumber:"asc"},select:{id:true,updatedAt:true}});
        if (live.length !== sourceChap.pages.length || live.some((item,i) =>
          item.id !== sourceChap.pages[i].id || +item.updatedAt !== +sourceChap.pages[i].updatedAt)) throw new ChapterTargetError();
        if (await tx.studioComicChapter.count({where:{projectId:project.id,chapterNumber:candidateNum}})) throw new ChapterTargetError();
        const created = await tx.studioComicChapter.create({
          data: {
            projectId: project.id,
            userId,
            chapterNumber: candidateNum!,
            chapterKind: newChapterKind,
            arcTitle: sourceChap.arcTitle,
            readingMode: sourceChap.readingMode,
            title: newChapterTitle || `${sourceChap.title} (Phần 2)`,
            summaryVi: sourceChap.summaryVi,
            colorMood: sourceChap.colorMood,
            plannedPages: pagesToMove.length,
            thumbnailUrl: pagesToMove.find((p) => p.composedImageUrl)?.composedImageUrl || null,
            status: sourceChap.status === "PUBLISHED" ? "COMPLETED" : sourceChap.status,
            continuityLedgerJson: sourceChap.continuityLedgerJson,
          },
        });

        await tx.studioComicPage.updateMany({
          where: { id: { in: pagesToMove.map((p) => p.id) } },
          data: {
            chapterId: created.id,
            chapterNumber: Math.max(0, candidateNum!),
          },
        });

        await tx.studioComicChapter.update({
          where: { id: sourceChap.id },
          data: { plannedPages: live.length - pagesToMove.length },
        });
        await renumberProjectComicPages(tx, project.id);
        return created;
      });

      return NextResponse.json({
        success: true,
        chapter: newChapter,
        movedPages: pagesToMove.length,
        message: `Đã tách ${pagesToMove.length} trang sang Chap ${newChapter.chapterNumber}!`,
      });
    }

    if (action === "merge") {
      const parsed = MergeChapterSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json({ success: false, message: "Thiếu thông tin 2 chap cần gộp." }, { status: 400 });
      }
      const { sourceChapterId, targetChapterId } = parsed.data;
      if (sourceChapterId === targetChapterId) {
        return NextResponse.json({ success: false, message: "Không thể gộp chap vào chính nó." }, { status: 400 });
      }
      const [src, tgt] = await Promise.all([
        prisma.studioComicChapter.findUnique({
          where: { id: sourceChapterId },
          include: { pages: { orderBy: { pageNumber: "asc" } } },
        }),
        prisma.studioComicChapter.findUnique({
          where: { id: targetChapterId },
          include: { pages: { orderBy: { pageNumber: "asc" } } },
        }),
      ]);
      if (!src || !tgt || src.projectId !== project.id || tgt.projectId !== project.id) {
        return NextResponse.json({ success: false, message: "Không tìm thấy chap hợp lệ trong bộ truyện này." }, { status: 404 });
      }

      await prisma.$transaction(async (tx) => {
        await guardRemoval(tx, project.id, src.id);
        await resolveChapterTarget(tx,{projectId:project.id,userId,chapterId:tgt.id});
        if (src.pages.length > 0) {
          await tx.studioComicPage.updateMany({
            where: { chapterId: src.id },
            data: {
              chapterId: tgt.id,
              chapterNumber: Math.max(0, tgt.chapterNumber),
            },
          });
        }
        await tx.studioComicChapter.update({
          where: { id: tgt.id },
          data: {
            plannedPages: tgt.pages.length + src.pages.length,
            continuityLedgerJson: src.continuityLedgerJson || tgt.continuityLedgerJson,
            summaryVi: [tgt.summaryVi, src.summaryVi].filter(Boolean).join("\n").slice(0, 4800) || null,
          },
        });
        await tx.studioComicChapter.delete({ where: { id: src.id } });
        await renumberProjectComicPages(tx, project.id);
      });

      return NextResponse.json({
        success: true,
        mergedPages: src.pages.length,
        message: `Đã gộp "${src.title}" (${src.pages.length} trang) vào "${tgt.title}"!`,
      });
    }

    if (action === "reorder_pages") {
      const parsed = ReorderPagesSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json({ success: false, message: "Danh sách thứ tự trang chưa hợp lệ." }, { status: 400 });
      }
      const validPageIds = new Set(
        (await prisma.studioComicPage.findMany({ where: { projectId: project.id }, select: { id: true } })).map((p) => p.id)
      );
      const validChapterMap = new Map(project.comicChapters.map((c) => [c.id, c.chapterNumber]));

      await prisma.$transaction(async (tx) => {
        await guardProjectWrite(tx,project.id,userId);
        const livePages = await tx.studioComicPage.findMany({where:{projectId:project.id,userId},select:{id:true,chapterId:true}});
        const sources = new Map(livePages.map(p=>[p.id,p.chapterId]));
        const current = await tx.studioComicChapter.findMany({where:{projectId:project.id,userId}});
        const seen = new Set<string>();
        for (const item of parsed.data.pageOrders) {
          if (!validPageIds.has(item.pageId) || !sources.has(item.pageId) || seen.has(item.pageId)) throw new ChapterTargetError();
          seen.add(item.pageId);
          for (const id of [sources.get(item.pageId),item.chapterId]) {
            if (id == null) continue;
            const ch = current.find(c=>c.id===id);
            if (!ch || ch.publishedChapterId || ch.status==="PUBLISHED" || ch.chapterNumber!==validChapterMap.get(id)) throw new ChapterTargetError();
          }
          const targetChapId = item.chapterId && validChapterMap.has(item.chapterId) ? item.chapterId : undefined;
          const targetChapNum = targetChapId ? Math.max(0, validChapterMap.get(targetChapId)!) : undefined;
          await tx.studioComicPage.update({
            where: { id: item.pageId },
            data: {
              pageNumber: item.pageNumber,
              ...(targetChapId ? { chapterId: targetChapId, chapterNumber: targetChapNum } : {}),
            },
          });
        }
        await renumberProjectComicPages(tx, project.id);
      });

      return NextResponse.json({ success: true, message: "Đã cập nhật thứ tự trang & phân bổ chap!" });
    }

    if (action === "split_novel") {
      const parsed = NovelSplitSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json({ success: false, message: "Thông số tách chương tiểu thuyết chưa hợp lệ." }, { status: 400 });
      }
      const src = await prisma.studioNovelChapter.findUnique({ where: { id: parsed.data.novelChapterId } });
      if (!src || src.projectId !== project.id) {
        return NextResponse.json({ success: false, message: "Không tìm thấy chương tiểu thuyết." }, { status: 404 });
      }
      const part1 = src.content.slice(0, parsed.data.splitOffset).trim();
      const part2 = src.content.slice(parsed.data.splitOffset).trim();
      if (part1.length < 20 || part2.length < 20) {
        return NextResponse.json({ success: false, message: "Mỗi phần sau khi tách phải có ít nhất 20 ký tự." }, { status: 400 });
      }

      const created = await prisma.$transaction(async (tx) => {
        // Dịch các chương phía sau lên +1
        const later = await tx.studioNovelChapter.findMany({
          where: { projectId: project.id, chapterNumber: { gt: src.chapterNumber } },
          orderBy: { chapterNumber: "desc" },
        });
        for (const lc of later) {
          await tx.studioNovelChapter.update({
            where: { id: lc.id },
            data: { chapterNumber: lc.chapterNumber + 1 },
          });
        }
        await tx.studioNovelChapter.update({
          where: { id: src.id },
          data: {
            content: part1,
            summaryVi: part1.slice(0, 240),
            wordCount: part1.split(/\s+/).filter(Boolean).length,
          },
        });
        return tx.studioNovelChapter.create({
          data: {
            projectId: project.id,
            userId,
            chapterNumber: src.chapterNumber + 1,
            title: parsed.data.newTitle || `${src.title} (Phần 2)`,
            content: part2,
            summaryVi: part2.slice(0, 240),
            wordCount: part2.split(/\s+/).filter(Boolean).length,
          },
        });
      });

      return NextResponse.json({ success: true, chapter: created, message: "Đã tách thành 2 chương tiểu thuyết!" });
    }

    if (action === "merge_novel") {
      const parsed = NovelMergeSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json({ success: false, message: "Thiếu 2 chương tiểu thuyết cần gộp." }, { status: 400 });
      }
      const [src, tgt] = await Promise.all([
        prisma.studioNovelChapter.findUnique({ where: { id: parsed.data.sourceNovelChapterId } }),
        prisma.studioNovelChapter.findUnique({ where: { id: parsed.data.targetNovelChapterId } }),
      ]);
      if (!src || !tgt || src.projectId !== project.id || tgt.projectId !== project.id || src.id === tgt.id) {
        return NextResponse.json({ success: false, message: "Không tìm thấy 2 chương hợp lệ." }, { status: 404 });
      }

      await prisma.$transaction(async (tx) => {
        const merged = `${tgt.content.trim()}\n\n${src.content.trim()}`;
        await tx.studioNovelChapter.update({
          where: { id: tgt.id },
          data: {
            content: merged,
            summaryVi: merged.slice(0, 240),
            wordCount: merged.split(/\s+/).filter(Boolean).length,
          },
        });
        await tx.studioNovelChapter.delete({ where: { id: src.id } });
        const rest = await tx.studioNovelChapter.findMany({
          where: { projectId: project.id },
          orderBy: { chapterNumber: "asc" },
        });
        for (let i = 0; i < rest.length; i++) {
          if (rest[i].chapterNumber !== i + 1) {
            await tx.studioNovelChapter.update({
              where: { id: rest[i].id },
              data: { chapterNumber: i + 1 },
            });
          }
        }
      });

      return NextResponse.json({ success: true, message: `Đã gộp "${src.title}" vào "${tgt.title}"!` });
    }

    return NextResponse.json({ success: false, message: "Hành động không được hỗ trợ." }, { status: 400 });
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    if (err instanceof CatalogConflict) return err.response();
    console.error("[API Studio Chapters POST] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi xử lý chap truyện." }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const parsed = UpdateChapterSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Dữ liệu cập nhật chap chưa hợp lệ." }, { status: 400 });
    }

    const { chapterId, ...fields } = parsed.data;
    const existing = await prisma.studioComicChapter.findUnique({ where: { id: chapterId } });
    if (!existing || existing.projectId !== projectId || existing.userId !== userId) {
      return NextResponse.json({ success: false, message: "Không tìm thấy chap cần cập nhật." }, { status: 404 });
    }

    if (fields.chapterNumber !== undefined && fields.chapterNumber !== existing.chapterNumber) {
      const clash = await prisma.studioComicChapter.findFirst({
        where: { projectId, chapterNumber: fields.chapterNumber, id: { not: chapterId } },
      });
      if (clash) {
        return NextResponse.json(
          { success: false, message: `Số Chap ${fields.chapterNumber} đã được dùng bởi "${clash.title}".` },
          { status: 409 }
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      await resolveChapterTarget(tx,{projectId,userId,chapterId});
      const ch = await tx.studioComicChapter.update({
        where: { id: chapterId },
        data: fields,
      });
      if (fields.chapterNumber !== undefined) {
        await tx.studioComicPage.updateMany({
          where: { chapterId },
          data: { chapterNumber: Math.max(0, fields.chapterNumber) },
        });
        await renumberProjectComicPages(tx, projectId);
      }
      return ch;
    });

    return NextResponse.json({ success: true, chapter: updated });
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    console.error("[API Studio Chapters PATCH] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi cập nhật thông tin chap." }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const chapterId = req.nextUrl.searchParams.get("chapterId")?.trim() || "";
    const movePagesToChapterId = req.nextUrl.searchParams.get("movePagesToChapterId")?.trim() || "";
    if (!chapterId) {
      return NextResponse.json({ success: false, message: "Thiếu chapterId." }, { status: 400 });
    }

    const target = await prisma.studioComicChapter.findUnique({
      where: { id: chapterId },
      include: { pages: true },
    });
    if (!target || target.projectId !== projectId || target.userId !== userId) {
      return NextResponse.json({ success: false, message: "Không tìm thấy chap cần xóa." }, { status: 404 });
    }

    const assetsToClean: string[] = [];

    await prisma.$transaction(async (tx) => {
      await guardRemoval(tx, projectId, chapterId);
      if (movePagesToChapterId && movePagesToChapterId !== chapterId) {
        await resolveChapterTarget(tx,{projectId,userId,chapterId:movePagesToChapterId});
        const dest = await tx.studioComicChapter.findUnique({ where: { id: movePagesToChapterId } });
        if (dest && dest.projectId === projectId) {
          await tx.studioComicPage.updateMany({
            where: { chapterId },
            data: {
              chapterId: dest.id,
              chapterNumber: Math.max(0, dest.chapterNumber),
            },
          });
        }
      } else {
        for (const pg of target.pages) {
          assetsToClean.push(...collectPageAssetUrls(pg.composedImageUrl, pg.panelsJson));
        }
        // A split can leave an unlinked chapter holding pages of the last public edition.
        for (let i=0;i<assetsToClean.length;i+=400) {
          const urls=assetsToClean.slice(i,i+400).flatMap(url=>{
            const file=url.split("?")[0].replace(/^\/api\/uploads\//,"/uploads/");
            return [url,file,"/api"+file];
          });
          if (await tx.chapterImage.count({where:{url:{in:urls}}})) {
            throw new CatalogConflict("Ảnh của Chap này vẫn đang được dùng trong Kho Chính. Hãy chuyển trang sang Chap khác.");
          }
        }
        await tx.studioComicPage.deleteMany({ where: { chapterId } });
      }
      await tx.studioComicChapter.delete({ where: { id: chapterId } });
      await renumberProjectComicPages(tx, projectId);
    });

    for (const url of assetsToClean) {
      await deleteUnusedStudioImage(url, userId);
    }

    return NextResponse.json({
      success: true,
      deletedChapterId: chapterId,
      message: `Đã xóa "${target.title}".`,
    });
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    if (err instanceof CatalogConflict) return err.response();
    console.error("[API Studio Chapters DELETE] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi xóa chap truyện." }, { status: 500 });
  }
}
