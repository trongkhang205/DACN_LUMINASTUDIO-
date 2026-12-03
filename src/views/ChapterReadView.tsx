"use client";

import { Chapter, Novel } from "@/models/types";
import { useState, useEffect, useRef, useMemo, useTransition } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, Menu, ArrowLeft, Zap, Loader2, ImageIcon, ChevronDown, Search, Sparkles, Languages, Square, RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { AudioPlayer } from "@/components/AudioPlayer";
import { ReaderAICompanion } from "@/components/ReaderAICompanion";
import { MangaCompareSlider } from "@/components/MangaCompareSlider";
import {
  ReaderSettingsPopover,
  ReaderPrefs,
  DEFAULT_READER_PREFS,
  READER_BG_THEMES,
  READER_FONTS,
  KARAOKE_COLORS,
  loadReaderPrefs,
  saveReaderPrefs,
} from "@/components/ReaderSettingsPopover";
import { toast } from "sonner";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { cleanNovelContent } from "@/lib/text-preprocessor";
import { isNoSpaceLanguage, tokenizeForKaraoke } from "@/lib/karaoke-tokenizer";

// ─── Reading Progress Bar ────────────────────────────────────────────────────
function ReadingProgressBar() {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const update = () => {
      const el = document.documentElement;
      const scrolled = el.scrollTop;
      const total = el.scrollHeight - el.clientHeight;
      setProgress(total > 0 ? (scrolled / total) * 100 : 0);
    };
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return (
    <div className="reading-progress-bar" style={{ width: `${progress}%` }} />
  );
}

// ─── Danh sách ngôn ngữ hỗ trợ ───────────────────────────────────────────────
export const SUPPORTED_LANGUAGES = [
  { code: 'auto', name: 'Phát hiện ngôn ngữ' },
  { code: 'ja', name: 'Tiếng Nhật' },
  { code: 'ko', name: 'Tiếng Hàn' },
  { code: 'zh-CN', name: 'Tiếng Trung' },
  { code: 'en', name: 'Tiếng Anh' },
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'fr', name: 'Tiếng Pháp' },
  { code: 'de', name: 'Tiếng Đức' },
  { code: 'es', name: 'Tiếng Tây Ban Nha' },
  { code: 'ru', name: 'Tiếng Nga' },
  { code: 'th', name: 'Tiếng Thái' },
  { code: 'id', name: 'Tiếng Indonesia' },
] as const;

interface ChapterReadViewProps {
  chapter: Chapter;
  novel: Novel;
  allChapters: { id: string; title: string; orderIndex: number }[];
  prevChapter?: any;
  nextChapter?: any;
  translatedPages?: { pageIndex: number; originalUrl: string; finalUrl: string | null }[];
  nextChapterPreviewImages?: string[];
  cachedMangaByLang?: Record<string, Record<number, string>>;
}

export default function ChapterReadView({
  chapter,
  novel,
  allChapters,
  prevChapter,
  nextChapter,
  translatedPages = [],
  nextChapterPreviewImages = [],
  cachedMangaByLang = {},
}: ChapterReadViewProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const isMounted = useRef(false);
  const isManga = novel.type === 1;
  const hasPublishedManga = translatedPages.some((p) => Boolean(p.finalUrl));
  const [mangaViewMode, setMangaViewMode] = useState<'translated' | 'original' | 'compare'>(
    hasPublishedManga ? 'translated' : 'original'
  );
  const [useAiContext, setUseAiContext] = useState(false);

  // ── Tự động dịch toàn chương Truyện Tranh (GĐ 2 — Ảnh 3) ───────────────
  const [isAutoTranslatingManga, setIsAutoTranslatingManga] = useState(false);
  const [autoMangaLang, setAutoMangaLang] = useState<string | null>(null);
  const [autoTranslatedMap, setAutoTranslatedMap] = useState<Record<number, string>>({});
  const [chapterCacheByLang, setChapterCacheByLang] = useState<Record<string, Record<number, string>>>(
    () => cachedMangaByLang || {}
  );
  const [translatingPageIndices, setTranslatingPageIndices] = useState<number[]>([]);
  const [autoProgress, setAutoProgress] = useState({ done: 0, total: 0, failed: 0 });
  const autoAbortRef = useRef<AbortController | null>(null);
  const prewarmAbortRef = useRef<AbortController | null>(null);
  const prewarmStateRef = useRef<{
    key: string;
    indices: number[];
    controller: AbortController;
    promise: Promise<Record<number, { finalUrl: string; bubbles?: any[] }>>;
    settled: boolean;
    resultMap: Record<number, { finalUrl: string; bubbles?: any[] }>;
  } | null>(null);
  const nextChapterPrefetchAbortRef = useRef<AbortController | null>(null);
  const prefetchedNextKeyRef = useRef<string | null>(null);
  const hasAutoTranslatedManga = Object.keys(autoTranslatedMap).length > 0;
  const availableCachedLangs = useMemo(
    () =>
      Object.keys(chapterCacheByLang).filter(
        (langCode) => Object.keys(chapterCacheByLang[langCode] || {}).length > 0
      ),
    [chapterCacheByLang]
  );

  const mergeIntoChapterCache = (langCode: string, pageUpdates: Record<number, string>) => {
    if (!langCode || langCode === "auto" || Object.keys(pageUpdates).length === 0) return;
    setChapterCacheByLang((prev) => ({
      ...prev,
      [langCode]: {
        ...(prev[langCode] || {}),
        ...pageUpdates,
      },
    }));
  };

  // ── State ──────────────────────────────────────────────────────────────
  const [chaptersList, setChaptersList] = useState(allChapters);
  const [activeParagraphIndex, setActiveParagraphIndex] = useState(-1);
  const [activeWordIndex, setActiveWordIndex] = useState(-1);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [showAutoNextOverlay, setShowAutoNextOverlay] = useState(false);
  const [countdown, setCountdown] = useState(3);
  const [isTranslating, setIsTranslating] = useState(false);
  const [selectedLang, setSelectedLang] = useState<string>("vi");
  const [isLangDropdownOpen, setIsLangDropdownOpen] = useState(false);
  const langDropdownRef = useRef<HTMLDivElement>(null);
  const translationsCache = useRef<Record<string, { title: string; content: string }>>({});
  const originalTitleRef = useRef<string>(chapter.title || "");
  const originalContentRef = useRef<string>(chapter.contentOriginal || chapter.content || "");
  const [theme, setTheme] = useState("dark");
  const [fontSize, setFontSize] = useState(19);
  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(DEFAULT_READER_PREFS);
  const [isReaderSettingsOpen, setIsReaderSettingsOpen] = useState(false);
  const autoNextIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const loaded = loadReaderPrefs();
    setReaderPrefs(loaded);
    setFontSize(loaded.fontSize);
  }, []);

  const handleUpdateReaderPrefs = (next: ReaderPrefs) => {
    setReaderPrefs(next);
    setFontSize(next.fontSize);
    saveReaderPrefs(next);
  };

  const getMangaTextStyle = (prefs: ReaderPrefs = readerPrefs) => ({
    textColor: prefs.mangaTextColor,
    fontScale: prefs.mangaFontScale,
    strokeEnabled: prefs.mangaStrokeEnabled,
  });

  // Đóng dropdown ngôn ngữ khi click ra ngoài
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (langDropdownRef.current && !langDropdownRef.current.contains(e.target as Node)) {
        setIsLangDropdownOpen(false);
      }
    };
    if (isLangDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isLangDropdownOpen]);

  useEffect(() => {
    return () => {
      if (autoNextIntervalRef.current) {
        clearInterval(autoNextIntervalRef.current);
        autoNextIntervalRef.current = null;
      }
      if (autoAbortRef.current) {
        autoAbortRef.current.abort();
        autoAbortRef.current = null;
      }
      if (prewarmAbortRef.current) {
        prewarmAbortRef.current.abort();
        prewarmAbortRef.current = null;
      }
      if (prewarmStateRef.current) {
        prewarmStateRef.current.controller.abort();
        prewarmStateRef.current = null;
      }
      if (nextChapterPrefetchAbortRef.current) {
        nextChapterPrefetchAbortRef.current.abort();
        nextChapterPrefetchAbortRef.current = null;
      }
    };
  }, []);

  const isDark = useMemo(() => {
    if (theme === "system") {
      if (typeof window !== "undefined") {
        return !window.matchMedia("(prefers-color-scheme: light)").matches;
      }
      return false;
    }
    return theme === "dark";
  }, [theme]);
  const [currentContent, setCurrentContent] = useState(chapter.content || "");
  const [currentTitle, setCurrentTitle] = useState(chapter.title || "");
  const [hasTranslated, setHasTranslated] = useState(false);
  const previewTranslationsRef = useRef<Record<string, { title: string; content: string }>>({});
  const userScrollLockUntilRef = useRef<number>(0);
  const touchStartPosRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    previewTranslationsRef.current = {};
    originalTitleRef.current = chapter.title || "";
    originalContentRef.current = (chapter as any).contentOriginal || chapter.content || "";
    translationsCache.current = {};

    translationsCache.current['auto'] = {
      title: chapter.title || "",
      content: originalContentRef.current
    };

    const isTrans = !!(chapter as any).isTranslated;
    const hasViMarkers = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ]/i.test(chapter.content || "");
    if (isTrans || hasViMarkers || (chapter.content && (chapter as any).contentOriginal && chapter.content !== (chapter as any).contentOriginal)) {
      translationsCache.current['vi'] = {
        title: chapter.title || "",
        content: (chapter as any).contentTranslated || chapter.content || ""
      };
      setHasTranslated(true);
    } else {
      setHasTranslated(false);
    }

    setSelectedLang("vi");
    setCurrentContent(chapter.content || "");
    setCurrentTitle(chapter.title || "");
  }, [chapter.id]);

  useEffect(() => {
     const savedTheme = localStorage.getItem("lumina_theme");
     if (savedTheme) setTheme(savedTheme);
     const savedFontSize = localStorage.getItem("lumina_fontsize");
     if (savedFontSize) setFontSize(parseInt(savedFontSize));

     const handler = (e: Event) => {
       const detail = (e as CustomEvent).detail;
       const t = detail?.activeTheme || detail?.theme || "";
       if (t === "dark" || t === "light") setTheme(t);
       else {
         const docTheme = document.documentElement.getAttribute("data-theme");
         if (docTheme === "dark" || docTheme === "light") setTheme(docTheme);
       }
     };
     window.addEventListener("lumina-theme-change", handler);
     const obs = new MutationObserver(() => {
       const dt = document.documentElement.getAttribute("data-theme");
       if (dt === "dark" || dt === "light") setTheme(dt);
     });
     obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
     return () => { window.removeEventListener("lumina-theme-change", handler); obs.disconnect(); };
  }, []);

  // ── Header Chapter Selector & Lumina Studio States ─────────────────────────
  const [isChapterMenuOpen, setIsChapterMenuOpen] = useState(false);
  const [chapterSearch, setChapterSearch] = useState("");
  const [isScanningStudio, setIsScanningStudio] = useState(false);
  const chapterDropdownRef = useRef<HTMLDivElement>(null);

  // Đóng dropdown chọn chương khi click ra ngoài
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (chapterDropdownRef.current && !chapterDropdownRef.current.contains(e.target as Node)) {
        setIsChapterMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Lọc danh sách chương theo từ khóa tìm kiếm
  const filteredChapters = useMemo(() => {
    if (!chapterSearch.trim()) return chaptersList;
    const q = chapterSearch.toLowerCase().trim();
    return chaptersList.filter(
      (c) =>
        String(c.orderIndex).includes(q) ||
        (c.title && c.title.toLowerCase().includes(q))
    );
  }, [chaptersList, chapterSearch]);

  // Quét toàn bộ ảnh có trong chương hiện tại và chuyển sang /studio
  const handleOpenLuminaStudio = async () => {
    setIsScanningStudio(true);
    const toastId = toast.loading("Đang quét toàn bộ ảnh trong chương...");
    try {
      const imageSet = new Set<string>();

      // 1. Quét từ dữ liệu chapter.images có sẵn
      const rawImages: any[] = (chapter as any).images || [];
      rawImages.forEach((img) => {
        const u = typeof img === "string" ? img : img?.url;
        if (u && typeof u === "string" && u.trim().length > 0) {
          imageSet.add(u.trim());
        }
      });

      // 2. Quét từ các thẻ <img> đang hiển thị trực tiếp trên trang đọc
      const domImages = document.querySelectorAll("main img, .novel-content-text img");
      domImages.forEach((el) => {
        let src = el.getAttribute("src") || (el as any).src || el.getAttribute("data-src") || "";
        if (!src) return;
        if (src.includes("/api/proxy?url=")) {
          try {
            src = decodeURIComponent(src.split("/api/proxy?url=")[1]);
          } catch {}
        }
        // Bỏ qua icon, logo, avatar
        if (
          src.includes("logo") ||
          src.includes("avatar") ||
          src.includes("icon") ||
          src.startsWith("data:image/svg")
        ) {
          return;
        }
        if (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("data:image/")) {
          imageSet.add(src);
        }
      });

      // 3. Quét từ nội dung văn bản (content / contentOriginal) nếu lưu định dạng HTML/link ảnh
      const textContent = (chapter as any).contentOriginal || chapter.content || "";
      if (textContent) {
        const urlMatches = textContent.match(/https?:\/\/[^\s"'<>]+\.(?:jpg|jpeg|png|webp|avif)(?:\?[^\s"'<>]*)?/gi);
        if (urlMatches) {
          urlMatches.forEach((u: string) => imageSet.add(u));
        }
      }

      const scannedImages = Array.from(imageSet);

      if (scannedImages.length === 0) {
        toast.dismiss(toastId);
        toast.warning("Không tìm thấy hình ảnh nào trong chương này.");
        router.push(`/studio/${chapter.id}`);
        return;
      }

      // Lưu vào sessionStorage & localStorage để /studio nạp ngay tức thì
      const payload = {
        chapterId: chapter.id,
        storyId: novel.id,
        chapterTitle: currentTitle || chapter.title,
        novelTitle: novel.title,
        chapterNumber: (chapter as any).number || (chapter as any).orderIndex,
        images: scannedImages,
        timestamp: Date.now(),
      };
      try {
        sessionStorage.setItem("lumina_studio_scanned", JSON.stringify(payload));
        localStorage.setItem("lumina_studio_scanned", JSON.stringify(payload));
      } catch (e) {
        console.warn("Lưu storage thất bại:", e);
      }

      // Đồng bộ danh sách ảnh lên backend (in-memory job) để nếu F5 Studio vẫn còn
      try {
        await fetch(`/api/manga/translate/job/${chapter.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            images: scannedImages,
            storyId: novel.id,
          }),
        });
      } catch (e) {
        console.warn("Đồng bộ draft job backend thất bại:", e);
      }

      toast.dismiss(toastId);
      toast.success(`Đã quét ${scannedImages.length} ảnh! Đang chuyển sang Lumina Studio...`);
      router.push(`/studio/${chapter.id}`);
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error("Lỗi khi quét ảnh: " + (err.message || "Không xác định"));
    } finally {
      setIsScanningStudio(false);
    }
  };

  // ── Xử lý nội dung (thống nhất cho cả AI và Giao diện) ────────────────
  const paragraphs = useMemo(() => {
    return cleanNovelContent(currentContent || "")
      .normalize("NFC")
      .replace(/Author Name:.*(?=\n|$)/gi, "")
      .replace(/\n\s*\n/g, "\n\n")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => {
        if (!p) return false;
        // Loại bỏ triệt để mọi dòng rác CSS / overlay / đăng nhập
        if (/\.?overlay\b|\.?login-required\b|\.?yêu\s*cầu\s*đăng\s*nhập|\.?yêucầuđăngnhập|\.?cần\s*đăng\s*nhập|\.?cầnđăngnhập/i.test(p)) return false;
        if (/hiển\s*thị\s*:\s*không\s*có|hiểnthị:khôngcó|Vị\s*trí\s*:\s*cố\s*định|Vịtrí:cốđịnh|Tilt\s*Neon|TiltNeon/i.test(p)) return false;
        if (/dịchY\(-2px\)|translateY\(-2px\)|chiềurộngtốiđa|cănchỉnhvănbản|chỉsốz:999|bánkínhđườngviền/i.test(p)) return false;
        if (/Bạn cần đăng nhập để có thể đọc nội dung chương/i.test(p)) return false;
        return true;
      });
  }, [currentContent]);

  const fullCleanText = useMemo(() => paragraphs.join(" "), [paragraphs]);
  const mangaImages: any[] = (chapter as any).images || [];

  // ── Karaoke Sync: Lắng nghe sự kiện từ AudioPlayer (tự nhường 4s nếu người đọc đang vuốt tay/cuộn!) ──
  useEffect(() => {
    const pauseAutoScroll = () => {
      userScrollLockUntilRef.current = Date.now() + 4000;
    };
    const handleWordSync = (e: Event) => {
      const { index } = (e as CustomEvent).detail;
      setActiveWordIndex(index);

      if (Date.now() < userScrollLockUntilRef.current) return;

      const el = document.getElementById(`word-${index}`);
      if (el) {
        const rect = el.getBoundingClientRect();
        const viewportHeight = window.innerHeight;
        const isOutOfSafeZone = rect.top < viewportHeight * 0.2 || rect.bottom > viewportHeight * 0.8;
        if (isOutOfSafeZone) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    };
    window.addEventListener("wheel", pauseAutoScroll, { passive: true });
    window.addEventListener("touchmove", pauseAutoScroll, { passive: true });
    window.addEventListener("nebula-word-sync", handleWordSync);
    return () => {
      window.removeEventListener("wheel", pauseAutoScroll);
      window.removeEventListener("touchmove", pauseAutoScroll);
      window.removeEventListener("nebula-word-sync", handleWordSync);
    };
  }, []);

  // ── Pre-Translate ngầm đoạn mở đầu (~1,200 ký tự, 0 tốn quota Gemini) + Pre-Warm sẵn Chunk 0 Audio cho ngôn ngữ tiếp theo ──
  useEffect(() => {
    if (isManga || !chapter?.id || isTranslating) return;
    const rawSample = (chapter.content || "").slice(0, 600);
    if (rawSample.trim().length < 40) return;
    const isViSrc = /[ăđơưạảãằắặẳẵầấậẩẫẹẻẽềếệểễịỉĩọỏõồốộổỗờớợởỡụủũừứựửữỳỵỷỹ]/i.test(rawSample);
    const preloadLang = isViSrc ? "en" : "vi";
    if (translationsCache.current[preloadLang] || previewTranslationsRef.current[preloadLang]) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled || isTranslating) return;
      try {
        const res = await fetch(`/api/translation/translate/${chapter.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetLang: preloadLang, previewOnly: true }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.previewContent) return;
        previewTranslationsRef.current[preloadLang] = {
          title: data.title || chapter.title || "",
          content: data.previewContent,
        };
        // Pre-warm sẵn Chunk 0 Audio cho đoạn mở đầu vừa dịch ngầm (lưu vào Disk Cache, 0 cản trở phát chính)
        fetch(`/api/translation/audio/${chapter.id}?prewarm=1`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            language: preloadLang,
            engine: "NEURAL",
            speed: 1.0,
            prewarm: true,
            text: data.previewContent,
          }),
        }).catch(() => {});
      } catch {}
    }, 2500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chapter.id, isManga]);

  // ── Smart Resume ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isMounted.current) {
      const key = `nebula_progress_${novel.id}_${chapter.id}`;
      const saved = localStorage.getItem(key);
      if (saved !== null) {
        const idx = parseInt(saved);
        setActiveParagraphIndex(idx);
        setTimeout(() => {
          document.getElementById(`p-${idx}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 800);
      }
      isMounted.current = true;
    }
  }, [novel.id, chapter.id]);

  // ── Save Progress ───────────────────────────────────────────────────────
  useEffect(() => {
    if (activeParagraphIndex >= 0) {
      localStorage.setItem(`nebula_progress_${novel.id}_${chapter.id}`, String(activeParagraphIndex));
    }
  }, [activeParagraphIndex, novel.id, chapter.id]);

  // ── Track History ───────────────────────────────────────────────────────
  useEffect(() => {
    if (session && chapter.id) {
      fetch("/api/user/history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId: novel.id, chapterId: chapter.id }),
      });
    }
  }, [session, chapter.id, novel.id]);



  // ── Auto Translate & Play Logic khi Tự Động Chuyển Chương ─────────────────
  useEffect(() => {
    const shouldAutoPlay = sessionStorage.getItem("nebula_trigger_autoplay") === "true";
    if (shouldAutoPlay && !isManga) {
       // Xóa cờ ngay lập tức để tránh vòng lặp nếu user F5 lại trang
       sessionStorage.removeItem("nebula_trigger_autoplay");
       
       const isTranslated = (chapter as any).isTranslated;
       
       if (!isTranslated && !hasTranslated) {
          // TRƯỜNG HỢP 1: Chương chưa dịch -> Tự động gọi dịch, sau đó mới phát nhạc
          console.log("Nebula: Tự động kích hoạt dịch ngôn ngữ cho chương tiếp theo...");
          handleTranslate().then(() => {
             // Đợi nội dung React cập nhật DOM xong mới kích hoạt Audio Player
             setTimeout(() => {
                window.dispatchEvent(new Event("nebula-force-play"));
             }, 1000);
          });
       } else {
          // TRƯỜNG HỢP 2: Chương đã dịch (hoặc là truyện Tiếng Việt) -> Phát nhạc luôn
          setTimeout(() => {
             window.dispatchEvent(new Event("nebula-force-play"));
          }, 500); // Đợi UI render xong
       }
    }
  }, [chapter.id]);

  // ── Cơ chế 1 (V14.1): Tự động nạp bản dịch sẵn trên ổ đĩa (<0.1s, 0 tốn API) theo ngôn ngữ riêng của từng người đọc ──
  useEffect(() => {
    if (!isManga || hasPublishedManga) return;
    let savedLang = "";
    try {
      savedLang = localStorage.getItem("lumina_manga_last_lang") || "";
    } catch {}
    if (!savedLang || savedLang === "auto") return;
    const cachedForLang = cachedMangaByLang?.[savedLang];
    if (!cachedForLang || Object.keys(cachedForLang).length === 0) return;

    setAutoTranslatedMap({ ...cachedForLang });
    setAutoMangaLang(savedLang);
    setSelectedLang(savedLang);
    setMangaViewMode("translated");
  }, [chapter.id, isManga, hasPublishedManga]);

  // ── Pre-Warm ngầm 4 trang đầu đúng theo ngôn ngữ bạn hay đọc (tái sử dụng thẳng khi bấm "Tự động dịch" -> 0.05-1.5s hiện ngay!) ──
  useEffect(() => {
    if (!isManga || !session?.user || mangaImages.length === 0) return;
    const warmPages = mangaImages
      .slice(0, 2)
      .map((rawImg, idx) => {
        const rawUrl = rawImg?.url ? rawImg.url : String(rawImg || "");
        return rawUrl ? { pageIdx: idx, imageUrl: rawUrl } : null;
      })
      .filter(Boolean) as Array<{ pageIdx: number; imageUrl: string }>;
    if (warmPages.length === 0) return;

    const ac = new AbortController();
    prewarmAbortRef.current = ac;
    const timer = setTimeout(() => {
      if (isAutoTranslatingManga || autoAbortRef.current) return;
      let savedMangaLang = "";
      try {
        savedMangaLang = localStorage.getItem("lumina_manga_last_lang") || "";
      } catch {}
      const tgt =
        savedMangaLang && savedMangaLang !== "auto"
          ? savedMangaLang
          : selectedLang && selectedLang !== "auto"
          ? selectedLang
          : "vi";
      const existingCachedForTgt = cachedMangaByLang?.[tgt];
      if (existingCachedForTgt && warmPages.every((p) => Boolean(existingCachedForTgt[p.pageIdx]))) {
        return;
      }
      const style = getMangaTextStyle();
      const prewarmKey = `${chapter.id}:${tgt}:${JSON.stringify(style)}`;
      const entry = {
        key: prewarmKey,
        indices: warmPages.map((p) => p.pageIdx),
        controller: ac,
        settled: false,
        resultMap: {} as Record<number, { finalUrl: string; bubbles?: any[] }>,
        promise: Promise.resolve({} as Record<number, { finalUrl: string; bubbles?: any[] }>),
      };
      entry.promise = fetch("/api/manga/translate/scan-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          pages: warmPages,
          sourceLang: "auto",
          targetLang: tgt,
          storyId: novel.id,
          chapterId: chapter.id,
          qualityMode: "fast",
          forceRefresh: false,
          textStyle: style,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return {};
          const data = await res.json();
          const out: Record<number, { finalUrl: string; bubbles?: any[] }> = {};
          for (const item of (Array.isArray(data?.results) ? data.results : [])) {
            if (item && item.finalUrl) {
              out[Number(item.pageIdx)] = { finalUrl: item.finalUrl, bubbles: item.bubbles };
            }
          }
          entry.resultMap = out;
          const cacheUrls: Record<number, string> = {};
          for (const [k, v] of Object.entries(out)) {
            if (v?.finalUrl) cacheUrls[Number(k)] = v.finalUrl;
          }
          if (Object.keys(cacheUrls).length > 0) {
            mergeIntoChapterCache(tgt, cacheUrls);
          }
          return out;
        })
        .catch(() => ({}))
        .finally(() => {
          entry.settled = true;
        });
      prewarmStateRef.current = entry;
    }, 1600);

    return () => {
      clearTimeout(timer);
      ac.abort();
      if (prewarmAbortRef.current === ac) prewarmAbortRef.current = null;
      if (prewarmStateRef.current?.controller === ac) prewarmStateRef.current = null;
    };
  }, [chapter.id, isManga, Boolean(session?.user)]);

  // ── Dịch đón đầu 4 trang đầu Chương tiếp theo khi người đọc cuộn qua 65% chương (0 giây chờ khi sang chương sau!) ──
  useEffect(() => {
    if (
      !isManga ||
      !session?.user ||
      !autoMangaLang ||
      autoMangaLang === "auto" ||
      isAutoTranslatingManga ||
      !nextChapter?.id ||
      !nextChapterPreviewImages ||
      nextChapterPreviewImages.length === 0
    ) {
      return;
    }

    const prefetchKey = `${nextChapter.id}:${autoMangaLang}`;
    if (prefetchedNextKeyRef.current === prefetchKey) return;

    const triggerPrefetchIfReady = () => {
      if (prefetchedNextKeyRef.current === prefetchKey) return;
      const el = document.documentElement;
      const scrollable = el.scrollHeight - el.clientHeight;
      if (scrollable <= 0) return;
      const ratio = el.scrollTop / scrollable;
      if (ratio < 0.65) return;

      prefetchedNextKeyRef.current = prefetchKey;
      if (nextChapterPrefetchAbortRef.current) {
        nextChapterPrefetchAbortRef.current.abort();
      }
      const ac = new AbortController();
      nextChapterPrefetchAbortRef.current = ac;
      const payloadPages = nextChapterPreviewImages.slice(0, 5).map((url, idx) => ({
        pageIdx: idx,
        imageUrl: url,
      }));
      fetch("/api/manga/translate/scan-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          pages: payloadPages,
          sourceLang: "auto",
          targetLang: autoMangaLang,
          storyId: novel.id,
          chapterId: nextChapter.id,
          qualityMode: "fast",
          forceRefresh: false,
          textStyle: getMangaTextStyle(),
        }),
      }).catch(() => {});
    };

    window.addEventListener("scroll", triggerPrefetchIfReady, { passive: true });
    triggerPrefetchIfReady();
    return () => {
      window.removeEventListener("scroll", triggerPrefetchIfReady);
    };
  }, [
    isManga,
    Boolean(session?.user),
    autoMangaLang,
    isAutoTranslatingManga,
    nextChapter?.id,
    nextChapterPreviewImages,
    novel.id,
  ]);

  const handleStopAutoTranslateManga = () => {
    if (autoAbortRef.current) {
      autoAbortRef.current.abort();
      autoAbortRef.current = null;
    }
    setIsAutoTranslatingManga(false);
    setTranslatingPageIndices([]);
    toast.info("Đã dừng tự động dịch chương truyện tranh.");
  };

  const handleRetranslateSinglePage = async (pageIdx: number) => {
    const rawImg = mangaImages[pageIdx];
    const rawUrl = rawImg?.url ? rawImg.url : String(rawImg || "");
    if (!rawUrl) return;
    if (!session?.user) {
      toast.error("Vui lòng đăng nhập để dùng tính năng dịch truyện tranh AI.");
      router.push("/login");
      return;
    }

    const targetLang = (autoMangaLang && autoMangaLang !== "auto")
      ? autoMangaLang
      : (selectedLang && selectedLang !== "auto" ? selectedLang : "vi");

    setTranslatingPageIndices((prev) => (prev.includes(pageIdx) ? prev : [...prev, pageIdx]));
    setMangaViewMode("translated");
    setAutoMangaLang(targetLang);

    try {
      const res = await fetch("/api/manga/translate/scan-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageUrl: rawUrl,
          sourceLang: "auto",
          targetLang,
          storyId: novel.id,
          chapterId: chapter.id,
          pageIdx,
          qualityMode: "fast",
          forceRefresh: true,
          textStyle: getMangaTextStyle(),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.finalUrl) {
          const bustUrl = `${data.finalUrl}${data.finalUrl.includes("?") ? "&" : "?"}t=${Date.now()}`;
          setAutoTranslatedMap((prev) => ({ ...prev, [pageIdx]: bustUrl }));
          mergeIntoChapterCache(targetLang, { [pageIdx]: data.finalUrl });
          toast.success(`Đã quét & dịch lại Trang ${pageIdx + 1} (${data.bubbles?.length || 0} bóng thoại)!`);
        } else {
          toast.warning(`Trang ${pageIdx + 1} không phát hiện khung thoại mới.`);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.message || `Không thể dịch lại Trang ${pageIdx + 1}.`);
      }
    } catch {
      toast.error(`Lỗi kết nối khi dịch lại Trang ${pageIdx + 1}.`);
    } finally {
      setTranslatingPageIndices((prev) => prev.filter((x) => x !== pageIdx));
    }
  };

  const handleStartAutoTranslateManga = async (langOverride?: string, forceRestyle = false) => {
    if (!isManga) return;
    if (!session?.user) {
      toast.error("Vui lòng đăng nhập để dùng tính năng Tự động dịch truyện tranh!");
      return;
    }
    if (mangaImages.length === 0) {
      toast.warning("Chương này chưa có hình ảnh để dịch.");
      return;
    }

    const targetLang = (langOverride || selectedLang || "vi") === "auto" ? "vi" : (langOverride || selectedLang || "vi");
    try {
      localStorage.setItem("lumina_manga_last_lang", targetLang);
    } catch {}
    const langLabel = SUPPORTED_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
    const activeStyle = getMangaTextStyle();

    // Khóa cứng thứ tự đầu chương: nếu đang ở gần đầu chương (scrollY < 350) -> LUÔN bắt đầu từ Trang 1 (index 0)!
    // Chỉ dò vị trí giữa chương khi đã cuộn sâu >= 350px VÀ chỉ xét ảnh đã tải đủ chiều cao (>= 150px) để không bao giờ đẩy Trang 1-4 xuống cuối!
    let startIdx = 0;
    try {
      if (window.scrollY >= 350) {
        const pageEls = Array.from(document.querySelectorAll<HTMLElement>("[data-manga-page-idx]"));
        for (const el of pageEls) {
          const rect = el.getBoundingClientRect();
          if (rect.height >= 150 && rect.bottom >= 140) {
            startIdx = Number(el.dataset.mangaPageIdx) || 0;
            break;
          }
        }
      }
    } catch {}

    // Kiểm tra xem luồng Pre-Warm Trang 1-3 có khớp đúng chương + ngôn ngữ + kiểu chữ không -> TÁI SỬ DỤNG luôn, không hủy bỏ lãng phí!
    const prewarmKey = `${chapter.id}:${targetLang}:${JSON.stringify(activeStyle)}`;
    const reusablePrewarm =
      !forceRestyle &&
      startIdx === 0 &&
      prewarmStateRef.current &&
      prewarmStateRef.current.key === prewarmKey
        ? prewarmStateRef.current
        : null;

    if (!reusablePrewarm) {
      if (prewarmAbortRef.current) {
        prewarmAbortRef.current.abort();
        prewarmAbortRef.current = null;
      }
      if (prewarmStateRef.current) {
        prewarmStateRef.current.controller.abort();
        prewarmStateRef.current = null;
      }
    }
    if (nextChapterPrefetchAbortRef.current) {
      nextChapterPrefetchAbortRef.current.abort();
      nextChapterPrefetchAbortRef.current = null;
    }
    if (autoAbortRef.current) {
      autoAbortRef.current.abort();
    }
    const controller = new AbortController();
    autoAbortRef.current = controller;

    // Nếu đổi sang ngôn ngữ khác hoặc áp dụng kiểu chữ mới thì làm mới bản đồ trang đã dịch;
    // đồng thời tái sử dụng ngay các trang đã có sẵn trong chỉ mục cache của ngôn ngữ mục tiêu (0ms, 0 gọi AI!)
    const cachedForTarget = !forceRestyle ? chapterCacheByLang[targetLang] || {} : {};
    const existingMap: Record<number, string> =
      !forceRestyle && autoMangaLang === targetLang
        ? { ...cachedForTarget, ...autoTranslatedMap }
        : { ...cachedForTarget };
    const prewarmInstantUpdates: Record<number, string> = { ...cachedForTarget };
    if (reusablePrewarm && reusablePrewarm.settled) {
      for (const [idxStr, item] of Object.entries(reusablePrewarm.resultMap)) {
        const pIdx = Number(idxStr);
        if (item?.finalUrl && !existingMap[pIdx]) {
          existingMap[pIdx] = item.finalUrl;
          prewarmInstantUpdates[pIdx] = item.finalUrl;
        }
      }
    }
    if (forceRestyle || autoMangaLang !== targetLang) {
      setAutoTranslatedMap(prewarmInstantUpdates);
    } else if (Object.keys(prewarmInstantUpdates).length > 0) {
      setAutoTranslatedMap((prev) => ({ ...prewarmInstantUpdates, ...prev }));
    }
    setAutoMangaLang(targetLang);
    setSelectedLang(targetLang);
    setIsAutoTranslatingManga(true);
    setMangaViewMode("translated");

    const orderedIndices: number[] = [];
    for (let i = startIdx; i < mangaImages.length; i++) orderedIndices.push(i);
    for (let i = 0; i < startIdx; i++) orderedIndices.push(i);

    const pendingIndices = orderedIndices.filter((i) => !existingMap[i]);
    const alreadyDone = mangaImages.length - pendingIndices.length;
    setAutoProgress({ done: alreadyDone, total: mangaImages.length, failed: 0 });

    if (pendingIndices.length === 0) {
      setIsAutoTranslatingManga(false);
      toast.success(`Toàn bộ ${mangaImages.length} trang đã sẵn sàng bằng ${langLabel}!`);
      return;
    }

    toast.info(
      forceRestyle
        ? `Đang áp dụng kiểu chữ mới cho ${pendingIndices.length} trang (${langLabel})...`
        : startIdx === 0
        ? `Đang tự động dịch ${pendingIndices.length} trang sang ${langLabel} (ưu tiên từ Trang 1)...`
        : `Đang tự động dịch ${pendingIndices.length} trang sang ${langLabel} (ưu tiên từ Trang ${startIdx + 1})...`
    );

    let doneCount = alreadyDone;
    let failCount = 0;
    const failedIndices: number[] = [];
    let rollingContext = "";

    const scanOnce = async (rawUrl: string, forceRefresh: boolean, pageIdx?: number) => {
      const res = await fetch("/api/manga/translate/scan-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          imageUrl: rawUrl,
          sourceLang: "auto",
          targetLang,
          storyId: novel.id,
          chapterId: chapter.id,
          pageIdx,
          qualityMode: "fast",
          prevContext: rollingContext,
          forceRefresh,
          textStyle: activeStyle,
        }),
      });
      if (!res.ok) return null;
      return await res.json();
    };

    const waitMs = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        controller.signal.addEventListener("abort", () => {
          clearTimeout(t);
          resolve();
        }, { once: true });
      });

    const processSinglePage = async (pageIdx: number) => {
      const rawImg = mangaImages[pageIdx];
      const rawUrl = rawImg?.url ? rawImg.url : String(rawImg || "");
      if (!rawUrl) return;

      setTranslatingPageIndices((prev) => (prev.includes(pageIdx) ? prev : [...prev, pageIdx]));
      try {
        // Lần 1 dùng cache thông minh; nếu finalUrl bị null -> chờ 1.2s tránh nghẽn 503 rồi Auto-Retry với forceRefresh: true!
        let data = await scanOnce(rawUrl, false, pageIdx);
        if (!controller.signal.aborted && (!data || !data.finalUrl)) {
          await waitMs(1200);
          if (!controller.signal.aborted) {
            data = await scanOnce(rawUrl, true, pageIdx);
          }
        }

        if (data && data.finalUrl) {
          const finalUrlOut = forceRestyle
            ? `${data.finalUrl}${data.finalUrl.includes("?") ? "&" : "?"}t=${Date.now()}`
            : data.finalUrl;
          setAutoTranslatedMap((prev) => ({ ...prev, [pageIdx]: finalUrlOut }));
          if (!forceRestyle) {
            mergeIntoChapterCache(targetLang, { [pageIdx]: data.finalUrl });
          }
          if (Array.isArray(data.bubbles) && data.bubbles.length > 0) {
            const lines = data.bubbles
              .map((b: any) => b.translatedText)
              .filter(Boolean)
              .slice(-3)
              .join(" | ");
            if (lines) rollingContext = lines;
          }
          doneCount++;
        } else {
          failCount++;
          failedIndices.push(pageIdx);
        }
      } catch (err: any) {
        if (err?.name === "AbortError") return;
        failCount++;
        failedIndices.push(pageIdx);
      } finally {
        setTranslatingPageIndices((prev) => prev.filter((x) => x !== pageIdx));
        setAutoProgress({ done: doneCount, total: mangaImages.length, failed: failCount });
      }
    };

    const processBatchPages = async (batchIndices: number[]) => {
      const payloadPages = batchIndices
        .map((pageIdx) => {
          const rawImg = mangaImages[pageIdx];
          const rawUrl = rawImg?.url ? rawImg.url : String(rawImg || "");
          return rawUrl ? { pageIdx, imageUrl: rawUrl } : null;
        })
        .filter(Boolean) as Array<{ pageIdx: number; imageUrl: string }>;

      if (payloadPages.length === 0) return;

      const idxList = payloadPages.map((p) => p.pageIdx);
      setTranslatingPageIndices((prev) => Array.from(new Set([...prev, ...idxList])));
      try {
        const res = await fetch("/api/manga/translate/scan-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            pages: payloadPages,
            sourceLang: "auto",
            targetLang,
            storyId: novel.id,
            chapterId: chapter.id,
            qualityMode: "fast",
            prevContext: rollingContext,
            forceRefresh: false,
            textStyle: activeStyle,
          }),
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const batchData = await res.json();
        const resList: any[] = Array.isArray(batchData?.results) ? batchData.results : [];
        const byPage = new Map<number, any>(resList.map((r) => [Number(r.pageIdx), r]));

        const updates: Record<number, string> = {};
        const cleanCacheUpdates: Record<number, string> = {};
        for (const pIdx of idxList) {
          const item = byPage.get(pIdx);
          if (item && item.finalUrl) {
            updates[pIdx] = forceRestyle
              ? `${item.finalUrl}${item.finalUrl.includes("?") ? "&" : "?"}t=${Date.now()}`
              : item.finalUrl;
            if (!forceRestyle) {
              cleanCacheUpdates[pIdx] = item.finalUrl;
            }
            if (Array.isArray(item.bubbles) && item.bubbles.length > 0) {
              const lines = item.bubbles
                .map((b: any) => b.translatedText)
                .filter(Boolean)
                .slice(-3)
                .join(" | ");
              if (lines) rollingContext = lines;
            }
            doneCount++;
          } else {
            failCount++;
            failedIndices.push(pIdx);
          }
        }
        if (Object.keys(updates).length > 0) {
          setAutoTranslatedMap((prev) => ({ ...prev, ...updates }));
        }
        if (Object.keys(cleanCacheUpdates).length > 0) {
          mergeIntoChapterCache(targetLang, cleanCacheUpdates);
        }
      } catch (err: any) {
        if (err?.name === "AbortError") return;
        // Fallback an toàn từng trang nếu gọi batch gặp sự cố
        for (const pIdx of idxList) {
          if (controller.signal.aborted) break;
          await processSinglePage(pIdx);
        }
      } finally {
        setTranslatingPageIndices((prev) => prev.filter((x) => !idxList.includes(x)));
        setAutoProgress({ done: doneCount, total: mangaImages.length, failed: failCount });
      }
    };

    // V13 Native CUDA 1-Wave 5-Pool (< 10 giây trọn 24-30 trang) + Ưu tiên 5 ảnh đầu hiện ngay (~2.5-3.5s):
    // - Nếu Pre-Warm 5 ảnh đầu đang bay về -> nhận thẳng kết quả đó đồng thời bắn song song 5 luồng cho các trang còn lại.
    // - Nếu dịch mới / đổi ngôn ngữ -> Lô #1 gồm ĐÚNG 5 ảnh đầu (Trang 1-5) chạy trước 120ms trên bể Gemini nhanh nhất (~2.5-3.5s đọc ngay dù xem bìa hay lướt qua bìa!),
    //   4 luồng còn lại bắn ĐỒNG THỜI (5-6 ảnh/lưới 3x2) trên 4 bể Gemini độc lập -> trọn 24-30 trang xong trong ĐÚNG 1 ĐỢT duy nhất (< 10s, 0% lỗi 429)!
    const inFlightPrewarmIndices =
      reusablePrewarm && !reusablePrewarm.settled
        ? reusablePrewarm.indices.filter((idx) => pendingIndices.includes(idx))
        : [];
    const inFlightSet = new Set<number>(inFlightPrewarmIndices);
    const workerPendingIndices = pendingIndices.filter((idx) => !inFlightSet.has(idx));

    const hasTopAlreadyHandled =
      inFlightPrewarmIndices.length > 0 || Object.keys(prewarmInstantUpdates).length > 0;

    let wCursor = 0;
    // V14.2 Instant Lead Wave: Lô #1 gọn ĐÚNG 2 ảnh đầu đang hiện trên màn hình (Trang 1-2 -> hiện tức thì chỉ ~2.0-2.8s, 0 cảm giác delay!),
    // đồng thời 5 luồng nền (mỗi lô 4-5 trang) bắn ngay sau 80ms trên 10 bể Gemini siêu tốc -> kéo trọn cả khúc chương về liền mạch!
    const firstBatch: number[] =
      !hasTopAlreadyHandled && workerPendingIndices.length > 0
        ? workerPendingIndices.slice(0, 2)
        : [];
    wCursor += firstBatch.length;

    const restCount = workerPendingIndices.length - wCursor;
    const restBatchSize = restCount > 24 ? 5 : 4;
    const remainingBatches: number[][] = [];
    while (wCursor < workerPendingIndices.length) {
      remainingBatches.push(workerPendingIndices.slice(wCursor, wCursor + restBatchSize));
      wCursor += restBatchSize;
    }

    let batchCursor = 0;
    const batchWorker = async () => {
      while (!controller.signal.aborted) {
        const bPos = batchCursor++;
        if (bPos >= remainingBatches.length) break;
        await processBatchPages(remainingBatches[bPos]);
      }
    };

    const parallelTasks: Promise<void>[] = [];

    if (reusablePrewarm && inFlightPrewarmIndices.length > 0 && !controller.signal.aborted) {
      setTranslatingPageIndices((prev) => Array.from(new Set([...prev, ...inFlightPrewarmIndices])));
      parallelTasks.push(
        (async () => {
          try {
            const resMap = await reusablePrewarm.promise;
            if (controller.signal.aborted) return;
            const updates: Record<number, string> = {};
            const missed: number[] = [];
            for (const pIdx of inFlightPrewarmIndices) {
              const item = resMap[pIdx];
              if (item && item.finalUrl) {
                updates[pIdx] = item.finalUrl;
                if (Array.isArray(item.bubbles) && item.bubbles.length > 0) {
                  const lines = item.bubbles
                    .map((b: any) => b.translatedText)
                    .filter(Boolean)
                    .slice(-3)
                    .join(" | ");
                  if (lines) rollingContext = lines;
                }
                doneCount++;
              } else {
                missed.push(pIdx);
              }
            }
            if (Object.keys(updates).length > 0) {
              setAutoTranslatedMap((prev) => ({ ...prev, ...updates }));
            }
            setAutoProgress({ done: doneCount, total: mangaImages.length, failed: failCount });
            for (const mIdx of missed) {
              if (controller.signal.aborted) break;
              await processSinglePage(mIdx);
            }
          } finally {
            setTranslatingPageIndices((prev) => prev.filter((x) => !inFlightSet.has(x)));
          }
        })()
      );
    }

    if (firstBatch.length > 0 && !controller.signal.aborted) {
      parallelTasks.push(processBatchPages(firstBatch));
    }
    // Khớp 1-1 với AI_SEMAPHORE = 6 và 10 bể Gemini siêu tốc: 1 lô tiên phong (Trang 1-2) + 5 luồng nền = tổng 6 luồng song song!
    const maxBgWorkers = firstBatch.length > 0 ? 5 : 6;
    const workerCount = Math.min(maxBgWorkers, remainingBatches.length);
    for (let w = 0; w < workerCount; w++) {
      parallelTasks.push(
        (async () => {
          // Nhường 2 ảnh đầu vào GPU trước 80ms để Trang 1-2 hiện lên ĐẦU TIÊN sau ~2.0-2.8s, ngay sau đó 5 luồng nền kéo tiếp phần còn lại!
          if (firstBatch.length > 0 && !controller.signal.aborted) {
            await waitMs(80 + w * 35);
          }
          await batchWorker();
        })()
      );
    }

    if (parallelTasks.length > 0 && !controller.signal.aborted) {
      await Promise.all(parallelTasks);
    }

    // Lượt quét vét cuối chương (End-of-Chapter Sweep): tự thử lại tuần tự 1-1 cho mọi trang lỡ sót (đưa 85-90% lên 100%!)
    if (!controller.signal.aborted && failedIndices.length > 0) {
      await waitMs(1400);
      for (const pageIdx of failedIndices) {
        if (controller.signal.aborted) break;
        const rawImg = mangaImages[pageIdx];
        const rawUrl = rawImg?.url ? rawImg.url : String(rawImg || "");
        if (!rawUrl) continue;
        setTranslatingPageIndices((prev) => (prev.includes(pageIdx) ? prev : [...prev, pageIdx]));
        try {
          const data = await scanOnce(rawUrl, true);
          if (data && data.finalUrl) {
            setAutoTranslatedMap((prev) => ({ ...prev, [pageIdx]: data.finalUrl }));
            doneCount++;
            failCount = Math.max(0, failCount - 1);
          }
        } catch {
          // giữ failCount
        } finally {
          setTranslatingPageIndices((prev) => prev.filter((x) => x !== pageIdx));
          setAutoProgress({ done: doneCount, total: mangaImages.length, failed: failCount });
        }
      }
    }

    if (!controller.signal.aborted) {
      setIsAutoTranslatingManga(false);
      setTranslatingPageIndices([]);
      if (failCount === 0) {
        toast.success(`Hoàn tất tự động dịch ${doneCount}/${mangaImages.length} trang sang ${langLabel}!`);
      } else {
        toast.warning(`Đã dịch xong ${doneCount}/${mangaImages.length} trang (${failCount} trang lỗi nhẹ — bạn có thể bấm Dịch lại ngay trên trang đó).`);
      }
    }
  };

  const handleSelectLanguage = async (targetLang: string) => {
    setIsLangDropdownOpen(false);

    // Nếu đang đọc Truyện Tranh -> chọn ngôn ngữ đích cho tính năng Tự động dịch toàn chương
    if (isManga) {
      setSelectedLang(targetLang);
      if (targetLang === "auto") {
        try {
          localStorage.setItem("lumina_manga_last_lang", "auto");
        } catch {}
        handleStopAutoTranslateManga();
        setMangaViewMode("original");
        toast.info("Đã chuyển về bản gốc của truyện tranh.");
      } else {
        const cachedFull = chapterCacheByLang[targetLang];
        if (
          cachedFull &&
          mangaImages.length > 0 &&
          Object.keys(cachedFull).length >= mangaImages.length
        ) {
          if (autoAbortRef.current) {
            autoAbortRef.current.abort();
            autoAbortRef.current = null;
          }
          try {
            localStorage.setItem("lumina_manga_last_lang", targetLang);
          } catch {}
          setIsAutoTranslatingManga(false);
          setTranslatingPageIndices([]);
          setAutoTranslatedMap({ ...cachedFull });
          setAutoMangaLang(targetLang);
          setSelectedLang(targetLang);
          setMangaViewMode("translated");
          const label = SUPPORTED_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase();
          toast.success(`Đã mở tức thì bản dịch ${label} (0s)!`);
        } else {
          await handleStartAutoTranslateManga(targetLang);
        }
      }
      return;
    }

    if (targetLang === selectedLang && (hasTranslated || targetLang === 'auto')) {
      return;
    }

    if (targetLang === 'auto') {
      setSelectedLang('auto');
      const orig = translationsCache.current['auto'] || {
        title: originalTitleRef.current,
        content: originalContentRef.current
      };
      setCurrentContent(orig.content);
      setCurrentTitle(orig.title);
      setChaptersList(prev => prev.map(c => 
        c.id === chapter.id ? { ...c, title: orig.title } : c
      ));
      setHasTranslated(false);
      toast.info("Đã chuyển về ngôn ngữ gốc (Phát hiện ngôn ngữ)");
      return;
    }

    if (translationsCache.current[targetLang]) {
      const cached = translationsCache.current[targetLang];
      setSelectedLang(targetLang);
      setCurrentContent(cached.content);
      setCurrentTitle(cached.title);
      setChaptersList(prev => prev.map(c => 
        c.id === chapter.id ? { ...c, title: cached.title } : c
      ));
      setHasTranslated(true);
      return;
    }

    await handleTranslate(targetLang);
  };

  const handleTranslate = async (targetLang: string = selectedLang) => {
    // Lưu backup nội dung hiện tại để khôi phục nếu dịch lỗi
    const contentBackup = currentContent;
    const titleBackup = currentTitle;
    
    try {
      setIsTranslating(true);
      setSelectedLang(targetLang);
      // Nếu đã dịch ngầm sẵn đoạn mở đầu -> hiển thị ngay tức thì trong lúc phần còn lại stream ngầm phía sau!
      const preview = previewTranslationsRef.current[targetLang];
      if (preview && preview.content) {
        setCurrentTitle(preview.title);
        setCurrentContent(preview.content + "\n\n...");
        setHasTranslated(true);
      } else if (!hasTranslated) {
        setCurrentContent("Đang tải bản dịch...");
      }
      
      console.log(`Nebula: Initiating translation for chapter ${chapter.id} to ${targetLang}`);
      const response = await fetch(`/api/translation/translate/${chapter.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetLang,
          mode: useAiContext ? "ai" : "nmt",
          force: useAiContext,
          t: Date.now(),
        }),
      });
      
      // Validate Content-Type: phải là stream, không được là HTML
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        throw new Error('Server trả về HTML thay vì dữ liệu dịch. Vui lòng tải lại trang.');
      }
      
      if (!response.ok) {
        let errorMessage = `Server Error: ${response.status}`;
        try {
          const text = await response.text();
          try {
            const data = JSON.parse(text);
            errorMessage = data.error || errorMessage;
          } catch {
            if (text) errorMessage = text.slice(0, 100);
          }
        } catch (readError) {
          console.error("Nebula: Failed to read error response", readError);
        }
        throw new Error(errorMessage);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let fullTranslation = "";
      let streamError = "";
      let latestTitle = currentTitle;

      if (reader) {
        console.log("Nebula: Stream reader connected.");
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split("\n");

          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const data = JSON.parse(line);
              if (data.status === "connected" || data.status === "warming_up") {
                console.log("Nebula Handshake:", data.msg || data.message);
                continue;
              }
              if (data.status === "title_translated") {
                console.log("Nebula: Title translated ->", data.title);
                latestTitle = data.title;
                setCurrentTitle(data.title);
                // Update chapters list with the translated title
                setChaptersList(prev => prev.map(c => 
                  c.id === chapter.id ? { ...c, title: data.title } : c
                ));
                continue;
              }
              if (data.error) {
                // Ghi nhận lỗi nhưng KHÔNG throw — tiếp tục đọc stream
                console.error("Nebula Data Error:", data.error);
                streamError = data.error;
                continue;
              }
              if (data.chunk) {
                if (!hasTranslated) setHasTranslated(true);
                fullTranslation += data.chunk;
                setCurrentContent(fullTranslation);
              }
            } catch (e) {
              console.warn("Nebula: Skipping invalid line", line.slice(0, 80));
            }
          }
        }
      }

      if (fullTranslation.length > 0) {
        translationsCache.current[targetLang] = {
          title: latestTitle,
          content: fullTranslation
        };

        // Clear cached audio so the new translated text is fetched for playback
        try {
          Object.keys(sessionStorage).forEach(key => {
            if (key.startsWith(`nebula_audio_${chapter.id}`)) {
              sessionStorage.removeItem(key);
            }
          });
        } catch (e) {}
        const langName = SUPPORTED_LANGUAGES.find(l => l.code === targetLang)?.name || targetLang;
        toast.success(`Đã dịch sang ${langName} thành công!`);
      } else if (streamError) {
        // Có lỗi và không có data → khôi phục nội dung cũ
        setCurrentContent(contentBackup);
        setCurrentTitle(titleBackup);
        toast.error(`Dịch thất bại: ${streamError}`);
      } else {
        // Không có lỗi nhưng cũng không có data
        setCurrentContent(contentBackup);
        setCurrentTitle(titleBackup);
        toast.error("Dữ liệu nhận được từ AI đang trống. Vui lòng thử lại.");
      }
    } catch (error: any) {
      console.error("Nebula Critical Failure:", error);
      toast.error("Lỗi AI: " + error.message);
      // Khôi phục nội dung cũ khi dịch lỗi
      setCurrentContent(contentBackup); 
      setCurrentTitle(titleBackup);
    } finally {
      setIsTranslating(false);
    }
  };

  const triggerAutoNext = () => {
    if (!nextChapter) return;
    setShowAutoNextOverlay(true);
    setCountdown(3);
    if (autoNextIntervalRef.current) {
      clearInterval(autoNextIntervalRef.current);
    }
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (autoNextIntervalRef.current) {
            clearInterval(autoNextIntervalRef.current);
            autoNextIntervalRef.current = null;
          }
          // Gắn cờ cho trang tiếp theo biết đây là tự động chuyển trang → được phép tự phát audio
          sessionStorage.setItem("nebula_trigger_autoplay", "true");
          // Di chuyển router.push ra ngoài hoặc dùng setTimeout để thoát khỏi render loop
          setTimeout(() => {
            router.push(`/read/${novel.id}/${nextChapter.id}`);
          }, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    autoNextIntervalRef.current = timer;
  };

  // ── Render Word-by-Word (Karaoke) ──────────────────────────────────────
  const handleWordClick = (e: React.MouseEvent, gIdx: number, pIndex: number) => {
    e.stopPropagation();
    // Chặn kích hoạt nhầm khi người dùng đang vuốt cuộn trang trên điện thoại!
    if (touchStartPosRef.current?.moved) {
      touchStartPosRef.current = null;
      return;
    }
    setActiveParagraphIndex(pIndex);
    
    // Gửi tín hiệu Seek đến AudioPlayer
    const metadata = (window as any).NEBULA_AUDIO_METADATA;
    if (metadata && metadata.length > 0) {
       // 1. Tìm metadata có viewIdx khớp hoàn hảo với gIdx trên giao diện
       let targetMeta = metadata.find((m: any) => m.viewIdx === gIdx);
       
       // 2. Fallback: Nếu không khớp chính xác (do ngắt câu hoặc từ viết tắt), tìm từ gần nhất trong bán kính 5 từ
       if (!targetMeta) {
          const sorted = [...metadata].sort((a: any, b: any) => Math.abs(a.viewIdx - gIdx) - Math.abs(b.viewIdx - gIdx));
          if (sorted.length > 0 && Math.abs(sorted[0].viewIdx - gIdx) <= 5) {
             targetMeta = sorted[0];
          }
       }

       if (targetMeta) {
          window.dispatchEvent(new CustomEvent("nebula-audio-seek", { 
            detail: { offsetMs: targetMeta.offset } 
          }));
       }
    }
  };

  const activeBgTheme = READER_BG_THEMES[readerPrefs.bgTheme] || READER_BG_THEMES.system;
  const activeFont = READER_FONTS[readerPrefs.fontFamily] || READER_FONTS.serif;
  const activeKaraoke = KARAOKE_COLORS[readerPrefs.karaokeColor] || KARAOKE_COLORS.pink;
  const effectiveSurfaceDark = readerPrefs.bgTheme === "system" ? isDark : activeBgTheme.isDarkSurface;
  const effectivePageBg =
    readerPrefs.bgTheme === "system"
      ? (isDark ? "#0B0D17" : "var(--bg-page)")
      : activeBgTheme.bg;

  const renderKaraokeContent = () => {
    let globalIdx = 0;
    const noSpace = isNoSpaceLanguage(fullCleanText, selectedLang);
    const colorPast =
      readerPrefs.bgTheme === "system"
        ? (isDark ? "rgba(229,197,216,0.40)" : "rgba(107,45,80,0.40)")
        : activeBgTheme.muted;
    const colorDefault =
      readerPrefs.textColor ||
      (readerPrefs.bgTheme === "system"
        ? (isDark ? "rgba(255,240,247,0.88)" : "rgba(26,10,20,0.82)")
        : activeBgTheme.text);
    const colorActive = effectiveSurfaceDark ? activeKaraoke.dark : activeKaraoke.light;

    return paragraphs.map((p, pIndex) => {
      const words = tokenizeForKaraoke(p, selectedLang);
      const pStart = globalIdx;
      globalIdx += words.length;

      return (
        <p
          key={pIndex}
          id={`p-${pIndex}`}
          onClick={() => setActiveParagraphIndex(pIndex)}
          style={{
            marginBottom: "2.6rem",
            fontSize: `${readerPrefs.fontSize}px`,
            lineHeight: String(readerPrefs.lineHeight),
            fontFamily: activeFont.css,
            cursor: "pointer",
          }}
        >
          {words.map((word, wIdx) => {
            const gIdx = pStart + wIdx;
            const isActive = activeWordIndex === gIdx;
            const isPast = activeWordIndex > gIdx && activeWordIndex !== -1;

            return (
              <span
                key={gIdx}
                id={`word-${gIdx}`}
                onTouchStart={(e) => {
                  const t = e.touches?.[0];
                  if (t) touchStartPosRef.current = { x: t.clientX, y: t.clientY, moved: false };
                }}
                onTouchMove={(e) => {
                  const t = e.touches?.[0];
                  const st = touchStartPosRef.current;
                  if (t && st && (Math.abs(t.clientX - st.x) > 8 || Math.abs(t.clientY - st.y) > 8)) {
                    st.moved = true;
                  }
                }}
                onClick={(e) => handleWordClick(e, gIdx, pIndex)}
                style={{
                  display: "inline-block",
                  marginRight: noSpace ? "0px" : "4px",
                  padding: noSpace ? "0 1px" : "0 2px",
                  borderRadius: "4px",
                  fontFamily: activeFont.css,
                  transition: "all 0.15s ease",
                  color: isActive ? colorActive : isPast ? colorPast : colorDefault,
                  textShadow: isActive ? activeKaraoke.glow : "none",
                  transform: isActive ? "scale(1.06)" : "scale(1)",
                  background: isActive ? activeKaraoke.bg : "transparent",
                  fontWeight: isActive ? "700" : "500",
                }}
              >
                {word}
              </span>
            );
          })}
        </p>
      );
    });
  };

  const coverSrc = novel.coverImage?.startsWith('http')
    ? `/api/proxy?url=${encodeURIComponent(novel.coverImage)}`
    : (novel.coverImage || '');

  useEffect(() => {
    if (typeof document !== 'undefined') {
      const origBg = document.body.style.backgroundColor;
      if (readerPrefs.bgTheme !== "system" && activeBgTheme.bg) {
        document.body.style.backgroundColor = activeBgTheme.bg;
      } else if (isDark) {
        document.body.style.backgroundColor = '#0B0D17';
      }
      return () => {
        document.body.style.backgroundColor = origBg;
      };
    }
  }, [isDark, readerPrefs.bgTheme, activeBgTheme.bg]);

  return (
    <div
      className="min-h-screen relative transition-colors duration-300"
      style={{
        backgroundColor: effectivePageBg,
        color: readerPrefs.textColor || (effectiveSurfaceDark ? "#F1F5F9" : "#1A0A14"),
      }}
    >
      {/* Dreamy cover backdrop — ẩn khi người dùng chọn nền đọc chuyên dụng (Giấy Kem / Xanh Dịu Mắt / OLED) */}
      {coverSrc && readerPrefs.bgTheme === "system" && (
        <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
          <img
            src={coverSrc}
            alt=""
            className="w-full h-full object-cover scale-125"
            style={{
              filter: 'blur(80px) saturate(1.2) brightness(1.1)',
              opacity: isDark ? 0.04 : 0.08,
            }}
          />
          {/* Gradient wash — giữ đọc dễ */}
          <div
            className="absolute inset-0"
            style={{
              background: isDark
                ? '#0B0D17'
                : 'linear-gradient(160deg, rgba(255,245,249,0.97) 0%, rgba(253,242,248,0.93) 40%, rgba(255,248,251,0.96) 100%)'
            }}
          />
        </div>
      )}
      {/* Auto Next Overlay — giữ dark để immersive */}
      <AnimatePresence>
        {showAutoNextOverlay && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[#1A0A14]/96 backdrop-blur-2xl z-[3000] flex items-center justify-center"
          >
            <div className="text-center space-y-8">
              <span className="text-8xl font-black italic text-[#E91E8C] drop-shadow-[0_0_40px_rgba(233,30,140,0.6)]">
                {countdown}
              </span>
              <div>
                <h2 className="text-2xl font-black uppercase tracking-widest text-white">Chuyển chương...</h2>
                <p className="text-white/50 text-xs mt-2">{nextChapter?.title}</p>
              </div>
              <button
                onClick={() => {
                  setShowAutoNextOverlay(false);
                  if (autoNextIntervalRef.current) {
                    clearInterval(autoNextIntervalRef.current);
                    autoNextIntervalRef.current = null;
                  }
                }}
                className="px-12 py-4 bg-white/10 border border-white/20 rounded-2xl font-black uppercase tracking-widest text-sm text-white hover:bg-white/20 transition-all"
              >
                Hủy
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reading Progress Bar */}
      <ReadingProgressBar />

      {/* Header */}
      <header className={`fixed top-0 left-0 right-0 z-[1000] backdrop-blur-xl px-4 sm:px-8 py-3.5 flex items-center justify-between border-b shadow-[0_2px_16px_rgba(0,0,0,0.06)] transition-all ${
        isDark ? "bg-[#0B0D17]/95 border-[#EC4899]/15 text-[#F1F5F9]" : "bg-white/92 border-pink-100 text-[#1A0A14]"
      }`}>
        {/* Left: Back button, Menu & Titles */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link
            href={`/novel/${novel.id}`}
            prefetch={false}
            className={`p-2.5 sm:p-3 border rounded-xl text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] transition-all group ${
              isDark ? "bg-[#0F172A] border-[#EC4899]/20" : "bg-[#FDF2F8] border-pink-200"
            }`}
            title="Quay lại truyện"
          >
            <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
          </Link>
          <button
            onClick={() => setIsSidebarOpen(true)}
            className={`p-2.5 sm:p-3 border rounded-xl hover:text-[#E91E8C] transition-all ${
              isDark ? "bg-[#0F172A] border-[#EC4899]/20 text-[#EC4899]/70 hover:bg-[#EC4899]/10" : "bg-[#FDF2F8] border-pink-200 text-[#9D5E7B] hover:bg-[#FCE7F3]"
            }`}
            title="Mở danh sách chương"
          >
            <Menu size={18} />
          </button>
          <div className="space-y-0.5 hidden xl:block">
            <p className="text-[9px] font-black text-[#E91E8C] uppercase tracking-widest italic truncate max-w-[180px]">{novel.title}</p>
            <h2 className={`text-xs sm:text-sm font-black uppercase italic truncate max-w-[220px] ${isDark ? "text-[#F1F5F9]" : "text-[#1A0A14]"}`}>{currentTitle}</h2>
          </div>
        </div>

        {/* Center: Thanh chọn chương trên Header */}
        <div className="flex items-center gap-1 sm:gap-1.5" id="header-chapter-selector">
          {/* Nút Chương Trước */}
          <button
            onClick={() => prevChapter && router.push(`/read/${novel.id}/${prevChapter.id}`)}
            disabled={!prevChapter}
            className={`p-2 sm:p-2.5 rounded-xl border transition-all ${
              prevChapter
                ? isDark
                  ? "bg-[#0F172A] border-[#EC4899]/25 text-[#EC4899] hover:bg-[#EC4899] hover:text-white hover:border-[#E91E8C] active:scale-95 cursor-pointer"
                  : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] active:scale-95 cursor-pointer"
                : "opacity-30 cursor-not-allowed border-transparent text-gray-400"
            }`}
            title={prevChapter ? `Chương trước: ${prevChapter.title}` : "Đây là chương đầu tiên"}
          >
            <ChevronLeft size={16} />
          </button>

          {/* Menu Dropdown Chọn Chương */}
          <div className="relative" ref={chapterDropdownRef}>
            <button
              onClick={() => setIsChapterMenuOpen(!isChapterMenuOpen)}
              className={`flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl border font-black text-xs transition-all cursor-pointer shadow-sm ${
                isChapterMenuOpen
                  ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-md shadow-pink-500/20"
                  : isDark
                  ? "bg-[#0F172A] border-[#EC4899]/25 text-[#EC4899] hover:border-[#EC4899]/60 hover:bg-[#EC4899]/10"
                  : "bg-[#FDF2F8] border-pink-200 text-[#9D5E7B] hover:text-[#E91E8C] hover:border-[#E91E8C]/40 hover:bg-[#FFF5F9]"
              }`}
              title="Chọn chương nhanh"
            >
              <span className="truncate max-w-[110px] sm:max-w-[180px]">
                {`Chương ${(chapter as any).number ?? (chapter as any).orderIndex ?? '?'}`}
              </span>
              <ChevronDown
                size={14}
                className={`transition-transform duration-200 shrink-0 ${isChapterMenuOpen ? "rotate-180" : ""}`}
              />
            </button>

            {/* Menu Popover */}
            <AnimatePresence>
              {isChapterMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.95 }}
                  transition={{ duration: 0.15 }}
                  className={`absolute left-1/2 -translate-x-1/2 top-full mt-2 w-72 sm:w-80 max-h-96 border rounded-2xl p-3 shadow-2xl backdrop-blur-2xl z-[1200] flex flex-col ${
                    isDark ? "bg-[#0B0D17]/98 border-[#EC4899]/25 text-white" : "bg-white/98 border-pink-200 text-[#1A0A14]"
                  }`}
                >
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-pink-100 dark:border-pink-900/30">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#E91E8C]">Danh sách chương ({chaptersList.length})</span>
                    <button
                      onClick={() => setIsChapterMenuOpen(false)}
                      className="text-xs text-gray-400 hover:text-[#E91E8C] px-1"
                    >
                      ✕
                    </button>
                  </div>

                  {chaptersList.length > 6 && (
                    <div className="relative mb-2">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        value={chapterSearch}
                        onChange={(e) => setChapterSearch(e.target.value)}
                        placeholder="Tìm theo số hoặc tên chương..."
                        className={`w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border focus:outline-none transition-all ${
                          isDark
                            ? "bg-[#0F172A] border-[#EC4899]/20 text-white placeholder-gray-500 focus:border-[#EC4899]"
                            : "bg-[#FDF2F8] border-pink-200 text-[#1A0A14] placeholder-gray-400 focus:border-[#E91E8C]"
                        }`}
                        autoFocus
                      />
                    </div>
                  )}

                  <div className="overflow-y-auto max-h-64 space-y-1 pr-1">
                    {filteredChapters.map((c) => {
                      const isCurrent = c.id === chapter.id;
                      return (
                        <button
                          key={c.id}
                          onClick={() => {
                            setIsChapterMenuOpen(false);
                            if (c.id !== chapter.id) {
                              router.push(`/read/${novel.id}/${c.id}`);
                            }
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-all flex items-center justify-between border ${
                            isCurrent
                              ? "bg-[#E91E8C] text-white border-[#E91E8C] font-black shadow-sm"
                              : isDark
                              ? "bg-transparent border-transparent text-[#94A3B8] hover:bg-[#EC4899]/10 hover:text-white hover:border-[#EC4899]/20 font-medium"
                              : "bg-white border-transparent text-[#9D5E7B] hover:bg-[#FFF5F9] hover:text-[#1A0A14] hover:border-pink-100 font-medium"
                          }`}
                        >
                          <span className="truncate pr-2">
                            Chương {c.orderIndex}: {c.title}
                          </span>
                          {isCurrent && <span className="text-[9px] uppercase tracking-wider bg-white/20 px-1.5 py-0.5 rounded font-black shrink-0">Đang đọc</span>}
                        </button>
                      );
                    })}
                    {filteredChapters.length === 0 && (
                      <p className="text-center py-4 text-xs text-gray-400">Không tìm thấy chương nào</p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Nút Chương Sau */}
          <button
            onClick={() => nextChapter && router.push(`/read/${novel.id}/${nextChapter.id}`)}
            disabled={!nextChapter}
            className={`p-2 sm:p-2.5 rounded-xl border transition-all ${
              nextChapter
                ? isDark
                  ? "bg-[#0F172A] border-[#EC4899]/25 text-[#EC4899] hover:bg-[#EC4899] hover:text-white hover:border-[#E91E8C] active:scale-95 cursor-pointer"
                  : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] active:scale-95 cursor-pointer"
                : "opacity-30 cursor-not-allowed border-transparent text-gray-400"
            }`}
            title={nextChapter ? `Chương sau: ${nextChapter.title}` : "Đây là chương cuối cùng"}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Right: Tự động dịch (Manga), LuminaStudio, Font Size, AI Dịch */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Nút [Tự động dịch] toàn chương Manga ngay bên trái Lumina Studio (Ảnh 3) */}
          {isManga && (
            <button
              type="button"
              onClick={() =>
                isAutoTranslatingManga
                  ? handleStopAutoTranslateManga()
                  : handleStartAutoTranslateManga()
              }
              className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all border shadow-sm active:scale-95 cursor-pointer ${
                isAutoTranslatingManga
                  ? "bg-rose-500 border-rose-500 text-white hover:bg-rose-600"
                  : hasAutoTranslatedManga
                  ? "bg-[#E91E8C] border-[#E91E8C] text-white hover:bg-[#C01278]"
                  : isDark
                  ? "bg-[#0F172A] border-[#EC4899]/40 text-[#F472B6] hover:bg-[#E91E8C] hover:text-white"
                  : "bg-white border-pink-300 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white"
              }`}
              title={
                isAutoTranslatingManga
                  ? "Bấm để dừng quá trình tự động dịch"
                  : "Tự động quét, xóa chữ cũ và dịch toàn bộ chương truyện tranh này"
              }
            >
              {isAutoTranslatingManga ? (
                <>
                  <Square size={12} className="fill-current" />
                  <span>
                    Dừng ({autoProgress.done}/{autoProgress.total})
                  </span>
                </>
              ) : (
                <>
                  <Languages size={14} />
                  <span>Tự động dịch</span>
                </>
              )}
            </button>
          )}

          {/* Nút [LuminaStudio] */}
          <button
            onClick={handleOpenLuminaStudio}
            disabled={isScanningStudio}
            className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all border shadow-sm active:scale-95 cursor-pointer ${
              isDark
                ? "bg-gradient-to-r from-pink-500/15 via-purple-500/15 to-pink-500/15 border-[#EC4899]/35 text-[#F472B6] hover:bg-[#EC4899] hover:text-white"
                : "bg-gradient-to-r from-pink-500/10 via-purple-500/10 to-pink-500/10 border-pink-300 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white"
            } disabled:opacity-60 disabled:cursor-not-allowed`}
            title="Quét toàn bộ ảnh trong chương này và mở trong Lumina Studio"
          >
            {isScanningStudio ? (
              <Loader2 size={14} className="animate-spin text-[#E91E8C]" />
            ) : (
              <Sparkles size={14} className="text-[#E91E8C] group-hover:text-white animate-pulse" />
            )}
            <span className="hidden sm:inline">Lumina</span>
            <span>Studio</span>
          </button>

          {/* Font size quick controls + Bảng Tùy chỉnh Trải nghiệm Người Dùng (GĐ 3) */}
          {!isManga && (
            <div className={`hidden lg:flex items-center gap-1 border rounded-xl px-2.5 py-1.5 ${
              isDark ? "bg-[#0F172A] border-[#EC4899]/20" : "bg-[#FDF2F8] border-pink-200"
            }`}>
              <button
                onClick={() => {
                  const s = Math.max(14, readerPrefs.fontSize - 2);
                  handleUpdateReaderPrefs({ ...readerPrefs, fontSize: s });
                }}
                aria-label="Giảm cỡ chữ"
                className={`font-black text-sm transition-colors px-1 hover:text-[#E91E8C] cursor-pointer ${isDark ? "text-[#EC4899]/70" : "text-[#9D5E7B]"}`}
              >
                A−
              </button>
              <span className={`text-[9px] font-bold mx-1 ${isDark ? "text-[#EC4899]/50" : "text-[#C4A0B8]"}`}>{readerPrefs.fontSize}px</span>
              <button
                onClick={() => {
                  const s = Math.min(30, readerPrefs.fontSize + 2);
                  handleUpdateReaderPrefs({ ...readerPrefs, fontSize: s });
                }}
                aria-label="Tăng cỡ chữ"
                className={`font-black text-base transition-colors px-1 hover:text-[#E91E8C] cursor-pointer ${isDark ? "text-[#EC4899]/70" : "text-[#9D5E7B]"}`}
              >
                A+
              </button>
            </div>
          )}

          <ReaderSettingsPopover
            isOpen={isReaderSettingsOpen}
            onToggle={() => setIsReaderSettingsOpen((v) => !v)}
            onClose={() => setIsReaderSettingsOpen(false)}
            isDark={isDark}
            isManga={isManga}
            prefs={readerPrefs}
            onChange={handleUpdateReaderPrefs}
            hasTranslatedManga={hasAutoTranslatedManga}
            onApplyMangaStyle={() => handleStartAutoTranslateManga(autoMangaLang || selectedLang, true)}
          />

          {/* Nút chuyển chế độ Dịch Ngữ cảnh AI (Nhân vật + Từ điển) cho truyện chữ */}
          {!isManga && (
            <button
              type="button"
              onClick={() => setUseAiContext((v) => !v)}
              title="Bật để dịch mượt theo ngữ cảnh nhân vật & Từ điển truyện (Gemini AI)"
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                useAiContext
                  ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-sm"
                  : isDark
                  ? "bg-[#0F172A] text-slate-300 border-[#EC4899]/30 hover:border-[#EC4899]"
                  : "bg-white text-[#6B2D50] border-pink-200 hover:border-[#E91E8C]/50"
              }`}
            >
              <Sparkles size={13} />
              <span>{useAiContext ? "AI Ngữ cảnh: BẬT" : "AI Ngữ cảnh"}</span>
            </button>
          )}

          {/* Language Selector Dropdown */}
          <div className="relative" ref={langDropdownRef}>
            <button
              onClick={() => setIsLangDropdownOpen(prev => !prev)}
              disabled={isTranslating}
              className={`flex items-center justify-between gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl font-bold text-xs border transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer min-w-[125px] shadow-sm ${
                isDark
                  ? "bg-[#0F172A] text-slate-100 border-[#EC4899]/35 hover:border-[#EC4899]"
                  : "bg-white text-[#1A0A14] border-pink-200 hover:border-[#E91E8C]/50"
              }`}
              title="Chọn ngôn ngữ dịch"
            >
              <div className="flex items-center gap-1.5 truncate">
                {isTranslating && (
                  <Loader2 size={13} className="animate-spin text-[#E91E8C] shrink-0" />
                )}
                <span className="truncate">
                  {isTranslating ? 'Đang dịch...' : (SUPPORTED_LANGUAGES.find(l => l.code === selectedLang)?.name || 'Tiếng Việt')}
                </span>
              </div>
              <ChevronDown
                size={14}
                className={`text-[#E91E8C] shrink-0 transition-transform duration-200 ${isLangDropdownOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {/* Dropdown Menu */}
            <AnimatePresence>
              {isLangDropdownOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: 0.15, ease: "easeOut" }}
                  className={`absolute right-0 top-full mt-1.5 w-48 sm:w-52 rounded-xl shadow-2xl border py-1.5 z-[1200] max-h-80 overflow-y-auto ${
                    isDark
                      ? "bg-[#0F172A] border-slate-700/80 text-slate-200"
                      : "bg-white border-pink-100 text-slate-800"
                  }`}
                >
                  {SUPPORTED_LANGUAGES.map((lang) => {
                    const isSelected = selectedLang === lang.code;
                    const cachedCount = isManga ? Object.keys(chapterCacheByLang[lang.code] || {}).length : 0;
                    const hasCachedLang = isManga && lang.code !== 'auto' && cachedCount > 0;
                    return (
                      <button
                        key={lang.code}
                        onClick={() => handleSelectLanguage(lang.code)}
                        className={`w-full text-left px-3.5 py-2 text-xs sm:text-sm transition-colors flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? isDark
                              ? 'bg-[#1E293B] text-[#38BDF8] font-bold'
                              : 'bg-[#C2E7FF]/70 text-[#001D35] font-semibold'
                            : isDark
                              ? 'hover:bg-slate-800/80 hover:text-white font-normal'
                              : 'hover:bg-pink-50/50 hover:text-black font-normal'
                        }`}
                      >
                        <span>{lang.name}</span>
                        <span className="flex items-center gap-1.5">
                          {hasCachedLang && (
                            <span
                              className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${
                                isDark
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                              title={`Đã có sẵn ${cachedCount}/${mangaImages.length} trang trên bộ nhớ đệm`}
                            >
                              0s
                            </span>
                          )}
                          {isSelected && (
                            <span className={`w-1.5 h-1.5 rounded-full ${isDark ? 'bg-[#38BDF8]' : 'bg-[#1967D2]'}`} />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 pt-28 pb-40 px-4 sm:px-6 md:px-10">
        <div
          className="mx-auto transition-all duration-200"
          style={{ maxWidth: `${isManga ? readerPrefs.mangaWidth : readerPrefs.maxWidth}px` }}
        >

          {/* MANGA */}
          {isManga ? (
            <div className="space-y-4 flex flex-col items-center">
              {/* Thanh trạng thái, chọn nhanh ngôn ngữ có sẵn (0s) & chuyển đổi Bản dịch AI / Bản gốc / So sánh */}
              {(hasPublishedManga || hasAutoTranslatedManga || isAutoTranslatingManga || availableCachedLangs.length > 0) && (
                <div className={`w-full space-y-2.5 p-3.5 rounded-2xl border shadow-sm ${
                  isDark ? "bg-[#0F172A] border-[#EC4899]/25" : "bg-[#FDF2F8] border-pink-200"
                }`}>
                  {(hasPublishedManga || hasAutoTranslatedManga || isAutoTranslatingManga) && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-[#E91E8C] uppercase tracking-wider flex items-center gap-1.5">
                        {isAutoTranslatingManga ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Sparkles size={14} />
                        )}
                        {isAutoTranslatingManga
                          ? `Đang tự động dịch: ${autoProgress.done}/${autoProgress.total} trang (${(autoMangaLang || selectedLang).toUpperCase()})`
                          : hasAutoTranslatedManga
                          ? `Đã tự động dịch ${Object.keys(autoTranslatedMap).length}/${mangaImages.length} trang (${(autoMangaLang || selectedLang).toUpperCase()})`
                          : "Bản dịch Lumina Studio AI"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(
                          [
                            { id: 'translated', label: 'Bản dịch AI' },
                            { id: 'original', label: 'Bản gốc' },
                            { id: 'compare', label: 'So sánh Trước/Sau' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setMangaViewMode(m.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                              mangaViewMode === m.id
                                ? 'bg-[#E91E8C] text-white shadow-sm'
                                : isDark
                                ? 'bg-[#1E293B] text-slate-200 border border-slate-700 hover:border-[#EC4899]'
                                : 'bg-white text-[#6B2D50] border border-pink-200 hover:text-[#E91E8C]'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {availableCachedLangs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className={`text-[11px] font-bold uppercase tracking-wider mr-1 ${
                        isDark ? "text-slate-400" : "text-[#9D5E7B]"
                      }`}>
                        Sẵn sàng (0s):
                      </span>
                      {availableCachedLangs.map((langCode) => {
                        const langMeta = SUPPORTED_LANGUAGES.find((l) => l.code === langCode);
                        const label = langMeta ? langMeta.name : langCode.toUpperCase();
                        const count = Object.keys(chapterCacheByLang[langCode] || {}).length;
                        const isActiveLang = mangaViewMode !== "original" && autoMangaLang === langCode;
                        return (
                          <button
                            key={langCode}
                            type="button"
                            onClick={() => handleSelectLanguage(langCode)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                              isActiveLang
                                ? "bg-[#E91E8C] text-white border-[#E91E8C] shadow-sm"
                                : isDark
                                ? "bg-[#1E293B] text-emerald-300 border-emerald-500/30 hover:border-[#EC4899] hover:text-white"
                                : "bg-white text-[#6B2D50] border-pink-200 hover:border-[#E91E8C] hover:text-[#E91E8C]"
                            }`}
                            title={`Chuyển sang ${label} tức thì (${count}/${mangaImages.length} trang đã lưu đệm)`}
                          >
                            {label} ({count}/{mangaImages.length})
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {isAutoTranslatingManga && autoProgress.total > 0 && (
                    <div className="w-full h-1.5 rounded-full bg-pink-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-[#E91E8C] transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.round((autoProgress.done / autoProgress.total) * 100))}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              {mangaImages.length > 0 ? (
                mangaImages.map((img: any, i: number) => {
                  const rawOrig = img.url ? img.url : (img as string);
                  const refParam = (novel as any)?.sourceUrl ? `&ref=${encodeURIComponent((novel as any).sourceUrl)}` : "";
                  const origSrc = rawOrig.startsWith('/') ? rawOrig : `/api/proxy?url=${encodeURIComponent(rawOrig)}${refParam}`;
                  const matchedTrans = autoTranslatedMap[i] || translatedPages.find((p) => p.pageIndex === i)?.finalUrl;
                  const transSrc = matchedTrans
                    ? matchedTrans.startsWith('/') || matchedTrans.startsWith('data:')
                      ? matchedTrans
                      : `/api/proxy?url=${encodeURIComponent(matchedTrans)}${refParam}`
                    : null;
                  const isPageTranslating = translatingPageIndices.includes(i);

                  return (
                    <div key={i} data-manga-page-idx={i} className="w-full relative">
                      {mangaViewMode === 'compare' && transSrc ? (
                        <MangaCompareSlider originalUrl={origSrc} translatedUrl={transSrc} alt={`Trang ${i + 1}`} />
                      ) : (
                        <img
                          src={mangaViewMode === 'translated' && transSrc ? transSrc : origSrc}
                          className="w-full h-auto rounded-lg"
                          loading="lazy"
                          alt={`Trang ${i + 1}`}
                        />
                      )}
                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        <div className="px-3 py-1.5 bg-white/92 backdrop-blur-sm border border-pink-200 rounded-lg text-[10px] font-black text-[#9D5E7B] shadow-sm pointer-events-none flex items-center gap-1.5">
                          {isPageTranslating && <Loader2 size={11} className="animate-spin text-[#E91E8C]" />}
                          <span>
                            Trang {i + 1} / {mangaImages.length}
                            {isPageTranslating
                              ? " · Đang dịch..."
                              : transSrc && mangaViewMode === "translated"
                              ? " · Đã dịch"
                              : ""}
                          </span>
                        </div>
                        {(hasAutoTranslatedManga || hasPublishedManga || isAutoTranslatingManga) && (
                          <button
                            type="button"
                            disabled={isPageTranslating}
                            onClick={() => handleRetranslateSinglePage(i)}
                            title={`Quét & dịch lại riêng Trang ${i + 1}`}
                            aria-label={`Dịch lại Trang ${i + 1}`}
                            className="px-2.5 py-1.5 bg-white/95 hover:bg-[#E91E8C] text-[#9D5E7B] hover:text-white border border-pink-200 hover:border-[#E91E8C] rounded-lg text-[10px] font-black shadow-sm transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCw size={11} className={isPageTranslating ? "animate-spin" : ""} />
                            <span>Dịch lại</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-40 flex flex-col items-center gap-6 text-[#D4A5C1]">
                  <ImageIcon size={56} />
                  <p className="text-[10px] font-black uppercase tracking-[0.5em]">Đang tải hình ảnh...</p>
                </div>
              )}
            </div>
          ) : (
            /* NOVEL */
            <div className="space-y-12">
              <div className="text-center space-y-5 mb-16 pt-4">
                <span className="px-5 py-1.5 bg-[#FDF2F8] text-[#E91E8C] text-[10px] font-black uppercase tracking-widest rounded-full border border-pink-200">
                  Chương {(chapter as any).number}
                </span>
                <h1
                  className={`text-3xl md:text-4xl font-black uppercase italic leading-tight ${
                    effectiveSurfaceDark ? "text-slate-100" : "text-[#1A0A14]"
                  }`}
                >
                  {currentTitle}
                </h1>
                <div className="h-0.5 w-16 bg-[#E91E8C] mx-auto rounded-full shadow-[0_0_12px_rgba(233,30,140,0.4)]" />
              </div>

              {/* Novel content */}
              <div className="novel-content-text px-2 md:px-6">
                {renderKaraokeContent()}
              </div>
            </div>
          )}

          {/* Chapter Navigation */}
          <div className="mt-24 pt-10 border-t border-pink-100 flex items-center justify-between">
            <div>
              {prevChapter ? (
                <Link
                  href={`/read/${novel.id}/${prevChapter.id}`}
                  prefetch={false}
                  className="flex items-center gap-2 px-5 py-3 bg-[#FDF2F8] border border-pink-200 rounded-2xl text-sm font-black text-[#9D5E7B] hover:text-[#E91E8C] hover:border-[#E91E8C]/40 transition-all"
                >
                  <ChevronLeft size={16} /> <span className="truncate max-w-[160px]">{prevChapter.title}</span>
                </Link>
              ) : (
                <span className="text-xs text-[#C4A0B8] font-bold">Chương đầu tiên</span>
              )}
            </div>
            <div>
              {nextChapter ? (
                <Link
                  href={`/read/${novel.id}/${nextChapter.id}`}
                  prefetch={false}
                  className="flex items-center gap-2 px-5 py-3 bg-[#E91E8C] border border-[#E91E8C] rounded-2xl text-sm font-black text-white hover:bg-[#C01278] transition-all shadow-[0_4px_16px_rgba(233,30,140,0.25)]"
                >
                  <span className="truncate max-w-[160px]">{nextChapter.title}</span> <ChevronRight size={16} />
                </Link>
              ) : (
                <span className="text-xs text-[#C4A0B8] font-bold">Chương cuối cùng</span>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Audio Player */}
      {!isManga && (
        <AudioPlayer
          chapterId={chapter.id}
          nextChapterId={nextChapter?.id}
          title={chapter.title}
          content={fullCleanText}
          language={selectedLang}
          isTranslating={isTranslating}
          onEnded={() => nextChapter && triggerAutoNext()}
          onPrev={prevChapter ? () => router.push(`/read/${novel.id}/${prevChapter.id}`) : undefined}
          onNext={nextChapter ? () => router.push(`/read/${novel.id}/${nextChapter.id}`) : undefined}
        />
      )}

      {/* Sidebar */}
      <AnimatePresence>
        {isSidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setIsSidebarOpen(false)}
              className="fixed inset-0 bg-[#1A0A14]/40 backdrop-blur-sm z-[2000]"
            />
            <motion.div
              initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              style={{
                backgroundColor: isDark ? '#0B0D17' : '#FFFFFF',
              }}
              className={`fixed top-0 left-0 bottom-0 w-[380px] border-r border-pink-100 z-[2001] p-8 flex flex-col shadow-[4px_0_40px_rgba(233,30,140,0.10)] ${
                isDark ? "bg-[#0B0D17] border-[#EC4899]/20" : "bg-white border-pink-100"
              }`}
            >
              <div className="flex items-center justify-between mb-8">
                <h3 className="text-[11px] font-black text-[#E91E8C] uppercase tracking-[0.4em] italic">Danh sách chương</h3>
                <button
                  onClick={() => setIsSidebarOpen(false)}
                  className="p-2 bg-[#FDF2F8] rounded-xl text-[#9D5E7B] hover:text-[#E91E8C] hover:bg-[#FCE7F3] border border-pink-100 transition-all text-lg font-black"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {chaptersList.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => router.push(`/read/${novel.id}/${c.id}`)}
                    className={`w-full text-left p-4 rounded-2xl transition-all border ${
                      c.id === chapter.id
                        ? 'bg-[#FDF2F8] border-[#E91E8C]/50 text-[#E91E8C]'
                        : 'bg-white border-transparent text-[#9D5E7B] hover:bg-[#FFF5F9] hover:border-pink-100 hover:text-[#1A0A14]'
                    }`}
                  >
                    <p className="text-[9px] font-black uppercase tracking-widest italic text-[#C4A0B8]">Chương {c.orderIndex}</p>
                    <p className="text-sm font-black mt-0.5">{c.title}</p>
                  </button>
                ))}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Trợ lý AI Đọc truyện */}
      {(chapter.content || (chapter as any).contentTranslated) && (
        <ReaderAICompanion
          chapterId={chapter.id}
          storyTitle={novel.title}
          chapterTitle={chapter.title}
        />
      )}
    </div>
  );
}
