import { MangaStudioView } from "@/views/MangaStudioView";
import { prisma } from "@/lib/prisma";

export default async function StudioPage({
  params,
}: {
  params: Promise<{ chapterId: string }>;
}) {
  const { chapterId } = await params;

  let storyId: string | undefined;
  try {
    const chapter = await prisma.chapter.findUnique({
      where: { id: chapterId },
      select: { storyId: true },
    });
    storyId = chapter?.storyId;
  } catch (err) {
    console.warn("[StudioPage] Lấy storyId từ chapter thất bại:", err);
  }

  return <MangaStudioView chapterId={chapterId} initialStoryId={storyId} />;
}
