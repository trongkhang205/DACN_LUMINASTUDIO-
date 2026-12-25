"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Star, BookOpen, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { Novel } from "@/models/types";
import { resolveStoryDisplayTitle, useTitleDisplayMode } from "@/lib/title-display-prefs";

interface BannerCarouselProps {
  novels: Novel[];
}

// ═══ [V18-GĐ2] Xóa vòng lặp setInterval 50ms (20 re-render/giây -> 0) bằng CSS keyframes + React.memo ═══
export const BannerCarousel = React.memo(function BannerCarousel({ novels }: BannerCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isDark, setIsDark] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [titleMode] = useTitleDisplayMode();
  const INTERVAL = 8000;

  useEffect(() => {
    const checkTheme = () => {
      if (typeof document === "undefined") return;
      const root = document.documentElement;
      const isDarkDom = root.classList.contains("dark") || root.getAttribute("data-theme") === "dark";
      setIsDark(isDarkDom);
    };
    checkTheme();

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const t = detail?.activeTheme || detail?.theme;
      if (t === "dark" || t === "light") setIsDark(t === "dark");
      else checkTheme();
    };
    window.addEventListener("lumina-theme-change", handler);

    const obs = new MutationObserver(checkTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });

    return () => {
      window.removeEventListener("lumina-theme-change", handler);
      obs.disconnect();
    };
  }, []);

  useEffect(() => {
    setCurrentIndex(0);
  }, [novels]);

  useEffect(() => {
    if (!novels.length || isPaused) return;
    const timer = setTimeout(() => {
      setCurrentIndex((prev) => (prev + 1) % novels.length);
    }, INTERVAL);
    return () => clearTimeout(timer);
  }, [novels.length, currentIndex, isPaused]);

  if (!novels || !novels.length) return null;

  const current = novels[currentIndex] || novels[0];
  const coverSrc = current?.coverImage?.startsWith('http')
    ? `/api/proxy?url=${encodeURIComponent(current.coverImage)}`
    : (current?.coverImage || '');

  const prev = () => setCurrentIndex((i) => (i - 1 + novels.length) % novels.length);
  const next = () => setCurrentIndex((i) => (i + 1) % novels.length);

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
      className={`relative w-full rounded-[2.5rem] overflow-hidden border backdrop-blur-2xl transition-all duration-500 ${
      isDark
        ? "bg-[#0A0407] shadow-[0_16px_60px_rgba(0,0,0,0.4)] border-white/5 text-white"
        : "bg-white/40 shadow-[0_16px_60px_rgba(233,30,140,0.12)] border-white/80 text-[#1A0A14]"
    }`}>

      <AnimatePresence mode="wait">
        <motion.div
          key={currentIndex}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.7 }}
          className="relative"
        >
          {/* Backdrop — Trong suốt, mờ ảo rực rỡ đồng bộ cho cả Dark và Light Mode */}
          <div className="absolute inset-0 overflow-hidden">
            {/* Lớp nền mờ */}
            <div className={`absolute inset-0 ${isDark ? "bg-[#1A0A14]" : "bg-white/20"}`} />

            {/* Cover blur — hiển thị rực rỡ màu bìa truyện ở nền */}
            <img
              src={coverSrc}
              className="absolute inset-0 w-full h-full object-cover scale-110"
              style={{
                filter: isDark
                  ? 'blur(30px) saturate(1.5) brightness(1.2)'
                  : 'blur(35px) saturate(1.6) brightness(1.12)',
                opacity: isDark ? 0.9 : 0.78,
              }}
              alt=""
            />

            {/* Overlay gradient — bên trái làm mờ dịu để đọc chữ, bên phải hoàn toàn trong suốt */}
            <div
              className="absolute inset-0"
              style={{
                background: isDark
                  ? 'linear-gradient(105deg, rgba(26,10,20,0.8) 0%, rgba(26,10,20,0.5) 45%, rgba(26,10,20,0.1) 80%, transparent 100%)'
                  : 'linear-gradient(105deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.50) 45%, rgba(255,255,255,0.10) 80%, transparent 100%)',
              }}
            />
          </div>

          {/* Content */}
          <div className="relative h-[480px] md:h-[580px] flex items-center px-10 md:px-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center w-full">

              {/* Left — Text */}
              <div className="lg:col-span-7 space-y-7">
                {/* Badge */}
                <div className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full border backdrop-blur-md ${
                  isDark
                    ? "bg-[#E91E8C]/20 border-[#E91E8C]/40 text-[#E91E8C]"
                    : "bg-white/70 border-pink-200/80 text-[#E91E8C] shadow-xs"
                }`}>
                  <Sparkles size={13} className="text-[#E91E8C]" />
                  <span className="text-[9px] font-black uppercase tracking-[0.3em]">Nổi bật</span>
                </div>

                {/* Title — [V18-Title] hỗ trợ chế độ Tiếng Việt / Song ngữ / Tên gốc */}
                {(() => {
                  const { primary, secondary } = resolveStoryDisplayTitle(
                    current.title,
                    current.originalTitle,
                    titleMode,
                    false
                  );
                  return (
                    <div>
                      <h2 className={`text-3xl md:text-5xl font-black italic uppercase leading-[1.25] tracking-[0.05em] drop-shadow-md ${
                        isDark ? "text-white" : "text-[#1A0A14]"
                      }`}>
                        {primary}
                      </h2>
                      {secondary && (
                        <p className={`mt-1 text-xs md:text-sm font-bold tracking-wide truncate max-w-2xl ${
                          isDark ? "text-pink-200/80" : "text-[#9D5E7B]"
                        }`}>
                          {secondary}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Genre tags */}
                {current.genre && current.genre.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {current.genre.slice(0, 3).map((g, i) => (
                      <span
                        key={i}
                        className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border backdrop-blur-md ${
                          isDark
                            ? "bg-white/5 text-white/80 border-white/10"
                            : "bg-white/60 text-[#E91E8C] border-pink-200 shadow-xs"
                        }`}
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                )}

                {/* Description */}
                <p className={`text-sm md:text-base max-w-2xl line-clamp-2 italic font-medium leading-[1.8] drop-shadow-sm tracking-[0.02em] ${
                  isDark ? "text-white/70" : "text-[#6B2D50]"
                }`}>
                  {current.description}
                </p>

                {/* Stats */}
                <div className="flex items-center gap-6 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Star size={15} className="text-yellow-500 fill-yellow-500" />
                    <span className={`text-sm font-black ${isDark ? "text-white" : "text-[#1A0A14]"}`}>{current.rating || '5.0'}</span>
                    <span className={`text-[10px] uppercase tracking-wide ml-1 ${isDark ? "text-white/40" : "text-[#9D5E7B]"}`}>điểm</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <BookOpen size={14} className="text-[#E91E8C]" />
                    <span className={`text-sm font-black ${isDark ? "text-white" : "text-[#1A0A14]"}`}>{current.chapters || 0}</span>
                    <span className={`text-[10px] uppercase tracking-wide ml-1 ${isDark ? "text-white/40" : "text-[#9D5E7B]"}`}>chương</span>
                  </div>
                  {current.views > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className={`text-[10px] font-black uppercase tracking-wide ${isDark ? "text-white/40" : "text-[#9D5E7B]"}`}>
                        {(current.views || 0).toLocaleString("vi-VN")} lượt xem
                      </span>
                    </div>
                  )}
                </div>

                {/* CTA */}
                <div className="flex items-center gap-4 pt-2">
                  <Link
                    href={`/novel/${current.id}`}
                    prefetch={false}
                    className="px-6 py-2.5 bg-[#E91E8C] hover:bg-[#C01278] text-white rounded-xl font-black uppercase tracking-widest text-[11px] shadow-[0_4px_16px_rgba(233,30,140,0.3)] transition-all hover:scale-105 active:scale-95"
                  >
                    Xem chi tiết
                  </Link>
                  <span className={`text-[10px] font-bold uppercase tracking-widest ${isDark ? "text-white/40" : "text-[#9D5E7B]"}`}>
                    {current.author}
                  </span>
                </div>
              </div>

              {/* Right — Cover */}
              <div className="hidden lg:flex lg:col-span-5 justify-end items-center pr-6">
                <div className="relative group">
                  {/* Glow behind cover */}
                  <div className="absolute -inset-6 bg-[#E91E8C]/25 blur-[40px] rounded-full" />
                  <img
                    src={coverSrc}
                    className={`relative w-[280px] h-[410px] object-cover rounded-[2rem] border shadow-[0_20px_60px_rgba(0,0,0,0.4)] group-hover:scale-[1.03] transition-transform duration-700 ${
                      isDark ? "border-white/10" : "border-white/60 shadow-[0_20px_50px_rgba(233,30,140,0.18)]"
                    }`}
                    loading="eager"
                    alt={current.title}
                  />
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      {/* Navigation Arrows */}
      <button
        onClick={prev}
        className={`absolute left-5 top-1/2 -translate-y-1/2 w-11 h-11 backdrop-blur-md rounded-full flex items-center justify-center shadow-lg border transition-all z-20 ${
          isDark
            ? "bg-white/5 border-white/10 text-white/50 hover:bg-white/10 hover:text-white hover:border-white/30 hover:scale-110"
            : "bg-white/70 border-white/80 text-[#9D5E7B] hover:bg-white hover:text-[#E91E8C] hover:border-pink-300 hover:scale-110 shadow-md"
        }`}
        aria-label="Previous"
      >
        <ChevronLeft size={20} />
      </button>
      <button
        onClick={next}
        className={`absolute right-5 top-1/2 -translate-y-1/2 w-11 h-11 backdrop-blur-md rounded-full flex items-center justify-center shadow-lg border transition-all z-20 ${
          isDark
            ? "bg-white/5 border-white/10 text-white/50 hover:bg-white/10 hover:text-white hover:border-white/30 hover:scale-110"
            : "bg-white/70 border-white/80 text-[#9D5E7B] hover:bg-white hover:text-[#E91E8C] hover:border-pink-300 hover:scale-110 shadow-md"
        }`}
        aria-label="Next"
      >
        <ChevronRight size={20} />
      </button>

      {/* Bottom controls */}
      <div className="absolute bottom-6 left-12 right-12 flex items-center justify-between">
        {/* Dots */}
        <div className="flex items-center gap-2">
          {novels.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Chuyển đến truyện nổi bật ${i + 1}`}
              onClick={() => setCurrentIndex(i)}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                currentIndex === i
                  ? 'w-10 bg-[#E91E8C] shadow-[0_0_12px_rgba(233,30,140,0.6)]'
                  : isDark ? 'w-4 bg-white/20 hover:bg-white/40' : 'w-4 bg-[#1A0A14]/15 hover:bg-[#1A0A14]/30'
              }`}
            />
          ))}
        </div>

        {/* Progress bar — [V18-GĐ2] Pure GPU CSS scaleX (0 JS re-render/giây!) */}
        <div className={`flex-1 ml-6 h-1 rounded-full overflow-hidden ${
          isDark ? "bg-white/10" : "bg-[#1A0A14]/10"
        }`}>
          <div
            key={`bar-${currentIndex}-${novels.length}`}
            style={{ animationPlayState: isPaused ? "paused" : "running" }}
            className="h-full w-full bg-[#E91E8C] rounded-full shadow-[0_0_10px_rgba(233,30,140,0.5)] lumina-banner-progress-bar"
          />
        </div>
      </div>
    </div>
  );
});
