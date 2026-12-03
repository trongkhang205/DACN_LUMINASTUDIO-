"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw, Home } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Lumina Error Boundary]:", error);
  }, [error]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-3xl bg-white border border-pink-200 p-8 text-center shadow-lg space-y-5">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FDF2F8] text-[#E91E8C] flex items-center justify-center">
          <AlertTriangle size={28} />
        </div>
        <h2 className="text-xl font-black text-[#1A0A14]">Hệ thống tạm gián đoạn kết nối</h2>
        <p className="text-sm text-[#9D5E7B] leading-relaxed">
          Không thể tải dữ liệu từ máy chủ lúc này. Vui lòng kiểm tra kết nối cơ sở dữ liệu (SQL Server) hoặc thử tải lại trang.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E91E8C] text-white text-xs font-bold hover:bg-[#C01278] cursor-pointer"
          >
            <RotateCcw size={14} /> Thử lại
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FDF2F8] text-[#E91E8C] border border-pink-200 text-xs font-bold hover:bg-pink-100"
          >
            <Home size={14} /> Trang chủ
          </Link>
        </div>
      </div>
    </div>
  );
}
