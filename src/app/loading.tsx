"use client";

import React, { useEffect, useState } from "react";
import { motion } from "motion/react";

export default function GlobalLoading() {
  const [dots, setDots] = useState("");
  const [isDark, setIsDark] = useState(false);
  const [tookTooLong, setTookTooLong] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTookTooLong(true), 5500);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const checkIsDark = (): boolean => {
      if (typeof document === 'undefined') return false;
      const root = document.documentElement;
      if (root.classList.contains('dark')) return true;
      if (root.getAttribute('data-theme') === 'dark') return true;
      const saved = localStorage.getItem('lumina_theme');
      return saved === 'dark';
    };

    queueMicrotask(() => setIsDark(checkIsDark()));

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const t = detail?.activeTheme || detail?.theme;
      if (t === 'dark' || t === 'light') setIsDark(t === 'dark');
      else setIsDark(checkIsDark());
    };
    window.addEventListener('lumina-theme-change', handler);

    const obs = new MutationObserver(() => {
      queueMicrotask(() => setIsDark(checkIsDark()));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

    return () => {
      window.removeEventListener('lumina-theme-change', handler);
      obs.disconnect();
    };
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      setDots((prev) => (prev.length >= 3 ? "" : prev + "."));
    }, 500);
    return () => clearInterval(interval);
  }, []);

  // Feathers generation for animation
  const feathers = Array.from({ length: 8 });

  return (
    <div className={`global-loading-screen fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden selection:bg-transparent transition-colors duration-300 ${
      isDark ? "bg-[#0B0D17]" : "bg-[#FFFBFD]"
    }`}>
      {/* Pink & Purple Dreamy Fog Background Effects */}
      <motion.div
        animate={{
          x: [-40, 40, -40],
          y: [-20, 20, -20],
          opacity: isDark ? [0.25, 0.5, 0.25] : [0.2, 0.4, 0.2],
        }}
        transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
        className={`absolute top-[10%] left-[5%] w-[60vw] h-[60vh] blur-[120px] rounded-full pointer-events-none transition-colors duration-300 ${
          isDark ? "bg-[#E91E8C]/15" : "bg-[#E91E8C]/8"
        }`}
      />
      <motion.div
        animate={{
          x: [40, -40, 40],
          y: [20, -20, 20],
          opacity: isDark ? [0.2, 0.45, 0.2] : [0.15, 0.35, 0.15],
        }}
        transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
        className={`absolute bottom-[10%] right-[5%] w-[55vw] h-[55vh] blur-[130px] rounded-full pointer-events-none transition-colors duration-300 ${
          isDark ? "bg-purple-600/15" : "bg-[#F472B6]/8"
        }`}
      />

      {/* Falling White Feathers */}
      {feathers.map((_, i) => {
        const seed = (i * 37 + 13) % 100;
        const randomXStart = seed;
        const randomDelay = (i * 0.73) % 6;
        const randomDuration = 12 + ((i * 3.17) % 12);
        const randomScale = 0.4 + ((i * 0.19) % 0.6);
        const drift = ((i * 5) % 16) - 8;

        return (
          <motion.div
            key={i}
            initial={{ y: "-10vh", x: `${randomXStart}vw`, opacity: 0, rotate: 0 }}
            animate={{
              y: "110vh",
              x: `${randomXStart + drift}vw`,
              opacity: [0, 0.75, 0.75, 0],
              rotate: [0, 180, 360],
            }}
            transition={{
              duration: randomDuration,
              delay: randomDelay,
              repeat: Infinity,
              ease: "linear",
            }}
            style={{ scale: randomScale }}
            className="absolute pointer-events-none"
          >
            {/* SVG Feather: Hài hòa với Dark mode & Light mode */}
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill={isDark ? "#F8FAFC" : "white"}
              stroke={isDark ? "#EC4899" : "#F472B6"}
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`opacity-70 blur-[0.2px] transition-all ${
                isDark ? "drop-shadow-[0_4px_12px_rgba(236,72,153,0.4)]" : "drop-shadow-[0_3px_8px_rgba(233,30,140,0.2)]"
              }`}
            >
              <path d="M12 22c5-4 8-9 8-14a8 8 0 0 0-16 0c0 5 3 10 8 14z" />
              <path d="M12 22V8" />
              <path d="M12 12l4-2" />
              <path d="M12 16l3-1.5" />
              <path d="M12 8l3-1.5" />
              <path d="M12 12L8 10" />
              <path d="M12 16l-3-1.5" />
              <path d="M12 8L9 6.5" />
            </svg>
          </motion.div>
        );
      })}

      {/* Main Content Area */}
      <div className="relative z-10 flex flex-col items-center">
        {/* Glowing Logo */}
        <motion.div
          animate={{ 
            scale: [1, 1.03, 1], 
            filter: isDark ? [
              "drop-shadow(0 4px 16px rgba(236, 72, 153, 0.25))", 
              "drop-shadow(0 12px 36px rgba(236, 72, 153, 0.45))", 
              "drop-shadow(0 4px 16px rgba(236, 72, 153, 0.25))"
            ] : [
              "drop-shadow(0 4px 12px rgba(233, 30, 140, 0.12))", 
              "drop-shadow(0 12px 28px rgba(233, 30, 140, 0.25))", 
              "drop-shadow(0 4px 12px rgba(233, 30, 140, 0.12))"
            ] 
          }}
          transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          className={`global-loading-logo relative w-28 h-28 md:w-36 md:h-36 rounded-full overflow-hidden mb-8 flex items-center justify-center p-1.5 transition-all duration-300 ${
            isDark
              ? "border border-[#EC4899]/30 bg-[#0F1322] shadow-[0_8px_32px_rgba(0,0,0,0.7)]"
              : "border border-pink-100 bg-white shadow-[0_8px_32px_rgba(233,30,140,0.12)]"
          }`}
        >
          <img src="/logo.png" alt="LuminaNovel Loading" className="w-full h-full object-cover rounded-full" />
          
          {/* Floating stardust particles around logo */}
          <motion.div 
            animate={{ rotate: 360 }}
            transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
            className={`absolute inset-0 rounded-full border border-dashed transition-colors duration-300 ${
              isDark ? "border-[#EC4899]/30" : "border-[#E91E8C]/15"
            }`}
          />
        </motion.div>

        {/* Loading Text */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.5, ease: "easeOut" }}
          className="flex flex-col items-center"
        >
          <h2 className={`global-loading-text text-xs md:text-sm font-black tracking-[0.25em] font-sans text-center italic uppercase transition-colors duration-300 ${
            isDark
              ? "text-[#F8FAFC] drop-shadow-[0_2px_12px_rgba(236,72,153,0.4)]"
              : "text-[#1A0A14] drop-shadow-[0_2px_8px_rgba(233,30,140,0.12)]"
          }`}>
            Lumina đang dệt nên câu chuyện{dots}
          </h2>
          
          {/* Dreamy Progress Bar */}
          <div className={`global-loading-track w-64 md:w-80 h-[3px] mt-6 relative overflow-hidden rounded-full transition-colors duration-300 ${
            isDark ? "bg-white/10" : "bg-pink-100/50"
          }`}>
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: "100%" }}
              transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
              className={`absolute top-0 bottom-0 w-[40%] bg-gradient-to-r from-transparent via-[#E91E8C] to-transparent ${
                isDark ? "shadow-[0_0_12px_rgba(236,72,153,0.7)]" : "shadow-[0_0_8px_rgba(233,30,140,0.4)]"
              }`}
            />
            {/* Secondary shimmer */}
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: "-100%" }}
              transition={{ duration: 2.7, repeat: Infinity, ease: "easeInOut", delay: 0.5 }}
              className={`absolute top-0 bottom-0 w-[20%] bg-gradient-to-r from-transparent via-[#F472B6] to-transparent opacity-50 ${
                isDark ? "shadow-[0_0_12px_rgba(244,114,182,0.4)]" : "shadow-[0_0_8px_rgba(244,114,182,0.2)]"
              }`}
            />
          </div>

          {tookTooLong && (
            <div className="mt-6 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => window.location.assign("/")}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#E91E8C] text-white hover:bg-[#d1177c] transition-colors cursor-pointer"
              >
                Về Trang chủ ngay
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  isDark
                    ? "bg-slate-900 border-slate-700 text-slate-200 hover:border-pink-500"
                    : "bg-white border-pink-200 text-[#6B2D50] hover:border-[#E91E8C]"
                }`}
              >
                Tải lại trang
              </button>
            </div>
          )}
        </motion.div>
      </div>

    </div>
  );
}
