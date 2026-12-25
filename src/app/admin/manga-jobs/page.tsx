"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles, RefreshCw, ExternalLink, CheckCircle2, Clock, AlertCircle, Layers } from "lucide-react";
import { toast } from "sonner";

interface MangaJobRow {
  id: string;
  chapterId: string;
  status: string;
  totalPages: number;
  donePages: number;
  sourceLang: string;
  targetLang: string;
  createdAt: string;
  chapter?: {
    id: string;
    title: string;
    chapterNumber: number;
    story?: { id: string; title: string } | null;
  } | null;
}

interface Stats {
  totalJobs: number;
  completedJobs: number;
  processingJobs: number;
  totalPagesTranslated: number;
  avgLatencyMs: number;
}

export default function AdminMangaJobsPage() {
  const [jobs, setJobs] = useState<MangaJobRow[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/manga-jobs", { cache: "no-store" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.message || `Không thể tải danh sách Job (HTTP ${res.status})`);
        return;
      }
      const data = await res.json();
      setJobs(data.jobs || []);
      setStats(data.stats || null);
    } catch {
      toast.error("Lỗi kết nối khi tải danh sách tiến trình dịch Manga.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();
  }, []);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#1A0A14] flex items-center gap-2">
            <Sparkles className="text-[#E91E8C]" size={24} />
            Quản lý Dịch Manga AI
          </h1>
          <p className="text-sm text-[#9D5E7B] mt-1">
            Theo dõi hàng đợi dịch truyện tranh, tiến độ từng chương và mở trực tiếp trong Lumina Studio.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/studio"
            className="px-4 py-2.5 rounded-xl bg-[#E91E8C] text-white text-xs font-bold uppercase tracking-wider hover:bg-[#C01278] transition-all"
          >
            Mở Studio độc lập
          </Link>
          <button
            type="button"
            onClick={loadJobs}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-pink-200 text-[#9D5E7B] text-xs font-bold hover:text-[#E91E8C] cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Làm mới
          </button>
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-white border border-pink-100 shadow-sm">
            <p className="text-xs font-bold text-[#9D5E7B] uppercase">Tổng số Job</p>
            <p className="text-2xl font-black text-[#1A0A14] mt-1">{stats.totalJobs}</p>
          </div>
          <div className="p-5 rounded-2xl bg-white border border-pink-100 shadow-sm">
            <p className="text-xs font-bold text-[#9D5E7B] uppercase">Đã hoàn thành</p>
            <p className="text-2xl font-black text-emerald-600 mt-1">{stats.completedJobs}</p>
          </div>
          <div className="p-5 rounded-2xl bg-white border border-pink-100 shadow-sm">
            <p className="text-xs font-bold text-[#9D5E7B] uppercase">Tổng trang đã dịch</p>
            <p className="text-2xl font-black text-[#E91E8C] mt-1">{stats.totalPagesTranslated}</p>
          </div>
          <div className="p-5 rounded-2xl bg-white border border-pink-100 shadow-sm">
            <p className="text-xs font-bold text-[#9D5E7B] uppercase">Tốc độ TB / trang</p>
            <p className="text-2xl font-black text-[#1A0A14] mt-1">
              {stats.avgLatencyMs > 0 ? `${(stats.avgLatencyMs / 1000).toFixed(1)}s` : "—"}
            </p>
          </div>
        </div>
      )}

      <div className="bg-white border border-pink-100 rounded-3xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#FDF2F8] text-[#9D5E7B] text-xs uppercase font-bold">
              <tr>
                <th className="px-6 py-4">Truyện / Chương</th>
                <th className="px-6 py-4">Ngôn ngữ</th>
                <th className="px-6 py-4">Tiến độ</th>
                <th className="px-6 py-4">Trạng thái</th>
                <th className="px-6 py-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pink-100">
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-[#9D5E7B]">
                    <Layers className="mx-auto mb-2 opacity-40" size={28} />
                    {loading ? "Đang tải danh sách job..." : "Chưa có tiến trình dịch Manga nào."}
                  </td>
                </tr>
              ) : (
                jobs.map((job) => {
                  const pct = job.totalPages > 0 ? Math.round((job.donePages / job.totalPages) * 100) : 0;
                  return (
                    <tr key={job.id} className="hover:bg-[#FFF5F9]/60">
                      <td className="px-6 py-4">
                        <div className="font-bold text-[#1A0A14]">
                          {job.chapter?.story?.title || (job.chapter ? "Không tìm thấy truyện" : "Không tìm thấy chương")}
                        </div>
                        <div className="text-xs text-[#9D5E7B]">
                          {job.chapter ? `Chương ${job.chapter.chapterNumber}: ${job.chapter.title}` : job.chapterId}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-xs font-bold uppercase text-[#9D5E7B]">
                        {job.sourceLang} → {job.targetLang}
                      </td>
                      <td className="px-6 py-4">
                        <div className="w-36 bg-pink-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-[#E91E8C] h-full" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-[11px] text-[#9D5E7B] font-semibold">
                          {job.donePages}/{job.totalPages} trang ({pct}%)
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        {job.status === "COMPLETED" ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600">
                            <CheckCircle2 size={14} /> Hoàn tất
                          </span>
                        ) : job.status === "FAILED" ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-red-600">
                            <AlertCircle size={14} /> Lỗi
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600">
                            <Clock size={14} /> {job.status}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {job.chapter?.story ? <Link
                          href={`/studio/${job.chapterId}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FDF2F8] text-[#E91E8C] text-xs font-bold hover:bg-[#E91E8C] hover:text-white transition-all"
                        >
                          Mở Studio <ExternalLink size={12} />
                        </Link> : <span className="text-xs">Nguồn không còn khả dụng</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
