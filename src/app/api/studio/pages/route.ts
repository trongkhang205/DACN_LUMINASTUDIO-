import { deleteUnusedStudioImage } from "@/lib/studio/page-assets";
import { ChapterTargetError, resolveChapterTarget } from "@/lib/studio/chapter-target";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  composeComicPageImage,
  deleteStudioUploadSafely,
  PageLayoutTemplate,
  saveRenderedCanvasImage,
} from "@/lib/studio/page-composer";
import {
  collectPageAssetUrls,
  computeFallbackPanelBounds,
  mapPanelsToCanvasBubbles,
  parseStudioPagePayload,
  serializeStudioPagePayload,
  StoredPageSnapshot,
  StoredPanelDraft,
  syncCanvasBubblesBackToPanels,
} from "@/lib/studio/page-payload";
import type { TextBubble } from "@/models/mangaStudio";
import { z } from "zod";

const SaveComposePageSchema = z.object({
  projectId: z.string().min(1),
  expectedUpdatedAt: z.string().datetime().optional(),
  pageId: z.string().optional(),
  chapterId: z.string().optional().nullable(),
  chapterNumber: z.number().min(0).max(9999).optional(),
  chapterTitle: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1).max(200),
  sourceChapterId: z.string().optional().nullable(),
  sourceExcerpt: z.string().max(200_000).optional().nullable(),
  layoutTemplate: z
    .enum([
      "webtoon_solo_cinematic", "webtoon_duo_breath", "webtoon_trio_flow",
      "webtoon_vertical",
      "grid_2x2",
      "grid_3x2",
      "manga_dynamic",
      "manga_establishing",
      "manga_impact_splash",
      "manga_dialogue_rhythm",
      "single",
    ])
    .default("webtoon_vertical"),
  panels: z.array(z.any()).min(1).max(8),
  composeNow: z.boolean().optional().default(true),
});

const PatchCanvasPageSchema = z.object({
  expectedUpdatedAt: z.string().datetime().optional(),
  pageId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  chapterId: z.string().optional().nullable(),
  chapterTitle: z.string().trim().max(200).optional(),
  title: z.string().trim().max(140).optional(),
  renderedImageDataUrl: z.string().min(120),
  rawImageUrl: z.string().max(1000).optional().nullable(),
  bubbles: z.array(z.any()).max(120).default([]),
});

const RestorePageSchema = z.object({
  expectedUpdatedAt: z.string().datetime().optional(),
  pageId: z.string().min(1),
  action: z.literal("restore_previous").default("restore_previous"),
});

function collectSnapshotKeptFiles(
  currentComposed: string | null | undefined,
  currentRaw: string | null | undefined,
  currentPanels: StoredPanelDraft[],
  snapshot?: StoredPageSnapshot | null
): Set<string> {
  const kept = new Set<string>();
  if (currentComposed) kept.add(currentComposed);
  if (currentRaw) kept.add(currentRaw);
  for (const p of currentPanels) {
    if (p?.imageUrl) kept.add(p.imageUrl);
  }
  if (snapshot) {
    if (snapshot.composedImageUrl) kept.add(snapshot.composedImageUrl);
    if (snapshot.rawComposedUrl) kept.add(snapshot.rawComposedUrl);
    for (const p of snapshot.panels || []) {
      if (p?.imageUrl) kept.add(p.imageUrl);
    }
  }
  return kept;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const parsed = SaveComposePageSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Dữ liệu trang truyện chưa hợp lệ." }, { status: 400 });
    }

    const body = parsed.data;
    const sourceProject = await prisma.studioProject.findUnique({
      where: { id: body.projectId },
      select: { userId: true },
    });
    if (!sourceProject) {
      return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
    }
    if (sourceProject.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không có quyền chỉnh sửa bộ truyện này." }, { status: 403 });
    }

    let composedImageUrl: string | null = null;
    let rawComposedUrl: string | null = null;
    let panelBounds: Array<{ panelNumber: number; xPct: number; yPct: number; wPct: number; hPct: number }> = [];
    let mappedBubbles: TextBubble[] = [];

    const panelsTyped = body.panels as StoredPanelDraft[];
    const renderedUrls = panelsTyped
      .map((p) => p?.imageUrl)
      .filter((u): u is string => typeof u === "string" && u.length > 0);

    if (body.composeNow && renderedUrls.length > 0) {
      const prelimBounds = computeFallbackPanelBounds(renderedUrls.length, body.layoutTemplate);
      mappedBubbles = mapPanelsToCanvasBubbles(panelsTyped, prelimBounds);

      const composed = await composeComicPageImage({
        panelImageUrls: renderedUrls,
        layout: body.layoutTemplate as PageLayoutTemplate,
        userId,
        bubbles: mappedBubbles,
      });
      composedImageUrl = composed.imageUrl;
      rawComposedUrl = composed.rawImageUrl;
      panelBounds = composed.panelBounds;
      // Quy đổi tọa độ chính xác theo panelBounds thật của Sharp
      mappedBubbles = mapPanelsToCanvasBubbles(panelsTyped, panelBounds);
      // Nếu có bóng thoại, in lại chính xác theo panelBounds thật khi lệch bố cục manga_dynamic
      if (mappedBubbles.length > 0 && body.layoutTemplate === "manga_dynamic") {
        const prevFinal = composed.imageUrl;
        const prevRaw = composed.rawImageUrl;
        const recomposed = await composeComicPageImage({
          panelImageUrls: renderedUrls,
          layout: body.layoutTemplate as PageLayoutTemplate,
          userId,
          bubbles: mappedBubbles,
        });
        if (prevFinal !== prevRaw) deleteStudioUploadSafely(prevFinal);
        deleteStudioUploadSafely(prevRaw);
        composedImageUrl = recomposed.imageUrl;
        rawComposedUrl = recomposed.rawImageUrl;
        panelBounds = recomposed.panelBounds;
      }
    }

    const serializedPayload = serializeStudioPagePayload({
      panels: panelsTyped,
      rawComposedUrl,
      canvasBubbles: mappedBubbles.length > 0 ? mappedBubbles : null,
      panelBounds: panelBounds.length > 0 ? panelBounds : null,
    });

    const stale = new Set<string>();
    const response = await prisma.$transaction(async (prisma) => {
      const chapter = await resolveChapterTarget(prisma, { ...body, userId });
      const project = await prisma.studioProject.findUniqueOrThrow({
        where:{id:body.projectId},
        include:{pages:{orderBy:[{pageNumber:"desc"},{id:"desc"}],
          select:{id:true,chapterId:true,pageNumber:true,panelsJson:true}}},
      });
      // [V33] Chống lưu đúp trang mới y hệt trang liền trước (cùng 100% chuỗi ảnh khung tranh)
      let resolvedPageId = body.pageId;
      let deduplicated = false;
      if (!resolvedPageId && renderedUrls.length > 0 && project.pages.length > 0) {
        const latestPage = project.pages[0];
        const latestParsed = parseStudioPagePayload(latestPage.panelsJson);
        const latestUrls = latestParsed.panels
          .map((p) => p?.imageUrl)
          .filter((u): u is string => typeof u === "string" && u.length > 0);
        if (
          latestPage.chapterId === chapter?.id &&
          latestUrls.length === renderedUrls.length &&
          latestUrls.every((u, idx) => u === renderedUrls[idx])
        ) {
          resolvedPageId = latestPage.id;
          deduplicated = true;
        }
      }

      let page;
      let hasPreviousSnapshot = false;
      if (resolvedPageId) {
        const existing = await prisma.studioComicPage.findUnique({ where: { id: resolvedPageId } });
        if (existing && existing.userId === userId && existing.projectId === project.id) {
          const oldParsed = parseStudioPagePayload(existing.panelsJson);
          // [V31-2] Giữ lại 1 bản lưu liền trước (previousSnapshot) để khôi phục 1 chạm nếu lỡ lưu đè!
          const nextSnapshot: StoredPageSnapshot = {
            title: existing.title,
            layoutTemplate: existing.layoutTemplate,
            composedImageUrl: existing.composedImageUrl || null,
            rawComposedUrl: oldParsed.rawComposedUrl,
            panels: oldParsed.panels,
            canvasBubbles: oldParsed.canvasBubbles,
            panelBounds: oldParsed.panelBounds,
            savedAt: existing.updatedAt ? existing.updatedAt.toISOString() : new Date().toISOString(),
          };
          const updatedSerializedPayload = serializeStudioPagePayload({
            panels: panelsTyped,
            rawComposedUrl: rawComposedUrl ?? oldParsed.rawComposedUrl,
            canvasBubbles: mappedBubbles.length > 0 ? mappedBubbles : null,
            panelBounds: panelBounds.length > 0 ? panelBounds : null,
            previousSnapshot: nextSnapshot,
            mangakaMeta: oldParsed.mangakaMeta ?? null,
          });

          page = await prisma.studioComicPage.update({
            where: { id: existing.id },
            data: {
              title: body.title,
              layoutTemplate: body.layoutTemplate,
              panelsJson: updatedSerializedPayload,
              composedImageUrl: composedImageUrl ?? existing.composedImageUrl,
              status: composedImageUrl ? "RENDERED" : existing.status,
            },
          });
          hasPreviousSnapshot = true;

          // [V37-H35] Dọn sạch cả composed/raw lẫn panel imageUrl từ 2 đời trước (oldParsed.previousSnapshot)
          if (oldParsed.previousSnapshot) {
            const kept = collectSnapshotKeptFiles(
              page.composedImageUrl,
              rawComposedUrl ?? oldParsed.rawComposedUrl,
              panelsTyped,
              nextSnapshot
            );
            const staleCandidates = [
              oldParsed.previousSnapshot.composedImageUrl,
              oldParsed.previousSnapshot.rawComposedUrl,
              ...(oldParsed.previousSnapshot.panels || []).map((p) => p?.imageUrl),
            ];
            for (const url of staleCandidates) {
              if (url && !kept.has(url)) {
                stale.add(url);
              }
            }
          }
        }
      }

      if (!page) {
        const number = body.chapterNumber ?? 1;
        const destination = chapter ?? await prisma.studioComicChapter.create({
          data: {
            projectId: project.id, userId, chapterNumber: number,
            chapterKind: number === 0 ? "PROLOGUE" : "MAIN",
            title: body.chapterTitle?.trim() || `Chương ${number}`,
            plannedPages: 1, thumbnailUrl: composedImageUrl,
            status: composedImageUrl ? "COMPLETED" : "DRAFT",
          },
        });
        const resolvedChapterId = destination.id;
        const resolvedChapterNum = destination.chapterNumber;

        const nextNum =
          project.pages.reduce((max, p) => Math.max(max, p.pageNumber), 0) + 1;
        page = await prisma.studioComicPage.create({
          data: {
            projectId: project.id,
            userId,
            chapterId: resolvedChapterId,
            chapterNumber: resolvedChapterNum,
            pageNumber: nextNum,
            title: body.title,
            sourceChapterId: body.sourceChapterId || null,
            sourceExcerpt: body.sourceExcerpt || null,
            layoutTemplate: body.layoutTemplate,
            panelsJson: serializedPayload,
            composedImageUrl,
            status: composedImageUrl ? "RENDERED" : "DRAFT",
          },
        });

        if (resolvedChapterId && composedImageUrl) {
          await prisma.studioComicChapter
            .update({
              where: { id: resolvedChapterId },
              data: {
                ...(project.pages.some(p => p.chapterId === resolvedChapterId) ? {} : { thumbnailUrl: composedImageUrl }),
                status: "COMPLETED",
              },
            });
        }
      }

      if (composedImageUrl && (!project.coverUrl || page.pageNumber === 1)) {
        await prisma.studioProject
          .update({ where: { id: project.id }, data: { coverUrl: composedImageUrl } });
      }

      return NextResponse.json({
        success: true,
        page,
        composedImageUrl,
        rawComposedUrl,
        panelBounds,
        canvasBubbles: mappedBubbles,
        hasPreviousSnapshot,
        deduplicated,
      });
    });
    for (const url of stale) await deleteUnusedStudioImage(url, userId);
    return response;
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    console.error("[API Studio Pages POST] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Không thể ghép & lưu trang truyện.",
      },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/studio/pages
 * Lưu trực tiếp ảnh thành phẩm ĐÃ IN SẴN BONG BÓNG THOẠI + dữ liệu bóng thoại đã chỉnh sửa
 * từ Phòng Sửa & Dịch Canvas (/studio) về SQL Server (StudioComicPage) để đọc được ngay ở /my-works & /showcase!
 * Đồng thời hỗ trợ lưu cả ảnh tự upload từ máy tính vào Kho Tác Phẩm Của Tôi.
 */
export async function PATCH(req: NextRequest) {
  let discard: (() => void) | undefined;
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để lưu trang vào Kho Tác Phẩm." },
        { status: 401 }
      );
    }

    const parsed = PatchCanvasPageSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu lưu trang Canvas chưa hợp lệ." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    if (body.chapterId != null && !body.pageId && !body.projectId) throw new ChapterTargetError();
    const savedImageUrl = await saveRenderedCanvasImage(body.renderedImageDataUrl, userId);
    discard = () => { deleteStudioUploadSafely(savedImageUrl, userId); };
    const stale = new Set<string>();
    const response = await prisma.$transaction(async (prisma) => {
      const chapter = body.projectId != null || body.pageId != null
        ? await resolveChapterTarget(prisma, { ...body, userId }) : null;
      const canvasBubbles = (body.bubbles || []) as TextBubble[];

      // Nhánh 1: Cập nhật đúng trang StudioComicPage đã có trong DB
      if (body.pageId) {
        const existing = await prisma.studioComicPage.findUnique({
          where: { id: body.pageId },
          include: { project: true },
        });

        if (
          existing &&
          existing.userId === userId &&
          (!body.projectId || existing.projectId === body.projectId)
        ) {
          const oldPayload = parseStudioPagePayload(existing.panelsJson);
          const keptRawUrl =
            oldPayload.rawComposedUrl ||
            (body.rawImageUrl && !body.rawImageUrl.startsWith("data:") ? body.rawImageUrl : null) ||
            existing.composedImageUrl ||
            null;

          const syncedPanels = syncCanvasBubblesBackToPanels(
            oldPayload.panels,
            canvasBubbles,
            oldPayload.panelBounds,
            existing.layoutTemplate
          );

          const nextSnapshot: StoredPageSnapshot = {
            title: existing.title,
            layoutTemplate: existing.layoutTemplate,
            composedImageUrl: existing.composedImageUrl || null,
            rawComposedUrl: oldPayload.rawComposedUrl,
            panels: oldPayload.panels,
            canvasBubbles: oldPayload.canvasBubbles,
            panelBounds: oldPayload.panelBounds,
            savedAt: existing.updatedAt ? existing.updatedAt.toISOString() : new Date().toISOString(),
          };

          const updatedPayload = serializeStudioPagePayload({
            panels: syncedPanels,
            rawComposedUrl: keptRawUrl,
            canvasBubbles,
            panelBounds: oldPayload.panelBounds,
            previousSnapshot: nextSnapshot,
            mangakaMeta: oldPayload.mangakaMeta ?? null,
          });

          // [V34-B07] Không ghi đè tiêu đề đẹp gốc của trang bằng chuỗi mặc định "Trang N" khi lưu từ Canvas!
          const incomingTitle = body.title?.trim() || "";
          const isGenericPageTitle = /^Trang\s+\d+$/i.test(incomingTitle);
          const preservedTitle =
            incomingTitle && (!isGenericPageTitle || !existing.title || /^Trang\s+\d+$/i.test(existing.title))
              ? incomingTitle
              : existing.title;

          const updatedPage = await prisma.studioComicPage.update({
            where: { id: existing.id },
            data: {
              title: preservedTitle,
              composedImageUrl: savedImageUrl,
              panelsJson: updatedPayload,
              status: "RENDERED",
            },
          });

          // [V31-2] Giữ lại ảnh thành phẩm liền trước (nextSnapshot) để hỗ trợ Khôi phục 1 chạm;
          // chỉ xóa tệp ảnh từ 2 đời trước nếu không còn tham chiếu ở đâu!
          if (oldPayload.previousSnapshot) {
            const kept = collectSnapshotKeptFiles(
              savedImageUrl,
              keptRawUrl,
              syncedPanels,
              nextSnapshot
            );
            for (const url of [
              oldPayload.previousSnapshot.composedImageUrl,
              oldPayload.previousSnapshot.rawComposedUrl,
              ...(oldPayload.previousSnapshot.panels || []).map((p) => p?.imageUrl),
            ]) {
              if (url && !kept.has(url)) {
                stale.add(url);
              }
            }
          }

          // Cập nhật bìa bộ truyện để hiện ngay ảnh mới có bóng thoại trên /my-works & /showcase
          if (existing.pageNumber === 1 || !existing.project?.coverUrl || existing.project.coverUrl === existing.composedImageUrl) {
            await prisma.studioProject
              .update({
                where: { id: existing.projectId },
                data: { coverUrl: savedImageUrl },
              });
          }

          return NextResponse.json({
            success: true,
            page: updatedPage,
            projectId: existing.projectId,
            composedImageUrl: savedImageUrl,
            rawComposedUrl: keptRawUrl,
            hasPreviousSnapshot: true,
            message: "Đã lưu ảnh kèm toàn bộ bong bóng thoại (có lưu dự phòng bản trước)!",
          });
        }
        throw new ChapterTargetError();
      }

      // Nhánh 2: Người dùng tự upload ảnh ngoài máy vào /studio -> tự tạo / nối vào bộ truyện trong Kho của tôi!
      let targetProject = body.projectId
        ? await prisma.studioProject.findUnique({
            where: { id: body.projectId },
            include: { pages: { select: { pageNumber: true } } },
          })
        : null;

      if (body.projectId && targetProject?.userId !== userId) throw new ChapterTargetError();

      if (!targetProject) {
        targetProject = await prisma.studioProject.create({
          data: {
            userId,
            title: body.title?.trim() || `Truyện biên tập ${new Date().toLocaleDateString("vi-VN")}`,
            description: "Trang truyện tranh biên tập & dịch bóng thoại trong Lumina Studio Canvas",
            workType: "COMIC_ORIGINAL",
            sourceType: "MANUAL",
            artStyle: "manhwa_color",
            coverUrl: savedImageUrl,
          },
          include: { pages: { select: { pageNumber: true } } },
        });
      }

      const nextNum =
        targetProject.pages.reduce((max, p) => Math.max(max, p.pageNumber), 0) + 1;
      const rawBg =
        body.rawImageUrl && !body.rawImageUrl.startsWith("data:")
          ? body.rawImageUrl
          : null;

      const destination = chapter ?? await prisma.studioComicChapter.create({
        data: { projectId: targetProject.id, userId, chapterNumber: 1, chapterKind: "MAIN",
          title: body.chapterTitle?.trim() || "Chương 1", plannedPages: 1,
          thumbnailUrl: savedImageUrl, status: "COMPLETED" },
      });
      const patchChapterId = destination.id;
      const patchChapterNum = destination.chapterNumber;

      const createdPage = await prisma.studioComicPage.create({
        data: {
          projectId: targetProject.id,
          userId,
          chapterId: patchChapterId,
          chapterNumber: patchChapterNum,
          pageNumber: nextNum,
          title: body.title?.trim() || `Trang ${nextNum}`,
          layoutTemplate: "single",
          composedImageUrl: savedImageUrl,
          panelsJson: serializeStudioPagePayload({
            panels: [],
            rawComposedUrl: rawBg,
            canvasBubbles,
            panelBounds: null,
          }),
          status: "RENDERED",
        },
      });

      if (nextNum === 1 || !targetProject.coverUrl) {
        await prisma.studioProject
          .update({ where: { id: targetProject.id }, data: { coverUrl: savedImageUrl } });
      }

      return NextResponse.json({
        success: true,
        page: createdPage,
        projectId: targetProject.id,
        composedImageUrl: savedImageUrl,
        rawComposedUrl: rawBg,
        message: "Đã lưu ảnh kèm bong bóng thoại thành tác phẩm mới trong Kho của tôi!",
      });
    });
    discard = undefined;
    for (const url of stale) await deleteUnusedStudioImage(url, userId);
    return response;
  } catch (err) {
    if (err instanceof ChapterTargetError) discard?.();
    if (err instanceof ChapterTargetError) return err.response();
    console.error("[API Studio Pages PATCH] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Không thể lưu ảnh trang từ Canvas.",
      },
      { status: 500 }
    );
  }
}

/**
 * [V31-2] PUT /api/studio/pages
 * Khôi phục 1 chạm về phiên bản lưu liền trước (previousSnapshot) bằng cơ chế hoán đổi 2 chiều an toàn.
 */
export async function PUT(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const parsed = RestorePageSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Thiếu mã trang cần khôi phục." }, { status: 400 });
    }

    const response = await prisma.$transaction(async (prisma) => {
      await resolveChapterTarget(prisma, { ...parsed.data, userId });
      const existing = await prisma.studioComicPage.findUnique({
        where: { id: parsed.data.pageId },
        include: { project: true },
      });
      if (!existing) {
        return NextResponse.json({ success: false, message: "Không tìm thấy trang truyện." }, { status: 404 });
      }
      if (existing.userId !== userId) {
        return NextResponse.json({ success: false, message: "Bạn không có quyền khôi phục trang này." }, { status: 403 });
      }

      const currentPayload = parseStudioPagePayload(existing.panelsJson);
      const prev = currentPayload.previousSnapshot;
      if (!prev) {
        return NextResponse.json(
          { success: false, message: "Trang này chưa có bản lưu trước đó để khôi phục." },
          { status: 404 }
        );
      }

      // Hoán đổi 2 chiều: đẩy bản hiện tại xuống previousSnapshot để người dùng có thể quay lại nếu đổi ý
      const swappedSnapshot: StoredPageSnapshot = {
        title: existing.title,
        layoutTemplate: existing.layoutTemplate,
        composedImageUrl: existing.composedImageUrl || null,
        rawComposedUrl: currentPayload.rawComposedUrl,
        panels: currentPayload.panels,
        canvasBubbles: currentPayload.canvasBubbles,
        panelBounds: currentPayload.panelBounds,
        savedAt: existing.updatedAt ? existing.updatedAt.toISOString() : new Date().toISOString(),
      };

      const restoredPayload = serializeStudioPagePayload({
        panels: prev.panels,
        rawComposedUrl: prev.rawComposedUrl,
        canvasBubbles: prev.canvasBubbles,
        panelBounds: prev.panelBounds,
        previousSnapshot: swappedSnapshot,
        mangakaMeta: currentPayload.mangakaMeta ?? null,
      });

      const restoredPage = await prisma.studioComicPage.update({
        where: { id: existing.id },
        data: {
          title: prev.title || existing.title,
          layoutTemplate: prev.layoutTemplate || existing.layoutTemplate,
          composedImageUrl: prev.composedImageUrl,
          panelsJson: restoredPayload,
          status: prev.composedImageUrl ? "RENDERED" : "DRAFT",
        },
      });

      if (
        prev.composedImageUrl &&
        (existing.pageNumber === 1 || existing.project?.coverUrl === existing.composedImageUrl)
      ) {
        await prisma.studioProject
          .update({
            where: { id: existing.projectId },
            data: { coverUrl: prev.composedImageUrl },
          });
      }

      return NextResponse.json({
        success: true,
        page: restoredPage,
        composedImageUrl: prev.composedImageUrl,
        rawComposedUrl: prev.rawComposedUrl,
        canvasBubbles: prev.canvasBubbles || [],
        hasPreviousSnapshot: true,
        message: "Đã khôi phục thành công bản lưu trước đó!",
      });
    });
    return response;
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    console.error("[API Studio Pages PUT] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể khôi phục phiên bản trang trước đó." },
      { status: 500 }
    );
  }
}

/**
 * [V31-3] DELETE /api/studio/pages?pageId=...
 * Xóa riêng 1 trang truyện trong bộ, tự đánh số lại các trang còn lại (1..N),
 * đồng bộ lại coverUrl bộ truyện và dọn sạch ảnh vật lý không còn dùng.
 */
export async function DELETE(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const pageId = req.nextUrl.searchParams.get("pageId")?.trim();
    if (!pageId) {
      return NextResponse.json({ success: false, message: "Thiếu mã trang cần xóa." }, { status: 400 });
    }

    const stale = new Set<string>();
    const response = await prisma.$transaction(async (prisma) => {
      await resolveChapterTarget(prisma, {pageId,userId,expectedUpdatedAt:req.nextUrl.searchParams.get("expectedUpdatedAt")});
      const target = await prisma.studioComicPage.findUnique({
        where: { id: pageId },
        include: {
          project: {
            include: {
              pages: { orderBy: { pageNumber: "asc" } },
              characters: { select: { avatarUrl: true, variantsJson: true } },
            },
          },
        },
      });

      if (!target) {
        return NextResponse.json({ success: false, message: "Không tìm thấy trang truyện cần xóa." }, { status: 404 });
      }
      if (target.userId !== userId) {
        return NextResponse.json({ success: false, message: "Bạn không có quyền xóa trang này." }, { status: 403 });
      }

      const targetAssets = collectPageAssetUrls(target.composedImageUrl, target.panelsJson);
      const remainingPages = (target.project?.pages || []).filter((p) => p.id !== target.id);

      // Giữ lại mọi file còn đang được tham chiếu ở các trang còn lại hoặc avatar nhân vật
      const stillUsedAssets = new Set<string>();
      for (const rp of remainingPages) {
        for (const u of collectPageAssetUrls(rp.composedImageUrl, rp.panelsJson)) {
          stillUsedAssets.add(u);
        }
      }
      for (const ch of target.project?.characters || []) {
        if (ch.avatarUrl) stillUsedAssets.add(ch.avatarUrl);
        if (ch.variantsJson) {
          try {
            const arr = JSON.parse(ch.variantsJson);
            if (Array.isArray(arr)) {
              for (const v of arr) {
                if (v?.imageUrl) stillUsedAssets.add(v.imageUrl);
              }
            }
          } catch {}
        }
      }

      await prisma.studioComicPage.delete({ where: { id: target.id } });

      // Đánh số lại pageNumber liên tục 1..N
      for (let i = 0; i < remainingPages.length; i++) {
        const expectedNum = i + 1;
        if (remainingPages[i].pageNumber !== expectedNum) {
          await prisma.studioComicPage.update({
            where: { id: remainingPages[i].id },
            data: { pageNumber: expectedNum },
          });
        }
      }

      // Cập nhật lại coverUrl bộ truyện nếu vừa xóa trang đang làm bìa
      const nextCover =
        remainingPages.find((p) => Boolean(p.composedImageUrl))?.composedImageUrl ||
        target.project?.characters?.find((c) => Boolean(c.avatarUrl))?.avatarUrl ||
        null;
      if (
        target.project &&
        (target.pageNumber === 1 || target.project.coverUrl === target.composedImageUrl)
      ) {
        await prisma.studioProject
          .update({
            where: { id: target.projectId },
            data: { coverUrl: nextCover },
          });
      }

      for (const url of targetAssets) {
        if (!stillUsedAssets.has(url)) {
          stale.add(url);
        }
      }

      return {
        success: true,
        deletedPageId: target.id,
        remainingCount: remainingPages.length,
        nextCoverUrl: nextCover,
        message: `Đã xóa Trang #${target.pageNumber} và tự đánh số lại các trang còn lại.`,
      };
    });
    if (response instanceof Response) return response;
    let cleanedFiles = 0;
    for (const url of stale) if (await deleteUnusedStudioImage(url, userId)) cleanedFiles++;
    return NextResponse.json({...response, cleanedFiles});
  } catch (err) {
    if (err instanceof ChapterTargetError) return err.response();
    console.error("[API Studio Pages DELETE] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể xóa trang truyện lúc này." },
      { status: 500 }
    );
  }
}
