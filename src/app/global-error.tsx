"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Lumina GlobalError]", error);
  }, [error]);

  return (
    <html lang="vi">
      <body className="min-h-screen flex items-center justify-center px-6 py-16 bg-[#FFF5F9] dark:bg-[#0B0D17] text-[#1A0A14] dark:text-slate-100 antialiased">
        <div className="w-full max-w-lg rounded-[2rem] border border-pink-200 dark:border-pink-500/25 bg-white dark:bg-[#121627] p-8 sm:p-10 text-center space-y-6 shadow-xl">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-center text-rose-500">
            <AlertTriangle className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-black uppercase tracking-[0.25em] text-[#E91E8C]">
              Đã xảy ra sự cố hệ thống
            </p>
            <h1 className="text-2xl font-black tracking-tight">
              Rất tiếc, trang gặp lỗi ngoài dự kiến
            </h1>
            <p className="text-sm text-[#6B2D50] dark:text-slate-300 leading-relaxed">
              Dữ liệu tác phẩm của bạn vẫn an toàn trong cơ sở dữ liệu. Hãy thử tải lại trang hoặc quay về trang chủ.
            </p>
            {error?.digest && (
              <p className="text-[11px] font-mono text-[#9D5E7B] dark:text-slate-400">
                Mã tham chiếu: {error.digest}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] text-white font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Thử tải lại
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-pink-200 dark:border-slate-700 bg-[#FDF2F8] dark:bg-slate-800 text-[#1A0A14] dark:text-slate-100 font-bold text-xs uppercase tracking-wider transition-colors"
            >
              <Home className="w-4 h-4 text-[#E91E8C]" />
              Về trang chủ
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
