import { NovelController } from '@/controllers/NovelController';
import { HomeView } from '@/views/HomeView';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  // Execute all queries in parallel with safe fallback if DB is temporarily unreachable
  const [featuredNovels, popularNovels, recentUpdates, completedNovels, genres] = await Promise.all([
    NovelController.getFeaturedNovels(10).catch(() => []),
    NovelController.getPopularNovels(30).catch(() => []),
    NovelController.getRecentUpdates(30).catch(() => []),
    NovelController.getCompletedNovels(20).catch(() => []),
    NovelController.getAllGenres().catch(() => []),
  ]);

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
