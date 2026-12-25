import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelCard } from '@/components/NovelCard';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Novel } from '@/models/types';

interface SearchGenreOption {
  name: string;
  slug: string;
}

interface SearchViewProps {
  query: string;
  category?: string;
  status?: number | null;
  sort?: 'newest' | 'views' | 'rating';
  page?: number;
  totalPages?: number;
  totalItems?: number;
  genres?: SearchGenreOption[];
  searchResults: Novel[];
}

function buildSearchHref(params: {
  q?: string;
  category?: string;
  status?: number | null;
  sort?: string;
  page?: number;
}): string {
  const sp = new URLSearchParams();
  if (params.q && params.q.trim()) sp.set('q', params.q.trim());
  if (params.category && params.category !== 'all') sp.set('category', params.category);
  if (params.status === 0 || params.status === 1) sp.set('status', String(params.status));
  if (params.sort && params.sort !== 'views') sp.set('sort', params.sort);
  if (params.page && params.page > 1) sp.set('page', String(params.page));
  const qs = sp.toString();
  return qs ? `/search?${qs}` : '/search';
}

export function SearchView({
  query,
  category = 'all',
  status = null,
  sort = 'views',
  page = 1,
  totalPages = 1,
  totalItems,
  genres = [],
  searchResults,
}: SearchViewProps) {
  const resolvedTotal = typeof totalItems === 'number' ? totalItems : searchResults.length;
  const hasFilters = Boolean(query || (category && category !== 'all') || status !== null);

  return (
    <div
      className="min-h-screen flex flex-col relative transition-colors"
      style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-main)' }}
    >
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-[10%] left-[-10%] w-[50%] h-[50%] bg-[#E91E8C]/4 blur-[120px] rounded-full" />
        <div className="absolute bottom-[10%] right-[-10%] w-[50%] h-[50%] bg-[#F472B6]/4 blur-[120px] rounded-full" />
      </div>

      <Header />

      <section className="flex-1 py-12 relative z-10 pt-32">
        <div className="max-w-7xl mx-auto px-6 lg:px-10">
          {/* Search Summary & Filter Bar */}
          <div
            className="mb-10 rounded-[2.5rem] p-7 md:p-10 border shadow-[0_8px_40px_rgba(233,30,140,0.08)] relative overflow-hidden space-y-6"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div
                  className="p-3.5 rounded-2xl border shadow-sm"
                  style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}
                >
                  <Search className="w-7 h-7 text-[#E91E8C]" />
                </div>
                <div>
                  <h1 className="text-2xl md:text-4xl font-black italic tracking-tight uppercase">
                    Kết quả tìm kiếm
                  </h1>
                  <p className="text-xs font-bold mt-1" style={{ color: 'var(--text-muted)' }}>
                    Hỗ trợ tiếng Việt có dấu, không dấu, ký tự kết hợp và lọc thể loại
                  </p>
                </div>
              </div>

              {/* Sort options */}
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sắp xếp kết quả">
                {(
                  [
                    { id: 'views', label: 'Đọc nhiều' },
                    { id: 'newest', label: 'Mới nhất' },
                    { id: 'rating', label: 'Đánh giá cao' },
                  ] as const
                ).map((s) => {
                  const active = sort === s.id;
                  return (
                    <Link
                      key={s.id}
                      href={buildSearchHref({ q: query, category, status, sort: s.id, page: 1 })}
                      prefetch={false}
                      data-testid={`search-sort-${s.id}`}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                        active
                          ? 'bg-[#E91E8C] text-white border-[#E91E8C]'
                          : 'hover:border-[#E91E8C]/50'
                      }`}
                      style={
                        active
                          ? undefined
                          : {
                              backgroundColor: 'var(--bg-secondary)',
                              borderColor: 'var(--border-default)',
                              color: 'var(--text-main)',
                            }
                      }
                    >
                      {s.label}
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* Inline search form + status filter */}
            <form action="/search" method="GET" className="flex flex-col sm:flex-row gap-3">
              {category && category !== 'all' && (
                <input type="hidden" name="category" value={category} />
              )}
              {sort && sort !== 'views' && <input type="hidden" name="sort" value={sort} />}
              <input
                type="search"
                name="q"
                defaultValue={query}
                aria-label="Nhập từ khóa tìm truyện có dấu hoặc không dấu"
                placeholder="Nhập tên truyện, tác giả (có dấu hoặc không dấu)..."
                data-testid="search-page-input"
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-2xl border text-sm font-medium focus:outline-none focus:border-[#E91E8C]"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-main)',
                }}
              />
              <button
                type="submit"
                data-testid="search-page-submit"
                className="px-6 py-2.5 min-h-[44px] rounded-2xl bg-[#E91E8C] hover:bg-[#C01278] text-white text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
              >
                Tìm kiếm
              </button>
            </form>

            {/* Genre & status filter pills */}
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={buildSearchHref({ q: query, category: 'all', status, sort, page: 1 })}
                prefetch={false}
                data-testid="search-genre-all"
                className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                  !category || category === 'all'
                    ? 'bg-[#E91E8C] text-white border-[#E91E8C]'
                    : 'hover:border-[#E91E8C]/50'
                }`}
                style={
                  !category || category === 'all'
                    ? undefined
                    : {
                        backgroundColor: 'var(--bg-secondary)',
                        borderColor: 'var(--border-default)',
                        color: 'var(--text-muted)',
                      }
                }
              >
                Tất cả thể loại
              </Link>
              {genres.slice(0, 12).map((g) => {
                const active = category === g.slug || category === g.name;
                return (
                  <Link
                    key={g.slug}
                    href={buildSearchHref({ q: query, category: g.slug, status, sort, page: 1 })}
                    prefetch={false}
                    data-testid={`search-genre-${g.slug}`}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                      active
                        ? 'bg-[#E91E8C] text-white border-[#E91E8C]'
                        : 'hover:border-[#E91E8C]/50'
                    }`}
                    style={
                      active
                        ? undefined
                        : {
                            backgroundColor: 'var(--bg-secondary)',
                            borderColor: 'var(--border-default)',
                            color: 'var(--text-muted)',
                          }
                    }
                  >
                    {g.name}
                  </Link>
                );
              })}
            </div>

            <p className="text-sm md:text-base font-medium leading-relaxed" data-testid="search-result-summary">
              {hasFilters ? (
                <>
                  Tìm thấy{' '}
                  <span className="font-black italic text-2xl mx-1.5 text-[#E91E8C]" data-testid="search-total-count">
                    {resolvedTotal}
                  </span>{' '}
                  tác phẩm phù hợp
                  {query ? (
                    <>
                      {' '}với từ khóa <span className="text-[#E91E8C] font-black italic">&quot;{query}&quot;</span>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  Khám phá{' '}
                  <span className="font-black italic text-2xl mx-1.5 text-[#E91E8C]" data-testid="search-total-count">
                    {resolvedTotal}
                  </span>{' '}
                  tác phẩm đã kiểm duyệt trên kệ
                </>
              )}
            </p>
          </div>

          {/* Results Grid */}
          {searchResults.length > 0 ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6 md:gap-8" data-testid="search-results-grid">
                {searchResults.map((novel) => (
                  <div key={novel.id} data-testid={`search-card-${novel.id}`} className="flex flex-col gap-1.5">
                    <NovelCard novel={novel} />
                    <p className="text-[11px] font-semibold truncate px-1" style={{ color: 'var(--text-muted)' }}>
                      {novel.author ? `Tác giả: ${novel.author}` : 'Tác giả: Đang cập nhật'}
                    </p>
                  </div>
                ))}
              </div>

              {/* Pagination Controls */}
              {totalPages > 1 && (
                <nav
                  aria-label="Phân trang kết quả tìm kiếm"
                  data-testid="search-pagination"
                  className="mt-12 flex items-center justify-center gap-3"
                >
                  {page > 1 ? (
                    <Link
                      href={buildSearchHref({ q: query, category, status, sort, page: page - 1 })}
                      prefetch={false}
                      data-testid="search-prev-page"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-bold hover:border-[#E91E8C] transition-colors"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)' }}
                    >
                      <ChevronLeft className="w-4 h-4 text-[#E91E8C]" />
                      <span>Trang trước</span>
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-bold opacity-40 cursor-not-allowed" style={{ borderColor: 'var(--border-default)' }}>
                      <ChevronLeft className="w-4 h-4" />
                      <span>Trang trước</span>
                    </span>
                  )}

                  <span className="px-4 py-2 rounded-xl text-xs font-black bg-[#E91E8C]/10 text-[#E91E8C]" data-testid="search-page-indicator">
                    Trang {page} / {totalPages}
                  </span>

                  {page < totalPages ? (
                    <Link
                      href={buildSearchHref({ q: query, category, status, sort, page: page + 1 })}
                      prefetch={false}
                      data-testid="search-next-page"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-bold hover:border-[#E91E8C] transition-colors"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)' }}
                    >
                      <span>Trang sau</span>
                      <ChevronRight className="w-4 h-4 text-[#E91E8C]" />
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-bold opacity-40 cursor-not-allowed" style={{ borderColor: 'var(--border-default)' }}>
                      <span>Trang sau</span>
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  )}
                </nav>
              )}
            </>
          ) : (
            /* Empty State */
            <div
              className="text-center py-24 rounded-[3rem] border-2 border-dashed relative overflow-hidden max-w-2xl mx-auto"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)' }}
            >
              <div className="relative z-10 px-8">
                <div
                  className="w-20 h-20 rounded-3xl border flex items-center justify-center mx-auto mb-6 shadow-sm"
                  style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}
                >
                  <Search className="w-9 h-9 text-[#E91E8C]" />
                </div>
                <h2 className="text-2xl md:text-3xl font-black mb-3 uppercase italic tracking-tight">
                  Không tìm thấy
                </h2>
                <p className="mb-8 max-w-sm mx-auto text-sm font-medium leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Không có tác phẩm công khai nào khớp với bộ lọc hiện tại. Hãy thử đổi từ khóa hoặc chọn lại thể loại.
                </p>
                <Link
                  href="/search"
                  prefetch={false}
                  className="inline-flex items-center gap-3 px-8 py-3.5 bg-[#E91E8C] text-white font-black uppercase tracking-[0.2em] text-[11px] rounded-2xl hover:bg-[#C01278] transition-all shadow-[0_8px_24px_rgba(233,30,140,0.25)]"
                >
                  Xem toàn bộ kệ truyện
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
