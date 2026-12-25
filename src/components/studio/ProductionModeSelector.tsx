"use client";

import React from "react";
import { Zap, Layers } from "lucide-react";

export type StudioProductionMode = "quick_page" | "chapter_production";

interface ProductionModeSelectorProps {
  mode: StudioProductionMode;
  onChange: (mode: StudioProductionMode) => void;
  isDark: boolean;
}

export function ProductionModeSelector({ mode, onChange, isDark }: ProductionModeSelectorProps) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      onChange(mode === "quick_page" ? "chapter_production" : "quick_page");
    }
  };

  return (
    <div
      role="tablist"
      aria-label="Chọn chế độ sáng tác"
      data-testid="production-mode-selector"
      onKeyDown={onKeyDown}
      className={`grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-xl border ${
        isDark ? "bg-slate-950 border-slate-800" : "bg-[#FDF2F8] border-pink-200"
      }`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === "quick_page"}
        data-testid="mode-quick-page"
        onClick={() => onChange("quick_page")}
        className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
          mode === "quick_page"
            ? "bg-[#E91E8C] text-white shadow-sm"
            : isDark
            ? "text-slate-300 hover:bg-slate-900"
            : "text-[#6B2D50] hover:bg-white/70"
        }`}
      >
        <Zap className="w-4 h-4 mt-0.5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-xs font-extrabold">Tạo trang nhanh</span>
          <span className={`block text-[11px] ${mode === "quick_page" ? "text-pink-100" : "opacity-80"}`}>
            1–5 trang ngay tại chỗ, chỉnh storyboard từng ô.
          </span>
        </span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={mode === "chapter_production"}
        data-testid="mode-chapter-production"
        onClick={() => onChange("chapter_production")}
        className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
          mode === "chapter_production"
            ? "bg-[#E91E8C] text-white shadow-sm"
            : isDark
            ? "text-slate-300 hover:bg-slate-900"
            : "text-[#6B2D50] hover:bg-white/70"
        }`}
      >
        <Layers className="w-4 h-4 mt-0.5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-xs font-extrabold">Sản xuất Chap</span>
          <span className={`block text-[11px] ${mode === "chapter_production" ? "text-pink-100" : "opacity-80"}`}>
            Lập dàn ý Beat Sheet, duyệt cảnh và vẽ Chap dài trong nền.
          </span>
        </span>
      </button>
    </div>
  );
}
