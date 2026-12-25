"use client";

import { useEffect, useState } from 'react';
import { Novel } from '@/models/types';
import { Search, Plus, Edit2, Trash2, EyeOff, LayoutGrid, List as ListIcon, Loader2, CheckCircle, ShieldAlert, Zap, RefreshCw, Languages, Square } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';

interface PreTranslateJobItem {
  id: string;
  storyId: string;
  storyTitle: string;
  targetLang: string;
  status: "RUNNING" | "COMPLETED" | "CANCELLED" | "FAILED";
  totalChapters: number;
  doneChapters: number;
  totalPages: number;
  donePages: number;
  cachedPages: number;
  cdnSaves?: number;
  failedPages: number;
  currentChapterTitle: string;
  logs: Array<{ time: string; msg: string; type: string }>;
}

const PRETRANSLATE_SCOPE_OPTIONS = [
  { value: 3, label: "3 chương đầu (Demo nhanh)" },
  { value: 10, label: "10 chương đầu" },
  { value: 0, label: "Tất cả chương" },
];

interface AdminNovelListViewProps {
  initialNovels: Novel[];
}

const PRETRANSLATE_LANG_OPTIONS = [
  { code: "vi", label: "Tiếng Việt (0ms)" },
  { code: "all", label: "⚡ Cả 10 ngôn ngữ (0ms toàn diện)" },
  { code: "en", label: "Tiếng Anh (EN)" },
  { code: "ja", label: "Tiếng Nhật (JA)" },
  { code: "ko", label: "Tiếng Hàn (KO)" },
  { code: "zh-CN", label: "Tiếng Trung (ZH)" },
  { code: "th", label: "Tiếng Thái (TH)" },
  { code: "fr", label: "Tiếng Pháp (FR)" },
  { code: "de", label: "Tiếng Đức (DE)" },
  { code: "es", label: "Tiếng Tây Ban Nha (ES)" },
  { code: "ru", label: "Tiếng Nga (RU)" },
];

export default function AdminNovelListView({ initialNovels }: AdminNovelListViewProps) {
  const [novels, setNovels] = useState(initialNovels);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setNovels(initialNovels);
  }, [initialNovels]);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [preJobs, setPreJobs] = useState<PreTranslateJobItem[]>([]);
  const [preTargetLang, setPreTargetLang] = useState<string>("vi");
  const [preMaxChapters, setPreMaxChapters] = useState<number>(3);

  // [V21-MangaPreTranslate] Theo dõi tiến độ dịch sẵn truyện tranh 0ms chạy nền
  useEffect(() => {
    let active = true;
    const loadJobs = async () => {
      try {
        const r = await fetch('/api/admin/manga-pretranslate');
        if (!r.ok || !active) return;
        const data = await r.json();
        if (Array.isArray(data?.jobs)) {
          setPreJobs(data.jobs);
        }
      } catch {}
    };
    void loadJobs();
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const handlePreTranslateManga = async (novel: Novel) => {
    try {
      const res = await fetch('/api/admin/manga-pretranslate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId: novel.id,
          targetLang: preTargetLang,
          maxChapters: preMaxChapters,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Không thể khởi chạy dịch sẵn');
      }
      if (data.job) {
        setPreJobs((prev) => [data.job, ...prev.filter((j) => j.id !== data.job.id)]);
      }
      const langLabel =
        PRETRANSLATE_LANG_OPTIONS.find((o) => o.code === preTargetLang)?.label || preTargetLang.toUpperCase();
      const scopeLabel = preMaxChapters > 0 ? `${preMaxChapters} chương đầu` : "toàn bộ chương";
      toast.success(`Đã bật dịch sẵn Turbo [${langLabel} · ${scopeLabel}] cho "${novel.title}"!`);
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khởi chạy dịch sẵn truyện tranh');
    }
  };

  const handleCancelPreTranslate = async (jobId: string) => {
    try {
      await fetch(`/api/admin/manga-pretranslate?jobId=${encodeURIComponent(jobId)}`, { method: 'DELETE' });
      setPreJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, status: 'CANCELLED' } : j)));
      toast.info('Đã dừng tiến trình dịch sẵn.');
    } catch {}
  };

  const handleDelete = async (id: string) => {
    if (isLoading) return;
    if (!confirm('Xác nhận xóa truyện này khỏi hệ thống Nebula?')) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/novels/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNovels((prev) => prev.filter(n => n.id !== id));
        toast.success("Hệ thống đã loại bỏ thực thể thành công");
      } else {
        const errorData = await res.json().catch(() => ({}));
        toast.error(`Không thể xóa truyện: ${errorData.message || res.statusText}`);
      }
    } catch (error) {
       toast.error("Lỗi khi kết nối Nebula Core");
    } finally {
       setIsLoading(false);
    }
  };

  const handleSetApproval = async (id: string, nextApproved: boolean) => {
    if (isLoading) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/novels/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isApproved: nextApproved })
      });
      
      if (res.ok) {
        setNovels((prev) => prev.map(n => n.id === id ? { ...n, isApproved: nextApproved } : n));
        toast.success(
          nextApproved
            ? "Tác phẩm đã được phê duyệt hiển thị công khai!"
            : "Đã ẩn tác phẩm khỏi kệ công khai (giữ nguyên dữ liệu & lịch sử).",
          { icon: nextApproved ? <Zap size={16} /> : <EyeOff size={16} /> }
        );
      } else {
        const errorData = await res.json();
        toast.error(`Lỗi cập nhật hiển thị: ${errorData.message || res.statusText}`);
      }
    } catch (error: any) {
       toast.error("Không thể kết nối với trung tâm điều phối: " + error.message);
    } finally {
       setIsLoading(false);
    }
  };

  const handleApprove = (id: string) => handleSetApproval(id, true);

  const handleSync = async (novel: Novel) => {
    if (!novel.sourceUrl) {
       toast.error("Truyện này không có tọa độ nguồn để đồng bộ!");
       return;
    }
    
    setIsLoading(true);
    setSyncStatus(`Đang đồng bộ: ${novel.title}...`);
    
    try {
      const response = await fetch('/api/admin/scanner/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: novel.sourceUrl,
          rebuild: false,
          storyType: (novel as any).type ?? 0,
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể khởi tạo tác vụ đồng bộ");
      }

      toast.success(`Đã đưa "${novel.title}" vào hàng đợi cào nền!`, {
        icon: <RefreshCw size={16} />,
        action: {
          label: "Theo dõi tiến độ",
          onClick: () => { window.location.href = "/admin/scanner"; }
        }
      });
    } catch (error: any) {
       toast.error(error?.message || "Quá trình đồng bộ hóa bị gián đoạn");
    } finally {
       setIsLoading(false);
       setSyncStatus(null);
    }
  };

  const filteredNovels = novels.filter(n => n.title.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <div className="space-y-12 animate-in fade-in slide-in-from-bottom-5 duration-700">
      
      {/* Search & Control Radar — [V22] Chia 2 hàng thoáng rộng, không ép nhỏ ô tìm kiếm */}
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-pink-100 flex flex-col gap-4 shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
         <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
           <div className="relative flex-1 group">
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-pink-300 group-focus-within:text-[#E91E8C] transition-colors" size={20} />
              <input 
                type="text" 
                placeholder="Quét mã thực thể / Tìm kiếm tên truyện..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-14 pr-5 py-3.5 bg-[#FDF2F8] border border-pink-200 rounded-2xl focus:outline-none focus:border-[#E91E8C] focus:bg-white transition-all text-sm font-medium text-[#1A0A14] placeholder:text-pink-300"
              />
           </div>

           <Link href="/admin/novels/new" className="inline-flex items-center justify-center space-x-2.5 px-7 py-3.5 bg-[#E91E8C] text-white rounded-2xl font-black uppercase tracking-widest text-[11px] shadow-[0_4px_16px_rgba(233,30,140,0.3)] hover:scale-[1.02] active:scale-95 transition-all shrink-0">
               <Plus size={18} />
               <span>Khởi tạo truyện mới</span>
           </Link>
         </div>

         <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-pink-100/80">
            <div className="flex flex-wrap items-center gap-2 bg-[#FFF5F9] px-3.5 py-2 rounded-xl border border-pink-200">
                <Languages size={15} className="text-[#E91E8C] shrink-0" />
                <span className="text-[11px] font-bold text-[#9D5E7B] hidden sm:inline">Dịch sẵn 0ms:</span>
                <select
                  aria-label="Chọn ngôn ngữ dịch sẵn truyện tranh"
                  value={preTargetLang}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPreTargetLang(next);
                    if (next === "all" && preMaxChapters === 0) {
                      setPreMaxChapters(3);
                    }
                  }}
                  className="bg-transparent text-xs font-extrabold text-[#1A0A14] focus:outline-none cursor-pointer"
                >
                  {PRETRANSLATE_LANG_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="w-px h-4 bg-pink-200" />
                <select
                  aria-label="Chọn số chương dịch sẵn"
                  value={preMaxChapters}
                  onChange={(e) => setPreMaxChapters(Number(e.target.value))}
                  className="bg-transparent text-xs font-bold text-[#7A4B63] focus:outline-none cursor-pointer"
                >
                  {PRETRANSLATE_SCOPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
            </div>

            <div className="flex bg-[#FFF5F9] p-1 rounded-xl border border-pink-100 shadow-sm ml-auto">
                <button type="button" aria-label="Xem dạng lưới" title="Xem dạng lưới" onClick={() => setViewMode('grid')} className={`p-2.5 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]' : 'text-[#9D5E7B] hover:text-[#E91E8C]'}`}><LayoutGrid size={17} /></button>
                <button type="button" aria-label="Xem dạng danh sách" title="Xem dạng danh sách" onClick={() => setViewMode('list')} className={`p-2.5 rounded-lg transition-all ${viewMode === 'list' ? 'bg-[#E91E8C] text-white shadow-[0_4px_16px_rgba(233,30,140,0.3)]' : 'text-[#9D5E7B] hover:text-[#E91E8C]'}`}><ListIcon size={17} /></button>
            </div>
         </div>
      </div>

      {/* [V21-MangaPreTranslate] Thanh tiến độ dịch sẵn truyện tranh 0ms */}
      {preJobs.filter((j) => j.status === "RUNNING").map((job) => {
        const pct = job.totalPages > 0 ? Math.min(100, Math.round((job.donePages / job.totalPages) * 100)) : 0;
        const lastLog = job.logs?.[job.logs.length - 1]?.msg || "";
        return (
          <div
            key={job.id}
            className="bg-white p-6 rounded-[2rem] border border-pink-200 shadow-[0_8px_30px_rgba(233,30,140,0.08)] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#E91E8C] text-white flex items-center justify-center shrink-0">
                  <Loader2 size={18} className="animate-spin" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-black text-[#1A0A14] uppercase tracking-wider truncate">
                    Đang dịch sẵn 0ms ({job.targetLang.toUpperCase()}): {job.storyTitle}
                  </p>
                  <p className="text-[11px] font-semibold text-[#7A4B63] truncate">
                    {job.currentChapterTitle || `Chương ${job.doneChapters}/${job.totalChapters}`} · {job.donePages}/{job.totalPages} lượt trang ({pct}%)
                    {job.cachedPages > 0 ? ` · Tái dùng ${job.cachedPages} cache` : ""}
                    {(job.cdnSaves || 0) > 0 ? ` · Tiết kiệm ${job.cdnSaves} lượt tải CDN` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCancelPreTranslate(job.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200 text-xs font-extrabold cursor-pointer"
              >
                <Square size={12} fill="currentColor" />
                Dừng
              </button>
            </div>
            <div className="w-full h-2 rounded-full bg-pink-100 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#E91E8C] to-[#F472B6] transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
            {lastLog && <p className="text-[11px] text-[#9D5E7B] truncate">{lastLog}</p>}
          </div>
        );
      })}

      {/* Novel Data Matrix */}
      {viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
           {filteredNovels.map((n) => (
             <div key={n.id} className="group relative bg-[#FDF2F8] border border-pink-100 rounded-[2.5rem] overflow-hidden hover:border-[#E91E8C]/30 transition-all duration-500 shadow-sm hover:shadow-[0_8px_30px_rgba(233,30,140,0.12)]">
                <div className="aspect-[10/14] overflow-hidden relative">
                   <img src={n.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(n.coverImage)}` : (n.coverImage || '/covers/default.png')} alt={n.title} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 opacity-90 group-hover:opacity-100" />
                   <div className="absolute inset-0 bg-gradient-to-t from-[#1A0A14]/80 via-[#1A0A14]/20 to-transparent" />
                   
                   <div className="absolute top-4 right-4 flex flex-col space-y-2 translate-x-12 group-hover:translate-x-0 opacity-0 group-hover:opacity-100 transition-all duration-500 z-20">
                      <button type="button" onClick={() => handleSync(n)} aria-label={`Đồng bộ ${n.title}`} title="Đồng bộ nội dung mới" className="p-3 bg-white/20 backdrop-blur-md rounded-xl text-white hover:bg-[#E91E8C] transition-all border border-white/20"><RefreshCw size={16} /></button>
                      <Link href={`/admin/novels/${n.id}/edit`} aria-label={`Chỉnh sửa ${n.title}`} title="Chỉnh sửa" className="p-3 bg-white/20 backdrop-blur-md rounded-xl text-white hover:bg-sky-500 transition-all border border-white/20"><Edit2 size={16} /></Link>
                      <button type="button" onClick={() => handleDelete(n.id)} aria-label={`Xóa ${n.title}`} title="Xóa truyện" className="p-3 bg-white/20 backdrop-blur-md rounded-xl text-white hover:bg-rose-500 transition-all border border-white/20"><Trash2 size={16} /></button>
                   </div>

                   {!n.isApproved && (
                      <div className="absolute inset-0 bg-[#FFF5F9]/80 backdrop-blur-[4px] flex items-center justify-center p-6 text-center z-10">
                         <div className="space-y-4">
                            <ShieldAlert className="mx-auto text-[#E91E8C]" size={32} />
                            <p className="text-[10px] font-black text-[#1A0A14] uppercase tracking-widest leading-loose">Chờ điều phối</p>
                            <button 
                              onClick={() => handleApprove(n.id)}
                              className="px-6 py-3 bg-[#E91E8C] text-white rounded-xl text-[9px] font-black uppercase tracking-widest shadow-[0_4px_16px_rgba(233,30,140,0.3)] hover:scale-105 transition-all"
                            >
                               Phê duyệt
                            </button>
                         </div>
                      </div>
                   )}

                   <div className="absolute bottom-6 left-6 right-6">
                      <p className="text-[9px] font-black text-pink-200 uppercase tracking-widest mb-1 italic">Source: External</p>
                      <h3 className="text-lg font-black text-white uppercase italic tracking-tight truncate leading-tight mb-3 drop-shadow-md">{n.title}</h3>
                      <div className="flex flex-wrap gap-2">
                          {(n as any).category ? (n as any).category.split(', ').slice(0, 3).map((cat: string) => (
                             <span key={cat} className="text-[7px] font-bold bg-[#E91E8C]/90 text-white border border-pink-300/50 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                {cat}
                             </span>
                          )) : (
                             <span className="text-[7px] font-bold bg-white/20 text-white border border-white/30 px-2 py-0.5 rounded-full uppercase tracking-tighter italic">
                                Chưa phân loại
                             </span>
                          )}
                       </div>
                   </div>
                </div>
                
                <div className="p-6 flex items-center justify-between border-t border-pink-100 bg-[#FFF5F9]">
                   <div className="flex items-center space-x-4">
                      <div className="flex flex-col">
                         <span className="text-[8px] font-black text-[#9D5E7B] uppercase tracking-widest">Chapters</span>
                         <span className="text-sm font-black text-[#1A0A14]">{n.chapterCount || 0}</span>
                      </div>
                      <div className="w-px h-6 bg-pink-200" />
                      <div className="flex flex-col">
                         <span className="text-[8px] font-black text-[#9D5E7B] uppercase tracking-widest">Status</span>
                         <span className={`text-[10px] font-black uppercase ${n.isApproved ? 'text-emerald-500' : 'text-[#6B2D50]'}`}>
                            {n.isApproved ? 'Active' : 'Pending'}
                         </span>
                      </div>
                   </div>
                   <div className="flex items-center gap-2">
                      {n.isApproved && (
                        <button
                          type="button"
                          onClick={() => handleSetApproval(n.id, false)}
                          data-testid={`admin-hide-novel-${n.id}`}
                          title="Ẩn khỏi danh mục công khai (có thể phê duyệt khôi phục bất kỳ lúc nào)"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-500 text-amber-700 hover:text-white border border-amber-200 text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
                        >
                          <EyeOff size={12} />
                          <span>Ẩn</span>
                        </button>
                      )}
                      {(n as any).type === 1 && (
                        <button
                          type="button"
                          onClick={() => handlePreTranslateManga(n)}
                          disabled={preJobs.some((j) => j.storyId === n.id && j.status === "RUNNING")}
                          title="Dịch sẵn toàn bộ chương sang Tiếng Việt để độc giả mở ra 0ms"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pink-50 hover:bg-[#E91E8C] text-[#E91E8C] hover:text-white border border-pink-200 text-[10px] font-black uppercase tracking-wider transition-all disabled:opacity-50 cursor-pointer"
                        >
                          <Languages size={12} />
                          <span>
                            {preJobs.some((j) => j.storyId === n.id && j.status === "RUNNING")
                              ? "Đang dịch..."
                              : preTargetLang === "all"
                              ? "Dịch sẵn 10 NN"
                              : `Dịch sẵn ${preTargetLang.toUpperCase()}`}
                          </span>
                        </button>
                      )}
                      {n.isApproved && <CheckCircle size={16} className="text-emerald-500" />}
                   </div>
                </div>
             </div>
           ))}
        </div>
      ) : (
        <div className="bg-white rounded-[2.5rem] border border-pink-100 overflow-hidden shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
           <table className="w-full text-left">
              <thead>
                 <tr className="border-b border-pink-100 bg-[#FFF5F9]">
                    <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest">Truyện</th>
                    <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest">Trạng thái</th>
                    <th className="px-8 py-6 text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest text-right">Thao tác</th>
                 </tr>
              </thead>
              <tbody>
                 {filteredNovels.map((n) => (
                   <tr key={n.id} className="border-b border-pink-50 hover:bg-[#FDF2F8] transition-colors group">
                      <td className="px-8 py-6">
                         <div className="flex items-center space-x-4">
                            <div className="w-12 h-16 rounded-lg overflow-hidden border border-pink-200 shrink-0 shadow-sm relative">
                               <img src={n.coverImage?.startsWith('http') ? `/api/proxy?url=${encodeURIComponent(n.coverImage)}` : (n.coverImage || '/covers/default.png')} alt={n.title} className={`w-full h-full object-cover ${!n.isApproved ? 'grayscale' : ''}`} />
                            </div>
                            <div className="flex flex-col">
                                <span className="text-sm font-black text-[#1A0A14] uppercase group-hover:text-[#E91E8C] transition-colors">{n.title}</span>
                                <div className="flex flex-wrap gap-2 mt-1">
                                   {(n as any).category ? (n as any).category.split(', ').slice(0, 3).map((cat: string) => (
                                      <span key={cat} className="text-[7px] font-bold text-[#E91E8C] uppercase tracking-widest leading-none">#{cat}</span>
                                   )) : <span className="text-[7px] font-bold text-[#9D5E7B] uppercase tracking-widest">N/A</span>}
                                </div>
                             </div>
                         </div>
                      </td>
                      <td className="px-8 py-6">
                         <span className={`px-4 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest ${n.isApproved ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-pink-50 text-[#E91E8C] border border-pink-100'}`}>
                            {n.isApproved ? 'Đã phê duyệt' : 'Đang chờ duyệt'}
                         </span>
                      </td>
                      <td className="px-8 py-6 text-right">
                         <div className="flex items-center justify-end space-x-4">
                            {!n.isApproved ? (
                               <button type="button" data-testid={`admin-approve-novel-${n.id}`} onClick={() => handleApprove(n.id)} className="flex items-center space-x-2 px-4 py-2 bg-[#E91E8C] text-white rounded-xl text-[9px] font-black uppercase tracking-widest shadow-[0_4px_16px_rgba(233,30,140,0.3)] hover:scale-105 transition-all cursor-pointer">
                                  <Zap size={12} />
                                  <span>Phê duyệt</span>
                               </button>
                            ) : (
                               <button type="button" data-testid={`admin-hide-list-novel-${n.id}`} onClick={() => handleSetApproval(n.id, false)} className="flex items-center space-x-1.5 px-3.5 py-2 bg-amber-50 hover:bg-amber-500 text-amber-700 hover:text-white border border-amber-200 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all cursor-pointer">
                                  <EyeOff size={12} />
                                  <span>Ẩn khỏi kệ</span>
                               </button>
                            )}
                            {(n as any).type === 1 && (
                              <button
                                type="button"
                                onClick={() => handlePreTranslateManga(n)}
                                disabled={preJobs.some((j) => j.storyId === n.id && j.status === "RUNNING")}
                                title="Dịch sẵn Tiếng Việt 0ms"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pink-50 hover:bg-[#E91E8C] text-[#E91E8C] hover:text-white border border-pink-200 text-[10px] font-black uppercase tracking-wider transition-all disabled:opacity-50 cursor-pointer"
                              >
                                <Languages size={13} />
                                <span>
                                  {preTargetLang === "all" ? "Dịch sẵn 10 NN" : `Dịch sẵn ${preTargetLang.toUpperCase()}`}
                                </span>
                              </button>
                            )}
                            <button type="button" onClick={() => handleSync(n)} aria-label={`Đồng bộ ${n.title}`} title="Đồng bộ ngay" className="p-2 text-[#9D5E7B] hover:text-[#E91E8C] transition-all"><RefreshCw size={16} /></button>
                            <Link href={`/admin/novels/${n.id}/edit`} aria-label={`Chỉnh sửa ${n.title}`} title="Chỉnh sửa" className="p-2 text-[#9D5E7B] hover:text-sky-500 transition-all"><Edit2 size={16} /></Link>
                            <button type="button" onClick={() => handleDelete(n.id)} aria-label={`Xóa ${n.title}`} title="Xóa truyện" className="p-2 text-[#9D5E7B] hover:text-rose-500 transition-all"><Trash2 size={16} /></button>
                         </div>
                      </td>
                   </tr>
                 ))}
              </tbody>
           </table>
        </div>
      )}

      {isLoading && (
        <div className="fixed inset-0 bg-[#FFF5F9]/80 backdrop-blur-sm z-[3000] flex items-center justify-center p-12">
           <div className="flex flex-col items-center space-y-8 max-w-lg text-center bg-white p-12 rounded-[3rem] shadow-[0_16px_60px_rgba(233,30,140,0.12)] border border-pink-100">
              <div className="relative">
                 <Loader2 size={64} className="text-[#E91E8C] animate-spin" />
                 <div className="absolute inset-0 bg-[#E91E8C]/20 blur-3xl animate-pulse" />
              </div>
              <div className="space-y-4">
                 <p className="text-[14px] font-black text-[#1A0A14] uppercase tracking-[0.4em] italic">{syncStatus || "Syncing with Nebula Core..."}</p>
                 <p className="text-[10px] text-[#9D5E7B] font-bold uppercase tracking-widest">Hệ thống đang thực hiện giao thức đồng bộ hóa thông minh. Vui lòng giữ kết nối...</p>
              </div>
           </div>
        </div>
      )}
    </div>
  );
}
