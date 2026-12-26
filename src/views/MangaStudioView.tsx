"use client";

import { EditorChapterPicker } from "@/components/studio/EditorChapterPicker";
import { hasUnsavedPages, needsSave } from "@/lib/studio/editor-chapter";
import NextImage from "next/image";
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import { canvasDraftKey,checkCanvas } from "@/lib/studio/canvas-quality";
import { chooseSource } from "@/lib/bubble-translation";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Sparkles,
  Save,
  Plus,
  Trash2,
  CheckCircle2,
  Loader2,
  ZoomIn,
  ZoomOut,
  Layers,
  Languages,
  Type,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Zap,
  SlidersHorizontal,
  BookOpen,
  ArrowLeftRight,
  ChevronDown,
  Upload,
  Download,
  BookMarked,
  Columns2,
  Send,
  Undo2,
  Redo2,
  Copy,
  Wand2,
  Check,
  Volume2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  FolderHeart,
  Clapperboard,
} from "lucide-react";
import {
  TextBubble,
  MangaPageResultData,
  MangaTranslationJobData,
  BubbleShape,
  BubbleTail,
} from "@/models/mangaStudio";
import { SOURCE_LANGUAGES, TARGET_LANGUAGES } from "@/lib/manga-translator/languages";
import { StudioGlossaryModal } from "@/components/StudioGlossaryModal";
import { MangaCompareSlider } from "@/components/MangaCompareSlider";
import { StudioBubbleOverlay, ResizeCorner } from "@/components/studio/StudioBubbleOverlay";
import { renderBubblesToDataUrl } from "@/lib/studio/canvas-renderer";
import { StudioDubbingPlayer } from "@/components/studio/StudioDubbingPlayer";
import { extractInternetMangaDubbingLines } from "@/lib/studio/dubbing";
import { toast } from "sonner";

interface MangaStudioViewProps {
  chapterId?: string;
  initialStoryId?: string;
  externalPages?: MangaPageResultData[] | null;
  externalTitle?: string;
  embedded?: boolean;
}

// Chuyển đổi URL ảnh để vượt qua chặn hotlink của các server truyện tranh
const getSafeImageUrl = (rawUrl: string | null | undefined): string => {
  if (!rawUrl) return "";
  const url = rawUrl.trim();
  if (url.startsWith("data:")) return url;
  if (url.startsWith("http://localhost:3000/") || url.startsWith("http://127.0.0.1:3000/")) {
    return url.replace(/^http:\/\/(localhost|127\.0\.0\.1):3000/, "");
  }
  if (url.startsWith("/uploads/")) return `/api${url}`;
  if (url.startsWith("/api/proxy") || url.startsWith("/")) return url;
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return `/api/proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
};

export const MangaStudioView: React.FC<MangaStudioViewProps> = (props) => {
  const {data,status}=useSession();
  const owner=(data?.user as {id?:string})?.id;
  if(status==="loading" || (status==="authenticated" && !owner)) return <p role="status">Đang mở Canvas…</p>;
  return <CanvasWorkspace key={canvasDraftKey(owner)} {...props} owner={owner}/>;
};

const CanvasWorkspace: React.FC<MangaStudioViewProps & {owner?:string}> = ({
  owner,
  chapterId,
  initialStoryId,
  externalPages,
  externalTitle,
  embedded = false,
}) => {
  const router = useRouter();
  const storageKey=canvasDraftKey(owner);
  const [preview,setPreview]=useState<{src:string;before?:string;warnings:string[];blocked:boolean;page:MangaPageResultData;save:boolean}>();
  const previewDialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{if(preview) previewDialog.current?.showModal();},[preview]);
  const [picker, setPicker] = useState<{project?:string; chapter?:string}>();
  useEffect(()=>{
    if(!embedded || chapterId) return;
    const project=new URLSearchParams(window.location.search).get("editProject");
    if(project) setPicker({project});
  },[embedded,chapterId]);
  const [job, setJob] = useState<MangaTranslationJobData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [restoringSnapshot, setRestoringSnapshot] = useState<boolean>(false);
  const [translating, setTranslating] = useState<boolean>(false);
  const [isScanningCurrentPage, setIsScanningCurrentPage] = useState<boolean>(false);
  const [isBatchScanning, setIsBatchScanning] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const pageAbortRef = useRef<AbortController | null>(null);
  const [scanSeconds,setScanSeconds]=useState(0);
  const [scanMessage,setScanMessage]=useState("");
  const [scanError,setScanError]=useState("");
  useEffect(()=>()=>{
    pageAbortRef.current?.abort();
    batchAbortRef.current?.abort();
  },[]);
  useEffect(()=>{
    if(!isScanningCurrentPage && !isBatchScanning) return;
    const start=Date.now();
    const interval=setInterval(()=>setScanSeconds(Math.floor((Date.now()-start)/1000)),1000);
    return ()=>clearInterval(interval);
  },[isScanningCurrentPage,isBatchScanning]);
  const [isApplyingRender, setIsApplyingRender] = useState<boolean>(false);
  const [rewritingMode, setRewritingMode] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<TextBubble[][]>([]);
  const [redoStack, setRedoStack] = useState<TextBubble[][]>([]);
  const undoStackRef = useRef<TextBubble[][]>([]);
  const redoStackRef = useRef<TextBubble[][]>([]);
  useEffect(() => {
    undoStackRef.current = undoStack;
  }, [undoStack]);
  useEffect(() => {
    redoStackRef.current = redoStack;
  }, [redoStack]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  // Quay lại trang: nếu vào từ /read/ thì về lại /read/, nếu vào từ trang chủ thì về trang chủ / lịch sử trước đó
  const handleBack = () => {
    if (chapterId) {
      const targetStoryId = initialStoryId || job?.storyId;
      if (targetStoryId) {
        router.push(`/read/${targetStoryId}/${chapterId}`);
        return;
      }
      if (typeof document !== "undefined" && document.referrer && document.referrer.includes("/read/")) {
        window.location.href = document.referrer;
        return;
      }
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/");
  };

  const [sourceLang, setSourceLang] = useState<string>("vi");
  const [targetLang, setTargetLang] = useState<string>("en");
  const [activeSidebarTab, setActiveSidebarTab] = useState<"translations" | "properties">("translations");
  const [isGlossaryOpen, setIsGlossaryOpen] = useState(false);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [partialMissingByPage, setPartialMissingByPage] = useState<Record<number, string[]>>({});
  // "clean": hiển thị ảnh thật đã thay chữ thẳng trong lòng bong bóng (0 khung hộp đè)
  // "edit": hiển thị nền đã tẩy chữ + lớp chữ trong suốt cho phép kéo thả & sửa tay
  const [studioViewMode, setStudioViewMode] = useState<"clean" | "edit">("clean");

  // Đồng bộ theme với hệ thống Lumina
  const [theme, setTheme] = useState<'dark' | 'light'>('light');

  useEffect(() => {
    const checkIsDark = (): boolean => {
      if (typeof document === 'undefined') return false;
      const root = document.documentElement;
      if (root.classList.contains('dark')) return true;
      if (root.getAttribute('data-theme') === 'dark') return true;
      if (root.classList.contains('light') || root.getAttribute('data-theme') === 'light') return false;
      const saved = localStorage.getItem('lumina_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return false;
    };

    setTheme(checkIsDark() ? 'dark' : 'light');

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const t = detail?.activeTheme || detail?.theme;
      if (t === 'dark' || t === 'light') setTheme(t);
      else setTheme(checkIsDark() ? 'dark' : 'light');
    };
    window.addEventListener('lumina-theme-change', handler);

    const obs = new MutationObserver(() => {
      setTheme(checkIsDark() ? 'dark' : 'light');
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

    return () => {
      window.removeEventListener('lumina-theme-change', handler);
      obs.disconnect();
    };
  }, []);

  const isDark = theme === 'dark';

  // Đảo chiều ngôn ngữ nguồn và đích như Google Dịch
  const handleSwapLanguages = () => {
    if (sourceLang === "auto") {
      setSourceLang(targetLang);
      setTargetLang(targetLang === "vi" ? "en" : "vi");
    } else {
      const temp = sourceLang;
      setSourceLang(targetLang);
      setTargetLang(temp);
    }
  };

  const [currentPageIndex, setCurrentPageIndex] = useState<number>(0);
  const [showMangaDubbing, setShowMangaDubbing] = useState<boolean>(false);
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  // [V18-MobileFix] Tách 3 tab gọn trên điện thoại (< lg) tránh 3 cột ép ngang làm vỡ chữ
  const [mobilePanel, setMobilePanel] = useState<"pages" | "canvas" | "inspector">("canvas");
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [showInpainted, setShowInpainted] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);

  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ===== KÉO THẢ BONG BÓNG DỊCH =====
  // Ref lưu trạng thái drag hiện tại (không dùng state để tránh re-render thừa)
  const dragStateRef = useRef<{
    bubbleId: string;
    startMouseX: number;
    startMouseY: number;
    startBubbleX: number;
    startBubbleY: number;
    containerW: number;
    containerH: number;
  } | null>(null);

  // Ref lưu trạng thái resize 4 góc khung thoại
  const resizeStateRef = useRef<{
    bubbleId: string;
    corner: ResizeCorner;
    startMouseX: number;
    startMouseY: number;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    containerW: number;
    containerH: number;
  } | null>(null);

  // Hàm bắt đầu kéo bóng thoại
  const handleBubbleMouseDown = useCallback((
    e: React.MouseEvent,
    bubble: TextBubble
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const imgEl = e.currentTarget.parentElement as HTMLDivElement;
    const containerW = imgEl?.offsetWidth || 1;
    const containerH = imgEl?.offsetHeight || 1;

    dragStateRef.current = {
      bubbleId: bubble.id,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startBubbleX: bubble.x,
      startBubbleY: bubble.y,
      containerW,
      containerH,
    };

    setSelectedBubbleId(bubble.id);
  }, []);

  const handleResizeMouseDown = useCallback((
    e: React.MouseEvent,
    bubble: TextBubble,
    corner: ResizeCorner
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const bubbleEl = e.currentTarget.parentElement as HTMLDivElement;
    const overlayEl = bubbleEl?.parentElement as HTMLDivElement;
    const containerW = overlayEl?.offsetWidth || 1;
    const containerH = overlayEl?.offsetHeight || 1;

    resizeStateRef.current = {
      bubbleId: bubble.id,
      corner,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startX: bubble.x,
      startY: bubble.y,
      startW: bubble.width,
      startH: bubble.height,
      containerW,
      containerH,
    };

    setSelectedBubbleId(bubble.id);
  }, []);

  // Tải thông tin Job dịch
  const fetchJob = async () => {
    // 1. Nếu vào /studio trực tiếp từ Header/Trang chủ (!chapterId)
    if (!chapterId) {
      try {
        const raw = sessionStorage.getItem(storageKey) || (owner && localStorage.getItem(storageKey));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.pageResults) && parsed.pageResults.length > 0) {
            // [V36-Fix] Kiểm tra xem ảnh bản nháp lưu trong localStorage còn tồn tại trên máy chủ không
            // (tránh nạp lại bản nháp cũ đã bị xóa gây trang trắng + giật hình khi mở Biên tập từ Trang chủ!)
            const firstPage = parsed.pageResults[0];
            const probeRaw = firstPage?.finalUrl || firstPage?.inpaintedUrl || firstPage?.originalUrl || "";
            const probeUrl = getSafeImageUrl(probeRaw);
            let isStaleBrokenDraft = false;
            if (probeUrl && probeUrl.startsWith("/api/uploads/")) {
              try {
                const probeRes = await fetch(probeUrl, { method: "HEAD", cache: "no-store" });
                if (probeRes.status === 404 || probeRes.status === 410) {
                  isStaleBrokenDraft = true;
                }
              } catch {
                // Nếu mạng lỗi tạm thời thì không xóa vội bản nháp
              }
            }
            if (isStaleBrokenDraft) {
              sessionStorage.removeItem(storageKey);
              localStorage.removeItem(storageKey);
              setJob(null);
              setLoading(false);
              return;
            }
            setJob(parsed);
            setLoading(false);
            return;
          }
        }
      } catch (e) {
        console.error("Storage error:", e);
      }
      setJob(null);
      setLoading(false);
      return;
    }

    // 2. Nếu vào từ /read/[novelId]/[chapterId] -> Quét & nạp ảnh của chapter đó
    const getStoredScanned = () => {
      try {
        const raw = sessionStorage.getItem("lumina_studio_scanned") || localStorage.getItem("lumina_studio_scanned");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.images) && parsed.images.length > 0) {
            if (parsed.chapterId === chapterId) {
              return parsed;
            }
          }
        }
      } catch (e) {
        console.error("Storage error:", e);
      }
      return null;
    };

    const scanned = getStoredScanned();

    try {
      const res = await fetch(`/api/manga/translate/job/${chapterId}`);
      const data = await res.json();
      if (data.success && data.job && data.job.pageResults && data.job.pageResults.length > 0) {
        const firstUrl = data.job.pageResults?.[0]?.originalUrl ?? "(none)";
        console.log("[Studio] Job loaded:", data.job.id, "pages:", data.job.totalPages, "firstUrl:", firstUrl.substring(0, 80));
        setJob(data.job);
      } else if (scanned && scanned.images?.length > 0) {
        // Fallback: nếu API chưa có trang nào, dùng ảnh vừa quét từ /read/
        const pageResults: MangaPageResultData[] = scanned.images.map((url: string, idx: number) => ({
          id: `page_${chapterId}_${idx}`,
          jobId: `job_${chapterId}`,
          pageIndex: idx,
          originalUrl: url,
          inpaintedUrl: null,
          finalUrl: null,
          bubbles: [],
          status: "PENDING" as const,
          createdAt: new Date(),
          updatedAt: new Date(),
        }));

        setJob({
          id: `job_${chapterId}`,
          chapterId: chapterId,
          storyId: scanned.storyId || initialStoryId,
          status: "PENDING",
          totalPages: scanned.images.length,
          donePages: 0,
          sourceLang: "ja",
          targetLang: "vi",
          createdAt: new Date(),
          updatedAt: new Date(),
          pageResults,
        });
        setCurrentPageIndex(0);
      } else if (data.job) {
        setJob(data.job);
      } else {
        console.warn("[Studio] Job API error:", data.message);
      }
    } catch (err) {
      console.error("Lỗi khi tải thông tin Job:", err);
      if (scanned && scanned.images?.length > 0) {
        const pageResults: MangaPageResultData[] = scanned.images.map((url: string, idx: number) => ({
          id: `page_${chapterId}_${idx}`,
          jobId: `job_${chapterId}`,
          pageIndex: idx,
          originalUrl: url,
          inpaintedUrl: null,
          finalUrl: null,
          bubbles: [],
          status: "PENDING" as const,
          createdAt: new Date(),
          updatedAt: new Date(),
        }));

        setJob({
          id: `job_${chapterId}`,
          chapterId: chapterId,
          storyId: scanned.storyId || initialStoryId,
          status: "PENDING",
          totalPages: scanned.images.length,
          donePages: 0,
          sourceLang: "ja",
          targetLang: "vi",
          createdAt: new Date(),
          updatedAt: new Date(),
          pageResults,
        });
        setCurrentPageIndex(0);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJob();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterId]);

  // Nạp các trang truyện tranh được chuyển từ Tab "Tiểu thuyết -> Truyện tranh"
  useEffect(() => {
    if (!externalPages || externalPages.length === 0) return;
    const importedJob: MangaTranslationJobData = {
      id: `job_comic_${Date.now()}`,
      chapterId: "comic_studio",
      storyId: initialStoryId,
      status: "COMPLETED",
      totalPages: externalPages.length,
      donePages: externalPages.length,
      sourceLang: "vi",
      targetLang: "en",
      pageResults: externalPages.map((p, idx) => ({
        ...p,
        pageIndex: idx,
        isDirty: true,
      })),
    };
    setJob(importedJob);
    setSourceLang("vi");
    setTargetLang((prev) => (prev === "vi" ? "en" : prev));
    setCurrentPageIndex(0);
    setSelectedBubbleId(externalPages[0]?.bubbles?.[0]?.id || null);
    setStudioViewMode("edit");
    setLoading(false);
    setUndoStack([]);
    setRedoStack([]);
    persistStandaloneJob(importedJob);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPages, initialStoryId]);

  // ═══ [V18-GĐ2] Tránh chồng chéo polling PROCESSING + không polling khi tab đang ẩn ═══
  useEffect(() => {
    if (!chapterId || job?.status !== "PROCESSING") return;
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      if (cancelled) return;
      if (!document.hidden) {
        await fetchJob().catch(() => {});
      }
      if (!cancelled) {
        timerId = setTimeout(poll, 3200);
      }
    };
    timerId = setTimeout(poll, 3200);
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [chapterId, job?.status]);

  const currentPageIndexRef = useRef(currentPageIndex);
  useEffect(() => {
    currentPageIndexRef.current = currentPageIndex;
  }, [currentPageIndex]);

  // Lắng nghe phím mũi tên trái / phải (không gọi setState lồng bên trong updater)
  useEffect(() => {
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;
    const handleKeyDown = (e: KeyboardEvent) => {
      if(document.querySelector("dialog[open]")) return;
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          (activeEl as HTMLElement).isContentEditable)
      ) {
        return;
      }

      const totalPages = job?.pageResults?.length || 0;
      if (totalPages <= 1) return;

      const cur = currentPageIndexRef.current;
      let target: number | null = null;
      if (e.key === "ArrowLeft" && cur > 0) target = cur - 1;
      else if (e.key === "ArrowRight" && cur < totalPages - 1) target = cur + 1;

      if (target !== null) {
        e.preventDefault();
        setCurrentPageIndex(target);
        setSelectedBubbleId(null);
        const dest = target;
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          document.getElementById(`thumb-page-${dest}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 50);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (scrollTimer) clearTimeout(scrollTimer);
    };
  }, [job?.pageResults?.length]);

  const currentPage: MangaPageResultData | undefined = job?.pageResults?.[currentPageIndex];
  const studioMangaDubbingLines = useMemo(() => {
    const pages = job?.pageResults || [];
    return extractInternetMangaDubbingLines(
      pages.map((p, idx) => ({
        pageIndex: idx,
        bubbles: p.bubbles || [],
      }))
    );
  }, [job?.pageResults]);
  const selectedBubble: TextBubble | undefined = currentPage?.bubbles?.find(
    (b) => b.id === selectedBubbleId
  );

  const jobRef = useRef(job);
  useEffect(() => {
    jobRef.current = job;
  }, [job]);

  const persistStandaloneJob = (targetJob: typeof job) => {
    if (!targetJob) return;
    if (!chapterId || targetJob.id.startsWith("job_studio_") || targetJob.id.startsWith("job_comic_")) {
      try {
        // Loại bỏ chuỗi data:image/ quá nặng khỏi bản lưu nháp localStorage để tránh QuotaExceededError
        const compactJob: MangaTranslationJobData = {
          ...targetJob,
          pageResults: (targetJob.pageResults || []).map((p) => ({
            ...p,
            isDirty: p.finalUrl?.startsWith("data:") ? true : p.isDirty,
            finalUrl: p.finalUrl && p.finalUrl.startsWith("data:") ? null : p.finalUrl,
          })),
        };
        const raw = JSON.stringify(compactJob);
        sessionStorage.setItem(storageKey, raw);
        if(owner) localStorage.setItem(storageKey, raw);
      } catch { toast.error("Không lưu được bản nháp trên thiết bị. Hãy giữ tab này mở."); }
    }
  };

  const updateCurrentPageBubbles = (
    newBubbles: TextBubble[],
    persistStorage: boolean = true,
    recordHistory: boolean = true
  ) => {
    const curJob = jobRef.current;
    const idx = currentPageIndexRef.current;
    if (!curJob || !curJob.pageResults || !curJob.pageResults[idx]) return;
    setSaveSuccess(false);
    const prevBubbles = curJob.pageResults[idx].bubbles || [];
    if (recordHistory) {
      setUndoStack((stack) => [...stack.slice(-29), prevBubbles]);
      setRedoStack([]);
    }
    const updatedPageResults = [...curJob.pageResults];
    updatedPageResults[idx] = {
      ...updatedPageResults[idx],
      bubbles: newBubbles,
      isDirty: true,
    };
    const updatedJob = { ...curJob, pageResults: updatedPageResults };
    jobRef.current = updatedJob;
    setJob(updatedJob);
    // Tự động chuyển sang chế độ sửa sống (WYSIWYG) để mọi chữ vừa sửa / khung vừa thêm hiển thị tức thì lên tranh
    setStudioViewMode("edit");
    if (persistStorage) {
      persistStandaloneJob(updatedJob);
    }
  };

  // [V37-H32] Cô lập Undo/Redo theo từng trang + không chạy side-effects bên trong React state updater!
  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setUndoStack([]);
    setRedoStack([]);
  }, [currentPageIndex, currentPage?.id]);

  const handleUndo = useCallback(() => {
    const prevStack = undoStackRef.current;
    if (prevStack.length === 0) return;
    const previousBubbles = prevStack[prevStack.length - 1];
    const nextUndo = prevStack.slice(0, -1);
    const curJob = jobRef.current;
    const idx = currentPageIndexRef.current;
    const curPage = curJob?.pageResults?.[idx];
    if (!curJob || !curPage) return;

    const nextRedo = [...redoStackRef.current.slice(-29), curPage.bubbles || []];
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);

    const updatedPages = [...(curJob.pageResults || [])];
    updatedPages[idx] = { ...updatedPages[idx], bubbles: previousBubbles, isDirty: true };
    const updatedJob = { ...curJob, pageResults: updatedPages };
    jobRef.current = updatedJob;
    setJob(updatedJob);
    setStudioViewMode("edit");
    persistStandaloneJob(updatedJob);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRedo = useCallback(() => {
    const prevRedo = redoStackRef.current;
    if (prevRedo.length === 0) return;
    const nextBubbles = prevRedo[prevRedo.length - 1];
    const remainingRedo = prevRedo.slice(0, -1);
    const curJob = jobRef.current;
    const idx = currentPageIndexRef.current;
    const curPage = curJob?.pageResults?.[idx];
    if (!curJob || !curPage) return;

    const nextUndo = [...undoStackRef.current.slice(-29), curPage.bubbles || []];
    undoStackRef.current = nextUndo;
    redoStackRef.current = remainingRedo;
    setUndoStack(nextUndo);
    setRedoStack(remainingRedo);

    const updatedPages = [...(curJob.pageResults || [])];
    updatedPages[idx] = { ...updatedPages[idx], bubbles: nextBubbles, isDirty: true };
    const updatedJob = { ...curJob, pageResults: updatedPages };
    jobRef.current = updatedJob;
    setJob(updatedJob);
    setStudioViewMode("edit");
    persistStandaloneJob(updatedJob);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [V37-T5.4] Quản lý bàn làm việc /studio: Dọn bàn mới, Xóa 1 trang, Đổi thứ tự trang ↑/↓
  const handleClearWorkspace = () => {
    if (!confirm("Dọn sạch bàn làm việc hiện tại để mở bộ ảnh khác? (Không xóa các trang đã lưu trong Kho của tôi)")) return;
    try {
      sessionStorage.removeItem(storageKey);
      localStorage.removeItem(storageKey);
      sessionStorage.removeItem(storageKey+":title");
    } catch {}
    jobRef.current = null;
    setJob(null);
    setCurrentPageIndex(0);
    setSelectedBubbleId(null);
    toast.success("Đã dọn bàn làm việc sạch sẽ!");
  };

  const handleRemoveStudioPage = (idxToRemove: number) => {
    const curJob = jobRef.current;
    if (!curJob || !curJob.pageResults) return;
    const nextPages = curJob.pageResults
      .filter((_, i) => i !== idxToRemove)
      .map((p, i) => ({ ...p, pageIndex: i }));
    if (nextPages.length === 0) {
      jobRef.current = null;
      setJob(null);
      setCurrentPageIndex(0);
      try {
        sessionStorage.removeItem(storageKey);
        localStorage.removeItem(storageKey);
      } catch {}
      return;
    }
    const updatedJob: MangaTranslationJobData = {
      ...curJob,
      totalPages: nextPages.length,
      donePages: nextPages.filter((p) => p.status === "COMPLETED").length,
      pageResults: nextPages,
    };
    jobRef.current = updatedJob;
    setJob(updatedJob);
    setCurrentPageIndex((prev) => Math.min(prev, nextPages.length - 1));
    persistStandaloneJob(updatedJob);
  };

  const handleMoveStudioPage = (idx: number, dir: -1 | 1) => {
    const curJob = jobRef.current;
    if (!curJob || !curJob.pageResults) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= curJob.pageResults.length) return;
    const nextPages = [...curJob.pageResults];
    const tmp = nextPages[idx];
    nextPages[idx] = nextPages[targetIdx];
    nextPages[targetIdx] = tmp;
    const reindexed = nextPages.map((p, i) => ({ ...p, pageIndex: i }));
    const updatedJob: MangaTranslationJobData = { ...curJob, pageResults: reindexed };
    jobRef.current = updatedJob;
    setJob(updatedJob);
    setCurrentPageIndex(targetIdx);
    persistStandaloneJob(updatedJob);
  };

  // Kết xuất trực tiếp toàn bộ bóng thoại hiện tại lên ảnh nền độ phân giải gốc (WYSIWYG thật 100%)
  const buildCurrentRenderedDataUrl = async (
    page: MangaPageResultData | undefined, overflow:string[]=[], png=false
  ): Promise<string | null> => {
    if (!page) return null;
    const baseSrc = getSafeImageUrl(page.inpaintedUrl || page.originalUrl);
    if (!baseSrc) return null;
    const bubbles = page.bubbles || [];
    if (bubbles.length === 0 && page.finalUrl && !page.isDirty && !page.studioPageId) {
      return getSafeImageUrl(page.finalUrl);
    }
    return renderBubblesToDataUrl(baseSrc, bubbles, {
      hasInpaintedBg: Boolean(page.inpaintedUrl),
      outputMime: png ? "image/png" : "image/jpeg",
      onOverflow:id=>overflow.push(id),
    });
  };

  const handleApplyRenderToPage = async (silent: boolean = false): Promise<string | null> => {
    const page = jobRef.current?.pageResults?.[currentPageIndexRef.current];
    if (!page) return null;
    setIsApplyingRender(true);
    try {
      const overflow:string[]=[];
      const rendered = await buildCurrentRenderedDataUrl(page,overflow);
      if (overflow.length) {
        toast.error("Chữ tràn khung. Hãy tăng kích thước bóng hoặc giảm cỡ chữ.");
        return null;
      }
      if (!rendered) return null;
      const curJob = jobRef.current;
      const idx = currentPageIndexRef.current;
      if (curJob?.pageResults?.[idx]!==page) return null;
      if (curJob && curJob.pageResults?.[idx]) {
        const updatedPages = [...curJob.pageResults];
        updatedPages[idx] = {
          ...updatedPages[idx],
          finalUrl: rendered,
          isDirty: false,
          status: "COMPLETED",
        };
        const updatedJob = { ...curJob, pageResults: updatedPages };
        jobRef.current = updatedJob;
        setJob(updatedJob);
        persistStandaloneJob(updatedJob);
      }
      if (!silent) {
        setStudioViewMode("clean");
        toast.success("Đã kết xuất ảnh hoàn chỉnh theo đúng nội dung vừa chỉnh sửa!");
      }
      return rendered;
    } catch (err) {
      console.error("[Studio Render] Error:", err);
      if (!silent) toast.error("Không thể kết xuất ảnh trang này.");
      return null;
    } finally {
      setIsApplyingRender(false);
    }
  };

  // Phím tắt biên tập: Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo), Delete (Xóa khung), Ctrl+D (Nhân bản)
  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if(document.querySelector("dialog[open]")) return;
      const activeEl = document.activeElement;
      const isTyping =
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          (activeEl as HTMLElement).isContentEditable);
      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && selectedBubbleId) {
        e.preventDefault();
        const curPage = jobRef.current?.pageResults?.[currentPageIndexRef.current];
        const target = curPage?.bubbles?.find((b) => b.id === selectedBubbleId);
        if (curPage && target) {
          const cloned: TextBubble = {
            ...target,
            id: `bubble_${Date.now()}`,
            x: Math.min(82, target.x + 3),
            y: Math.min(82, target.y + 3),
            readingOrder: (curPage.bubbles?.length || 0) + 1,
          };
          updateCurrentPageBubbles([...(curPage.bubbles || []), cloned]);
          setSelectedBubbleId(cloned.id);
        }
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedBubbleId) {
        e.preventDefault();
        const curPage = jobRef.current?.pageResults?.[currentPageIndexRef.current];
        if (curPage) {
          const next = (curPage.bubbles || []).filter((b) => b.id !== selectedBubbleId);
          updateCurrentPageBubbles(next);
          setSelectedBubbleId(null);
        }
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBubbleId, handleUndo, handleRedo]);

  // ═══ [V18-GĐ2 + Resize 4 góc] Drag & Resize 60 FPS: KHÔNG gắn lại listener mỗi pixel ═══
  useEffect(() => {
    let rafId = 0;
    let lastEvent: MouseEvent | null = null;
    let historyCaptured = false;

    const applyTransform = () => {
      rafId = 0;
      const e = lastEvent;
      const drag = dragStateRef.current;
      const resize = resizeStateRef.current;
      const curPage = jobRef.current?.pageResults?.[currentPageIndexRef.current];
      if (!e || (!drag && !resize) || !curPage) return;

      if (!historyCaptured) {
        setUndoStack((stack) => [...stack.slice(-29), curPage.bubbles || []]);
        setRedoStack([]);
        historyCaptured = true;
      }

      if (drag) {
        const dxPct = ((e.clientX - drag.startMouseX) / drag.containerW) * 100;
        const dyPct = ((e.clientY - drag.startMouseY) / drag.containerH) * 100;
        const bubble = curPage.bubbles?.find((b) => b.id === drag.bubbleId);
        if (!bubble) return;

        const newX = Math.max(0, Math.min(100 - bubble.width, drag.startBubbleX + dxPct));
        const newY = Math.max(0, Math.min(100 - bubble.height, drag.startBubbleY + dyPct));

        const updatedBubbles = (curPage.bubbles || []).map((b) =>
          b.id === drag.bubbleId
            ? { ...b, x: Math.round(newX * 10) / 10, y: Math.round(newY * 10) / 10 }
            : b
        );
        updateCurrentPageBubbles(updatedBubbles, false, false);
      } else if (resize) {
        const dxPct = ((e.clientX - resize.startMouseX) / resize.containerW) * 100;
        const dyPct = ((e.clientY - resize.startMouseY) / resize.containerH) * 100;
        const MIN_SIZE = 6;

        let x = resize.startX;
        let y = resize.startY;
        let w = resize.startW;
        let h = resize.startH;

        if (resize.corner === "se" || resize.corner === "ne") {
          w = Math.max(MIN_SIZE, Math.min(100 - x, resize.startW + dxPct));
        }
        if (resize.corner === "sw" || resize.corner === "nw") {
          const maxShift = resize.startW - MIN_SIZE;
          const shift = Math.max(-resize.startX, Math.min(maxShift, dxPct));
          x = resize.startX + shift;
          w = resize.startW - shift;
        }
        if (resize.corner === "se" || resize.corner === "sw") {
          h = Math.max(MIN_SIZE, Math.min(100 - y, resize.startH + dyPct));
        }
        if (resize.corner === "ne" || resize.corner === "nw") {
          const maxShift = resize.startH - MIN_SIZE;
          const shift = Math.max(-resize.startY, Math.min(maxShift, dyPct));
          y = resize.startY + shift;
          h = resize.startH - shift;
        }

        const updatedBubbles = (curPage.bubbles || []).map((b) =>
          b.id === resize.bubbleId
            ? {
                ...b,
                x: Math.round(x * 10) / 10,
                y: Math.round(y * 10) / 10,
                width: Math.round(w * 10) / 10,
                height: Math.round(h * 10) / 10,
              }
            : b
        );
        updateCurrentPageBubbles(updatedBubbles, false, false);
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragStateRef.current && !resizeStateRef.current) return;
      lastEvent = e;
      if (!rafId) {
        rafId = requestAnimationFrame(applyTransform);
      }
    };

    const handleMouseUp = () => {
      if (dragStateRef.current || resizeStateRef.current) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
          applyTransform();
        }
        dragStateRef.current = null;
        resizeStateRef.current = null;
        historyCaptured = false;
        persistStandaloneJob(jobRef.current);
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      if (rafId) cancelAnimationFrame(rafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Xác định trang này nên DỊCH TRỰC TIẾP các bóng thoại hiện có hay QUÉT OCR ảnh gốc
  const isComicStudioPage = (page: MangaPageResultData | undefined, activeJob: MangaTranslationJobData | null) => {
    if (!page) return false;
    return (
      activeJob?.chapterId === "comic_studio" ||
      activeJob?.id?.startsWith("job_comic_") ||
      page.id.startsWith("comic_") ||
      (Boolean(page.originalUrl) && page.originalUrl === page.inpaintedUrl)
    );
  };

  const shouldTranslateExistingBubbles = (
    page: MangaPageResultData | undefined,
    activeJob: MangaTranslationJobData | null
  ) => {
    if (!page || !Array.isArray(page.bubbles) || page.bubbles.length === 0) return false;
    // 1) Trang sinh từ Tiểu thuyết -> Truyện tranh (nền tranh sạch, không có chữ in sẵn để OCR)
    // 2) Hoặc trang Manga thật mà người dùng vừa chỉnh sửa / thêm bóng thoại thủ công (isDirty)
    return isComicStudioPage(page, activeJob) || Boolean(page.isDirty);
  };

  // Dịch trực tiếp toàn bộ bóng thoại (hoặc chỉ danh sách bóng lỗi onlyIds) trên 1 trang sang targetLang
  const translatePageBubblesDirectly = async (
    page: MangaPageResultData,
    pageIdx: number,
    signal: AbortSignal,
    onlyIds?: string[]
  ): Promise<{ ok: boolean; isComplete: boolean; translatedCount: number; missingCount: number }> => {
    const allBubbles = page.bubbles || [];
    if (allBubbles.length === 0) {
      toast.error("Trang này chưa có bóng thoại nào để dịch. Hãy bấm 'Thêm khung thoại' trước.");
      return { ok: false, isComplete: false, translatedCount: 0, missingCount: 0 };
    }
    const targetBubbles =
      onlyIds && onlyIds.length > 0
        ? allBubbles.filter((b) => onlyIds.includes(b.id))
        : allBubbles;
    if (targetBubbles.length === 0) {
      return { ok: true, isComplete: true, translatedCount: 0, missingCount: 0 };
    }

    // [V43-G12] Mặc định lấy nguyên văn gốc (originalText) trước để tránh dịch nối cầu sai nghĩa; chỉ dùng translatedText khi chưa có originalText
    const snapshotBubblesJson = JSON.stringify(allBubbles.map((b) => [b.id, b.translatedText]));
    const res = await fetch("/api/studio/translate-bubbles", {
      signal,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bubbles: targetBubbles.map((b, idx) => ({
          id: b.id,
          text: chooseSource({
            id: b.id,
            order: idx,
            original: b.originalText || "",
            translatedText: b.translatedText || "",
            allowPivotFallback: !b.originalText,
          }),
        })),
        sourceLang,
        targetLang,
        storyId: initialStoryId || jobRef.current?.storyId,
      }),
    });
    const data = await res.json();
    signal.throwIfAborted();
    if (jobRef.current?.pageResults?.[pageIdx]?.id!==page.id) throw new Error("Trang đã thay đổi.");
    if (!res.ok || (!data.success && !data.partial) || !Array.isArray(data.translations)) {
      toast.error(data.message || "Không thể dịch các bóng thoại sang ngôn ngữ đã chọn.");
      return { ok: false, isComplete: false, translatedCount: 0, missingCount: targetBubbles.length };
    }

    // Chặn phản hồi cũ về muộn ghi đè lên bản người dùng vừa sửa tay trong lúc đang chờ API
    const liveBubbles = jobRef.current?.pageResults?.[pageIdx]?.bubbles || allBubbles;
    if (JSON.stringify(liveBubbles.map((b) => [b.id, b.translatedText])) !== snapshotBubblesJson) {
      toast.info("Bản thoại đã được chỉnh sửa trong lúc dịch — đã giữ nguyên bản sửa tay của bạn.");
      return { ok: false, isComplete: false, translatedCount: 0, missingCount: 0 };
    }

    const map = new Map<string, string>();
    for (const item of data.translations as Array<{ id: string; translatedText: string }>) {
      if (item?.id && typeof item.translatedText === "string" && item.translatedText.trim()) {
        map.set(item.id, item.translatedText);
      }
    }

    const updatedBubbles = liveBubbles.map((b) => {
      const nextText = map.get(b.id);
      if (!nextText) return b;
      return {
        ...b,
        originalText: b.originalText || b.translatedText || "",
        translatedText: nextText,
      };
    });

    const missingIds: string[] = Array.isArray(data.missingIds)
      ? (data.missingIds as string[]).filter((id) => typeof id === "string")
      : [];
    const missingCount = missingIds.length;
    const isComplete = data.status === "COMPLETE" && missingCount === 0;

    setPartialMissingByPage((prev) => {
      const next = { ...prev };
      if (missingCount > 0) next[pageIdx] = missingIds;
      else delete next[pageIdx];
      return next;
    });

    setJob((prevJob) => {
      if (!prevJob?.pageResults?.[pageIdx]) return prevJob;
      const nextPages = [...prevJob.pageResults];
      nextPages[pageIdx] = {
        ...nextPages[pageIdx],
        bubbles: updatedBubbles,
        isDirty: true,
        // [V43-G12] Chỉ chuyển COMPLETED khi đủ 100% bóng thoại; nếu PARTIAL giữ trạng thái PENDING để thử lại phần thiếu
        status: isComplete ? "COMPLETED" : "PENDING",
      };
      const updatedJob = { ...prevJob, sourceLang, targetLang, pageResults: nextPages };
      jobRef.current = updatedJob;
      persistStandaloneJob(updatedJob);
      return updatedJob;
    });

    const doneTotal = liveBubbles.length - missingCount;
    if (!isComplete && missingCount > 0) {
      toast.warning(`PARTIAL (${doneTotal}/${liveBubbles.length}): thiếu ${missingCount} bóng — bấm "Thử lại bóng thiếu" để hoàn tất.`);
    }

    setStudioViewMode("edit");
    setActiveSidebarTab("translations");
    if (updatedBubbles.length > 0 && pageIdx === currentPageIndexRef.current) {
      setSelectedBubbleId(missingIds[0] || updatedBubbles[0].id);
    }
    return { ok: true, isComplete, translatedCount: map.size, missingCount };
  };

  // Quét OCR hoặc Dịch bóng thoại hiện có của trang đang mở
  const handleScanAndTranslateCurrentPage = async (forceOcr = false, onlyIds?:string[]) => {
    if (!currentPage || pageAbortRef.current || batchAbortRef.current || isScanningCurrentPage || isBatchScanning) return;
    const direct = !forceOcr && shouldTranslateExistingBubbles(currentPage, jobRef.current);
    const ac = new AbortController();
    pageAbortRef.current=ac;
    const limit = direct ? 65 : 110;
    const signal = AbortSignal.any([ac.signal,AbortSignal.timeout(limit*1000)]);
    setScanSeconds(0);
    setScanError("");
    setScanMessage((direct ? "Dịch bóng thoại" : "Quét OCR, dịch và dàn chữ")+" · trang "+(currentPageIndex+1));
    setIsScanningCurrentPage(true);

    try {
      // Nếu là trang truyện tranh AI sinh ra HOẶC người dùng đã chỉnh sửa/thêm thoại -> Dịch thẳng bóng thoại hiện có!
      if (direct) {
        const resBubble = await translatePageBubblesDirectly(currentPage, currentPageIndex, signal, onlyIds);
        if (resBubble.ok && resBubble.isComplete) {
          toast.success(
            `Đã dịch đủ ${currentPage.bubbles.length}/${currentPage.bubbles.length} bóng thoại sang ${targetLang.toUpperCase()}!`
          );
        }
        return;
      }

      const res = await fetch("/api/manga/translate/scan-page", {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageUrl: currentPage.originalUrl,
          sourceLang,
          targetLang,
          jobId: job?.id,
          pageId: currentPage.id,
          storyId: initialStoryId || job?.storyId,
          forceRefresh: forceOcr,
        }),
      });

      const data = await res.json();
      signal.throwIfAborted();
      if (jobRef.current?.pageResults?.[currentPageIndex]!==currentPage) {
        toast.info("Trang đã thay đổi. Đã giữ bản sửa mới nhất.");
        return;
      }
      if (res.ok && data.success && Array.isArray(data.bubbles)) {
        // Cập nhật đồng thời bubbles + ảnh đã tẩy chữ (inpaintedUrl) + ảnh đã chèn chữ hoàn chỉnh (finalUrl)
        setJob((prevJob) => {
          if (!prevJob) return prevJob;
          const updatedPages = [...(prevJob.pageResults || [])];
          if (updatedPages[currentPageIndex]) {
            updatedPages[currentPageIndex] = {
              ...updatedPages[currentPageIndex],
              bubbles: data.bubbles,
              inpaintedUrl: data.inpaintedUrl ?? updatedPages[currentPageIndex].inpaintedUrl,
              finalUrl: data.finalUrl ?? updatedPages[currentPageIndex].finalUrl,
              isDirty: false,
              status: "COMPLETED",
            };
          }
          const updatedJob = { ...prevJob, pageResults: updatedPages };
          jobRef.current = updatedJob;
          persistStandaloneJob(updatedJob);
          return updatedJob;
        });
        if (data.finalUrl) {
          setStudioViewMode("clean");
        } else if (data.inpaintedUrl) {
          setShowInpainted(true);
          setStudioViewMode("edit");
        }
        setActiveSidebarTab("translations");
        if (data.bubbles.length > 0) {
          setSelectedBubbleId(data.bubbles[0].id);
        }
        toast.success(data.message || "Đã xóa chữ cũ & thay thế ngôn ngữ mới thành công!");

        // Predictive Prefetch: tự động dịch ngầm trang kế tiếp (N+1) cho trang Manga gốc
        const nextPage = job?.pageResults?.[currentPageIndex + 1];
        if (
          nextPage &&
          nextPage.originalUrl &&
          !nextPage.finalUrl &&
          !shouldTranslateExistingBubbles(nextPage, jobRef.current)
        ) {
          fetch("/api/manga/translate/scan-page", {
            signal:AbortSignal.timeout(110_000),
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageUrl: nextPage.originalUrl,
              sourceLang,
              targetLang,
              jobId: job?.id,
              pageId: nextPage.id,
              storyId: initialStoryId || job?.storyId,
            }),
          }).catch(() => {});
        }
      } else {
        toast.error(data.message || "Không thể quét và nhận diện được bóng thoại trên trang này.");
      }
    } catch {
      if (ac.signal.aborted) toast.info("Đã dừng dịch. Giữ nguyên trang.");
      else {
        const message = signal.aborted ? "Đã chờ "+limit+" giây. Hãy thử lại trang này." : "Mất kết nối dịch vụ dịch. Hãy thử lại.";
        setScanError(message);
        toast.error(message);
      }
    } finally {
      pageAbortRef.current=null;
      setIsScanningCurrentPage(false);
    }
  };

  // Kích hoạt hộp thoại chọn tệp tải ảnh lên
  const handleOpenFileDialog = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  // Xử lý tải ảnh lên từ máy tính
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    try {
      const formData = new FormData();
      for (let i = 0; i < files.length; i++) {
        formData.append("files", files[i]);
      }

      const res = await fetch("/api/manga/upload", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!data.success || !Array.isArray(data.urls) || data.urls.length === 0) {
        toast.error(data.message || "Tải hình ảnh thất bại.");
        return;
      }

      const currentPages = job?.pageResults || [];
      const hasExistingPages = currentPages.length > 0;
      const effectiveJobId = job?.id || (chapterId ? `job_${chapterId}` : `job_studio_${Date.now()}`);

      const newPages: MangaPageResultData[] = data.urls.map((url: string, i: number) => ({
        id: `page_upload_${Date.now()}_${i}`,
        studioProjectId: currentPage?.studioProjectId,
        studioProjectTitle: currentPage?.studioProjectTitle,
        studioChapterId: currentPage?.studioChapterId,
        studioChapterLabel: currentPage?.studioChapterLabel,
        jobId: effectiveJobId,
        pageIndex: 0,
        originalUrl: url,
        inpaintedUrl: null,
        finalUrl: null,
        bubbles: [],
        status: "PENDING" as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      let updatedPages: MangaPageResultData[] = [];
      let nextIndex = 0;

      if (hasExistingPages) {
        // Nếu /studio/ đã có ảnh sẵn từ chương khác: ảnh tải lên sẽ nằm cuối trang
        updatedPages = [...currentPages, ...newPages];
        nextIndex = currentPages.length; // chuyển focus đến trang mới đầu tiên ở cuối
      } else {
        // Nếu /studio/ không có ảnh sẵn: mặc định ảnh tải lên luôn nằm đầu
        updatedPages = [...newPages];
        nextIndex = 0;
      }

      // Đánh lại số thứ tự pageIndex
      updatedPages = updatedPages.map((page, idx) => ({
        ...page,
        pageIndex: idx,
      }));

      const newJobData: MangaTranslationJobData = {
        id: effectiveJobId,
        studioProjectId: job?.studioProjectId,
        chapterId: chapterId || "standalone",
        storyId: job?.storyId || initialStoryId,
        status: job?.status || "PENDING",
        totalPages: updatedPages.length,
        donePages: job?.donePages || 0,
        sourceLang: job?.sourceLang || sourceLang,
        targetLang: job?.targetLang || targetLang,
        pageResults: updatedPages,
      };

      setJob(newJobData);
      setCurrentPageIndex(nextIndex);
      setSelectedBubbleId(null);

      // Lưu lại local storage cho phiên làm việc tự do
      if (!chapterId) {
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(newJobData));
          if(owner) localStorage.setItem(storageKey, JSON.stringify(newJobData));
        } catch (e) {
          console.warn("Storage error saving uploaded pages:", e);
        }
      }
    } catch (err: any) {
      console.error("Lỗi khi tải hình ảnh lên:", err);
      toast.error("Đã xảy ra lỗi trong quá trình tải hình ảnh.");
    } finally {
      setUploading(false);
    }
  };

  // Bắt đầu dịch tự động toàn bộ chương
  const handleStartTranslate = async () => {
    setTranslating(true);

    try {
      const res = await fetch("/api/manga/translate/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapterId,
          sourceLang,
          targetLang,
        }),
      });
      const data = await res.json();
      if (data.success && data.job) {
        setJob(data.job);
      }
    } catch (err) {
      console.error("Lỗi khởi chạy dịch toàn bộ:", err);
    } finally {
      setTranslating(false);
    }
  };

  // Lấy mẫu màu pixel thực tại vị trí bong bóng trên nền ảnh (cùng màu nền + tự đảo màu chữ Trắng/Đen rõ nét)
  const sampleImageRegionColor = async (
    imgUrl: string,
    box: { x: number; y: number; width: number; height: number }
  ): Promise<{ backgroundColor: string; textColor: string; strokeColor: string } | null> => {
    if (!imgUrl) return null;
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("image_load_failed"));
        el.src = imgUrl;
      });
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w < 8 || h < 8) return null;

      const scale = Math.min(1, 512 / Math.max(w, h));
      const cw = Math.max(8, Math.round(w * scale));
      const ch = Math.max(8, Math.round(h * scale));
      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, cw, ch);

      const rx = Math.max(0, Math.min(cw - 2, Math.floor((box.x / 100) * cw)));
      const ry = Math.max(0, Math.min(ch - 2, Math.floor((box.y / 100) * ch)));
      const rw = Math.max(2, Math.min(cw - rx, Math.ceil((box.width / 100) * cw)));
      const rh = Math.max(2, Math.min(ch - ry, Math.ceil((box.height / 100) * ch)));

      const data = ctx.getImageData(rx, ry, rw, rh).data;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      const stride = Math.max(1, Math.floor((rw * rh) / 400));
      for (let i = 0; i < data.length; i += 4 * stride) {
        if (data[i + 3] < 128) continue;
        rSum += data[i];
        gSum += data[i + 1];
        bSum += data[i + 2];
        count++;
      }
      if (count === 0) return null;
      const r = Math.round(rSum / count);
      const g = Math.round(gSum / count);
      const b = Math.round(bSum / count);
      const toHex = (n: number) => n.toString(16).padStart(2, "0");
      const backgroundColor = `#${toHex(r)}${toHex(g)}${toHex(b)}`;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const isDarkBg = lum < 135;
      return {
        backgroundColor,
        textColor: isDarkBg ? "#f8fafc" : "#0f172a",
        strokeColor: isDarkBg ? "#475569" : "#0f172a",
      };
    } catch {
      return null;
    }
  };

  const handleMatchBubbleToImageBg = async () => {
    if (!currentPage || !selectedBubble) return;
    const srcUrl = getSafeImageUrl(currentPage.inpaintedUrl || currentPage.originalUrl);
    const sampled = await sampleImageRegionColor(srcUrl, selectedBubble);
    if (!sampled) {
      toast.error("Không thể lấy mẫu màu từ vùng ảnh này (thử chọn thủ công ở ô Màu nền).");
      return;
    }
    handleUpdateSelectedBubble({
      backgroundColor: sampled.backgroundColor,
      textColor: sampled.textColor,
      strokeColor: sampled.strokeColor,
      bgOpacity: 0.96,
    });
    toast.success(`Đã tiệp màu nền ảnh (${sampled.backgroundColor}) và tự cân màu chữ rõ nét!`);
  };

  // Thêm bóng thoại mới thủ công (tự động hiện ngay lên khung ảnh & tiệp màu nền vùng ảnh đó)
  const handleAddBubble = () => {
    if (!currentPage) return;
    const newId = `bubble_${Date.now()}`;
    const newBubble: TextBubble = {
      id: newId,
      x: 32,
      y: 32,
      width: 34,
      height: 18,
      readingOrder: (currentPage.bubbles?.length || 0) + 1,
      originalText: "",
      translatedText: "Nhập lời thoại mới...",
      fontSize: 14,
      alignment: "center",
      textColor: "#0f172a",
      backgroundColor: "#ffffff",
      bgOpacity: 0.96,
      strokeColor: "#0f172a",
      shape: "oval",
      tail: "none",
    };

    const updatedBubbles = [...(currentPage.bubbles || []), newBubble];
    updateCurrentPageBubbles(updatedBubbles);
    setSelectedBubbleId(newId);
    setStudioViewMode("edit");
    setActiveSidebarTab("properties");

    // Tự động lấy mẫu màu nền ảnh ngay tại vị trí vừa đặt bong bóng để tiệp màu tự nhiên
    const srcUrl = getSafeImageUrl(currentPage.inpaintedUrl || currentPage.originalUrl);
    void sampleImageRegionColor(srcUrl, newBubble).then((sampled) => {
      if (!sampled) return;
      const curJob = jobRef.current;
      const idx = currentPageIndexRef.current;
      const latestBubbles = curJob?.pageResults?.[idx]?.bubbles;
      if (!latestBubbles || !latestBubbles.some((b) => b.id === newId)) return;
      updateCurrentPageBubbles(
        latestBubbles.map((b) =>
          b.id === newId
            ? {
                ...b,
                backgroundColor: sampled.backgroundColor,
                textColor: sampled.textColor,
                strokeColor: sampled.strokeColor,
              }
            : b
        ),
        true,
        false
      );
    });
  };

  const handleDuplicateBubble = (bubbleId: string) => {
    if (!currentPage) return;
    const target = currentPage.bubbles?.find((b) => b.id === bubbleId);
    if (!target) return;
    const cloned: TextBubble = {
      ...target,
      id: `bubble_${Date.now()}`,
      x: Math.min(82, target.x + 3),
      y: Math.min(82, target.y + 3),
      readingOrder: (currentPage.bubbles?.length || 0) + 1,
    };
    updateCurrentPageBubbles([...(currentPage.bubbles || []), cloned]);
    setSelectedBubbleId(cloned.id);
  };

  // Gọi AI Local lumina-story:4b viết lại / rút gọn 1 bóng thoại
  const handleRewriteBubble = async (
    mode: "shorter" | "natural" | "xianxia" | "dramatic" | "funny"
  ) => {
    if (!selectedBubble || rewritingMode) return;
    const text = (selectedBubble.translatedText || "").trim();
    if (!text) {
      toast.error("Khung thoại đang trống, hãy nhập nội dung trước.");
      return;
    }
    setRewritingMode(mode);
    try {
      const res = await fetch("/api/studio/rewrite-bubble", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          originalText: selectedBubble.originalText || undefined,
          mode,
          targetLang,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.rewrittenText) {
        toast.error(data.message || "Không thể viết lại lời thoại lúc này.");
        return;
      }
      handleUpdateSelectedBubble({ translatedText: data.rewrittenText });
      toast.success("Đã cập nhật câu thoại mới trực tiếp lên khung!");
    } catch {
      toast.error("Lỗi kết nối trợ lý AI viết lại lời thoại.");
    } finally {
      setRewritingMode(null);
    }
  };

  const handleStopBatchScan = () => {
    if (batchAbortRef.current) {
      batchAbortRef.current.abort();
      batchAbortRef.current = null;
    }
  };

  // Dịch tuần tự toàn bộ (hoặc chỉ các trang lỗi) kèm hỗ trợ Dừng giữa chừng & báo cáo chính xác thành công/lỗi
  const handleBatchScanAllPages = async (onlyFailed = false) => {
    const pages = jobRef.current?.pageResults || [];
    if (pages.length === 0 || isBatchScanning || isScanningCurrentPage) return;

    const targetIndices = pages
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => Boolean(p?.originalUrl) && (!onlyFailed || p.status === "FAILED"))
      .map(({ idx }) => idx);

    if (targetIndices.length === 0) {
      toast.info("Không có trang nào cần dịch lại.");
      return;
    }

    const ac = new AbortController();
    batchAbortRef.current = ac;
    setScanError("");
    setScanMessage("Dịch hàng loạt");
    setScanSeconds(0);
    setIsBatchScanning(true);
    setBatchProgress({ done: 0, total: targetIndices.length, failed: 0 });

    let succeeded = 0;
    let failed = 0;
    let aborted = false;

    const markPageStatus = (pageIdx: number, status: MangaPageResultData["status"]) => {
      setJob((prevJob) => {
        if (!prevJob?.pageResults?.[pageIdx]) return prevJob;
        const nextPages = [...prevJob.pageResults];
        nextPages[pageIdx] = { ...nextPages[pageIdx], status };
        const updated = { ...prevJob, pageResults: nextPages };
        jobRef.current = updated;
        return updated;
      });
    };

    try {
      for (let step = 0; step < targetIndices.length; step++) {
        if (ac.signal.aborted) {
          aborted = true;
          break;
        }
        const i = targetIndices[step];
        const page = jobRef.current?.pageResults?.[i];
        if (!page || !page.originalUrl) continue;
        setCurrentPageIndex(i);
        markPageStatus(i, "PROCESSING");

        let pageOk = false;
        try {
          const direct=shouldTranslateExistingBubbles(page,jobRef.current);
          const signal=AbortSignal.any([ac.signal,AbortSignal.timeout(direct ? 65_000 : 110_000)]);
          setScanMessage((direct ? "Dịch bóng thoại" : "Quét OCR, dịch và dàn chữ")+" · trang "+(i+1)+"/"+pages.length);
          if (direct) {
            const r = await translatePageBubblesDirectly(page, i, signal);
            pageOk = r.ok && r.isComplete;
          } else {
            const res = await fetch("/api/manga/translate/scan-page", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal,
              body: JSON.stringify({
                imageUrl: page.originalUrl,
                sourceLang,
                targetLang,
                jobId: jobRef.current?.id,
                pageId: page.id,
                storyId: initialStoryId || jobRef.current?.storyId,
              }),
            });
            const data = await res.json().catch(() => ({}));
            signal.throwIfAborted();
            if (res.ok && data.success && Array.isArray(data.bubbles)) {
              pageOk = true;
              setJob((prevJob) => {
                if (!prevJob?.pageResults) return prevJob;
                const nextPages = [...prevJob.pageResults];
                nextPages[i] = {
                  ...nextPages[i],
                  bubbles: data.bubbles,
                  inpaintedUrl: data.inpaintedUrl ?? nextPages[i].inpaintedUrl,
                  finalUrl: data.finalUrl ?? nextPages[i].finalUrl,
                  isDirty: false,
                  status: "COMPLETED",
                };
                const updated = {
                  ...prevJob,
                  donePages: nextPages.filter((p) => p.status === "COMPLETED").length,
                  pageResults: nextPages,
                };
                jobRef.current = updated;
                persistStandaloneJob(updated);
                return updated;
              });
            }
          }
        } catch (err: any) {
          if (err?.name === "AbortError" || ac.signal.aborted) {
            aborted = true;
            markPageStatus(i, page.status);
            break;
          }
          console.warn(`[Batch Scan] Page ${i + 1} error:`, err);
        }

        if (pageOk) {
          succeeded += 1;
        } else {
          failed += 1;
          markPageStatus(i, "FAILED");
        }
        setBatchProgress({ done: succeeded + failed, total: targetIndices.length, failed });
      }

      if (aborted) {
        toast.info(`Đã dừng dịch hàng loạt (${succeeded} thành công, ${failed} lỗi).`);
      } else if (failed > 0) {
        toast.warning(
          `Dịch xong ${succeeded}/${targetIndices.length} trang (${failed} trang lỗi — bấm "Thử lại trang lỗi" để quét lại).`
        );
      } else {
        toast.success(`Đã hoàn tất dịch ${succeeded}/${targetIndices.length} trang sang ${targetLang.toUpperCase()}!`);
      }
    } finally {
      if (batchAbortRef.current === ac) batchAbortRef.current = null;
      setIsBatchScanning(false);
      setBatchProgress(null);
    }
  };

  // Xóa bóng thoại
  const handleDeleteBubble = (bubbleId: string) => {
    if (!currentPage) return;
    const updatedBubbles = (currentPage.bubbles || []).filter((b) => b.id !== bubbleId);
    updateCurrentPageBubbles(updatedBubbles);
    if (selectedBubbleId === bubbleId) setSelectedBubbleId(null);
  };

  // Cập nhật thuộc tính của bóng thoại đang chọn
  const handleUpdateSelectedBubble = (fields: Partial<TextBubble>) => {
    if (!currentPage || !selectedBubbleId) return;
    const updatedBubbles = (currentPage.bubbles || []).map((b) =>
      b.id === selectedBubbleId ? { ...b, ...fields } : b
    );
    updateCurrentPageBubbles(updatedBubbles);
  };

  // Lưu bóng thoại + tự kết xuất ảnh hoàn chỉnh mang đúng nội dung vừa sửa và đồng bộ thật về Kho Tác Phẩm (SQL Server)
  const inspectPage=async(save:boolean)=>{
    if(!currentPage || saving || isApplyingRender) return;
    setIsApplyingRender(true);
    try {
      const warnings=checkCanvas(currentPage.bubbles,currentPage.faceBoxes??[]).map(issue=>{
        const bubble=currentPage.bubbles.find(b=>b.id===issue.id);
        return "#"+bubble?.readingOrder+" · "+issue.message;
      });
      const overflow:string[]=[];
      const src=await buildCurrentRenderedDataUrl(currentPage,overflow);
      if(!src) throw new Error();
      let blocked=overflow.length>0;
      if(blocked) warnings.push("Chữ tràn ở bóng "+overflow.map(id=>"#"+currentPage.bubbles.find(b=>b.id===id)?.readingOrder).join(", ")+". Hãy tăng kích thước bóng hoặc giảm cỡ chữ.");
      let before:string|undefined;
      if(currentPage.studioPageId && currentPage.studioProjectId){
        try{
          const res=await fetch("/api/studio/projects/"+currentPage.studioProjectId,{cache:"no-store"});
          const project=(await res.json()).project;
          const stored=project?.pages?.find((p:{id:string})=>p.id===currentPage.studioPageId);
          if(!res.ok || !stored || project.userId!==owner) throw new Error();
          before=stored.composedImageUrl;
          if(stored.updatedAt!==currentPage.studioPageVersion){
            blocked=true;
            warnings.push("Phiên trên máy chủ đã thay đổi. Bản nháp này được giữ riêng. Mở phiên mới trong tab khác để đối chiếu.");
          }
        }catch{
          blocked=true;
          warnings.push("Chưa đối chiếu được máy chủ. Hãy thử lại khi có mạng.");
        }
      }
      if(jobRef.current?.pageResults?.[currentPageIndexRef.current]===currentPage)
        setPreview({src,before,blocked,warnings,page:currentPage,save});
    }catch{toast.error("Chưa kết xuất được bản xem thử. Kiểm tra ảnh gốc.");}
    finally{setIsApplyingRender(false);}
  };

  const handleSavePage = async () => {
    if (!job || !currentPage) return;
    setSaving(true);
    setSaveSuccess(false);

    // Luôn kết xuất ảnh mới nhất chứa trọn vẹn bong bóng thoại vừa sửa trên Canvas
    let renderedDataUrl:string|null;
    try {
      const overflow:string[]=[];
      renderedDataUrl = await buildCurrentRenderedDataUrl(currentPage, overflow);
      if (overflow.length || !renderedDataUrl || !renderedDataUrl.startsWith("data:image/")) {
        toast.error(overflow.length ? "Chữ tràn khung. Hãy tăng kích thước bóng hoặc giảm cỡ chữ." : "Chưa có nội dung mới để lưu.");
        setSaving(false);
        return;
      }
    } catch {
      toast.error("Không thể ghép trang. Các chỉnh sửa vẫn được giữ trên bàn biên tập.");
      setSaving(false);
      return;
    }
    const latestJob = jobRef.current;
    const latestPage = latestJob?.pageResults?.[currentPageIndex];
    if (!renderedDataUrl || !latestPage || !latestJob || latestPage!==currentPage ||
        currentPageIndexRef.current!==currentPageIndex) {
      setSaving(false);
      return;
    }

    // Nhánh 1: Truyện từ Xưởng Sáng Tạo / Kho Tác Phẩm / Hoặc ảnh tự upload từ máy -> lưu thật qua PATCH /api/studio/pages
    if (!chapterId || latestJob.id.startsWith("job_studio_") || latestJob.id.startsWith("job_comic_")) {
      // Rút ra studioPageId nếu mở từ trang đã lưu (comic_saved_<uuid>)
      const inferredPageId =
        latestPage.studioPageId ||
        (latestPage.id.startsWith("comic_saved_")
          ? latestPage.id.slice("comic_saved_".length)
          : undefined);
      const inferredProjectId =
        latestPage.studioProjectId ||
        latestJob.studioProjectId ||
        (latestJob.id.startsWith("job_comic_") && !/^job_comic_\d+$/.test(latestJob.id)
          ? latestJob.id.slice("job_comic_".length)
          : undefined);

      try {
        if (renderedDataUrl && renderedDataUrl.startsWith("data:image/")) {
          const res = await fetch("/api/studio/pages", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              pageId: inferredPageId,
              chapterId: latestPage.studioChapterId,
              expectedUpdatedAt: latestPage.studioPageVersion,
              projectId: inferredProjectId,
              title: inferredPageId ? (externalTitle?.trim() || undefined) : (externalTitle || `Trang ${currentPageIndex + 1}`),
              renderedImageDataUrl: renderedDataUrl,
              rawImageUrl: latestPage.inpaintedUrl || latestPage.originalUrl,
              bubbles: latestPage.bubbles || [],
            }),
          });
          const data = await res.json().catch(() => ({}));

          if (res.ok && data.success && data.composedImageUrl) {
            const curJob = jobRef.current || latestJob;
            if (curJob.id !== latestJob.id || curJob.pageResults?.[currentPageIndex]?.id !== latestPage.id) {
              setSaving(false);
              return;
            }
            const updatedPages = [...(curJob.pageResults || [])];
            if (updatedPages[currentPageIndex]) {
              const editedDuringSave=updatedPages[currentPageIndex].bubbles!==latestPage.bubbles;
              updatedPages[currentPageIndex] = {
                ...updatedPages[currentPageIndex],
                studioPageVersion: data.page?.updatedAt,
                studioPageNumber: data.page?.pageNumber ?? latestPage.studioPageNumber,
                studioChapterId: data.page?.chapterId ?? latestPage.studioChapterId,
                studioPageId: data.page?.id || inferredPageId,
                studioProjectId: data.projectId || inferredProjectId,
                finalUrl: data.composedImageUrl,
                hasPreviousSnapshot: Boolean(data.hasPreviousSnapshot),
                isDirty: editedDuringSave,
                status: "COMPLETED",
              };
            }
            const syncedJob: MangaTranslationJobData = {
              ...curJob,
              studioProjectId: data.projectId || curJob.studioProjectId,
              pageResults: updatedPages,
            };
            jobRef.current = syncedJob;
            setJob(syncedJob);
            persistStandaloneJob(syncedJob);
            setStudioViewMode("clean");
            setSaveSuccess(true);
            toast.success(
              data.message || "Đã lưu ảnh kèm toàn bộ bong bóng thoại vào Kho Tác Phẩm!",
              {
                action: {
                  label: "Mở Kho của tôi",
                  onClick: () => router.push("/my-works"),
                },
              }
            );
            setTimeout(() => setSaveSuccess(false), 3000);
            setSaving(false);
            return;
          }

          if (res.status === 409 || res.status === 404) {
            persistStandaloneJob(jobRef.current);
            setSaving(false);
            setSaveSuccess(false);
            toast.error(data.message || "Chưa lưu vào Kho. Hãy kiểm tra lại trang.");
            return;
          }
          if (res.status === 401) {
            persistStandaloneJob(jobRef.current);
            setSaveSuccess(false);
            toast.info("Đã lưu bản nháp trên trình duyệt (đăng nhập để lưu vào Kho của tôi).");
            setTimeout(() => setSaveSuccess(false), 2500);
            setSaving(false);
            return;
          }
        }
      } catch (err) {
        console.error("[Studio Save PATCH] Error:", err);
      }

      persistStandaloneJob(jobRef.current);
      setSaveSuccess(false);
      toast.warning("Chưa đồng bộ vào Kho. Giữ tab này và đối chiếu lại khi có mạng.");
      setTimeout(() => setSaveSuccess(false), 2500);
      setSaving(false);
      return;
    }

    try {
      const res = await fetch(`/api/manga/translate/page/${latestPage.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: latestJob.id, bubbles: latestPage.bubbles }),
      });
      const data = await res.json();
      if (data.success || !chapterId) {
        if (jobRef.current?.pageResults?.[currentPageIndex]===latestPage) {
          const pages=[...(latestJob.pageResults || [])];
          pages[currentPageIndex]={...latestPage,finalUrl:renderedDataUrl,isDirty:false,status:"COMPLETED"};
          jobRef.current={...latestJob,pageResults:pages};
          setJob(jobRef.current);
        }
        setSaveSuccess(true);
        toast.success("Đã lưu trang và đồng bộ chữ mới lên hệ thống!");
        setTimeout(() => setSaveSuccess(false), 2500);
      } else {
        toast.error(data.message || "Không thể lưu trang lên máy chủ.");
      }
    } catch (err) {
      console.error("Lỗi lưu trang:", err);
      toast.error("Lỗi kết nối khi lưu trang.");
    } finally {
      setSaving(false);
    }
  };

  // [V31-2] Khôi phục 1 chạm về bản lưu liền trước trong SQL Server (PUT /api/studio/pages)
  const handleRestorePreviousStudioPage = async () => {
    if (!currentPage?.studioPageId || restoringSnapshot) return;
    setRestoringSnapshot(true);
    try {
      const res = await fetch("/api/studio/pages", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageId: currentPage.studioPageId, expectedUpdatedAt:currentPage.studioPageVersion, action: "restore_previous" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.message || "Không thể khôi phục bản lưu trước đó.");
        return;
      }
      const curJob = jobRef.current || job;
      if (curJob?.pageResults?.[currentPageIndex]) {
        const nextPages = [...curJob.pageResults];
        const restoredBg = data.rawComposedUrl || data.composedImageUrl || nextPages[currentPageIndex].originalUrl;
        nextPages[currentPageIndex] = {
          ...nextPages[currentPageIndex],
          studioPageVersion: data.page?.updatedAt,
          originalUrl: restoredBg,
          inpaintedUrl: restoredBg,
          finalUrl: data.composedImageUrl || nextPages[currentPageIndex].finalUrl,
          bubbles: Array.isArray(data.canvasBubbles) ? data.canvasBubbles : nextPages[currentPageIndex].bubbles,
          hasPreviousSnapshot: Boolean(data.hasPreviousSnapshot),
          isDirty: false,
          status: "COMPLETED",
        };
        const syncedJob: MangaTranslationJobData = { ...curJob, pageResults: nextPages };
        jobRef.current = syncedJob;
        setJob(syncedJob);
        persistStandaloneJob(syncedJob);
        setStudioViewMode("clean");
      }
      toast.success(data.message || "Đã khôi phục bản lưu trước đó!");
    } catch {
      toast.error("Lỗi kết nối khi khôi phục bản lưu trước.");
    } finally {
      setRestoringSnapshot(false);
    }
  };

  const switchingBlocked = loading || saving || restoringSnapshot || uploading || translating ||
    isApplyingRender || isBatchScanning || isScanningCurrentPage || !!rewritingMode;
  const openPicker = () => setPicker({project:currentPage?.studioProjectId ?? job?.studioProjectId,chapter:currentPage?.studioChapterId});
  const closePicker = () => {
    setPicker(undefined);
    if(new URLSearchParams(window.location.search).has("editProject")) router.replace("/studio",{scroll:false});
  };
  const switchChapter = (next:MangaTranslationJobData,index:number) => {
    if(switchingBlocked) { toast.info("Hãy chờ thao tác hiện tại kết thúc."); return; }
    if(hasUnsavedPages(jobRef.current) && !window.confirm("Bàn biên tập có trang chưa lưu vào Kho. Mở chương khác sẽ thay bản nháp hiện tại. Bỏ thay đổi và tiếp tục?")) return;
    jobRef.current=next;
    currentPageIndexRef.current=index;
    setJob(next);
    setCurrentPageIndex(index);
    setSelectedBubbleId(null);
    setPartialMissingByPage({});
    setBatchProgress(null);
    setStudioViewMode("clean");
    setSaveSuccess(false);
    setSourceLang(next.sourceLang);
    setTargetLang(next.targetLang);
    setShowMangaDubbing(false);
    persistStandaloneJob(next);
    closePicker();
  };
  const destination = [currentPage?.studioProjectTitle,currentPage?.studioChapterLabel,
    currentPage?.studioPageNumber!=null ? "Trang "+currentPage.studioPageNumber : currentPage?.studioProjectId && !currentPage.studioPageId ? "Trang mới" : ""].filter(Boolean).join("  ›  ");
  const unsaved = currentPage && needsSave(currentPage);
  const separatePanel = currentPage?.id.startsWith("comic_panel_") && !currentPage.studioPageId;

  const saveButton = (
          <button
            data-testid="canvas-save"
            onClick={()=>currentPage?.studioPageId ? void inspectPage(true) : void handleSavePage()}
            disabled={switchingBlocked || !currentPage}
            className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-pink-600 hover:bg-pink-500 text-white shadow-lg shadow-pink-900/30 transition-all disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : saveSuccess ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saving ? "Đang lưu…" : separatePanel ? "Lưu khung thành trang mới" : saveSuccess && (!embedded || !unsaved) ? "Đã lưu!" : currentPage?.studioPageId ? "Xem lại & lưu trang" : "Lưu trang"}
          </button>
  );

  return (
    <div
      className={`flex flex-col ${embedded ? "h-[calc(100dvh-46px)]" : "h-[100dvh]"} select-none overflow-hidden font-sans`}
      style={{ backgroundColor: "var(--bg-page)", color: "var(--text-main)" }}
    >
      {embedded && !chapterId && <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-xs sm:px-5" style={{borderColor:"var(--border-default)",backgroundColor:"var(--bg-secondary)"}}>
        <button type="button" disabled={switchingBlocked} onClick={openPicker} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-pink-400 px-3 py-2 font-bold disabled:opacity-50">
          <FolderHeart size={15}/>Chọn truyện &amp; chương
        </button>
        <span className="min-w-0 flex-1 basis-40 break-words font-semibold">{destination || (currentPage ? "Bàn biên tập" : "Mở một chương đã lưu hoặc tải ảnh lên")}</span>
        {currentPage && <span role="status" className="font-semibold">{saving ? "Đang lưu vào Kho…" : unsaved ? "Chưa lưu vào Kho" : separatePanel ? "Khung tách từ trang" : "Đã lưu vào Kho"}</span>}
        {currentPage && saveButton}
        {picker && <EditorChapterPicker owner={owner} initialProject={picker.project} initialChapter={picker.chapter} close={closePicker} open={switchChapter}/>}
      </div>}
      {(isScanningCurrentPage || isBatchScanning) && <div className="flex shrink-0 items-center justify-between gap-2 bg-pink-50 px-3 py-2 text-xs text-pink-950 dark:bg-slate-900 dark:text-white">
        <span role="status">{scanMessage} · {scanSeconds}s{scanSeconds>=15?" · Đang chờ dịch vụ AI":""}</span>
        <button type="button" className="shrink-0 rounded-lg border border-pink-400 px-3 py-1.5 font-bold" data-testid="studio-stop-page"
          onClick={()=>isBatchScanning ? handleStopBatchScan() : pageAbortRef.current?.abort()}>Dừng dịch</button>
      </div>}
      {scanError && <div role="alert" className="flex items-center justify-between gap-2 px-3 py-2 text-xs">{scanError}<button type="button" onClick={()=>setScanError("")}>Đóng</button></div>}
      {/* 1. Header Toolbar (gọn 1 hàng, cuộn ngang mượt trên điện thoại, không lặp tiêu đề khi nhúng trong /studio) */}
      <header className="flex items-center justify-between px-3 sm:px-5 py-1.5 sm:py-2 border-b backdrop-blur-md z-30 gap-2 overflow-x-auto shrink-0" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
        <div className="flex items-center gap-2.5 shrink-0">
          {!embedded && (
            <>
              <button
                onClick={handleBack}
                className={`flex items-center gap-2 transition-colors text-xs sm:text-sm font-medium cursor-pointer px-3 py-1.5 rounded-lg border ${
                  isDark
                    ? "text-slate-400 hover:text-pink-400 bg-slate-800/60 hover:bg-slate-800 border-slate-700/60"
                    : "text-[#9D5E7B] hover:text-[#E91E8C] bg-white hover:bg-pink-50 border-pink-200 shadow-xs"
                }`}
              >
                <ArrowLeft className="w-4 h-4" /> Quay lại
              </button>
              <div className={`h-4 w-px ${isDark ? "bg-slate-700" : "bg-pink-200"}`} />
            </>
          )}
          <div className="flex items-center gap-2">
            {(!embedded || externalTitle) && (
              <h1 className={`text-xs sm:text-sm font-bold flex items-center gap-1.5 max-w-[160px] sm:max-w-[240px] truncate ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                <Sparkles className="w-3.5 h-3.5 text-[#E91E8C] shrink-0" />
                <span className="truncate">{externalTitle || "Biên Tập & Dịch Canvas"}</span>
              </h1>
            )}
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap ${
              isDark ? "bg-slate-900 border-slate-700 text-slate-300" : "bg-[#FDF2F8] border-pink-200 text-[#6B2D50]"
            }`}>
              {currentPage ? (currentPage.studioChapterLabel ? "Trong chương" : "Trang") : "Chưa có trang"} {currentPage && <strong className="text-[#E91E8C]">{currentPageIndex + 1}/{job?.totalPages}</strong>}
            </span>
            {!embedded && currentPage?.isDirty && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold text-[10px] whitespace-nowrap">
                Chưa lưu
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Thanh chọn ngôn ngữ chuẩn Google Translate (Nguồn ⇄ Đích) - Hồng nhạt ở Light mode */}
          <div className="flex items-center gap-1.5 p-1 rounded-2xl border shadow-inner" style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)' }}>
            {/* Dropdown Ngôn ngữ Nguồn */}
            <div className="relative flex items-center">
              <select
                value={sourceLang}
                onChange={(e) => setSourceLang(e.target.value)}
                className="appearance-none font-semibold text-xs sm:text-sm pl-3.5 pr-8 py-1.5 rounded-xl border focus:outline-none transition-all cursor-pointer shadow-sm"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)', color: 'var(--text-main)' }}
              >
                {SOURCE_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}>
                    {lang.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="absolute right-2.5 text-[#E91E8C] pointer-events-none" />
            </div>

            {/* Nút Hoán đổi 2 Chiều (Swap Button) */}
            <button
              type="button"
              onClick={handleSwapLanguages}
              className="p-1.5 rounded-xl text-[#E91E8C] hover:bg-[#E91E8C]/10 transition-all active:scale-90 cursor-pointer"
              title="Hoán đổi ngôn ngữ nguồn và đích"
            >
              <ArrowLeftRight size={15} />
            </button>

            {/* Dropdown Ngôn ngữ Đích */}
            <div className="relative flex items-center">
              <select
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                className="appearance-none font-semibold text-xs sm:text-sm pl-3.5 pr-8 py-1.5 rounded-xl border focus:outline-none transition-all cursor-pointer shadow-sm"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-default)', color: 'var(--text-main)' }}
              >
                {TARGET_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}>
                    {lang.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="absolute right-2.5 text-[#E91E8C] pointer-events-none" />
            </div>
          </div>

          {/* Zoom controls */}
          <div className="flex items-center rounded-xl p-1 border text-xs" style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)' }}>
            <button
              onClick={() => setZoomLevel((z) => Math.max(50, z - 10))}
              className="p-1 hover:bg-[#E91E8C]/10 rounded transition-colors"
              style={{ color: 'var(--text-muted)' }}
              title="Thu nhỏ"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="px-2 font-mono font-bold min-w-[45px] text-center text-[#E91E8C]">
              {zoomLevel}%
            </span>
            <button
              onClick={() => setZoomLevel((z) => Math.min(200, z + 10))}
              className="p-1 hover:bg-[#E91E8C]/10 rounded transition-colors"
              style={{ color: 'var(--text-muted)' }}
              title="Phóng to"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {/* Undo / Redo */}
          <div className="flex items-center rounded-xl p-1 border text-xs" style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)' }}>
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="p-1.5 hover:bg-[#E91E8C]/10 rounded transition-colors disabled:opacity-35 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="p-1.5 hover:bg-[#E91E8C]/10 rounded transition-colors disabled:opacity-35 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Chuyển chế độ Xem sạch / Sửa khung chữ sống */}
          {currentPage && (
            <button
              type="button"
              onClick={async () => {
                if (studioViewMode === "edit" && currentPage.isDirty) {
                  await handleApplyRenderToPage(false);
                } else {
                  setStudioViewMode((m) => (m === "clean" ? "edit" : "clean"));
                }
              }}
              disabled={isApplyingRender}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                studioViewMode === "clean" && !currentPage.isDirty
                  ? "bg-pink-600 text-white border-pink-600 shadow-sm"
                  : currentPage.isDirty
                  ? "bg-amber-500 text-white border-amber-500 shadow-sm hover:bg-amber-600"
                  : isDark
                  ? "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                  : "bg-white border-pink-200 text-[#6B2D50] hover:bg-pink-50"
              }`}
              title="Kết xuất chữ mới vào ảnh hoàn chỉnh hoặc bật chế độ chỉnh sửa trực tiếp"
            >
              {isApplyingRender ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : currentPage.isDirty ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Layers className="w-3.5 h-3.5" />
              )}
              {isApplyingRender
                ? "Đang kết xuất..."
                : currentPage.isDirty
                ? "Áp dụng vào ảnh"
                : studioViewMode === "clean"
                ? "👁️ Xem ảnh hoàn chỉnh"
                : "✏️ Đang sửa bóng thoại"}
            </button>
          )}

          {/* NÚT QUÉT & DỊCH TRANG CHÍNH HIỆN TẠI (Tự thông minh: dịch bóng thoại hiện có nếu là truyện tranh AI hoặc vừa sửa thoại; quét OCR nếu là ảnh Manga gốc) */}
          <button
            type="button"
            data-testid="studio-translate-page"
            onClick={() => handleScanAndTranslateCurrentPage(false)}
            disabled={isScanningCurrentPage || isBatchScanning || !currentPage}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white shadow-md shadow-pink-900/30 transition-all disabled:opacity-50 cursor-pointer"
            title={
              shouldTranslateExistingBubbles(currentPage, job)
                ? "Dịch toàn bộ bóng thoại hiện có sang ngôn ngữ đích đã chọn (giữ nguyên vị trí & chỉnh sửa)"
                : "Quét OCR trang ảnh đang mở và dịch sang ngôn ngữ đã chọn"
            }
          >
            {isScanningCurrentPage ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-yellow-300 fill-yellow-300" />
            )}
            <span>
              {isScanningCurrentPage
                ? "Đang dịch..."
                : shouldTranslateExistingBubbles(currentPage, job)
                ? "Dịch bóng thoại"
                : "Dịch trang này"}
            </span>
          </button>

          {/* Nút phụ: Quét lại OCR ảnh gốc (hiện trên trang Manga thật sau khi đã sửa thoại nếu muốn quét lại từ đầu) */}
          {currentPage && !isComicStudioPage(currentPage, job) && (currentPage.bubbles?.length || 0) > 0 && currentPage.isDirty && (
            <button
              type="button"
              onClick={() => handleScanAndTranslateCurrentPage(true)}
              disabled={isScanningCurrentPage || isBatchScanning}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all disabled:opacity-50 cursor-pointer ${
                isDark
                  ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                  : "bg-white hover:bg-pink-50 text-[#6B2D50] border-pink-200"
              }`}
              title="Quét OCR lại từ ảnh Manga gốc (bỏ qua khung vừa sửa)"
            >
              <span>Quét lại OCR</span>
            </button>
          )}

          {/* Nút Dịch tất cả các trang khi có >= 2 trang */}
          {(job?.pageResults?.length || 0) > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleBatchScanAllPages(false)}
                disabled={isBatchScanning || isScanningCurrentPage}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all disabled:opacity-50 cursor-pointer ${
                  isDark
                    ? "bg-slate-800 hover:bg-slate-700 text-pink-300 border-slate-700"
                    : "bg-[#FDF2F8] hover:bg-pink-100 text-[#E91E8C] border-pink-200"
                }`}
                title="Quét và dịch tuần tự toàn bộ các trang hiện có"
              >
                {isBatchScanning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Languages className="w-3.5 h-3.5" />
                )}
                <span>
                  {isBatchScanning && batchProgress
                    ? `Đang dịch ${batchProgress.done}/${batchProgress.total}...`
                    : `Dịch cả ${job?.pageResults?.length} trang`}
                </span>
              </button>
              {isBatchScanning && (
                <button
                  type="button"
                  onClick={handleStopBatchScan}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                  title="Dừng ngay quá trình dịch hàng loạt"
                  data-testid="studio-stop-batch-btn"
                >
                  Dừng
                </button>
              )}
              {!isBatchScanning &&
                (job?.pageResults?.some((p) => p.status === "FAILED") ?? false) && (
                  <button
                    type="button"
                    onClick={() => handleBatchScanAllPages(true)}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
                    title="Chỉ dịch lại những trang bị lỗi"
                  >
                    Thử lại trang lỗi (
                    {job?.pageResults?.filter((p) => p.status === "FAILED").length || 0})
                  </button>
                )}
            </div>
          )}

          {/* Input ẩn để chọn tệp hình ảnh từ Windows */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept="image/*"
            multiple
            className="hidden"
          />

          {/* Nút Tải hình ảnh (thay thế nút Dịch cả chương) */}
          <button
            onClick={handleOpenFileDialog}
            disabled={uploading}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all disabled:opacity-50 cursor-pointer ${
              isDark
                ? "bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border-slate-700"
                : "bg-white hover:bg-pink-50 text-[#6B2D50] hover:text-[#E91E8C] border-pink-200 shadow-xs"
            }`}
            title="Tải hình ảnh từ máy tính (mở hộp thoại tệp Windows)"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E91E8C]" />
            ) : (
              <Upload className="w-3.5 h-3.5 text-[#E91E8C]" />
            )}
            <span>{uploading ? "Đang tải ảnh..." : "Tải hình ảnh"}</span>
          </button>

          {/* Nút Từ điển truyện (Series Glossary) */}
          <button
            type="button"
            onClick={() => setIsGlossaryOpen(true)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              isDark
                ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                : "bg-white hover:bg-pink-50 text-[#6B2D50] hover:text-[#E91E8C] border-pink-200"
            }`}
            title="Quản lý Từ điển thuật ngữ & quy tắc xưng hô theo bộ truyện"
          >
            <BookMarked className="w-3.5 h-3.5 text-[#E91E8C]" />
            <span>Từ điển</span>
          </button>

          {/* Nút So sánh Trước / Sau (tự động render trước nếu có chỉnh sửa) */}
          {currentPage && (currentPage.finalUrl || currentPage.inpaintedUrl || (currentPage.bubbles?.length || 0) > 0) && (
            <button
              type="button"
              onClick={async () => {
                if (currentPage.isDirty || !currentPage.finalUrl) {
                  await handleApplyRenderToPage(true);
                }
                setIsCompareOpen(true);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                isDark
                  ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                  : "bg-white hover:bg-pink-50 text-[#6B2D50] hover:text-[#E91E8C] border-pink-200"
              }`}
              title="So sánh trực quan Bản gốc / Bản hoàn chỉnh mới nhất"
            >
              <Columns2 className="w-3.5 h-3.5 text-[#E91E8C]" />
              <span>So sánh</span>
            </button>
          )}

          {/* Nút Lồng tiếng đa giọng trực tiếp từ các bóng thoại đã dịch trên Studio */}
          {studioMangaDubbingLines.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMangaDubbing((v) => !v)}
              data-testid="studio-manga-dubbing-toggle"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                showMangaDubbing
                  ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-sm"
                  : isDark
                  ? "bg-slate-800 hover:bg-slate-700 text-pink-300 border-slate-700"
                  : "bg-[#FDF2F8] hover:bg-pink-100 text-[#E91E8C] border-pink-200"
              }`}
              title={`Nghe lồng tiếng đa giọng cho ${studioMangaDubbingLines.length} lời thoại`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Lồng tiếng ({studioMangaDubbingLines.length})</span>
            </button>
          )}

          {/* [V31-2] Khôi phục bản lưu trước đó trên SQL Server (hiện sau khi đã lưu đè trang Studio) */}
          {currentPage?.studioPageId && currentPage?.hasPreviousSnapshot && (
            <button
              type="button"
              disabled={restoringSnapshot || saving}
              onClick={handleRestorePreviousStudioPage}
              data-testid="studio-restore-snapshot-btn"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all disabled:opacity-50 cursor-pointer ${
                isDark
                  ? "bg-amber-950/50 border-amber-700/70 text-amber-300 hover:bg-amber-900/50"
                  : "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100"
              }`}
              title="Hoàn tác 1 chạm về ảnh & lời thoại ngay trước lần Lưu gần nhất"
            >
              {restoringSnapshot ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Undo2 className="w-3.5 h-3.5" />
              )}
              <span>Khôi phục bản lưu trước</span>
            </button>
          )}

          {/* Nút Tải ảnh PNG đã kết xuất đúng 100% nội dung vừa sửa */}
          {currentPage && (currentPage.finalUrl || currentPage.inpaintedUrl || currentPage.originalUrl) && (
            <button
              type="button"
              onClick={async () => {
                try {
                  let downloadHref: string | null = null;
                  if (currentPage.isDirty || studioViewMode === "edit" || (currentPage.bubbles?.length || 0) > 0) {
                    const overflow:string[]=[];
                    downloadHref=await buildCurrentRenderedDataUrl(currentPage,overflow,true);
                    if(overflow.length || !downloadHref) { toast.error("Kiểm tra chữ tràn trước khi tải.");return; }
                  }
                  if (!downloadHref) {
                    downloadHref = getSafeImageUrl(
                      currentPage.finalUrl || currentPage.inpaintedUrl || currentPage.originalUrl
                    );
                  }
                  if (!downloadHref) return;

                  if (downloadHref.startsWith("data:")) {
                    const a = document.createElement("a");
                    a.href = downloadHref;
                    a.download = `lumina-studio-page-${currentPageIndex + 1}.png`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                  } else {
                    const resp = await fetch(downloadHref);
                    const blob = await resp.blob();
                    const objUrl = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = objUrl;
                    a.download = `lumina-studio-page-${currentPageIndex + 1}.png`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(objUrl);
                  }
                  toast.success(`Đã tải trang ${currentPageIndex + 1} (kèm toàn bộ chữ vừa sửa) dạng PNG.`);
                } catch {
                  toast.error("Không thể tải ảnh trang hiện tại.");
                }
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border lumina-press cursor-pointer ${
                isDark
                  ? "bg-slate-800/80 border-slate-700 text-slate-200 hover:border-[#E91E8C]"
                  : "bg-white border-pink-200 text-[#1A0A14] hover:border-[#E91E8C]"
              }`}
              title="Tải ảnh trang hiện tại (kèm toàn bộ chỉnh sửa mới nhất) dạng PNG về máy"
            >
              <Download className="w-3.5 h-3.5 text-[#E91E8C]" />
              <span>Tải PNG</span>
            </button>
          )}

          {/* Nút Xuất bản vào chương (chỉ hiện khi có chapterId trên hệ thống) */}
          {job?.id && chapterId && (
            <button
              type="button"
              disabled={publishing}
              onClick={async () => {
                setPublishing(true);
                try {
                  let imageDataUrl: string | undefined;
                  if (currentPage && (currentPage.isDirty || studioViewMode === "edit")) {
                    const rendered = await handleApplyRenderToPage(true);
                    if(!rendered) return;
                    if (rendered && rendered.startsWith("data:image/")) {
                      imageDataUrl = rendered;
                    }
                  }
                  const res = await fetch(`/api/manga/translate/job/${job.id}/publish`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      chapterId: chapterId || job.chapterId,
                      pageId: currentPage?.id,
                      pageIndex: currentPageIndex,
                      bubbles: currentPage?.bubbles,
                      inpaintedUrl: currentPage?.inpaintedUrl,
                      imageDataUrl,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    toast.error(data.message || "Xuất bản thất bại (yêu cầu quyền Admin/Manager)");
                  } else {
                    toast.success(data.message || "Đã xuất bản chương dịch thành công!");
                  }
                } catch {
                  toast.error("Lỗi kết nối khi xuất bản");
                } finally {
                  setPublishing(false);
                }
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all disabled:opacity-50 cursor-pointer"
              title="Xuất bản kết quả dịch vào chương truyện để hiển thị ngoài Reader (Quản trị viên)"
            >
              {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{publishing ? "Đang xuất bản..." : "Xuất bản"}</span>
            </button>
          )}

          {currentPage && <button type="button" className="px-2 text-xs font-bold" disabled={isApplyingRender}
            data-testid="canvas-preview" onClick={()=>void inspectPage(false)}>Xem thử 360 px</button>}
          {(!embedded || chapterId) && saveButton}
        </div>
      </header>
      {preview && <dialog ref={previewDialog} onClose={()=>setPreview(undefined)} aria-label="Đối chiếu trang"
          className="m-auto max-h-[90dvh] w-[min(96vw,800px)] overflow-auto rounded-xl bg-white p-4 text-sm text-slate-900 backdrop:bg-black/60 dark:bg-[#0B0D17] dark:text-white">
        <h2 className="font-bold">{preview.save ? "Xác nhận cập nhật" : "Xem thử"} · {destination || "Trang "+(currentPageIndex+1)}</h2>
        {preview.save && <p className="my-2">Chỉ thay đổi trang này trong Kho. Các trang khác giữ nguyên.</p>}
        {preview.warnings.map((w,i)=><p role="alert" key={i} className="my-2 text-amber-800 dark:text-amber-300">{w}</p>)}
        <div className="flex flex-wrap justify-center gap-3">
          {preview.before && <figure className="w-full max-w-[360px]"><figcaption>Đã lưu</figcaption>
            <NextImage unoptimized width={360} height={700} alt="Bản máy chủ" className="w-full h-auto" src={getSafeImageUrl(preview.before)}/></figure>}
          <figure className="w-full max-w-[360px]"><figcaption>Bản vừa sửa · {preview.page.bubbles.length} bóng thoại</figcaption>
            <NextImage unoptimized width={360} height={700} alt="Bản xem thử" className="w-full h-auto" src={preview.src}/></figure>
        </div>
        <div className="sticky bottom-0 flex flex-wrap gap-3 bg-inherit py-3">
          <button type="button" onClick={()=>previewDialog.current?.close()}>Quay lại sửa</button>
          {preview.save && <button type="button" data-testid="confirm-canvas-save" className="rounded-lg bg-[#E91E8C] px-3 py-2 font-bold text-white disabled:opacity-50"
            disabled={preview.blocked || saving || currentPage!==preview.page}
            onClick={()=>{setPreview(undefined);void handleSavePage();}}>Xác nhận lưu</button>}
        </div>
      </dialog>}

      {showMangaDubbing && studioMangaDubbingLines.length > 0 && (
        <StudioDubbingPlayer
          lines={studioMangaDubbingLines}
          language={job?.targetLang || targetLang}
          mode="comic"
          onActiveSectionChange={(idx) => setCurrentPageIndex(idx)}
        />
      )}

      {/* [V18-MobileFix] Thanh chuyển 3 vùng làm việc riêng cho Điện thoại / Tablet dọc (< lg) */}
      <div className={`lg:hidden flex items-center gap-1.5 px-3 py-2 border-b shrink-0 ${
        isDark ? "bg-slate-900/95 border-slate-800" : "bg-[#FFF5F9] border-pink-100"
      }`}>
        {(
          [
            { id: "pages", label: `Trang (${job?.totalPages || 0})` },
            { id: "canvas", label: "Khung ảnh" },
            { id: "inspector", label: `Lời thoại (${currentPage?.bubbles?.length || 0})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobilePanel(tab.id)}
            className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer truncate ${
              mobilePanel === tab.id
                ? "bg-[#E91E8C] text-white shadow-sm"
                : isDark
                ? "bg-slate-950 text-slate-300 border border-slate-800"
                : "bg-white text-[#6B2D50] border border-pink-200/80"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 2. Main Workspace */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: Page Thumbnails Strip */}
        <aside className={`${
          mobilePanel === "pages" ? "flex w-full" : "hidden"
        } lg:flex lg:w-48 lg:border-r flex-col p-3 overflow-y-auto z-20 shrink-0 ${
          isDark
            ? "bg-slate-900/60 border-slate-800/80"
            : "bg-[#FAFAFA] border-pink-100"
        }`}>
          <div className="flex items-center justify-between gap-1 mb-2.5 px-1">
            <span className={`text-xs font-bold uppercase tracking-wider ${
              isDark ? "text-slate-400" : "text-[#9D5E7B]"
            }`}>
              Trang ({job?.totalPages || 0})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleOpenFileDialog}
                className="p-1 rounded-md hover:bg-[#E91E8C]/15 text-[#E91E8C] cursor-pointer"
                title="Thêm ảnh từ máy tính"
                aria-label="Thêm ảnh từ máy tính"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {job && (job.pageResults?.length || 0) > 0 && !chapterId && (
                <button
                  type="button"
                  onClick={handleClearWorkspace}
                  data-testid="studio-clear-workspace-btn"
                  className="p-1 rounded-md hover:bg-red-500/15 text-red-500 cursor-pointer"
                  title="Dọn bàn mới"
                  aria-label="Dọn bàn mới"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-col gap-2.5">
            {job?.pageResults?.map((page, idx) => (
              <div
                key={page.id}
                id={`thumb-page-${idx}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setCurrentPageIndex(idx);
                  setSelectedBubbleId(null);
                  setMobilePanel("canvas");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setCurrentPageIndex(idx);
                    setSelectedBubbleId(null);
                    setMobilePanel("canvas");
                  }
                }}
                className={`group relative flex flex-col items-center p-2 rounded-xl border transition-all text-left overflow-hidden cursor-pointer ${
                  currentPageIndex === idx
                    ? isDark
                      ? "border-pink-500 bg-pink-950/20 shadow-md shadow-pink-900/20"
                      : "border-[#E91E8C] bg-[#FFF5F9] shadow-sm ring-1 ring-[#E91E8C]/30"
                    : isDark
                    ? "border-slate-800 hover:border-slate-700 bg-slate-900/40"
                    : "border-pink-100 hover:border-pink-200 bg-white"
                }`}
              >
                {!chapterId && (
                  <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-950/80 rounded-md p-0.5">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleMoveStudioPage(idx, -1); }}
                        className="p-0.5 text-white hover:text-pink-300 cursor-pointer"
                        title="Đẩy lên"
                        aria-label={`Đẩy trang ${idx + 1} lên`}
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                    )}
                    {idx < (job.pageResults?.length || 1) - 1 && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleMoveStudioPage(idx, 1); }}
                        className="p-0.5 text-white hover:text-pink-300 cursor-pointer"
                        title="Đẩy xuống"
                        aria-label={`Đẩy trang ${idx + 1} xuống`}
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleRemoveStudioPage(idx); }}
                      className="p-0.5 text-red-400 hover:text-red-300 cursor-pointer"
                      title="Gỡ trang khỏi bàn"
                      aria-label={`Gỡ trang ${idx + 1}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
                <div className={`w-full h-28 rounded-lg overflow-hidden flex items-center justify-center relative ${
                  isDark ? "bg-slate-950" : "bg-[#FDF2F8]/60"
                }`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={getSafeImageUrl(page.originalUrl)}
                    alt={`Trang ${idx + 1}`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      // [V36-Fix] Chặn vòng lặp vô hạn onError & tự thử lại 1 nhịp qua /api/proxy (tránh rơi sang link gốc bị chặn hotlink 403!)
                      const target = e.currentTarget;
                      if (target.dataset.fallbackDone === "1") {
                        target.style.opacity = "0";
                        return;
                      }
                      target.dataset.fallbackDone = "1";
                      const safeUrl = getSafeImageUrl(page.originalUrl);
                      if (safeUrl.startsWith("/api/proxy?")) {
                        setTimeout(() => {
                          target.src = `${safeUrl}&r=1`;
                        }, 800);
                        return;
                      }
                      const rawFallback = page.originalUrl ? page.originalUrl.trim() : "";
                      const resolvedFallback = rawFallback
                        ? new URL(rawFallback, window.location.origin).href
                        : "";
                      if (resolvedFallback && target.src !== resolvedFallback) {
                        target.src = resolvedFallback;
                      } else {
                        target.style.opacity = "0";
                      }
                    }}
                  />
                  {page.status === "PROCESSING" && (
                    <div className="absolute inset-0 bg-slate-950/70 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-pink-400 animate-spin" />
                    </div>
                  )}
                </div>
                <div className="w-full mt-1.5 flex items-center justify-between text-[11px]">
                  <span className={`font-semibold ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
                    {page.id.startsWith("comic_panel_") && !page.studioPageId ? "Khung "+(Number(page.id.split("_").at(-1))+1) : "Trang "+(page.studioPageNumber ?? idx+1)}
                    {page.isDirty && " · Chưa lưu"}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                      page.status === "FAILED"
                        ? isDark
                          ? "bg-red-950 text-red-300 border border-red-800"
                          : "bg-red-50 text-red-600 border border-red-200"
                        : page.status === "COMPLETED"
                        ? isDark
                          ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                          : "bg-emerald-50 text-emerald-600 border border-emerald-200"
                        : page.status === "PROCESSING"
                        ? isDark
                          ? "bg-amber-950 text-amber-400 border border-amber-800"
                          : "bg-amber-50 text-amber-600 border border-amber-200"
                        : isDark
                        ? "bg-slate-800 text-slate-400"
                        : "bg-pink-50 text-[#9D5E7B]"
                    }`}
                  >
                    {page.status === "FAILED" ? "Lỗi" : `${page.bubbles?.length || 0} bóng`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Center: Interactive Canvas Editor (Hỗ trợ Drag & Drop thả thẳng ảnh!) */}
        <main
          ref={canvasContainerRef}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDraggingFiles) setIsDraggingFiles(true);
          }}
          onDragLeave={() => setIsDraggingFiles(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFiles(false);
            const droppedFiles = e.dataTransfer?.files;
            if (droppedFiles && droppedFiles.length > 0 && fileInputRef.current) {
              const dt = new DataTransfer();
              Array.from(droppedFiles).forEach((f) => dt.items.add(f));
              fileInputRef.current.files = dt.files;
              fileInputRef.current.dispatchEvent(new Event("change", { bubbles: true }));
            }
          }}
          className={`${
            mobilePanel === "canvas" ? "flex flex-1" : "hidden"
          } lg:flex lg:flex-1 relative overflow-auto items-center justify-center p-4 sm:p-6 lg:p-8 transition-colors ${
            isDraggingFiles ? "ring-4 ring-inset ring-[#E91E8C]/60" : ""
          } ${
            isDark ? "bg-slate-950" : "bg-[#F8FAFC]"
          }`}
          style={!isDark ? {
            backgroundImage: "radial-gradient(rgba(233, 30, 140, 0.08) 1px, transparent 1px)",
            backgroundSize: "24px 24px"
          } : undefined}
        >
          {loading ? (
            <div className="flex flex-col items-center gap-3 text-slate-400">
              <Loader2 className="w-8 h-8 text-pink-500 animate-spin" />
              <p className={`text-sm ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>Đang tải tài nguyên Studio...</p>
            </div>
          ) : !currentPage ? (
            <div className="text-center max-w-2xl w-full space-y-5 p-6">
              <div className="space-y-1.5">
                <h3 className={`text-lg font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                  Bàn Biên Tập &amp; Dịch Truyện Tranh Lumina Studio
                </h3>
                <p className={`text-xs leading-relaxed ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                  Chọn 1 trong 3 lối bắt đầu bên dưới — hoặc kéo thả trực tiếp ảnh PNG/JPG/WebP vào đây!
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                <button
                  type="button"
                  onClick={handleOpenFileDialog}
                  disabled={uploading}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2 hover:border-[#E91E8C] ${
                    isDark ? "bg-slate-900 border-slate-800" : "bg-white border-pink-200 shadow-sm"
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-[#E91E8C]/12 text-[#E91E8C] flex items-center justify-center">
                    {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
                  </div>
                  <p className="text-xs font-extrabold">1. Tải ảnh từ máy</p>
                  <p className="text-[11px] opacity-75">Quét OCR, xóa chữ tự động &amp; dịch bóng thoại đa ngôn ngữ.</p>
                </button>
                <button
                  type="button"
                  onClick={embedded && !chapterId ? openPicker : () => router.push("/my-works")}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2 hover:border-[#E91E8C] ${
                    isDark ? "bg-slate-900 border-slate-800" : "bg-white border-pink-200 shadow-sm"
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center">
                    <FolderHeart className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-extrabold">2. Chọn truyện và chương</p>
                  <p className="text-[11px] opacity-75">Tiếp tục chỉnh lời thoại, đổi kiểu bóng &amp; lồng tiếng truyện đã vẽ.</p>
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/create?tab=prompt-comic")}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2 hover:border-[#E91E8C] ${
                    isDark ? "bg-slate-900 border-slate-800" : "bg-white border-pink-200 shadow-sm"
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-purple-500/12 text-purple-500 flex items-center justify-center">
                    <Clapperboard className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-extrabold">3. Tạo truyện AI mới</p>
                  <p className="text-[11px] opacity-75">Đúc nhân vật cố định và vẽ truyện tranh từ 1 câu Prompt.</p>
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`relative transition-transform duration-100 shadow-2xl rounded-lg overflow-hidden border ${
                isDark ? "border-slate-800" : "border-pink-200 shadow-pink-200/30"
              }`}
              style={{
                transform: `scale(${zoomLevel / 100})`,
                transformOrigin: "center center",
              }}
            >
              {/* Trang truyện hiển thị (tuyệt đối không bao giờ hiện đè finalUrl + Overlay cùng lúc!):
                  - Khi đang xem sạch (!showEditableOverlay): hiện thẳng finalUrl
                  - Khi đang sửa / isDirty / chưa kết xuất (showEditableOverlay): hiện nền sạch đã tẩy chữ (inpaintedUrl) + Overlay */}
              {(() => {
                const showEditableOverlay =
                  studioViewMode === "edit" || Boolean(currentPage.isDirty) || !currentPage.finalUrl;
                return (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getSafeImageUrl(
                        !showEditableOverlay && currentPage.finalUrl
                          ? currentPage.finalUrl
                          : currentPage.inpaintedUrl || currentPage.originalUrl
                      )}
                      alt="Trang truyện Manga"
                      referrerPolicy="no-referrer"
                      className="max-h-[82vh] w-auto object-contain block pointer-events-none"
                      onError={(e) => {
                        // [V36-Fix] Chặn vòng lặp vô hạn onError trên khung ảnh chính & thử lại 1 nhịp qua /api/proxy nếu CDN nghẽn thoáng qua
                        const target = e.currentTarget;
                        if (target.dataset.fallbackDone === "1") {
                          target.style.display = "none";
                          return;
                        }
                        target.dataset.fallbackDone = "1";
                        const safeUrl = getSafeImageUrl(currentPage.originalUrl);
                        if (safeUrl.startsWith("/api/proxy?")) {
                          setTimeout(() => {
                            target.src = `${safeUrl}&r=1`;
                          }, 800);
                          return;
                        }
                        const rawFallback = currentPage.originalUrl ? currentPage.originalUrl.trim() : "";
                        const resolvedFallback = rawFallback
                          ? new URL(rawFallback, window.location.origin).href
                          : "";
                        if (resolvedFallback && target.src !== resolvedFallback) {
                          target.src = resolvedFallback;
                        } else {
                          target.style.display = "none";
                        }
                      }}
                    />

                    {/* Lớp phủ tương tác sống WYSIWYG */}
                    {showEditableOverlay && (
                      <StudioBubbleOverlay
                        bubbles={currentPage.bubbles || []}
                        selectedBubbleId={selectedBubbleId}
                        hasInpaintedBg={Boolean(currentPage.inpaintedUrl)}
                        onSelectBubble={(id) => {
                          setSelectedBubbleId(id);
                        }}
                        onBubbleMouseDown={handleBubbleMouseDown}
                        onResizeMouseDown={handleResizeMouseDown}
                      />
                    )}
                  </>
                );
              })()}
            </div>
          )}
        </main>

        {/* Right: Bảng bản dịch song song kế bên & Thuộc tính (Theo yêu cầu) */}
        <aside className={`${
          mobilePanel === "inspector" ? "flex w-full" : "hidden"
        } lg:flex lg:w-88 xl:w-96 lg:border-l flex-col p-4 z-20 overflow-y-auto shrink-0 backdrop-blur-md ${
          isDark
            ? "bg-slate-900/90 border-slate-800/80"
            : "bg-white/95 border-pink-100 shadow-lg shadow-pink-100/50"
        }`}>
          {/* Tab Switcher */}
          <div className={`flex items-center gap-1 p-1 rounded-xl border mb-4 shrink-0 ${
            isDark
              ? "bg-slate-950 border-slate-800"
              : "bg-[#FDF2F8] border-pink-200"
          }`}>
            <button
              onClick={() => setActiveSidebarTab("translations")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeSidebarTab === "translations"
                  ? "bg-pink-600 text-white shadow-sm"
                  : isDark
                  ? "text-slate-400 hover:text-white hover:bg-slate-900"
                  : "text-[#9D5E7B] hover:text-[#1A0A14] hover:bg-white"
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>Bản dịch ({currentPage?.bubbles?.length || 0})</span>
            </button>
            <button
              onClick={() => setActiveSidebarTab("properties")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeSidebarTab === "properties"
                  ? "bg-pink-600 text-white shadow-sm"
                  : isDark
                  ? "text-slate-400 hover:text-white hover:bg-slate-900"
                  : "text-[#9D5E7B] hover:text-[#1A0A14] hover:bg-white"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Định dạng khung</span>
            </button>
          </div>

          {/* TAB 1: PHẦN DỊCH HIỆN KẾ BÊN TRANG TRUYỆN */}
          {activeSidebarTab === "translations" ? (
            <div className="flex flex-col flex-1 overflow-y-auto">
              <div className={`flex items-center justify-between pb-3 border-b mb-3 ${
                isDark ? "border-slate-800" : "border-pink-100"
              }`}>
                <span className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? "text-slate-300" : "text-[#1A0A14]"
                }`}>
                  <BookOpen className="w-4 h-4 text-pink-400" />
                  Danh sách lời thoại trang {currentPageIndex + 1}
                </span>
                <button
                  onClick={handleAddBubble}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer ${
                    isDark
                      ? "bg-slate-800 hover:bg-slate-700 text-pink-300 border-slate-700"
                      : "bg-[#FDF2F8] hover:bg-[#FCE7F3] text-[#E91E8C] border-pink-200"
                  }`}
                >
                  <Plus className="w-3 h-3" /> Thêm khung
                </button>
              </div>

              {(partialMissingByPage[currentPageIndex]?.length || 0) > 0 && currentPage && (
                <div className={`mb-3 p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                  isDark
                    ? "bg-amber-950/30 border-amber-500/40 text-amber-200"
                    : "bg-amber-50 border-amber-300 text-amber-900"
                }`}>
                  <span>
                    PARTIAL ({Math.max(0, (currentPage.bubbles?.length || 0) - partialMissingByPage[currentPageIndex].length)}/{currentPage.bubbles?.length || 0}) — còn {partialMissingByPage[currentPageIndex].length} bóng lỗi
                  </span>
                  <button
                    type="button"
                    disabled={isScanningCurrentPage || isBatchScanning}
                    onClick={()=>void handleScanAndTranslateCurrentPage(false,partialMissingByPage[currentPageIndex])}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Thử lại bóng thiếu
                  </button>
                </div>
              )}

              {currentPage?.bubbles && currentPage.bubbles.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {currentPage.bubbles.map((bubble, bIdx) => {
                    const isSelected = selectedBubbleId === bubble.id;
                    const isMissing = (partialMissingByPage[currentPageIndex] || []).includes(bubble.id);
                    return (
                      <div
                        key={bubble.id}
                        onClick={() => setSelectedBubbleId(bubble.id)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer ${
                          isMissing
                            ? isDark
                              ? "border-amber-500 bg-amber-950/20 ring-1 ring-amber-500/40"
                              : "border-amber-400 bg-amber-50/70 ring-1 ring-amber-400/40"
                            : isSelected
                            ? isDark
                              ? "border-pink-500 bg-pink-950/20 shadow-md shadow-pink-900/20 ring-1 ring-pink-500/50"
                              : "border-[#E91E8C] bg-[#FFF5F9] shadow-sm ring-1 ring-[#E91E8C]/30"
                            : isDark
                            ? "border-slate-800 hover:border-slate-700 bg-slate-950/60"
                            : "border-pink-100 hover:border-pink-200 bg-white"
                        }`}
                      >
                        {/* Header của hộp thoại */}
                        <div className="flex items-center justify-between mb-2">
                          <span className="px-2 py-0.5 rounded-full bg-pink-600 text-white font-bold text-[10px] flex items-center gap-1">
                            Khung #{bubble.readingOrder || bIdx + 1}
                            {isMissing && <span className="ml-1 px-1 rounded bg-amber-400 text-slate-950">Thiếu</span>}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedBubbleId(bubble.id);
                                setActiveSidebarTab("properties");
                              }}
                              className={`p-1 transition-colors ${
                                isDark ? "text-slate-400 hover:text-pink-400" : "text-[#9D5E7B] hover:text-[#E91E8C]"
                              }`}
                              title="Tùy chỉnh font, cỡ chữ & vị trí"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteBubble(bubble.id);
                              }}
                              className={`p-1 transition-colors ${
                                isDark ? "text-slate-400 hover:text-red-400" : "text-[#9D5E7B] hover:text-red-500"
                              }`}
                              title="Xóa bóng thoại này"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Văn bản gốc */}
                        {bubble.originalText && (
                          <div className="mb-2">
                            <span className={`text-[10px] font-semibold uppercase tracking-wider block mb-0.5 ${
                              isDark ? "text-slate-400" : "text-[#9D5E7B]"
                            }`}>
                              Văn bản gốc:
                            </span>
                            <p className={`text-xs font-mono p-2 rounded-lg border leading-relaxed break-words ${
                              isDark
                                ? "text-slate-300 bg-slate-900/90 border-slate-800/80"
                                : "text-[#6B2D50] bg-[#FAFAFA] border-pink-100"
                            }`}>
                              {bubble.originalText}
                            </p>
                          </div>
                        )}

                        {/* Lời dịch trực tiếp (Editable) */}
                        <div>
                          <span className={`text-[10px] font-bold uppercase tracking-wider block mb-0.5 ${
                            isDark ? "text-pink-400" : "text-[#E91E8C]"
                          }`}>
                            Bản dịch:
                          </span>
                          <textarea
                            value={bubble.translatedText}
                            onChange={(e) => {
                              const newText = e.target.value;
                              const updated = (currentPage.bubbles || []).map((b) =>
                                b.id === bubble.id ? { ...b, translatedText: newText } : b
                              );
                              updateCurrentPageBubbles(updated);
                            }}
                            rows={3}
                            className={`w-full rounded-lg p-2 text-xs focus:outline-none resize-none leading-relaxed transition-all border ${
                              isDark
                                ? "bg-slate-900 border-slate-700 focus:border-pink-500 text-white"
                                : "bg-white border-pink-200 focus:border-[#E91E8C] text-[#1A0A14]"
                            }`}
                            placeholder="Nhập bản dịch..."
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-16 px-4">
                  <Zap className={`w-10 h-10 mx-auto mb-3 ${isDark ? "text-slate-700" : "text-pink-200"}`} />
                  <p className={`text-xs font-semibold mb-1 ${isDark ? "text-slate-400" : "text-[#1A0A14]"}`}>
                    Chưa quét bản dịch cho trang này
                  </p>
                  <p className={`text-[11px] mb-4 leading-relaxed ${isDark ? "text-slate-500" : "text-[#6B2D50]"}`}>
                    Bấm nút <strong>&quot;Dịch trang này&quot;</strong> ở trên để AI tự động phát hiện các bong bóng thoại và hiện danh sách dịch ngay tại đây.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleScanAndTranslateCurrentPage(false)}
                    disabled={isScanningCurrentPage}
                    className="px-4 py-2 bg-gradient-to-r from-pink-600 to-purple-600 text-white rounded-xl text-xs font-bold hover:opacity-90 shadow-md transition-all cursor-pointer"
                  >
                    {isScanningCurrentPage ? "Đang quét..." : "Quét & Dịch ngay"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* TAB 2: THUỘC TÍNH ĐỊNH DẠNG BÓNG THOẠI */
            <div className="flex flex-col flex-1 overflow-y-auto">
              <div className={`flex items-center justify-between pb-3 border-b mb-4 ${
                isDark ? "border-slate-800" : "border-pink-100"
              }`}>
                <h2 className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? "text-slate-300" : "text-[#1A0A14]"
                }`}>
                  <Type className="w-4 h-4 text-pink-400" />
                  Định dạng khung thoại
                </h2>
                <button
                  onClick={handleAddBubble}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer ${
                    isDark
                      ? "bg-slate-800 hover:bg-slate-700 text-pink-300 border-slate-700"
                      : "bg-[#FDF2F8] hover:bg-[#FCE7F3] text-[#E91E8C] border-pink-200"
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" /> Thêm khung
                </button>
              </div>

              {selectedBubble ? (
                <div className="flex flex-col gap-4">
                  {/* Thứ tự đọc & Tọa độ */}
                  <div className={`flex items-center justify-between p-2.5 rounded-lg border text-xs ${
                    isDark
                      ? "bg-slate-950 border-slate-800"
                      : "bg-[#FDF2F8] border-pink-200"
                  }`}>
                    <div>
                      <span className={isDark ? "text-slate-400" : "text-[#6B2D50]"}>Thứ tự đọc:</span>
                      <span className={`ml-1.5 font-bold ${isDark ? "text-pink-400" : "text-[#E91E8C]"}`}>
                        #{selectedBubble.readingOrder}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDuplicateBubble(selectedBubble.id)}
                        className={`p-1 transition-colors cursor-pointer ${
                          isDark ? "text-slate-400 hover:text-pink-400" : "text-[#9D5E7B] hover:text-[#E91E8C]"
                        }`}
                        title="Nhân bản khung thoại (Ctrl+D)"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBubble(selectedBubble.id)}
                        className={`p-1 transition-colors cursor-pointer ${
                          isDark ? "text-slate-400 hover:text-red-400" : "text-[#9D5E7B] hover:text-red-500"
                        }`}
                        title="Xóa bóng thoại này (Delete)"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Lời dịch Tiếng Việt + Trợ lý AI viết lại 1-click */}
                  <div>
                    <label className={`text-xs font-semibold block mb-1 ${isDark ? "text-slate-300" : "text-[#1A0A14]"}`}>
                      Lời dịch (cập nhật trực tiếp lên khung):
                    </label>
                    <label className="block text-xs mb-2">
                      <input type="checkbox" checked={!!selectedBubble.vertical} onChange={e=>handleUpdateSelectedBubble({vertical:e.target.checked})}/> Chữ dọc · Nhật
                    </label>
                    <textarea
                      data-testid="canvas-dialogue"
                      value={selectedBubble.translatedText}
                      onChange={(e) =>
                        handleUpdateSelectedBubble({ translatedText: e.target.value })
                      }
                      rows={3}
                      className={`w-full rounded-lg p-2.5 text-xs focus:outline-none resize-none leading-relaxed border ${
                        isDark
                          ? "bg-slate-950 border-slate-700 focus:border-pink-500 text-white"
                          : "bg-white border-pink-200 focus:border-[#E91E8C] text-[#1A0A14]"
                      }`}
                      placeholder="Nhập bản dịch..."
                    />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: "shorter", label: "Rút gọn" },
                          { id: "natural", label: "Tự nhiên" },
                          { id: "xianxia", label: "Cổ trang" },
                          { id: "dramatic", label: "Kịch tính" },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={Boolean(rewritingMode)}
                          onClick={() => handleRewriteBubble(preset.id)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                            isDark
                              ? "bg-slate-800 border-slate-700 text-pink-300 hover:bg-slate-700"
                              : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-pink-100"
                          }`}
                        >
                          {rewritingMode === preset.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Wand2 className="w-3 h-3" />
                          )}
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Nhân vật nói (dùng cho Lồng tiếng đa giọng & Dịch ngữ cảnh) + 6 Kiểu bóng thoại */}
                  <div className={`pt-2 border-t space-y-2.5 ${isDark ? "border-slate-800/80" : "border-pink-100"}`}>
                    <div>
                      <label className={`text-xs font-semibold block mb-1 ${isDark ? "text-slate-300" : "text-[#1A0A14]"}`}>
                        Nhân vật nói (cho Lồng tiếng &amp; Dịch):
                      </label>
                      <input
                        type="text"
                        value={selectedBubble.speaker || ""}
                        onChange={(e) => handleUpdateSelectedBubble({ speaker: e.target.value })}
                        placeholder="VD: Kael, Sera, Dẫn chuyện..."
                        className={`w-full px-2.5 py-1.5 rounded-lg text-xs border focus:outline-none focus:border-[#E91E8C] ${
                          isDark
                            ? "bg-slate-950 border-slate-700 text-slate-200"
                            : "bg-[#FDF2F8] border-pink-200 text-[#1A0A14]"
                        }`}
                      />
                    </div>
                    <span className={`text-xs font-semibold block ${isDark ? "text-slate-300" : "text-[#1A0A14]"}`}>
                      Kiểu khung thoại (6 kiểu):
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: "oval", label: "Thoại" },
                          { id: "cloud", label: "Nghĩ" },
                          { id: "shout", label: "Hét" },
                          { id: "whisper", label: "Thì thầm" },
                          { id: "caption", label: "Hộp" },
                          { id: "sfx", label: "SFX" },
                        ] as { id: BubbleShape; label: string }[]
                      ).map((opt) => {
                        const active = (selectedBubble.shape || "oval") === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              handleUpdateSelectedBubble({
                                shape: opt.id,
                                bgOpacity: opt.id === "sfx" ? 0 : opt.id === "whisper" ? 0.90 : selectedBubble.bgOpacity ?? 0.96,
                                strokeColor: opt.id === "sfx" ? "#ffffff" : "#0f172a",
                              })
                            }
                            className={`py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                              active
                                ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                                : isDark
                                ? "bg-slate-950 border-slate-700 text-slate-300 hover:border-pink-500"
                                : "bg-[#FDF2F8] border-pink-200 text-[#6B2D50] hover:border-[#E91E8C]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={isDark ? "text-slate-400" : "text-[#6B2D50]"}>Đuôi trỏ:</span>
                      <div className="flex gap-1">
                        {(
                          [
                            { id: "none", label: "Không" },
                            { id: "bottom-left", label: "D-Trái" },
                            { id: "bottom-right", label: "D-Phải" },
                            { id: "top-left", label: "T-Trái" },
                            { id: "top-right", label: "T-Phải" },
                          ] as { id: BubbleTail; label: string }[]
                        ).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleUpdateSelectedBubble({ tail: t.id })}
                            className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                              (selectedBubble.tail || "none") === t.id
                                ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                                : isDark
                                ? "bg-slate-950 border-slate-700 text-slate-400"
                                : "bg-white border-pink-200 text-[#6B2D50]"
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Màu chữ & Nền */}
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5">
                          <span className={isDark ? "text-slate-400" : "text-[#6B2D50]"}>Màu chữ:</span>
                          <input
                            type="color"
                            value={selectedBubble.textColor || "#0f172a"}
                            onChange={(e) => handleUpdateSelectedBubble({ textColor: e.target.value })}
                            className="w-6 h-6 rounded border cursor-pointer bg-transparent"
                          />
                        </label>
                        <label className="flex items-center gap-1.5">
                          <span className={isDark ? "text-slate-400" : "text-[#6B2D50]"}>Màu nền:</span>
                          <input
                            type="color"
                            value={selectedBubble.backgroundColor || "#ffffff"}
                            onChange={(e) =>
                              handleUpdateSelectedBubble({
                                backgroundColor: e.target.value,
                                bgOpacity: 0.96,
                              })
                            }
                            className="w-6 h-6 rounded border cursor-pointer bg-transparent"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={handleMatchBubbleToImageBg}
                          title="Tự lấy mẫu màu thật của vùng ảnh phía sau bong bóng & tự cân màu chữ trắng/đen"
                          className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                            isDark
                              ? "bg-slate-950 border-slate-700 text-pink-300 hover:border-pink-500"
                              : "bg-pink-50 border-pink-200 text-[#9D174D] hover:bg-pink-100"
                          }`}
                        >
                          Tiệp màu nền ảnh
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateSelectedBubble({
                              bgOpacity: (selectedBubble.bgOpacity ?? 0.96) > 0.1 ? 0 : 0.96,
                            })
                          }
                          className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                            (selectedBubble.bgOpacity ?? 0.96) <= 0.1
                              ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                              : isDark
                              ? "bg-slate-950 border-slate-700 text-slate-300 hover:border-pink-500"
                              : "bg-white border-pink-200 text-[#6B2D50] hover:border-pink-400"
                          }`}
                        >
                          {(selectedBubble.bgOpacity ?? 0.96) <= 0.1 ? "Đang trong suốt" : "Nền trong suốt"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Văn bản gốc trích xuất */}
                  {selectedBubble.originalText && (
                    <div>
                      <label className={`text-xs font-semibold block mb-1 flex items-center gap-1 ${
                        isDark ? "text-slate-400" : "text-[#9D5E7B]"
                      }`}>
                        <Languages className="w-3 h-3 text-[#E91E8C]" /> Văn bản gốc:
                      </label>
                      <div className={`rounded-lg p-2 text-xs font-mono border ${
                        isDark
                          ? "bg-slate-950/60 border-slate-800/80 text-slate-400"
                          : "bg-[#FAFAFA] border-pink-100 text-[#6B2D50]"
                      }`}>
                        {selectedBubble.originalText}
                      </div>
                    </div>
                  )}

                  {/* Định dạng văn bản */}
                  <div className={`pt-2 border-t ${isDark ? "border-slate-800/80" : "border-pink-100"}`}>
                    <span className={`text-xs font-semibold block mb-2 ${isDark ? "text-slate-300" : "text-[#1A0A14]"}`}>
                      Định dạng chữ:
                    </span>
                    <div className="flex items-center gap-2 mb-3">
                      {/* Căn lề */}
                      <div className={`flex rounded-lg border p-0.5 ${
                        isDark ? "bg-slate-950 border-slate-700" : "bg-[#FDF2F8] border-pink-200"
                      }`}>
                        <button
                          onClick={() => handleUpdateSelectedBubble({ alignment: "left" })}
                          className={`p-1.5 rounded cursor-pointer ${
                            selectedBubble.alignment === "left"
                              ? "bg-pink-600 text-white"
                              : isDark
                              ? "text-slate-400 hover:text-white"
                              : "text-[#9D5E7B] hover:text-[#1A0A14]"
                          }`}
                          title="Căn trái"
                        >
                          <AlignLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleUpdateSelectedBubble({ alignment: "center" })}
                          className={`p-1.5 rounded cursor-pointer ${
                            !selectedBubble.alignment || selectedBubble.alignment === "center"
                              ? "bg-pink-600 text-white"
                              : isDark
                              ? "text-slate-400 hover:text-white"
                              : "text-[#9D5E7B] hover:text-[#1A0A14]"
                          }`}
                          title="Căn giữa"
                        >
                          <AlignCenter className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleUpdateSelectedBubble({ alignment: "right" })}
                          className={`p-1.5 rounded cursor-pointer ${
                            selectedBubble.alignment === "right"
                              ? "bg-pink-600 text-white"
                              : isDark
                              ? "text-slate-400 hover:text-white"
                              : "text-[#9D5E7B] hover:text-[#1A0A14]"
                          }`}
                          title="Căn phải"
                        >
                          <AlignRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Cỡ chữ */}
                      <div className={`flex-1 flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs ${
                        isDark ? "bg-slate-950 border-slate-700" : "bg-[#FDF2F8] border-pink-200"
                      }`}>
                        <span className={isDark ? "text-slate-400" : "text-[#6B2D50]"}>Cỡ chữ:</span>
                        <input
                          type="number"
                          min={8}
                          max={36}
                          value={selectedBubble.fontSize || 12}
                          onChange={(e) =>
                            handleUpdateSelectedBubble({ fontSize: parseInt(e.target.value) || 12 })
                          }
                          className={`w-12 bg-transparent text-right font-mono font-bold focus:outline-none ${
                            isDark ? "text-pink-300" : "text-[#E91E8C]"
                          }`}
                        />
                        <span className={`text-[10px] ${isDark ? "text-slate-500" : "text-[#9D5E7B]"}`}>px</span>
                      </div>
                    </div>

                    {/* Tọa độ và kích thước khung */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className={`p-2 rounded border ${
                        isDark ? "bg-slate-950 border-slate-800" : "bg-[#FDF2F8] border-pink-200"
                      }`}>
                        <span className={`block text-[10px] ${isDark ? "text-slate-500" : "text-[#9D5E7B]"}`}>Rộng (%)</span>
                        <input
                          type="number"
                          value={Math.round(selectedBubble.width)}
                          onChange={(e) =>
                            handleUpdateSelectedBubble({ width: parseFloat(e.target.value) || 10 })
                          }
                          className={`w-full bg-transparent font-mono text-xs font-semibold focus:outline-none ${
                            isDark ? "text-white" : "text-[#1A0A14]"
                          }`}
                        />
                      </div>
                      <div className={`p-2 rounded border ${
                        isDark ? "bg-slate-950 border-slate-800" : "bg-[#FDF2F8] border-pink-200"
                      }`}>
                        <span className={`block text-[10px] ${isDark ? "text-slate-500" : "text-[#9D5E7B]"}`}>Cao (%)</span>
                        <input
                          type="number"
                          value={Math.round(selectedBubble.height)}
                          onChange={(e) =>
                            handleUpdateSelectedBubble({ height: parseFloat(e.target.value) || 10 })
                          }
                          className={`w-full bg-transparent font-mono text-xs font-semibold focus:outline-none ${
                            isDark ? "text-white" : "text-[#1A0A14]"
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className={`text-center py-12 ${isDark ? "text-slate-500" : "text-[#9D5E7B]"}`}>
                  <Type className={`w-8 h-8 mx-auto mb-2 ${isDark ? "text-slate-700" : "text-pink-200"}`} />
                  <p className="text-xs">Chọn một bóng thoại trên tranh để chỉnh sửa hoặc bấm &quot;Thêm khung&quot;</p>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Modal Từ điển thuật ngữ (Series Glossary) */}
      <StudioGlossaryModal
        storyId={initialStoryId || job?.storyId}
        isOpen={isGlossaryOpen}
        onClose={() => setIsGlossaryOpen(false)}
      />

      {/* Modal So sánh Trước / Sau (Before/After Split-Slider) */}
      {isCompareOpen && currentPage && (currentPage.finalUrl || currentPage.inpaintedUrl) && (
        <div
          className="fixed inset-0 z-[3000] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setIsCompareOpen(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2">
              <h3 className="text-sm font-black text-[#1A0A14]">So sánh Trước / Sau (Kéo thanh giữa)</h3>
              <button
                type="button"
                onClick={() => setIsCompareOpen(false)}
                className="px-3 py-1 rounded-xl bg-[#FDF2F8] text-[#E91E8C] text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <MangaCompareSlider
              originalUrl={getSafeImageUrl(currentPage.originalUrl)}
              translatedUrl={getSafeImageUrl(currentPage.finalUrl || currentPage.inpaintedUrl || currentPage.originalUrl)}
              alt={`Trang ${currentPageIndex + 1}`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
