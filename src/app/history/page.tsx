import { LibraryView } from "@/views/LibraryView";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NOVEL_CARD_SELECT, NovelController } from "@/controllers/NovelController";

export default async function HistoryPage() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id as string | undefined;

  if (!userId) {
    return <LibraryView initialNovels={[]} initialTab="history" />;
  }

  const histories = await prisma.readingHistory.findMany({
    where: { userId, story: { isApproved: true } },
    orderBy: { lastReadAt: "desc" },
    include: {
      story: {
        select: NOVEL_CARD_SELECT,
      },
    },
  });

  const historyNovels = histories
    .map((h) => (h.story ? NovelController.mapStoryToNovel(h.story) : null))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));

  return <LibraryView initialNovels={historyNovels as any} initialTab="history" />;
}
