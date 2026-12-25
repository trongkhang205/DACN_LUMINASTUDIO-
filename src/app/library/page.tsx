import { LibraryView } from "@/views/LibraryView";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NOVEL_CARD_SELECT, NovelController } from "@/controllers/NovelController";

export default async function LibraryPage() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id as string | undefined;

  if (!userId) {
    return <LibraryView initialNovels={[]} />;
  }

  const bookmarks = await prisma.bookmark.findMany({
    where: { userId, story: { isApproved: true } },
    orderBy: { createdAt: "desc" },
    include: {
      story: {
        select: NOVEL_CARD_SELECT,
      },
    },
  });

  const bookmarkedNovels = bookmarks
    .map((b) => (b.story ? NovelController.mapStoryToNovel(b.story) : null))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));

  return <LibraryView initialNovels={bookmarkedNovels as any} />;
}
