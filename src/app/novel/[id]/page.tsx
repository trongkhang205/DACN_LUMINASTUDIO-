import { Metadata } from 'next';
import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelController } from '@/controllers/NovelController';
import { NovelDetailView } from '@/views/NovelDetailView';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const resolvedParams = await params;
  const id = resolvedParams.id;
  const novel = await NovelController.getNovelById(id);

  if (!novel) return { title: 'Không tìm thấy truyện | LuminaNovel' };

  return {
    title: `${novel.title} - Đọc truyện ${novel.type === 1 ? 'Manga' : 'Novel'} Galaxy Edition | HKT Team`,
    description: novel.description?.slice(0, 160) || `Đọc truyện ${novel.title} của tác giả ${novel.author} tại LuminaNovel Galaxy. Khám phá vũ trụ truyện chữ và tranh phong cách Galaxy Premium.`,
    openGraph: {
      title: novel.title,
      description: novel.description?.slice(0, 160),
      images: [novel.coverImage || ''],
      type: 'book',
    },
    twitter: {
      card: 'summary_large_image',
      title: novel.title,
      description: novel.description?.slice(0, 160),
      images: [novel.coverImage || ''],
    },
  };
}

export default async function NovelDetailPage({ params }: Props) {
  const resolvedParams = await params;
  const id = resolvedParams.id;
  const session = await getServerSession(authOptions);
  const isAdmin = session && (session.user as any)?.role >= 1;
  
  const novel = await NovelController.getNovelById(id, !isAdmin);
  const chapters = await NovelController.getChapterListByNovelId(id);
  
  // Lấy truyện liên quan bằng DB query trực tiếp — tránh load toàn bộ vào RAM
  const relatedNovels = novel
    ? await NovelController.getRelatedNovels(id, novel.genre.join(', '), 5)
    : [];

  // Lấy chương đang đọc dở (nếu đã đăng nhập)
  let lastReadChapterId: string | undefined;
  if (session) {
    const history = await prisma.readingHistory.findUnique({
      where: {
        userId_storyId: {
          userId: (session.user as any).id,
          storyId: id,
        },
      },
      select: { chapterId: true },
    });
    lastReadChapterId = history?.chapterId ?? undefined;
  }

  if (!novel) {
    return (
      <div className="min-h-screen flex flex-col bg-[#0D0D0D]">
        <Header />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-white mb-2">Không tìm thấy truyện</h1>
            <Link href="/" className="text-nebula hover:text-indigo-700">
              Về trang chủ
            </Link>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': novel.type === 1 ? 'ComicSeries' : 'Book',
    'name': novel.title,
    'author': {
      '@type': 'Person',
      'name': novel.author || 'Đang cập nhật',
    },
    'description': novel.description,
    'image': novel.coverImage,
    'genre': novel.genre,
    'aggregateRating': {
      '@type': 'AggregateRating',
      'ratingValue': novel.rating || 4.5,
      'reviewCount': novel.ratingCount || 10,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <NovelDetailView 
        novel={novel}
        chapters={chapters}
        relatedNovels={relatedNovels}
        lastReadChapterId={lastReadChapterId}
        initialSession={session}
      />
    </>
  );
}
