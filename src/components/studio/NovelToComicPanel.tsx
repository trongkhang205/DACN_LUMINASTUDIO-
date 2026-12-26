"use client";

import type { PageLayoutTemplate } from "@/lib/studio/layout-geometry";
import { useSession } from "next-auth/react";
import React, { useState, useEffect, useRef } from "react";
import {
  BookOpen,
  FileText,
  Sparkles,
  Loader2,
  RefreshCw,
  Wand2,
  UserPlus,
  LayoutGrid,
  Download,
  Paintbrush,
  CheckCircle2,
  SlidersHorizontal,
  Cpu,
  Zap,
  ArrowRight,
  ScanFace,
  History,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import {
  COMIC_ART_STYLES,
  COMIC_LAYOUT_OPTIONS,
  ONE_PROMPT_COMIC_IDEAS,
  detectExplicitScriptPages,
  getArtStyleById,
  matchCastCharactersForPanel,
} from "@/lib/studio/styles";
import {
  StudioProjectDTO,
  ComicPanelDraft,
  ImageGenCapabilitiesDTO,
} from "@/components/studio/types";
import { WorkspaceProjectCastBar } from "@/components/studio/WorkspaceProjectCastBar";
import { ChapterBeatReviewPanel } from "./ChapterBeatReviewPanel";
import { ProductionModeSelector, type StudioProductionMode } from "./ProductionModeSelector";
import { CreationSummary } from "./CreationSummary";
import {
  DEFAULT_SHARED_SEED,
  loadStudioExperienceMode,
  resetAdvancedScope,
  saveStudioExperienceMode,
  type AdvancedResetScope,
  type BasicWizardStepId,
  type SharedCreationState,
  type StudioExperienceMode,
} from "@/lib/studio/creation-mode";
import { ArcPlannerPanel } from "@/components/studio/ArcPlannerPanel";
import {
  computeFallbackPanelBounds,
  mapPanelsToCanvasBubbles,
  parseStudioPagePayload,
} from "@/lib/studio/page-payload";
import {
  ClientOffloadCapabilities,
  probeClientOffloadCapabilities,
} from "@/lib/studio/client-capabilities";
import { composeComicPageClientSide } from "@/lib/studio/client-page-composer";
import { MangaPageResultData, TextBubble, BubbleTail } from "@/models/mangaStudio";

interface StoryOption {
  id: string;
  title: string;
  author?: string | null;
  category?: string | null;
  _count?: { chapters: number };
}

interface ChapterOption {
  id: string;
  chapterNumber: number;
  title: string;
}

interface ExtractedCharDraft {
  id: string;
  name: string;
  alias?: string;
  role?: string;
  gender?: "male" | "female" | "neutral";
  personality?: string;
  appearancePromptEn: string;
}

interface PanelDraftV3 extends ComicPanelDraft {
  eventId?: string | null;
  timelineVersion?: number | null;
  facesCount?: number;
  previousImageUrl?: string | null;
  panelReview?: Array<{ code: string; severity: string; evidence: string }>;
  directionTrace?: {
    traceId?: string;
    ledgerSource?: string;
    ipAdapterScale?: number;
    allowRegionalSplit?: boolean;
    resolvedStateIds?: string[];
  };
  isSilentPanel?: boolean;
  combatPhase?: "inhale" | "motion" | "impact" | "exhale" | null;
  facingDirection?: "left" | "right" | "front" | "none";
  physicalStateVi?: string;
  bubbles: Array<
    ComicPanelDraft["bubbles"][number] & {
      tail?: BubbleTail;
      breathCue?: "inhale_pause" | "panting_fast" | "calm_exhale" | "whisper" | "shout_impact" | "tense_low" | "normal";
      speakerSide?: "left" | "right" | "center";
    }
  >;
}

interface NovelToComicPanelProps {
  isDark: boolean;
  workspaceMode?: "one_prompt" | "adapt" | "all";
  projects?: import("./types").ProjectSummary[];
  activeProject: StudioProjectDTO | null;
  capabilities: ImageGenCapabilitiesDTO | null;
  initialStoryId?: string | null;
  initialChapterId?: string | null;
  preferredSourceMode?: "one_prompt" | "web" | "custom";
  externalExcerptPayload?: { title: string; excerpt: string; nonce: number } | null;
  onProjectsChanged: () => Promise<void>;
  onSelectProject: (projectId: string) => void;
  onOpenInCanvas: (pages: MangaPageResultData[], title: string) => void;
}

export function NovelToComicPanel({
  isDark,
  workspaceMode = "all",
  projects = [],
  activeProject,
  capabilities,
  initialStoryId,
  initialChapterId,
  preferredSourceMode,
  externalExcerptPayload,
  onProjectsChanged,
  onSelectProject,
  onOpenInCanvas,
}: NovelToComicPanelProps) {
  const [sourceMode, setSourceMode] = useState<"one_prompt" | "web" | "custom">(
    workspaceMode === "one_prompt"
      ? "one_prompt"
      : workspaceMode === "adapt"
      ? preferredSourceMode === "custom"
        ? "custom"
        : "web"
      : preferredSourceMode || (initialStoryId || initialChapterId ? "web" : "one_prompt")
  );
  const [stories, setStories] = useState<StoryOption[]>([]);
  const [selectedStoryId, setSelectedStoryId] = useState<string>(initialStoryId || "");
  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string>(initialChapterId || "");
  const [loadingChapter, setLoadingChapter] = useState(false);

  const [ideaPrompt, setIdeaPrompt] = useState("");
  const [comicTitle, setComicTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [episodeNumber, setEpisodeNumber] = useState<number>(1);
  const [episodeSummaryVi, setEpisodeSummaryVi] = useState<string>("");
  const [environmentAnchorEn, setEnvironmentAnchorEn] = useState<string>("");
  const [pageBaseSeed, setPageBaseSeed] = useState<number>(DEFAULT_SHARED_SEED);
  const [experienceMode, setExperienceMode] = useState<StudioExperienceMode>("basic");
  const [basicStep, setBasicStep] = useState<BasicWizardStepId>("idea");
  const [previousSummaryVi, setPreviousSummaryVi] = useState<string>("");

  const [panelCount, setPanelCount] = useState<number>(4);
  const [targetPages, setTargetPages] = useState<number>(1);
  const [productionMode, setProductionMode] = useState<StudioProductionMode>("quick_page");
  const [artStyle, setArtStyle] = useState<string>(activeProject?.artStyle || "manhua_xianxia");
  const [adaptiveResolution, setAdaptiveResolution] = useState(true);
  const [renderQuality, setRenderQuality] = useState<"draft" | "fast" | "ultra">("fast");
  const [progressivePages, setProgressivePages] = useState<
    Array<{ pageNumber: number; title: string; imageUrl: string }>
  >([]);
  const [scriptQualityMode, setScriptQualityMode] = useState<"mangaka_hybrid" | "local_offline">("mangaka_hybrid");
  const [voiceBible, setVoiceBible] = useState<any>(null);
  const [continuityLedger, setContinuityLedger] = useState<any>(null);
  const [scriptModelUsed, setScriptModelUsed] = useState<string | null>(null);
  const [showDirectorPreview, setShowDirectorPreview] = useState<boolean>(false);
  const [layoutTemplate, setLayoutTemplate] = useState<PageLayoutTemplate>("manga_impact_splash");
  const [selectedCastIds, setSelectedCastIds] = useState<string[]>([]);

  // Storyboard state
  const [analyzing, setAnalyzing] = useState(false);
  const [autoPipelineStage, setAutoPipelineStage] = useState<string | null>(null);
  const [extractedChars, setExtractedChars] = useState<ExtractedCharDraft[]>([]);
  const [panels, setPanels] = useState<PanelDraftV3[]>([]);
  const [renderingPanelIdx, setRenderingPanelIdx] = useState<number | null>(null);
  const [renderingAll, setRenderingAll] = useState(false);
  const [forgingCharIdx, setForgingCharIdx] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);
  const [composedUrl, setComposedUrl] = useState<string | null>(null);
  const [rawComposedUrl, setRawComposedUrl] = useState<string | null>(null);
  const [composedBounds, setComposedBounds] = useState<
    Array<{ panelNumber: number; xPct: number; yPct: number; wPct: number; hPct: number }>
  >([]);
  const savedVersion = useRef<string | undefined>(undefined);
  const [savedPageId, setSavedPageId] = useState<string | null>(null);
  const [hasPreviousSnapshot, setHasPreviousSnapshot] = useState(false);
  const [restoringPage, setRestoringPage] = useState(false);
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);
  const [deletingPageId, setDeletingPageId] = useState<string | null>(null);
  const [gpuFocusActive, setGpuFocusActive] = useState(false);
  const [gpuFocusLabel, setGpuFocusLabel] = useState<string | null>(null);
  const [clientCaps, setClientCaps] = useState<ClientOffloadCapabilities | null>(null);
  const [clientDownloading, setClientDownloading] = useState(false);
  const [hydratedDraft, setHydratedDraft] = useState("");
  const [expandedPromptPanels, setExpandedPromptPanels] = useState<Record<number, boolean>>({});
  const [targetComicChapterId, setTargetComicChapterId] = useState<string>("");
  const [creatingQuickChapter, setCreatingQuickChapter] = useState(false);
  const storyboardSectionRef = useRef<HTMLElement | null>(null);

  const currentTarget = useRef({ project:activeProject?.id, chapter:targetComicChapterId });
  const chapterProjectId = useRef(activeProject?.id);
  useEffect(() => {
    currentTarget.current = { project:activeProject?.id, chapter:targetComicChapterId };
    setVoiceBible(null);
    const raw=activeProject?.comicChapters?.find(c=>c.id===targetComicChapterId)?.continuityLedgerJson;
    try { setContinuityLedger(raw ? JSON.parse(raw) : null); }
    catch { setContinuityLedger(null); }
    // Reset in-memory references only when switching destinations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id,targetComicChapterId]);
  const projectComicChapters = activeProject?.comicChapters || [];
  const selectedComicChapter = projectComicChapters.find(ch=>ch.id===targetComicChapterId);
  const savedPage = activeProject?.pages.find(pg=>pg.id===savedPageId);
  const saveBookTitle = activeProject?.title || comicTitle.trim() || "Bộ Truyện Tranh AI";
  const saveChapterLabel = selectedComicChapter
    ? "Chương "+selectedComicChapter.chapterNumber+" · "+selectedComicChapter.title
    : targetComicChapterId ? "Hãy chọn lại chương" : "Chương "+(episodeNumber || 1)+" (tạo khi lưu)";
  const saveTarget = saveBookTitle+" › "+saveChapterLabel;
  const resetPageTarget = () => {
    setSavedPageId(null);
    savedVersion.current = undefined;
    setComposedUrl(null);
    setRawComposedUrl(null);
    setComposedBounds([]);
    setHasPreviousSnapshot(false);
  };

  // Tự động chọn đúng Chap nếu vừa bấm "Vẽ tiếp Chap này" từ /my-works hoặc mặc định Chap mới nhất của bộ truyện
  useEffect(() => {
    if (!activeProject) {
      setTargetComicChapterId("");
      return;
    }
    try {
      const raw = sessionStorage.getItem("lumina_create_target_chapter");
      if (raw) {
        const parsed = JSON.parse(raw) as { projectId?: string; chapterId?: string };
        if (parsed.projectId === activeProject.id && parsed.chapterId) {
          sessionStorage.removeItem("lumina_create_target_chapter");
          chapterProjectId.current = activeProject.id;
          setTargetComicChapterId(parsed.chapterId);
          const matchedChap = (activeProject.comicChapters || []).find((c) => c.id === parsed.chapterId);
          if (matchedChap) {
            setComicTitle(matchedChap.title);
          }
          return;
        }
      }
    } catch {}

    const chaps = activeProject.comicChapters || [];
    const changed = chapterProjectId.current !== activeProject.id;
    chapterProjectId.current = activeProject.id;
    setTargetComicChapterId(prev => !changed && prev ? prev : chaps.at(-1)?.id ?? "");
  }, [activeProject?.id, activeProject?.comicChapters]);

  const handleQuickCreateComicChapter = async () => {
    if (!activeProject || creatingQuickChapter) return;
    const chaps = activeProject.comicChapters || [];
    const nextNum =
      chaps.length > 0
        ? Math.floor(chaps.reduce((m, c) => Math.max(m, c.chapterNumber), 0)) + 1
        : 1;
    setCreatingQuickChapter(true);
    try {
      const res = await fetch(`/api/studio/projects/${activeProject.id}/chapters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          chapterNumber: nextNum,
          chapterKind: "MAIN",
          title: `Chương ${nextNum}`,
          plannedPages: targetPages || 4,
          status: "DRAFT",
          // The server inherits only earlier chapters in this project.
        }),
      });
      const data = await res.json();
      if (currentTarget.current.project!==activeProject.id || currentTarget.current.chapter!==targetComicChapterId) return;
      if (res.ok && data.success && data.chapter?.id) {
        resetPageTarget();
        setTargetComicChapterId(data.chapter.id);
        setEpisodeNumber(nextNum);
        await onProjectsChanged();
        toast.success(`Đã tạo Chap ${nextNum} (tự nối trí nhớ từ chap trước)!`);
      } else {
        toast.error(data.message || "Không thể tạo chap mới.");
      }
    } finally {
      setCreatingQuickChapter(false);
    }
  };

  // [V30-G3D] Cô lập bản nháp theo từng projectId để đổi bộ truyện KHÔNG BAO GIỜ trộn nháp bộ cũ!
  const {data:session} = useSession();
  const owner=(session?.user as {id?:string})?.id;
  const COMIC_DRAFT_KEY = "lumina_studio_comic_draft_v4_"+workspaceMode+"_"+(activeProject?.id || "new_"+owner);

  useEffect(() => {
    setExperienceMode(loadStudioExperienceMode(window.localStorage, owner));
  }, [owner]);

  const handleExperienceModeChange = (nextMode: StudioExperienceMode) => {
    setExperienceMode(nextMode);
    saveStudioExperienceMode(window.localStorage, owner, nextMode);
  };
  const draftHydrated = Boolean(owner && hydratedDraft===COMIC_DRAFT_KEY && (!activeProject || owner===activeProject.userId));
  const workspaceWorkType =
    workspaceMode === "adapt" || sourceMode !== "one_prompt"
      ? "COMIC_ADAPTATION"
      : "COMIC_ORIGINAL";
  const workspaceProjects = projects.filter((p) => {
    if (workspaceMode === "one_prompt") {
      return (
        p.workType === "COMIC_ORIGINAL" ||
        p.workType === "CHARACTER_PACK" ||
        (!p.workType && !p.sourceStoryId && (p._count.novelChapters) === 0)
      );
    }
    if (workspaceMode === "adapt") {
      return p.workType === "COMIC_ADAPTATION" || Boolean(p.sourceStoryId);
    }
    return p.workType !== "NOVEL_ORIGINAL";
  });

  // [V34-B06] Tự động khóa xanh toàn bộ nhân vật có ảnh của bộ đang chọn (và tự bổ sung nhân vật mới đúc, không ép bật lại nhân vật người dùng vừa tắt thủ công)
  const castSyncStateRef = useRef<{ projectId: string | null; knownCharIds: Set<string> }>({
    projectId: null,
    knownCharIds: new Set(),
  });
  useEffect(() => {
    const pid = activeProject?.id || null;
    const validIds = (activeProject?.characters || [])
      .filter((c) => Boolean(c.avatarUrl))
      .map((c) => c.id);

    if (castSyncStateRef.current.projectId !== pid) {
      castSyncStateRef.current = { projectId: pid, knownCharIds: new Set(validIds) };
      setSelectedCastIds(validIds);
      return;
    }

    const newlyAdded = validIds.filter((id) => !castSyncStateRef.current.knownCharIds.has(id));
    if (newlyAdded.length > 0) {
      newlyAdded.forEach((id) => castSyncStateRef.current.knownCharIds.add(id));
      setSelectedCastIds((prev) => Array.from(new Set([...prev.filter((id) => validIds.includes(id)), ...newlyAdded])));
    } else {
      setSelectedCastIds((prev) => {
        const pruned = prev.filter((id) => validIds.includes(id));
        return pruned.length === prev.length ? prev : pruned;
      });
    }
  }, [activeProject?.id, activeProject?.characters]);

  const handleCreateExplicitProject = async (title: string): Promise<StudioProjectDTO | null> => {
    const res = await fetch("/api/studio/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        artStyle,
        workType: workspaceWorkType,
        sourceType: workspaceWorkType === "COMIC_ORIGINAL" ? "PROMPT" : "NOVEL",
        sourceStoryId: sourceMode === "web" ? selectedStoryId || null : null,
      }),
    });
    const data = await res.json();
    if (res.ok && data.success && data.project?.id) {
      await onProjectsChanged();
      onSelectProject(data.project.id);
      setSelectedCastIds([]);
      return data.project;
    }
    toast.error(data.message || "Không thể tạo bộ truyện mới.");
    return null;
  };

  useEffect(() => {
    if (activeProject?.artStyle && !draftHydrated) setArtStyle(activeProject.artStyle);
  }, [activeProject?.artStyle, draftHydrated]);

  // Tự động khôi phục bản nháp Storyboard theo đúng activeProject.id (không trộn nháp khi đổi bộ truyện!)
  // và ưu tiên mở đúng Trang đã lưu nếu vừa bấm "Sửa khung ảnh" từ /my-works!
  useEffect(() => {
    const authorized=owner && (!activeProject || activeProject.userId===owner);
    setIdeaPrompt("");
    setExcerpt("");
    setComicTitle("");
    setPreviousSummaryVi("");
    setEpisodeSummaryVi("");
    setEnvironmentAnchorEn("");
    setPanels([]);
    setExtractedChars([]);
    setComposedUrl(null);
    setRawComposedUrl(null);
    setComposedBounds([]);
    setSavedPageId(null);
    savedVersion.current=undefined;
    if (!authorized) {setHydratedDraft("");return;}
    try {
      // 1. Ưu tiên mở trang cũ nếu người dùng bấm "Sửa khung ảnh" từ /my-works
      const editPageRaw = sessionStorage.getItem("lumina_edit_comic_page");
      if (editPageRaw && activeProject) {
        const req = JSON.parse(editPageRaw) as { projectId?: string; pageId?: string };
        if (req.projectId === activeProject.id) {
          const matchedPage = req.pageId ? activeProject.pages?.find(pg=>pg.id===req.pageId) : activeProject.pages?.[0];
          if (matchedPage) {
            sessionStorage.removeItem("lumina_edit_comic_page");
            handleLoadSavedPage(matchedPage, false);

            return;
          }
        }
      }

      // 2. Ưu tiên đoạn văn từ Audio Player nếu vừa chuyển qua (chỉ nạp ở xưởng Chuyển thể, không cướp ở xưởng 1-Prompt!)
      if (workspaceMode !== "one_prompt") {
        const audioRaw = sessionStorage.getItem("lumina_audio_to_comic_excerpt");
        if (audioRaw) {
          const parsed = JSON.parse(audioRaw) as { excerpt?: string; title?: string };
          if (parsed.excerpt) {
            setSourceMode("custom");
            setExcerpt(parsed.excerpt);
            if (parsed.title) setComicTitle(parsed.title);
            sessionStorage.removeItem("lumina_audio_to_comic_excerpt");
            toast.success("Đã nạp đúng đoạn văn bạn đang nghe trên Audio Player!");

            return;
          }
        }
      }

      if (!initialStoryId && !initialChapterId) {
        const raw = localStorage.getItem(COMIC_DRAFT_KEY);
        if (raw) {
          const d = JSON.parse(raw);
          if (workspaceMode === "one_prompt") {
            setSourceMode("one_prompt");
          } else if (workspaceMode === "adapt") {
            if (d.sourceMode === "web" || d.sourceMode === "custom") setSourceMode(d.sourceMode);
          } else if (d.sourceMode) {
            setSourceMode(d.sourceMode);
          }
          if (typeof d.ideaPrompt === "string") setIdeaPrompt(d.ideaPrompt);
          if (typeof d.comicTitle === "string") setComicTitle(d.comicTitle);
          if (typeof d.excerpt === "string") setExcerpt(d.excerpt);
          if (typeof d.episodeNumber === "number") setEpisodeNumber(d.episodeNumber);
          if (typeof d.episodeSummaryVi === "string") setEpisodeSummaryVi(d.episodeSummaryVi);
          if (typeof d.previousSummaryVi === "string") setPreviousSummaryVi(d.previousSummaryVi);
          if (typeof d.environmentAnchorEn === "string") setEnvironmentAnchorEn(d.environmentAnchorEn);
          if (typeof d.panelCount === "number") setPanelCount(d.panelCount);
          if (typeof d.targetPages === "number") setTargetPages(d.targetPages);
          if (d.productionMode === "quick_page" || d.productionMode === "chapter_production") {
            setProductionMode(d.productionMode);
          }
          if (typeof d.pageBaseSeed === "number" && Number.isFinite(d.pageBaseSeed) && d.pageBaseSeed >= 1) {
            setPageBaseSeed(Math.floor(d.pageBaseSeed));
          }
          if (d.scriptQualityMode === "mangaka_hybrid" || d.scriptQualityMode === "local_offline") {
            setScriptQualityMode(d.scriptQualityMode);
          }
          if (typeof d.adaptiveResolution === "boolean") {
            setAdaptiveResolution(d.adaptiveResolution);
          }
          if (Array.isArray(d.selectedCastIds)) {
            setSelectedCastIds(d.selectedCastIds.filter((x: unknown): x is string => typeof x === "string"));
          }
          if (typeof d.artStyle === "string") setArtStyle(d.artStyle);
          if (d.renderQuality === "draft" || d.renderQuality === "fast" || d.renderQuality === "ultra") {
            setRenderQuality(d.renderQuality);
          }
          if (d.layoutTemplate) setLayoutTemplate(d.layoutTemplate);
          if (Array.isArray(d.extractedChars)) setExtractedChars(d.extractedChars);
          setPanels(Array.isArray(d.panels) ? d.panels : []);
          setComposedUrl(typeof d.composedUrl === "string" ? d.composedUrl : null);
          setRawComposedUrl(typeof d.rawComposedUrl === "string" ? d.rawComposedUrl : null);
          setComposedBounds(Array.isArray(d.composedBounds) ? d.composedBounds : []);
          savedVersion.current = typeof d.savedVersion === "string" ? d.savedVersion : undefined;
          setSavedPageId(typeof d.savedPageId === "string" ? d.savedPageId : null);
        } else {
          // Chuyển sang bộ truyện khác chưa có nháp cục bộ -> làm sạch Storyboard tránh trộn trang bộ cũ!
          setPanels([]);
          setExtractedChars([]);
          setComposedUrl(null);
          setRawComposedUrl(null);
          setComposedBounds([]);
          setSavedPageId(null);
          setEpisodeSummaryVi("");
          setPreviousSummaryVi("");
          setEnvironmentAnchorEn("");
          setEpisodeNumber((activeProject?.pages?.length || 0) + 1);
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydratedDraft(COMIC_DRAFT_KEY);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, activeProject?.id, COMIC_DRAFT_KEY]);

  // Tự động lưu bản nháp vào localStorage mỗi khi có thay đổi -> KHÔNG BAO GIỜ MẤT SẢN PHẨM!
  useEffect(() => {
    if (!draftHydrated) return;
    try {
      localStorage.setItem(
        COMIC_DRAFT_KEY,
        JSON.stringify({
          sourceMode,
          ideaPrompt,
          comicTitle,
          excerpt,
          episodeNumber,
          episodeSummaryVi,
          previousSummaryVi,
          environmentAnchorEn,
          panelCount,
          targetPages,
          productionMode,
          pageBaseSeed,
          scriptQualityMode,
          adaptiveResolution,
          selectedCastIds,
          artStyle,
          renderQuality,
          layoutTemplate,
          extractedChars,
          panels,
          composedUrl,
          rawComposedUrl,
          composedBounds,
          savedPageId,
          savedVersion: savedVersion.current,
        })
      );
    } catch {
      // ignore quota
    }
  }, [
    draftHydrated,
    COMIC_DRAFT_KEY,
    sourceMode,
    ideaPrompt,
    comicTitle,
    excerpt,
    episodeNumber,
    episodeSummaryVi,
    previousSummaryVi,
    environmentAnchorEn,
    panelCount,
    targetPages,
    productionMode,
    pageBaseSeed,
    scriptQualityMode,
    adaptiveResolution,
    selectedCastIds,
    artStyle,
    renderQuality,
    layoutTemplate,
    extractedChars,
    panels,
    composedUrl,
    rawComposedUrl,
    composedBounds,
    savedPageId,
  ]);

  // Cảnh báo trình duyệt nếu đang vẽ tranh dở mà lỡ bấm đóng tab / quay lại
  useEffect(() => {
    const busy = analyzing || renderingAll || composing || renderingPanelIdx !== null;
    if (!busy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [analyzing, renderingAll, composing, renderingPanelIdx]);

  // Nạp danh sách tiểu thuyết từ LuminaNovel
  useEffect(() => {
    fetch("/api/studio/novels")
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.stories)) {
          setStories(d.stories);
          if (!selectedStoryId && d.stories.length > 0 && !initialChapterId) {
            setSelectedStoryId(d.stories[0].id);
          }
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedStoryId) return;
    fetch(`/api/studio/novels?storyId=${encodeURIComponent(selectedStoryId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.chapters)) {
          setChapters(d.chapters);
          if (!initialChapterId && d.chapters.length > 0) {
            setSelectedChapterId(d.chapters[0].id);
          }
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStoryId]);

  useEffect(() => {
    if (!selectedChapterId || sourceMode !== "web") return;
    setLoadingChapter(true);
    fetch(`/api/studio/novels?chapterId=${encodeURIComponent(selectedChapterId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.chapter) {
          setExcerpt(d.chapter.text.slice(0, 120_000));
          setComicTitle(`${d.chapter.story?.title || "Tiểu thuyết"} — Chương ${d.chapter.chapterNumber}`);
          if (d.chapter.storyId && !selectedStoryId) {
            setSelectedStoryId(d.chapter.storyId);
          }
        }
      })
      .catch(() => {})
      .finally(() => setLoadingChapter(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedChapterId, sourceMode]);

  useEffect(() => {
    if (preferredSourceMode) {
      setSourceMode(preferredSourceMode);
    }
  }, [preferredSourceMode]);

  useEffect(() => {
    if (externalExcerptPayload && externalExcerptPayload.excerpt) {
      setSourceMode("custom");
      setComicTitle(externalExcerptPayload.title || "Chuyển thể từ Truyện Chữ Tự Làm");
      setExcerpt(externalExcerptPayload.excerpt.slice(0, 120_000));
      toast.success("Đã nạp chương truyện chữ của bạn vào Xưởng Chuyển Thể!");
    }
  }, [externalExcerptPayload]);

  const ensureActiveProject = async (fallbackTitle?: string): Promise<string | null> => {
    if (activeProject) return activeProject.id;
    const isAdaptation = sourceMode === "web" || sourceMode === "custom";
    const res = await fetch("/api/studio/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: (fallbackTitle || comicTitle).trim() || "Bộ Truyện Tranh AI",
        workType: isAdaptation ? "COMIC_ADAPTATION" : "COMIC_ORIGINAL",
        sourceType: isAdaptation ? "NOVEL" : "PROMPT",
        artStyle,
        sourceStoryId: sourceMode === "web" && selectedStoryId ? selectedStoryId : null,
      }),
    });
    const data = await res.json();
    if (res.ok && data.success) {
      currentTarget.current = { project: data.project.id, chapter: targetComicChapterId };
      await onProjectsChanged();
      onSelectProject(data.project.id);
      return data.project.id;
    }
    return null;
  };

  const webtoonMode = projectComicChapters.find(c => c.id === targetComicChapterId)?.readingMode === "webtoon_scroll";
  const resolveLayoutForPanelCount = (count: number, current: PageLayoutTemplate): PageLayoutTemplate => {
    if (count === 1) return "webtoon_solo_cinematic";
    if (count === 2) return "webtoon_duo_breath";
    if (webtoonMode || current.startsWith("webtoon_")) {
      return count === 3 ? "webtoon_trio_flow" : "webtoon_vertical";
    }
    if (count >= 6 && current === "grid_2x2") return "grid_3x2";
    if (count === 4 && current === "grid_3x2") return "grid_2x2";
    return current;
  };

  const applyScriptResponse = (script: any): PanelDraftV3[] => {
    setComicTitle(script.title || comicTitle);
    setEpisodeSummaryVi(script.episodeSummaryVi || "");
    setEnvironmentAnchorEn(script.environmentAnchorEn || "");
    if (script.voiceBible) setVoiceBible(script.voiceBible);
    if (script.continuityLedger) setContinuityLedger(script.continuityLedger);
    if (script.scriptModelUsed) setScriptModelUsed(script.scriptModelUsed);
    setLayoutTemplate(resolveLayoutForPanelCount(script.panels.length, script.recommendedLayout || layoutTemplate));
    setPageBaseSeed(Math.floor(100_000 + (Date.now() % 900_000_000)));
    // [V33] Khử trùng tên nhân vật trong danh sách trích xuất (tránh lặp "Kren, Kren")
    const seenCharNames = new Set<string>();
    const uniqueExtractedChars = (script.characters || []).filter((ch: ExtractedCharDraft) => {
      const key = (ch?.name || "").trim().toLowerCase();
      if (!key || seenCharNames.has(key)) return false;
      seenCharNames.add(key);
      return true;
    });
    setExtractedChars(uniqueExtractedChars);
    const built: PanelDraftV3[] = (script.panels || []).map((p: any, idx: number) => ({
      ...p,
      panelNumber: idx + 1,
      eventId: typeof p.eventId === "string" && p.eventId.trim() ? p.eventId.trim() : null,
      timelineVersion:
        typeof p.timelineVersion === "number"
          ? p.timelineVersion
          : typeof script.timelineVersion === "number"
          ? script.timelineVersion
          : null,
      isSilentPanel: Boolean(p.isSilentPanel),
      combatPhase: p.combatPhase || null,
      facingDirection: p.facingDirection || "none",
      physicalStateVi: p.physicalStateVi || "",
      aspectRatio: (["3:4", "4:3", "1:1", "16:9", "9:16"].includes(p.aspectRatio)
        ? p.aspectRatio
        : "3:4") as ComicPanelDraft["aspectRatio"],
      bubbles: (p.bubbles || []).map((b: any, bIdx: number) => ({
        id: b.id || `p${idx + 1}_b${bIdx + 1}`,
        speaker: b.speaker || "",
        text: b.text || "",
        shape: b.shape || "oval",
        breathCue: b.breathCue || "normal",
        speakerSide: b.speakerSide || "center",
        x: b.x ?? 8,
        y: b.y ?? 6,
        width: b.width ?? 44,
        height: b.height ?? 16,
      })),
      imageUrl: null,
    }));
    setPanels(built);
    return built;
  };

  // Bước 1: Tạo kịch bản (hỗ trợ cả đơn trang lẫn từng trang trong luồng Nhiều Trang / Trọn Chương!)
  const runScriptGeneration = async (opts?: {
    pageNumber?: number;
    totalPages?: number;
    overridePrevSummary?: string;
    overrideEpisodeNumber?: number;
    overrideProjectId?: string;
    overrideSelectedCastIds?: string[];
    overrideLockedEnvAnchor?: string;
    overrideContinuityLedger?: any;
  }): Promise<{
    panels: PanelDraftV3[];
    characters: ExtractedCharDraft[];
    title: string;
    summaryVi: string;
    environmentAnchorEn: string;
    recommendedLayout?: PageLayoutTemplate;
    continuityLedger?: any;
    voiceBible?: any;
  } | null> => {
    setAnalyzing(true);
    setComposedUrl(null);
    setRawComposedUrl(null);
    try {
      const curEp = opts?.overrideEpisodeNumber || episodeNumber;
      const prevSum = opts?.overridePrevSummary ?? previousSummaryVi;
      const effectiveProjectId = opts?.overrideProjectId || activeProject?.id;
      const effectiveCastIds = opts?.overrideSelectedCastIds ?? selectedCastIds;
      const effectiveLockedEnv = opts?.overrideLockedEnvAnchor ?? (curEp > 1 ? environmentAnchorEn : undefined);
      const effectiveLedger = opts?.overrideContinuityLedger ?? continuityLedger;
      const changedTarget=()=>currentTarget.current.chapter!==targetComicChapterId ||
        (currentTarget.current.project!==activeProject?.id && currentTarget.current.project!==effectiveProjectId);

      if (sourceMode === "one_prompt") {
        if (ideaPrompt.trim().length < 6) {
          toast.error("Hãy nhập ít nhất 1 câu ý tưởng truyện tranh.");
          return null;
        }
        const res = await fetch("/api/studio/one-prompt-comic", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ideaPromptVi: ideaPrompt.trim(),
            artStyle,
            panelCount,
            projectId: effectiveProjectId,
            targetComicChapterId: targetComicChapterId || undefined,
            previousEpisodeSummary: prevSum || undefined,
            storyBibleVi: activeProject?.description || undefined,
            lockedEnvironmentAnchorEn: effectiveLockedEnv || undefined,
            episodeNumber: curEp,
            pageNumber: opts?.pageNumber || curEp,
            totalPages: opts?.totalPages || 1,
            selectedCharacterIds: effectiveCastIds,
            scriptQualityMode,
            voiceBible: voiceBible || undefined,
            continuityLedger: effectiveLedger || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success || !data.script) {
          toast.error(data.message || "AI chưa tạo được kịch bản từ câu prompt.");
          return null;
        }
        if (changedTarget()) return null;
        const built = applyScriptResponse(data.script);
        setTimeout(() => {
          storyboardSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
        toast.success(
          `Đã sáng tác Trang ${curEp}: "${data.script.title}" (${built.length} khung${data.script.scriptModelUsed ? ` • ${data.script.scriptModelUsed}` : ""})!`
        );
        return {
          panels: built,
          characters: data.script.characters || [],
          title: data.script.title || comicTitle,
          summaryVi: data.script.episodeSummaryVi || "",
          environmentAnchorEn: data.script.environmentAnchorEn || effectiveLockedEnv || "",
          recommendedLayout: data.script.recommendedLayout || undefined,
          continuityLedger: data.script.continuityLedger,
          voiceBible: data.script.voiceBible,
        };
      }

      if (excerpt.trim().length < 25) {
        toast.error("Hãy chọn chương truyện hoặc nhập ít nhất 25 ký tự tiểu thuyết.");
        return null;
      }
      const res = await fetch("/api/studio/novel-to-comic/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          targetComicChapterId: targetComicChapterId || undefined,
          title: comicTitle.trim() || undefined,
          artStyle,
          panelCount,
          chapterId: sourceMode === "web" ? selectedChapterId || undefined : undefined,
          excerpt: excerpt.trim(),
          selectedCharacterIds: effectiveCastIds,
          pageNumber: opts?.pageNumber || 1,
          totalPages: opts?.totalPages || 1,
          previousPageSummary: prevSum || undefined,
          storyBibleVi: activeProject?.description || undefined,
          lockedEnvironmentAnchorEn: effectiveLockedEnv || undefined,
          scriptQualityMode,
          voiceBible: voiceBible || undefined,
          continuityLedger: effectiveLedger || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.script) {
        toast.error(data.message || "AI chưa phân tích được đoạn tiểu thuyết.");
        return null;
      }
      if (changedTarget()) return null;
      const built = applyScriptResponse(data.script);
      setTimeout(() => {
        storyboardSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
      toast.success(
        `Đã tách ${data.script.characters?.length || 0} nhân vật và chia ${built.length} khung (Trang ${data.pageNumber || 1}/${data.totalPages || 1})!`
      );
      return {
        panels: built,
        characters: data.script.characters || [],
        title: data.script.title || comicTitle,
        summaryVi: data.script.episodeSummaryVi || "",
        environmentAnchorEn: data.script.environmentAnchorEn || effectiveLockedEnv || "",
        recommendedLayout: data.script.recommendedLayout || undefined,
        continuityLedger: data.script.continuityLedger,
        voiceBible: data.script.voiceBible,
      };
    } catch {
      toast.error("Lỗi kết nối Đạo diễn AI.");
      return null;
    } finally {
      setAnalyzing(false);
    }
  };

  // Đúc 1 nhân vật từ kịch bản vào Thư viện Nhân vật (trả đủ id + avatarUrl để đồng bộ ngay qua Trang 2..N!)
  const forgeExtractedCharacter = async (
    char: ExtractedCharDraft,
    projectId: string,
    unloadAfter = false
  ): Promise<{ id: string; name: string; avatarUrl: string } | null> => {
    const res = await fetch("/api/studio/characters/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "create",
        projectId,
        userPromptVi: `${char.name} — ${char.personality || char.appearancePromptEn}`,
        name: char.name,
        alias: char.alias || undefined,
        role: char.role || "Protagonist",
        personality: char.personality || undefined,
        appearancePromptEn: char.appearancePromptEn,
        quality: renderQuality,
        unloadAfter,
      }),
    });
    const data = await res.json();
    if (res.ok && data.success && data.character?.avatarUrl) {
      return {
        id: data.character.id,
        name: data.character.name || char.name,
        avatarUrl: data.character.avatarUrl,
      };
    }
    return null;
  };

  const handleForgeExtractedCharacterBtn = async (char: ExtractedCharDraft, idx: number) => {
    setForgingCharIdx(idx);
    try {
      const projectId = await ensureActiveProject();
      if (!projectId) {
        toast.error("Không thể tạo bộ truyện để lưu nhân vật.");
        return;
      }
      const forged = await forgeExtractedCharacter(char, projectId, false);
      if (forged?.avatarUrl) {
        setSelectedCastIds((prev) => (prev.includes(forged.id) ? prev : [...prev, forged.id]));
        toast.success(`Đã đúc tạo hình cho "${char.name}" và khóa mặt IP-Adapter!`);
        await onProjectsChanged();
      } else {
        toast.error("Không thể đúc nhân vật lúc này.");
      }
    } finally {
      setForgingCharIdx(null);
    }
  };

  const isWideOrSceneryPanel = (panel: PanelDraftV3): boolean => {
    if (
      panel.sceneType === "object" ||
      panel.sceneType === "phenomenon" ||
      panel.sceneType === "scenery" ||
      panel.sceneType === "creature"
    ) {
      return true;
    }
    const text = `${panel.cameraShot || ""} ${panel.imagePromptEn || ""}`.toLowerCase();
    return /\b(no humans|establishing|extreme wide|landscape|scenery|object focus|still life|monster focus)\b/.test(
      text
    );
  };

  const isCombatActionPanel = (panel: PanelDraftV3): boolean => {
    if (panel.sceneType === "combat") return true;
    const text = `${panel.cameraShot || ""} ${panel.imagePromptEn || ""} ${panel.sceneDescriptionVi || ""}`.toLowerCase();
    return /\b(fighting|battle|duel|clash|slash|combat|shockwave|sparks|giao tranh|giao chiến|đọ kiếm|chiêu thức)\b/.test(
      text
    );
  };

  const resolvePanelTimelineBinding = (panel: PanelDraftV3) => {
    const ledgerObj = continuityLedger && typeof continuityLedger === "object" ? continuityLedger : null;
    const panelMap = ledgerObj?.panelEventMap && typeof ledgerObj.panelEventMap === "object" ? ledgerObj.panelEventMap : null;
    const mappedEventId =
      panelMap?.[String(panel.panelNumber)] ??
      panelMap?.[`panel_${panel.panelNumber}`] ??
      null;
    const resolvedEventId =
      (typeof panel.eventId === "string" && panel.eventId.trim() ? panel.eventId.trim() : null) ??
      (typeof mappedEventId === "string" && mappedEventId.trim() ? mappedEventId.trim() : null);
    const resolvedTimelineVersion =
      typeof panel.timelineVersion === "number"
        ? panel.timelineVersion
        : typeof ledgerObj?.timelineVersion === "number"
        ? ledgerObj.timelineVersion
        : undefined;
    return {
      eventId: resolvedEventId ?? undefined,
      timelineVersion: resolvedTimelineVersion,
      panelNumber: panel.panelNumber,
    };
  };

  // Vẽ 1 khung tranh (Hyper-SD / Ultra + Adaptive IP-Adapter: tắt hẳn ở cảnh vật/hiện tượng/bối cảnh, hạ nhẹ 0.21 ở cảnh giao tranh để tư thế bùng nổ!)
  const renderPanelDirect = async (
    panel: PanelDraftV3,
    idx: number,
    overrideRefs?: string[],
    unloadAfter = false,
    overrideOpts?: { layout?: PageLayoutTemplate; count?: number; seedBase?: number; environmentAnchorEn?: string }
  ): Promise<PanelDraftV3 | null> => {
    setRenderingPanelIdx(idx);
    try {
      const skipIp = isWideOrSceneryPanel(panel);
      const isCombat = isCombatActionPanel(panel);
      const matchedChars = skipIp
        ? []
        : matchCastCharactersForPanel(activeProject?.characters || [], panel, 2);
      const matchedAvatars = skipIp
        ? []
        : overrideRefs !== undefined
        ? overrideRefs.slice(0, 2)
        : matchedChars.map((c) => c.avatarUrl!).filter(Boolean);
      const visibleCharacterIds = matchedChars.map((c) => c.id);
      const offscreenCharacterIds = (activeProject?.characters || [])
        .filter((c) => {
          if (visibleCharacterIds.includes(c.id)) return false;
          const spokeInBubble = (panel.bubbles || []).some(
            (b) => b.speaker && b.speaker.toLowerCase().includes(c.name.toLowerCase())
          );
          return spokeInBubble;
        })
        .map((c) => c.id);
      const isContactInteraction = /\b(embrace|hug|holding hands|kiss|handing|grabbing)\b|(?:ôm|nắm tay|trao\s+vé|giữ\s+chặt\s+tay)/i.test(
        `${panel.imagePromptEn || ""} ${panel.sceneDescriptionVi || ""}`
      );
      const traceId = `ui_${Date.now().toString(36)}_p${panel.panelNumber}`;
      const timelineBinding = resolvePanelTimelineBinding(panel);

      // Giao tranh mạnh: hạ IP-Adapter xuống 0.21 để không bị kéo về tư thế đứng tĩnh của ảnh chân dung!
      const adaptiveIpScale = isCombat ? (matchedAvatars.length >= 2 ? 0.24 : 0.21) : 0.34;
      const effectiveSeedBase = overrideOpts?.seedBase ?? pageBaseSeed;
      const effectiveEnvAnchor = overrideOpts?.environmentAnchorEn ?? environmentAnchorEn;

      const res = await fetch("/api/studio/novel-to-comic/render-panel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: activeProject?.id || undefined,
          chapterId: targetComicChapterId || undefined,
          traceId,
          eventId: timelineBinding.eventId,
          timelineVersion: timelineBinding.timelineVersion,
          panelNumber: timelineBinding.panelNumber,
          visibleCharacterIds,
          offscreenCharacterIds,
          isContactInteraction,
          imagePromptEn: panel.imagePromptEn,
          negativePromptEn: panel.negativePromptEn,
          sceneType: panel.sceneType,
          subjectCountTag: (panel as any).subjectCountTag || undefined,
          cameraShot: panel.cameraShot,
          combatPhase: panel.combatPhase || undefined,
          facingDirection: panel.facingDirection || undefined,
          sceneDescriptionVi: panel.sceneDescriptionVi,
          artStyle,
          quality: renderQuality,
          panelCount: overrideOpts?.count ?? panels.length,
          layoutTemplate: overrideOpts?.layout ?? resolveLayoutForPanelCount(panels.length, layoutTemplate),
          adaptiveResolution,
          panelIndex: idx,
          aspectRatio: panel.aspectRatio,
          environmentAnchorEn: effectiveEnvAnchor || undefined,
          seed: panel.seed ?? ((effectiveSeedBase + idx * 7919) % 2_000_000_000),
          referenceImageUrls: matchedAvatars,
          ipAdapterScale: adaptiveIpScale,
          unloadAfter,
          bubbles: panel.bubbles,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.panelImage?.imageUrl) {
        toast.error(data.message || `Vẽ khung #${idx + 1} thất bại.`);
        return null;
      }

      const updated: PanelDraftV3 = {
        ...panel,
        previousImageUrl: panel.imageUrl || panel.previousImageUrl,
        imageUrl: data.panelImage.imageUrl,
        provider: data.panelImage.model || data.panelImage.provider,
        seed: data.panelImage.seed,
        facesCount: Array.isArray(data.panelImage.faces) ? data.panelImage.faces.length : 0,
        bubbles: Array.isArray(data.placedBubbles) ? data.placedBubbles : panel.bubbles,
        panelReview: Array.isArray(data.panelReview) ? data.panelReview : [],
        directionTrace: data.directionTrace || undefined,
      };

      setPanels((prev) => prev.map((p, i) => (i === idx ? updated : p)));
      return updated;
    } catch {
      toast.error(`Lỗi kết nối khi vẽ khung #${idx + 1}.`);
      return null;
    } finally {
      setRenderingPanelIdx(null);
    }
  };

  // [V36-G3] Nâng Siêu Nét 1 khung tranh giữ nguyên 100% bố cục & góc máy (/api/v1/refine)
  const refinePanelDirect = async (
    panel: PanelDraftV3,
    idx: number,
    unloadAfter = false
  ): Promise<PanelDraftV3 | null> => {
    if (!panel.imageUrl) {
      toast.error(`Khung #${idx + 1} chưa có ảnh để nâng nét.`);
      return null;
    }
    setRenderingPanelIdx(idx);
    try {
      const skipIp = isWideOrSceneryPanel(panel);
      const matchedChars = skipIp
        ? []
        : matchCastCharactersForPanel(activeProject?.characters || [], panel, 2);
      const matchedAvatars = matchedChars.map((c) => c.avatarUrl!).filter(Boolean);
      const timelineBinding = resolvePanelTimelineBinding(panel);

      const res = await fetch("/api/studio/novel-to-comic/render-panel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: activeProject?.id || undefined,
          chapterId: targetComicChapterId || undefined,
          traceId: `ui_ref_${Date.now().toString(36)}_p${panel.panelNumber}`,
          eventId: timelineBinding.eventId,
          timelineVersion: timelineBinding.timelineVersion,
          panelNumber: timelineBinding.panelNumber,
          visibleCharacterIds: matchedChars.map((c) => c.id),
          imagePromptEn: panel.imagePromptEn,
          negativePromptEn: panel.negativePromptEn,
          sceneType: panel.sceneType,
          cameraShot: panel.cameraShot,
          combatPhase: panel.combatPhase || undefined,
          facingDirection: panel.facingDirection || undefined,
          sceneDescriptionVi: panel.sceneDescriptionVi,
          artStyle,
          quality: "ultra",
          panelCount: panels.length,
          layoutTemplate: resolveLayoutForPanelCount(panels.length, layoutTemplate),
          adaptiveResolution,
          panelIndex: idx,
          aspectRatio: panel.aspectRatio,
          environmentAnchorEn: environmentAnchorEn || undefined,
          seed: panel.seed ?? ((pageBaseSeed + idx * 7919) % 2_000_000_000),
          referenceImageUrls: matchedAvatars,
          refineSourceImageUrl: panel.imageUrl,
          refineStrength: 0.38,
          unloadAfter,
          bubbles: panel.bubbles,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.panelImage?.imageUrl) {
        toast.error(data.message || `Nâng siêu nét khung #${idx + 1} thất bại.`);
        return null;
      }

      const updated: PanelDraftV3 = {
        ...panel,
        imageUrl: data.panelImage.imageUrl,
        provider: data.panelImage.model || data.panelImage.provider,
        seed: data.panelImage.seed,
        facesCount: Array.isArray(data.panelImage.faces) ? data.panelImage.faces.length : panel.facesCount,
        bubbles: Array.isArray(data.placedBubbles) ? data.placedBubbles : panel.bubbles,
      };
      setPanels((prev) => prev.map((p, i) => (i === idx ? updated : p)));
      toast.success(`Đã nâng siêu nét khung #${idx + 1} (giữ nguyên bố cục)!`);
      return updated;
    } catch {
      toast.error(`Lỗi kết nối khi nâng nét khung #${idx + 1}.`);
      return null;
    } finally {
      setRenderingPanelIdx(null);
    }
  };

  const handleRefineAllPanels = async () => {
    const renderedIndices = panels
      .map((p, idx) => (p.imageUrl ? idx : -1))
      .filter((idx) => idx >= 0);
    if (renderedIndices.length === 0 || renderingAll) return;
    setRenderingAll(true);
    let okCount = 0;
    const latestPanels = [...panels];
    try {
      for (let k = 0; k < renderedIndices.length; k++) {
        const idx = renderedIndices[k];
        const isLast = k === renderedIndices.length - 1;
        const res = await refinePanelDirect(latestPanels[idx], idx, isLast);
        if (res) {
          latestPanels[idx] = res;
          okCount += 1;
        }
      }
      if (okCount > 0) {
        toast.success(`Đã nâng siêu nét ${okCount}/${renderedIndices.length} khung và tự động ghép lại trang!`);
        const projectId = await ensureActiveProject();
        if (projectId) {
          await composeAndSavePageInternal(projectId, comicTitle, latestPanels, false);
        }
      }
    } finally {
      setRenderingAll(false);
    }
  };

  const handleRenderAllPanels = async () => {
    if (panels.length === 0 || renderingAll) return;
    setRenderingAll(true);
    let okCount = 0;
    let consecutiveFails = 0;
    const latestPanels = [...panels];
    try {
      for (let i = 0; i < latestPanels.length; i++) {
        const isLast = i === latestPanels.length - 1;
        const res = await renderPanelDirect(latestPanels[i], i, undefined, isLast);
        if (res) {
          latestPanels[i] = res;
          okCount += 1;
          consecutiveFails = 0;
        } else {
          consecutiveFails += 1;
          if (consecutiveFails >= 2) {
            toast.error("Đã tạm dừng vẽ hàng loạt do GPU gặp lỗi liên tiếp — hãy bấm Vẽ lại riêng từng khung trống.");
            break;
          }
        }
      }
      if (okCount > 0) {
        toast.success(`Đã vẽ xong ${okCount}/${latestPanels.length} khung và tự xả RAM!`);
        const projectId = await ensureActiveProject();
        if (projectId) {
          await composeAndSavePageInternal(projectId, comicTitle, latestPanels, false);
        }
      }
    } finally {
      setRenderingAll(false);
    }
  };

  /**
   * 1-CLICK MULTI-PAGE COMIC FACTORY (V33 — Xuyên suốt Trang 1 -> Trang N, bảo toàn toàn bộ dàn nhân vật khóa & seed độc lập từng trang!):
   * - Giữ NGUYÊN toàn bộ dàn nhân vật người dùng đã đúc & khóa (ví dụ 6/6 nhân vật), chỉ lọc tối đa 2 nhân vật/khung cho Regional Mask :8002.
   * - Cấp `curPageSeedBase` & `lockedEnvAnchor` cục bộ cho từng trang để diệt 100% lỗi stale React closure gây trùng seed/ảnh giữa Trang 1 và Trang 2!
   * - Chỉ reset `savedPageId` sau khi kịch bản trang mới sinh thành công (chống lưu đúp trang trước nếu trang sau dừng giữa chừng).
   */
  const handleOneClickFullComic = async () => {
    if (analyzing || renderingAll || composing) return;
    const pagesToBuild = Math.max(1, Math.min(6, targetPages));
    setProgressivePages([]);
    let projectId: string | null = activeProject?.id || null;
    const rollingCast: Array<{ id: string; scriptId?: string; name: string; avatarUrl: string }> =
      (activeProject?.characters || [])
        .filter((c) => selectedCastIds.includes(c.id) && Boolean(c.avatarUrl))
        .map((c) => ({ id: c.id, name: c.name, avatarUrl: c.avatarUrl! }));
    const batchOriginSeed = Math.floor(100_000 + (Date.now() % 800_000_000));
    let rollingSummary = previousSummaryVi;
    let rollingLedger = continuityLedger;
    let lockedEnvAnchor = environmentAnchorEn;
    let completedPages = 0;
    let totalRenderedPanels = 0;
    const focusHeldForBatch = gpuFocusActive;

    try {
      for (let pageIdx = 0; pageIdx < pagesToBuild; pageIdx++) {
        const curPageNo = pageIdx + 1;
        const curPageSeedBase = (batchOriginSeed + pageIdx * 104_729 + curPageNo * 13_331) % 1_900_000_000;
        // [V32-2] Tự động gia hạn khóa Tập trung GPU sau mỗi trang (chống hết TTL giữa chừng)
        if (focusHeldForBatch) {
          void fetch("/api/studio/gpu-focus", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "renew", ttlSec: 120 }),
          }).catch(() => {});
        }
        setAutoPipelineStage(
          `[Trang ${curPageNo}/${pagesToBuild}] Bước 1/4: lumina-story:4b đang viết kịch bản ${panelCount} khung...`
        );

        const scriptRes = await runScriptGeneration({
          pageNumber: curPageNo,
          totalPages: pagesToBuild,
          overridePrevSummary: rollingSummary || undefined,
          overrideEpisodeNumber: episodeNumber + pageIdx,
          overrideProjectId: projectId || undefined,
          overrideSelectedCastIds: rollingCast.length > 0 ? rollingCast.map((c) => c.id) : selectedCastIds,
          overrideLockedEnvAnchor: lockedEnvAnchor || undefined,
          overrideContinuityLedger: rollingLedger || undefined,
        });
        if (!scriptRes || scriptRes.panels.length === 0) break;
        if (scriptRes.continuityLedger) {
          rollingLedger = scriptRes.continuityLedger;
        }

        // Chỉ reset savedPageId sau khi đã có kịch bản mới của trang hiện tại (chống lưu đúp trang trước!)
        setSavedPageId(null);

        if (!lockedEnvAnchor && scriptRes.environmentAnchorEn) {
          lockedEnvAnchor = scriptRes.environmentAnchorEn;
        }

        if (!projectId) {
          projectId = await ensureActiveProject(scriptRes.title);
          if (!projectId) {
            toast.error("Không thể tạo bộ truyện để lưu kết quả.");
            return;
          }
        }

        // Đồng bộ scriptId với toàn bộ dàn nhân vật đã khóa; chỉ tự đúc mới tối đa 2 nhân vật khi bộ truyện chưa có sẵn dàn khóa!
        for (const ch of scriptRes.characters || []) {
          const chNameLow = (ch.name || "").trim().toLowerCase();
          if (!chNameLow) continue;
          const already = rollingCast.find(
            (rc) =>
              rc.name.toLowerCase() === chNameLow ||
              rc.name.toLowerCase().includes(chNameLow) ||
              chNameLow.includes(rc.name.toLowerCase())
          );
          if (already) {
            already.scriptId = ch.id;
            continue;
          }
          const existingMatch = (activeProject?.characters || []).find(
            (c) =>
              Boolean(c.avatarUrl) &&
              (c.name.toLowerCase() === chNameLow ||
                c.name.toLowerCase().includes(chNameLow) ||
                chNameLow.includes(c.name.toLowerCase()))
          );
          if (existingMatch?.avatarUrl) {
            rollingCast.push({
              id: existingMatch.id,
              scriptId: ch.id,
              name: existingMatch.name,
              avatarUrl: existingMatch.avatarUrl,
            });
          } else if (rollingCast.length < 2) {
            setAutoPipelineStage(
              `[Trang ${curPageNo}/${pagesToBuild}] Bước 2/4: Đúc & khóa ngoại hình cho ${ch.name}...`
            );
            const forged = await forgeExtractedCharacter(ch, projectId, false);
            if (forged?.avatarUrl) {
              rollingCast.push({
                id: forged.id,
                scriptId: ch.id,
                name: forged.name,
                avatarUrl: forged.avatarUrl,
              });
              setSelectedCastIds((prev) => (prev.includes(forged.id) ? prev : [...prev, forged.id]));
              await onProjectsChanged();
            }
          }
        }

        setRenderingAll(true);
        const renderedPanels: PanelDraftV3[] = [];
        let consecutiveFails = 0;
        const activeEnvForPage = lockedEnvAnchor || scriptRes.environmentAnchorEn || "";
        for (let i = 0; i < scriptRes.panels.length; i++) {
          const curPanel = scriptRes.panels[i];
          const isVeryLast = pageIdx === pagesToBuild - 1 && i === scriptRes.panels.length - 1;
          setAutoPipelineStage(
            `[Trang ${curPageNo}/${pagesToBuild}] Bước 3/4: Đang vẽ khung ${i + 1}/${scriptRes.panels.length} (Animagine XL 4.0)...`
          );
          const refs = isWideOrSceneryPanel(curPanel)
            ? []
            : matchCastCharactersForPanel(rollingCast, curPanel, 2).map((rc) => rc.avatarUrl);
          const donePanel = await renderPanelDirect(curPanel, i, refs, isVeryLast, {
            count: scriptRes.panels.length,
            layout: resolveLayoutForPanelCount(scriptRes.panels.length, scriptRes.recommendedLayout || layoutTemplate),
            seedBase: curPageSeedBase,
            environmentAnchorEn: activeEnvForPage,
          });
          if (donePanel) {
            renderedPanels.push(donePanel);
            consecutiveFails = 0;
          } else {
            consecutiveFails += 1;
            if (consecutiveFails >= 2) {
              toast.error("Đã tạm dừng vẽ hàng loạt do GPU gặp lỗi liên tiếp — hãy bấm Vẽ lại riêng các khung trống.");
              break;
            }
          }
        }
        setRenderingAll(false);

        if (renderedPanels.length > 0) {
          // [V37-M27] Dùng trực tiếp scriptRes.recommendedLayout vừa sinh thay vì stale React closure layoutTemplate!
          const freshBaseLayout = scriptRes.recommendedLayout || layoutTemplate;
          const pageLayoutToSave = resolveLayoutForPanelCount(renderedPanels.length, freshBaseLayout);
          if (pageLayoutToSave !== layoutTemplate) {
            setLayoutTemplate(pageLayoutToSave);
          }
          setAutoPipelineStage(
            `[Trang ${curPageNo}/${pagesToBuild}] Bước 4/4: Đang ghép khung + in bong bóng thoại & lưu vào Kho...`
          );
          const savedUrl = await composeAndSavePageInternal(
            projectId,
            scriptRes.title,
            renderedPanels,
            false,
            true,
            pageLayoutToSave
          );
          if (savedUrl) {
            setProgressivePages((prev) => [
              ...prev,
              { pageNumber: curPageNo, title: scriptRes.title, imageUrl: savedUrl },
            ]);
            completedPages += 1;
            totalRenderedPanels += renderedPanels.length;
          }
        }
        rollingSummary = scriptRes.summaryVi || rollingSummary;
        if (rollingSummary) setPreviousSummaryVi(rollingSummary);
      }

      if (completedPages > 0 && pagesToBuild > 1) {
        toast.success(
          `Đã hoàn thành và lưu ${completedPages}/${pagesToBuild} trang (${totalRenderedPanels} khung) kèm bong bóng thoại trong Kho của tôi!`
        );
      } else if (completedPages === 0 && pagesToBuild >= 1) {
        toast.error(
          "Chưa lưu được trang nào vào Kho của tôi. Hãy kiểm tra lại Bộ truyện / Chap đích rồi bấm Lưu trang."
        );
      }
    } finally {
      setRenderingAll(false);
      setAutoPipelineStage(null);
      // [V32-2] Hết phiên sáng tác tự động nhả khóa Tập trung GPU để các tác vụ nền hoạt động bình thường trở lại!
      if (focusHeldForBatch) {
        void handleReleaseGpuFocus();
      }
    }
  };

  const composeAndSavePageInternal = async (
    projectId: string,
    titleToSave: string,
    targetPanels: PanelDraftV3[],
    openCanvasAfter: boolean,
    forceNewPage = false,
    overrideLayout?: PageLayoutTemplate
  ) => {
    if (targetComicChapterId && !projectComicChapters.some(ch=>ch.id===targetComicChapterId)) {
      toast.error("Chap đã thay đổi. Hãy chọn lại Chap trước khi lưu.");
      return null;
    }
    setComposing(true);
    try {
      const effectiveLayout =
        overrideLayout || resolveLayoutForPanelCount(targetPanels.length, layoutTemplate);
      const res = await fetch("/api/studio/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          expectedUpdatedAt: !forceNewPage && savedPageId ? savedVersion.current : undefined,
          pageId: forceNewPage ? undefined : savedPageId || undefined,
          chapterId: targetComicChapterId || undefined,
          chapterNumber: episodeNumber || 1,
          chapterTitle:
            projectComicChapters.find((c) => c.id === targetComicChapterId)?.title ||
            `Chương ${episodeNumber || 1}`,
          title: titleToSave.trim() || "Trang Truyện Tranh AI",
          sourceChapterId: sourceMode === "web" ? selectedChapterId || null : null,
          sourceExcerpt: (sourceMode === "one_prompt" ? ideaPrompt : excerpt).trim().slice(0, 120_000),
          layoutTemplate: effectiveLayout,
          panels: targetPanels,
          composeNow: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.composedImageUrl) {
        toast.error(data.message || "Ghép trang truyện thất bại.");
        return null;
      }

      const returnedChapterId = data.page?.chapterId as string | undefined;
      if (returnedChapterId && !targetComicChapterId) {
        setTargetComicChapterId(returnedChapterId);
        currentTarget.current = { project: projectId, chapter: returnedChapterId };
      }

      if ((currentTarget.current.project && currentTarget.current.project !== projectId) ||
          (targetComicChapterId && currentTarget.current.chapter && currentTarget.current.chapter !== targetComicChapterId)) {
        await onProjectsChanged();
        return data.composedImageUrl as string;
      }
      savedVersion.current = data.page?.updatedAt;
      const returnedPageId = data.page?.id || savedPageId;
      if (returnedPageId) setSavedPageId(returnedPageId);
      setHasPreviousSnapshot(Boolean(data.hasPreviousSnapshot));
      setComposedUrl(data.composedImageUrl);
      setRawComposedUrl(data.rawComposedUrl || data.composedImageUrl);
      setComposedBounds(data.panelBounds || []);
      await onProjectsChanged();
      const storedChapterLabel = selectedComicChapter ? saveChapterLabel : "Chương "+(data.page?.chapterNumber ?? episodeNumber ?? 1);
      toast.success("Đã lưu vào Kho · "+saveBookTitle+" › "+storedChapterLabel+" › Trang "+data.page.pageNumber);

      if (openCanvasAfter) {
        pushToCanvasEditor(
          data.rawComposedUrl || data.composedImageUrl,
          data.panelBounds || [],
          targetPanels,
          {
            studioPageId: returnedPageId || undefined,
            studioPageNumber: data.page.pageNumber,
            studioChapterId: returnedChapterId,
            studioChapterLabel: storedChapterLabel,
            existingBubbles: data.canvasBubbles,
            studioProjectId: projectId,
            finalComposedUrl: data.composedImageUrl,
          }
        );
      }
      return data.composedImageUrl as string;
    } catch {
      toast.error("Lỗi kết nối khi ghép trang truyện.");
      return null;
    } finally {
      setComposing(false);
    }
  };

  const handleComposeAndSavePage = async (openCanvasAfter: boolean) => {
    const renderedPanels = panels.filter((p) => Boolean(p.imageUrl));
    if (renderedPanels.length === 0) {
      toast.error("Hãy vẽ ít nhất 1 khung tranh trước khi ghép trang.");
      return;
    }
    const projectId = await ensureActiveProject();
    if (!projectId) {
      toast.error("Không thể khởi tạo bộ truyện.");
      return;
    }
    if(savedPageId && !window.confirm("Cập nhật "+saveTarget+" › Trang "+(savedPage?.pageNumber ?? "đã lưu")+"? Bản mới sẽ thay bản hiện tại trong Kho.")) return;
    await composeAndSavePageInternal(projectId, comicTitle, panels, openCanvasAfter);
  };

  const pushToCanvasEditor = (
    cleanBgImageUrl: string,
    bounds: Array<{ panelNumber: number; xPct: number; yPct: number; wPct: number; hPct: number }>,
    sourcePanels: PanelDraftV3[] = panels,
    meta?: {
      studioPageId?: string;
      studioPageVersion?: string;
      studioPageNumber?: number;
      studioChapterId?: string;
      studioChapterLabel?: string;
      studioProjectId?: string;
      finalComposedUrl?: string | null;
      existingBubbles?: TextBubble[] | null;
    }
  ) => {
    const rendered = sourcePanels.filter((p) => Boolean(p.imageUrl));
    const mappedBubbles: TextBubble[] =
      meta?.existingBubbles && meta.existingBubbles.length > 0
        ? meta.existingBubbles
        : mapPanelsToCanvasBubbles(rendered, bounds);

    const jobKey = meta?.studioProjectId ? `job_comic_${meta.studioProjectId}` : `job_comic_${Date.now()}`;
    const chapterMeta = {
      studioProjectTitle: saveBookTitle,
      studioChapterId: meta?.studioChapterId ?? (targetComicChapterId || undefined),
      studioChapterLabel: meta?.studioChapterLabel || saveChapterLabel,
    };
    const composedPage: MangaPageResultData = {
      ...chapterMeta,
      studioPageNumber: meta?.studioPageNumber ?? savedPage?.pageNumber,
      id: meta?.studioPageId ? `comic_saved_${meta.studioPageId}` : `comic_composed_${Date.now()}`,
      jobId: jobKey,
      studioPageVersion: meta?.studioPageVersion ?? savedVersion.current,
      studioPageId: meta?.studioPageId || savedPageId || undefined,
      studioProjectId: meta?.studioProjectId || activeProject?.id || undefined,
      pageIndex: 0,
      originalUrl: cleanBgImageUrl,
      inpaintedUrl: cleanBgImageUrl,
      finalUrl: meta?.finalComposedUrl || composedUrl || null,
      bubbles: mappedBubbles,
      isDirty: false,
      status: "COMPLETED",
    };

    const singlePanelPages: MangaPageResultData[] = rendered.map((p, idx) => ({
      ...chapterMeta,
      id: `comic_panel_${Date.now()}_${idx}`,
      jobId: jobKey,
      studioProjectId: meta?.studioProjectId || activeProject?.id || undefined,
      pageIndex: idx + 1,
      originalUrl: p.imageUrl!,
      inpaintedUrl: p.imageUrl!,
      finalUrl: null,
      bubbles: (p.bubbles || []).map((b, bIdx) => ({
        id: `sp_${idx}_${bIdx}`,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        readingOrder: bIdx + 1,
        originalText: p.sceneDescriptionVi || "",
        translatedText: b.text,
        fontSize: 14,
        alignment: "center",
        textColor: "#0f172a",
        backgroundColor: "#ffffff",
        bgOpacity: b.shape === "sfx" ? 0 : 0.96,
        strokeColor: b.shape === "sfx" ? "#ffffff" : "#0f172a",
        shape: b.shape || "oval",
        tail: b.tail || (b.shape === "caption" || b.shape === "sfx" ? "none" : "bottom-left"),
        speaker: b.speaker,
      })),
      isDirty: false,
      status: "COMPLETED",
    }));

    onOpenInCanvas([composedPage, ...singlePanelPages], comicTitle || "Trang Truyện Tranh AI");
  };

  const handleLoadSavedPage = (
    page: NonNullable<StudioProjectDTO["pages"]>[number],
    openCanvasImmediately: boolean
  ) => {
    try {
      const payload = parseStudioPagePayload(page.panelsJson);
      const safePanels = payload.panels as PanelDraftV3[];
      const bounds =
        payload.panelBounds && payload.panelBounds.length > 0
          ? payload.panelBounds
          : computeFallbackPanelBounds(
              safePanels.filter((p) => Boolean(p.imageUrl)).length,
              page.layoutTemplate
            );
      const cleanBg = payload.rawComposedUrl || page.composedImageUrl || null;
      savedVersion.current = page.updatedAt;
      if (page.chapterId) setTargetComicChapterId(page.chapterId);
      setSavedPageId(page.id);
      setHasPreviousSnapshot(Boolean(payload.previousSnapshot));
      setConfirmDeletePageId(null);
      setComicTitle(page.title);
      if (page.sourceExcerpt) setExcerpt(page.sourceExcerpt);
      if (
        COMIC_LAYOUT_OPTIONS.some(o => o.id === page.layoutTemplate)
      ) {
        setLayoutTemplate(page.layoutTemplate as typeof layoutTemplate);
      }
      setPanels(safePanels);
      setComposedUrl(page.composedImageUrl || null);
      setRawComposedUrl(cleanBg);
      setComposedBounds(bounds);
      setTimeout(() => {
        storyboardSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
      toast.success(`Đã mở lại trang #${page.pageNumber}: "${page.title}" — bạn có thể vẽ lại riêng từng khung rồi bấm Cập nhật!`);
      if (openCanvasImmediately && cleanBg) {
        pushToCanvasEditor(cleanBg, bounds, safePanels, {
          studioPageId: page.id,
          studioPageNumber: page.pageNumber,
          studioChapterId: page.chapterId ?? undefined,
          studioChapterLabel: page.chapterId ? "Chương "+(projectComicChapters.find(c=>c.id===page.chapterId)?.chapterNumber ?? page.chapterNumber ?? "cũ") : "Trang chưa phân chương",
          studioProjectId: activeProject?.id,
          finalComposedUrl: page.composedImageUrl,
          existingBubbles: payload.canvasBubbles,
        });
      }
    } catch {
      toast.error("Không thể đọc dữ liệu trang đã lưu này.");
    }
  };

  const handleRestorePreviousVersion = async () => {
    if (!savedPageId || restoringPage) return;
    setRestoringPage(true);
    try {
      const res = await fetch("/api/studio/pages", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageId: savedPageId, expectedUpdatedAt:savedVersion.current, action: "restore_previous" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.page) {
        toast.error(data.message || "Không thể khôi phục bản lưu trước đó.");
        return;
      }
      savedVersion.current = data.page.updatedAt;
      const restoredPayload = parseStudioPagePayload(data.page.panelsJson);
      const safePanels = restoredPayload.panels as PanelDraftV3[];
      const bounds =
        restoredPayload.panelBounds && restoredPayload.panelBounds.length > 0
          ? restoredPayload.panelBounds
          : computeFallbackPanelBounds(
              safePanels.filter((p) => Boolean(p.imageUrl)).length,
              data.page.layoutTemplate
            );
      setComicTitle(data.page.title || comicTitle);
      setPanels(safePanels);
      setComposedUrl(data.page.composedImageUrl || null);
      setRawComposedUrl(restoredPayload.rawComposedUrl || data.page.composedImageUrl || null);
      setComposedBounds(bounds);
      setHasPreviousSnapshot(Boolean(restoredPayload.previousSnapshot));
      await onProjectsChanged();
      toast.success(data.message || "Đã khôi phục thành công bản lưu trước đó!");
    } catch {
      toast.error("Lỗi kết nối khi khôi phục bản lưu trước.");
    } finally {
      setRestoringPage(false);
    }
  };

  const handleDeleteSavedPage = async (pageId: string) => {
    if (deletingPageId) return;
    setDeletingPageId(pageId);
    try {
      const version=activeProject?.pages?.find(p=>p.id===pageId)?.updatedAt;
      const query=new URLSearchParams({pageId});
      if (version) query.set("expectedUpdatedAt",version);
      const res = await fetch("/api/studio/pages?"+query, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể xóa trang truyện này.");
        return;
      }
      if (savedPageId === pageId) {
        setPanels([]);
        setComposedUrl(null);
        setRawComposedUrl(null);
        setComposedBounds([]);
        setSavedPageId(null);
        setHasPreviousSnapshot(false);
      }
      setConfirmDeletePageId(null);
      await onProjectsChanged();
      toast.success(data.message || "Đã xóa trang và cập nhật lại số thứ tự.");
    } catch {
      toast.error("Lỗi kết nối khi xóa trang.");
    } finally {
      setDeletingPageId(null);
    }
  };

  useEffect(() => {
    setClientCaps(probeClientOffloadCapabilities());
    fetch("/api/studio/gpu-focus")
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && d.focus) {
          setGpuFocusActive(Boolean(d.focus.active));
          setGpuFocusLabel(d.focus.lease?.label || null);
        }
      })
      .catch(() => {});
  }, []);

  const handleAcquireGpuFocus = async (label: string): Promise<boolean> => {
    try {
      const res = await fetch("/api/studio/gpu-focus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "acquire", label, ttlSec: 120 }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setGpuFocusActive(true);
        setGpuFocusLabel(data.focus?.lease?.label || label);
        toast.success(data.message || "Đã bật Chế độ Tập trung GPU!");
        return true;
      }
      toast.error(data.message || "Không thể bật Chế độ Tập trung GPU.");
      return false;
    } catch {
      return false;
    }
  };

  const handleReleaseGpuFocus = async (): Promise<void> => {
    try {
      const res = await fetch("/api/studio/gpu-focus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "release" }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setGpuFocusActive(false);
        setGpuFocusLabel(null);
        toast.success(data.message || "Đã tắt Chế độ Tập trung GPU.");
      }
    } catch {
      // ignore
    }
  };

  const handleClientQuickDownload = async () => {
    if (clientDownloading || panels.every((p) => !p.imageUrl)) return;
    setClientDownloading(true);
    try {
      const { dataUrl } = await composeComicPageClientSide({
        panels,
        layoutTemplate,
      });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${(comicTitle || "lumina-comic").replace(/[^\p{L}\p{N}_-]+/gu, "_")}_client.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success("Đã ghép & tải ảnh ngay trên trình duyệt của bạn (0% tải CPU máy chủ)!");
    } catch {
      toast.error("Không thể ghép nhanh trên trình duyệt — hãy dùng nút Lưu & Tải từ máy chủ.");
    } finally {
      setClientDownloading(false);
    }
  };

  const handleResetDraft = () => {
    setPanels([]);
    setExtractedChars([]);
    setComposedUrl(null);
    setComposedBounds([]);
    setSavedPageId(null);
    setHasPreviousSnapshot(false);
    setConfirmDeletePageId(null);
    setEpisodeSummaryVi("");
    try {
      localStorage.removeItem(COMIC_DRAFT_KEY);
    } catch {
      // ignore
    }
    toast.success("Đã làm mới bảng nháp (các trang đã lưu vẫn an toàn trong Thư viện bên dưới).");
  };

  // Chuyển sang sáng tác Tập tiếp theo (giữ nguyên Dàn Nhân Vật + Tóm tắt Tập trước!)
  const handleStartNextEpisode = () => {
    const nextEp = episodeNumber + 1;
    setPreviousSummaryVi(episodeSummaryVi || `Tiếp nối diễn biến Tập ${episodeNumber}: ${comicTitle}`);
    setEpisodeNumber(nextEp);
    setSourceMode("one_prompt");
    setIdeaPrompt("");
    setPanels([]);
    setComposedUrl(null);
    setSavedPageId(null);
    toast.success(`Đã chuẩn bị Tập ${nextEp} — giữ nguyên dàn nhân vật & mạch truyện từ Tập ${episodeNumber}!`);
  };

  const cardSurface = isDark
    ? "bg-slate-900/90 border-slate-800"
    : "bg-white border-pink-100 shadow-sm";
  const subtleSurface = isDark
    ? "bg-slate-950/70 border-slate-800"
    : "bg-[#FDF2F8] border-pink-200/80";

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-5">
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-5">
        {/* THANH QUẢN LÝ BỘ TRUYỆN + TẠO TRUYỆN MỚI + DÀN NHÂN VẬT KHÓA CỦA RIÊNG XƯỞNG NÀY */}
        <WorkspaceProjectCastBar
          isDark={isDark}
          workType={workspaceWorkType}
          workspaceLabel={
            workspaceMode === "one_prompt"
              ? "Bộ Truyện Tranh Prompt"
              : workspaceMode === "adapt"
              ? "Bộ Chuyển Thể Tiểu Thuyết"
              : "Bộ Truyện Tranh"
          }
          projects={workspaceProjects}
          activeProject={activeProject}
          artStyle={artStyle}
          selectedCharacterIds={selectedCastIds}
          onToggleCharacterId={(cid) =>
            setSelectedCastIds((prev) =>
              prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
            )
          }
          onSelectProject={onSelectProject}
          onCreateNewProject={handleCreateExplicitProject}
          onResetForNewProject={handleResetDraft}
          onProjectsChanged={onProjectsChanged}
        />

        {/* [V40-G09] Chế độ Cơ bản (4 bước gọn) & Nâng cao dùng chung 1 trạng thái */}
        <CreationSummary
          isDark={isDark}
          mode={experienceMode}
          onModeChange={handleExperienceModeChange}
          basicStep={basicStep}
          onBasicStepChange={setBasicStep}
          state={{
            sourceMode,
            ideaPrompt,
            excerpt,
            comicTitle,
            artStyle,
            panelCount,
            targetPages,
            productionMode,
            layoutTemplate,
            selectedCastIds,
            pageBaseSeed,
            scriptQualityMode,
            renderQuality,
            adaptiveResolution,
            environmentAnchorEn,
          }}
          defaultSeed={DEFAULT_SHARED_SEED}
          projectTitle={activeProject?.title}
          chapterLabel={
            projectComicChapters.find((c) => c.id === targetComicChapterId)
              ? `Chap ${projectComicChapters.find((c) => c.id === targetComicChapterId)?.chapterNumber}`
              : "Chap 1 (Nháp)"
          }
          lockedCastCount={selectedCastIds.length}
          onSeedChange={(nextSeed) => setPageBaseSeed(nextSeed)}
          onResetScope={(scope: AdvancedResetScope) => {
            const next: SharedCreationState = resetAdvancedScope(
              {
                sourceMode,
                ideaPrompt,
                excerpt,
                comicTitle,
                artStyle,
                panelCount,
                targetPages,
                productionMode,
                layoutTemplate,
                selectedCastIds,
                pageBaseSeed,
                scriptQualityMode,
                renderQuality,
                adaptiveResolution,
                environmentAnchorEn,
              },
              scope,
              DEFAULT_SHARED_SEED
            );
            setPageBaseSeed(next.pageBaseSeed);
            setScriptQualityMode(next.scriptQualityMode);
            setRenderQuality(next.renderQuality);
            setAdaptiveResolution(next.adaptiveResolution);
            setPanelCount(next.panelCount);
            setLayoutTemplate(next.layoutTemplate);
            setEnvironmentAnchorEn(next.environmentAnchorEn);
            toast.success("Đã đặt lại thiết lập theo phạm vi đã chọn.");
          }}
        />

        {/* BƯỚC 1: KHUNG SÁNG TÁC / CHUYỂN THỂ (ĐỒNG BỘ CỨNG THEO TAB, KHÔNG LỆCH TRẠNG THÁI) */}
        <section className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className={`text-base sm:text-lg font-extrabold flex items-center gap-2 ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                <Wand2 className="w-5 h-5 text-[#E91E8C] shrink-0" />
                {workspaceMode === "one_prompt"
                  ? "Sáng Tác Truyện Tranh Từ 1 Câu Prompt"
                  : workspaceMode === "adapt"
                  ? "Chuyển Thể Tiểu Thuyết Thành Truyện Tranh"
                  : "Xưởng Sáng Tạo Truyện Tranh AI"}
              </h1>
              <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                {workspaceMode === "one_prompt"
                  ? "Nhập 1 câu ý tưởng — AI tự chia kịch bản 1–3 trang (4–24 khung), giữ nguyên nhân vật khóa và in sẵn bong bóng thoại."
                  : "Chọn chương tiểu thuyết trên web hoặc dán văn bản/chương tự viết — hỗ trợ chuyển thể trọn chương nhiều trang nối tiếp."}
              </p>
              {capabilities && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold border border-pink-200/60 dark:border-slate-700">
                    <Cpu className={`w-3.5 h-3.5 shrink-0 ${capabilities.localComicRenderer ? "text-emerald-500" : "text-amber-500"}`} />
                    {capabilities.localComicRenderer ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Local RTX 4060: Animagine XL 4.0
                        {capabilities.hyperSdReady ? " • Hyper-SD (~5s)" : ""}
                        {capabilities.ipAdapterReady ? " • IP-Adapter" : ""}
                        {capabilities.faceDetectorReady ? " • Né mặt ONNX" : ""}
                      </span>
                    ) : (
                      <span className="text-amber-600 dark:text-amber-400">
                        Local RTX 4060 (:8002) chưa bật — chạy start_production.bat để vẽ siêu tốc
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid="create-pinned-gpu-focus-btn"
                    onClick={() =>
                      gpuFocusActive
                        ? void handleReleaseGpuFocus()
                        : void handleAcquireGpuFocus(
                            comicTitle ? `Sáng tác: ${comicTitle}` : "Sáng tác Truyện Tranh AI"
                          )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      gpuFocusActive
                        ? "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-500"
                        : isDark
                        ? "bg-slate-900 border-emerald-600/50 text-emerald-300 hover:bg-slate-800"
                        : "bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100"
                    }`}
                    title={
                      gpuFocusActive
                        ? gpuFocusLabel || "Đang tạm ngưng tác vụ GPU nền — bấm để nhả khóa"
                        : "Tạm ngưng tác vụ dịch nền để dồn 100% RTX 4060 cho phiên vẽ này (tự nhả sau 120s)"
                    }
                  >
                    <Zap className="w-3 h-3 shrink-0" />
                    {gpuFocusActive ? "Đang Tập trung GPU • Nhả" : "Tập trung GPU"}
                  </button>
                </div>
              )}
            </div>

            {/* Chỉ hiện chọn nguồn phù hợp với từng xưởng (Fix Cấn #3) */}
            {workspaceMode !== "one_prompt" && (
              <div className={`flex flex-wrap p-1 rounded-xl border ${subtleSurface}`}>
                {workspaceMode === "all" && (
                  <button
                    type="button"
                    onClick={() => setSourceMode("one_prompt")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      sourceMode === "one_prompt"
                        ? "bg-[#E91E8C] text-white"
                        : isDark
                        ? "text-slate-300 hover:text-white"
                        : "text-[#6B2D50]"
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" /> 1 Câu Prompt
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSourceMode("web")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    sourceMode === "web"
                      ? "bg-[#E91E8C] text-white"
                      : isDark
                      ? "text-slate-300 hover:text-white"
                      : "text-[#6B2D50]"
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" /> Tiểu thuyết trên web
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("custom")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    sourceMode === "custom"
                      ? "bg-[#E91E8C] text-white"
                      : isDark
                      ? "text-slate-300 hover:text-white"
                      : "text-[#6B2D50]"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" /> Dán văn bản / Chương tự viết
                </button>
              </div>
            )}
          </div>

          {/* [V37-T5.2] Thanh chọn Chap thực thụ của bộ truyện (tự nối trí nhớ giữa các Chap) */}
          {activeProject && (
            <div className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${subtleSurface}`}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-extrabold text-[#E91E8C]">
                  Chap đang sáng tác:
                </span>
                <select
                  aria-label="Chương truyện tranh đích"
                  disabled={composing || renderingAll}
                  value={targetComicChapterId}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (savedPageId && !window.confirm("Đổi chương sẽ giữ nguyên trang đã lưu. Nếu lưu tiếp, các khung hiện tại sẽ được ghép vào chương mới. Tiếp tục?")) return;
                    setTargetComicChapterId(id);
                    resetPageTarget();
                    setContinuityLedger(null);
                    const ch = projectComicChapters.find((c) => c.id === id);
                    if (ch) {
                      setEpisodeNumber(Math.max(1, Math.round(ch.chapterNumber) || 1));
                    }
                  }}
                  data-testid="create-target-chapter-select"
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border focus:outline-none ${
                    isDark
                      ? "bg-slate-900 border-slate-700 text-white"
                      : "bg-white border-pink-200 text-[#1A0A14]"
                  }`}
                >
                  {targetComicChapterId && !projectComicChapters.some(c=>c.id===targetComicChapterId) && (
                    <option value={targetComicChapterId} disabled>Chọn lại Chap đích</option>
                  )}
                  {projectComicChapters.length === 0 && !targetComicChapterId ? (
                    <option value="">Chap 1 (Tự tạo khi lưu trang đầu)</option>
                  ) : (
                    projectComicChapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        Chap {ch.chapterNumber}: {ch.title} ({ch.status})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <button
                type="button"
                disabled={creatingQuickChapter}
                onClick={handleQuickCreateComicChapter}
                data-testid="create-new-chapter-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#E91E8C] text-white hover:bg-[#d1177c] disabled:opacity-50 cursor-pointer"
              >
                {creatingQuickChapter ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                Tạo Chap mới
              </button>
            </div>
          )}

          {/* CHẾ ĐỘ 1: 1 CÂU PROMPT -> TRỌN BỘ TRUYỆN TRANH */}
          {sourceMode === "one_prompt" && (
            <div className="space-y-3">
              {previousSummaryVi && (
                <div className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${subtleSurface}`}>
                  <div>
                    <span className="font-bold text-[#E91E8C]">Đang sáng tác Tập {episodeNumber} nối tiếp:</span>{" "}
                    <span className={isDark ? "text-slate-300" : "text-[#6B2D50]"}>{previousSummaryVi}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviousSummaryVi("");
                      setEpisodeNumber(1);
                    }}
                    className="text-[11px] font-bold text-[#E91E8C] hover:underline shrink-0 cursor-pointer"
                  >
                    Đặt lại Tập 1
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {ONE_PROMPT_COMIC_IDEAS.map((idea) => (
                  <button
                    key={idea.label}
                    type="button"
                    onClick={() => {
                      setIdeaPrompt(idea.prompt);
                      setArtStyle(idea.style);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      isDark
                        ? "bg-slate-950 border-slate-700 text-pink-300 hover:border-pink-500"
                        : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
                    }`}
                  >
                    Mẫu: {idea.label}
                  </button>
                ))}
              </div>

              <textarea
                value={ideaPrompt}
                onChange={(e) => setIdeaPrompt(e.target.value)}
                rows={4}
                placeholder={
                  episodeNumber > 1
                    ? `Nhập ý tưởng hoặc kịch bản cho Tập ${episodeNumber}...`
                    : "Gõ 1 câu ý tưởng ngắn HOẶC dán trọn kịch bản chi tiết chia sẵn TRANG 1, TRANG 2... (không giới hạn mô tả chi tiết!)"
                }
                className={`w-full p-3.5 rounded-xl text-sm leading-relaxed border resize-y focus:outline-none ${
                  isDark
                    ? "bg-slate-950 border-slate-700 text-white focus:border-pink-500"
                    : "bg-[#FDF2F8]/50 border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
                }`}
              />
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                <span>
                  {(() => {
                    const detected = detectExplicitScriptPages(ideaPrompt).sections.length;
                    if (detected >= 2) {
                      return `Phát hiện kịch bản chia sẵn ${detected} trang — hệ thống tự tách đúng từng trang khi tạo!`;
                    }
                    return "Mẹo: Nhập 1 câu ý tưởng ngắn, kịch bản chia TRANG 1..5, hoặc Prompt Tổng Hợp nhiều chương!";
                  })()}
                </span>
                <span className="font-mono">
                  {ideaPrompt.length.toLocaleString("vi-VN")} ký tự • {clientCaps ? clientCaps.tierLabelVi : "Hỗ trợ mô tả dài"}
                </span>
              </div>

              {/* [V32-1 & V32-2] Bảng Đạo diễn Đa Chương & Chế độ Tập trung GPU (chỉ hiện khi phát hiện Prompt Tổng Hợp) */}
              <ArcPlannerPanel
                isDark={isDark}
                promptText={ideaPrompt}
                activeProjectId={activeProject?.id}
                scriptQualityMode={scriptQualityMode}
                gpuFocusActive={gpuFocusActive}
                gpuFocusLabel={gpuFocusLabel}
                onAcquireFocus={handleAcquireGpuFocus}
                onReleaseFocus={handleReleaseGpuFocus}
                onLoadChapterToPrompt={({
                  title,
                  scriptText,
                  detectedPages,
                  chapterNumber,
                  enableFocus,
                  voiceBible: incomingVoiceBible,
                  previousLedger: incomingLedger,
                }) => {
                  setComicTitle(title);
                  setIdeaPrompt(scriptText);
                  setEpisodeNumber(chapterNumber);
                  setTargetPages(Math.max(1, Math.min(6, detectedPages || 5)));
                  if (incomingVoiceBible) setVoiceBible(incomingVoiceBible as any);
                  if (incomingLedger) setContinuityLedger(incomingLedger as any);
                  if (enableFocus) {
                    void handleAcquireGpuFocus(`Vẽ Chương ${chapterNumber}: ${title}`);
                  }
                  toast.success(
                    `Đã nạp kịch bản Chương ${chapterNumber} (${detectedPages} trang) vào Xưởng — sẵn sàng vẽ ở Chế độ Tập trung GPU!`
                  );
                }}
              />
            </div>
          )}

          {/* CHẾ ĐỘ 2 & 3: TIỂU THUYẾT TRÊN WEB HOẶC TỰ DÁN */}
          {sourceMode !== "one_prompt" && (
            <>
              {sourceMode === "web" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${isDark ? "text-slate-300" : "text-[#1A0A14]"}`}>
                      Chọn bộ tiểu thuyết trên web
                    </label>
                    <select
                      value={selectedStoryId}
                      onChange={(e) => {
                        setSelectedStoryId(e.target.value);
                        setSelectedChapterId("");
                      }}
                      className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none ${
                        isDark
                          ? "bg-slate-950 border-slate-700 text-white"
                          : "bg-[#FDF2F8] border-pink-200 text-[#1A0A14]"
                      }`}
                    >
                      <option value="">-- Chọn tiểu thuyết --</option>
                      {stories.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.title} ({st._count?.chapters || 0} chương)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${isDark ? "text-slate-300" : "text-[#1A0A14]"}`}>
                      Chọn chương muốn chuyển thể
                    </label>
                    <select
                      value={selectedChapterId}
                      onChange={(e) => setSelectedChapterId(e.target.value)}
                      disabled={chapters.length === 0}
                      className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none disabled:opacity-50 ${
                        isDark
                          ? "bg-slate-950 border-slate-700 text-white"
                          : "bg-[#FDF2F8] border-pink-200 text-[#1A0A14]"
                      }`}
                    >
                      <option value="">-- Chọn chương --</option>
                      {chapters.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          Chương {ch.chapterNumber}: {ch.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <input
                  type="text"
                  value={comicTitle}
                  onChange={(e) => setComicTitle(e.target.value)}
                  placeholder="Tên cảnh / tập truyện tranh..."
                  className={`w-full px-3.5 py-2 rounded-xl text-sm font-bold border focus:outline-none ${
                    isDark
                      ? "bg-slate-950 border-slate-700 text-white focus:border-pink-500"
                      : "bg-white border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
                  }`}
                />
                <div className="relative">
                  <textarea
                    value={excerpt}
                    onChange={(e) => setExcerpt(e.target.value)}
                    rows={5}
                    placeholder="Dán 1 đoạn cao trào tiểu thuyết (200-1500 chữ) hoặc chọn chương phía trên..."
                    className={`w-full p-3.5 rounded-xl text-xs sm:text-sm leading-relaxed border resize-y focus:outline-none ${
                      isDark
                        ? "bg-slate-950 border-slate-700 text-slate-100 focus:border-pink-500"
                        : "bg-[#FDF2F8]/40 border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
                    }`}
                  />
                  {loadingChapter && (
                    <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px] rounded-xl flex items-center justify-center">
                      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold">
                        <Loader2 className="w-4 h-4 animate-spin text-[#E91E8C]" /> Đang nạp nội dung chương...
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {activeProject && (
            <ProductionModeSelector
              mode={productionMode}
              onChange={setProductionMode}
              isDark={isDark}
            />
          )}

          {/* Thanh tùy chọn chung (Phong cách + Biên kịch AI + Tự chỉnh độ phân giải) */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1 max-w-full">
                <span className={`block text-[10px] font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                  Phong cách vẽ
                </span>
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 max-w-full">
                  {COMIC_ART_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setArtStyle(st.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        artStyle === st.id
                          ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                          : isDark
                          ? "bg-slate-950 border-slate-700 text-slate-300"
                          : "bg-white border-pink-200 text-[#6B2D50]"
                      }`}
                    >
                      {st.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              {productionMode === "quick_page" && (
                <div className="space-y-1">
                  <span className={`block text-[10px] font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                    Số khung &amp; Số trang
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className={`flex flex-wrap items-center gap-1 px-2 py-1 rounded-lg border text-xs ${subtleSurface}`}>
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#E91E8C]" />
                      {[1, 2, 3, 4, 6, 8].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => {
                            setPanelCount(n);
                            if (n <= 3 || webtoonMode) setLayoutTemplate(resolveLayoutForPanelCount(n, "manga_dynamic"));
                            else if (n === 4) setLayoutTemplate("grid_2x2");
                            else if (n >= 6) setLayoutTemplate("grid_3x2");
                          }}
                          className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                            panelCount === n ? "bg-[#E91E8C] text-white" : isDark ? "text-slate-300" : "text-[#6B2D50]"
                          }`}
                        >
                          {n} ô{n === 2 && " · Webtoon"}
                        </button>
                      ))}
                    </div>

                    {/* Chọn số trang nối tiếp (hỗ trợ tạo 8-24+ ảnh trọn chương hoặc tập dài!) */}
                    <div
                      className={`flex flex-wrap items-center gap-1 px-2 py-1 rounded-lg border text-xs ${subtleSurface}`}
                      title="Chia thành nhiều trang nối tiếp để tạo 8-24+ khung mà vẫn nhẹ RAM/điện thoại"
                    >
                      {(sourceMode === "one_prompt"
                        ? [
                            { n: 1, label: "1 trang" },
                            { n: 2, label: "2 trang" },
                            { n: 3, label: "3 trang" },
                            { n: 5, label: "5 trang" },
                          ]
                        : [
                            { n: 1, label: "1 trang" },
                            { n: 2, label: "2 trang" },
                            { n: 4, label: "Trọn chương (4 tr)" },
                          ]
                      ).map((opt) => (
                        <button
                          key={opt.n}
                          type="button"
                          onClick={() => setTargetPages(opt.n)}
                          className={`px-2 py-0.5 rounded font-bold cursor-pointer whitespace-nowrap ${
                            targetPages === opt.n ? "bg-[#E91E8C] text-white" : isDark ? "text-slate-300" : "text-[#6B2D50]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* [V35-G3] Chọn bộ não Biên kịch Mangaka & Chất lượng GPU (ẩn thuật ngữ kỹ thuật ở chế độ Cơ bản, giữ nguyên giá trị đang chọn) */}
              {experienceMode === "advanced" && (
                <>
                  <div className="space-y-1">
                    <span className={`block text-[10px] font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                      Biên kịch AI
                    </span>
                    <div className={`flex items-center gap-1 p-0.5 rounded-lg border text-[11px] ${subtleSurface}`}>
                      <button
                        type="button"
                        onClick={() => setScriptQualityMode("mangaka_hybrid")}
                        className={`px-2 py-1 rounded-md font-bold cursor-pointer ${
                          scriptQualityMode === "mangaka_hybrid" ? "bg-[#E91E8C] text-white" : isDark ? "text-slate-300" : "text-[#6B2D50]"
                        }`}
                        title="Ưu tiên LLM lớn (Gemini/Groq 70B) viết thoại tự nhiên có nhịp thở (timeout 8s tự lùi về Local 4B)"
                      >
                        Mangaka AI lớn
                      </button>
                      <button
                        type="button"
                        onClick={() => setScriptQualityMode("local_offline")}
                        className={`px-2 py-1 rounded-md font-bold cursor-pointer ${
                          scriptQualityMode === "local_offline" ? "bg-[#E91E8C] text-white" : isDark ? "text-slate-300" : "text-[#6B2D50]"
                        }`}
                        title="Chạy 100% Local lumina-story:4b (Offline 0đ)"
                      >
                        Offline 4B
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className={`block text-[10px] font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                      Chất lượng GPU
                    </span>
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <input type="checkbox" className="accent-[#E91E8C]" checked={adaptiveResolution}
                        onChange={e => setAdaptiveResolution(e.target.checked)} />
                      {adaptiveResolution ? "Tự chỉnh độ phân giải theo ô" : "Bản in · mọi ô ~1 MP"}
                    </label>
                    {productionMode === "quick_page" && (
                      <div className={`flex items-center gap-1 p-0.5 rounded-lg border text-[11px] ${subtleSurface}`}>
                        <button
                          type="button"
                          data-testid="gpu-quality-draft"
                          onClick={() => setRenderQuality("draft")}
                          className={`px-2 py-1 rounded-md font-bold cursor-pointer ${
                            renderQuality === "draft" ? "bg-[#E91E8C] text-white" : isDark ? "text-slate-300" : "text-[#6B2D50]"
                          }`}
                          title="Nháp nhanh 12 bước (~9 giây/khung) — hội tụ đủ bố cục & khuôn mặt rồi bấm Nâng Siêu Nét"
                        >
                          Nháp (~9s)
                        </button>
                        <button
                          type="button"
                          data-testid="gpu-quality-fast"
                          onClick={() => setRenderQuality("fast")}
                          className={`px-2 py-1 rounded-md font-bold cursor-pointer ${
                            renderQuality === "fast" ? "bg-[#E91E8C] text-white" : isDark ? "text-slate-300" : "text-[#6B2D50]"
                          }`}
                          title="DPM++ 2M SDE Karras 16 bước (~14 giây/khung, nét vẽ & khuôn mặt sắc bén)"
                        >
                          Nhanh Nét (~14s)
                        </button>
                        <button
                          type="button"
                          data-testid="gpu-quality-ultra"
                          onClick={() => setRenderQuality("ultra")}
                          className={`px-2 py-1 rounded-md font-bold cursor-pointer ${
                            renderQuality === "ultra" ? "bg-[#E91E8C] text-white" : isDark ? "text-slate-300" : "text-[#6B2D50]"
                          }`}
                          title="DPM++ 2M SDE Karras 22 bước + Tinh chỉnh khuôn mặt (~18 giây/khung)"
                        >
                          Siêu Nét (~18s)
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {productionMode === "quick_page" && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={analyzing || renderingAll || composing}
                  onClick={() => runScriptGeneration()}
                  className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border disabled:opacity-50 cursor-pointer ${
                    isDark
                      ? "bg-slate-800 border-slate-700 text-pink-300 hover:bg-slate-700"
                      : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
                  }`}
                >
                  {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                  Chỉ tạo kịch bản
                </button>

                <button
                  type="button"
                  disabled={analyzing || renderingAll || composing}
                  onClick={handleOneClickFullComic}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {autoPipelineStage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                  {autoPipelineStage
                    ? "Đang tạo trọn bộ..."
                    : targetPages > 1
                    ? `Tạo ${targetPages} Trang (${targetPages * panelCount} khung)`
                    : "Tạo Trọn Bộ Truyện Tranh (1 Bấm)"}
                </button>
              </div>
            )}
          </div>

          {activeProject && productionMode === "chapter_production" && (() => {
            const targetChapObj =
              projectComicChapters.find((c) => c.id === targetComicChapterId) || null;
            const targetChapPageCount = (activeProject.pages || []).filter(
              (pg) => pg.chapterId === targetComicChapterId
            ).length;
            return (
              <ChapterBeatReviewPanel
                key={`${activeProject.id}:${targetComicChapterId}`}
                projectId={activeProject.id}
                chapterId={targetComicChapterId}
                existingChapter={targetChapObj}
                existingPageCount={targetChapPageCount}
                idea={sourceMode === "one_prompt" ? ideaPrompt : excerpt}
                localOnly={scriptQualityMode === "local_offline"}
                characterProfiles={activeProject.characters ?? []}
                hasSource={sourceMode !== "one_prompt"}
                lockedCharacters={selectedCastIds}
                artStyle={artStyle}
                adaptiveResolution={adaptiveResolution}
                onCreateNextChapter={handleQuickCreateComicChapter}
                onProjectsChanged={onProjectsChanged}
                onRestoreIdea={(prevIdea) => {
                  if (sourceMode === "one_prompt") setIdeaPrompt(prevIdea);
                  else setExcerpt(prevIdea);
                }}
              />
            );
          })()}

          {/* [V36-G3] Ước lượng thời gian thực cho chế độ Tạo trang nhanh */}
          {productionMode === "quick_page" && (() => {
            const totalPanels = targetPages * panelCount;
            const secPerPanel = renderQuality === "ultra" ? 18 : renderQuality === "draft" ? 9 : 14;
            const totalSec = Math.round(targetPages * 8 + totalPanels * secPerPanel);
            const mins = Math.floor(totalSec / 60);
            const secs = totalSec % 60;
            const timeLabel = mins > 0 ? `~${mins} phút ${secs >= 10 ? `${secs}s` : ""}`.trim() : `~${totalSec}s`;
            const qualityLabel =
              renderQuality === "ultra" ? "Siêu Nét" : renderQuality === "draft" ? "Nháp" : "Nhanh Nét";
            const isHeavyBatch = totalPanels >= 12;
            return (
              <div
                data-testid="create-time-estimate"
                className={`px-3 py-2 rounded-xl border text-[11px] flex flex-wrap items-center justify-between gap-2 ${subtleSurface}`}
              >
                <span className={isDark ? "text-slate-300" : "text-[#6B2D50]"}>
                  Ước lượng trên RTX 4060:{" "}
                  <strong className="text-[#E91E8C]">
                    {totalPanels} khung ({targetPages} trang · {qualityLabel}) ≈ {timeLabel}
                  </strong>
                </span>
                {isHeavyBatch && (
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                    Mẹo nhanh nhất: chọn chế độ Nháp (~4s) để duyệt cả bộ trước, rồi bấm ✨ Nâng Siêu Nét các khung ưng ý!
                  </span>
                )}
              </div>
            );
          })()}

          {/* Tiến trình tự động thời gian thực + Xem trang cuốn chiếu (Progressive Preview) */}
          {autoPipelineStage && (
            <div className={`p-3 rounded-xl border flex items-center gap-2.5 text-xs font-bold ${subtleSurface}`}>
              <Loader2 className="w-4 h-4 animate-spin text-[#E91E8C] shrink-0" />
              <span>{autoPipelineStage}</span>
            </div>
          )}
          {progressivePages.length > 0 && (
            <div data-testid="progressive-pages-strip" className={`p-3 rounded-xl border space-y-2 ${subtleSurface}`}>
              <p className={`text-[11px] font-extrabold ${isDark ? "text-pink-300" : "text-[#E91E8C]"}`}>
                Đã hoàn tất trước {progressivePages.length} trang — xem ngay trong lúc GPU tiếp tục vẽ:
              </p>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {progressivePages.map((pg) => (
                  <a
                    key={pg.pageNumber}
                    href={pg.imageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 w-24 rounded-lg overflow-hidden border border-pink-300/60 hover:border-[#E91E8C] transition-colors bg-black/20"
                    title={`Xem trước Trang ${pg.pageNumber}: ${pg.title}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pg.imageUrl} alt={`Trang ${pg.pageNumber}`} className="w-full h-32 object-cover" />
                    <div className="px-1.5 py-1 text-[10px] font-bold text-center truncate">
                      Trang #{pg.pageNumber}
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* BƯỚC 2: DÀN NHÂN VẬT BÓC TÁCH */}
        {extractedChars.length > 0 && (
          <section className={`p-5 rounded-2xl border space-y-3 ${cardSurface}`}>
            <h2 className={`text-sm font-extrabold uppercase tracking-wider flex items-center gap-2 ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
              <UserPlus className="w-4 h-4 text-[#E91E8C]" />
              Nhân Vật Trong Tập Truyện ({extractedChars.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {extractedChars.map((ch, idx) => {
                const lockedMatch = (activeProject?.characters || []).find(
                  (c) =>
                    Boolean(c.avatarUrl) &&
                    (c.name.trim().toLowerCase() === (ch.name || "").trim().toLowerCase() ||
                      c.name.trim().toLowerCase().includes((ch.name || "").trim().toLowerCase()) ||
                      (ch.name || "").trim().toLowerCase().includes(c.name.trim().toLowerCase()))
                );
                return (
                <div key={`${ch.id}_${idx}`} className={`p-3.5 rounded-xl border flex flex-col gap-2 ${subtleSurface}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className={`text-sm font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                        {ch.name}
                      </p>
                      {ch.alias && <p className="text-[11px] font-semibold text-[#E91E8C]">{ch.alias}</p>}
                    </div>
                    {lockedMatch ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                        <CheckCircle2 className="w-3 h-3" /> Đã khóa mặt
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={forgingCharIdx !== null}
                        onClick={() => handleForgeExtractedCharacterBtn(ch, idx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#E91E8C] hover:bg-[#d1177c] text-white cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {forgingCharIdx === idx ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        Vẽ & khóa mặt
                      </button>
                    )}
                  </div>
                  <p className={`text-[11px] line-clamp-2 ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
                    {ch.personality || ch.appearancePromptEn}
                  </p>
                </div>
                );
              })}
            </div>
          </section>
        )}

        {/* [V30-G1] THANH CHUYỂN NHANH TRANG ĐÃ LƯU ĐỂ CHỈNH & VẼ LẠI ẢNH TRANG CŨ */}
        {activeProject && activeProject.pages && activeProject.pages.length > 0 && (
          <div className={`px-4 py-2.5 rounded-2xl border flex flex-wrap items-center gap-2 ${cardSurface}`}>
            <span className={`text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
              <History className="w-3.5 h-3.5 text-[#E91E8C]" /> Chỉnh ảnh trang cũ:
            </span>
            {activeProject.pages.map((pg) => (
              <div key={pg.id} className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => handleLoadSavedPage(pg, false)}
                  className={`px-2.5 py-1 rounded-l-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                    savedPageId === pg.id
                      ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                      : isDark
                      ? "bg-slate-950 border-slate-700 text-slate-300 hover:border-pink-500"
                      : "bg-[#FDF2F8] border-pink-200 text-[#6B2D50] hover:border-[#E91E8C]"
                  }`}
                  title={`Mở lại từng khung của Trang #${pg.pageNumber}: ${pg.title}`}
                >
                  Trang #{pg.pageNumber}
                </button>
                {confirmDeletePageId === pg.id ? (
                  <button
                    type="button"
                    disabled={deletingPageId === pg.id}
                    onClick={() => handleDeleteSavedPage(pg.id)}
                    onMouseLeave={() => setConfirmDeletePageId(null)}
                    data-testid={`confirm-delete-page-${pg.pageNumber}`}
                    className="px-2 py-1 rounded-r-lg text-[10px] font-extrabold bg-red-600 text-white border border-red-600 cursor-pointer disabled:opacity-50"
                    title="Bấm lần nữa để xóa vĩnh viễn trang này"
                  >
                    {deletingPageId === pg.id ? "..." : "Xóa?"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePageId(pg.id)}
                    data-testid={`delete-page-btn-${pg.pageNumber}`}
                    className={`px-1.5 py-1 rounded-r-lg text-[11px] font-bold border border-l-0 transition-colors cursor-pointer ${
                      isDark
                        ? "bg-slate-950 border-slate-700 text-slate-400 hover:text-red-400 hover:border-red-500/60"
                        : "bg-white border-pink-200 text-[#9D5E7B] hover:text-red-600 hover:border-red-300"
                    }`}
                    title={`Xóa riêng Trang #${pg.pageNumber}`}
                    aria-label={`Xóa riêng Trang #${pg.pageNumber}`}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={handleResetDraft}
              className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-pink-300 hover:bg-slate-700"
                  : "bg-white border-pink-200 text-[#E91E8C] hover:bg-pink-50"
              }`}
            >
              <Plus className="w-3 h-3" /> Trang mới
            </button>
          </div>
        )}

        {/* BƯỚC 3: STORYBOARD TỪNG KHUNG */}
        {panels.length > 0 && (
          <section ref={storyboardSectionRef} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className={`text-base font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                  Bảng Phân Cảnh Storyboard ({panels.length} khung — {getArtStyleById(artStyle).shortLabel})
                  {savedPageId && (
                    <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      Đang sửa trang đã lưu
                    </span>
                  )}
                </h2>
                <p className={`text-xs ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                  Chỉnh tự do lời thoại hoặc bấm vẽ lại riêng từng ô (~10–14s), rồi bấm {savedPageId ? "Cập nhật trang trong Kho" : "Lưu trang vào Kho"}.
                  {scriptModelUsed && (
                    <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-500/15 text-[#E91E8C]">
                      Biên kịch: {scriptModelUsed}
                    </span>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(voiceBible?.pronounRules?.length > 0 || continuityLedger?.lastDialogues?.length > 0) && (
                  <button
                    type="button"
                    onClick={() => setShowDirectorPreview((v) => !v)}
                    data-testid="director-preview-toggle"
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                      showDirectorPreview
                        ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                        : isDark
                        ? "bg-slate-800 border-slate-700 text-pink-300 hover:bg-slate-700"
                        : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    {showDirectorPreview ? "Ẩn Sổ Đạo Diễn" : "Sổ Xưng Hô & Trí Nhớ"}
                  </button>
                )}
                {savedPageId && hasPreviousSnapshot && (
                  <button
                    type="button"
                    disabled={restoringPage || renderingAll || composing}
                    onClick={handleRestorePreviousVersion}
                    data-testid="create-restore-snapshot-btn"
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border disabled:opacity-50 cursor-pointer ${
                      isDark
                        ? "bg-amber-950/50 border-amber-700/70 text-amber-300 hover:bg-amber-900/50"
                        : "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100"
                    }`}
                    title="Hoàn tác về bản đã lưu ngay trước lần cập nhật gần nhất"
                  >
                    {restoringPage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <History className="w-3.5 h-3.5" />}
                    Khôi phục bản lưu trước
                  </button>
                )}
                <button
                  type="button"
                  disabled={renderingAll || renderingPanelIdx !== null}
                  onClick={handleResetDraft}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border disabled:opacity-50 cursor-pointer ${
                    isDark
                      ? "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                      : "bg-white border-pink-200 text-[#6B2D50] hover:bg-pink-50"
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Làm mới nháp
                </button>
                {panels.some((p) => Boolean(p.imageUrl)) && (
                  <button
                    type="button"
                    disabled={renderingAll || renderingPanelIdx !== null}
                    onClick={handleRefineAllPanels}
                    data-testid="refine-all-panels-btn"
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border disabled:opacity-50 cursor-pointer ${
                      isDark
                        ? "bg-slate-800 border-pink-500/50 text-pink-300 hover:bg-slate-700"
                        : "bg-[#FDF2F8] border-pink-300 text-[#E91E8C] hover:bg-pink-100"
                    }`}
                    title="Nâng Siêu Nét toàn bộ các khung đã vẽ mà giữ nguyên 100% bố cục & góc máy"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Nâng Siêu Nét cả trang
                  </button>
                )}
                <button
                  type="button"
                  disabled={renderingAll || renderingPanelIdx !== null}
                  onClick={handleRenderAllPanels}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {renderingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {renderingAll ? "Đang vẽ từng khung..." : `Vẽ lại tất cả ${panels.length} khung`}
                </button>
              </div>
            </div>

            {/* [V35-G3] Director Preview — Xem nhanh Bảng Xưng Hô, Đạo Cụ & Sổ Trí Nhớ Sống trước khi đốt GPU */}
            {showDirectorPreview && (voiceBible || continuityLedger) && (
              <div
                data-testid="director-preview-panel"
                className={`p-4 rounded-2xl border grid grid-cols-1 md:grid-cols-2 gap-3 text-xs ${subtleSurface}`}
              >
                <div className="space-y-1.5">
                  <p className={`font-extrabold uppercase tracking-wider text-[11px] ${isDark ? "text-pink-300" : "text-[#E91E8C]"}`}>
                    Bảng Xưng Hô &amp; Khẩu Khí ({voiceBible?.pronounRules?.length || 0} cặp)
                  </p>
                  {voiceBible?.pronounRules?.length > 0 ? (
                    <ul className="space-y-1 text-[11px]">
                      {voiceBible.pronounRules.map((r: any, i: number) => (
                        <li key={i} className={isDark ? "text-slate-200" : "text-[#1A0A14]"}>
                          <strong>{r.speaker}</strong> → <strong>{r.listener}</strong>: xưng &ldquo;{r.selfPronoun}&rdquo;, gọi &ldquo;{r.otherPronoun}&rdquo;
                          {r.toneVi ? <span className="opacity-75"> ({r.toneVi})</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px] opacity-70">Tự động suy luận theo vai vế nhân vật trong kịch bản.</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <p className={`font-extrabold uppercase tracking-wider text-[11px] ${isDark ? "text-pink-300" : "text-[#E91E8C]"}`}>
                    Sổ Trí Nhớ Sống &amp; Dấu Vết Cơ Thể
                  </p>
                  {continuityLedger?.physicalStates?.length > 0 && (
                    <p className={`text-[11px] ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
                      <strong>Trạng thái:</strong>{" "}
                      {continuityLedger.physicalStates.map((s: any) => `${s.character}: ${s.conditionVi}`).join(" • ")}
                    </p>
                  )}
                  {continuityLedger?.lastDialogues?.length > 0 && (
                    <p className={`text-[11px] ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
                      <strong>Thoại cuối nối mạch:</strong>{" "}
                      {continuityLedger.lastDialogues.map((d: any) => `${d.speaker}: "${d.text}"`).join(" / ")}
                    </p>
                  )}
                  {voiceBible?.propAnchorsEn?.length > 0 && (
                    <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                      <strong>Đạo cụ khóa:</strong> {voiceBible.propAnchorsEn.join(" • ")}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {panels.map((panel, idx) => {
                const isRenderingThis = renderingPanelIdx === idx;
                return (
                  <article key={panel.panelNumber} className={`rounded-2xl border p-4 flex flex-col sm:flex-row gap-4 ${cardSurface}`}>
                    <div className="w-full sm:w-52 shrink-0 flex flex-col gap-2">
                      <div className="relative aspect-[3/4] rounded-xl overflow-hidden border border-pink-200/40 bg-slate-950 flex items-center justify-center">
                        {panel.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={panel.imageUrl}
                            alt={`Khung ${panel.panelNumber}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="p-4 text-center space-y-2">
                            <span className="inline-flex w-8 h-8 rounded-full bg-[#E91E8C]/20 text-[#E91E8C] items-center justify-center font-extrabold text-sm">
                              {panel.panelNumber}
                            </span>
                            <p className="text-[11px] text-slate-400">{panel.cameraShot}</p>
                          </div>
                        )}
                        {isRenderingThis && (
                          <div className="absolute inset-0 bg-black/65 flex flex-col items-center justify-center gap-2 text-white">
                            <Loader2 className="w-6 h-6 animate-spin text-[#E91E8C]" />
                            <span className="text-xs font-bold">Đang vẽ khung #{panel.panelNumber}...</span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={renderingAll || renderingPanelIdx !== null}
                        onClick={() => renderPanelDirect(panel, idx)}
                        className={`w-full py-1.5 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                          isDark
                            ? "bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
                            : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
                        }`}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {panel.imageUrl ? "Vẽ lại riêng khung này" : "Vẽ khung này"}
                      </button>
                      {panel.imageUrl && (
                        <button
                          type="button"
                          disabled={renderingAll || renderingPanelIdx !== null}
                          onClick={() => refinePanelDirect(panel, idx)}
                          data-testid={`refine-panel-btn-${panel.panelNumber}`}
                          className={`w-full py-1.5 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            isDark
                              ? "bg-pink-950/40 border-pink-500/50 text-pink-300 hover:bg-pink-900/40"
                              : "bg-white border-pink-300 text-[#E91E8C] hover:bg-pink-50"
                          }`}
                          title="Giữ nguyên bố cục & góc máy, nâng độ nét lineart + chi tiết khuôn mặt (~6s)"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Nâng Siêu Nét (giữ bố cục)
                        </button>
                      )}
                      {panel.previousImageUrl && panel.previousImageUrl !== panel.imageUrl && (
                        <button
                          type="button"
                          disabled={renderingAll || renderingPanelIdx !== null}
                          onClick={() => {
                            setPanels((prev) =>
                              prev.map((p, i) =>
                                i === idx
                                  ? { ...p, imageUrl: p.previousImageUrl, previousImageUrl: p.imageUrl }
                                  : p
                              )
                            );
                            toast.info(`Đã hoàn tác ảnh khung #${panel.panelNumber}.`);
                          }}
                          data-testid={`undo-panel-btn-${panel.panelNumber}`}
                          className={`w-full py-1 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 ${
                            isDark
                              ? "bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800"
                              : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <RotateCcw className="w-3 h-3" />
                          Hoàn tác ảnh trước
                        </button>
                      )}
                      {Array.isArray(panel.panelReview) && panel.panelReview.length > 0 && (
                        <div
                          data-testid={`panel-review-box-${panel.panelNumber}`}
                          className={`w-full p-2 rounded-lg border text-[11px] leading-snug ${
                            isDark
                              ? "bg-amber-950/40 border-amber-500/40 text-amber-200"
                              : "bg-amber-50 border-amber-300 text-amber-900"
                          }`}
                        >
                          <div className="font-bold mb-0.5">Hậu kiểm ({panel.panelReview.length} cảnh báo):</div>
                          {panel.panelReview.map((f, fi) => (
                            <div key={fi}>• {f.evidence || f.code}</div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex-1 flex flex-col gap-2.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#E91E8C]/15 text-[#E91E8C]">
                            Khung #{panel.panelNumber} • {panel.cameraShot}
                          </span>
                          {panel.sceneType && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                panel.sceneType === "combat"
                                  ? "bg-red-500/15 text-red-500"
                                  : panel.sceneType === "object"
                                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                  : panel.sceneType === "phenomenon"
                                  ? "bg-purple-500/15 text-purple-600 dark:text-purple-400"
                                  : panel.sceneType === "creature"
                                  ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
                                  : panel.sceneType === "scenery"
                                  ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                                  : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {panel.sceneType === "combat"
                                ? "Giao tranh"
                                : panel.sceneType === "object"
                                ? "Vật thể"
                                : panel.sceneType === "phenomenon"
                                ? "Hiện tượng"
                                : panel.sceneType === "creature"
                                ? "Quái thú"
                                : panel.sceneType === "scenery"
                                ? "Bối cảnh"
                                : "Nhân vật"}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {typeof panel.facesCount === "number" && panel.facesCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-500">
                              <ScanFace className="w-3 h-3" /> Đã né {panel.facesCount} mặt
                            </span>
                          )}
                          {panel.provider && (
                            <span className={`text-[10px] font-mono ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                              {panel.provider}
                            </span>
                          )}
                        </div>
                      </div>

                      {panel.sceneDescriptionVi && (
                        <p className={`text-xs font-medium ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
                          {panel.sceneDescriptionVi}
                        </p>
                      )}

                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPromptPanels((prev) => ({ ...prev, [idx]: !prev[idx] }))
                          }
                          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider cursor-pointer ${
                            isDark ? "text-slate-400 hover:text-pink-300" : "text-[#9D5E7B] hover:text-[#E91E8C]"
                          }`}
                        >
                          {expandedPromptPanels[idx] ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                          Chỉnh prompt AI (Nâng cao)
                        </button>
                        {expandedPromptPanels[idx] && (
                          <textarea
                            value={panel.imagePromptEn}
                            onChange={(e) =>
                              setPanels((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, imagePromptEn: e.target.value } : p))
                              )
                            }
                            rows={3}
                            className={`mt-1 w-full p-2 rounded-lg text-[11px] font-mono border resize-y focus:outline-none ${
                              isDark
                                ? "bg-slate-950 border-slate-700 text-slate-200"
                                : "bg-[#FAFAFA] border-pink-100 text-[#1A0A14]"
                            }`}
                          />
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${isDark ? "text-pink-400" : "text-[#E91E8C]"}`}>
                            Lời thoại ({panel.bubbles.length})
                            {panel.combatPhase && (
                              <span className="px-1.5 py-0.5 rounded bg-pink-500/15 text-[9px] font-extrabold">
                                {panel.combatPhase === "inhale"
                                  ? "Nhịp: Hít sâu"
                                  : panel.combatPhase === "motion"
                                  ? "Nhịp: Xuất chiêu"
                                  : panel.combatPhase === "impact"
                                  ? "Nhịp: Va chạm"
                                  : "Nhịp: Thở ra"}
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setPanels((prev) =>
                                prev.map((p, i) =>
                                  i === idx
                                    ? {
                                        ...p,
                                        isSilentPanel: !p.isSilentPanel,
                                        bubbles: !p.isSilentPanel
                                          ? p.bubbles.filter((bb) => bb.shape === "sfx")
                                          : p.bubbles,
                                      }
                                    : p
                                )
                              )
                            }
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                              panel.isSilentPanel
                                ? "bg-slate-800 text-white border-slate-700"
                                : isDark
                                ? "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"
                                : "bg-white border-pink-200 text-[#9D5E7B] hover:border-[#E91E8C]"
                            }`}
                            title="Khung Im Lặng (chỉ giữ hình & SFX để tạo khoảng lặng điện ảnh)"
                          >
                            {panel.isSilentPanel ? "Đang Im Lặng" : "Đặt Im Lặng"}
                          </button>
                        </div>
                        {panel.bubbles.map((b, bIdx) => (
                          <input
                            key={b.id}
                            type="text"
                            value={b.text}
                            onChange={(e) =>
                              setPanels((prev) =>
                                prev.map((p, i) =>
                                  i === idx
                                    ? {
                                        ...p,
                                        bubbles: p.bubbles.map((bb, j) =>
                                          j === bIdx ? { ...bb, text: e.target.value } : bb
                                        ),
                                      }
                                    : p
                                )
                              )
                            }
                            placeholder="Nhập lời thoại tiếng Việt..."
                            className={`w-full px-2.5 py-1.5 rounded-lg text-xs border focus:outline-none ${
                              isDark
                                ? "bg-slate-950 border-slate-700 text-white focus:border-pink-500"
                                : "bg-white border-pink-200 text-[#1A0A14] focus:border-[#E91E8C]"
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* BƯỚC 4: GHÉP TRANG, MỞ CANVAS & TẠO TẬP TIẾP THEO */}
            <div className={`p-5 rounded-2xl border space-y-4 ${cardSurface}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className={`text-sm font-extrabold flex items-center gap-2 ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                    <LayoutGrid className="w-4 h-4 text-[#E91E8C]" />
                    Ghép Trang Truyện Tranh, Chỉnh Bóng Thoại & Sáng Tác Tập Tiếp Theo
                  </h3>
                  <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                    Tất cả bóng thoại đã được ONNX đặt né mặt và xoay đuôi trỏ sẵn — mở Canvas để tinh chỉnh hoặc tải PNG ngay.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {COMIC_LAYOUT_OPTIONS.filter(o => !o.id.startsWith("webtoon_") || o.id === "webtoon_vertical" || o.recommendedPanels === panels.length).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLayoutTemplate(opt.id as typeof layoutTemplate)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      layoutTemplate === opt.id
                        ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                        : isDark
                        ? "bg-slate-950 border-slate-800 text-slate-300 hover:border-pink-500"
                        : "bg-[#FDF2F8] border-pink-200 text-[#1A0A14] hover:border-[#E91E8C]"
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.name}</p>
                    <p
                      className={`text-[10px] mt-1 ${
                        layoutTemplate === opt.id ? "text-pink-100" : isDark ? "text-slate-400" : "text-[#6B2D50]"
                      }`}
                    >
                      {opt.description}
                    </p>
                  </button>
                ))}
              </div>

              <div role="status" className="rounded-xl border border-pink-400/50 p-3 text-xs leading-5">
                <p className="font-bold">Lưu vào Kho · {saveTarget}</p>
                <p>{savedPageId ? "Cập nhật trang "+(savedPage?.pageNumber ?? "đã chọn") : "Ghép các khung đã vẽ thành một trang"}.
                  {" "}Cả hai nút đều lưu vào Kho. Chọn “Lưu và biên tập” để chỉnh lời thoại ngay sau khi lưu.</p>
                <p>Tải ảnh chỉ lưu tệp về máy. Bản nháp trên trình duyệt chưa đồng bộ vào Kho.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={composing || panels.every((p) => !p.imageUrl)}
                  onClick={() => handleComposeAndSavePage(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {composing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paintbrush className="w-4 h-4" />}
                  {composing ? "Đang lưu vào Kho…" : "Lưu và biên tập"}
                </button>

                <button
                  type="button"
                  disabled={composing || panels.every((p) => !p.imageUrl)}
                  onClick={() => handleComposeAndSavePage(false)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border disabled:opacity-50 cursor-pointer ${
                    isDark
                      ? "bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
                      : "bg-white border-pink-200 text-[#1A0A14] hover:bg-pink-50"
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  {savedPageId ? "Cập nhật trang trong Kho" : "Lưu trang vào Kho"}
                </button>

                {clientCaps?.canCanvasCompose && (
                  <button
                    type="button"
                    disabled={clientDownloading || panels.every((p) => !p.imageUrl)}
                    onClick={handleClientQuickDownload}
                    data-testid="create-client-compose-download-btn"
                    className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border disabled:opacity-50 cursor-pointer ${
                      isDark
                        ? "bg-slate-950 border-slate-700 text-emerald-300 hover:border-emerald-500"
                        : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                    }`}
                    title="Ghép khung & in bóng thoại ngay bằng Canvas của máy bạn (0% CPU máy chủ)"
                  >
                    {clientDownloading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    {clientDownloading ? "Đang ghép trên máy..." : "Tải nhanh (Máy khách)"}
                  </button>
                )}

                {composedUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        pushToCanvasEditor(rawComposedUrl || composedUrl, composedBounds, panels, {
                          studioPageId: savedPageId || undefined,
                          studioProjectId: activeProject?.id,
                          finalComposedUrl: composedUrl,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                    >
                      <Paintbrush className="w-4 h-4" /> Mở trang trên Canvas
                    </button>
                    <a
                      href={composedUrl}
                      download={`${comicTitle || "lumina-comic"}.jpg`}
                      className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border ${
                        isDark
                          ? "bg-slate-950 border-slate-700 text-pink-300"
                          : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C]"
                      }`}
                    >
                      <Download className="w-4 h-4" /> Tải trang đã ghép
                    </a>
                    <button
                      type="button"
                      onClick={handleStartNextEpisode}
                      className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                        isDark
                          ? "bg-slate-800 border-pink-500/60 text-pink-300 hover:bg-pink-600 hover:text-white"
                          : "bg-white border-[#E91E8C] text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white"
                      }`}
                    >
                      Sáng tác Tập {episodeNumber + 1} tiếp theo <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>

              {composedUrl && (
                <div className="pt-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={composedUrl}
                    alt="Trang truyện tranh đã ghép"
                    className="max-h-[560px] mx-auto rounded-xl border border-pink-200/40 shadow-lg object-contain"
                  />
                </div>
              )}
            </div>
          </section>
        )}
        {/* THƯ VIỆN TRANG TRUYỆN ĐÃ LƯU (MỞ LẠI BẤT KỲ LÚC NÀO — KHÔNG LO QUÊN LƯU / MẤT DỮ LIỆU) */}
        {activeProject && activeProject.pages && activeProject.pages.length > 0 && (
          <section className={`p-5 rounded-2xl border space-y-3 ${cardSurface}`}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className={`text-sm font-extrabold flex items-center gap-2 ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                  <History className="w-4 h-4 text-[#E91E8C]" />
                  Thư Viện Trang Truyện Đã Lưu ({activeProject.pages.length} trang)
                </h2>
                <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                  Các trang dưới đây đã lưu vào Kho. Mở lại để sửa khung tranh hoặc biên tập lời thoại.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[...activeProject.pages].reverse().map((pg) => (
                <div key={pg.id} className={`p-3 rounded-xl border flex items-center gap-3 ${subtleSurface}`}>
                  <div className="w-16 h-20 rounded-lg overflow-hidden border border-pink-200/40 bg-slate-900 shrink-0">
                    {pg.composedImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={pg.composedImageUrl} alt={pg.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400">
                        Trang #{pg.pageNumber}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className={`text-xs font-extrabold truncate ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                      {pg.chapterId ? "Chương "+(projectComicChapters.find(c=>c.id===pg.chapterId)?.chapterNumber ?? pg.chapterNumber ?? "cũ") : "Chưa phân chương"} · Trang {pg.pageNumber} • {pg.title}
                    </p>
                    <p className={`text-[10px] ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                      Bố cục: {pg.layoutTemplate}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleLoadSavedPage(pg, false)}
                        className={`px-2 py-1 rounded-md text-[10px] font-bold border cursor-pointer ${
                          isDark
                            ? "bg-slate-900 border-slate-700 text-slate-200 hover:border-pink-500"
                            : "bg-white border-pink-200 text-[#6B2D50] hover:border-[#E91E8C]"
                        }`}
                      >
                        Mở Storyboard
                      </button>
                      {pg.composedImageUrl && (
                        <button
                          type="button"
                          onClick={() => handleLoadSavedPage(pg, true)}
                          className="px-2 py-1 rounded-md text-[10px] font-bold bg-[#E91E8C] hover:bg-[#d1177c] text-white cursor-pointer"
                        >
                          Mở Canvas
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
