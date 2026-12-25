import { NovelController } from '@/controllers/NovelController';
import { HomeView } from '@/views/HomeView';
import { unstable_cache } from 'next/cache';

// ═══ [V37-Fix] force-dynamic + unstable_cache: KHÔNG bao giờ đóng băng trang rỗng lúc build/khi DB tạm mất kết nối, nhưng runtime vẫn cache 60s siêu nhanh ═══
export const dynamic = 'force-dynamic';

const getCachedHomeData = unstable_cache(
  async () => {
    const [popularNovelList, popularMangaList, recentNovelList, recentMangaList, genres] = await Promise.all([
      NovelController.getPopularNovels(18, 0),
      NovelController.getPopularNovels(18, 1),
      NovelController.getRecentUpdates(12, 0),
      NovelController.getRecentUpdates(12, 1),
      NovelController.getAllGenres(),
    ]);

    return {
      popularNovels: [...popularNovelList, ...popularMangaList],
      recentUpdates: [...recentNovelList, ...recentMangaList],
      featuredNovels: [...popularNovelList.slice(0, 6), ...popularMangaList.slice(0, 6)],
      genres,
    };
  },
  ['home-data-v37'],
  { revalidate: 60, tags: ['home'] }
);

export default async function HomePage() {
  const data = await getCachedHomeData().catch(() => ({
    popularNovels: [],
    recentUpdates: [],
    featuredNovels: [],
    genres: [],
  }));

  return (
    <HomeView
      featuredNovels={data.featuredNovels}
      popularNovels={data.popularNovels}
      recentUpdates={data.recentUpdates}
      completedNovels={[]}
      genres={data.genres}
    />
  );
}
