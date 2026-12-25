import { prisma } from "@/lib/prisma";
import { deleteStudioUploadSafely, isStudioUploadOwnedByUser } from "./page-composer";

// Cleanup runs after commit. A failed lookup must leave the file in place.
export async function deleteUnusedStudioImage(url: string, userId: string) {
  try {
    if (!isStudioUploadOwnedByUser(url, userId)) return false;
    const file = url.split("?")[0].trim().replace(/^\/api\//, "/");
    if (!/^\/uploads\/studio\/[\w-]+\/[\w.-]+$/.test(file)) return false;
    const ref = { contains: file };
    const select = { id: true };
    if (await prisma.chapterImage.findFirst({ where: { url: ref }, select }) ||
        await prisma.story.findFirst({ where: { coverImage: ref }, select }) ||
        await prisma.studioProject.findFirst({ where: { coverUrl: ref }, select }) ||
        await prisma.studioComicChapter.findFirst({ where: { thumbnailUrl: ref }, select }) ||
        await prisma.studioCharacter.findFirst({ where: { OR: [
          { avatarUrl: ref }, { variantsJson: ref },
        ] }, select }) ||
        await prisma.studioComicPage.findFirst({ where: { OR: [
          { composedImageUrl: ref }, { panelsJson: ref },
        ] }, select })) return false;
    return deleteStudioUploadSafely(url, userId);
  } catch {
    return false;
  }
}
