import AdminNovelListView from '@/views/AdminNovelListView';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Quản lý truyện | LuminaAdmin',
};

export default async function AdminNovelsPage() {
  // Lấy toàn bộ danh sách truyện kèm số chương thực tế từ SQL Server
  const rawNovels = await prisma.story.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      _count: {
        select: { chapters: true },
      },
    },
  });

  const novels = rawNovels.map(({ _count, ...story }) => ({
    ...story,
    chapterCount: _count.chapters,
  }));

  return <AdminNovelListView initialNovels={novels as any} />;
}
