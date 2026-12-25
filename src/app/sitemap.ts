import { MetadataRoute } from 'next';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || 'https://luminatruyen.click';

  // Base pages
  const routes = [
    '',
    '/genre/all',
    '/ranking',
    '/settings',
    '/library',
  ].map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: 'daily' as const,
    priority: route === '' ? 1 : 0.8,
  }));

  // Novel pages
  try {
    const stories = await prisma.story.findMany({
      where: { isApproved: true },
      select: { id: true, createdAt: true },
    });

    const storyRoutes = stories.map((story) => ({
      url: `${baseUrl}/novel/${story.id}`,
      lastModified: story.createdAt,
      changeFrequency: 'weekly' as const,
      priority: 0.6,
    }));

    return [...routes, ...storyRoutes];
  } catch (error) {
    console.error('Error generating sitemap:', error);
    return routes;
  }
}
