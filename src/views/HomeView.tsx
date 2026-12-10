"use client";

import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { BannerCarousel } from '@/components/BannerCarousel';
import { NovelCard } from '@/components/NovelCard';
import { ScrollReveal } from '@/components/ScrollReveal';
import { ChevronRight, Clock, Star, TrendingUp, Sparkles, Languages } from 'lucide-react';
import Link from 'next/link';
import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Novel } from '@/models/types';
import {
  TITLE_DISPLAY_OPTIONS,
  resolveStoryDisplayTitle,
  useTitleDisplayMode,
} from '@/lib/title-display-prefs';

interface HomeViewProps {
  featuredNovels: Novel[];
  popularNovels: Novel[];
  recentUpdates: Novel[];
  completedNovels: Novel[];
  genres: any[];
}

export function HomeView({
  featuredNovels, popularNovels, recentUpdates, completedNovels, genres
}: HomeViewProps) {
  const [activeMode, setActiveMode] = useState<0 | 1>(0);
  const [filterType, setFilterType] = useState<'hottest' | 'newest' | 'top'>('hottest');
  const [titleMode, setTitleMode] = useTitleDisplayMode();

  // ═══ [V18-GĐ2] Memoize featuredByMode & filteredGenres để đổi tab lọc không giật reset BannerCarousel về slide 1 ═══
  const featuredByMode = useMemo(
    () => featuredNovels.filter((n) => n.type === activeMode),
    [featuredNovels, activeMode]
  );

  const filteredGenres = useMemo(
    () =>
      (genres || []).filter((g) =>
        activeMode === 0
          ? g.novelCount > 0 || g.slug === 'all'
          : g.mangaCount > 0 || g.slug === 'all'
      ),
    [genres, activeMode]
  );

  const hotPicks = useMemo(() => {
    return [...popularNovels]
      .filter(n => n.type === activeMode)
      .sort((a, b) => (b.views || 0) - (a.views || 0))
      .slice(0, 4);
  }, [popularNovels, activeMode]);

  const gridItems = useMemo(() => {
    const list = popularNovels.filter(n => n.type === activeMode);
    if (filterType === 'hottest') return list.sort((a, b) => (b.views || 0) - (a.views || 0));
    if (filterType === 'newest') return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    if (filterType === 'top')    return list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    return list;
  }, [popularNovels, activeMode, filterType]);

  const filteredUpdates = useMemo(() => {
    return recentUpdates.filter(n => n.type === activeMode).slice(0, 9);
  }, [recentUpdates, activeMode]);

  const FILTER_LABELS: Record<string, string> = { hottest: 'Hot nhất', newest: 'Mới nhất', top: 'Top rated' };

  return (
    <div className="min-h-screen text-[#1A0A14] relative" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Subtle atmospheric background — pink mesh nhẹ, không chói */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        {/* Pink radial gradient corners */}
        <div className="absolute top-0 left-0 w-[60vw] h-[60vh] rounded-full"
          style={{ background: 'radial-gradient(ellipse at top left, rgba(233,30,140,0.04) 0%, transparent 65%)' }} />
        <div className="absolute bottom-0 right-0 w-[60vw] h-[60vh] rounded-full"
          style={{ background: 'radial-gradient(ellipse at bottom right, rgba(244,114,182,0.04) 0%, transparent 65%)' }} />
        {/* Cover blur từ featured novel đầu tiên — rất nhẹ, tạo không khí */}
        {featuredNovels[0]?.coverImage && (
          <img
            src={featuredNovels[0].coverImage.startsWith('http')
              ? `/api/proxy?url=${encodeURIComponent(featuredNovels[0].coverImage)}`
              : featuredNovels[0].coverImage}
            alt=""
            className="absolute top-0 right-0 w-[50vw] h-[50vh] object-cover"
            style={{ filter: 'blur(80px) saturate(0.8) brightness(1.4)', opacity: 0.06 }}
          />
        )}
      </div>

      <Header />

      <main className="container-nebula relative z-10 pt-28 pb-32">

        {/* Spotlight */}
        <section className="mb-16 lumina-enter">
          <BannerCarousel novels={featuredByMode} />
        </section>

        {/* Control Bar */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-6 mb-14">
          {/* Mode Toggle */}
          <div className="flex bg-[#FDF2F8] p-1.5 rounded-2xl border border-pink-200">
            <button
              onClick={() => setActiveMode(0)}
              className={`px-8 py-2.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all ${
                activeMode === 0
                  ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.25)]'
                  : 'text-[#9D5E7B] hover:text-[#6B2D50]'
              }`}
            >
              Light Novel
            </button>
            <button
              onClick={() => setActiveMode(1)}
              className={`px-8 py-2.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all ${
                activeMode === 1
                  ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.25)]'
                  : 'text-[#9D5E7B] hover:text-[#6B2D50]'
              }`}
            >
              Manga Series
            </button>
          </div>

          {/* Filter Tabs + [V18-Title] Bộ chọn chế độ tên truyện (Tiếng Việt / Song ngữ / Tên gốc) */}
          <div className="flex flex-wrap items-center justify-center md:justify-end gap-5">
            <div className="flex items-center gap-6">
              {(['hottest', 'newest', 'top'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilterType(f)}
                  className={`text-[11px] font-black uppercase tracking-widest transition-all relative pb-1 ${
                    filterType === f ? 'text-[#E91E8C]' : 'text-[#9D5E7B] hover:text-[#6B2D50]'
                  }`}
                >
                  {FILTER_LABELS[f]}
                  {filterType === f && (
                    <span className="absolute bottom-0 left-0 w-full h-0.5 bg-[#E91E8C] rounded-full" />
                  )}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Chế độ hiển thị tên truyện"
              className="flex items-center gap-1 bg-[#FDF2F8] p-1 rounded-xl border border-pink-200/80"
            >
              <span className="pl-2 pr-1 text-[#E91E8C] flex items-center" title="Chế độ hiển thị tên truyện">
                <Languages size={13} />
              </span>
              {TITLE_DISPLAY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTitleMode(opt.id)}
                  title={`Hiển thị tên truyện: ${opt.label}`}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                    titleMode === opt.id
                      ? 'bg-[#E91E8C] text-white shadow-sm'
                      : 'text-[#9D5E7B] hover:text-[#6B2D50]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Genre Pills */}
        {genres && genres.length > 0 && (
          <div className="mb-14">
            <div className="flex flex-wrap gap-3 items-center">
              <span className="text-[10px] font-black uppercase tracking-[0.3em] text-[#9D5E7B] mr-2 flex items-center gap-1.5">
                <Sparkles size={13} className="text-[#E91E8C]" /> Thể loại:
              </span>
              {filteredGenres.map((g) => (
                  <Link
                    key={g.slug}
                    href={`/genre/${g.slug}`}
                    prefetch={false}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white border border-pink-100 rounded-2xl hover:border-[#E91E8C]/40 hover:bg-[#FDF2F8] hover:shadow-[0_4px_16px_rgba(233,30,140,0.10)] transition-all group hover:-translate-y-0.5"
                  >
                    <span className="text-base group-hover:scale-125 transition-transform duration-300">{g.icon}</span>
                    <span className="text-[9px] font-black uppercase tracking-[0.2em] text-[#9D5E7B] group-hover:text-[#E91E8C] transition-colors">{g.name}</span>
                  </Link>
                ))}
            </div>
          </div>
        )}

        {/* Divider */}
        <div className="section-divider" />

        {/* Trending Picks — [V18-GĐ2] ScrollReveal êm mắt */}
        {hotPicks.length > 0 && (
          <ScrollReveal className="mb-20">
            <section>
            <div className="flex items-center gap-4 mb-10">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#E91E8C] to-[#F472B6] flex items-center justify-center shadow-[0_8px_24px_rgba(233,30,140,0.25)]">
                <Sparkles size={20} className="text-white" />
              </div>
              <div>
                <h2 className="text-2xl font-black uppercase italic tracking-tight text-[#1A0A14]">Trending Picks</h2>
                <p className="text-[10px] font-black uppercase tracking-[0.3em] text-[#E91E8C]">Đề xuất truyện đang hot</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {hotPicks.map((n, idx) => (
                <Link
                  key={`hot-${n.id}`}
                  href={`/novel/${n.id}`}
                  prefetch={false}
                  className="group relative rounded-3xl overflow-hidden aspect-[4/5] border border-pink-100 hover:border-pink-300 transition-all hover:shadow-[0_20px_50px_rgba(233,30,140,0.18)] hover:-translate-y-1"
                >
                  <img
                    src={n.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(n.coverImage)}` : n.coverImage}
                    alt={n.title}
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                  />
                  {/* Gradient mạnh hơn để text luôn đọc được */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#1A0A14]/90 via-[#1A0A14]/40 to-transparent" />
                  <div className="absolute bottom-0 left-0 p-6 w-full">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="px-2.5 py-0.5 bg-[#E91E8C] text-white text-[8px] font-black uppercase rounded-full tracking-widest shadow-sm">
                        #{idx + 1} HOT
                      </span>
                      <span className="flex items-center text-[10px] text-yellow-300 font-bold gap-1">
                        <Star size={10} className="fill-yellow-300" /> {n.rating || '5.0'}
                      </span>
                    </div>
                    {(() => {
                      const { primary, secondary } = resolveStoryDisplayTitle(n.title, n.originalTitle, titleMode, false);
                      return (
                        <>
                          <h3
                            className="text-base font-black text-white uppercase italic leading-tight line-clamp-2 group-hover:text-pink-200 transition-colors"
                            style={{ textShadow: '0 2px 8px rgba(0,0,0,0.6)' }}
                          >
                            {primary}
                          </h3>
                          {secondary && (
                            <p className="text-[11px] font-semibold text-pink-100/85 truncate mt-0.5">
                              {secondary}
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </Link>
              ))}
            </div>
            </section>
          </ScrollReveal>
        )}

        {/* Divider */}
        <div className="section-divider" />

        {/* Elite Selection Grid — [V18-GĐ2] ScrollReveal + key ổn định theo n.id không hủy/tạo lại 18 thẻ khi đổi tab lọc */}
        <ScrollReveal className="mb-28" delayMs={60}>
          <section>
            <div className="flex items-center justify-between mb-10">
              <div className="flex items-center gap-4">
                <div className="w-1.5 h-8 bg-[#E91E8C] rounded-full" />
                <h2 className="text-2xl font-black uppercase italic tracking-tight text-[#1A0A14]">Elite Selection</h2>
              </div>
              <Link
                href="/ranking"
                prefetch={false}
                className="text-[10px] font-black uppercase tracking-widest text-[#9D5E7B] hover:text-[#E91E8C] transition-all flex items-center gap-1"
              >
                Xem tất cả <ChevronRight size={14} />
              </Link>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-6">
              <AnimatePresence mode="popLayout" initial={false}>
                {gridItems.slice(0, 18).map((n) => (
                  <motion.div
                    key={n.id}
                    layout="position"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <NovelCard novel={n} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </section>
        </ScrollReveal>

        {/* Divider */}
        <div className="section-divider" />

        {/* Recent Updates + Trending Signal — [V18-GĐ2] ScrollReveal */}
        <ScrollReveal delayMs={80}>
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Recent Transmission */}
          <div className="lg:col-span-8">
            <div className="flex items-center gap-3 mb-10">
              <Clock size={22} className="text-[#E91E8C]" />
              <h2 className="text-xl font-black uppercase italic tracking-tight text-[#1A0A14]">Cập nhật mới nhất</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filteredUpdates.map((n) => (
                <Link
                  key={n.id}
                  href={`/novel/${n.id}`}
                  prefetch={false}
                  className="group flex items-center gap-4 p-4 bg-white rounded-2xl border border-pink-100 hover:border-pink-300 hover:shadow-[0_8px_24px_rgba(233,30,140,0.10)] transition-all"
                >
                  <div className="w-16 h-24 shrink-0 rounded-xl overflow-hidden border border-pink-100">
                    <img
                      src={n.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(n.coverImage)}` : n.coverImage}
                      alt={n.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-110 transition-all duration-500"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    {(() => {
                      const { primary, secondary } = resolveStoryDisplayTitle(n.title, n.originalTitle, titleMode, false);
                      return (
                        <>
                          <h4 className="text-sm font-black text-[#1A0A14] uppercase truncate group-hover:text-[#E91E8C] transition-colors">{primary}</h4>
                          {secondary && (
                            <p className="text-[10px] font-semibold text-[#9D5E7B]/85 truncate">{secondary}</p>
                          )}
                        </>
                      );
                    })()}
                    <p className="text-[10px] text-[#9D5E7B] font-bold uppercase mt-0.5 italic">{n.author}</p>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-[9px] font-black text-[#E91E8C] bg-[#FDF2F8] px-2 py-0.5 rounded-full border border-pink-200">
                        {n.chapters} chương
                      </span>
                      <span className="text-[9px] text-[#C4A0B8] font-bold uppercase">Mới</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          {/* Trending Signal Sidebar */}
          <div className="lg:col-span-4">
            <div className="bg-[#FFF5F9] p-7 rounded-3xl border border-pink-100 sticky top-28">
              <h3 className="text-[10px] font-black text-[#E91E8C] uppercase tracking-[0.3em] mb-7 flex items-center gap-2">
                <TrendingUp size={14} /> Trending Signal
              </h3>
              <div className="space-y-5">
                {hotPicks.slice(0, 5).map((n, i) => (
                  <Link key={n.id} href={`/novel/${n.id}`} prefetch={false} className="flex items-center gap-4 group">
                    <span className="text-2xl font-black text-[#E91E8C]/20 group-hover:text-[#E91E8C] transition-colors italic tabular-nums w-8">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="flex-1 min-w-0">
                      {(() => {
                        const { primary, secondary } = resolveStoryDisplayTitle(n.title, n.originalTitle, titleMode, false);
                        return (
                          <>
                            <h4 className="text-xs font-black uppercase text-[#1A0A14] truncate group-hover:text-[#E91E8C] transition-all">{primary}</h4>
                            {secondary && (
                              <p className="text-[10px] text-[#9D5E7B]/80 font-medium truncate">{secondary}</p>
                            )}
                          </>
                        );
                      })()}
                      <p className="text-[9px] text-[#9D5E7B] font-bold uppercase mt-0.5">{n.genre?.[0]}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>
        </ScrollReveal>
      </main>

      <Footer />
    </div>
  );
}
