import Link from "next/link";
import { BookOpen, Compass, Home, Sparkles } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-16">
      <div
        className="w-full max-w-lg rounded-[2rem] border p-8 sm:p-10 text-center space-y-6"
        style={{
          backgroundColor: "var(--bg-card)",
          borderColor: "var(--border-default)",
          boxShadow: "var(--shadow-md)",
        }}
      >
        <div className="mx-auto w-16 h-16 rounded-2xl bg-[#E91E8C]/10 border border-[#E91E8C]/25 flex items-center justify-center text-[#E91E8C]">
          <Compass className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-black uppercase tracking-[0.3em] text-[#E91E8C]">
            Lỗi 404 • Không tìm thấy trang
          </p>
          <h1
            className="text-2xl sm:text-3xl font-black tracking-tight"
            style={{ color: "var(--text-main)" }}
          >
            Trang truyện này không tồn tại
          </h1>
          <p className="text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Đường dẫn có thể đã thay đổi, tác phẩm đã bị gỡ hoặc bạn nhập sai địa chỉ. Hãy quay về trang chủ hoặc khám phá Xưởng Sáng Tạo nhé.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] text-white font-bold text-xs uppercase tracking-wider transition-colors"
          >
            <Home className="w-4 h-4" />
            Về trang chủ
          </Link>
          <Link
            href="/create"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border font-bold text-xs uppercase tracking-wider transition-colors hover:border-[#E91E8C]"
            style={{
              backgroundColor: "var(--bg-secondary)",
              borderColor: "var(--border-default)",
              color: "var(--text-main)",
            }}
          >
            <Sparkles className="w-4 h-4 text-[#E91E8C]" />
            Xưởng Sáng Tạo
          </Link>
          <Link
            href="/showcase"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border font-bold text-xs uppercase tracking-wider transition-colors hover:border-[#E91E8C]"
            style={{
              backgroundColor: "var(--bg-secondary)",
              borderColor: "var(--border-default)",
              color: "var(--text-main)",
            }}
          >
            <BookOpen className="w-4 h-4 text-[#E91E8C]" />
            Cộng đồng
          </Link>
        </div>
      </div>
    </div>
  );
}
