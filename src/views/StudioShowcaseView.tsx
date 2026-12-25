"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Heart,
  Copy,
  BookOpen,
  ArrowLeft,
  Loader2,
  Clapperboard,
  Users,
  Eye,
  FolderHeart,
  Paintbrush,
  Feather,
  RefreshCw,
  Search,
  Share2,
} from "lucide-react";
import { toast } from "sonner";
import { COMIC_ART_STYLES, getArtStyleById } from "@/lib/studio/styles";
import { StudioChapterReaderModal } from "@/components/studio/StudioChapterReaderModal";
import { classifyProjectScale } from "@/lib/studio/chapter-rules";
import {
  STUDIO_WORK_TYPES,
  StudioWorkType,
  getWorkTypeMeta,
  inferProjectWorkType,
} from "@/lib/studio/work-types";

export interface ShowcaseProject {
  id: string;
  title: string;
  description?: string | null;
  workType?: string | null;
  artStyle: string;
  coverUrl?: string | null;
  views?: number;
  likesCount: number;
  isLiked: boolean;
  updatedAt: string;
  user: { id: string; username: string; avatar?: string | null };
  sourceStory?: { id: string; title: string } | null;
  comicChapters?: Array<{
    id: string;
    chapterNumber: number;
    chapterKind: string;
    arcTitle?: string | null;
    readingMode: string;
    title: string;
    thumbnailUrl?: string | null;
    status: string;
  }>;
  _count?: {
    pages?: number;
    comicChapters?: number;
    novelChapters?: number;
    characters?: number;
  };
  characters: Array<{
    id: string;
    name: string;
    alias?: string | null;
    role: string;
    avatarUrl?: string | null;
    catchphrase?: string | null;
    allowRemix: boolean;
  }>;
  pages: Array<{
    id: string;
    chapterId?: string | null;
    chapterNumber?: number;
    pageNumber: number;
    title: string;
    layoutTemplate: string;
    composedImageUrl?: string | null;
    panelsJson?: string | null;
  }>;
  novelChapters?: Array<{
    id: string;
    chapterNumber: number;
    title: string;
    summaryVi?: string | null;
    content: string;
    wordCount: number;
  }>;
}

interface StudioShowcaseViewProps {
  initialProjects?: ShowcaseProject[];
}

export function StudioShowcaseView({ initialProjects }: StudioShowcaseViewProps) {
  const router = useRouter();
  const hasInitial = Array.isArray(initialProjects);
  const [projects, setProjects] = useState<ShowcaseProject[]>(initialProjects || []);
  const [loading, setLoading] = useState(!hasInitial);
  const [loadError, setLoadError] = useState(false);
  const [workType, setWorkType] = useState<"all" | StudioWorkType>("all");
  const [artStyle, setArtStyle] = useState("all");
  const [sort, setSort] = useState<"popular" | "latest">("popular");
  const [searchQuery, setSearchQuery] = useState("");
  const [remixingId, setRemixingId] = useState<string | null>(null);
  const [fullReader, setFullReader] = useState<{
    mode: "comic" | "novel";
    loading: boolean;
    project: ShowcaseProject;
  } | null>(null);

  const openFullReader = useCallback(async (proj: ShowcaseProject, mode: "comic" | "novel") => {
    setFullReader({ mode, loading: true, project: proj });
    fetch(`/api/studio/showcase/${encodeURIComponent(proj.id)}/view`, { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.views === "number") {
          setProjects((prev) => prev.map((item) => (item.id === proj.id ? { ...item, views: d.views } : item)));
        }
      })
      .catch(() => {});

    try {
      const res = await fetch(`/api/studio/showcase/${encodeURIComponent(proj.id)}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.success && data.project) {
        setFullReader((cur) => (cur && cur.project.id === proj.id ? { ...cur, loading: false, project: data.project } : cur));
      } else {
        setFullReader((cur) => (cur ? { ...cur, loading: false } : cur));
      }
    } catch {
      setFullReader((cur) => (cur ? { ...cur, loading: false } : cur));
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const workId = new URLSearchParams(window.location.search).get("work")?.trim();
    if (!workId) return;
    const localHit = projects.find((p) => p.id === workId);
    if (localHit) {
      const isNov = localHit.workType === "NOVEL_ORIGINAL" && (localHit.novelChapters?.length || 0) > 0;
      void openFullReader(localHit, isNov ? "novel" : "comic");
    } else {
      fetch(`/api/studio/showcase/${encodeURIComponent(workId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.success && d.project) {
            const isNov = d.project.workType === "NOVEL_ORIGINAL" && (d.project.novelChapters?.length || 0) > 0;
            setFullReader({ mode: isNov ? "novel" : "comic", loading: false, project: d.project });
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isFirstMountRef = useRef(true);

  const loadShowcase = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 9000);
    try {
      const qs = new URLSearchParams({ sort });
      if (artStyle !== "all") qs.set("artStyle", artStyle);
      if (workType !== "all") qs.set("workType", workType);
      if (searchQuery.trim()) qs.set("q", searchQuery.trim());
      const res = await fetch(`/api/studio/showcase?${qs.toString()}`, { signal: ac.signal });
      const data = await res.json();
      if (res.ok && data.success) {
        setProjects(data.projects || []);
      } else {
        setLoadError(true);
      }
    } catch {
      setLoadError(true);
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }, [artStyle, workType, sort, searchQuery]);

  useEffect(() => {
    if (
      isFirstMountRef.current &&
      hasInitial &&
      workType === "all" &&
      artStyle === "all" &&
      sort === "popular" &&
      !searchQuery.trim()
    ) {
      isFirstMountRef.current = false;
      return;
    }
    isFirstMountRef.current = false;
    const t = setTimeout(() => {
      void loadShowcase();
    }, searchQuery.trim() ? 280 : 0);
    return () => clearTimeout(t);
  }, [loadShowcase, hasInitial, workType, artStyle, sort, searchQuery]);

  const handleLike = async (projectId: string) => {
    const res = await fetch("/api/studio/showcase/like", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId }),
    });
    const data = await res.json();
    if (res.status === 401) {
      toast.error("Vui lòng đăng nhập để thả tim tác phẩm.");
      router.push("/login?callbackUrl=/showcase");
      return;
    }
    if (res.ok && data.success) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? { ...p, isLiked: data.liked, likesCount: data.likesCount }
            : p
        )
      );
    }
  };

  const handleRemixCharacter = async (charId: string) => {
    setRemixingId(charId);
    try {
      const res = await fetch("/api/studio/showcase/remix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId: charId }),
      });
      const data = await res.json();
      if (res.status === 401) {
        toast.error("Vui lòng đăng nhập để mượn nhân vật về Xưởng.");
        router.push("/login?callbackUrl=/showcase");
        return;
      }
      if (res.ok && data.success) {
        toast.success(data.message || "Đã đưa nhân vật vào Xưởng Sáng Tạo của bạn!");
        router.push("/create?tab=characters");
      } else {
        toast.error(data.message || "Không thể remix nhân vật.");
      }
    } finally {
      setRemixingId(null);
    }
  };

  return (
    <div
      className="min-h-screen font-sans"
      style={{ backgroundColor: "var(--bg-page)", color: "var(--text-main)" }}
    >
      {/* Top Bar */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              prefetch={false}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-default)",
                color: "var(--text-muted)",
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Trang chủ
            </Link>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#E91E8C]" />
                Góc Sáng Tạo Cộng Đồng Lumina
              </h1>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Truyện tranh chuyển thể, truyện tranh tự sáng tác, truyện chữ AI & dàn nhân vật của độc giả
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/create"
              prefetch={false}
              style={{ color: "#ffffff" }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] !text-white shadow-sm"
            >
              <Clapperboard className="w-4 h-4" /> Xưởng Tạo Mới
            </Link>
            <Link
              href="/my-works"
              prefetch={false}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border"
              style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            >
              <FolderHeart className="w-3.5 h-3.5 text-[#E91E8C]" /> Kho của tôi
            </Link>
            <Link
              href="/studio?mode=canvas"
              prefetch={false}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border"
              style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            >
              <Paintbrush className="w-3.5 h-3.5 text-[#E91E8C]" /> Sửa & Dịch
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-24 sm:pb-10 space-y-5">
        {/* Phân loại 4 dòng tác phẩm (cuộn ngang mượt trên điện thoại) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
            <button
              type="button"
              onClick={() => setWorkType("all")}
              className={`px-3.5 py-2 sm:py-1.5 rounded-full text-xs font-extrabold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                workType === "all"
                  ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                  : "border-[var(--border-default)]"
              }`}
              style={workType === "all" ? undefined : { backgroundColor: "var(--bg-card)", color: "var(--text-main)" }}
            >
              Tất cả tác phẩm
            </button>
            {STUDIO_WORK_TYPES.map((wt) => (
              <button
                key={wt.id}
                type="button"
                onClick={() => setWorkType(wt.id)}
                className={`px-3.5 py-2 sm:py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  workType === wt.id
                    ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                    : "border-[var(--border-default)]"
                }`}
                style={workType === wt.id ? undefined : { backgroundColor: "var(--bg-card)", color: "var(--text-main)" }}
              >
                {wt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#E91E8C]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tác phẩm cộng đồng..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl text-xs border focus:outline-none focus:border-[#E91E8C]"
                style={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-default)",
                  color: "var(--text-main)",
                }}
              />
            </div>

            <div
              className="flex p-1 rounded-xl border"
              style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            >
            {(
              [
                { id: "popular", label: "Yêu thích nhất" },
                { id: "latest", label: "Mới nhất" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSort(opt.id)}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  sort === opt.id ? "bg-[#E91E8C] text-white" : ""
                }`}
                style={sort === opt.id ? undefined : { color: "var(--text-muted)" }}
              >
                {opt.label}
              </button>
            ))}
            </div>
          </div>
        </div>

        {/* Lọc phong cách vẽ (chỉ hiện khi không lọc riêng Truyện Chữ) */}
        {workType !== "NOVEL_ORIGINAL" && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
            <button
              type="button"
              onClick={() => setArtStyle("all")}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                artStyle === "all"
                  ? "bg-pink-600/15 text-[#E91E8C] border-[#E91E8C]"
                  : "border-[var(--border-default)]"
              }`}
              style={artStyle === "all" ? undefined : { backgroundColor: "var(--bg-card)", color: "var(--text-muted)" }}
            >
              Mọi phong cách
            </button>
            {COMIC_ART_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setArtStyle(st.id)}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  artStyle === st.id
                    ? "bg-pink-600/15 text-[#E91E8C] border-[#E91E8C]"
                    : "border-[var(--border-default)]"
                }`}
                style={artStyle === st.id ? undefined : { backgroundColor: "var(--bg-card)", color: "var(--text-muted)" }}
              >
                {st.shortLabel}
              </button>
            ))}
          </div>
        )}

        {/* Grid Showcase */}
        {loading ? (
          <div className="py-20 flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#E91E8C]" />
            <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              Đang lọc thư viện sáng tạo cộng đồng...
            </p>
          </div>
        ) : loadError ? (
          <div
            className="p-10 rounded-2xl border text-center space-y-3"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
          >
            <p className="text-sm font-bold">Kết nối tới thư viện đang bận</p>
            <button
              type="button"
              onClick={loadShowcase}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#E91E8C] text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Thử tải lại
            </button>
          </div>
        ) : projects.length === 0 ? (
          <div
            className="p-12 rounded-2xl border text-center space-y-3"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
          >
            <Users className="w-10 h-10 mx-auto text-[#E91E8C]/60" />
            <h2 className="text-base font-extrabold">Chưa có tác phẩm công khai nào trong phân loại này</h2>
            <p className="text-xs max-w-md mx-auto" style={{ color: "var(--text-muted)" }}>
              Hãy vào Xưởng Sáng Tạo để tạo Truyện Tranh, Truyện Chữ AI hoặc Nhân vật rồi bật chế độ &quot;Chia sẻ cộng đồng&quot;!
            </p>
            <div className="pt-2">
              <Link
                href="/create"
                prefetch={false}
                style={{ color: "#ffffff" }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] !text-white"
              >
                <Sparkles className="w-4 h-4" /> Bắt đầu sáng tạo ngay
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {projects.map((proj) => {
              const wt = inferProjectWorkType(proj);
              const wtMeta = getWorkTypeMeta(wt);
              const scaleInfo = classifyProjectScale(proj);
              const st = getArtStyleById(proj.artStyle);
              const firstPage = proj.pages.find((pg) => pg.composedImageUrl);
              const novelChaps = proj.novelChapters || [];
              const isNovel = wt === "NOVEL_ORIGINAL" || (novelChaps.length > 0 && !firstPage);
              const totalRealPages = proj._count?.pages ?? proj.pages.filter((pg) => pg.composedImageUrl).length;
              const totalRealNovelChaps = proj._count?.novelChapters ?? novelChaps.length;

              return (
                <article
                  key={proj.id}
                  className="rounded-2xl border overflow-hidden flex flex-col transition-shadow hover:shadow-lg"
                  style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                >
                  {/* Cover */}
                  <div className="relative aspect-[16/10] bg-slate-950 overflow-hidden flex items-center justify-center">
                    {proj.coverUrl || firstPage?.composedImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={proj.coverUrl || firstPage?.composedImageUrl || ""}
                        alt={proj.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="p-6 text-center space-y-2">
                        <Feather className="w-8 h-8 mx-auto text-pink-400" />
                        <p className="text-xs font-bold text-slate-300 line-clamp-2">{proj.title}</p>
                      </div>
                    )}
                    <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow ${wtMeta.badgeClass}`}>
                        {wtMeta.shortLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600/90 text-white shadow">
                        {scaleInfo.badge}
                      </span>
                      {!isNovel && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-950/80 text-white backdrop-blur-sm">
                          {st.shortLabel}
                        </span>
                      )}
                    </div>
                    {firstPage?.composedImageUrl ? (
                      <button
                        type="button"
                        onClick={() => openFullReader(proj, "comic")}
                        className="absolute bottom-3 right-3 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#E91E8C] text-white shadow cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> Đọc ({totalRealPages} trang)
                      </button>
                    ) : novelChaps.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => openFullReader(proj, "novel")}
                        className="absolute bottom-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-600 text-white shadow cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" /> Đọc truyện chữ ({totalRealNovelChaps})
                      </button>
                    ) : null}
                  </div>

                  {/* Body */}
                  <div className="p-4 flex-1 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-extrabold truncate">{proj.title}</h2>
                        <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                          Tác giả: <strong style={{ color: "var(--text-main)" }}>{proj.user.username}</strong> • {(proj.views || 0).toLocaleString("vi-VN")} lượt xem
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const shareUrl = `${window.location.origin}/showcase?work=${encodeURIComponent(proj.id)}`;
                              await navigator.clipboard.writeText(shareUrl);
                              toast.success("Đã sao chép liên kết chia sẻ tác phẩm!");
                            } catch {
                              toast.error("Không thể sao chép liên kết.");
                            }
                          }}
                          className="p-1.5 rounded-full border hover:border-[#E91E8C] hover:text-[#E91E8C] cursor-pointer"
                          style={{ borderColor: "var(--border-default)" }}
                          title="Sao chép liên kết tác phẩm"
                          aria-label={`Chia sẻ ${proj.title}`}
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLike(proj.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border transition-colors cursor-pointer shrink-0 ${
                            proj.isLiked
                              ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                              : "border-[var(--border-default)]"
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${proj.isLiked ? "fill-white" : "text-[#E91E8C]"}`} />
                          {proj.likesCount}
                        </button>
                      </div>
                    </div>

                    {proj.sourceStory && (
                      <Link
                        href={`/novel/${proj.sourceStory.id}`}
                        prefetch={false}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E91E8C] hover:underline"
                      >
                        <BookOpen className="w-3.5 h-3.5" /> Chuyển thể từ: {proj.sourceStory.title}
                      </Link>
                    )}

                    {novelChaps.length > 0 && novelChaps[0].summaryVi && (
                      <p className="text-xs line-clamp-2 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                        {novelChaps[0].summaryVi}
                      </p>
                    )}

                    {/* Dàn nhân vật & Nút Remix */}
                    {proj.characters.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                          Dàn Nhân Vật ({proj.characters.length})
                        </span>
                        <div className="space-y-1.5">
                          {proj.characters.slice(0, 3).map((ch) => (
                            <div
                              key={ch.id}
                              className="flex items-center justify-between gap-2 p-1.5 rounded-xl border"
                              style={{ borderColor: "var(--border-default)" }}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-8 h-8 rounded-lg overflow-hidden bg-slate-900 shrink-0">
                                  {ch.avatarUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={ch.avatarUrl} alt={ch.name} className="w-full h-full object-cover" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold truncate">{ch.name}</p>
                                  {ch.alias && (
                                    <p className="text-[10px] text-[#E91E8C] truncate">{ch.alias}</p>
                                  )}
                                </div>
                              </div>
                              {ch.allowRemix && (
                                <button
                                  type="button"
                                  disabled={remixingId === ch.id}
                                  onClick={() => handleRemixCharacter(ch.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-[#E91E8C]/15 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white transition-colors cursor-pointer shrink-0"
                                  title="Đưa nhân vật này vào Xưởng Sáng Tạo của bạn"
                                >
                                  {remixingId === ch.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  Remix
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {fullReader && (
        <StudioChapterReaderModal
          title={fullReader.project.title}
          mode={fullReader.mode}
          loading={fullReader.loading}
          pages={fullReader.project.pages}
          comicChapters={fullReader.project.comicChapters || []}
          novelChapters={fullReader.project.novelChapters || []}
          characters={fullReader.project.characters}
          onClose={() => setFullReader(null)}
        />
      )}
    </div>
  );
}
