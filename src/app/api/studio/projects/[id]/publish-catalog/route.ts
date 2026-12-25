import { validateStudioImage } from "@/lib/studio/page-composer";
import { CatalogConflict, lockProject, planCatalogSync } from "@/lib/studio/catalog-sync";
import { productionBusy } from "@/lib/studio/chapter-execution";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { revalidateCatalogCaches } from "@/lib/story-delete";

/**
 * [V37-A04] POST /api/studio/projects/[id]/publish-catalog
 * Đồng bộ 1-1 tác phẩm Studio lên Kho Truyện Chính (`Story` + `Chapter` + `ChapterImage`)
 * thông qua `publishedStoryId` & `publishedChapterId` (idempotent — bấm cập nhật lại không tạo bản trùng!).
 */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { id?: string; name?: string; role?: number } | undefined;
    if (!user?.id) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const { id: projectId } = await params;
    const result = await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const project = await tx.studioProject.findUnique({
        where: { id: projectId },
        include: {
          user: { select: { username: true } },
          comicChapters: {
            orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }],
            include: { pages: { orderBy: { pageNumber: "asc" } } },
          },
          pages: { orderBy: { pageNumber: "asc" } },
          novelChapters: { orderBy: { chapterNumber: "asc" } },
        },
      });

      if (!project) {
        return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
      }
      if (project.userId !== user.id) {
        return NextResponse.json({ success: false, message: "Bạn không sở hữu tác phẩm này." }, { status: 403 });
      }

      const production = await tx.studioRenderJob.findMany({
        where:{projectId:{in:[projectId]},jobType:"chapter_production"},select:{status:true},
      });
      if (production.some(j=>productionBusy(j.status))) {
        return NextResponse.json({success:false,message:"Hãy hoàn tất hoặc hủy tác vụ Chap trước."},{status:409});
      }

      const isNovel = project.workType === "NOVEL_ORIGINAL" && project.novelChapters.length > 0;
      const sid = project.publishedStoryId;
      let story = sid ? await tx.story.findUnique({ where: { id: sid } }) : null;
      if (sid && (!story || await tx.studioProject.count({where:{publishedStoryId:sid}}) !== 1)) {
        throw new CatalogConflict();
      }
      const existing = sid && !isNovel ? await tx.chapter.findMany({
        where:{storyId:sid}, select:{id:true,chapterNumber:true},
      }) : [];
      const {groups,temporary} = isNovel ? {groups:[],temporary:[]} : planCatalogSync({project,existing});
      if (!isNovel && !groups.length) {
        return NextResponse.json({success:false, code:"NO_PUBLISHABLE_CHAPTERS",
          message:"Cần ít nhất một Chap hoàn tất có đủ ảnh cho từng trang."}, {status:422});
      }
      if (!isNovel) {
        const incomplete = () => NextResponse.json({ success: false, code: "INVALID_CATALOG_PAGES",
          message: "Kiểm tra số trang dự kiến, thứ tự và tệp ảnh của từng chương hoàn tất." }, { status: 422 });
        const ready = project.comicChapters.filter(c => ["COMPLETED", "PUBLISHED"].includes(c.status));
        if (ready.length && ready.length !== groups.length) return incomplete();
        for (const group of groups) {
          const chapter = ready.find(c => c.id === group.studioChapterId);
          const pages = chapter?.pages ?? project.pages;
          if ((chapter && chapter.plannedPages !== pages.length) ||
              pages.some((p,i) => p.pageNumber < 1 || (i > 0 && p.pageNumber <= pages[i-1].pageNumber))) {
            return incomplete();
          }
          if (group.publishedChapterId) {
            const publicImages = await tx.chapterImage.findMany({
              where: { chapterId: group.publishedChapterId }, orderBy: { order: "asc" },
              select: { url: true, order: true },
            });
            if (publicImages.length !== group.images.length ||
                publicImages.some((p,i) => p.order !== i+1 || p.url !== group.images[i])) {
              throw new CatalogConflict("Chưa hỗ trợ thay ảnh chương đã đăng. Bản công khai được giữ nguyên.");
            }
          }
          for (const url of group.images) {
            try { await validateStudioImage(url, user.id!); }
            catch { return incomplete(); }
          }
        }
      }
      if (existing.length && await tx.studioComicChapter.count({
        where:{projectId:{not:projectId},publishedChapterId:{in:existing.map(c=>c.id)}},
      })) throw new CatalogConflict();
      const isAdmin = (user.role || 0) >= 1;
      const authorName = project.user?.username || user.name || "Tác giả Lumina Studio";
      const coverImage =
        project.coverUrl ||
        groups[0]?.images[0] ||
        "/placeholder-cover.jpg";

      if (story) {
        story = await tx.story.update({
          where: { id: story.id },
          data: {
            title: project.title,
            description: project.description || `Tác phẩm sáng tác tại Lumina Creative Studio`,
            coverImage,
            type: isNovel ? 0 : 1,
          },
        });
      } else {
        story = await tx.story.create({
          data: {
            title: project.title,
            author: authorName,
            description: project.description || `Tác phẩm sáng tác tại Lumina Creative Studio`,
            coverImage,
            category: isNovel ? "Sáng Tác, Tiểu Thuyết AI" : "Truyện Tranh AI, Lumina Studio",
            tags: `Lumina Studio, ${project.artStyle}`,
            type: isNovel ? 0 : 1,
            status: 0,
            isApproved: isAdmin,
          },
        });
        await tx.studioProject.update({
          where: { id: project.id },
          data: { publishedStoryId: story.id, isPublic: true },
        });
      }

      let syncedChapters = 0;

      if (isNovel) {
        for (const nc of project.novelChapters) {
          const existing = await tx.chapter.findFirst({
            where: { storyId: story.id, chapterNumber: nc.chapterNumber },
          });
          if (existing) {
            await tx.chapter.update({
              where: { id: existing.id },
              data: {
                title: nc.title,
                contentOriginal: nc.content,
                ...(existing.contentTranslated == null || existing.contentTranslated === existing.contentOriginal
                  ? {contentTranslated:nc.content, translatedAt:null} : {}),
              },
            });
          } else {
            await tx.chapter.create({
              data: {
                storyId: story.id,
                chapterNumber: nc.chapterNumber,
                title: nc.title,
                contentOriginal: nc.content,
                contentTranslated: nc.content,
              },
            });
          }
          syncedChapters++;
        }
      } else {
        for (const {id,chapterNumber} of temporary) {
          await tx.chapter.update({where:{id},data:{chapterNumber}});
        }
        for (let i = 0; i < groups.length; i++) {
          const grp = groups[i];
          const chapNum = i + 1;
          let targetChap;
          if (grp.publishedChapterId) {
            targetChap = await tx.chapter.update({
              where: { id: grp.publishedChapterId, storyId: story.id },
              data: { title: grp.title, chapterNumber: chapNum },
            });
          } else {
            targetChap = await tx.chapter.create({
              data: {
                storyId: story.id,
                chapterNumber: chapNum,
                title: grp.title,
                contentOriginal: grp.title,
              },
            });
          }

          if (!grp.publishedChapterId && grp.images.length > 0) {
            const rows = grp.images.map((url, imgIdx) => ({
              chapterId: targetChap.id,
              url,
              order: imgIdx + 1,
            }));
            if (typeof tx.chapterImage.createMany === "function") {
              await tx.chapterImage.createMany({ data: rows });
            } else {
              for (const row of rows) {
                await tx.chapterImage.create({ data: row });
              }
            }
          }

          if (grp.studioChapterId) {
            await tx.studioComicChapter.update({
              where: { id: grp.studioChapterId },
              data: { publishedChapterId: targetChap.id, status: "PUBLISHED" },
            });
          }
          syncedChapters++;
        }
      }

      return { storyId: story.id, isApproved: story.isApproved, syncedChapters };
    }, {isolationLevel:"Serializable", maxWait:15000, timeout:30000});

    if (result instanceof Response) return result;
    revalidateCatalogCaches(result.storyId);

    return NextResponse.json({
      success: true,
      ...result,
      message: result.isApproved
        ? `Đã đồng bộ ${result.syncedChapters} chap lên Kho Truyện Chính (/novel/${result.storyId})!`
        : `Đã gửi ${result.syncedChapters} chap lên hàng chờ duyệt Kho Truyện Chính!`,
    });
  } catch (err) {
    if (err instanceof CatalogConflict) return err.response();
    if (err instanceof Error && "code" in err && (err.code === "P2034" || err.code === "P2002")) {
      return new CatalogConflict("Dữ liệu đang thay đổi. Hãy tải lại trước khi đồng bộ.").response();
    }
    console.error("[API Studio Publish Catalog] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể đồng bộ lên Kho Truyện Chính." }, { status: 500 });
  }
}
