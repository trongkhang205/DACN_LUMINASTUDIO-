import { prisma } from "@/lib/prisma";
import { RankingView } from "@/views/RankingView";
import { Metadata } from "next";
import { unstable_cache } from "next/cache";

// ═══ [V37-Fix] force-dynamic + unstable_cache 5 phút: tránh đóng băng trang rỗng lúc build, runtime vẫn cache nhanh ═══
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bảng Xếp Hạng | LuminaNovel Galaxy",
  description: "Khám phá những thực thể dẫn đầu vũ trụ LuminaNovel qua các chỉ số Tầm nhìn, Tên tuổi và Tương tác.",
};

const RANKING_STORY_SELECT = {
  id: true,
  title: true,
  originalTitle: true, // [V18-Title]
  author: true,
  coverImage: true,
  category: true,
  status: true,
  type: true,
  rating: true,
  ratingCount: true,
  views: true,
  createdAt: true,
} as const;

const getCachedRankings = unstable_cache(
  async () => {
    const [
      viewsNovel,
      viewsManga,
      ratingNovel,
      ratingManga,
      bookmarksNovel,
      bookmarksManga,
      likesNovel,
      likesManga,
    ] = await Promise.all([
      prisma.story.findMany({
        where: { isApproved: true, type: 0 },
        select: RANKING_STORY_SELECT,
        orderBy: { views: 'desc' },
        take: 20,
      }),
      prisma.story.findMany({
        where: { isApproved: true, type: 1 },
        select: RANKING_STORY_SELECT,
        orderBy: { views: 'desc' },
        take: 20,
      }),
      prisma.story.findMany({
        where: { ratingCount: { gt: 0 }, isApproved: true, type: 0 },
        select: RANKING_STORY_SELECT,
        orderBy: [{ rating: 'desc' }, { ratingCount: 'desc' }],
        take: 20,
      }),
      prisma.story.findMany({
        where: { ratingCount: { gt: 0 }, isApproved: true, type: 1 },
        select: RANKING_STORY_SELECT,
        orderBy: [{ rating: 'desc' }, { ratingCount: 'desc' }],
        take: 20,
      }),
      prisma.story.findMany({
        where: { isApproved: true, type: 0 },
        select: {
          ...RANKING_STORY_SELECT,
          _count: { select: { bookmarks: true } },
        },
        orderBy: { bookmarks: { _count: 'desc' } },
        take: 20,
      }),
      prisma.story.findMany({
        where: { isApproved: true, type: 1 },
        select: {
          ...RANKING_STORY_SELECT,
          _count: { select: { bookmarks: true } },
        },
        orderBy: { bookmarks: { _count: 'desc' } },
        take: 20,
      }),
      prisma.story.findMany({
        where: { isApproved: true, type: 0 },
        select: {
          ...RANKING_STORY_SELECT,
          _count: { select: { likes: true } },
        },
        orderBy: { likes: { _count: 'desc' } },
        take: 20,
      }),
      prisma.story.findMany({
        where: { isApproved: true, type: 1 },
        select: {
          ...RANKING_STORY_SELECT,
          _count: { select: { likes: true } },
        },
        orderBy: { likes: { _count: 'desc' } },
        take: 20,
      }),
    ]);

    return [
      [...viewsNovel, ...viewsManga],
      [...ratingNovel, ...ratingManga],
      [...bookmarksNovel, ...bookmarksManga],
      [...likesNovel, ...likesManga],
    ];
  },
  ["ranking-data-v37"],
  { revalidate: 300, tags: ["rankings"] }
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
