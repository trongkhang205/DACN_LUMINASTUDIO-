import { NovelController } from '@/controllers/NovelController';
import { HomeView } from '@/views/HomeView';

// ═══ [V18-GĐ1] ISR 60s + gộp truy vấn top lượt xem (loại bỏ truy vấn trùng lặp getFeaturedNovels/getPopularNovels) ═══
export const revalidate = 60;

export default async function HomePage() {
  const [popularNovels, recentUpdates, completedNovels, genres] = await Promise.all([
    NovelController.getPopularNovels(30).catch(() => []),
    NovelController.getRecentUpdates(30).catch(() => []),
    NovelController.getCompletedNovels(20).catch(() => []),
    NovelController.getAllGenres().catch(() => []),
  ]);

  const featuredNovels = popularNovels.slice(0, 10);

  return (
    <HomeView
      featuredNovels={featuredNovels}
      popularNovels={popularNovels}
      recentUpdates={recentUpdates}
      completedNovels={completedNovels}
      genres={genres}
    />
  );
}
