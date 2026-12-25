"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Zap,
  Globe,
  Loader2,
  CheckCircle2,
  XCircle,
  Edit3,
  ExternalLink,
  Search,
  BookOpen,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "motion/react";

interface Story {
  id: string;
  title: string;
  author: string;
  description: string;
  coverImage: string;
  sourceUrl: string;
  isApproved: boolean;
  createdAt: string;
}

const getSafeCover = (cover?: string) => {
  if (!cover) return "/covers/default.png";
  if (cover.startsWith("http")) return `/api/proxy?url=${encodeURIComponent(cover)}`;
  return cover;
};

const getSafeHost = (url?: string) => {
  if (!url) return "Nội bộ";
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

export function AdminDiscoveryView() {
  const [url, setUrl] = useState("");
  const [scraping, setScraping] = useState(false);
  const [pendingStories, setPendingStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingStory, setEditingStory] = useState<Story | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);

  useEffect(() => {
    fetchPending();
  }, []);

  const fetchPending = async () => {
    try {
      const res = await fetch("/api/admin/story/pending", { cache: "no-store" });
      const data = await res.json();
      setPendingStories(Array.isArray(data) ? data : []);
    } catch {
      toast.error("Không thể tải danh sách truyện chờ duyệt");
    } finally {
      setLoading(false);
    }
  };

  const handleScrape = async () => {
    if (!url.trim()) return toast.error("Vui lòng nhập liên kết truyện");
    setScraping(true);
    try {
      const res = await fetch("/api/admin/story/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Đã quét thành công: ${data.title || "Truyện mới"}`);
        setUrl("");
        fetchPending();
      } else {
        toast.error(data.error || data.message || "Lỗi khi quét truyện");
      }
    } catch {
      toast.error("Lỗi hệ thống khi kết nối");
    } finally {
      setScraping(false);
    }
  };

  const handleApprove = async (storyId: string, action: "approve" | "reject", updateData?: any) => {
    if (processingId) return;
    setProcessingId(storyId);
    try {
      const res = await fetch("/api/admin/story/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storyId, action, updateData }),
      });
      if (res.ok) {
        toast.success(action === "approve" ? "Đã phê duyệt truyện thành công!" : "Đã từ chối và xóa truyện.");
        setPendingStories((prev) => prev.filter((s) => s.id !== storyId));
        setEditingStory(null);
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || err.message || "Lỗi khi xử lý yêu cầu");
      }
    } catch {
      toast.error("Lỗi hệ thống");
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-10 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Header */}
      <div className="bg-white p-8 rounded-[2.5rem] border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.06)] flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center space-x-5">
          <div className="p-4 bg-[#FDF2F8] rounded-3xl border border-pink-200 shadow-sm shrink-0">
            <Zap className="w-8 h-8 text-[#E91E8C]" />
          </div>
          <div>
            <h1 className="text-3xl font-black text-[#1A0A14] tracking-tight uppercase">
              Duyệt truyện &amp; Khám phá
            </h1>
            <p className="text-[#9D5E7B] font-bold uppercase tracking-[0.25em] text-[10px] mt-1">
              Kiểm duyệt truyện chờ xuất bản trước khi hiển thị công khai
            </p>
          </div>
        </div>

        <Link
          href="/admin/novels"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#FFF5F9] border border-pink-200 text-[#6B2D50] hover:border-[#E91E8C] hover:text-[#E91E8C] text-[11px] font-black uppercase tracking-wider transition-all self-start md:self-auto"
        >
          <BookOpen size={15} />
          <span>Xem truyện đã công khai</span>
          <ArrowRight size={14} />
        </Link>
      </div>

      {/* Quick Discovery URL Input */}
      <div className="bg-white p-3 rounded-[2rem] border border-pink-200 shadow-[0_8px_30px_rgba(233,30,140,0.06)] focus-within:border-[#E91E8C] transition-all flex flex-col md:flex-row gap-3">
        <div className="flex-1 flex items-center px-5">
          <Globe className="w-5 h-5 text-[#E91E8C] mr-3 shrink-0" />
          <input
            type="text"
            placeholder="Dán liên kết từ Truyện chữ, TruyenQQ, NovelToon, Wattpad để quét vào hàng chờ duyệt..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !scraping) handleScrape();
            }}
            className="w-full bg-transparent py-3.5 text-[#1A0A14] font-semibold outline-none placeholder:text-[#9D5E7B]/60 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={handleScrape}
          disabled={scraping}
          className="px-8 py-3.5 bg-[#E91E8C] hover:bg-[#D1167C] text-white font-black rounded-[1.5rem] transition-all flex items-center justify-center space-x-2.5 disabled:opacity-50 shadow-[0_4px_16px_rgba(233,30,140,0.3)] active:scale-95 uppercase tracking-widest text-[11px] shrink-0"
        >
          {scraping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span>{scraping ? "AI Đang Quét..." : "Khám Phá Truyện"}</span>
        </button>
      </div>

      {/* Pending List */}
      <div className="space-y-6">
        <h2 className="text-xs font-black text-[#6B2D50] uppercase tracking-[0.3em] flex items-center gap-3 px-2">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.6)]" />
          <span>Danh sách chờ duyệt</span>
          <span className="px-2.5 py-0.5 rounded-full bg-[#FDF2F8] border border-pink-200 text-[#E91E8C] font-black">
            {pendingStories.length}
          </span>
        </h2>

        {loading ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="w-10 h-10 text-[#E91E8C] animate-spin" />
          </div>
        ) : pendingStories.length === 0 ? (
          <div className="py-20 px-8 text-center bg-white rounded-[2.5rem] border border-dashed border-pink-200 shadow-sm space-y-4">
            <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
            <p className="text-[#1A0A14] font-black uppercase tracking-widest text-xs">
              Hiện không có truyện nào đang chờ duyệt
            </p>
            <p className="text-[#6B2D50] text-xs max-w-xl mx-auto leading-relaxed">
              Các bộ truyện bạn cào từ <strong>Scanner AI</strong> hoặc <strong>Nhập truyện</strong> ở chế độ công khai sẽ nằm thẳng trong mục{" "}
              <Link href="/admin/novels" className="text-[#E91E8C] font-bold underline">
                Quản lý truyện
              </Link>
              . Nếu muốn kiểm duyệt trước khi phát hành, hãy tick ô <em>&quot;Đưa vào hàng chờ Duyệt truyện&quot;</em> trong{" "}
              <Link href="/admin/scanner" className="text-[#E91E8C] font-bold underline">
                Scanner AI
              </Link>{" "}
              hoặc quét nhanh từ ô phía trên.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {pendingStories.map((story) => (
              <motion.div
                layout
                key={story.id}
                className="bg-white rounded-[2rem] border border-pink-100 overflow-hidden shadow-[0_8px_30px_rgba(233,30,140,0.06)] hover:border-[#E91E8C]/40 transition-all group flex flex-col h-full"
              >
                <div className="relative aspect-[16/9] overflow-hidden bg-[#FDF2F8]">
                  <img
                    src={getSafeCover(story.coverImage)}
                    alt={story.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#1A0A14]/70 via-transparent to-transparent" />
                  <div className="absolute top-3 right-3 bg-amber-50 border border-amber-200 text-amber-700 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm">
                    Chờ duyệt
                  </div>
                </div>

                <div className="p-6 flex-1 flex flex-col">
                  <h3 className="text-lg font-black text-[#1A0A14] mb-1 line-clamp-1 group-hover:text-[#E91E8C] transition-colors uppercase tracking-tight">
                    {story.title}
                  </h3>
                  <p className="text-[#9D5E7B] font-bold text-[11px] uppercase tracking-wider mb-3">
                    {story.author || "Chưa rõ tác giả"}
                  </p>
                  <p className="text-[#6B2D50] text-xs line-clamp-3 mb-6 leading-relaxed">
                    {story.description || "Đang cập nhật mô tả..."}
                  </p>

                  <div className="mt-auto grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setEditingStory(story)}
                      className="flex items-center justify-center space-x-2 py-3 bg-[#FFF5F9] hover:bg-[#FDF2F8] text-[#6B2D50] hover:text-[#E91E8C] rounded-xl font-black text-[10px] uppercase tracking-widest border border-pink-200 transition-all active:scale-95"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Chi tiết</span>
                    </button>
                    <button
                      type="button"
                      disabled={processingId === story.id}
                      onClick={() => handleApprove(story.id, "approve")}
                      className="flex items-center justify-center space-x-2 py-3 bg-[#E91E8C] hover:bg-[#D1167C] text-white rounded-xl font-black text-[10px] uppercase tracking-widest shadow-[0_4px_14px_rgba(233,30,140,0.3)] transition-all active:scale-95 disabled:opacity-50"
                    >
                      {processingId === story.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>Duyệt Ngay</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <AnimatePresence>
        {editingStory && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditingStory(null)}
              className="absolute inset-0 bg-[#1A0A14]/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="relative bg-white w-full max-w-4xl rounded-[2.5rem] border border-pink-200 shadow-2xl overflow-hidden flex flex-col md:flex-row"
            >
              <div className="w-full md:w-1/3 aspect-[3/4] md:aspect-auto bg-[#FDF2F8]">
                <img
                  src={getSafeCover(editingStory.coverImage)}
                  alt={editingStory.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 p-8 overflow-y-auto max-h-[82vh]">
                <div className="flex justify-between items-start mb-6">
                  <div>
                    <h2 className="text-2xl font-black text-[#1A0A14] tracking-tight uppercase">
                      Chỉnh sửa &amp; Kiểm duyệt
                    </h2>
                    <p className="text-[#9D5E7B] font-bold uppercase text-[10px] tracking-widest mt-1">
                      Xác nhận thông tin truyện trước khi phát hành công khai
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingStory(null)}
                    aria-label="Đóng cửa sổ"
                    className="text-[#9D5E7B] hover:text-[#E91E8C] transition-colors"
                  >
                    <XCircle className="w-7 h-7" />
                  </button>
                </div>

                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest">
                        Tiêu đề
                      </label>
                      <input
                        value={editingStory.title}
                        onChange={(e) => setEditingStory({ ...editingStory, title: e.target.value })}
                        className="w-full bg-[#FDF2F8] border border-pink-200 p-3.5 rounded-xl text-[#1A0A14] font-bold outline-none focus:border-[#E91E8C] focus:bg-white text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest">
                        Tác giả
                      </label>
                      <input
                        value={editingStory.author || ""}
                        onChange={(e) => setEditingStory({ ...editingStory, author: e.target.value })}
                        className="w-full bg-[#FDF2F8] border border-pink-200 p-3.5 rounded-xl text-[#1A0A14] font-bold outline-none focus:border-[#E91E8C] focus:bg-white text-sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest">
                      Mô tả nội dung
                    </label>
                    <textarea
                      rows={5}
                      value={editingStory.description || ""}
                      onChange={(e) => setEditingStory({ ...editingStory, description: e.target.value })}
                      className="w-full bg-[#FDF2F8] border border-pink-200 p-3.5 rounded-xl text-[#1A0A14] font-medium outline-none focus:border-[#E91E8C] focus:bg-white leading-relaxed text-sm"
                    />
                  </div>

                  {editingStory.sourceUrl && (
                    <div className="p-3.5 bg-[#FFF5F9] rounded-xl border border-pink-100 flex items-center justify-between gap-4">
                      <span className="text-xs font-bold text-[#6B2D50] truncate">
                        Nguồn: {getSafeHost(editingStory.sourceUrl)}
                      </span>
                      <a
                        href={editingStory.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center space-x-1.5 text-[#E91E8C] hover:underline text-[10px] font-black uppercase tracking-widest shrink-0"
                      >
                        <span>Xem gốc</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="mt-8 flex justify-end space-x-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Xác nhận từ chối và xóa vĩnh viễn "${editingStory.title}" cùng toàn bộ chương?`)) {
                        handleApprove(editingStory.id, "reject");
                      }
                    }}
                    className="px-6 py-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all"
                  >
                    Từ chối &amp; Xóa
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApprove(editingStory.id, "approve", editingStory)}
                    className="px-8 py-3 bg-[#E91E8C] hover:bg-[#D1167C] text-white rounded-xl font-black text-[10px] uppercase tracking-widest shadow-[0_4px_14px_rgba(233,30,140,0.3)] transition-all active:scale-95"
                  >
                    Lưu &amp; Phê Duyệt
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
