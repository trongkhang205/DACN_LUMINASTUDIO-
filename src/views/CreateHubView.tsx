"use client";
import { ChapterProductionQueueBar } from "@/components/studio/ChapterProductionQueueBar";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { hasUnsavedPages } from "@/lib/studio/editor-chapter";
import { canvasDraftKey } from "@/lib/studio/canvas-quality";
import { useSession } from "next-auth/react";
import {
  ArrowLeft,
  Sparkles,
  Zap,
  BookOpen,
  Feather,
  UserPlus,
  Paintbrush,
  FolderHeart,
  Compass,
  LogIn,
  Loader2,
} from "lucide-react";
import { CharacterForgePanel } from "@/components/studio/CharacterForgePanel";
import { NovelToComicPanel } from "@/components/studio/NovelToComicPanel";
import { NovelWriterPanel } from "@/components/studio/NovelWriterPanel";
import { HelpHint } from "@/components/guide/HelpHint";
import { GuideTour } from "@/components/guide/GuideTour";
import { projectDetail, projectPicker } from "@/lib/studio/project-list";
import { toast } from "sonner";
import { StudioProjectDTO, ImageGenCapabilitiesDTO, ProjectSummary } from "@/components/studio/types";
import { MangaPageResultData, MangaTranslationJobData } from "@/models/mangaStudio";

type CreateTab = "prompt-comic" | "adapt-novel" | "novel-writer" | "characters";

const ACTIVE_PROJ_KEYS: Record<CreateTab, string> = {
  "prompt-comic": "lumina_studio_active_proj_prompt_v2",
  "adapt-novel": "lumina_studio_active_proj_adapt_v2",
  "novel-writer": "lumina_studio_active_proj_novel_v2",
  characters: "lumina_studio_active_proj_char_v2",
};

export function CreateHubView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, status: sessionStatus } = useSession();

  const tabParam = searchParams.get("tab");
  const initialStoryId = searchParams.get("storyId");
  const initialChapterId = searchParams.get("chapterId");

  const [tab, setTab] = useState<CreateTab>(
    tabParam === "novel-writer" || tabParam === "ai-novel"
      ? "novel-writer"
      : tabParam === "characters"
      ? "characters"
      : tabParam === "adapt-novel" || tabParam === "novel-to-comic" || initialStoryId || initialChapterId
      ? "adapt-novel"
      : "prompt-comic"
  );

  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [detail,setDetail]=useState<StudioProjectDTO|null>(null);
  const [failedId,setFailedId]=useState("");
  const listing=useRef<AbortController|null>(null);
  const [activeByTab, setActiveByTab] = useState<Record<CreateTab, string | null>>({
    "prompt-comic": null,
    "adapt-novel": null,
    "novel-writer": null,
    characters: null,
  });
  const [capabilities, setCapabilities] = useState<ImageGenCapabilitiesDTO | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [hasLoadedProjectsOnce, setHasLoadedProjectsOnce] = useState(false);
  const [externalExcerptPayload, setExternalExcerptPayload] = useState<{
    title: string;
    excerpt: string;
    nonce: number;
  } | null>(null);

  const lastComicTabRef = useRef<"prompt-comic" | "adapt-novel">(
    tab === "adapt-novel" ? "adapt-novel" : "prompt-comic"
  );

  const handleSwitchTab = useCallback((next: CreateTab) => {
    if (next === "prompt-comic" || next === "adapt-novel") {
      lastComicTabRef.current = next;
    }
    if (next === "characters") {
      const fromId = activeByTab[lastComicTabRef.current];
      if (fromId) {
        setActiveByTab((prev) => ({ ...prev, characters: fromId }));
        try {
          localStorage.setItem(ACTIVE_PROJ_KEYS.characters, fromId);
        } catch {
          // ignore
        }
      }
    }
    setTab(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore
    }
  }, [activeByTab]);

  const handleSelectProjectForTab = useCallback((targetTab: CreateTab, projectId: string) => {
    setActiveByTab((prev) => ({ ...prev, [targetTab]: projectId }));
    try {
      localStorage.setItem(ACTIVE_PROJ_KEYS[targetTab], projectId);
    } catch {
      // ignore
    }
  }, []);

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

  // Nạp văn bản chuyển thể nếu vừa bấm "Chuyển thể sang Truyện Tranh" từ Kho của tôi
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("lumina_adapt_novel_payload");
      if (raw) {
        const parsed = JSON.parse(raw) as { title?: string; excerpt?: string };
        sessionStorage.removeItem("lumina_adapt_novel_payload");
        if (parsed.excerpt) {
          setExternalExcerptPayload({
            title: parsed.title || "Chuyển thể từ Truyện Chữ Tự Làm",
            excerpt: parsed.excerpt,
            nonce: Date.now(),
          });
          setTab("adapt-novel");
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchProjects = useCallback(async () => {
    if (!session?.user) return;
    listing.current?.abort();
    const ac=listing.current=new AbortController();
    setLoadingProjects(true);
    try {
      const data=await projectPicker(ac.signal,true);
      if (!ac.signal.aborted) {
        const list=data.projects;
        setProjects(list);
        setCapabilities(data.capabilities || null);

        // [V34-B03] Ưu tiên projectId từ /my-works ("Sửa khung ảnh") nếu có trong sessionStorage
        let pendingEditProjectId: string | null = null;
        try {
          const editRaw = sessionStorage.getItem("lumina_edit_comic_page");
          if (editRaw) {
            const parsedEdit = JSON.parse(editRaw) as { projectId?: string };
            if (parsedEdit?.projectId && list.some((p) => p.id === parsedEdit.projectId)) {
              pendingEditProjectId = parsedEdit.projectId;
            }
          }
        } catch {
          // ignore
        }

        const pickDefault = (
          targetTab: CreateTab,
          prevId: string | null,
          predicate: (p: ProjectSummary) => boolean
        ): string | null => {
          const matching = list.filter(predicate);
          if (pendingEditProjectId && matching.some((p) => p.id === pendingEditProjectId)) {
            return pendingEditProjectId;
          }
          if (prevId && matching.some((p) => p.id === prevId)) return prevId;
          try {
            const saved = localStorage.getItem(ACTIVE_PROJ_KEYS[targetTab]);
            if (saved && matching.some((p) => p.id === saved)) return saved;
          } catch {
            // ignore
          }
          return matching[0]?.id || null;
        };

        setActiveByTab((prev) => ({
          "prompt-comic": pickDefault(
            "prompt-comic",
            prev["prompt-comic"],
            (p) =>
              p.workType === "COMIC_ORIGINAL" ||
              p.workType === "CHARACTER_PACK" ||
              (!p.workType && !p.sourceStoryId && (p._count.novelChapters) === 0)
          ),
          "adapt-novel": pickDefault(
            "adapt-novel",
            prev["adapt-novel"],
            (p) => p.workType === "COMIC_ADAPTATION" || Boolean(p.sourceStoryId)
          ),
          "novel-writer": pickDefault(
            "novel-writer",
            prev["novel-writer"],
            (p) => p.workType === "NOVEL_ORIGINAL" || (p._count.novelChapters) > 0
          ),
          characters: pickDefault(
            "characters",
            prev.characters,
            (p) => p.workType === "CHARACTER_PACK" || p._count.characters > 0
          ),
        }));
      }
    } catch {
      if(!ac.signal.aborted)toast.error("Không tải được danh sách tác phẩm.");
    } finally {
      if(!ac.signal.aborted){setLoadingProjects(false);setHasLoadedProjectsOnce(true)}
    }
  }, [session?.user]);

  useEffect(() => {
    if (sessionStatus === "authenticated") {
      fetchProjects();
    }
    return ()=>listing.current?.abort();
  }, [sessionStatus, fetchProjects]);

  const detailAbort = useRef<AbortController | null>(null);
  const selectedId=activeByTab[tab] || (tab==="characters" ? projects[0]?.id : null);
  useEffect(()=>{
    if (!selectedId || sessionStatus!=="authenticated") {setDetail(null);return}
    detailAbort.current?.abort();
    const ac=detailAbort.current=new AbortController();
    setFailedId("");
    projectDetail(selectedId,ac.signal).then(project=>{
      if (!ac.signal.aborted) setDetail(project);
    }).catch(()=>{if(!ac.signal.aborted)setFailedId(selectedId)});
    return ()=>ac.abort();
  },[selectedId,projects,sessionStatus]);

  const refreshActiveProjectOnly = useCallback(async (changedProjectIds?: string[]) => {
    if (!selectedId || sessionStatus !== "authenticated") return;
    if (changedProjectIds && changedProjectIds.length > 0 && !changedProjectIds.includes(selectedId)) {
      return;
    }
    detailAbort.current?.abort();
    const ac = (detailAbort.current = new AbortController());
    try {
      const fresh = await projectDetail(selectedId, ac.signal);
      if (!ac.signal.aborted) setDetail(fresh);
    } catch {
      // ignore transient poll refresh errors
    }
  }, [selectedId, sessionStatus]);
  const active=detail?.id===selectedId ? detail : null;
  const activePromptProject=tab==="prompt-comic"?active:null;
  const activeAdaptProject=tab==="adapt-novel"?active:null;
  const activeNovelProject=tab==="novel-writer"?active:null;
  const activeCharProject=tab==="characters"?active:null;

  const isDark = theme === "dark";

  // Đẩy trang truyện tranh sang Phân khu 2 (/studio) để chỉnh sửa & dịch bóng thoại
  const handleOpenInCanvasEditor = (pages: MangaPageResultData[], title: string) => {
    const firstProjId = pages[0]?.studioProjectId;
    const jobPayload: MangaTranslationJobData = {
      id: firstProjId ? `job_comic_${firstProjId}` : `job_comic_${Date.now()}`,
      chapterId: "comic_studio",
      studioProjectId: firstProjId,
      status: "COMPLETED",
      totalPages: pages.length,
      donePages: pages.length,
      sourceLang: "vi",
      targetLang: "en",
      pageResults: pages,
    };
    try {
      const key=canvasDraftKey((session?.user as {id?:string})?.id);
      const draft=sessionStorage.getItem(key) || localStorage.getItem(key);
      if(draft && hasUnsavedPages(JSON.parse(draft)) && !window.confirm("Bàn biên tập có trang chưa lưu. Thay bản nháp bằng trang vừa ghép? Nếu hủy, trang vừa lưu vẫn nằm trong Kho.")) return;
      const serialized = JSON.stringify(jobPayload);
      sessionStorage.setItem(key, serialized);
      try {
        localStorage.setItem(key, serialized);
        sessionStorage.setItem(key+":title", title);
      } catch { toast.info("Đã mở trong tab này. Trình duyệt không đủ chỗ lưu bản nháp dài hạn."); }
    } catch {
      toast.error("Không mở được bản nháp. Hãy mở trang đã lưu từ Kho của tôi.");
      return;
    }
    router.push("/studio");
  };

  const handleAdaptChapterToComic = (title: string, excerpt: string) => {
    setExternalExcerptPayload({ title, excerpt, nonce: Date.now() });
    handleSwitchTab("adapt-novel");
  };

  const TAB_ITEMS = [
    { id: "prompt-comic" as const, label: "TT từ 1 Prompt", mobileLabel: "1-Prompt", icon: Zap },
    { id: "adapt-novel" as const, label: "Tiểu thuyết → TT", mobileLabel: "Chuyển thể", icon: BookOpen },
    { id: "novel-writer" as const, label: "Truyện Chữ AI", mobileLabel: "Truyện Chữ", icon: Feather },
    { id: "characters" as const, label: "Đúc Nhân Vật", mobileLabel: "Nhân Vật OC", icon: UserPlus },
  ];

  return (
    <div
      className="flex flex-col h-[100dvh] overflow-hidden font-sans"
      style={{ backgroundColor: "var(--bg-page)", color: "var(--text-main)" }}
    >
      {/* Top Bar: Xưởng Sáng Tạo (Phân khu 1 — Chuyên TẠO mới, chuẩn cả Desktop lẫn Mobile) */}
      <header
        className="border-b shrink-0 z-40"
        style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-default)" }}
      >
        <div className="h-[52px] px-3 sm:px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/"
              prefetch={false}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
                isDark
                  ? "bg-slate-800/70 border-slate-700 text-slate-300 hover:text-pink-400"
                  : "bg-white border-pink-200 text-[#6B2D50] hover:text-[#E91E8C]"
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Trang chủ</span>
            </Link>

            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-4 h-4 text-[#E91E8C] shrink-0" />
              <span className={`text-xs sm:text-sm font-extrabold truncate ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                Xưởng Sáng Tạo
              </span>
              <HelpHint
                title="Chọn đúng xưởng & giữ bản nháp"
                whatItDoes="Giúp bạn tạo truyện tranh từ 1 câu prompt, chuyển tiểu thuyết thành truyện tranh, viết tiểu thuyết hoặc khóa nhân vật."
                whenToUse="Dùng khi mới bắt đầu dự án hoặc muốn chuyển giữa chế độ Cơ bản và Nâng cao."
                impact="Mở hướng dẫn ở tab mới nên không làm mất bản nháp và không tiêu tốn GPU."
                articleSlug="truyen-tranh"
                isDark={isDark}
                align="left"
                testId="create-hub-help"
              />
            </div>
          </div>

          {/* 4 Công cụ Sáng Tạo trên Desktop (lg+) */}
          <div
            role="tablist"
            aria-label="Chọn hình thức sáng tạo"
            className={`hidden lg:flex items-center gap-1 p-1 rounded-xl border ${
              isDark ? "bg-slate-950 border-slate-800" : "bg-[#FDF2F8] border-pink-200"
            }`}
          >
            {TAB_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => handleSwitchTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-[#E91E8C] text-white shadow-xs"
                      : isDark
                      ? "text-slate-300 hover:text-white"
                      : "text-[#6B2D50] hover:text-[#1A0A14]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Liên kết nhanh sang 2 phân khu còn lại */}
          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              href="/studio"
              prefetch={false}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-slate-200 hover:border-pink-500"
                  : "bg-white border-pink-200 text-[#6B2D50] hover:text-[#E91E8C]"
              }`}
              title="Mở Phòng Biên Tập & Dịch Truyện Tranh (Canvas)"
            >
              <Paintbrush className="w-3.5 h-3.5 text-[#E91E8C]" />
              <span className="hidden sm:inline">Biên tập</span>
            </Link>
            <Link
              href="/my-works"
              prefetch={false}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-pink-300 hover:border-pink-500"
                  : "bg-white border-pink-200 text-[#E91E8C] hover:bg-pink-50"
              }`}
            >
              <FolderHeart className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Kho của tôi</span>
            </Link>
            <GuideTour
              goal={
                tab === "novel-writer"
                  ? "write_novel"
                  : tab === "characters"
                  ? "lock_characters"
                  : "create_comic"
              }
              isDark={isDark}
              compact
            />
            <a
              href="/guide"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="create-hub-guide-link"
              className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-slate-300 hover:border-pink-500"
                  : "bg-white border-pink-200 text-[#6B2D50] hover:text-[#E91E8C]"
              }`}
              title="Mở Trung tâm Lumina Guide ở tab mới (giữ nguyên bản nháp)"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#E91E8C]" />
              <span className="hidden xl:inline">Hướng dẫn</span>
            </a>
            <Link
              href="/showcase"
              prefetch={false}
              className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-slate-300 hover:border-pink-500"
                  : "bg-white border-pink-200 text-[#6B2D50] hover:text-[#E91E8C]"
              }`}
            >
              <Compass className="w-3.5 h-3.5 text-[#E91E8C]" />
              <span className="hidden xl:inline">Cộng đồng</span>
            </Link>
          </div>
        </div>

        {/* Thanh 4 Xưởng cuộn ngang chuẩn Mobile/Tablet (< lg) — luôn hiện rõ cả icon + chữ! */}
        <div
          role="tablist"
          aria-label="Chọn xưởng sáng tạo trên điện thoại"
          className="lg:hidden flex items-center gap-1.5 px-3 pb-2 overflow-x-auto"
        >
          {TAB_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => handleSwitchTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-bold border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-xs"
                    : isDark
                    ? "bg-slate-900 border-slate-800 text-slate-300"
                    : "bg-[#FDF2F8] border-pink-200 text-[#6B2D50]"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </header>
      {session?.user && <ChapterProductionQueueBar refresh={refreshActiveProjectOnly} />}

      {/* Body: Giữ sống độc lập từng xưởng (không unmount, không trộn lẫn dự án/nhân vật giữa các xưởng!) */}
      {session?.user && selectedId && failedId===selectedId ? (
        <button className="p-4" onClick={()=>void fetchProjects()}>Chưa mở được tác phẩm. Thử lại</button>
      ) : sessionStatus === "loading" || (loadingProjects && !hasLoadedProjectsOnce) || (session?.user && selectedId && !active) ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#E91E8C]" />
            <p className={`text-xs font-semibold ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
              Đang mở Xưởng Sáng Tạo Lumina...
            </p>
          </div>
        </div>
      ) : !session?.user ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div
            className={`max-w-md w-full p-6 rounded-2xl border text-center space-y-4 ${
              isDark ? "bg-slate-900 border-slate-800" : "bg-white border-pink-100 shadow-lg"
            }`}
          >
            <div className="w-12 h-12 rounded-2xl bg-[#E91E8C]/15 text-[#E91E8C] flex items-center justify-center mx-auto">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className={`text-lg font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                Đăng nhập để vào Xưởng Sáng Tạo
              </h1>
              <p className={`text-xs leading-relaxed ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                Sáng tác Truyện Tranh từ 1 câu Prompt, chuyển thể Tiểu thuyết nhiều trang, viết Truyện Chữ AI bằng model lumina-story:4b và lưu gọn trong Kho Tác Phẩm của riêng bạn.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
              <Link
                href="/login?callbackUrl=/create"
                style={{ color: "#ffffff" }}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] !text-white shadow-sm"
              >
                <LogIn className="w-4 h-4" /> Đăng nhập ngay
              </Link>
              <Link
                href="/showcase"
                prefetch={false}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border ${
                  isDark
                    ? "bg-slate-800 border-slate-700 text-slate-200"
                    : "bg-[#FDF2F8] border-pink-200 text-[#6B2D50]"
                }`}
              >
                <Compass className="w-4 h-4 text-[#E91E8C]" /> Xem Cộng Đồng
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Xưởng 1: Truyện Tranh từ 1 Prompt (dự án & nhân vật tách biệt hoàn toàn) */}
          <div className={tab === "prompt-comic" ? "flex-1 min-h-0 flex overflow-hidden" : "hidden"}>
            <NovelToComicPanel
              isDark={isDark}
              workspaceMode="one_prompt"
              projects={projects}
              activeProject={activePromptProject}
              capabilities={capabilities}
              preferredSourceMode="one_prompt"
              onProjectsChanged={fetchProjects}
              onSelectProject={(pid) => handleSelectProjectForTab("prompt-comic", pid)}
              onOpenInCanvas={handleOpenInCanvasEditor}
            />
          </div>

          {/* Xưởng 2: Chuyển Thể Tiểu Thuyết → Truyện Tranh (nhiều trang trọn chương, dự án & nhân vật riêng) */}
          <div className={tab === "adapt-novel" ? "flex-1 min-h-0 flex overflow-hidden" : "hidden"}>
            <NovelToComicPanel
              isDark={isDark}
              workspaceMode="adapt"
              projects={projects}
              activeProject={activeAdaptProject}
              capabilities={capabilities}
              initialStoryId={initialStoryId}
              initialChapterId={initialChapterId}
              preferredSourceMode="web"
              externalExcerptPayload={externalExcerptPayload}
              onProjectsChanged={fetchProjects}
              onSelectProject={(pid) => handleSelectProjectForTab("adapt-novel", pid)}
              onOpenInCanvas={handleOpenInCanvasEditor}
            />
          </div>

          {/* Xưởng 3: Truyện Chữ Tự Làm AI */}
          <div className={tab === "novel-writer" ? "flex-1 min-h-0 flex overflow-hidden" : "hidden"}>
            <NovelWriterPanel
              isDark={isDark}
              projects={projects}
              activeProject={activeNovelProject}
              onSelectProject={(pid) => handleSelectProjectForTab("novel-writer", pid)}
              onProjectsChanged={fetchProjects}
              onAdaptChapterToComic={handleAdaptChapterToComic}
            />
          </div>

          {/* Xưởng 4: Thư Viện Đúc Nhân Vật OC */}
          <div className={tab === "characters" ? "flex-1 min-h-0 flex overflow-hidden" : "hidden"}>
            <CharacterForgePanel
              isDark={isDark}
              projects={projects}
              activeProject={activeCharProject}
              capabilities={capabilities}
              onSelectProject={(pid) => handleSelectProjectForTab("characters", pid)}
              onProjectsChanged={fetchProjects}
              onGoToNovelToComic={() => {
                const returnTab = lastComicTabRef.current;
                if (activeCharProject?.id) {
                  handleSelectProjectForTab(returnTab, activeCharProject.id);
                }
                handleSwitchTab(returnTab);
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
