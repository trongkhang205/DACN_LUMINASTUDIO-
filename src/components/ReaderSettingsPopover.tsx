"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Palette, RotateCcw, Check, X } from "lucide-react";

export type ReaderBgId = "system" | "cream" | "white" | "sage" | "slate" | "oled";
export type ReaderFontId = "serif" | "sans" | "clean" | "mono";
export type KaraokeColorId = "pink" | "amber" | "emerald" | "violet";

export interface ReaderPrefs {
  bgTheme: ReaderBgId;
  textColor: string; // "" = auto contrast by bgTheme
  fontFamily: ReaderFontId;
  fontSize: number;
  lineHeight: number;
  maxWidth: number;
  karaokeColor: KaraokeColorId;
  // Manga specific
  mangaWidth: number;
  mangaTextColor: string;
  mangaFontScale: number;
  mangaStrokeEnabled: boolean;
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  bgTheme: "system",
  textColor: "",
  fontFamily: "serif",
  fontSize: 19,
  lineHeight: 2.3,
  maxWidth: 800,
  karaokeColor: "pink",
  mangaWidth: 860,
  mangaTextColor: "#121218",
  mangaFontScale: 1.0,
  mangaStrokeEnabled: true,
};

export const READER_BG_THEMES: Record<
  ReaderBgId,
  { id: ReaderBgId; label: string; bg: string; text: string; muted: string; isDarkSurface: boolean; swatch: string }
> = {
  system: {
    id: "system",
    label: "Hệ thống",
    bg: "",
    text: "",
    muted: "",
    isDarkSurface: false,
    swatch: "linear-gradient(135deg, #FFF5F9 50%, #0B0D17 50%)",
  },
  cream: {
    id: "cream",
    label: "Giấy Kem",
    bg: "#FBF5E6",
    text: "#2C2218",
    muted: "rgba(44, 34, 24, 0.44)",
    isDarkSurface: false,
    swatch: "#FBF5E6",
  },
  white: {
    id: "white",
    label: "Trắng Sáng",
    bg: "#FFFFFF",
    text: "#18181B",
    muted: "rgba(24, 24, 27, 0.42)",
    isDarkSurface: false,
    swatch: "#FFFFFF",
  },
  sage: {
    id: "sage",
    label: "Xanh Dịu Mắt",
    bg: "#EAF4EC",
    text: "#1B3124",
    muted: "rgba(27, 49, 36, 0.44)",
    isDarkSurface: false,
    swatch: "#EAF4EC",
  },
  slate: {
    id: "slate",
    label: "Xám Than",
    bg: "#1E222B",
    text: "#E6EAF2",
    muted: "rgba(230, 234, 242, 0.42)",
    isDarkSurface: true,
    swatch: "#1E222B",
  },
  oled: {
    id: "oled",
    label: "Đen OLED",
    bg: "#07080D",
    text: "#E8E4EC",
    muted: "rgba(232, 228, 236, 0.40)",
    isDarkSurface: true,
    swatch: "#07080D",
  },
};

export const READER_FONTS: Record<ReaderFontId, { id: ReaderFontId; label: string; css: string }> = {
  serif: {
    id: "serif",
    label: "Serif Cổ điển",
    css: "'Times New Roman', 'Noto Serif', Cambria, serif",
  },
  sans: {
    id: "sans",
    label: "Hiện đại",
    css: "'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif",
  },
  clean: {
    id: "clean",
    label: "Thoáng mắt",
    css: "'Segoe UI', 'Roboto', Arial, sans-serif",
  },
  mono: {
    id: "mono",
    label: "Đơn cách",
    css: "'JetBrains Mono', Consolas, monospace",
  },
};

export const KARAOKE_COLORS: Record<
  KaraokeColorId,
  { id: KaraokeColorId; label: string; light: string; dark: string; bg: string; glow: string }
> = {
  pink: {
    id: "pink",
    label: "Hồng Lumina",
    light: "#C01278",
    dark: "#F472B6",
    bg: "rgba(233, 30, 140, 0.10)",
    glow: "0 0 16px rgba(192, 18, 120, 0.35)",
  },
  amber: {
    id: "amber",
    label: "Vàng Nắng",
    light: "#B45309",
    dark: "#FBBF24",
    bg: "rgba(245, 158, 11, 0.14)",
    glow: "0 0 16px rgba(217, 119, 6, 0.35)",
  },
  emerald: {
    id: "emerald",
    label: "Xanh Ngọc",
    light: "#047857",
    dark: "#34D399",
    bg: "rgba(16, 185, 129, 0.12)",
    glow: "0 0 16px rgba(5, 150, 105, 0.35)",
  },
  violet: {
    id: "violet",
    label: "Tím Hoàng Gia",
    light: "#6D28D9",
    dark: "#C084FC",
    bg: "rgba(139, 92, 246, 0.12)",
    glow: "0 0 16px rgba(124, 58, 237, 0.35)",
  },
};

const NOVEL_TEXT_SWATCHES = [
  { hex: "", label: "Tự động" },
  { hex: "#1A0A14", label: "Đen Mực" },
  { hex: "#3B2818", label: "Nâu Trầm" },
  { hex: "#1E3A5F", label: "Xanh Chàm" },
  { hex: "#E2E8F0", label: "Trắng Sương" },
  { hex: "#FDE68A", label: "Vàng Dịu" },
  { hex: "#F9A8D4", label: "Hồng Nhạt" },
];

const MANGA_TEXT_SWATCHES = [
  { hex: "#121218", label: "Đen chuẩn" },
  { hex: "#1E3A8A", label: "Xanh đậm" },
  { hex: "#581C87", label: "Tím đậm" },
  { hex: "#451A03", label: "Nâu Comic" },
  { hex: "#9D174D", label: "Hồng đậm" },
];

const STORAGE_KEY = "lumina_reader_prefs_v8";

export function loadReaderPrefs(): ReaderPrefs {
  if (typeof window === "undefined") return DEFAULT_READER_PREFS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const legacyFontSize = localStorage.getItem("lumina_fontsize");
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      ...DEFAULT_READER_PREFS,
      ...(legacyFontSize && !parsed.fontSize ? { fontSize: Math.min(30, Math.max(14, Number(legacyFontSize) || 19)) } : {}),
      ...parsed,
    };
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    localStorage.setItem("lumina_fontsize", String(prefs.fontSize));
  } catch {}
}

interface ReaderSettingsPopoverProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  isDark: boolean;
  isManga: boolean;
  prefs: ReaderPrefs;
  onChange: (next: ReaderPrefs) => void;
  onApplyMangaStyle?: () => void;
  hasTranslatedManga?: boolean;
}

export function ReaderSettingsPopover({
  isOpen,
  onToggle,
  onClose,
  isDark,
  isManga,
  prefs,
  onChange,
  onApplyMangaStyle,
  hasTranslatedManga = false,
}: ReaderSettingsPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    const check = () => setIsMobileViewport(window.innerWidth < 640);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        onClose();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [isOpen, onClose]);

  const update = (patch: Partial<ReaderPrefs>) => {
    const next = { ...prefs, ...patch };
    onChange(next);
    saveReaderPrefs(next);
  };

  const resetAll = () => {
    onChange(DEFAULT_READER_PREFS);
    saveReaderPrefs(DEFAULT_READER_PREFS);
  };

  // ═══ [V18-MobileFix] Trên điện thoại (<640px) render qua Portal căn giữa full khung hình & nổi trên AudioPlayer (không bao giờ bị cắt lệch trái!) ═══
  const panelNode = (
    <AnimatePresence>
      {isOpen && (
        <>
          {isMobileViewport && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={onClose}
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[2190]"
              aria-hidden="true"
            />
          )}
          <motion.div
            ref={popoverRef}
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className={`${
              isMobileViewport
                ? "fixed inset-x-3 top-[116px] max-h-[calc(100dvh-132px)] z-[2200]"
                : "absolute right-0 top-full mt-2 w-[360px] max-h-[82vh] z-[1300]"
            } overflow-y-auto rounded-2xl border p-4 sm:p-5 shadow-2xl backdrop-blur-2xl space-y-4 ${
              isDark
                ? "bg-[#0F172A]/98 border-[#EC4899]/30 text-slate-100"
                : "bg-white/98 border-pink-200 text-[#1A0A14] shadow-[0_20px_50px_rgba(233,30,140,0.16)]"
            }`}
          >
            {/* Title bar */}
            <div className={`flex items-center justify-between pb-2.5 border-b ${isDark ? "border-slate-800" : "border-pink-100"}`}>
              <div className="flex items-center gap-2">
                <Palette size={15} className="text-[#E91E8C]" />
                <span className="text-xs font-black uppercase tracking-wider text-[#E91E8C]">
                  {isManga ? "Tùy chỉnh đọc Manga" : "Tùy chỉnh đọc truyện"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={resetAll}
                  title="Khôi phục mặc định"
                  className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    isDark ? "text-slate-400 hover:text-[#EC4899] hover:bg-slate-800" : "text-[#9D5E7B] hover:text-[#E91E8C] hover:bg-pink-50"
                  }`}
                >
                  <RotateCcw size={13} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Đóng bảng tùy chỉnh"
                  className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    isDark ? "text-slate-400 hover:text-white hover:bg-slate-800" : "text-[#9D5E7B] hover:text-[#1A0A14] hover:bg-pink-50"
                  }`}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {/* 1. Nền đọc dịu mắt (dùng cho cả Novel & Manga) */}
            <div className="space-y-2">
              <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                Màu nền đọc
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(Object.values(READER_BG_THEMES)).map((themeOpt) => {
                  const active = prefs.bgTheme === themeOpt.id;
                  return (
                    <button
                      key={themeOpt.id}
                      type="button"
                      onClick={() => update({ bgTheme: themeOpt.id })}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                        active
                          ? "border-[#E91E8C] ring-1 ring-[#E91E8C] bg-[#FDF2F8] text-[#C01278] dark:bg-[#EC4899]/15 dark:text-pink-200"
                          : isDark
                          ? "border-slate-700/80 bg-slate-900/60 text-slate-300 hover:border-slate-500"
                          : "border-pink-100 bg-white text-[#6B2D50] hover:border-pink-300"
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full border border-black/15 shrink-0"
                        style={{ background: themeOpt.swatch }}
                      />
                      <span className="truncate">{themeOpt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {!isManga ? (
              <>
                {/* 2. Màu chữ Novel */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                      Màu chữ đọc
                    </p>
                    <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#E91E8C] cursor-pointer">
                      <span>Tự chọn</span>
                      <input
                        type="color"
                        value={prefs.textColor || (isDark ? "#F8FAFC" : "#1A0A14")}
                        onChange={(e) => update({ textColor: e.target.value })}
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                        aria-label="Chọn màu chữ tùy ý"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {NOVEL_TEXT_SWATCHES.map((sw) => {
                      const active = prefs.textColor === sw.hex;
                      return (
                        <button
                          key={sw.label}
                          type="button"
                          onClick={() => update({ textColor: sw.hex })}
                          title={sw.label}
                          className={`h-7 px-2.5 rounded-xl border text-[10px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                            active
                              ? "border-[#E91E8C] ring-1 ring-[#E91E8C] bg-[#E91E8C] text-white"
                              : isDark
                              ? "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500"
                              : "border-pink-200 bg-[#FFF5F9] text-[#6B2D50] hover:border-[#E91E8C]"
                          }`}
                        >
                          {sw.hex ? (
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
                              style={{ backgroundColor: sw.hex }}
                            />
                          ) : null}
                          <span>{sw.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Kiểu Font */}
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                    Kiểu chữ
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.values(READER_FONTS).map((f) => {
                      const active = prefs.fontFamily === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => update({ fontFamily: f.id })}
                          style={{ fontFamily: f.css }}
                          className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                            active
                              ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-sm"
                              : isDark
                              ? "bg-slate-900 border-slate-700 text-slate-200 hover:border-[#EC4899]/60"
                              : "bg-[#FDF2F8] border-pink-100 text-[#6B2D50] hover:border-[#E91E8C]/50"
                          }`}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Cỡ chữ & Giãn dòng */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[10px] font-bold">
                      <span className={isDark ? "text-slate-400" : "text-[#9D5E7B]"}>Cỡ chữ</span>
                      <span className="text-[#E91E8C]">{prefs.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={30}
                      step={1}
                      value={prefs.fontSize}
                      onChange={(e) => update({ fontSize: Number(e.target.value) })}
                      className="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-pink-100 dark:bg-slate-800 accent-[#E91E8C]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[10px] font-bold">
                      <span className={isDark ? "text-slate-400" : "text-[#9D5E7B]"}>Giãn dòng</span>
                      <span className="text-[#E91E8C]">{prefs.lineHeight.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={1.8}
                      max={2.8}
                      step={0.1}
                      value={prefs.lineHeight}
                      onChange={(e) => update({ lineHeight: Number(e.target.value) })}
                      className="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-pink-100 dark:bg-slate-800 accent-[#E91E8C]"
                    />
                  </div>
                </div>

                {/* 5. Độ rộng trang đọc */}
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                    Độ rộng trang đọc
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { w: 680, label: "Gọn" },
                      { w: 800, label: "Chuẩn" },
                      { w: 960, label: "Rộng" },
                      { w: 1160, label: "Toàn khung" },
                    ].map((opt) => (
                      <button
                        key={opt.w}
                        type="button"
                        onClick={() => update({ maxWidth: opt.w })}
                        className={`py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                          prefs.maxWidth === opt.w
                            ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                            : isDark
                            ? "bg-slate-900 border-slate-700 text-slate-300"
                            : "bg-[#FDF2F8] border-pink-100 text-[#6B2D50]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 6. Màu Highlight Karaoke */}
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                    Màu chữ sáng Karaoke
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.values(KARAOKE_COLORS).map((kc) => {
                      const active = prefs.karaokeColor === kc.id;
                      return (
                        <button
                          key={kc.id}
                          type="button"
                          onClick={() => update({ karaokeColor: kc.id })}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                            active
                              ? "border-[#E91E8C] ring-1 ring-[#E91E8C] bg-[#FDF2F8] text-[#C01278] dark:bg-[#EC4899]/15 dark:text-pink-200"
                              : isDark
                              ? "border-slate-700 bg-slate-900 text-slate-300"
                              : "border-pink-100 bg-white text-[#6B2D50]"
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0"
                            style={{ backgroundColor: isDark ? kc.dark : kc.light }}
                          />
                          <span className="truncate">{kc.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* 2M. Độ rộng khung tranh Manga */}
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                    Độ rộng khung tranh
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { w: 720, label: "720px" },
                      { w: 860, label: "860px" },
                      { w: 1000, label: "1000px" },
                      { w: 1280, label: "Rộng" },
                    ].map((opt) => (
                      <button
                        key={opt.w}
                        type="button"
                        onClick={() => update({ mangaWidth: opt.w })}
                        className={`py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                          prefs.mangaWidth === opt.w
                            ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                            : isDark
                            ? "bg-slate-900 border-slate-700 text-slate-300"
                            : "bg-[#FDF2F8] border-pink-100 text-[#6B2D50]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3M. Màu chữ bản dịch AI trên bóng thoại */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                      Màu chữ bản dịch AI
                    </p>
                    <label className="flex items-center gap-1.5 text-[10px] font-bold text-[#E91E8C] cursor-pointer">
                      <span>Tự chọn</span>
                      <input
                        type="color"
                        value={prefs.mangaTextColor || "#121218"}
                        onChange={(e) => update({ mangaTextColor: e.target.value })}
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                        aria-label="Chọn màu chữ bản dịch Manga"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MANGA_TEXT_SWATCHES.map((sw) => {
                      const active = prefs.mangaTextColor.toLowerCase() === sw.hex.toLowerCase();
                      return (
                        <button
                          key={sw.hex}
                          type="button"
                          onClick={() => update({ mangaTextColor: sw.hex })}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                            active
                              ? "border-[#E91E8C] ring-1 ring-[#E91E8C] bg-[#E91E8C] text-white"
                              : isDark
                              ? "border-slate-700 bg-slate-900 text-slate-200"
                              : "border-pink-200 bg-[#FFF5F9] text-[#6B2D50]"
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/60 shrink-0"
                            style={{ backgroundColor: sw.hex }}
                          />
                          <span>{sw.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4M. Cỡ chữ bản dịch & Viền chữ nổi */}
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                    Cỡ chữ trong bóng thoại
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { scale: 0.88, label: "Nhỏ" },
                      { scale: 1.0, label: "Chuẩn" },
                      { scale: 1.18, label: "Lớn" },
                    ].map((opt) => (
                      <button
                        key={opt.scale}
                        type="button"
                        onClick={() => update({ mangaFontScale: opt.scale })}
                        className={`py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                          Math.abs(prefs.mangaFontScale - opt.scale) < 0.05
                            ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                            : isDark
                            ? "bg-slate-900 border-slate-700 text-slate-300"
                            : "bg-[#FDF2F8] border-pink-100 text-[#6B2D50]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className={`text-xs font-bold ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
                    Viền chữ nổi (Stroke)
                  </span>
                  <button
                    type="button"
                    onClick={() => update({ mangaStrokeEnabled: !prefs.mangaStrokeEnabled })}
                    className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${
                      prefs.mangaStrokeEnabled ? "bg-[#E91E8C]" : isDark ? "bg-slate-700" : "bg-pink-200"
                    }`}
                    aria-label="Bật tắt viền chữ nổi"
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                        prefs.mangaStrokeEnabled ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {hasTranslatedManga && onApplyMangaStyle && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyMangaStyle();
                      onClose();
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                  >
                    <Check size={14} />
                    <span>Áp dụng kiểu chữ lên trang đã dịch</span>
                  </button>
                )}
              </>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={onToggle}
        aria-label="Tùy chỉnh trải nghiệm đọc"
        aria-expanded={isOpen}
        title="Tùy chỉnh màu chữ, nền đọc, font & kiểu chữ dịch"
        className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-2.5 rounded-xl font-bold text-xs border transition-all cursor-pointer shadow-sm active:scale-95 ${
          isOpen
            ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-md shadow-pink-500/20"
            : isDark
            ? "bg-[#0F172A] border-[#EC4899]/30 text-[#F472B6] hover:bg-[#EC4899]/15"
            : "bg-[#FDF2F8] border-pink-200 text-[#9D5E7B] hover:text-[#E91E8C] hover:border-[#E91E8C]/40"
        }`}
      >
        <Palette size={15} />
        <span className="hidden xl:inline">Giao diện</span>
      </button>

      {isMobileViewport && typeof document !== "undefined"
        ? createPortal(panelNode, document.body)
        : panelNode}
    </div>
  );
}
