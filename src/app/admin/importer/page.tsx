"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Link as LinkIcon,
  Search,
  Loader2,
  Zap,
  Globe,
  Database,
  ArrowRight,
  Sparkles,
  Cpu,
  BrainCircuit,
  Layers,
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

const getSafeCover = (cover?: string) => {
  if (!cover) return "/covers/default.png";
  if (cover.startsWith("http")) return `/api/proxy?url=${encodeURIComponent(cover)}`;
  return cover;
};

export default function WebImporterPage() {
  const [url, setUrl] = useState("");
  const [requireApproval, setRequireApproval] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [results, setResults] = useState<any>(null);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      toast.error("Vui lòng nhập URL nguồn truyện");
      return;
    }

    setIsLoading(true);
    setResults(null);

    try {
      const response = await fetch("/api/admin/importer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), requireApproval }),
      });

      const data = await response.json();
      if (response.ok) {
        setResults(data);
        toast.success(`Nhập nhanh thành công: ${data.title} (${data.chapterCount} chương)`);
      } else {
        toast.error(data.message || "Lỗi truy xuất dữ liệu từ trang nguồn.");
      }
    } catch {
      toast.error("Lỗi hệ thống khi kết nối máy chủ.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-10 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Header Section */}
      <section className="relative overflow-hidden bg-white rounded-[2.5rem] p-8 md:p-12 border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-4 max-w-3xl">
            <div className="flex items-center space-x-4">
              <div className="w-14 h-14 bg-[#E91E8C] rounded-2xl flex items-center justify-center shadow-[0_6px_20px_rgba(233,30,140,0.3)] shrink-0">
                <Globe className="text-white w-7 h-7" />
              </div>
              <div>
                <h1 className="text-3xl md:text-4xl font-black text-[#1A0A14] tracking-tight uppercase leading-none">
                  Nhập Nhanh Truyện <span className="text-[#E91E8C]">&amp; AI Tóm Tắt</span>
                </h1>
                <p className="text-[10px] uppercase font-black text-[#9D5E7B] tracking-[0.35em] mt-2">
                  Tự động nhận diện Tiểu thuyết / Truyện tranh · Nạp nhanh tối đa 20 chương đầu
                </p>
              </div>
            </div>
            <p className="text-[#6B2D50] text-sm font-medium leading-relaxed">
              Dán đường dẫn truyện để hệ thống tự động tải bìa, trích xuất tối đa 20 chương đầu và dùng{" "}
              <strong className="text-[#1A0A14]">Gemini AI</strong> viết lại mô tả, nhận diện nhân vật chính cùng thể loại chuẩn SEO.
            </p>
          </div>

          <Link
            href="/admin/scanner"
            className="inline-flex items-center gap-3 px-6 py-4 rounded-2xl bg-[#FFF5F9] border border-pink-200 text-[#1A0A14] hover:border-[#E91E8C] hover:text-[#E91E8C] transition-all shrink-0 self-start lg:self-center"
          >
            <Layers size={18} className="text-[#E91E8C]" />
            <div className="text-left">
              <span className="block text-[10px] font-black uppercase tracking-widest">Cần cào trọn bộ 100+ chương?</span>
              <span className="block text-xs font-bold text-[#9D5E7B]">Mở Scanner AI (chạy nền đa luồng) →</span>
            </div>
          </Link>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Input Form */}
        <div className="lg:col-span-2 space-y-8">
          <div className="bg-white rounded-[2.5rem] p-8 md:p-10 border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
            <h2 className="text-lg font-black text-[#1A0A14] mb-6 flex items-center uppercase tracking-tight">
              <span className="p-2.5 bg-[#FDF2F8] rounded-xl mr-3 border border-pink-200">
                <LinkIcon className="w-5 h-5 text-[#E91E8C]" />
              </span>
              Nhập liên kết nguồn truyện
            </h2>

            <form onSubmit={handleImport} className="space-y-6">
              <div className="space-y-2.5">
                <label className="text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.3em] block">
                  URL Trang truyện (Hỗ trợ TruyenQQ, NetTruyen, NovelToon, Truyện chữ...)
                </label>
                <div className="relative group/input">
                  <div className="absolute inset-y-0 left-0 pl-5 flex items-center pointer-events-none text-pink-300 group-focus-within/input:text-[#E91E8C] transition-colors">
                    <Search className="w-5 h-5" />
                  </div>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://truyenqq.com.vn/... hoặc https://noveltoon.mobi/..."
                    className="block w-full pl-14 pr-6 py-4 bg-[#FDF2F8] border border-pink-200 rounded-2xl text-[#1A0A14] font-semibold placeholder:text-[#9D5E7B]/50 focus:outline-none focus:border-[#E91E8C] focus:bg-white transition-all text-sm"
                    disabled={isLoading}
                  />
                </div>
              </div>

              <label className="flex items-start space-x-3 p-4 rounded-2xl bg-[#FFF5F9] border border-pink-100 cursor-pointer hover:border-pink-300 transition-colors">
                <input
                  type="checkbox"
                  checked={requireApproval}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  className="accent-[#E91E8C] w-4 h-4 mt-0.5 cursor-pointer"
                  disabled={isLoading}
                />
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase font-black text-[#1A0A14] tracking-wider">
                    Đưa vào hàng chờ Duyệt truyện
                  </span>
                  <span className="block text-xs text-[#9D5E7B]">
                    Bật nếu muốn kiểm tra lại thông tin tại mục Duyệt truyện trước khi công khai lên trang chủ.
                  </span>
                </div>
              </label>

              <button
                type="submit"
                disabled={isLoading}
                className="group w-full py-5 px-8 rounded-2xl font-black uppercase tracking-[0.25em] text-xs flex items-center justify-center space-x-3 transition-all active:scale-95 shadow-[0_6px_22px_rgba(233,30,140,0.3)] bg-[#E91E8C] hover:bg-[#D1167C] text-white disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Đang tải bìa, chương &amp; phân tích AI...</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-5 h-5" />
                    <span>Tiến hành nhập truyện</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1.5 transition-transform" />
                  </>
                )}
              </button>
            </form>

            <AnimatePresence>
              {isLoading && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mt-8 space-y-3"
                >
                  <div className="h-2 bg-[#FDF2F8] rounded-full overflow-hidden border border-pink-200">
                    <motion.div
                      initial={{ width: "5%" }}
                      animate={{ width: "85%" }}
                      transition={{ duration: 12, repeat: Infinity, repeatType: "reverse" }}
                      className="h-full bg-[#E91E8C]"
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.25em]">
                    <span className="flex items-center gap-2">
                      <Cpu className="w-3.5 h-3.5 animate-spin text-[#E91E8C]" />
                      Đang quét danh sách chương &amp; gọi Gemini AI
                    </span>
                    <span className="text-[#E91E8C]">Đang xử lý...</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Info Panel */}
        <div className="space-y-6">
          <div className="bg-white rounded-[2.5rem] p-8 border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.06)]">
            <h3 className="text-sm font-black mb-6 flex items-center text-[#1A0A14] uppercase tracking-wider">
              <BrainCircuit className="mr-3 text-[#E91E8C] w-6 h-6" />
              AI tự động xử lý
            </h3>

            <ul className="space-y-5">
              {[
                {
                  title: "Tự phân loại Manga / Chữ",
                  desc: "Tự phát hiện chương ảnh truyện tranh (kể cả TruyenQQ/NetTruyen) và lọc banner quảng cáo.",
                  icon: Sparkles,
                },
                {
                  title: "Viết tóm tắt chuẩn SEO",
                  desc: "Gemini AI tóm tắt cốt truyện súc tích từ các chương đầu.",
                  icon: Zap,
                },
                {
                  title: "Nhận diện nhân vật & Tag",
                  desc: "Tự động gắn thể loại, nhân vật chính để tối ưu tìm kiếm.",
                  icon: Cpu,
                },
              ].map((item, i) => (
                <li key={i} className="flex items-start space-x-4">
                  <div className="w-10 h-10 bg-[#FDF2F8] rounded-xl flex items-center justify-center border border-pink-200 shrink-0">
                    <item.icon className="w-4 h-4 text-[#E91E8C]" />
                  </div>
                  <div>
                    <h4 className="font-black text-xs text-[#1A0A14] uppercase tracking-wide">{item.title}</h4>
                    <p className="text-[#6B2D50] text-xs mt-1 leading-relaxed">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-[#FFF5F9] rounded-[2rem] p-6 border border-pink-200 text-center flex flex-col items-center">
            <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center mb-4 border border-pink-200 shadow-sm">
              <Database className="w-6 h-6 text-[#E91E8C]" />
            </div>
            <h3 className="text-xs font-black text-[#1A0A14] uppercase tracking-[0.25em] mb-2">
              Lưu ý giới hạn nhanh
            </h3>
            <p className="text-xs text-[#6B2D50] leading-relaxed">
              Mục này nạp tối đa <strong>20 chương đầu</strong> để phản hồi nhanh kèm tóm tắt AI. Sau đó bạn có thể dùng{" "}
              <Link href="/admin/scanner" className="text-[#E91E8C] font-bold underline">
                Scanner AI
              </Link>{" "}
              để cào nền đủ toàn bộ hàng trăm chương còn lại.
            </p>
          </div>
        </div>
      </div>

      {/* Results Section */}
      <AnimatePresence>
        {results && (
          <motion.section
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-[2.5rem] p-8 md:p-10 border border-pink-200 shadow-[0_12px_40px_rgba(233,30,140,0.08)]"
          >
            <div className="flex flex-col xl:flex-row gap-10">
              <div className="w-full xl:w-64 shrink-0">
                <div className="aspect-[10/14] bg-[#FDF2F8] rounded-[2rem] overflow-hidden border border-pink-200 shadow-md">
                  <img
                    src={getSafeCover(results.coverImage)}
                    alt={results.title}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="flex-1 space-y-6">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="px-4 py-1 bg-[#E91E8C] text-white text-[10px] font-black uppercase tracking-widest rounded-full">
                      {results.storyType === 1 ? "Truyện tranh" : "Tiểu thuyết"}
                    </span>
                    <span className="px-4 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black uppercase tracking-widest rounded-full">
                      Lưu SQL Server thành công
                    </span>
                  </div>
                  <h2 className="text-3xl md:text-4xl font-black text-[#1A0A14] tracking-tight uppercase">
                    {results.title}
                  </h2>
                  <p className="text-sm font-bold text-[#9D5E7B] uppercase tracking-wider">
                    Tác giả: {results.author || "Đang cập nhật"}
                  </p>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    { label: "Chương đã nạp", value: `${results.chapterCount} / ${results.totalFound}` },
                    { label: "Thể loại", value: results.category || "Huyền Huyễn" },
                    { label: "AI Tóm tắt", value: results.aiSummary || "Đã xử lý" },
                    { label: "Mã truyện", value: String(results.storyId || "").substring(0, 8) },
                  ].map((stat, i) => (
                    <div key={i} className="p-4 bg-[#FFF5F9] rounded-2xl border border-pink-100">
                      <p className="text-[10px] font-black text-[#9D5E7B] uppercase tracking-widest mb-1">
                        {stat.label}
                      </p>
                      <p className="text-base font-black text-[#1A0A14] truncate">{stat.value}</p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-[#E91E8C]" />
                    <h4 className="text-[11px] font-black text-[#1A0A14] uppercase tracking-widest">
                      Tóm tắt nội dung
                    </h4>
                  </div>
                  <p className="text-[#6B2D50] text-sm leading-relaxed bg-[#FDF2F8] p-5 rounded-2xl border border-pink-100">
                    {results.description || "Đang cập nhật..."}
                  </p>
                </div>

                <div className="pt-2 flex flex-wrap gap-4">
                  <Link
                    href={requireApproval ? "/admin/discovery" : `/novel/${results.storyId}`}
                    className="px-8 py-4 bg-[#E91E8C] hover:bg-[#D1167C] text-white font-black rounded-2xl transition-all shadow-[0_4px_16px_rgba(233,30,140,0.3)] flex items-center uppercase tracking-widest text-[11px]"
                  >
                    <span>{requireApproval ? "Mở hàng chờ Duyệt truyện" : "Mở trang đọc truyện"}</span>
                    <ArrowRight className="ml-3 w-4 h-4" />
                  </Link>
                  {results.hasMore && (
                    <Link
                      href="/admin/scanner"
                      className="px-6 py-4 bg-[#FFF5F9] hover:bg-[#FDF2F8] text-[#E91E8C] border border-pink-200 font-black rounded-2xl transition-all flex items-center uppercase tracking-widest text-[11px]"
                    >
                      <span>Cào đủ {results.totalFound} chương bằng Scanner AI</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setResults(null)}
                    className="px-6 py-4 bg-white border border-pink-200 text-[#9D5E7B] hover:text-[#1A0A14] font-black rounded-2xl transition-all uppercase tracking-widest text-[11px]"
                  >
                    Đóng kết quả
                  </button>
                </div>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
