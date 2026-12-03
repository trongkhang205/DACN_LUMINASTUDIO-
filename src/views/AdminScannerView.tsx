"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import {
  Terminal,
  Zap,
  Loader2,
  Globe,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  ExternalLink,
  BookOpen,
  Image as ImageIcon,
  Layers,
} from "lucide-react";
import { toast } from "sonner";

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
  requireApproval: boolean;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  totalChapters: number;
  doneChapters: number;
  skippedChapters: number;
  createdAt: number;
  updatedAt: number;
  logs: CrawlLogEntry[];
  errorMessage?: string;
}

export default function AdminScannerView() {
  const [url, setUrl] = useState("");
  const [customCookie, setCustomCookie] = useState("");
  const [customChapterSelector, setCustomChapterSelector] = useState("");
  const [customContentSelector, setCustomContentSelector] = useState("");
  const [rebuild, setRebuild] = useState(true);
  const [requireApproval, setRequireApproval] = useState(false);
  const [storyType, setStoryType] = useState<0 | 1>(1);
  const [submitting, setSubmitting] = useState(false);

  const [jobs, setJobs] = useState<CrawlJobState[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/scanner/jobs", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const list: CrawlJobState[] = Array.isArray(data.jobs) ? data.jobs : [];
      setJobs(list);

      // Thông báo khi một job hoàn tất
      for (const j of list) {
        if (j.status === "COMPLETED" && !notifiedIdsRef.current.has(j.id)) {
          notifiedIdsRef.current.add(j.id);
        }
      }

      setSelectedJobId((prev) => {
        if (prev && list.some((j) => j.id === prev)) return prev;
        const active = list.find((j) => j.status === "RUNNING" || j.status === "QUEUED");
        return active?.id || list[0]?.id || null;
      });
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    fetchJobs();
    const timer = setInterval(fetchJobs, 2000);
    return () => clearInterval(timer);
  }, [fetchJobs]);

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || jobs[0] || null;
  const activeCount = jobs.filter((j) => j.status === "RUNNING" || j.status === "QUEUED").length;
  const finishedCount = jobs.filter((j) => j.status !== "RUNNING" && j.status !== "QUEUED").length;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [selectedJob?.logs?.length, selectedJob?.id]);

  const handleStartScan = async () => {
    const trimmed = url.trim();
    if (!trimmed) return toast.error("Vui lòng nhập đường dẫn truyện cần cào");

    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/scanner/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: trimmed,
          rebuild,
          customCookie,
          storyType,
          customChapterSelector,
          customContentSelector,
          requireApproval,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể khởi tạo tác vụ cào nền");
      }

      toast.success("Đã đưa vào hàng đợi cào nền! Bạn có thể rời trang hoặc thêm truyện khác ngay.");
      setUrl("");
      if (data.job?.id) {
        setSelectedJobId(data.job.id);
      }
      await fetchJobs();
    } catch (error: any) {
      toast.error(error?.message || "Không thể kết nối máy chủ");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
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
    }
  };

  const handleClearFinished = async () => {
    try {
      const res = await fetch("/api/admin/scanner/jobs?clearFinished=1", { method: "DELETE" });
      if (res.ok) {
        toast.success("Đã dọn các tác vụ hoàn tất khỏi danh sách.");
        await fetchJobs();
      }
    } catch {
      toast.error("Không thể dọn danh sách");
    }
  };

  const statusBadge = (status: CrawlJobState["status"]) => {
    switch (status) {
      case "RUNNING":
        return "bg-pink-50 text-[#E91E8C] border-pink-200";
      case "QUEUED":
        return "bg-amber-50 text-amber-700 border-amber-200";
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
                Background Neural Crawler v5
              </h2>
              <p className="text-[#6B2D50] text-xs font-medium">
                Cào nền song song đa luồng (2 bộ cùng lúc, 4 chương song song/bộ). Thoát trang vẫn chạy bình thường.
              </p>
            </div>
            {activeCount > 0 && (
              <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#FDF2F8] border border-pink-200 text-[#E91E8C] text-[10px] font-black uppercase tracking-widest">
                <Loader2 size={14} className="animate-spin" />
                <span>{activeCount} tác vụ đang hoạt động</span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-6 relative z-10">
            <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-start">
              <div className="relative flex-1 group w-full">
                <Globe
                  className="absolute left-5 top-1/2 -translate-y-1/2 text-pink-300 group-focus-within:text-[#E91E8C] transition-colors"
                  size={20}
                />
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !submitting) handleStartScan();
                  }}
                  placeholder="https://truyenqq.com.vn/... hoặc link truyện chữ"
                  className="w-full bg-[#FDF2F8] border border-pink-200 rounded-[1.5rem] py-4 pl-14 pr-6 text-sm focus:outline-none focus:border-[#E91E8C] focus:bg-white transition-all text-[#1A0A14] placeholder:text-[#9D5E7B]/60"
                />
              </div>

              <button
                type="button"
                onClick={handleStartScan}
                disabled={submitting}
                className="flex items-center justify-center space-x-3 px-8 py-4 rounded-[1.5rem] font-black uppercase tracking-[0.18em] text-[11px] transition-all shadow-[0_4px_16px_rgba(233,30,140,0.3)] whitespace-nowrap bg-[#E91E8C] text-white hover:bg-[#D1167C] active:scale-95 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>Đang xếp hàng...</span>
                  </>
                ) : (
                  <>
                    <Zap size={18} />
                    <span>Thêm vào hàng cào</span>
                  </>
                )}
              </button>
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
                    Ghi đè / Tái nạp chương cũ
                  </span>
                  <span className="block text-[11px] text-[#9D5E7B]">
                    Xóa chương cũ nếu trùng URL rồi cào sạch lại toàn bộ.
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

            <div className="flex flex-col space-y-2">
              <span className="text-[9px] font-black uppercase tracking-[0.3em] text-[#9D5E7B]">
                Loại nội dung
              </span>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setStoryType(0)}
                  className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${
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
                  className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${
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
                      <div className="w-full h-2 rounded-full bg-white border border-pink-100 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 ${
                            job.status === "FAILED"
                              ? "bg-rose-500"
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
              ) : selectedJob?.status === "COMPLETED" ? (
                <div className="flex items-center text-emerald-600">
                  <CheckCircle2 size={13} className="mr-1.5" />
                  <span>DONE</span>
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
