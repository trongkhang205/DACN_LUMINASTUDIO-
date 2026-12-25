"use client";

import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelCard } from '@/components/NovelCard';
import { Filter, SortAsc, ChevronDown, ChevronUp } from 'lucide-react';
import { useState, useEffect } from 'react';
import { Novel } from '@/models/types';
import { motion, AnimatePresence } from "motion/react";

interface GenreViewProps {
  slug: string;
  genre: any;
  novels: Novel[];
  allGenres: any[];
}

export function GenreView({ slug, genre, novels, allGenres }: GenreViewProps) {
  const [sortBy, setSortBy] = useState<'views' | 'rating' | 'newest'>('views');
  const [filterType, setFilterType] = useState<'all' | 'novel' | 'manga'>('all');
  const [isExpanded, setIsExpanded] = useState(true);
  const [theme, setTheme] = useState<'dark' | 'light'>('light');

  useEffect(() => {
    const checkIsDark = (): boolean => {
      if (typeof document === 'undefined') return false;
      const root = document.documentElement;
      if (root.classList.contains('dark')) return true;
      if (root.getAttribute('data-theme') === 'dark') return true;
      if (root.classList.contains('light') || root.getAttribute('data-theme') === 'light') return false;
      const saved = localStorage.getItem('lumina_theme') || localStorage.getItem('theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return false; // Default light
    };

    queueMicrotask(() => setTheme(checkIsDark() ? 'dark' : 'light'));

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const t = detail?.activeTheme || detail?.theme;
      if (t === 'dark' || t === 'light') setTheme(t);
      else setTheme(checkIsDark() ? 'dark' : 'light');
    };
    window.addEventListener('lumina-theme-change', handler);

    const obs = new MutationObserver(() => {
      queueMicrotask(() => setTheme(checkIsDark() ? 'dark' : 'light'));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

    return () => {
      window.removeEventListener('lumina-theme-change', handler);
      obs.disconnect();
    };
  }, []);

  const isDark = theme === 'dark';

  const sortedNovels = [...novels]
    .filter(n => {
      if (filterType === 'novel') return n.type === 0;
      if (filterType === 'manga') return n.type === 1;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'views')  return (b.views || 0) - (a.views || 0);
      if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      const timeDiff = new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      return timeDiff !== 0 ? timeDiff : (b.chapters || 0) - (a.chapters || 0);
    });

  return (
    <div
      className="min-h-screen flex flex-col relative"
      style={{ backgroundColor: 'var(--bg-page)' }}
    >
      {/* Subtle bg decorations */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-[5%] left-[-15%] w-[60%] h-[60%] bg-[#E91E8C]/4 blur-[120px] rounded-full" />
        <div className="absolute bottom-[5%] right-[-15%] w-[60%] h-[60%] bg-[#F472B6]/4 blur-[120px] rounded-full" />
      </div>

      <Header />

      {/* Genre Header */}
      <section className="pt-28 pb-16 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 relative z-10">
          <div className="flex flex-col md:flex-row items-center md:items-start text-center md:text-left gap-8">
            <div className={`text-7xl p-7 rounded-[2.5rem] border shadow-lg hover:rotate-12 transition-all duration-700 group ${
              isDark ? 'bg-[#0F172A] border-[#EC4899]/20' : 'bg-[#FDF2F8] border-pink-200 shadow-[0_8px_32px_rgba(233,30,140,0.10)]'
            }`}>
              <span className="inline-block group-hover:scale-125 transition-transform">{genre?.icon || '📚'}</span>
            </div>
            <div className="flex-1 space-y-3">
              <div className={`inline-flex items-center gap-2.5 px-5 py-2 border rounded-full ${
                isDark ? 'bg-[#0F172A] border-[#EC4899]/20' : 'bg-[#FDF2F8] border-pink-200'
              }`}>
                <div className="w-2 h-2 rounded-full bg-[#E91E8C] animate-pulse" />
                <span className={`text-[9px] font-black uppercase tracking-[0.4em] italic ${
                  isDark ? 'text-[#EC4899]' : 'text-[#9D5E7B]'
                }`}>
                  Thể loại: {slug.toUpperCase()}
                </span>
              </div>
              <h1 className="text-5xl md:text-7xl font-black tracking-tight uppercase leading-[1.1] text-gradient-nebula italic">
                {genre?.name || 'Tất cả thể loại'}
              </h1>
              <p className={`${isDark ? 'text-[#94A3B8]' : 'text-[#9D5E7B]'} text-sm font-black uppercase tracking-[0.2em]`}>
                Phát hiện <span className={`${isDark ? 'text-white' : 'text-[#1A0A14]'} text-xl italic mx-1`}>{sortedNovels.length}</span> tác phẩm
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Sticky Filter Bar */}
      <section className="sticky top-[72px] z-40 px-6 mb-8">
        <div className="max-w-7xl mx-auto">
          <div
            style={{
              backgroundColor: isDark ? '#0B0D17' : 'rgba(255, 255, 255, 0.95)',
              borderColor: isDark ? 'rgba(236, 72, 153, 0.20)' : '#FBCFE8',
              boxShadow: isDark ? '0 8px 32px rgba(0, 0, 0, 0.6)' : '0 8px 32px rgba(233, 30, 140, 0.10)',
            }}
            className="genre-filter-card backdrop-blur-xl rounded-3xl border overflow-hidden transition-colors duration-300"
          >

            {/* Filter Header */}
            <div
              style={{ borderColor: isDark ? 'rgba(236, 72, 153, 0.15)' : '#FCE7F3' }}
              className="px-8 py-4 flex items-center justify-between border-b"
            >
              <div className="flex items-center gap-2.5 font-black uppercase tracking-[0.3em] text-[10px]">
                <Filter className="w-4 h-4 text-[#E91E8C]" />
                <span className={isDark ? 'text-white' : 'text-[#9D5E7B]'}>Bộ lọc tìm kiếm</span>
              </div>
              <button
                type="button"
                aria-label={isExpanded ? "Thu gọn bộ lọc thể loại" : "Mở rộng bộ lọc thể loại"}
                aria-expanded={isExpanded}
                onClick={() => setIsExpanded(!isExpanded)}
                className={`p-2.5 rounded-xl transition-all border ${
                  isDark
                    ? 'bg-[#0F172A] border-[#EC4899]/20 text-[#EC4899] hover:bg-[#EC4899] hover:text-white hover:border-[#EC4899]'
                    : 'bg-[#FDF2F8] hover:bg-[#E91E8C] hover:text-white text-[#9D5E7B] border-pink-200 hover:border-[#E91E8C]'
                }`}
              >
                {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
            </div>

            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }}
                  className="overflow-hidden"
                >
                  <div className="p-8 space-y-8">
                    <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-8">

                      {/* Sort + Format filters */}
                      <div className="flex flex-wrap items-center gap-5">
                        {/* Sort select */}
                        <div className={`flex items-center gap-3 px-6 py-3.5 rounded-2xl border transition-all ${
                          isDark
                            ? 'bg-[#0F172A] border-[#EC4899]/25 focus-within:border-[#EC4899]'
                            : 'bg-[#FDF2F8] border-pink-200 focus-within:border-[#E91E8C]'
                        }`}>
                          <SortAsc className={`w-5 h-5 ${isDark ? 'text-[#EC4899]' : 'text-[#9D5E7B]'}`} />
                          <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as any)}
                            className={`bg-transparent border-none font-black text-[11px] focus:ring-0 cursor-pointer outline-none uppercase tracking-[0.15em] ${
                              isDark ? 'text-white' : 'text-[#6B2D50]'
                            }`}
                          >
                            <option value="views" className={isDark ? 'bg-[#0A0E17] text-white' : ''}>Nhiều lượt xem nhất</option>
                            <option value="rating" className={isDark ? 'bg-[#0A0E17] text-white' : ''}>Đánh giá cao nhất</option>
                            <option value="newest" className={isDark ? 'bg-[#0A0E17] text-white' : ''}>Mới nhất</option>
                          </select>
                        </div>

                        {/* Format filter */}
                        <div className={`flex items-center p-1 rounded-2xl border gap-1 ${
                          isDark ? 'bg-[#0F172A] border-[#EC4899]/25' : 'bg-[#FDF2F8] border-pink-200'
                        }`}>
                          <button
                            onClick={() => setFilterType('all')}
                            className={`px-5 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-[0.15em] transition-all ${
                              filterType === 'all'
                                ? 'bg-[#E91E8C] text-white shadow-sm'
                                : isDark ? 'text-[#94A3B8] hover:text-white' : 'text-[#9D5E7B] hover:text-[#1A0A14]'
                            }`}
                          >Tất cả</button>
                          <button
                            onClick={() => setFilterType('novel')}
                            className={`px-5 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-[0.15em] transition-all ${
                              filterType === 'novel'
                                ? 'bg-blue-500 text-white shadow-sm'
                                : isDark ? 'text-[#94A3B8] hover:text-white' : 'text-[#9D5E7B] hover:text-[#1A0A14]'
                            }`}
                          >Light Novel</button>
                          <button
                            onClick={() => setFilterType('manga')}
                            className={`px-5 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-[0.15em] transition-all ${
                              filterType === 'manga'
                                ? 'bg-emerald-500 text-white shadow-sm'
                                : isDark ? 'text-[#94A3B8] hover:text-white' : 'text-[#9D5E7B] hover:text-[#1A0A14]'
                            }`}
                          >Manga</button>
                        </div>
                      </div>

                      {/* Genre navigation pills */}
                      <div className="flex flex-wrap gap-2">
                        {allGenres.map((g) => (
                          <Link
                            key={g.slug}
                            href={`/genre/${g.slug}`}
                            prefetch={false}
                            className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black text-[9px] uppercase tracking-[0.15em] transition-all ${
                              g.slug === slug
                                ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.25)] scale-105 italic'
                                : isDark
                                ? 'bg-[#0F172A] text-[#94A3B8] hover:text-white hover:bg-[#EC4899]/15 border border-[#EC4899]/20'
                                : 'bg-[#FFF5F9] text-[#9D5E7B] hover:text-[#1A0A14] hover:bg-[#FDF2F8] border border-pink-100 hover:border-pink-300'
                            }`}
                          >
                            <span className="text-base">{g.icon}</span>
                            {g.name}
                          </Link>
                        ))}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </section>

      {/* Novel Grid */}
      <section className="flex-1 pb-24 relative z-10">
        <div className="max-w-7xl mx-auto px-6 lg:px-10">
          {sortedNovels.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-10">
              {sortedNovels.map((novel) => (
                <NovelCard key={novel.id} novel={novel} />
              ))}
            </div>
          ) : (
            <div className={`text-center py-28 rounded-[3rem] border-2 border-dashed max-w-xl mx-auto relative overflow-hidden group ${
              isDark ? 'bg-[#0A0E17] border-[#EC4899]/20' : 'bg-[#FFF5F9] border-pink-200'
            }`}>
              <div className="absolute inset-0 bg-[#E91E8C]/3 blur-3xl" />
              <div className="relative z-10 px-10">
                <div className={`w-24 h-24 rounded-3xl border flex items-center justify-center mx-auto mb-8 group-hover:scale-110 group-hover:rotate-180 transition-all duration-700 shadow-sm ${
                  isDark ? 'bg-[#0F172A] border-[#EC4899]/20' : 'bg-[#FDF2F8] border-pink-200'
                }`}>
                  <Filter className="w-10 h-10 text-[#D4A5C1]" />
                </div>
                <h2 className={`text-3xl font-black uppercase italic tracking-tight mb-4 ${isDark ? 'text-white' : 'text-[#1A0A14]'}`}>Chưa có tác phẩm</h2>
                <p className={`${isDark ? 'text-[#94A3B8]' : 'text-[#9D5E7B]'} text-sm font-medium mb-10 leading-relaxed`}>
                  Thể loại này hiện chưa có tác phẩm nào. Hãy khám phá các thể loại khác.
                </p>
                <Link
                  href="/"
                  prefetch={false}
                  className="inline-flex px-10 py-4 bg-[#E91E8C] text-white font-black rounded-2xl hover:bg-[#C01278] transition-all shadow-[0_8px_24px_rgba(233,30,140,0.25)] active:scale-95 uppercase tracking-[0.3em] text-[10px] italic"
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
