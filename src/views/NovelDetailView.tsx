"use client";

import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { NovelCard } from '@/components/NovelCard';
import { StoryCommunityComics } from '@/components/studio/StoryCommunityComics';
import { Star, BookOpen, List, ChevronRight, Bookmark, Share2, Heart, Zap, ArrowLeft, Languages } from 'lucide-react';
import { Novel } from '@/models/types';
import { signIn } from 'next-auth/react';
import { useState, useEffect, useRef } from 'react';
import { motion } from "motion/react";
import { toast } from 'sonner';
import { cleanNovelContent } from '@/lib/text-preprocessor';
import {
  TITLE_DISPLAY_OPTIONS,
  resolveStoryDisplayTitle,
  useTitleDisplayMode,
} from '@/lib/title-display-prefs';

interface NovelDetailViewProps {
  novel: Novel;
  chapters: { id: string; number: number; title: string; isVip?: boolean; price?: number; publishDate?: string }[];
  relatedNovels: Novel[];
  lastReadChapterId?: string;
  initialSession?: any;
}

export function NovelDetailView({ novel, chapters, relatedNovels, lastReadChapterId, initialSession }: NovelDetailViewProps) {
  const session = initialSession;
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [userRating, setUserRating] = useState(0);
  const [liveRating, setLiveRating] = useState<number>(novel.rating || 0);
  const [liveRatingCount, setLiveRatingCount] = useState<number>(novel.ratingCount || 0);
  const [titleMode, setTitleMode] = useTitleDisplayMode();
  const { primary: displayTitle, secondary: secondaryTitle } = resolveStoryDisplayTitle(
    novel.title,
    novel.originalTitle,
    titleMode,
    true
  );

  const [chapterPage, setChapterPage] = useState(1);
  const chaptersPerPage = 100;
  const totalChapterPages = Math.ceil(chapters.length / chaptersPerPage);
  const currentChapters = chapters.slice((chapterPage - 1) * chaptersPerPage, chapterPage * chaptersPerPage);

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

  // ═══ [V18-GĐ3] Anti-Spam Locks + AbortController cho Bookmark, Like & Rating ═══
  const bookmarkBusyRef = useRef(false);
  const likeBusyRef = useRef(false);
  const ratingAbortRef = useRef<AbortController | null>(null);
  const ratingSeqRef = useRef(0);

  useEffect(() => {
    setChapterPage(1);
    setIsBookmarked(false);
    setIsLiked(false);
    setUserRating(0);
    setLiveRating(novel.rating || 0);
    setLiveRatingCount(novel.ratingCount || 0);
    if (!session || !novel.id) return;
    const ac = new AbortController();
    Promise.all([
      fetch(`/api/user/bookmark?novelId=${novel.id}`, { signal: ac.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/user/like?novelId=${novel.id}`, { signal: ac.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/user/rating?novelId=${novel.id}`, { signal: ac.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([bm, lk, rt]) => {
      if (ac.signal.aborted) return;
      if (bm && typeof bm.bookmarked === "boolean") setIsBookmarked(bm.bookmarked);
      if (lk && typeof lk.liked === "boolean") setIsLiked(lk.liked);
      if (rt && typeof rt.userRating === "number") setUserRating(rt.userRating);
    });
    return () => ac.abort();
  }, [session, novel.id]);

  useEffect(() => {
    return () => {
      ratingAbortRef.current?.abort();
    };
  }, []);

  const redirectGuestToLogin = () =>
    signIn(undefined, {
      callbackUrl:
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : `/novel/${novel.id}`,
    });

  const handleBookmark = async () => {
    if (!session) return redirectGuestToLogin();
    if (bookmarkBusyRef.current) return;
    bookmarkBusyRef.current = true;
    try {
      const res = await fetch("/api/user/bookmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId: novel.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || "Không thể cập nhật tủ sách");
        return;
      }
      setIsBookmarked(Boolean(data.bookmarked));
      toast.success(data.message, { icon: data.bookmarked ? "📑" : "🗑️" });
    } catch {
      toast.error("Lỗi kết nối");
    } finally {
      bookmarkBusyRef.current = false;
    }
  };

  const handleLike = async () => {
    if (!session) return redirectGuestToLogin();
    if (likeBusyRef.current) return;
    likeBusyRef.current = true;
    try {
      const res = await fetch("/api/user/like", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId: novel.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || "Không thể cập nhật lượt thích");
        return;
      }
      setIsLiked(Boolean(data.liked));
      toast.success(data.message, { icon: data.liked ? "❤️" : "💔" });
    } catch {
      toast.error("Lỗi kết nối");
    } finally {
      likeBusyRef.current = false;
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Đã sao chép liên kết!", { icon: "🔗" });
    } catch {
      toast.error("Không thể sao chép liên kết trên trình duyệt này");
    }
  };

  const handleRate = async (rating: number) => {
    if (!session) {
      toast.error("Vui lòng đăng nhập để đánh giá");
      return;
    }
    const prevRating = userRating;
    const seq = ++ratingSeqRef.current;
    ratingAbortRef.current?.abort();
    const ac = new AbortController();
    ratingAbortRef.current = ac;

    setUserRating(rating);
    try {
      const res = await fetch("/api/user/rating", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({ novelId: novel.id, rating }),
      });
      if (seq !== ratingSeqRef.current || ac.signal.aborted) return;
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (typeof data.newRating === "number") setLiveRating(data.newRating);
        if (typeof data.newCount === "number") setLiveRatingCount(data.newCount);
        toast.success(`Đã đánh giá ${rating} sao!`, { icon: "✨" });
      } else {
        toast.error(data.error || "Không thể lưu đánh giá");
        setUserRating(prevRating);
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== ratingSeqRef.current) return;
      toast.error("Lỗi kết nối");
      setUserRating(prevRating);
    }
  };

  return (
    <div
      className={`min-h-screen overflow-x-hidden transition-colors duration-300 ${isDark ? 'text-[#F8FAFC]' : 'bg-white text-[#1A0A14]'}`}
      style={{ backgroundColor: isDark ? '#0B0D17' : '#FFFFFF' }}
    >
      <Header />

      {/* Hero Backdrop — subtle cover blur */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className={`absolute top-0 right-0 w-1/2 h-full ${isDark ? 'opacity-10' : 'opacity-5'}`}>
          <img
            src={novel.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(novel.coverImage)}` : novel.coverImage}
            className="w-full h-full object-cover blur-3xl scale-110"
            alt=""
          />
        </div>
        <div className={`absolute top-0 right-0 w-full h-full ${isDark ? 'bg-gradient-to-l from-transparent via-[#0B0D17]/70 to-[#0B0D17]' : 'bg-gradient-to-l from-transparent via-white/60 to-white'}`} />
      </div>

      <main className="container-nebula pt-28 lg:pt-36 pb-36 relative z-10">

        {/* Back Button */}
        <div className="mb-10">
          <Link
            href="/"
            prefetch={false}
            className={`inline-flex items-center gap-3 px-5 py-2.5 rounded-2xl transition-all group border ${
              isDark
                ? 'bg-[#0F172A] border-[#EC4899]/20 text-[#EC4899] hover:bg-[#EC4899]/15 hover:border-[#EC4899]/40'
                : 'bg-[#FDF2F8] border-pink-200 text-[#9D5E7B] hover:text-[#E91E8C] hover:border-[#E91E8C]/40 hover:bg-[#FCE7F3]'
            }`}
          >
            <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform text-[#E91E8C]" />
            <span className="text-[11px] font-black uppercase tracking-[0.2em] italic">Quay lại trang chủ</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 items-start">

          {/* Left Column — Cover + Actions */}
          <div className="lg:col-span-4 min-w-0 space-y-8">

            {/* Cover */}
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="relative group w-full max-w-[340px] mx-auto lg:mx-0">
              <div className="absolute -inset-4 bg-[#E91E8C]/10 blur-3xl rounded-full opacity-60 group-hover:opacity-100 transition-opacity duration-1000" />
              <div className={`relative aspect-[10/14.5] rounded-[2.5rem] overflow-hidden border-2 shadow-[0_20px_60px_rgba(233,30,140,0.20)] ${
                isDark ? 'border-[#EC4899]/30' : 'border-pink-200'
              }`}>
                <img
                  src={novel.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(novel.coverImage)}` : novel.coverImage}
                  alt={novel.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-1000"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#1A0A14]/20 via-transparent to-transparent" />
              </div>
            </motion.div>

            {/* Stats Grid */}
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: liveRatingCount > 0 ? `Đánh giá (${liveRatingCount})` : 'Đánh giá', value: liveRating || '—', icon: '⭐' },
                { label: 'Chương', value: chapters.length, icon: '📖' },
                { label: 'Lượt xem', value: (novel.views || 0).toLocaleString("vi-VN"), icon: '👁' },
                { label: 'Trạng thái', value: novel.status || '—', icon: '🔖' },
              ].map((stat, i) => (
                <div
                  key={i}
                  className={`rounded-2xl p-4 text-center border transition-all ${
                    isDark
                      ? 'bg-[#0F1322] border-[#EC4899]/20 text-[#F8FAFC]'
                      : 'bg-[#FFF5F9] border-pink-100 text-[#1A0A14]'
                  }`}
                >
                  <div className="text-xl mb-1">{stat.icon}</div>
                  <div className="text-sm font-black">{stat.value}</div>
                  <div className={`text-[9px] font-bold uppercase tracking-wider mt-0.5 ${
                    isDark ? 'text-[#94A3B8]' : 'text-[#9D5E7B]'
                  }`}>
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Rating + Share Panel */}
            <div className={`p-6 rounded-3xl border transition-all ${
              isDark ? 'bg-[#0F1322] border-[#EC4899]/20' : 'bg-[#FFF5F9] border-pink-100'
            }`}>
              <div className={`flex items-center justify-between pb-4 border-b mb-4 ${
                isDark ? 'border-[#EC4899]/15' : 'border-pink-100'
              }`}>
                <p className="text-[10px] font-black uppercase tracking-widest text-[#E91E8C] italic">Đánh giá của bạn</p>
                <button
                  onClick={handleShare}
                  className={`p-2 rounded-xl border transition-all ${
                    isDark
                      ? 'bg-[#13182C] text-[#94A3B8] hover:text-[#E91E8C] hover:bg-[#1A2238] border-[#EC4899]/20 hover:border-[#EC4899]/40'
                      : 'bg-white text-[#9D5E7B] hover:text-[#E91E8C] hover:bg-[#FDF2F8] border-pink-100 hover:border-pink-300'
                  }`}
                  title="Chia sẻ"
                >
                  <Share2 size={15} />
                </button>
              </div>
              <div className="flex items-center justify-center gap-2 py-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Đánh giá ${star} sao`}
                    onClick={() => handleRate(star)}
                    className={`transition-all hover:scale-125 ${star <= (userRating || novel.rating) ? 'text-yellow-500 scale-110' : isDark ? 'text-slate-600 hover:text-yellow-400' : 'text-[#D4A5C1] hover:text-yellow-400'
                      }`}
                  >
                    <Star size={22} fill={star <= (userRating || novel.rating) ? "currentColor" : "none"} />
                  </button>
                ))}
              </div>
              <p className={`text-[9px] text-center font-bold uppercase tracking-[0.2em] italic mt-2 ${
                isDark ? 'text-[#94A3B8]' : 'text-[#9D5E7B]'
              }`}>
                Click để đánh giá
              </p>
            </div>

            {/* Action Buttons */}
            <div className="space-y-3">
              {(() => {
                const resumeChapter = lastReadChapterId
                  ? chapters.find((c) => c.id === lastReadChapterId)
                  : undefined;
                const primaryChapter = resumeChapter || chapters[0];
                if (primaryChapter?.id) {
                  return (
                    <Link
                      href={`/read/${novel.id}/${primaryChapter.id}`}
                      prefetch={false}
                      className="flex items-center justify-center w-full py-5 bg-[#E91E8C] text-white rounded-3xl font-black uppercase tracking-[0.25em] text-[11px] shadow-[0_12px_32px_rgba(233,30,140,0.30)] hover:bg-[#C01278] hover:scale-[1.02] active:scale-95 transition-all"
                    >
                      <BookOpen size={18} className="mr-3" />
                      {resumeChapter ? `Đọc tiếp Chương ${resumeChapter.number}` : 'Bắt đầu đọc'}
                    </Link>
                  );
                }
                return (
                  <button
                    type="button"
                    disabled
                    className={`flex items-center justify-center w-full py-5 rounded-3xl font-black uppercase tracking-[0.18em] text-[11px] border-2 cursor-not-allowed opacity-70 ${
                      isDark
                        ? 'bg-[#0F1322] text-[#94A3B8] border-[#EC4899]/20'
                        : 'bg-[#FFF5F9] text-[#9D5E7B] border-pink-200'
                    }`}
                  >
                    <BookOpen size={18} className="mr-3" /> Đang cập nhật chương đầu tiên
                  </button>
                );
              })()}

              <button
                onClick={handleBookmark}
                className={`flex items-center justify-center w-full py-4 rounded-3xl font-black uppercase tracking-[0.2em] text-[10px] transition-all border-2 ${
                  isBookmarked
                    ? 'bg-[#E91E8C] text-white border-[#E91E8C] shadow-[0_8px_20px_rgba(233,30,140,0.20)]'
                    : isDark
                    ? 'bg-[#0F1322] text-[#94A3B8] border-[#EC4899]/20 hover:text-[#E91E8C] hover:border-[#EC4899]/50 hover:bg-[#13182C]'
                    : 'bg-white text-[#9D5E7B] border-pink-200 hover:text-[#E91E8C] hover:border-[#E91E8C]/50 hover:bg-[#FDF2F8]'
                }`}
              >
                <Bookmark size={16} className={`mr-2.5 ${isBookmarked ? 'fill-white' : ''}`} />
                {isBookmarked ? 'Đã lưu vào thư viện' : 'Lưu vào thư viện'}
              </button>

              <button
                onClick={handleLike}
                className={`flex items-center justify-center w-full py-4 rounded-3xl font-black uppercase tracking-[0.2em] text-[10px] transition-all border-2 ${
                  isLiked
                    ? 'bg-rose-500 text-white border-rose-500 shadow-[0_8px_20px_rgba(244,63,94,0.20)]'
                    : isDark
                    ? 'bg-[#0F1322] text-[#94A3B8] border-[#EC4899]/20 hover:text-rose-400 hover:border-rose-400/40 hover:bg-rose-950/20'
                    : 'bg-white text-[#9D5E7B] border-pink-200 hover:text-rose-500 hover:border-rose-300 hover:bg-rose-50'
                }`}
              >
                <Heart size={16} className={`mr-2.5 ${isLiked ? 'fill-white' : ''}`} />
                {isLiked ? 'Đã thích truyện' : 'Thích truyện này'}
              </button>
            </div>
          </div>

          {/* Right Column — Info + Chapters */}
          <div className="lg:col-span-8 min-w-0 space-y-14">

            {/* Title + Meta — [V18-Title] Trang chi tiết luôn hiện song ngữ gọn đẹp + nút chuyển nhanh */}
            <div className="space-y-6">
              <div className="space-y-2.5">
                <motion.h1
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`text-3xl sm:text-4xl md:text-5xl font-black leading-tight italic tracking-tight uppercase break-words ${
                    isDark ? 'text-white' : 'text-[#1A0A14]'
                  }`}
                >
                  {displayTitle}
                </motion.h1>

                {secondaryTitle && (
                  <div className="flex flex-wrap items-center gap-3">
                    <p
                      className={`text-sm md:text-base font-semibold tracking-wide ${
                        isDark ? 'text-[#CBD5E1]/80' : 'text-[#9D5E7B]'
                      }`}
                    >
                      {titleMode === 'original' ? 'Tên Tiếng Việt: ' : 'Tên gốc: '}
                      <span className={isDark ? 'text-pink-300' : 'text-[#6B2D50]'}>{secondaryTitle}</span>
                    </p>
                    <div
                      role="group"
                      aria-label="Chế độ hiển thị tên truyện"
                      className={`inline-flex items-center gap-0.5 p-0.5 rounded-xl border ${
                        isDark ? 'bg-[#0F172A] border-[#EC4899]/25' : 'bg-[#FDF2F8] border-pink-200/80'
                      }`}
                    >
                      <span className="pl-1.5 pr-0.5 text-[#E91E8C]">
                        <Languages size={12} />
                      </span>
                      {TITLE_DISPLAY_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTitleMode(opt.id)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                            titleMode === opt.id
                              ? 'bg-[#E91E8C] text-white shadow-xs'
                              : isDark
                              ? 'text-slate-400 hover:text-white'
                              : 'text-[#9D5E7B] hover:text-[#6B2D50]'
                          }`}
                        >
                          {opt.shortLabel}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className={`flex flex-wrap gap-6 items-center text-[11px] font-black uppercase tracking-[0.25em] ${
                isDark ? 'text-[#94A3B8]' : 'text-[#9D5E7B]'
              }`}>
                <div className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#E91E8C]" />
                  <span>Tác giả: <span className={`italic ${isDark ? 'text-white' : 'text-[#1A0A14]'}`}>{novel.author}</span></span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-blue-400" />
                  <span className="flex items-center gap-1">Thể loại:
                    <span className="flex flex-wrap gap-1 ml-1">
                      {novel.genre && novel.genre.length > 0 ? novel.genre.map((g, idx) => (
                        <span key={idx} className="flex items-center">
                          <Link
                            href={`/genre/${g.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").replace(/[^a-z0-9]/g, "-").replace(/-+/g, "-")}`}
                            prefetch={false}
                            className={`italic transition-colors ${
                              isDark ? 'text-slate-200 hover:text-[#E91E8C]' : 'text-[#1A0A14] hover:text-[#E91E8C]'
                            }`}
                          >
                            {g.trim()}
                          </Link>
                          {idx < novel.genre.length - 1 && <span className={`mx-1 ${isDark ? 'text-slate-600' : 'text-[#D4A5C1]'}`}>/</span>}
                        </span>
                      )) : <span className={`italic ${isDark ? 'text-slate-400' : 'text-[#9D5E7B]'}`}>Chưa phân loại</span>}
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Trạng thái: <span className={`italic ${isDark ? 'text-white' : 'text-[#1A0A14]'}`}>{novel.status}</span></span>
                </div>
              </div>
            </div>

            {/* Description */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <Zap size={18} className="text-[#E91E8C]" />
                <h3 className="text-xs font-black text-[#E91E8C] uppercase tracking-[0.4em] italic">Giới thiệu</h3>
              </div>
              <div className={`p-9 rounded-3xl border leading-[2] text-base font-medium italic relative overflow-hidden group transition-all ${
                isDark
                  ? 'bg-[#0F1322] border-[#EC4899]/20 text-[#E2E8F0]'
                  : 'bg-[#FFF5F9] border-pink-100 text-[#6B2D50]'
              }`}>
                <div className="absolute top-0 right-0 w-40 h-40 bg-[#E91E8C]/5 blur-3xl group-hover:opacity-150 transition-opacity" />
                {cleanNovelContent(novel.description || '').split('\n').filter(p => p.trim()).map((p, i) => (
                  <p key={i} className="mb-5 last:mb-0">{p}</p>
                ))}
              </div>
            </div>

            {/* Chapter List */}
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <List size={18} className={isDark ? 'text-[#EC4899]' : 'text-[#1A0A14]'} />
                <h3 className={`text-xs font-black uppercase tracking-[0.4em] italic ${
                  isDark ? 'text-white' : 'text-[#1A0A14]'
                }`}>
                  Danh sách chương ({chapters.length})
                </h3>
              </div>

              <div className={`rounded-3xl border overflow-hidden transition-all ${
                isDark
                  ? 'bg-[#0F1322] border-[#EC4899]/20 shadow-[0_4px_20px_rgba(0,0,0,0.5)]'
                  : 'bg-white border-pink-100 shadow-[0_4px_20px_rgba(233,30,140,0.06)]'
              }`}>
                <div className="max-h-[560px] overflow-y-auto p-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {currentChapters.map((c) => (
                      <Link
                        key={c.id}
                        href={`/read/${novel.id}/${c.id}`}
                        prefetch={false}
                        className={`group flex items-center justify-between p-4 border rounded-2xl transition-all ${
                          isDark
                            ? 'bg-[#13182C] border-[#EC4899]/15 hover:border-[#EC4899]/40 hover:bg-[#1A2238] hover:shadow-[0_4px_16px_rgba(0,0,0,0.4)]'
                            : 'bg-[#FFF5F9] border-pink-100 hover:border-[#E91E8C]/40 hover:bg-[#FDF2F8] hover:shadow-[0_4px_16px_rgba(233,30,140,0.10)]'
                        }`}
                      >
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-black text-[#E91E8C] uppercase italic tracking-[0.2em] group-hover:text-[#F472B6]">
                              Chương {c.number || (c as any).orderIndex}
                            </span>
                            {c.id === lastReadChapterId && (
                              <span className={`text-[8px] px-2 py-0.5 rounded-full border font-black uppercase shrink-0 ${
                                isDark
                                  ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                                  : 'bg-emerald-50 text-emerald-600 border-emerald-200'
                              }`}>
                                ► Đang đọc
                              </span>
                            )}
                          </div>
                          <p className={`text-sm font-bold group-hover:text-[#E91E8C] transition-colors truncate max-w-[200px] ${
                            isDark ? 'text-[#E2E8F0]' : 'text-[#1A0A14]'
                          }`}>
                            {c.title}
                          </p>
                        </div>
                        <ChevronRight className={`group-hover:text-[#E91E8C] group-hover:translate-x-1 transition-all ${
                          isDark ? 'text-slate-500' : 'text-[#C4A0B8]'
                        }`} size={15} />
                      </Link>
                    ))}
                  </div>

                  {totalChapterPages > 1 && (
                    <div className={`flex flex-wrap items-center justify-center gap-2 p-5 mt-3 border-t ${
                      isDark ? 'border-[#EC4899]/15' : 'border-pink-100'
                    }`}>
                      {Array.from({ length: totalChapterPages }).map((_, idx) => (
                        <button
                          key={idx}
                          onClick={() => setChapterPage(idx + 1)}
                          className={`px-4 py-2 text-xs font-black rounded-xl transition-all ${chapterPage === idx + 1
                            ? 'bg-[#E91E8C] text-white shadow-[0_4px_12px_rgba(233,30,140,0.25)]'
                            : isDark
                            ? 'bg-[#13182C] text-[#94A3B8] hover:bg-[#1A2238] hover:text-[#E91E8C] border border-[#EC4899]/20'
                            : 'bg-[#FDF2F8] text-[#9D5E7B] hover:bg-pink-100 hover:text-[#E91E8C] border border-pink-100'
                            }`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Góc Sáng Tạo Truyện Tranh & Nhân Vật Độc Giả */}
        <div className="mt-14">
          <StoryCommunityComics
            storyId={novel.id}
            storyTitle={displayTitle}
            firstChapterId={chapters[0]?.id}
          />
        </div>

        {/* Related Novels */}
        {relatedNovels && relatedNovels.length > 0 && (
          <div className="mt-24 space-y-8 relative">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-2/3 h-40 bg-[#E91E8C]/5 blur-3xl pointer-events-none" />
            <div className="flex flex-col items-center justify-center gap-3 relative z-10">
              <div className="flex items-center gap-6">
                <div className="w-16 h-px bg-gradient-to-r from-transparent to-[#E91E8C]" />
                <h2 className={`text-2xl font-black italic uppercase tracking-[0.15em] ${
                  isDark ? 'text-white' : 'text-[#1A0A14]'
                }`}>
                  Truyện tương tự
                </h2>
                <div className="w-16 h-px bg-gradient-to-l from-transparent to-[#E91E8C]" />
              </div>
              <p className={`text-[10px] font-black uppercase tracking-[0.4em] text-center ${
                isDark ? 'text-[#94A3B8]' : 'text-[#9D5E7B]'
              }`}>
                Có thể bạn cũng thích
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6 relative z-10">
              {relatedNovels.map(n => <NovelCard key={n.id} novel={n} />)}
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
