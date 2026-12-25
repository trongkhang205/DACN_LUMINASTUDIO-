"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Terminal,
  Zap,
  Loader2,
  Globe,
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  ExternalLink,
  BookOpen,
  Image as ImageIcon,
  Layers,
  Sparkles,
  Search,
  Plus,
} from "lucide-react";
import { toast } from "sonner";

type CrawlEngineMode = "auto" | "mangadex" | "lncrawl" | "html_turbo";

interface MangaDexSearchItem {
  id: string;
  url: string;
  title: string;
  author: string;
  coverUrl: string;
  availableLanguages: string[];
  status: string;
  year?: number | null;
}

interface CrawlLogEntry {
  time: string;
  message: string;
  type: "INFO" | "SUCCESS" | "WARN" | "ERROR" | "AI";
}

interface CrawlJobState {
  id: string;
  url: string;
  title: string;
  storyId: string | null;
  storyType: number;
  crawlEngine?: CrawlEngineMode;
  resolvedEngine?: string;
  requireApproval: boolean;
  status: "QUEUED" | "RUNNING" | "PAUSED" | "PARTIAL" | "COMPLETED" | "FAILED" | "CANCELLED";
  totalChapters: number;
  doneChapters: number;
  skippedChapters: number;
  failedChapters?: number[];
  createdAt: number;
  updatedAt: number;
  logs: CrawlLogEntry[];
  errorMessage?: string;
}

const ENGINE_OPTIONS: Array<{
  id: CrawlEngineMode;
  name: string;
  badge: string;
  desc: string;
}> = [
  {
    id: "auto",
    name: "Tự động thông minh",
    badge: "Auto Smart",
    desc: "Tự chọn MangaDex / lncrawl / HTML Turbo theo từng link.",
  },
  {
    id: "mangadex",
    name: "Kho MangaDex API v5",
    badge: "99.9% Sạch",
    desc: "Tìm theo tên hoặc dán link MangaDex, 0% banner quảng cáo.",
  },
  {
    id: "lncrawl",
    name: "lncrawl Đa nguồn",
    badge: "446+ Sites",
    desc: "Mã nguồn mở chuyên Tiểu thuyết, tự gộp mục lục nhiều trang.",
  },
  {
    id: "html_turbo",
    name: "Web HTML Turbo",
    badge: "curl_cffi + Resume",
    desc: "Động cơ nâng cấp: TLS Chrome, tự giãn nhịp 429 & cào tiếp.",
  },
];

export default function AdminScannerView() {
  const [url, setUrl] = useState("");
  const [crawlEngine, setCrawlEngine] = useState<CrawlEngineMode>("auto");
  const [mangaLang, setMangaLang] = useState<"vi" | "en" | "ja" | "ko" | "all">("vi");
  const [maxChapters, setMaxChapters] = useState("");
  const [customCookie, setCustomCookie] = useState("");
  const [customChapterSelector, setCustomChapterSelector] = useState("");
  const [customContentSelector, setCustomContentSelector] = useState("");
  const [rebuild, setRebuild] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [aiEnrich, setAiEnrich] = useState(true);
  const [filterBanners, setFilterBanners] = useState(true);
  const [storyType, setStoryType] = useState<0 | 1>(1);
  const [submitting, setSubmitting] = useState(false);
  const [mdQuery, setMdQuery] = useState("");
  const [mdSearching, setMdSearching] = useState(false);
  const [mdResults, setMdResults] = useState<MangaDexSearchItem[]>([]);

  const extractUrls = (raw: string) =>
    Array.from(
      new Set(
        (raw.replace(/(https?:\/\/)/gi, " $1").match(/https?:\/\/[^\s,;"'<>()]+/gi) || [])
          .map((u) => u.trim())
          .filter(Boolean)
      )
    );

  const parsedUrls = useMemo(() => extractUrls(url), [url]);

  const [jobs, setJobs] = useState<CrawlJobState[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // ═══ [V18-GĐ3] Smart Backoff Polling (tự dừng khi ẩn tab / rảnh) + In-flight Mutex chống spam Cancel/Clear/Search ═══
  const pollAbortRef = useRef<AbortController | null>(null);
  const pollSeqRef = useRef(0);
  const activeCountRef = useRef(0);
  const submittingRef = useRef(false);
  const clearingRef = useRef(false);
  const cancellingIdsRef = useRef<Set<string>>(new Set());
  const mdSearchAbortRef = useRef<AbortController | null>(null);
  const mdSearchSeqRef = useRef(0);

  const fetchJobs = useCallback(async () => {
    const seq = ++pollSeqRef.current;
    pollAbortRef.current?.abort();
    const ac = new AbortController();
    pollAbortRef.current = ac;
    try {
      const res = await fetch("/api/admin/scanner/jobs", { cache: "no-store", signal: ac.signal });
      if (!res.ok || seq !== pollSeqRef.current) return;
      const data = await res.json();
      if (seq !== pollSeqRef.current) return;
      const list: CrawlJobState[] = Array.isArray(data.jobs) ? data.jobs : [];
      activeCountRef.current = list.filter((j) => j.status === "RUNNING" || j.status === "QUEUED").length;
      setJobs(list);

      setSelectedJobId((prev) => {
        if (prev && list.some((j) => j.id === prev)) return prev;
        const active = list.find((j) => j.status === "RUNNING" || j.status === "QUEUED");
        return active?.id || list[0]?.id || null;
      });
    } catch {
      // ignore abort or transient network errors
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (stopped) return;
      // Khi có job chạy -> 2s/lần; khi không có job chạy -> giãn thành 10s; khi ẩn tab -> tạm nghỉ
      const delay = activeCountRef.current > 0 ? 2000 : 10000;
      timerId = setTimeout(async () => {
        if (stopped) return;
        if (!document.hidden) {
          await fetchJobs();
        }
        scheduleNext();
      }, delay);
    };

    const onVisChange = () => {
      if (!document.hidden && !stopped) {
        void fetchJobs();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    void fetchJobs().then(scheduleNext);

    return () => {
      stopped = true;
      if (timerId) clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisChange);
      pollAbortRef.current?.abort();
      mdSearchAbortRef.current?.abort();
    };
  }, [fetchJobs]);

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || jobs[0] || null;
  const activeCount = jobs.filter((j) => j.status === "RUNNING" || j.status === "QUEUED").length;
  const finishedCount = jobs.filter((j) => j.status !== "RUNNING" && j.status !== "QUEUED").length;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [selectedJob?.logs?.length, selectedJob?.id]);

  const handleSearchMangaDex = async () => {
    const q = mdQuery.trim();
    if (!q) return toast.error("Nhập tên truyện cần tìm trên MangaDex");
    const seq = ++mdSearchSeqRef.current;
    mdSearchAbortRef.current?.abort();
    const ac = new AbortController();
    mdSearchAbortRef.current = ac;
    setMdSearching(true);
    try {
      const res = await fetch(
        `/api/admin/scanner/mangadex-search?q=${encodeURIComponent(q)}&lang=${encodeURIComponent(mangaLang)}&limit=8`,
        { cache: "no-store", signal: ac.signal }
      );
      if (seq !== mdSearchSeqRef.current) return;
      const data = await res.json();
      if (seq !== mdSearchSeqRef.current) return;
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Không thể tìm kiếm MangaDex");
      }
      setMdResults(Array.isArray(data.items) ? data.items : []);
      if (!data.items || data.items.length === 0) {
        toast.info("Không tìm thấy truyện khớp trên MangaDex, thử từ khóa tiếng Anh hoặc Nhật Romaji.");
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== mdSearchSeqRef.current) return;
      toast.error(err?.message || "Lỗi kết nối MangaDex");
    } finally {
      if (seq === mdSearchSeqRef.current) setMdSearching(false);
    }
  };

  const handleAppendMangaDexUrl = (item: MangaDexSearchItem) => {
    setStoryType(1);
    setUrl((prev) => {
      const existing = extractUrls(prev);
      if (existing.includes(item.url)) return prev;
      return prev.trim() ? `${prev.trim()}\n${item.url}` : item.url;
    });
    toast.success(`Đã thêm "${item.title}" vào danh sách cào!`);
  };

  const handleStartScan = async () => {
    if (submittingRef.current) return;
    const lines = extractUrls(url);
    if (lines.length === 0) return toast.error("Vui lòng nhập ít nhất 1 đường dẫn truyện hợp lệ (bắt đầu bằng http:// hoặc https://)");

    submittingRef.current = true;
    const parsedMax = Number(maxChapters);
    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/scanner/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          urls: lines,
          rebuild,
          customCookie,
          storyType: crawlEngine === "mangadex" ? 1 : crawlEngine === "lncrawl" ? 0 : storyType,
          customChapterSelector,
          customContentSelector,
          requireApproval,
          aiEnrich,
          filterBanners,
          crawlEngine,
          mangaLang,
          maxChapters: Number.isFinite(parsedMax) && parsedMax > 0 ? Math.floor(parsedMax) : 0,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể khởi tạo tác vụ cào nền");
      }

      toast.success(data.message || "Đã đưa vào hàng đợi cào đa luồng!");
      setUrl("");
      if (data.job?.id) {
        setSelectedJobId(data.job.id);
      }
      await fetchJobs();
    } catch (error: any) {
      toast.error(error?.message || "Không thể kết nối máy chủ");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    if (cancellingIdsRef.current.has(jobId)) return;
    cancellingIdsRef.current.add(jobId);
    try {
      const res = await fetch(`/api/admin/scanner/jobs?id=${encodeURIComponent(jobId)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.info("Đã gửi yêu cầu dừng/xóa tác vụ.");
        await fetchJobs();
      }
    } catch {
      toast.error("Không thể hủy tác vụ");
    } finally {
      cancellingIdsRef.current.delete(jobId);
    }
  };

  const handleClearFinished = async () => {
    if (clearingRef.current) return;
    clearingRef.current = true;
    try {
      const res = await fetch("/api/admin/scanner/jobs?clearFinished=1", { method: "DELETE" });
      if (res.ok) {
        toast.success("Đã dọn các tác vụ hoàn tất khỏi danh sách.");
        await fetchJobs();
      }
    } catch {
      toast.error("Không thể dọn danh sách");
    } finally {
      clearingRef.current = false;
    }
  };

  const statusBadge = (status: CrawlJobState["status"]) => {
    switch (status) {
      case "RUNNING":
        return "bg-pink-50 text-[#E91E8C] border-pink-200";
      case "QUEUED":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "PAUSED":
        return "bg-sky-50 text-sky-700 border-sky-200";
      case "PARTIAL":
        return "bg-amber-100 text-amber-800 border-amber-300";
      case "COMPLETED":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "CANCELLED":
        return "bg-slate-100 text-slate-600 border-slate-200";
      case "FAILED":
        return "bg-rose-50 text-rose-700 border-rose-200";
    }
  };

  const statusLabel = (status: CrawlJobState["status"]) => {
    switch (status) {
      case "RUNNING":
        return "Đang cào";
      case "QUEUED":
        return "Đang chờ";
      case "PAUSED":
        return "Tạm dừng";
      case "PARTIAL":
        return "Thiếu mục (Partial)";
      case "COMPLETED":
        return "Hoàn tất";
      case "CANCELLED":
        return "Đã hủy";
      case "FAILED":
        return "Thất bại";
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 animate-in fade-in slide-in-from-bottom-6 duration-700">
      {/* Left Columns (Targeted URL, Queue & Logs) */}
      <div className="lg:col-span-2 space-y-8">
        {/* Targeted URL Source */}
        <div className="bg-white p-8 md:p-10 rounded-[2.5rem] border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.06)] space-y-8 relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-10 opacity-5 text-[#E91E8C] pointer-events-none">
            <Globe size={150} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 relative z-10">
            <div className="space-y-1.5">
              <h2 className="text-[10px] font-black uppercase tracking-[0.4em] text-[#E91E8C]">
                Multi-Engine Crawler v17 (Auto · MangaDex API · lncrawl · curl_cffi)
              </h2>
              <p className="text-[#6B2D50] text-xs font-medium">
                Kết hợp 4 động cơ cào thông minh: tự chọn đường tối ưu, hỗ trợ tìm trực tiếp MangaDex API v5, 446+ nguồn tiểu thuyết lncrawl, TLS Chrome curl_cffi &amp; Smart Resume.
              </p>
            </div>
            {activeCount > 0 && (
              <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#FDF2F8] border border-pink-200 text-[#E91E8C] text-[10px] font-black uppercase tracking-widest">
                <Loader2 size={14} className="animate-spin" />
                <span>{activeCount} tác vụ đang hoạt động</span>
              </div>
            )}
          </div>

          {/* 4-Option Multi-Engine Selector */}
          <div className="space-y-2.5 relative z-10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9px] font-black uppercase tracking-[0.3em] text-[#9D5E7B] flex items-center gap-1.5">
                <Sparkles size={12} className="text-[#E91E8C]" />
                Chọn động cơ cào (4 Option)
              </span>
              {(crawlEngine === "mangadex" || crawlEngine === "auto") && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-[#9D5E7B]">Ngôn ngữ MangaDex:</span>
                  <select
                    value={mangaLang}
                    onChange={(e) => setMangaLang(e.target.value as any)}
                    className="bg-[#FDF2F8] border border-pink-200 rounded-lg px-2 py-1 text-[11px] font-bold text-[#6B2D50] focus:outline-none focus:border-[#E91E8C]"
                  >
                    <option value="vi">Tiếng Việt (vi)</option>
                    <option value="en">Tiếng Anh (en)</option>
                    <option value="ja">Tiếng Nhật (ja)</option>
                    <option value="ko">Tiếng Hàn (ko)</option>
                    <option value="all">Tất cả ngôn ngữ</option>
                  </select>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ENGINE_OPTIONS.map((opt) => {
                const active = crawlEngine === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setCrawlEngine(opt.id);
                      if (opt.id === "mangadex") setStoryType(1);
                      if (opt.id === "lncrawl") setStoryType(0);
                    }}
                    className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                      active
                        ? "bg-[#FDF2F8] border-[#E91E8C] shadow-[0_4px_16px_rgba(233,30,140,0.14)]"
                        : "bg-[#FFF5F9]/70 border-pink-100 hover:border-pink-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className={`text-xs font-black ${active ? "text-[#E91E8C]" : "text-[#1A0A14]"}`}>
                        {opt.name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                          active ? "bg-[#E91E8C] text-white" : "bg-white border border-pink-200 text-[#9D5E7B]"
                        }`}
                      >
                        {opt.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6B2D50]/90 leading-snug">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Inline MangaDex Search Panel (when MangaDex or Auto mode is active) */}
          {crawlEngine === "mangadex" && (
            <div className="p-4 rounded-2xl bg-[#FFF5F9] border border-pink-200 space-y-3 relative z-10">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9D5E7B]" />
                  <input
                    type="text"
                    value={mdQuery}
                    onChange={(e) => setMdQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !mdSearching) handleSearchMangaDex();
                    }}
                    placeholder="Tìm tên truyện trực tiếp trên MangaDex (VD: Iruma, One Piece, Solo Leveling)..."
                    className="w-full bg-white border border-pink-200 rounded-xl py-2.5 pl-10 pr-4 text-xs text-[#1A0A14] placeholder:text-[#9D5E7B]/60 focus:outline-none focus:border-[#E91E8C]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSearchMangaDex}
                  disabled={mdSearching}
                  className="px-5 py-2.5 rounded-xl bg-[#E91E8C] text-white text-xs font-black uppercase tracking-wider hover:bg-[#C01278] transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {mdSearching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                  <span>Tìm MangaDex</span>
                </button>
              </div>
              {mdResults.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                  {mdResults.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-pink-100 hover:border-[#E91E8C]/50 transition-all"
                    >
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl.startsWith("http") ? `/api/proxy?url=${encodeURIComponent(item.coverUrl)}` : item.coverUrl}
                          alt={item.title}
                          className="w-11 h-14 object-cover rounded-lg border border-pink-100 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-14 rounded-lg bg-pink-50 flex items-center justify-center text-[#E91E8C] shrink-0">
                          <ImageIcon size={16} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-black text-[#1A0A14] truncate">{item.title}</p>
                        <p className="text-[10px] text-[#9D5E7B] truncate">
                          {item.author} · {item.availableLanguages.slice(0, 4).join(", ") || "N/A"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAppendMangaDexUrl(item)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#FDF2F8] hover:bg-[#E91E8C] text-[#E91E8C] hover:text-white border border-pink-200 text-[10px] font-black transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Plus size={12} />
                        <span>Thêm</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-6 relative z-10">
            <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-start">
              <div className="relative flex-1 group w-full">
                <Globe
                  className="absolute left-4 top-4 text-pink-300 group-focus-within:text-[#E91E8C] transition-colors"
                  size={18}
                />
                <textarea
                  rows={3}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !submitting) handleStartScan();
                  }}
                  placeholder={"Dán 1 hoặc nhiều link truyện (mỗi dòng 1 link, tối đa 20 bộ cùng lúc)...\nhttps://example.com/truyen-1\nhttps://example.com/truyen-2"}
                  className="w-full bg-[#FDF2F8] border border-pink-200 rounded-[1.5rem] py-3.5 pl-12 pr-5 text-sm focus:outline-none focus:border-[#E91E8C] focus:bg-white transition-all text-[#1A0A14] placeholder:text-[#9D5E7B]/60 resize-y"
                />
                {parsedUrls.length > 0 && (
                  <p className="mt-1.5 pl-2 text-[11px] font-bold text-[#E91E8C]">
                    Đã nhận diện {parsedUrls.length} đường dẫn hợp lệ sẵn sàng cào song song (Ctrl+Enter để bắt đầu)
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={handleStartScan}
                disabled={submitting}
                className="flex items-center justify-center space-x-3 px-8 py-4 rounded-[1.5rem] font-black uppercase tracking-[0.18em] text-[11px] transition-all shadow-[0_4px_16px_rgba(233,30,140,0.3)] whitespace-nowrap bg-[#E91E8C] text-white hover:bg-[#D1167C] active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>Đang xếp hàng...</span>
                  </>
                ) : (
                  <>
                    <Zap size={18} />
                    <span>{parsedUrls.length > 1 ? `Cào ${parsedUrls.length} truyện` : "Thêm vào hàng cào"}</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <label className="flex items-start space-x-3 p-3.5 rounded-2xl bg-[#FFF5F9] border border-pink-100 cursor-pointer hover:border-pink-300 transition-colors">
                <input
                  type="checkbox"
                  checked={aiEnrich}
                  onChange={(e) => setAiEnrich(e.target.checked)}
                  className="accent-[#E91E8C] w-4 h-4 mt-0.5 cursor-pointer"
                />
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase font-black text-[#1A0A14] tracking-wider">
                    AI Tự phân loại Thể loại &amp; Tóm tắt
                  </span>
                  <span className="block text-[11px] text-[#9D5E7B]">
                    Gemini tự gắn thể loại chuẩn, tags và viết tóm tắt 3-4 câu hấp dẫn không spoil.
                  </span>
                </div>
              </label>

              <label className="flex items-start space-x-3 p-3.5 rounded-2xl bg-[#FFF5F9] border border-pink-100 cursor-pointer hover:border-pink-300 transition-colors">
                <input
                  type="checkbox"
                  checked={filterBanners}
                  onChange={(e) => setFilterBanners(e.target.checked)}
                  className="accent-[#E91E8C] w-4 h-4 mt-0.5 cursor-pointer"
                />
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase font-black text-[#1A0A14] tracking-wider">
                    Lọc Banner quảng cáo 4 lớp (pHash)
                  </span>
                  <span className="block text-[11px] text-[#9D5E7B]">
                    Tự loại ảnh quảng cáo, banner dẹt, ảnh credit lặp lại giữa các chương.
                  </span>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <label className="flex items-start space-x-3 p-3.5 rounded-2xl bg-[#FFF5F9] border border-pink-100 cursor-pointer hover:border-pink-300 transition-colors">
                <input
                  type="checkbox"
                  checked={rebuild}
                  onChange={(e) => setRebuild(e.target.checked)}
                  className="accent-[#E91E8C] w-4 h-4 mt-0.5 cursor-pointer"
                />
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase font-black text-[#1A0A14] tracking-wider">
                    Ghi đè toàn bộ (Tắt = Smart Resume)
                  </span>
                  <span className="block text-[11px] text-[#9D5E7B]">
                    Tắt để tự động bỏ qua chương đã có và cào tiếp phần còn thiếu; bật để xóa sạch cào lại từ đầu.
                  </span>
                </div>
              </label>

              <label className="flex items-start space-x-3 p-3.5 rounded-2xl bg-[#FFF5F9] border border-pink-100 cursor-pointer hover:border-pink-300 transition-colors">
                <input
                  type="checkbox"
                  checked={requireApproval}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  className="accent-[#E91E8C] w-4 h-4 mt-0.5 cursor-pointer"
                />
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase font-black text-[#1A0A14] tracking-wider">
                    Đưa vào hàng chờ Duyệt truyện
                  </span>
                  <span className="block text-[11px] text-[#9D5E7B]">
                    Truyện cào xong sẽ nằm ở mục Duyệt truyện trước khi công khai.
                  </span>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div className="flex flex-col space-y-2">
                <span className="text-[9px] font-black uppercase tracking-[0.3em] text-[#9D5E7B]">
                  Loại nội dung
                </span>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setStoryType(0)}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all cursor-pointer ${
                      storyType === 0
                        ? "bg-[#E91E8C] border-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]"
                        : "bg-[#FFF5F9] border-pink-100 text-[#6B2D50] hover:border-[#E91E8C]"
                    }`}
                  >
                    <BookOpen size={14} />
                    <span>Tiểu thuyết (Chữ)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoryType(1)}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all cursor-pointer ${
                      storyType === 1
                        ? "bg-[#E91E8C] border-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]"
                        : "bg-[#FFF5F9] border-pink-100 text-[#6B2D50] hover:border-[#E91E8C]"
                    }`}
                  >
                    <ImageIcon size={14} />
                    <span>Truyện tranh (Manga)</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col space-y-1.5">
                <span className="text-[9px] font-black uppercase tracking-[0.3em] text-[#9D5E7B]">
                  Giới hạn số chương (Để trống = Cào hết)
                </span>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={maxChapters}
                  onChange={(e) => setMaxChapters(e.target.value)}
                  placeholder="VD: 20 để test nhanh, hoặc để trống"
                  className="w-full bg-[#FFF5F9] border border-pink-100 rounded-xl py-2.5 px-4 text-xs focus:outline-none focus:border-[#E91E8C] transition-all text-[#1A0A14] placeholder:text-[#9D5E7B]/50"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-col space-y-1.5">
                <span className="text-[9px] font-black uppercase tracking-[0.3em] text-[#9D5E7B]">
                  Cookie vượt rào Cloudflare (Tùy chọn)
                </span>
                <input
                  type="text"
                  value={customCookie}
                  onChange={(e) => setCustomCookie(e.target.value)}
                  placeholder="Dán Cookie trình duyệt nếu trang nguồn trả về 403..."
                  className="w-full bg-[#FFF5F9] border border-pink-100 rounded-xl py-2.5 px-4 text-xs focus:outline-none focus:border-[#E91E8C] transition-all text-[#1A0A14] placeholder:text-[#9D5E7B]/50 font-mono"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col space-y-1.5">
                  <span className="text-[9px] font-black uppercase tracking-[0.3em] text-[#9D5E7B]">
                    Custom Chapter Selector (Tùy chọn)
                  </span>
                  <input
                    type="text"
                    value={customChapterSelector}
                    onChange={(e) => setCustomChapterSelector(e.target.value)}
                    placeholder="VD: .list-chapter a"
                    className="w-full bg-[#FFF5F9] border border-pink-100 rounded-xl py-2.5 px-4 text-xs focus:outline-none focus:border-[#E91E8C] transition-all text-[#1A0A14] placeholder:text-[#9D5E7B]/50 font-mono"
                  />
                </div>
                <div className="flex flex-col space-y-1.5">
                  <span className="text-[9px] font-black uppercase tracking-[0.3em] text-[#9D5E7B]">
                    {storyType === 0
                      ? "Custom Text Selector (Tùy chọn)"
                      : "Custom Image Selector (Tùy chọn)"}
                  </span>
                  <input
                    type="text"
                    value={customContentSelector}
                    onChange={(e) => setCustomContentSelector(e.target.value)}
                    placeholder={
                      storyType === 0 ? "VD: #chapter-content" : "VD: .page-chapter img"
                    }
                    className="w-full bg-[#FFF5F9] border border-pink-100 rounded-xl py-2.5 px-4 text-xs focus:outline-none focus:border-[#E91E8C] transition-all text-[#1A0A14] placeholder:text-[#9D5E7B]/50 font-mono"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Active & Recent Background Crawl Queue */}
        <div className="bg-white p-8 rounded-[2.5rem] border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.06)] space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Layers size={18} className="text-[#E91E8C]" />
              <h3 className="text-xs font-black uppercase tracking-[0.25em] text-[#1A0A14]">
                Hàng đợi cào nền ({jobs.length})
              </h3>
            </div>
            {finishedCount > 0 && (
              <button
                type="button"
                onClick={handleClearFinished}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider text-[#9D5E7B] bg-[#FFF5F9] border border-pink-100 hover:text-[#E91E8C] hover:border-pink-300 transition-colors"
              >
                <Trash2 size={13} />
                <span>Dọn mục đã xong</span>
              </button>
            )}
          </div>

          {jobs.length === 0 ? (
            <div className="py-10 text-center rounded-2xl border border-dashed border-pink-200 bg-[#FFF5F9]/60">
              <p className="text-xs font-bold text-[#9D5E7B]">
                Chưa có tác vụ cào nền nào. Dán link ở trên để bắt đầu — bạn có thể thêm nhiều bộ liên tiếp!
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => {
                const processed = job.doneChapters + job.skippedChapters;
                const pct =
                  job.totalChapters > 0
                    ? Math.min(100, Math.round((processed / job.totalChapters) * 100))
                    : job.status === "COMPLETED"
                    ? 100
                    : 0;
                const isSelected = selectedJob?.id === job.id;

                return (
                  <div
                    key={job.id}
                    onClick={() => setSelectedJobId(job.id)}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-[#FDF2F8] border-[#E91E8C]/50 shadow-sm"
                        : "bg-[#FFF5F9]/60 border-pink-100 hover:border-pink-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${statusBadge(
                              job.status
                            )}`}
                          >
                            {statusLabel(job.status)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-pink-100 text-[#6B2D50]">
                            {job.storyType === 1 ? "Truyện tranh" : "Tiểu thuyết"}
                          </span>
                          {job.resolvedEngine && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-50 border border-pink-200 text-[#E91E8C]">
                              {job.resolvedEngine}
                            </span>
                          )}
                          {job.requireApproval && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 border border-amber-200 text-amber-700">
                              Chờ duyệt
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-black text-[#1A0A14] truncate">{job.title}</p>
                        <p className="text-[11px] text-[#9D5E7B] truncate font-mono">{job.url}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {job.status === "PARTIAL" && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                const r = await fetch("/api/admin/scanner/jobs", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    url: job.url,
                                    storyType: job.storyType,
                                    crawlEngine: job.crawlEngine || "auto",
                                    requireApproval: job.requireApproval,
                                    rebuild: false,
                                  }),
                                });
                                if (r.ok) {
                                  toast.success("Đã xếp hàng thử lại các chương còn thiếu!");
                                  await fetchJobs();
                                } else {
                                  toast.error("Không thể xếp hàng thử lại lúc này.");
                                }
                              } catch {
                                toast.error("Lỗi kết nối khi thử lại mục thiếu.");
                              }
                            }}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-600 text-white text-[10px] font-black uppercase tracking-wider hover:bg-amber-700 transition-colors"
                          >
                            <span>Thử lại mục thiếu</span>
                          </button>
                        )}
                        {job.storyId && job.status === "COMPLETED" && (
                          <Link
                            href={job.requireApproval ? "/admin/discovery" : `/novel/${job.storyId}`}
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#E91E8C] text-white text-[10px] font-black uppercase tracking-wider hover:bg-[#D1167C] transition-colors"
                          >
                            <span>{job.requireApproval ? "Duyệt ngay" : "Mở truyện"}</span>
                            <ExternalLink size={12} />
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCancelJob(job.id);
                          }}
                          title={job.status === "RUNNING" || job.status === "QUEUED" ? "Dừng cào" : "Xóa khỏi danh sách"}
                          className="p-2 rounded-xl text-[#9D5E7B] hover:text-rose-600 hover:bg-rose-50 transition-colors"
                        >
                          {job.status === "RUNNING" || job.status === "QUEUED" ? (
                            <XCircle size={16} />
                          ) : (
                            <Trash2 size={16} />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#6B2D50]">
                        <span>
                          {job.totalChapters > 0
                            ? `${job.doneChapters} xong${
                                job.skippedChapters > 0 ? ` · ${job.skippedChapters} bỏ qua` : ""
                              } / ${job.totalChapters} chương`
                            : job.status === "QUEUED"
                            ? "Đang chờ lượt trong hàng đợi..."
                            : "Đang phân tích trang nguồn..."}
                        </span>
                        <span className="font-mono text-[#E91E8C]">{pct}%</span>
                      </div>
                      {Array.isArray(job.failedChapters) && job.failedChapters.length > 0 && (
                        <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                          Thiếu/lỗi chương: {job.failedChapters.join(", ")}
                        </div>
                      )}
                      <div className="w-full h-2 rounded-full bg-white border border-pink-100 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 ${
                            job.status === "FAILED"
                              ? "bg-rose-500"
                              : job.status === "PARTIAL"
                              ? "bg-amber-500"
                              : job.status === "COMPLETED"
                              ? "bg-emerald-500"
                              : "bg-[#E91E8C]"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Terminal Signal Output */}
        <div
          className="rounded-[2.5rem] border overflow-hidden shadow-[0_8px_40px_rgba(233,30,140,0.06)] flex flex-col h-[420px]"
          style={{ backgroundColor: "var(--bg-input)", borderColor: "var(--border-default)" }}
        >
          <div className="px-8 py-5 border-b border-pink-100 flex items-center justify-between bg-[#FFF5F9]">
            <div className="flex items-center space-x-4 min-w-0">
              <Terminal className="text-[#E91E8C] shrink-0" size={18} />
              <h3 className="text-[10px] font-black uppercase tracking-[0.35em] text-[#1A0A14] truncate">
                Nhật ký cào nền{selectedJob ? ` — ${selectedJob.title}` : ""}
              </h3>
            </div>
            <div className="flex items-center space-x-2 text-[9px] font-black text-[#9D5E7B] shrink-0">
              {selectedJob?.status === "RUNNING" ? (
                <div className="flex items-center text-[#E91E8C]">
                  <span className="w-2 h-2 bg-[#E91E8C] rounded-full animate-pulse mr-2 shadow-[0_0_10px_#E91E8C]" />
                  <span>RUNNING</span>
                </div>
              ) : selectedJob?.status === "PARTIAL" ? (
                <div className="flex items-center text-amber-700">
                  <AlertCircle size={13} className="mr-1.5" />
                  <span>PARTIAL ({selectedJob.doneChapters}/{selectedJob.totalChapters})</span>
                </div>
              ) : selectedJob?.status === "COMPLETED" ? (
                <div className="flex items-center text-emerald-600">
                  <CheckCircle2 size={13} className="mr-1.5" />
                  <span>DONE</span>
                </div>
              ) : selectedJob?.status === "FAILED" ? (
                <div className="flex items-center text-rose-600">
                  <XCircle size={13} className="mr-1.5" />
                  <span>FAILED</span>
                </div>
              ) : (
                <div className="flex items-center text-[#9D5E7B]">
                  <Clock size={13} className="mr-1.5" />
                  <span>IDLE</span>
                </div>
              )}
            </div>
          </div>

          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-6 md:p-8 font-mono text-xs space-y-3 scrollbar-thin scrollbar-thumb-pink-200"
          >
            {!selectedJob || selectedJob.logs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center space-y-3 opacity-60 text-[#9D5E7B]">
                <Terminal size={40} />
                <p className="text-[10px] font-black uppercase tracking-widest">
                  Chọn một tác vụ ở hàng đợi để xem nhật ký chi tiết
                </p>
              </div>
            ) : (
              selectedJob.logs.map((log, idx) => (
                <div key={`${selectedJob.id}-${idx}`} className="flex space-x-4">
                  <span className="text-[#9D5E7B] shrink-0 font-bold">{log.time}</span>
                  <span
                    className={`shrink-0 font-black uppercase px-2.5 py-0.5 rounded text-[10px] h-fit ${
                      log.type === "SUCCESS"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : log.type === "ERROR"
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : log.type === "WARN"
                        ? "bg-amber-50 text-amber-700 border border-amber-200"
                        : log.type === "AI"
                        ? "bg-purple-50 text-purple-700 border border-purple-200"
                        : "bg-pink-50 text-[#E91E8C] border border-pink-100"
                    }`}
                  >
                    [{log.type}]
                  </span>
                  <span
                    className={`flex-1 leading-relaxed ${
                      log.type === "ERROR"
                        ? "text-rose-700 font-semibold"
                        : log.type === "SUCCESS"
                        ? "text-emerald-700 font-semibold"
                        : "text-[#6B2D50]"
                    }`}
                  >
                    {log.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Scraper Matrix Handbook */}
      <div className="space-y-8">
        <div className="bg-white p-8 rounded-[2.5rem] border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.06)] space-y-6 flex flex-col">
          <div className="space-y-1.5">
            <h2 className="text-[10px] font-black uppercase tracking-[0.4em] text-[#E91E8C]">
              Hướng dẫn cào truyện v5
            </h2>
            <p className="text-[#6B2D50] text-xs font-medium leading-relaxed">
              Mọi tác vụ chạy ngầm trên máy chủ: bạn có thể chuyển sang trang khác hoặc thêm bộ truyện tiếp theo ngay lập tức.
            </p>
          </div>

          <div className="border-t border-pink-100" />

          <div className="space-y-5">
            <div className="space-y-2">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-[#1A0A14] flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#E91E8C]" />
                1. Tăng tốc & lọc sạch quảng cáo
              </h3>
              <p className="text-[#6B2D50] text-xs leading-relaxed">
                Hệ thống tải song song 4 chương cùng lúc (nhanh gấp 5–7 lần bản cũ) và tự động loại bỏ các banner quảng cáo lặp lại giữa nhiều chương.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-[#1A0A14] flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#E91E8C]" />
                2. Vượt rào Cloudflare bằng Cookie
              </h3>
              <ol className="list-decimal list-inside text-[#6B2D50] text-xs space-y-1.5">
                <li>Mở trang nguồn trên trình duyệt và vượt xác minh (nếu có).</li>
                <li>Nhấn F12 → tab Network → tải lại trang (F5).</li>
                <li>Copy giá trị trường Cookie (có <span className="font-mono text-[#1A0A14]">cf_clearance</span>) rồi dán vào ô Cookie bên trái.</li>
              </ol>
            </div>

            <div className="space-y-2 p-4 rounded-2xl border bg-[#FFF5F9] border-pink-200">
              <h4 className="text-[10px] font-black uppercase text-[#E91E8C] tracking-widest flex items-center gap-1.5">
                <ShieldAlert size={13} />
                Phân biệt Scanner AI & Nhập truyện
              </h4>
              <p className="text-[#6B2D50] text-xs leading-relaxed">
                Dùng <strong>Scanner AI</strong> khi cần cào trọn bộ hàng trăm chương (chạy nền, siêu nhanh). Dùng <strong>Nhập truyện</strong> khi chỉ cần nạp nhanh 1–20 chương đầu kèm tóm tắt SEO tự động bằng Gemini.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
