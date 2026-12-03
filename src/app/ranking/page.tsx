import { prisma } from "@/lib/prisma";
import { RankingView } from "@/views/RankingView";
import { Metadata } from "next";
import { unstable_cache } from "next/cache";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bảng Xếp Hạng | LuminaNovel Galaxy",
  description: "Khám phá những thực thể dẫn đầu vũ trụ LuminaNovel qua các chỉ số Tầm nhìn, Tên tuổi và Tương tác.",
};

// Cache the ranking data for 1 hour to improve performance
const getCachedRankings = unstable_cache(
  async () => {
    console.log("[Ranking] Fetching fresh ranking data from DB...");
    return await Promise.all([
      // 1. Fetch View Rankings
      prisma.story.findMany({
        where: { isApproved: true },
        orderBy: { views: 'desc' },
        take: 20
      }),

      // 2. Fetch Rating Rankings (Only if have enough ratings to be credible)
      prisma.story.findMany({
        where: { 
          ratingCount: { gt: 0 },
          isApproved: true 
        },
        orderBy: { rating: 'desc' },
        take: 20
      }),

      // 3. Fetch Bookmark Rankings (Needs Aggregation)
      prisma.story.findMany({
        where: { isApproved: true },
        include: {
          _count: {
            select: { bookmarks: true }
          }
        },
        orderBy: {
          bookmarks: {
            _count: 'desc'
          }
        },
        take: 20
      }),

      // 4. Fetch Like Rankings
      prisma.story.findMany({
        where: { isApproved: true },
        include: {
          _count: {
            select: { likes: true }
          }
        },
        orderBy: {
          likes: {
            _count: 'desc'
          }
        },
        take: 20
      })
    ]);
  },
  ["ranking-data-v1"],
  { revalidate: 3600, tags: ["rankings"] }
);

export default async function RankingPage() {
  // Use cached data to eliminate waterfall and DB load
  const [
    viewRankings,
    ratingRankings,
    bookmarkRankingsRaw,
    likeRankingsRaw
  ] = await getCachedRankings().catch(() => [[], [], [], []] as any);

  const bookmarkRankings = (bookmarkRankingsRaw as any[]).map((story: any) => ({
    ...story,
    bookmarkCount: story._count.bookmarks
  }));

  const likeRankings = (likeRankingsRaw as any[]).map((story: any) => ({
    ...story,
    likeCount: story._count.likes
  }));

  return (
    <RankingView 
      viewRankings={viewRankings as any}
      ratingRankings={ratingRankings as any}
      bookmarkRankings={bookmarkRankings as any}
      likeRankings={likeRankings as any}
    />
  );
}
