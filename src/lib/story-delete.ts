import fs from "fs";
import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveSafePublicUploadPath } from "@/lib/url-security";
import { NovelController } from "@/controllers/NovelController";

const SQL_PARAM_CHUNK_SIZE = 500;

export function chunkArray<T>(items: T[], chunkSize = SQL_PARAM_CHUNK_SIZE): T[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

export function revalidateCatalogCaches(storyId?: string) {
  NovelController.invalidateCaches();
  try {
    revalidateTag("rankings", "default");
  } catch {}
  try {
    revalidatePath("/");
    revalidatePath("/search");
    revalidatePath("/library");
    revalidatePath("/history");
    revalidatePath("/ranking");
    revalidatePath("/genre", "layout");
    revalidatePath("/admin/novels");
    if (storyId) {
      revalidatePath(`/novel/${storyId}`);
    }
  } catch {}
}

export async function safeDeleteLocalUpload(publicUrl: string | null | undefined): Promise<void> {
  if (!publicUrl || typeof publicUrl !== "string") return;
  if (!publicUrl.startsWith("/uploads/") && !publicUrl.startsWith("/api/uploads/")) return;
  const absPath = resolveSafePublicUploadPath(publicUrl);
  if (!absPath) return;
  try {
    await fs.promises.unlink(absPath);
  } catch {
    // Ignore ENOENT / already deleted
  }
}

/**
 * [V37-H08] Xóa sạch toàn bộ chương của 1 bộ truyện (dùng cho REBUILD) mà không vi phạm FK Transaction
 * và không vượt giới hạn 2.100 tham số của SQL Server.
 */
export async function clearStoryChaptersSafely(storyId: string): Promise<number> {
  const chapters = await prisma.chapter.findMany({
    where: { storyId },
    select: { id: true },
  });
  const chapterIds = chapters.map((c) => c.id);
  if (chapterIds.length === 0) return 0;

  const idChunks = chunkArray(chapterIds, SQL_PARAM_CHUNK_SIZE);
  const localImageUrls: string[] = [];

  for (const chunk of idChunks) {
    const imgs = await prisma.chapterImage.findMany({
      where: { chapterId: { in: chunk } },
      select: { url: true },
    });
    for (const img of imgs) {
      if (img.url && (img.url.startsWith("/uploads/") || img.url.startsWith("/api/uploads/"))) {
        localImageUrls.push(img.url);
      }
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const chunk of idChunks) {
      await tx.studioComicChapter.updateMany({
        where: { publishedChapterId: { in: chunk } },
        data: { publishedChapterId: null, status: "COMPLETED" },
      });
      await tx.studioComicPage.updateMany({
        where: { sourceChapterId: { in: chunk } },
        data: { sourceChapterId: null },
      });
      await tx.transaction.updateMany({
        where: { chapterId: { in: chunk } },
        data: { chapterId: null },
      });
      await tx.comment.deleteMany({
        where: { chapterId: { in: chunk } },
      });
      await tx.readingHistory.deleteMany({
        where: { chapterId: { in: chunk } },
      });
      await tx.chapterImage.deleteMany({
        where: { chapterId: { in: chunk } },
      });
    }
    await tx.chapter.deleteMany({ where: { storyId } });
  }, { maxWait: 15_000, timeout: 60_000 });

  await Promise.all(localImageUrls.map((u) => safeDeleteLocalUpload(u)));
  return chapterIds.length;
}

/**
 * [V37-H08] Xóa an toàn 1 bộ truyện kể cả khi có >= 2.100 chương (chia lô 500 IDs),
 * gỡ liên kết StudioProject/Transaction, dọn ảnh cục bộ và làm mới toàn bộ cache danh mục.
 */
export async function deleteStorySafely(storyId: string): Promise<{ deleted: boolean }> {
  const story = await prisma.story.findUnique({
    where: { id: storyId },
    select: { id: true, coverImage: true },
  });
  if (!story) return { deleted: false };

  const chapters = await prisma.chapter.findMany({
    where: { storyId },
    select: { id: true },
  });
  const chapterIds = chapters.map((c) => c.id);
  const idChunks = chunkArray(chapterIds, SQL_PARAM_CHUNK_SIZE);

  const localFilesToDelete: string[] = [];
  if (story.coverImage && (story.coverImage.startsWith("/uploads/") || story.coverImage.startsWith("/api/uploads/"))) {
    localFilesToDelete.push(story.coverImage);
  }
  for (const chunk of idChunks) {
    const imgs = await prisma.chapterImage.findMany({
      where: { chapterId: { in: chunk } },
      select: { url: true },
    });
    for (const img of imgs) {
      if (img.url && (img.url.startsWith("/uploads/") || img.url.startsWith("/api/uploads/"))) {
        localFilesToDelete.push(img.url);
      }
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.studioProject.updateMany({
      where: { sourceStoryId: storyId },
      data: { sourceStoryId: null },
    });
    await tx.studioProject.updateMany({
      where: { publishedStoryId: storyId },
      data: { publishedStoryId: null },
    });
    await tx.transaction.updateMany({
      where: { storyId },
      data: { storyId: null, chapterId: null },
    });
    for (const chunk of idChunks) {
      await tx.studioComicChapter.updateMany({
        where: { publishedChapterId: { in: chunk } },
        data: { publishedChapterId: null, status: "COMPLETED" },
      });
      await tx.studioComicPage.updateMany({
        where: { sourceChapterId: { in: chunk } },
        data: { sourceChapterId: null },
      });
      await tx.transaction.updateMany({
        where: { chapterId: { in: chunk } },
        data: { chapterId: null },
      });
      await tx.comment.deleteMany({
        where: { chapterId: { in: chunk } },
      });
      await tx.readingHistory.deleteMany({
        where: { chapterId: { in: chunk } },
      });
      await tx.chapterImage.deleteMany({
        where: { chapterId: { in: chunk } },
      });
    }
    await tx.comment.deleteMany({ where: { storyId } });
    await tx.readingHistory.deleteMany({ where: { storyId } });
    await tx.bookmark.deleteMany({ where: { storyId } });
    await tx.like.deleteMany({ where: { storyId } });
    await tx.chapter.deleteMany({ where: { storyId } });
    await tx.story.delete({ where: { id: storyId } });
  }, { maxWait: 15_000, timeout: 60_000 });

  await Promise.all(localFilesToDelete.map((u) => safeDeleteLocalUpload(u)));
  revalidateCatalogCaches(storyId);
  return { deleted: true };
}
