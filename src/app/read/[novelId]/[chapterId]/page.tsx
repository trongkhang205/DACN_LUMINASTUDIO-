import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelController } from '@/controllers/NovelController';
import ChapterReadView from '@/views/ChapterReadView';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { readChapterCacheIndex } from '@/lib/manga-chapter-cache';

type Props = { params: Promise<{ novelId: string; chapterId: string }> };

export default async function ReadNovelPage({ params }: Props) {
  const resolvedParams = await params;
  const novelId = resolvedParams.novelId;
  const chapterId = resolvedParams.chapterId;

  const session = await getServerSession(authOptions);
  const isAdmin = session && (session.user as any)?.role >= 1;
  
  // Chạy tất cả truy vấn DB song song với fallback an toàn nếu DB tạm ngắt kết nối
  const [novel, chapter, allChapters, latestMangaJob] = await Promise.all([
    NovelController.getNovelById(novelId, !isAdmin).catch(() => null),
    NovelController.getChapterById(chapterId).catch(() => null),
    NovelController.getChapterListByNovelId(novelId).catch(() => []),
    prisma.mangaTranslationJob
      .findFirst({
        where: { chapterId, status: 'COMPLETED' },
        orderBy: { updatedAt: 'desc' },
        include: {
          pageResults: {
            orderBy: { pageIndex: 'asc' },
            select: { pageIndex: true, originalUrl: true, finalUrl: true },
          },
        },
      })
      .catch(() => null),
  ]);
  
  // Tất cả chương truyện đều miễn phí đọc 100%
  if (!novel || !chapter) {
    return (
      <div className="min-h-screen flex flex-col bg-[#030712] selection:bg-nebula/30">
        <Header />
        <div className="flex-1 flex flex-col items-center justify-center relative overflow-hidden px-6">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-nebula/10 blur-[150px] rounded-full pointer-events-none" />
          
          <div className="glass-crystal p-16 rounded-[4rem] border border-white/10 shadow-3xl text-center relative z-10 max-w-2xl w-full">
            <div className="w-24 h-24 bg-rose-500/10 rounded-[2rem] border border-rose-500/20 flex items-center justify-center mx-auto mb-10">
               <span className="text-4xl">⚠️</span>
            </div>
            <h1 className="text-4xl md:text-5xl font-black italic font-display text-white tracking-tighter uppercase mb-6 leading-none">Vùng không gian bị lỗi</h1>
            <p className="text-slate-500 font-bold uppercase text-[10px] tracking-[0.4em] mb-12">Không tìm thấy dữ liệu chương hoặc bộ truyện tại tọa độ này.</p>
            
            <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
              <Link href="/" className="px-10 py-5 bg-white text-slate-950 rounded-[2rem] font-black uppercase tracking-[0.3em] text-[10px] hover:bg-slate-100 transition-all shadow-xl active:scale-95">
                Về trạm chủ
              </Link>
              {novel && isAdmin && (
                <Link href={`/admin/novels`} className="px-10 py-5 bg-nebula/10 text-nebula rounded-[2rem] font-black uppercase tracking-[0.3em] text-[10px] border border-nebula/20 hover:bg-nebula/20 transition-all shadow-xl active:scale-95">
                  Quản trị: Sửa lỗi
                </Link>
              )}
            </div>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  const currentIndex = allChapters.findIndex((c: any) => c.id === chapterId);
  const prevChapter = currentIndex > 0 ? allChapters[currentIndex - 1] : null;
  const nextChapter = currentIndex < allChapters.length - 1 ? allChapters[currentIndex + 1] : null;

  // Lấy sẵn 5 URL ảnh đầu của Chương tiếp theo (chỉ cho Truyện Tranh) để dịch đón đầu 0 giây chờ khi đọc qua 65% chương!
  const nextChapterPreviewImages: string[] =
    novel.type === 1 && nextChapter?.id
      ? (
          await prisma.chapterImage
            .findMany({
              where: { chapterId: nextChapter.id },
              orderBy: { order: 'asc' },
              take: 5,
              select: { url: true },
            })
            .catch(() => [])
        )
          .map((img) => img.url)
          .filter(Boolean)
      : [];

  const translatedPages =
    latestMangaJob?.pageResults?.length
      ? latestMangaJob.pageResults.map((p) => ({
          pageIndex: p.pageIndex,
          originalUrl: p.originalUrl,
          finalUrl: p.finalUrl,
        }))
      : [];

  // Đọc chỉ mục cache sẵn có trên ổ đĩa (<2ms, 0 SQL, 0 gọi AI) cho truyện tranh để F5/mở lại nạp tức thì!
  const cachedMangaByLang = novel.type === 1 ? readChapterCacheIndex(chapterId) : {};

  return (
    <ChapterReadView 
      key={chapter.id}
      novel={novel}
      chapter={chapter}
      allChapters={allChapters.map(c => ({ id: c.id, title: c.title, orderIndex: (c as any).number || (c as any).orderIndex }))}
      prevChapter={prevChapter}
      nextChapter={nextChapter}
      translatedPages={translatedPages}
      nextChapterPreviewImages={nextChapterPreviewImages}
      cachedMangaByLang={cachedMangaByLang}
    />
  );
}
