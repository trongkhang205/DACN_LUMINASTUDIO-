import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelController } from '@/controllers/NovelController';
import ChapterReadView from '@/views/ChapterReadView';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { readChapterCacheIndexAsync } from '@/lib/manga-chapter-cache';

type Props = { params: Promise<{ novelId: string; chapterId: string }> };

export default async function ReadNovelPage({ params }: Props) {
  const resolvedParams = await params;
  const novelId = resolvedParams.novelId;
  const chapterId = resolvedParams.chapterId;

  const session = await getServerSession(authOptions);
  const isAdmin = session && (session.user as any)?.role >= 1;
  
  // ═══ [V18-GĐ1] Truy vấn song song & kiểm tra chặt chapter.novelId === novel.id (chống đọc lậu chương chưa duyệt / lệch truyện) ═══
  const [novel, chapter, allChapters] = await Promise.all([
    NovelController.getNovelById(novelId, !isAdmin).catch(() => null),
    NovelController.getChapterById(chapterId).catch(() => null),
    NovelController.getChapterListByNovelId(novelId).catch(() => []),
  ]);

  // Tất cả chương truyện đều miễn phí đọc 100%, nhưng BẮT BUỘC chương phải thuộc đúng bộ truyện
  if (!novel || !chapter || chapter.novelId !== novel.id) {
    return (
      <div className="min-h-screen flex flex-col bg-[#FFF5F9] dark:bg-[#0B0D17] text-[#1A0A14] dark:text-[#F8FAFC] transition-colors">
        <Header />
        <main className="flex-1 flex flex-col items-center justify-center relative overflow-hidden px-4 sm:px-6 py-24">
          <div className="w-full max-w-xl rounded-[2rem] border border-pink-200/80 dark:border-[#EC4899]/20 bg-white/95 dark:bg-[#0F1322]/95 p-8 sm:p-12 text-center shadow-[0_16px_48px_rgba(233,30,140,0.10)] dark:shadow-[0_16px_48px_rgba(0,0,0,0.45)]">
            <div className="w-16 h-16 rounded-2xl bg-[#FDF2F8] dark:bg-[#EC4899]/15 border border-pink-200 dark:border-[#EC4899]/30 flex items-center justify-center mx-auto mb-6 text-3xl">
              📖
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[#1A0A14] dark:text-white mb-3">
              Không tìm thấy chương truyện
            </h1>
            <p className="text-sm text-[#6B2D50] dark:text-slate-400 leading-relaxed mb-8">
              {novel
                ? `Bộ truyện "${novel.title}" hiện chưa có chương này hoặc chương đang được cập nhật.`
                : 'Đường dẫn truyện hoặc chương bạn tìm không tồn tại hoặc đã bị gỡ.'}
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              {novel && (
                <Link
                  href={`/novel/${novel.id}`}
                  className="w-full sm:w-auto px-7 py-3.5 bg-[#E91E8C] text-white rounded-2xl font-bold text-sm hover:bg-[#C01278] transition-all shadow-md active:scale-95"
                >
                  Quay lại trang truyện
                </Link>
              )}
              <Link
                href="/"
                className={`w-full sm:w-auto px-7 py-3.5 rounded-2xl font-bold text-sm transition-all active:scale-95 ${
                  novel
                    ? 'bg-[#FDF2F8] dark:bg-slate-800/80 text-[#6B2D50] dark:text-slate-200 border border-pink-200 dark:border-slate-700 hover:border-[#E91E8C]'
                    : 'bg-[#E91E8C] text-white hover:bg-[#C01278] shadow-md'
                }`}
              >
                Về trang chủ
              </Link>
              {novel && isAdmin && (
                <Link
                  href="/admin/novels"
                  className="w-full sm:w-auto px-6 py-3.5 bg-pink-50 dark:bg-[#EC4899]/15 text-[#E91E8C] dark:text-[#F472B6] rounded-2xl font-bold text-sm border border-pink-200 dark:border-[#EC4899]/30 hover:bg-[#E91E8C] hover:text-white transition-all active:scale-95"
                >
                  Quản trị truyện
                </Link>
              )}
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const currentIndex = allChapters.findIndex((c: any) => c.id === chapterId);
  const prevChapter = currentIndex > 0 ? allChapters[currentIndex - 1] : null;
  const nextChapter = currentIndex < allChapters.length - 1 ? allChapters[currentIndex + 1] : null;

  // ═══ [V18-GĐ1] Chỉ truy vấn Manga Job, ảnh chương tiếp theo & cache đĩa bất đồng bộ khi là Truyện Tranh (novel.type === 1) ═══
  const [latestMangaJob, nextChapterPreviewImages, cachedMangaByLang] =
    novel.type === 1
      ? await Promise.all([
          prisma.mangaTranslationJob
            .findFirst({
              where: { chapterId, status: 'COMPLETED' },
              orderBy: { updatedAt: 'desc' },
              include: {
                pageResults: {
                  orderBy: { pageIndex: 'asc' },
                  select: { pageIndex: true, originalUrl: true, finalUrl: true, bubblesData: true },
                },
              },
            })
            .catch(() => null),
          nextChapter?.id
            ? prisma.chapterImage
                .findMany({
                  where: { chapterId: nextChapter.id },
                  orderBy: { order: 'asc' },
                  take: 5,
                  select: { url: true },
                })
                .then((rows) => rows.map((img) => img.url).filter(Boolean))
                .catch(() => [])
            : Promise.resolve([] as string[]),
          readChapterCacheIndexAsync(chapterId),
        ])
      : [null, [] as string[], {} as Record<string, Record<number, string>>];

  const translatedPages =
    latestMangaJob?.pageResults?.length
      ? latestMangaJob.pageResults.map((p) => {
          let bubbles: any[] = [];
          if (p.bubblesData) {
            try {
              const parsed = JSON.parse(p.bubblesData);
              if (Array.isArray(parsed)) bubbles = parsed;
            } catch {
              // ignore invalid json
            }
          }
          return {
            pageIndex: p.pageIndex,
            originalUrl: p.originalUrl,
            finalUrl: p.finalUrl,
            bubbles,
          };
        })
      : [];

  // [V37-H21] Giữ nguyên contentOriginal để người đọc chuyển về "Gốc (auto)" hiển thị đúng văn bản gốc; dùng ?? để hỗ trợ Chương 0
  return (
    <ChapterReadView 
      key={chapter.id}
      novel={novel}
      chapter={chapter as any}
      allChapters={allChapters.map(c => ({ id: c.id, title: c.title, orderIndex: (c as any).number ?? (c as any).orderIndex ?? 0 }))}
      prevChapter={prevChapter}
      nextChapter={nextChapter}
      translatedPages={translatedPages}
      nextChapterPreviewImages={nextChapterPreviewImages}
      cachedMangaByLang={cachedMangaByLang}
    />
  );
}
