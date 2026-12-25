"use client";

import React, { useEffect, useMemo, useState, useCallback } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  ScrollText,
  BookOpen,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  StudioCharacterDTO,
  StudioComicChapterDTO,
  StudioComicPageDTO,
  StudioNovelChapterDTO,
} from "@/components/studio/types";
import { chapterStripHeights } from "@/lib/studio/layout-geometry";
import { formatChapterLabel } from "@/lib/studio/chapter-rules";
import {
  DubbingLine,
  extractComicDubbingLines,
  extractNovelDubbingLines,
} from "@/lib/studio/dubbing";
import { describePage, orderChapterPages } from "@/lib/studio/chapter-page-info";
import { StudioDubbingPlayer } from "@/components/studio/StudioDubbingPlayer";

export interface StudioChapterReaderProps {
  title: string;
  mode: "comic" | "novel";
  pages?: Array<{
    id: string;
    pageNumber: number;
    title: string;
    composedImageUrl?: string | null;
    panelsJson?: string | null;
    chapterId?: string | null;
    chapterNumber?: number;
  }>;
  comicChapters?: Array<Pick<StudioComicChapterDTO, "id" | "chapterNumber" | "chapterKind" | "arcTitle" | "readingMode" | "title" | "thumbnailUrl" | "status">>;
  novelChapters?: Array<Pick<StudioNovelChapterDTO, "id" | "chapterNumber" | "title" | "content" | "summaryVi" | "wordCount">>;
  characters?: Array<Pick<StudioCharacterDTO, "id" | "name" | "avatarUrl"> & { personality?: string | null; role?: string }>;
  loading?: boolean;
  onClose: () => void;
}

interface ChapterGroup {
  id: string;
  chapterNumber: number;
  label: string;
  title: string;
  arcTitle?: string | null;
  readingMode: "manga_page" | "webtoon_scroll";
  thumbnailUrl?: string | null;
  pages: NonNullable<StudioChapterReaderProps["pages"]>;
}

export function StudioChapterReaderModal({
  title,
  mode,
  pages = [],
  comicChapters = [],
  novelChapters = [],
  characters = [],
  loading = false,
  onClose,
}: StudioChapterReaderProps) {
  const [selectedChapterIdx, setSelectedChapterIdx] = useState(0);
  const [showToc, setShowToc] = useState(false);
  const [readerWidthMode, setReaderWidthMode] = useState<"fit" | "wide">("fit");
  const [seamlessWebtoon, setSeamlessWebtoon] = useState(false);
  const [activeSection, setActiveSection] = useState(0);
  const [downloadingStrip, setDownloadingStrip] = useState(false);

  const chapterGroups = useMemo<ChapterGroup[]>(() => {
    if (mode !== "comic") return [];
    const validPages = orderChapterPages(pages.filter((p) => Boolean(p.composedImageUrl)));
    if (comicChapters.length === 0) {
      if (validPages.length === 0) return [];
      return [
        {
          id: "default_ch1",
          chapterNumber: 1,
          label: "Chap 1",
          title,
          readingMode: "manga_page",
          thumbnailUrl: validPages[0]?.composedImageUrl || null,
          pages: validPages,
        },
      ];
    }

    const byChapId = new Map<string, typeof validPages>();
    const byChapter = new Set(comicChapters.map(ch=>ch.id));
    for (const pg of validPages) {
      if (pg.chapterId) {
        const arr = byChapId.get(pg.chapterId) || [];
        arr.push(pg);
        byChapId.set(pg.chapterId, arr);
      }
    }

    const groups: ChapterGroup[] = comicChapters
      .map((ch) => {
        const chPages = byChapId.get(ch.id) || [];
        return {
          id: ch.id,
          chapterNumber: ch.chapterNumber,
          label: formatChapterLabel(ch.chapterNumber, ch.chapterKind),
          title: ch.title,
          arcTitle: ch.arcTitle,
          readingMode: (ch.readingMode === "webtoon_scroll" ? "webtoon_scroll" : "manga_page") as
            | "manga_page"
            | "webtoon_scroll",
          thumbnailUrl: ch.thumbnailUrl || chPages[0]?.composedImageUrl || null,
          pages: chPages,
        };
      })
      .filter((g) => g.pages.length > 0);

    const ungrouped = validPages.filter(pg=>!pg.chapterId || !byChapter.has(pg.chapterId));
    if (ungrouped.length && groups.length) {
      groups.push({id:"unassigned",chapterNumber:0,label:"Chưa phân Chap",title:"Trang cần kiểm tra",
        readingMode:"manga_page",thumbnailUrl:ungrouped[0].composedImageUrl || null,pages:ungrouped});
    }
    if (groups.length === 0 && validPages.length > 0) {
      return [
        {
          id: "fallback_all",
          chapterNumber: 1,
          label: "Chap 1",
          title,
          readingMode: "manga_page",
          thumbnailUrl: validPages[0]?.composedImageUrl || null,
          pages: validPages,
        },
      ];
    }
    return groups;
  }, [mode, pages, comicChapters, title]);

  const safeChapterIdx =
    mode === "comic"
      ? Math.min(Math.max(0, selectedChapterIdx), Math.max(0, chapterGroups.length - 1))
      : Math.min(Math.max(0, selectedChapterIdx), Math.max(0, novelChapters.length - 1));

  const currentComicGroup = mode === "comic" ? chapterGroups[safeChapterIdx] || null : null;
  const currentNovelChapter = mode === "novel" ? novelChapters[safeChapterIdx] || null : null;

  useEffect(() => {
    if (currentComicGroup) {
      setSeamlessWebtoon(currentComicGroup.readingMode === "webtoon_scroll");
    }
  }, [currentComicGroup?.id, currentComicGroup?.readingMode]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const scrollChapterId = currentComicGroup?.id;
  useEffect(() => {
    if (!scrollChapterId) return;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>("[id^=studio-reader-sec-]"));
    const root = nodes[0]?.parentElement?.parentElement;
    if (!root) return;
    const update = () => {
      const top = root.getBoundingClientRect().top + root.clientHeight * 0.35;
      const atEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      const index = atEnd ? nodes.length - 1 : nodes.findIndex(n=>n.getBoundingClientRect().bottom > top);
      if (index >= 0) setActiveSection(index);
    };
    root.scrollTop = 0;
    update();
    root.addEventListener("scroll", update, { passive:true });
    const observer = new ResizeObserver(update);
    for(const node of nodes) observer.observe(node);
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", update);
    };
  }, [scrollChapterId, loading]);

  const dubbingLines = useMemo<DubbingLine[]>(() => {
    if (mode === "comic" && currentComicGroup) {
      return extractComicDubbingLines(
        currentComicGroup.pages.map((p) => ({
          title: p.title,
          panelsJson: p.panelsJson || "",
        })),
        characters as any
      );
    }
    if (mode === "novel" && currentNovelChapter) {
      return extractNovelDubbingLines([currentNovelChapter as any], characters as any);
    }
    return [];
  }, [mode, currentComicGroup, currentNovelChapter, characters]);

  const handleScrollToSection = useCallback((idx: number) => {
    setActiveSection(idx);
    const el = document.getElementById(`studio-reader-sec-${idx}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  const handleDownloadChapterStrip = async () => {
    if (!currentComicGroup || currentComicGroup.pages.length === 0 || downloadingStrip) return;
    setDownloadingStrip(true);
    try {
      const urls = currentComicGroup.pages
        .map((p) => p.composedImageUrl)
        .filter((u): u is string => Boolean(u));
      const loaded = await Promise.all(
        urls.map(
          (src) =>
            new Promise<HTMLImageElement>((resolve, reject) => {
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.onload = () => resolve(img);
              img.onerror = reject;
              img.src = src.startsWith("/uploads/") ? `/api${src}` : src;
            })
        )
      );
      const targetW = Math.min(1120, Math.max(...loaded.map((im) => im.naturalWidth || 900)));
      const scaledHeights = loaded.map((im) =>
        Math.round(((im.naturalHeight || 1200) * targetW) / (im.naturalWidth || targetW))
      );
      const gap = seamlessWebtoon ? 0 : 12;
      const totalH = scaledHeights.reduce((s, h) => s + h, 0) + gap * Math.max(0, loaded.length - 1);

      if (!totalH || !urls.length) throw new Error("Chưa có ảnh");
      const strips = chapterStripHeights(totalH);
      const base = title.replace(/[^\p{L}\p{N}_-]+/gu, "_") + "_Chap" + currentComicGroup.chapterNumber;
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      let offset = 0;
      for (const [part, height] of strips.entries()) {
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas không khả dụng");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, height);
        let y = -offset;
        for (const [i, img] of loaded.entries()) {
          if (y >= height) break;
          if (y + scaledHeights[i] > 0) ctx.drawImage(img, 0, y, targetW, scaledHeights[i]);
          y += scaledHeights[i] + gap;
        }
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(b => b ? resolve(b) : reject(new Error("JPEG")), "image/jpeg", 0.92)
        );
        const a = document.createElement("a");
        const url = URL.createObjectURL(blob);
        a.href = url;
        a.download = base + (strips.length > 1 ? "_Part_" + (part + 1) : "") + ".jpg";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        offset += height;
      }
      canvas.height = 0;
      toast.success("Đã xuất " + strips.length + " phần JPEG. " +
        (strips.length > 1 ? "Hãy cho phép tải nhiều tệp trong trình duyệt." : ""));
    } catch {
      toast.error("Không thể ghép ảnh tải xuống (một số trình duyệt giới hạn chiều cao canvas quá lớn).");
    } finally {
      setDownloadingStrip(false);
    }
  };

  const totalChapters = mode === "comic" ? chapterGroups.length : novelChapters.length;

  return (
    <div
      data-testid="studio-fullscreen-reader"
      className="fixed inset-0 z-50 w-screen h-[100dvh] flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg-page)", color: "var(--text-main)" }}
    >
      {/* Header gọn 1 hàng */}
      <header
        className="px-3 sm:px-6 py-2.5 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border hover:border-[#E91E8C] hover:text-[#E91E8C] cursor-pointer shrink-0"
            style={{ borderColor: "var(--border-default)" }}
            aria-label="Đóng trình đọc"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Đóng</span>
          </button>

          <div className="min-w-0">
            <h3 className="text-sm font-extrabold truncate">{title}</h3>
            {mode === "comic" && currentComicGroup && (
              <p className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
                {describePage(currentComicGroup.pages[activeSection] ?? currentComicGroup.pages[0], Math.min(activeSection,currentComicGroup.pages.length-1), currentComicGroup.pages.length)} · {currentComicGroup.label} · {currentComicGroup.title}
              </p>
            )}
            {mode === "novel" && currentNovelChapter && (
              <p className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
                Chương {currentNovelChapter.chapterNumber}: {currentNovelChapter.title}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {totalChapters > 1 && (
            <button
              type="button"
              onClick={() => setShowToc((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                showToc ? "bg-[#E91E8C] text-white border-[#E91E8C]" : ""
              }`}
              style={showToc ? undefined : { borderColor: "var(--border-default)" }}
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Mục lục ({totalChapters})</span>
            </button>
          )}

          {mode === "comic" && (
            <>
              <button
                type="button"
                onClick={() => setSeamlessWebtoon((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                  seamlessWebtoon ? "bg-[#E91E8C] text-white border-[#E91E8C]" : ""
                }`}
                style={seamlessWebtoon ? undefined : { borderColor: "var(--border-default)" }}
                title="Chuyển chế độ Webtoon cuộn liền mạch / Trang rời Manga"
              >
                {seamlessWebtoon ? <ScrollText className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{seamlessWebtoon ? "Webtoon" : "Trang rời"}</span>
              </button>

              <button
                type="button"
                onClick={() => setReaderWidthMode((m) => (m === "fit" ? "wide" : "fit"))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                style={{ borderColor: "var(--border-default)" }}
                title={readerWidthMode === "fit" ? "Phóng rộng tràn màn hình" : "Thu gọn vừa tầm mắt"}
              >
                {readerWidthMode === "fit" ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{readerWidthMode === "fit" ? "Tràn ngang" : "Vừa mắt"}</span>
              </button>

              <button
                type="button"
                disabled={downloadingStrip || !currentComicGroup}
                onClick={handleDownloadChapterStrip}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border hover:border-[#E91E8C] hover:text-[#E91E8C] cursor-pointer disabled:opacity-50"
                style={{ borderColor: "var(--border-default)" }}
                title="Tải trọn chap dạng ảnh dọc (.jpg)"
              >
                {downloadingStrip ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span className="hidden lg:inline">Tải Chap</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#E91E8C]/10 hover:text-[#E91E8C] cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Thanh Lồng Tiếng */}
      {!loading && dubbingLines.length > 0 && (
        <div className="shrink-0 border-b" style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}>
          <div className="max-w-5xl mx-auto">
            <StudioDubbingPlayer
              lines={dubbingLines}
              mode={mode}
              onActiveSectionChange={handleScrollToSection}
            />
          </div>
        </div>
      )}

      {/* Body + TOC Drawer */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {showToc && totalChapters > 1 && (
          <aside
            className="w-72 shrink-0 border-r overflow-y-auto p-3 space-y-2 z-20"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
          >
            <p className="text-[11px] font-extrabold uppercase tracking-wider px-1" style={{ color: "var(--text-muted)" }}>
              Mục lục ({totalChapters} chap)
            </p>
            {mode === "comic" &&
              chapterGroups.map((grp, idx) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => {
                    setSelectedChapterIdx(idx);
                    setActiveSection(0);
                    setShowToc(false);
                  }}
                  className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    idx === safeChapterIdx
                      ? "bg-[#E91E8C]/12 border-[#E91E8C] text-[#E91E8C]"
                      : "hover:border-[#E91E8C]/50"
                  }`}
                  style={idx === safeChapterIdx ? undefined : { borderColor: "var(--border-default)" }}
                >
                  {grp.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={grp.thumbnailUrl}
                      alt={grp.title}
                      className="w-10 h-12 rounded-lg object-cover shrink-0 bg-slate-900"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    {grp.arcTitle && (
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 truncate">
                        {grp.arcTitle}
                      </span>
                    )}
                    <p className="text-xs font-extrabold truncate">{grp.label}</p>
                    <p className="text-[11px] truncate opacity-80">{grp.title}</p>
                    <p className="text-[10px] opacity-70">{grp.pages.length} trang</p>
                  </div>
                </button>
              ))}

            {mode === "novel" &&
              novelChapters.map((ch, idx) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    setSelectedChapterIdx(idx);
                    setActiveSection(0);
                    setShowToc(false);
                  }}
                  className={`w-full p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    idx === safeChapterIdx
                      ? "bg-[#E91E8C]/12 border-[#E91E8C] text-[#E91E8C]"
                      : "hover:border-[#E91E8C]/50"
                  }`}
                  style={idx === safeChapterIdx ? undefined : { borderColor: "var(--border-default)" }}
                >
                  <p className="text-xs font-extrabold">Chương {ch.chapterNumber}</p>
                  <p className="text-[11px] truncate opacity-80">{ch.title}</p>
                  <p className="text-[10px] opacity-65">{ch.wordCount.toLocaleString("vi-VN")} từ</p>
                </button>
              ))}
          </aside>
        )}

        <div className="flex-1 overflow-y-auto px-2 sm:px-6 py-4 sm:py-6">
          {loading ? (
            <div className="py-24 flex flex-col items-center gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-[#E91E8C]" />
              <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                Đang nạp đầy đủ các trang của tác phẩm...
              </p>
            </div>
          ) : mode === "comic" && currentComicGroup ? (
            <div
              className={`mx-auto flex flex-col items-center ${
                seamlessWebtoon ? "space-y-0" : "space-y-6"
              } ${readerWidthMode === "wide" ? "w-full max-w-[1440px]" : "w-full max-w-4xl"}`}
            >
              {currentComicGroup.pages.map((pg, i) => (
                <div
                  key={`${pg.id}_${i}`}
                  id={`studio-reader-sec-${i}`}
                  className={`w-full text-center transition-all ${
                    seamlessWebtoon
                      ? "p-0"
                      : `space-y-2 rounded-2xl p-1.5 ${activeSection === i ? "ring-2 ring-[#E91E8C]/60" : ""}`
                  }`}
                >
                  {!seamlessWebtoon && (
                    <p className="text-xs font-bold" style={{ color: "var(--text-muted)" }}>
                      {describePage(pg, i, currentComicGroup.pages.length)} · {pg.title}
                    </p>
                  )}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pg.composedImageUrl!}
                    width={seamlessWebtoon ? 860 : undefined}
                    height={seamlessWebtoon ? 1680 : undefined}
                    onError={(event) => {
                      event.currentTarget.alt = "Không tải được ảnh trang " + (i+1) + ". Hãy mở lại Chap.";
                      event.currentTarget.classList.add("min-h-24");
                    }}
                    alt={pg.title}
                    loading={i === 0 ? "eager" : "lazy"}
                    className={`mx-auto ${
                      seamlessWebtoon
                        ? "w-full h-auto block"
                        : readerWidthMode === "wide"
                        ? "w-full h-auto rounded-xl shadow-xl"
                        : "max-w-full max-h-[86vh] w-auto object-contain rounded-xl shadow-xl"
                    }`}
                  />
                </div>
              ))}
            </div>
          ) : mode === "novel" && currentNovelChapter ? (
            <article id="studio-reader-sec-0" className="max-w-3xl mx-auto space-y-4 py-2">
              <h4 className="text-lg sm:text-xl font-extrabold text-[#E91E8C]">
                Chương {currentNovelChapter.chapterNumber}: {currentNovelChapter.title}
              </h4>
              <div className="text-base leading-8 whitespace-pre-line">{currentNovelChapter.content}</div>
            </article>
          ) : (
            <div className="py-20 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              Chưa có nội dung hoàn chỉnh để đọc.
            </div>
          )}

          {/* Điều hướng Chap Trước / Chap Sau */}
          {!loading && totalChapters > 1 && (
            <div className="max-w-3xl mx-auto mt-10 pt-6 border-t flex items-center justify-between gap-3" style={{ borderColor: "var(--border-default)" }}>
              <button
                type="button"
                disabled={safeChapterIdx <= 0}
                onClick={() => {
                  setSelectedChapterIdx((i) => Math.max(0, i - 1));
                  setActiveSection(0);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border disabled:opacity-40 cursor-pointer"
                style={{ borderColor: "var(--border-default)" }}
              >
                <ChevronLeft className="w-4 h-4" /> Chap trước
              </button>
              <span className="text-xs font-bold" style={{ color: "var(--text-muted)" }}>
                Chap {safeChapterIdx + 1} / {totalChapters}
              </span>
              <button
                type="button"
                disabled={safeChapterIdx >= totalChapters - 1}
                onClick={() => {
                  setSelectedChapterIdx((i) => Math.min(totalChapters - 1, i + 1));
                  setActiveSection(0);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] text-white hover:bg-[#d1177c] disabled:opacity-40 cursor-pointer"
              >
                Chap tiếp <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
