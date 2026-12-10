"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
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
  Send
} from "lucide-react";
import { TextBubble, MangaPageResultData, MangaTranslationJobData } from "@/models/mangaStudio";
import { SOURCE_LANGUAGES, TARGET_LANGUAGES } from "@/lib/manga-translator";
import { StudioGlossaryModal } from "@/components/StudioGlossaryModal";
import { MangaCompareSlider } from "@/components/MangaCompareSlider";
import { toast } from "sonner";

interface MangaStudioViewProps {
  chapterId?: string;
  initialStoryId?: string;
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

export const MangaStudioView: React.FC<MangaStudioViewProps> = ({ chapterId, initialStoryId }) => {
  const router = useRouter();
  const [job, setJob] = useState<MangaTranslationJobData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [translating, setTranslating] = useState<boolean>(false);
  const [isScanningCurrentPage, setIsScanningCurrentPage] = useState<boolean>(false);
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

  // Hàm bắt đầu kéo bóng thoại
  const handleBubbleMouseDown = useCallback((
    e: React.MouseEvent<HTMLDivElement>,
    bubble: TextBubble
  ) => {
    // Chỉ kéo khi nhấn chuột trái (button 0)
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    // Lấy kích thước container ảnh để tính %
    const imgEl = (e.currentTarget.parentElement as HTMLDivElement);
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
    setActiveSidebarTab("translations");
  }, []);

  // Tải thông tin Job dịch
  const fetchJob = async () => {
    // 1. Nếu vào /studio trực tiếp từ Header/Trang chủ (!chapterId)
    if (!chapterId) {
      try {
        const raw = sessionStorage.getItem("lumina_studio_standalone") || localStorage.getItem("lumina_studio_standalone");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.pageResults) && parsed.pageResults.length > 0) {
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
  }, [chapterId]);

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
  const selectedBubble: TextBubble | undefined = currentPage?.bubbles?.find(
    (b) => b.id === selectedBubbleId
  );

  const jobRef = useRef(job);
  useEffect(() => {
    jobRef.current = job;
  }, [job]);

  const persistStandaloneJob = (targetJob: typeof job) => {
    if (!targetJob) return;
    if (!chapterId || targetJob.id.startsWith("job_studio_")) {
      try {
        const raw = JSON.stringify(targetJob);
        sessionStorage.setItem("lumina_studio_standalone", raw);
        localStorage.setItem("lumina_studio_standalone", raw);
      } catch {}
    }
  };

  const updateCurrentPageBubbles = (newBubbles: TextBubble[], persistStorage: boolean = true) => {
    const curJob = jobRef.current;
    const idx = currentPageIndexRef.current;
    if (!curJob || !curJob.pageResults || !curJob.pageResults[idx]) return;
    const updatedPageResults = [...curJob.pageResults];
    updatedPageResults[idx] = {
      ...updatedPageResults[idx],
      bubbles: newBubbles,
    };
    const updatedJob = { ...curJob, pageResults: updatedPageResults };
    jobRef.current = updatedJob;
    setJob(updatedJob);
    if (persistStorage) {
      persistStandaloneJob(updatedJob);
    }
  };

  // ═══ [V18-GĐ2] Drag 60 FPS: KHÔNG gắn lại listener mỗi pixel & chỉ ghi storage khi thả chuột (mouseup) ═══
  useEffect(() => {
    let rafId = 0;
    let lastEvent: MouseEvent | null = null;

    const applyDrag = () => {
      rafId = 0;
      const e = lastEvent;
      const drag = dragStateRef.current;
      const curPage = jobRef.current?.pageResults?.[currentPageIndexRef.current];
      if (!e || !drag || !curPage) return;

      const dx = e.clientX - drag.startMouseX;
      const dy = e.clientY - drag.startMouseY;
      const dxPct = (dx / drag.containerW) * 100;
      const dyPct = (dy / drag.containerH) * 100;

      const bubble = curPage.bubbles?.find((b) => b.id === drag.bubbleId);
      if (!bubble) return;

      const newX = Math.max(0, Math.min(100 - bubble.width, drag.startBubbleX + dxPct));
      const newY = Math.max(0, Math.min(100 - bubble.height, drag.startBubbleY + dyPct));

      const updatedBubbles = (curPage.bubbles || []).map((b) =>
        b.id === drag.bubbleId
          ? { ...b, x: Math.round(newX * 10) / 10, y: Math.round(newY * 10) / 10 }
          : b
      );
      updateCurrentPageBubbles(updatedBubbles, false);
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragStateRef.current) return;
      lastEvent = e;
      if (!rafId) {
        rafId = requestAnimationFrame(applyDrag);
      }
    };

    const handleMouseUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
          applyDrag();
        }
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

  // Quét và dịch trang ảnh chính đang hiện bằng AI
  const handleScanAndTranslateCurrentPage = async () => {
    if (!currentPage || isScanningCurrentPage) return;
    setIsScanningCurrentPage(true);

    try {
      const res = await fetch("/api/manga/translate/scan-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageUrl: currentPage.originalUrl,
          sourceLang,
          targetLang,
          jobId: job?.id,
          pageId: currentPage.id,
          storyId: initialStoryId || job?.storyId,
        }),
      });

      const data = await res.json();
      if (data.success && Array.isArray(data.bubbles)) {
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
              status: "COMPLETED",
            };
          }
          return { ...prevJob, pageResults: updatedPages };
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

        // Predictive Prefetch: tự động dịch ngầm trang kế tiếp (N+1) để người đọc lướt gần như 0ms chờ
        const nextPage = job?.pageResults?.[currentPageIndex + 1];
        if (nextPage && nextPage.originalUrl && !nextPage.finalUrl) {
          fetch("/api/manga/translate/scan-page", {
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
    } catch (err: any) {
      console.error("Lỗi quét trang:", err);
      toast.error("Có lỗi xảy ra khi kết nối máy chủ dịch thuật AI.");
    } finally {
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
          sessionStorage.setItem("lumina_studio_standalone", JSON.stringify(newJobData));
          localStorage.setItem("lumina_studio_standalone", JSON.stringify(newJobData));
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

  // Thêm bóng thoại mới thủ công
  const handleAddBubble = () => {
    if (!currentPage) return;
    const newBubble: TextBubble = {
      id: `bubble_${Date.now()}`,
      x: 35,
      y: 35,
      width: 30,
      height: 18,
      readingOrder: (currentPage.bubbles?.length || 0) + 1,
      originalText: "",
      translatedText: "Nhập lời thoại mới...",
      fontSize: 14,
      alignment: "center",
      textColor: "#0f172a",
      backgroundColor: "#ffffff",
    };

    const updatedBubbles = [...(currentPage.bubbles || []), newBubble];
    updateCurrentPageBubbles(updatedBubbles);
    setSelectedBubbleId(newBubble.id);
    setActiveSidebarTab("properties");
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

  // Lưu bóng thoại lên server
  const handleSavePage = async () => {
    if (!job || !currentPage) return;
    setSaving(true);
    setSaveSuccess(false);

    // Lưu phiên làm việc tự do vào local storage
    if (!chapterId || job.id.startsWith("job_studio_")) {
      try {
        sessionStorage.setItem("lumina_studio_standalone", JSON.stringify(job));
        localStorage.setItem("lumina_studio_standalone", JSON.stringify(job));
      } catch (_) {}
    }

    try {
      const res = await fetch(`/api/manga/translate/page/${currentPage.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: job.id, bubbles: currentPage.bubbles }),
      });
      const data = await res.json();
      if (data.success || !chapterId) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 2500);
      }
    } catch (err) {
      console.error("Lỗi lưu trang:", err);
      if (!chapterId) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 2500);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-screen select-none overflow-hidden font-sans" style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-main)' }}>
      {/* 1. Header Toolbar */}
      <header className="flex items-center justify-between px-6 py-3 border-b backdrop-blur-md z-30 flex-wrap gap-3" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
        <div className="flex items-center gap-4">
          <button
            onClick={handleBack}
            className={`flex items-center gap-2 transition-colors text-sm font-medium cursor-pointer px-3 py-1.5 rounded-lg border ${
              isDark
                ? "text-slate-400 hover:text-pink-400 bg-slate-800/60 hover:bg-slate-800 border-slate-700/60"
                : "text-[#9D5E7B] hover:text-[#E91E8C] bg-white hover:bg-pink-50 border-pink-200 shadow-xs"
            }`}
          >
            <ArrowLeft className="w-4 h-4" /> Quay lại
          </button>
          <div className={`h-4 w-px ${isDark ? "bg-slate-700" : "bg-pink-200"}`} />
          <div>
            <h1 className={`text-base font-bold flex items-center gap-2 ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
              <Sparkles className="w-4 h-4 text-[#E91E8C]" />
              Lumina Studio Manga Art
            </h1>
            <p className={`text-xs ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
              Trang hiện tại: <span className={`font-bold ${isDark ? "text-pink-300" : "text-[#E91E8C]"}`}>#{currentPageIndex + 1}</span> / {job?.totalPages || 0}
              {job && ` • Đã xử lý: ${job.donePages}/${job.totalPages} trang`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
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

          {/* Chuyển chế độ Xem sạch (chữ nằm thẳng trong bong bóng, 0 hộp đè) / Sửa khung chữ */}
          {(currentPage?.finalUrl || currentPage?.inpaintedUrl) && (
            <button
              type="button"
              onClick={() => setStudioViewMode((m) => (m === "clean" ? "edit" : "clean"))}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                studioViewMode === "clean"
                  ? "bg-pink-600 text-white border-pink-600 shadow-sm"
                  : isDark
                  ? "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                  : "bg-white border-pink-200 text-[#6B2D50] hover:bg-pink-50"
              }`}
              title="Chuyển giữa ảnh hoàn chỉnh không khung và chế độ chỉnh sửa trực tiếp"
            >
              <Layers className="w-3.5 h-3.5" />
              {studioViewMode === "clean" ? "Ảnh hoàn chỉnh" : "Đang sửa chữ"}
            </button>
          )}

          {/* NÚT QUÉT & DỊCH TRANG CHÍNH HIỆN TẠI (Theo yêu cầu) */}
          <button
            onClick={handleScanAndTranslateCurrentPage}
            disabled={isScanningCurrentPage || !currentPage}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white shadow-md shadow-pink-900/30 transition-all disabled:opacity-50 cursor-pointer"
            title="Quét trang ảnh đang mở và dịch ngay sang ngôn ngữ đã chọn"
          >
            {isScanningCurrentPage ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-yellow-300 fill-yellow-300" />
            )}
            <span>{isScanningCurrentPage ? "Đang quét & dịch..." : "Dịch trang này"}</span>
          </button>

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

          {/* Nút So sánh Trước / Sau (Split-Slider) */}
          {currentPage && (currentPage.finalUrl || currentPage.inpaintedUrl) && (
            <button
              type="button"
              onClick={() => setIsCompareOpen(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                isDark
                  ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                  : "bg-white hover:bg-pink-50 text-[#6B2D50] hover:text-[#E91E8C] border-pink-200"
              }`}
              title="So sánh trực quan Bản gốc / Bản dịch AI"
            >
              <Columns2 className="w-3.5 h-3.5 text-[#E91E8C]" />
              <span>So sánh</span>
            </button>
          )}

          {/* Nút Tải ảnh PNG đã dịch về máy */}
          {currentPage && (currentPage.finalUrl || currentPage.inpaintedUrl || currentPage.originalUrl) && (
            <button
              type="button"
              onClick={async () => {
                const targetUrl = getSafeImageUrl(
                  currentPage.finalUrl || currentPage.inpaintedUrl || currentPage.originalUrl
                );
                if (!targetUrl) return;
                try {
                  const resp = await fetch(targetUrl);
                  const blob = await resp.blob();
                  const objUrl = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = objUrl;
                  a.download = `lumina-studio-page-${currentPageIndex + 1}.png`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  URL.revokeObjectURL(objUrl);
                  toast.success(`Đã tải trang ${currentPageIndex + 1} dạng PNG.`);
                } catch {
                  toast.error("Không thể tải ảnh trang hiện tại.");
                }
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border lumina-press cursor-pointer ${
                isDark
                  ? "bg-slate-800/80 border-slate-700 text-slate-200 hover:border-[#E91E8C]"
                  : "bg-white border-pink-200 text-[#1A0A14] hover:border-[#E91E8C]"
              }`}
              title="Tải ảnh trang hiện tại dạng PNG về máy"
            >
              <Download className="w-3.5 h-3.5 text-[#E91E8C]" />
              <span>Tải PNG</span>
            </button>
          )}

          {/* Nút Xuất bản vào chương */}
          {job?.id && (
            <button
              type="button"
              disabled={publishing}
              onClick={async () => {
                setPublishing(true);
                try {
                  const res = await fetch(`/api/manga/translate/job/${job.id}/publish`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      chapterId: chapterId || job.chapterId,
                      pageId: currentPage?.id,
                      pageIndex: currentPageIndex,
                      bubbles: currentPage?.bubbles,
                      inpaintedUrl: currentPage?.inpaintedUrl,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    toast.error(data.message || "Xuất bản thất bại");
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
              title="Xuất bản kết quả dịch vào chương truyện để hiển thị ngoài Reader"
            >
              {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{publishing ? "Đang xuất bản..." : "Xuất bản"}</span>
            </button>
          )}

          {/* Save Button */}
          <button
            onClick={handleSavePage}
            disabled={saving || !currentPage}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-pink-600 hover:bg-pink-500 text-white shadow-lg shadow-pink-900/30 transition-all disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : saveSuccess ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saveSuccess ? "Đã lưu!" : "Lưu trang"}
          </button>
        </div>
      </header>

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
          <div className={`text-xs font-bold uppercase tracking-wider mb-3 px-1 ${
            isDark ? "text-slate-400" : "text-[#9D5E7B]"
          }`}>
            Danh sách trang ({job?.totalPages || 0})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-col gap-2.5">
            {job?.pageResults?.map((page, idx) => (
              <button
                key={page.id}
                id={`thumb-page-${idx}`}
                onClick={() => {
                  setCurrentPageIndex(idx);
                  setSelectedBubbleId(null);
                  setMobilePanel("canvas");
                }}
                className={`relative flex flex-col items-center p-2 rounded-xl border transition-all text-left overflow-hidden ${
                  currentPageIndex === idx
                    ? isDark
                      ? "border-pink-500 bg-pink-950/20 shadow-md shadow-pink-900/20"
                      : "border-[#E91E8C] bg-[#FFF5F9] shadow-sm ring-1 ring-[#E91E8C]/30"
                    : isDark
                    ? "border-slate-800 hover:border-slate-700 bg-slate-900/40"
                    : "border-pink-100 hover:border-pink-200 bg-white"
                }`}
              >
                <div className={`w-full h-28 rounded-lg overflow-hidden flex items-center justify-center relative ${
                  isDark ? "bg-slate-950" : "bg-[#FDF2F8]/60"
                }`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={getSafeImageUrl(page.originalUrl)}
                    alt={`Trang ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (page.originalUrl && target.src !== page.originalUrl) {
                        target.src = page.originalUrl;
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
                  <span className={`font-semibold ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>Trang {idx + 1}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                      page.status === "COMPLETED"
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
                    {page.bubbles?.length || 0} bóng
                  </span>
                </div>
              </button>
            ))}
          </div>
        </aside>

        {/* Center: Interactive Canvas Editor */}
        <main
          ref={canvasContainerRef}
          className={`${
            mobilePanel === "canvas" ? "flex flex-1" : "hidden"
          } lg:flex lg:flex-1 relative overflow-auto items-center justify-center p-4 sm:p-6 lg:p-8 transition-colors ${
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
            <div className="text-center max-w-sm flex flex-col items-center">
              <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-4 transition-all ${
                isDark
                  ? "bg-slate-900 border border-slate-800 text-pink-400 shadow-lg shadow-pink-900/10"
                  : "bg-white border border-pink-200 text-[#E91E8C] shadow-lg shadow-pink-200/30"
              }`}>
                <Upload className="w-8 h-8" />
              </div>
              <h3 className={`text-base font-bold mb-1 ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>Chưa có trang ảnh nào</h3>
              <p className={`text-xs mb-5 leading-relaxed ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                Tải hình ảnh truyện tranh từ máy tính lên để bắt đầu phân tích bong bóng thoại và dịch tự động bằng AI.
              </p>
              <button
                onClick={handleOpenFileDialog}
                disabled={uploading}
                className="px-5 py-2.5 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-pink-900/30 transition-all flex items-center gap-2 cursor-pointer"
              >
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{uploading ? "Đang tải ảnh lên..." : "Tải hình ảnh ngay"}</span>
              </button>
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
              {/* Trang truyện hiển thị:
                  - Chế độ "clean": hiện thẳng finalUrl (chữ đã in trực tiếp vào lòng bong bóng, 0 hộp chữ nhật che tranh!)
                  - Chế độ "edit": hiện ảnh nền đã tẩy chữ (inpaintedUrl) + lớp chữ trong suốt cho phép kéo thả/sửa tay */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={getSafeImageUrl(
                  studioViewMode === "clean" && currentPage.finalUrl
                    ? currentPage.finalUrl
                    : currentPage.inpaintedUrl || currentPage.originalUrl
                )}
                alt="Trang truyện Manga"
                referrerPolicy="no-referrer"
                className="max-h-[82vh] w-auto object-contain block pointer-events-none"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (currentPage.originalUrl && target.src !== currentPage.originalUrl) {
                    target.src = currentPage.originalUrl;
                  }
                }}
              />

              {/* Lớp phủ tương tác các bong bóng thoại — CHỈ hiện khi ở chế độ Chỉnh sửa (hoặc chưa có finalUrl) */}
              {(studioViewMode === "edit" || !currentPage.finalUrl) && (
                <div className="absolute inset-0">
                  {currentPage.bubbles?.map((bubble, bIdx) => {
                    const isSelected = selectedBubbleId === bubble.id;
                    const hasCleanBg = Boolean(currentPage.inpaintedUrl);
                    return (
                      <div
                        key={bubble.id}
                        onMouseDown={(e) => handleBubbleMouseDown(e, bubble)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedBubbleId(bubble.id);
                          setActiveSidebarTab("translations");
                        }}
                        className={`absolute rounded-full transition-all cursor-grab active:cursor-grabbing flex flex-col items-center justify-center px-2 py-1 text-center select-none ${
                          isSelected
                            ? hasCleanBg
                              ? "ring-2 ring-dashed ring-pink-500 bg-transparent z-20"
                              : "ring-2 ring-pink-500 bg-white/95 text-slate-950 z-20"
                            : hasCleanBg
                            ? "border border-transparent hover:border-dashed hover:border-pink-400/80 bg-transparent z-10"
                            : "border border-pink-300/60 bg-white/85 text-slate-900 z-10"
                        }`}
                        style={{
                          left: `${bubble.x}%`,
                          top: `${bubble.y}%`,
                          width: `${bubble.width}%`,
                          height: `${bubble.height}%`,
                        }}
                      >
                        {/* Chỉ hiện badge thứ tự đọc khi khung đang được chọn để không che tranh */}
                        {isSelected && (
                          <span className="absolute -top-2.5 -left-2.5 w-5 h-5 rounded-full bg-pink-600 text-white text-[10px] font-bold flex items-center justify-center shadow pointer-events-none">
                            {bubble.readingOrder || bIdx + 1}
                          </span>
                        )}

                        <p
                          className="w-full h-full flex items-center justify-center leading-tight font-sans font-bold break-words overflow-hidden pointer-events-none"
                          style={{
                            fontSize: `${bubble.fontSize || 13}px`,
                            textAlign: bubble.alignment || "center",
                            color: bubble.textColor || "#0f172a",
                          }}
                        >
                          {bubble.translatedText || "(Trống)"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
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

              {currentPage?.bubbles && currentPage.bubbles.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {currentPage.bubbles.map((bubble, bIdx) => {
                    const isSelected = selectedBubbleId === bubble.id;
                    return (
                      <div
                        key={bubble.id}
                        onClick={() => setSelectedBubbleId(bubble.id)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer ${
                          isSelected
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
                    onClick={handleScanAndTranslateCurrentPage}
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
                    <button
                      onClick={() => handleDeleteBubble(selectedBubble.id)}
                      className={`p-1 transition-colors cursor-pointer ${
                        isDark ? "text-slate-400 hover:text-red-400" : "text-[#9D5E7B] hover:text-red-500"
                      }`}
                      title="Xóa bóng thoại này"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Lời dịch Tiếng Việt */}
                  <div>
                    <label className={`text-xs font-semibold block mb-1 ${isDark ? "text-slate-300" : "text-[#1A0A14]"}`}>
                      Lời dịch:
                    </label>
                    <textarea
                      value={selectedBubble.translatedText}
                      onChange={(e) =>
                        handleUpdateSelectedBubble({ translatedText: e.target.value })
                      }
                      rows={4}
                      className={`w-full rounded-lg p-2.5 text-xs focus:outline-none resize-none leading-relaxed border ${
                        isDark
                          ? "bg-slate-950 border-slate-700 focus:border-pink-500 text-white"
                          : "bg-white border-pink-200 focus:border-[#E91E8C] text-[#1A0A14]"
                      }`}
                      placeholder="Nhập bản dịch..."
                    />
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
