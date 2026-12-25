"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Sparkles,
  Paintbrush,
  Compass,
  FolderHeart,
} from "lucide-react";
import { MangaStudioView } from "@/views/MangaStudioView";

/**
 * PHÂN KHU 2: PHÒNG SỬA & DỊCH TRUYỆN TRANH (/studio)
 * Chuyên 100% là bàn biên tập & dịch bóng thoại WYSIWYG (Canvas).
 * Các đường dẫn cũ (?mode=novel, ?mode=characters, ?storyId=...) tự chuyển hướng sạch sang Xưởng Sáng Tạo (/create).
 */
export function CreativeStudioHub() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialModeParam = searchParams.get("mode");
  const initialStoryId = searchParams.get("storyId");
  const initialChapterId = searchParams.get("chapterId");

  const [theme, setTheme] = useState<"dark" | "light">("light");

  // Chuyển hướng sạch các đường dẫn cũ của chế độ Sáng Tạo sang đúng Phân khu 1 (/create)
  useEffect(() => {
    if (initialModeParam === "characters") {
      router.replace("/create?tab=characters");
    } else if (initialModeParam === "novel" || initialStoryId || initialChapterId) {
      const qs = new URLSearchParams({ tab: "adapt-novel" });
      if (initialStoryId) qs.set("storyId", initialStoryId);
      if (initialChapterId) qs.set("chapterId", initialChapterId);
      router.replace(`/create?${qs.toString()}`);
    }
  }, [initialModeParam, initialStoryId, initialChapterId, router]);

  useEffect(() => {
    const checkIsDark = (): boolean => {
      if (typeof document === "undefined") return false;
      const root = document.documentElement;
      if (root.classList.contains("dark") || root.getAttribute("data-theme") === "dark") return true;
      if (root.classList.contains("light") || root.getAttribute("data-theme") === "light") return false;
      return localStorage.getItem("lumina_theme") === "dark";
    };
    setTheme(checkIsDark() ? "dark" : "light");

    const onTheme = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const t = detail?.activeTheme || detail?.theme;
      setTheme(t === "dark" || t === "light" ? t : checkIsDark() ? "dark" : "light");
    };
    window.addEventListener("lumina-theme-change", onTheme);
    const obs = new MutationObserver(() => setTheme(checkIsDark() ? "dark" : "light"));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => {
      window.removeEventListener("lumina-theme-change", onTheme);
      obs.disconnect();
    };
  }, []);

  const isDark = theme === "dark";

  return (
    <div
      className="flex flex-col h-[100dvh] overflow-hidden font-sans"
      style={{ backgroundColor: "var(--bg-page)", color: "var(--text-main)" }}
    >
      {/* Thanh điều hướng mảnh (46px) — chỉ chuyển phân khu, không chồng lặp tab tạo truyện */}
      <nav
        aria-label="Điều hướng Phòng Sửa & Dịch Truyện"
        className="h-[46px] px-3 sm:px-5 border-b flex items-center justify-between gap-2 shrink-0 z-40"
        style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/"
            prefetch={false}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
              isDark
                ? "bg-slate-800/70 border-slate-700 text-slate-300 hover:text-pink-400"
                : "bg-white border-pink-200 text-[#6B2D50] hover:text-[#E91E8C]"
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Trang chủ</span>
          </Link>

          <div className="flex items-center gap-1.5 min-w-0">
            <Paintbrush className="w-4 h-4 text-[#E91E8C] shrink-0" />
            <span className={`text-xs sm:text-sm font-extrabold truncate ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
              Phòng Sửa &amp; Dịch Truyện
            </span>
          </div>
        </div>

        {/* Liên kết nhanh sang 2 phân khu còn lại */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            href="/create"
            prefetch={false}
            style={{ color: "#ffffff" }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-lg text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] !text-white shadow-xs"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Xưởng Tạo Mới</span>
          </Link>
          <Link
            href="/my-works"
            prefetch={false}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
              isDark
                ? "bg-slate-800 border-slate-700 text-pink-300 hover:border-pink-500"
                : "bg-white border-pink-200 text-[#E91E8C] hover:bg-pink-50"
            }`}
          >
            <FolderHeart className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Kho của tôi</span>
          </Link>
          <Link
            href="/showcase"
            prefetch={false}
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
              isDark
                ? "bg-slate-800 border-slate-700 text-slate-300 hover:border-pink-500"
                : "bg-white border-pink-200 text-[#6B2D50] hover:text-[#E91E8C]"
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-[#E91E8C]" />
            <span>Cộng đồng</span>
          </Link>
        </div>
      </nav>

      {/* Bàn Biên Tập & Dịch Canvas WYSIWYG chiếm trọn không gian còn lại */}
      <div className="flex-1 min-h-0 flex flex-col">
        <MangaStudioView embedded={true} />
      </div>
    </div>
  );
}
