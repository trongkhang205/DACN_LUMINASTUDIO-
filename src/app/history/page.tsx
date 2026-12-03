import { LibraryView } from "@/views/LibraryView";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export default async function HistoryPage() {
  const session = await getServerSession(authOptions);
  
  if (!session?.user) {
    return <LibraryView initialNovels={[]} initialTab="history" />;
  }

  // Truy vấn danh sách truyện đã đọc (Reading History) của User
  const userWithHistory = await prisma.user.findUnique({
    where: { email: session.user.email! },
    include: {
      readingHistory: {
        include: {
          story: true
        },
        orderBy: {
          lastReadAt: 'desc'
        }
      }
    }
  });

  const historyNovels = userWithHistory?.readingHistory.map(h => h.story) || [];

  return <LibraryView initialNovels={historyNovels as any} initialTab="history" />;
}
