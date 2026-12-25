"use client";
import { ChapterProductionQueueBar } from "@/components/studio/ChapterProductionQueueBar";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { canvasDraftKey } from "@/lib/studio/canvas-quality";
import { useSession } from "next-auth/react";
import {
  ArrowLeft,
  FolderHeart,
  Sparkles,
  Paintbrush,
  Compass,
  Search,
  Globe,
  Lock,
  Trash2,
  Eye,
  BookOpen,
  Clapperboard,
  Users,
  Feather,
  Loader2,
  LogIn,
  Plus,
  Layers,
} from "lucide-react";
import { toast } from "sonner";
import { projectDetail, summaryPage, projectPicker } from "@/lib/studio/project-list";
import { StudioProjectDTO, ProjectSummary } from "@/components/studio/types";
import {
  STUDIO_WORK_TYPES,
  StudioWorkType,
  getWorkTypeMeta,
  inferProjectWorkType,
} from "@/lib/studio/work-types";
import { classifyProjectScale } from "@/lib/studio/chapter-rules";
import {
  computeFallbackPanelBounds,
  mapPanelsToCanvasBubbles,
  parseStudioPagePayload,
} from "@/lib/studio/page-payload";
import { getArtStyleById } from "@/lib/studio/styles";
import { StudioChapterReaderModal } from "@/components/studio/StudioChapterReaderModal";
import { ProjectChapterManagerModal } from "@/components/studio/ProjectChapterManagerModal";
import { GuideTour } from "@/components/guide/GuideTour";
import { MangaPageResultData, MangaTranslationJobData, TextBubble } from "@/models/mangaStudio";

export function MyWorksView() {
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [workFilter, setWorkFilter] = useState<"all" | StudioWorkType>("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<ProjectSummary | null>(null);
  const [managingProject,setManagingProject]=useState<StudioProjectDTO|null>(null);
  const [sources,setSources]=useState<ProjectSummary[]>([]);
  const [page,setPage]=useState(1);
  const [pages,setPages]=useState(1);
  const [counts,setCounts]=useState<Record<string,number>>({});
  const listing=useRef<AbortController|null>(null);
  const selection=useRef<AbortController|null>(null);
  const deleteTrigger=useRef<HTMLButtonElement|null>(null);
  const [readerState, setReaderState] = useState<{
    mode: "comic" | "novel";
    project: StudioProjectDTO;
  } | null>(null);

  async function select(id:string, action:(p:StudioProjectDTO)=>void, merge=false) {
    selection.current?.abort();
    const ac=selection.current=new AbortController();
    try {
      const project=await projectDetail(id,ac.signal);
      if (merge) setSources((await projectPicker(ac.signal)).projects);
      if (!ac.signal.aborted) action(project);
    } catch {
      if (!ac.signal.aborted) toast.error("Không thể mở tác phẩm. Hãy thử lại.");
    }
  }

  const loadProjects = useCallback(async () => {
    if (!session?.user) return;
    listing.current?.abort();
    const ac=listing.current=new AbortController();
    setLoading(true);
    try {
      const data=await summaryPage(new URLSearchParams({page:String(page),q:query,workType:workFilter}),ac.signal);
      if (ac.signal.aborted) return;
      const last=Math.max(1,data.pagination.totalPages);
      setPages(last);
      setPage(Math.min(page,last));
      setProjects(data.projects);
      setCounts(data.counts);
    } catch {
      if (!ac.signal.aborted) toast.error("Không thể tải danh sách Kho Tác Phẩm.");
    } finally {
      if (!ac.signal.aborted) setLoading(false);
    }
  }, [session?.user,page,query,workFilter]);

  useEffect(() => {
    if (sessionStatus === "authenticated") void loadProjects();
    if (sessionStatus === "unauthenticated") setLoading(false);
    return ()=>{listing.current?.abort();selection.current?.abort()};
  }, [sessionStatus, loadProjects]);

  const filtered=projects;
  const handleTogglePublic = async (proj: ProjectSummary) => {
    setBusyId(proj.id);
    try {
      const res = await fetch(`/api/studio/projects/${proj.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: !proj.isPublic }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setProjects((prev) =>
          prev.map((p) => (p.id === proj.id ? { ...p, isPublic: !proj.isPublic } : p))
        );
        toast.success(
          !proj.isPublic ? "Đã chia sẻ tác phẩm lên Góc Sáng Tạo!" : "Đã chuyển về chế độ riêng tư."
        );
      } else {
        toast.error(data.message || "Không thể thay đổi chế độ chia sẻ lúc này.");
      }
    } catch {
      toast.error("Mất kết nối khi cập nhật trạng thái tác phẩm.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProject = async (proj: ProjectSummary) => {
    setBusyId(proj.id);
    try {
      const res = await fetch(`/api/studio/projects/${proj.id}`, { method: "DELETE" });
      if (res.ok) {
        await loadProjects();
        setConfirmDeleteProject(null);
        toast.success(`Đã xóa tác phẩm "${proj.title}".`);
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.message || "Không thể xóa tác phẩm lúc này.");
      }
    } catch {
      toast.error("Mất kết nối khi xóa tác phẩm. Vui lòng thử lại.");
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    if (!confirmDeleteProject) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmDeleteProject(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {window.removeEventListener("keydown", onKeyDown);deleteTrigger.current?.focus()};
  }, [confirmDeleteProject]);

  const handleEditComicPanelsInCreate = (proj: StudioProjectDTO, pageId?: string) => {
    const isAdapt = proj.workType === "COMIC_ADAPTATION" || Boolean(proj.sourceStoryId);
    const tab = isAdapt ? "adapt-novel" : "prompt-comic";
    try {
      localStorage.setItem(
        isAdapt ? "lumina_studio_active_proj_adapt_v2" : "lumina_studio_active_proj_prompt_v2",
        proj.id
      );
      const targetPageId = pageId || proj.pages?.[0]?.id;
      if (targetPageId) {
        sessionStorage.setItem(
          "lumina_edit_comic_page",
          JSON.stringify({ projectId: proj.id, pageId: targetPageId })
        );
      }
    } catch {
      // ignore
    }
    router.push(`/create?tab=${tab}`);
  };

  const handleOpenComicInEditor = (proj: StudioProjectDTO) => {
    const validPages = proj.pages.filter((pg) => Boolean(pg.composedImageUrl));
    if (validPages.length === 0) {
      try {
        localStorage.setItem("lumina_studio_active_proj_prompt_v2", proj.id);
      } catch {}
      router.push("/create?tab=prompt-comic");
      return;
    }
    const canvasPages: MangaPageResultData[] = validPages.map((pg, idx) => {
      const payload = parseStudioPagePayload(pg.panelsJson);
      const bounds =
        payload.panelBounds && payload.panelBounds.length > 0
          ? payload.panelBounds
          : computeFallbackPanelBounds(payload.panels.length, pg.layoutTemplate);
      const bubbles: TextBubble[] =
        payload.canvasBubbles
          ? payload.canvasBubbles
          : mapPanelsToCanvasBubbles(payload.panels, bounds);
      // Luôn dùng ảnh nền sạch (chưa in bóng thoại) khi mở lại Canvas để không bao giờ bị in đè 2 lớp chữ!
      const cleanBg = payload.rawComposedUrl || pg.composedImageUrl!;

      return {
        id: `comic_saved_${pg.id}`,
        jobId: `job_comic_${proj.id}`,
        studioPageId: pg.id,
        studioPageVersion: pg.updatedAt,
        faceBoxes:payload.panels.flatMap((panel,i)=>{
          const r=bounds[i];
          return !r ? [] : (panel.faces ?? []).map(f=>({
            x:r.xPct+r.wPct*f.xPct/100,y:r.yPct+r.hPct*f.yPct/100,
            width:r.wPct*f.wPct/100,height:r.hPct*f.hPct/100
          }));
        }),
        studioProjectId: proj.id,
        pageIndex: idx,
        originalUrl: cleanBg,
        inpaintedUrl: cleanBg,
        finalUrl: pg.composedImageUrl || null,
        hasPreviousSnapshot: Boolean(payload.previousSnapshot),
        bubbles,
        isDirty: false,
        status: "COMPLETED",
      };
    });

    const jobPayload: MangaTranslationJobData = {
      id: `job_comic_${proj.id}`,
      chapterId: "comic_studio",
      storyId: proj.sourceStoryId || undefined,
      studioProjectId: proj.id,
      status: "COMPLETED",
      totalPages: canvasPages.length,
      donePages: canvasPages.length,
      sourceLang: "vi",
      targetLang: "en",
      pageResults: canvasPages,
    };
    try {
      const raw = JSON.stringify(jobPayload);
      sessionStorage.setItem(canvasDraftKey((session?.user as {id?:string})?.id), raw);
      localStorage.setItem(canvasDraftKey((session?.user as {id?:string})?.id), raw);
      sessionStorage.setItem(canvasDraftKey((session?.user as {id?:string})?.id)+":title", proj.title);
    } catch {
      // ignore
    }
    router.push("/studio");
  };

  const handleAdaptNovelProject = (proj: StudioProjectDTO) => {
    const firstChap = proj.novelChapters?.[0];
    if (!firstChap) return;
    try {
      sessionStorage.setItem(
        "lumina_adapt_novel_payload",
        JSON.stringify({
          title: `${proj.title} — ${firstChap.title}`,
          excerpt: firstChap.content.slice(0, 120_000),
        })
      );
    } catch {
      // ignore
    }
    router.push("/create?tab=adapt-novel");
  };

  return (
    <div
      className="min-h-screen font-sans"
      style={{ backgroundColor: "var(--bg-page)", color: "var(--text-main)" }}
    >
      {/* Top Bar: Kho Tác Phẩm Của Tôi (Phân khu 3) */}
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
                <FolderHeart className="w-4 h-4 text-[#E91E8C]" />
                Kho Tác Phẩm Của Tôi
              </h1>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Lưu trữ & phân loại toàn bộ Truyện Tranh, Truyện Chữ Tự Làm và Bộ Nhân Vật của riêng bạn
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
              <Plus className="w-4 h-4" /> Tạo Tác Phẩm Mới
            </Link>
            <Link
              href="/studio?mode=canvas"
              prefetch={false}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border"
              style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            >
              <Paintbrush className="w-3.5 h-3.5 text-[#E91E8C]" /> Phòng Sửa & Dịch
            </Link>
            <GuideTour goal="publish_work" compact />
            <Link
              href="/showcase"
              prefetch={false}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border"
              style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            >
              <Compass className="w-3.5 h-3.5 text-[#E91E8C]" /> Góc Sáng Tạo
            </Link>
          </div>
        </div>
      </header>
      {session?.user && <ChapterProductionQueueBar refresh={loadProjects} />}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-24 sm:pb-10 space-y-6">
        {sessionStatus === "unauthenticated" ? (
          <div
            className="max-w-md mx-auto p-8 rounded-2xl border text-center space-y-4 mt-8"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
          >
            <FolderHeart className="w-10 h-10 mx-auto text-[#E91E8C]" />
            <h2 className="text-base font-extrabold">Đăng nhập để xem Kho Tác Phẩm của bạn</h2>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Mọi bộ truyện tranh chuyển thể, truyện tranh tự prompt, truyện chữ AI và dàn nhân vật của bạn đều được lưu an toàn tại đây.
            </p>
            <Link
              href="/login?callbackUrl=/my-works"
              style={{ color: "#ffffff" }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] !text-white"
            >
              <LogIn className="w-4 h-4" /> Đăng nhập ngay
            </Link>
          </div>
        ) : (
          <>
            {/* Bộ lọc 4 Dòng Tác Phẩm (cuộn ngang mượt trên điện thoại) + Ô tìm kiếm */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
                <button
                  type="button"
                  onClick={() => {setPage(1); setWorkFilter("all")}}
                  className={`px-3 py-2 sm:py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    workFilter === "all"
                      ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                      : "border-[var(--border-default)]"
                  }`}
                  style={workFilter === "all" ? undefined : { backgroundColor: "var(--bg-card)" }}
                >
                  Tất cả ({counts.all})
                </button>
                {STUDIO_WORK_TYPES.map((wt) => (
                  <button
                    key={wt.id}
                    type="button"
                    onClick={() => {setPage(1);setWorkFilter(wt.id)}}
                    className={`px-3 py-2 sm:py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      workFilter === wt.id
                        ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                        : "border-[var(--border-default)]"
                    }`}
                    style={workFilter === wt.id ? undefined : { backgroundColor: "var(--bg-card)" }}
                  >
                    {wt.shortLabel} ({counts[wt.id]})
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#E91E8C]" />
                <input
                  type="text"
                  value={query}
                  maxLength={200} onChange={(e) => {setPage(1);setQuery(e.target.value)}}
                  placeholder="Tìm theo tên tác phẩm..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl text-xs border focus:outline-none focus:border-[#E91E8C]"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    borderColor: "var(--border-default)",
                    color: "var(--text-main)",
                  }}
                />
              </div>
            </div>

            {loading ? (
              <div className="py-16 flex flex-col items-center gap-3">
                <Loader2 className="w-8 h-8 animate-spin text-[#E91E8C]" />
                <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                  Đang nạp Kho Tác Phẩm của bạn...
                </p>
              </div>
            ) : filtered.length === 0 ? (
              <div
                className="p-12 rounded-2xl border text-center space-y-3"
                style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
              >
                <Sparkles className="w-10 h-10 mx-auto text-[#E91E8C]/60" />
                <h2 className="text-base font-extrabold">Chưa có tác phẩm nào trong mục này</h2>
                <p className="text-xs max-w-md mx-auto" style={{ color: "var(--text-muted)" }}>
                  Vào Xưởng Sáng Tạo để bắt đầu tạo Truyện Tranh từ 1 Prompt, chuyển thể Tiểu thuyết, sáng tác Truyện Chữ AI hoặc đúc Nhân vật riêng.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  <Link
                    href="/create?tab=prompt-comic"
                    style={{ color: "#ffffff" }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] !text-white"
                  >
                    <Clapperboard className="w-3.5 h-3.5" /> Tạo Truyện Tranh
                  </Link>
                  <Link
                    href="/create?tab=novel-writer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border"
                    style={{ backgroundColor: "var(--bg-page)", borderColor: "var(--border-default)" }}
                  >
                    <Feather className="w-3.5 h-3.5 text-[#E91E8C]" /> Viết Truyện Chữ AI
                  </Link>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filtered.map((proj) => {
                  const wt = inferProjectWorkType(proj);
                  const wtMeta = getWorkTypeMeta(wt);
                  const scaleInfo = classifyProjectScale(proj);
                  const st = getArtStyleById(proj.artStyle);
                  const comicImages = proj.rendered ? proj._count.pages : 0;
                  const novelChaps = proj._count.novelChapters;
                  const previewThumb = proj.coverUrl;
                  const isNovel = wt === "NOVEL_ORIGINAL" || (novelChaps > 0 && !comicImages);

                  return (
                    <article
                      key={proj.id}
                      className="rounded-2xl border overflow-hidden flex flex-col transition-shadow hover:shadow-md"
                      style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                    >
                      <div className="relative aspect-[16/10] bg-slate-950 overflow-hidden flex items-center justify-center">
                        {previewThumb ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={previewThumb} alt={proj.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="p-6 text-center space-y-2">
                            {isNovel ? (
                              <Feather className="w-8 h-8 mx-auto text-pink-400" />
                            ) : (
                              <Users className="w-8 h-8 mx-auto text-pink-400" />
                            )}
                            <p className="text-xs font-bold text-slate-300 line-clamp-2">{proj.title}</p>
                          </div>
                        )}
                        <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow ${wtMeta.badgeClass}`}>
                            {wtMeta.shortLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600/90 text-white shadow">
                            {scaleInfo.badge}
                          </span>
                          {!isNovel && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-950/80 text-white">
                              {st.shortLabel}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === proj.id}
                          onClick={e => {deleteTrigger.current=e.currentTarget; setConfirmDeleteProject(proj)}}
                          className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-slate-950/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                          title="Xóa tác phẩm"
                          aria-label={`Xóa tác phẩm ${proj.title}`}
                          data-testid="myworks-delete-project-btn"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="p-4 flex-1 flex flex-col gap-3">
                        <div>
                          <h2 className="text-sm font-extrabold truncate">{proj.title}</h2>
                          <p className="text-[11px] mt-1" style={{ color: "var(--text-muted)" }}>
                            {scaleInfo.detail} • {proj._count.characters} nhân vật • {proj.views || 0} lượt xem
                          </p>
                          {proj.sourceStory && (
                            <Link
                              href={`/novel/${proj.sourceStory.id}`}
                              prefetch={false}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E91E8C] hover:underline mt-1"
                            >
                              <BookOpen className="w-3 h-3" /> Nguồn: {proj.sourceStory.title}
                            </Link>
                          )}
                        </div>

                        <div className="mt-auto pt-2 border-t flex flex-wrap gap-1.5" style={{ borderColor: "var(--border-default)" }}>
                          {comicImages > 0 && (
                            <button
                              type="button"
                              onClick={() => void select(proj.id,project=>setReaderState({ mode: "comic",project }))}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#E91E8C] text-white hover:bg-[#d1177c] cursor-pointer"
                            >
                              <Eye className="w-3 h-3" /> Đọc ({comicImages})
                            </button>
                          )}
                          {novelChaps > 0 && (
                            <button
                              type="button"
                              onClick={() => void select(proj.id,project=>setReaderState({ mode: "novel",project }))}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer"
                            >
                              <BookOpen className="w-3 h-3" /> Đọc chữ ({novelChaps})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void select(proj.id,setManagingProject,true)}
                            data-testid="myworks-manage-chapters-btn"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border hover:border-[#E91E8C] hover:text-[#E91E8C] cursor-pointer"
                            style={{ borderColor: "var(--border-default)" }}
                            title="Quản lý Chap, Tách/Gộp Chap, Gộp bộ truyện cùng loại & Đăng Kho Chính"
                          >
                            <Layers className="w-3 h-3 text-[#E91E8C]" /> Chap &amp; Gộp
                          </button>
                          {proj._count.pages > 0 && (
                            <button
                              type="button"
                              onClick={() => void select(proj.id,handleEditComicPanelsInCreate)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer"
                              style={{ borderColor: "var(--border-default)" }}
                              title="Mở lại Storyboard để vẽ lại riêng từng khung ảnh của các trang đã lưu"
                            >
                              <Clapperboard className="w-3 h-3 text-[#E91E8C]" /> Sửa khung ảnh
                            </button>
                          )}
                          {comicImages > 0 && (
                            <button
                              type="button"
                              onClick={() => void select(proj.id,handleOpenComicInEditor)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer"
                              style={{ borderColor: "var(--border-default)" }}
                            >
                              <Paintbrush className="w-3 h-3 text-[#E91E8C]" /> Sửa &amp; Dịch
                            </button>
                          )}
                          {novelChaps > 0 && (
                            <button
                              type="button"
                              onClick={() => void select(proj.id,handleAdaptNovelProject)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                            >
                              <Clapperboard className="w-3 h-3" /> Vẽ TT
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === proj.id}
                            onClick={() => handleTogglePublic(proj)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              proj.isPublic ? "bg-emerald-600 text-white border-emerald-600" : ""
                            }`}
                            style={proj.isPublic ? undefined : { borderColor: "var(--border-default)" }}
                          >
                            {proj.isPublic ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                            {proj.isPublic ? "Công khai" : "Riêng tư"}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
        {session?.user && pages>1 && <nav aria-label="Trang tác phẩm" className="flex items-center justify-center gap-4">
          <button disabled={page<=1} onClick={()=>setPage(page-1)}>Trang trước</button>
          <span>{page} / {pages}</span>
          <button disabled={page>=pages} onClick={()=>setPage(page+1)}>Trang sau</button>
        </nav>}
      </main>

      {/* [V31-1] Hộp thoại xác nhận trước khi xóa vĩnh viễn tác phẩm */}
      {confirmDeleteProject && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-project-dialog-title"
          data-testid="myworks-delete-confirm-modal"
          onClick={() => setConfirmDeleteProject(null)}
        >
          <div
            className="max-w-md w-full rounded-2xl border p-5 space-y-4 shadow-xl"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 id="delete-project-dialog-title" className="text-base font-extrabold text-red-500">
                Xác nhận xóa vĩnh viễn tác phẩm?
              </h3>
              <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                Bạn sắp xóa bộ{" "}
                <strong style={{ color: "var(--text-main)" }}>
                  &ldquo;{confirmDeleteProject.title}&rdquo;
                </strong>{" "}
                ({confirmDeleteProject._count.pages} trang truyện tranh ·{" "}
                {confirmDeleteProject._count.novelChapters} chương truyện chữ ·{" "}
                {confirmDeleteProject._count.characters} nhân vật). Hành động này không thể hoàn tác.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                autoFocus onClick={() => setConfirmDeleteProject(null)}
                data-testid="myworks-delete-cancel-btn"
                className="px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer"
                style={{ borderColor: "var(--border-default)" }}
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={busyId === confirmDeleteProject.id}
                onClick={() => handleDeleteProject(confirmDeleteProject)}
                data-testid="myworks-delete-confirm-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {busyId === confirmDeleteProject.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Xóa vĩnh viễn
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Quản lý Chap, Tách/Gộp & Đồng bộ Kho Chính */}
      {managingProject && (
        <ProjectChapterManagerModal
          project={managingProject}
          allProjects={sources}
          onClose={() => setManagingProject(null)}
          onUpdated={async()=>{await loadProjects();await select(managingProject.id,setManagingProject,true)}}
          onContinueChapterInCreate={(proj, chapId) => {
            try {
              sessionStorage.setItem(
                "lumina_create_target_chapter",
                JSON.stringify({ projectId: proj.id, chapterId: chapId })
              );
            } catch {}
            setManagingProject(null);
            handleEditComicPanelsInCreate(proj);
          }}
        />
      )}

      {/* Trình Đọc Full Màn Hình Chuẩn Chia Chap & Lồng Tiếng */}
      {readerState && (
        <StudioChapterReaderModal
          title={readerState.project.title}
          mode={readerState.mode}
          pages={readerState.project.pages}
          comicChapters={readerState.project.comicChapters || []}
          novelChapters={readerState.project.novelChapters || []}
          characters={readerState.project.characters}
          onClose={() => setReaderState(null)}
        />
      )}
    </div>
  );
}
