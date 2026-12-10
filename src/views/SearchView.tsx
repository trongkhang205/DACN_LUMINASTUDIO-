import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelCard } from '@/components/NovelCard';
import { Search } from 'lucide-react';
import { Novel } from '@/models/types';

interface SearchViewProps {
  query: string;
  searchResults: Novel[];
}

export function SearchView({ query, searchResults }: SearchViewProps) {
  return (
    <div className="min-h-screen flex flex-col text-[#1A0A14] relative" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Subtle pink bg decorations */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-[10%] left-[-10%] w-[50%] h-[50%] bg-[#E91E8C]/4 blur-[120px] rounded-full" />
        <div className="absolute bottom-[10%] right-[-10%] w-[50%] h-[50%] bg-[#F472B6]/4 blur-[120px] rounded-full" />
      </div>

      <Header />

      <section className="flex-1 py-12 relative z-10 pt-32">
        <div className="max-w-7xl mx-auto px-6 lg:px-10">

          {/* Search Result Card */}
          <div className="mb-12 bg-[#FFF5F9] border border-pink-200 rounded-[3rem] p-10 md:p-12 shadow-[0_8px_40px_rgba(233,30,140,0.08)] relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-[#E91E8C]/5 blur-3xl rounded-full pointer-events-none" />

            <div className="flex items-center gap-6 mb-8">
              <div className="p-4 bg-[#FDF2F8] rounded-3xl border border-pink-200 shadow-sm">
                <Search className="w-9 h-9 text-[#E91E8C]" />
              </div>
              <div>
                <h1 className="text-4xl md:text-5xl font-black text-[#1A0A14] italic tracking-tight uppercase">Kết quả tìm kiếm</h1>
                <div className="mt-1 px-3 py-1 bg-white border border-pink-100 rounded-full w-fit">
                  <span className="text-[9px] font-black uppercase tracking-[0.4em] text-[#9D5E7B]">
                    {query ? "Hoàn tất tra cứu" : "Gợi ý nổi bật"}
                  </span>
                </div>
              </div>
            </div>

            <p className="text-[#6B2D50] text-lg font-medium leading-relaxed max-w-3xl">
              Tìm thấy{' '}
              <span className="text-[#1A0A14] font-black italic text-3xl mx-2">{searchResults.length}</span>
              {' '}tác phẩm khớp với từ khóa{' '}
              <span className="text-[#E91E8C] font-black italic">&quot;{query}&quot;</span>
            </p>
          </div>

          {/* Results Grid */}
          {searchResults.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-8">
              {searchResults.map((novel) => (
                <NovelCard key={novel.id} novel={novel} />
              ))}
            </div>
          ) : (
            /* Empty State */
            <div className="text-center py-32 bg-[#FFF5F9] rounded-[4rem] border-2 border-dashed border-pink-200 relative overflow-hidden group max-w-2xl mx-auto">
              <div className="absolute inset-0 bg-[#E91E8C]/3 blur-3xl" />
              <div className="relative z-10 px-10">
                <div className="w-28 h-28 bg-[#FDF2F8] rounded-[2rem] border border-pink-200 flex items-center justify-center mx-auto mb-10 group-hover:scale-110 group-hover:rotate-[360deg] transition-all duration-1000 shadow-sm">
                  <Search className="w-12 h-12 text-[#D4A5C1]" />
                </div>
                <h2 className="text-4xl font-black text-[#1A0A14] mb-6 uppercase italic tracking-tight">Không tìm thấy</h2>
                <p className="text-[#9D5E7B] mb-12 max-w-sm mx-auto text-sm font-medium leading-relaxed">
                  Không có tác phẩm nào khớp với từ khóa <span className="text-[#E91E8C] font-black">&quot;{query}&quot;</span>. Hãy thử tìm với từ khóa khác.
                </p>
                <Link
                  href="/"
                  prefetch={false}
                  className="inline-flex items-center gap-3 px-10 py-4 bg-[#E91E8C] text-white font-black uppercase tracking-[0.3em] text-[11px] rounded-3xl hover:bg-[#C01278] transition-all shadow-[0_8px_24px_rgba(233,30,140,0.25)] hover:scale-105 active:scale-95 italic"
                >
                  Về trang chủ
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      <Footer />
    </div>
  );
}
