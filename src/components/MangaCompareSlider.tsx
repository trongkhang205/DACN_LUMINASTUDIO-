"use client";

import { useState, useRef } from "react";
import { GripVertical } from "lucide-react";

interface MangaCompareSliderProps {
  originalUrl: string;
  translatedUrl: string;
  alt?: string;
}

/**
 * Thanh so sánh Trước / Sau (Before/After Split-Slider) cho trang truyện tranh.
 * Kéo trái/phải để đối chiếu trực tiếp ảnh gốc và ảnh đã xóa chữ & chèn tiếng Việt.
 */
export function MangaCompareSlider({
  originalUrl,
  translatedUrl,
  alt = "So sánh trang truyện",
}: MangaCompareSliderProps) {
  const [percent, setPercent] = useState(50);
  const [imgError, setImgError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const next = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    setPercent(next);
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full min-h-[360px] overflow-hidden select-none rounded-2xl border border-pink-200/60 shadow-md bg-slate-900/5 cursor-ew-resize"
      onMouseMove={(e) => {
        if (e.buttons === 1) updateFromClientX(e.clientX);
      }}
      onMouseDown={(e) => updateFromClientX(e.clientX)}
      onTouchMove={(e) => {
        if (e.touches[0]) updateFromClientX(e.touches[0].clientX);
      }}
    >
      {/* Layer dưới: Ảnh đã dịch (phải) */}
      <img
        src={imgError ? originalUrl : translatedUrl}
        alt={`${alt} (Bản dịch AI)`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-full h-auto block pointer-events-none"
        draggable={false}
      />

      {/* Layer trên: Ảnh gốc (trái) cắt bằng clip-path */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
      >
        <img
          src={originalUrl}
          alt={`${alt} (Bản gốc)`}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover block"
          draggable={false}
        />
      </div>

      {/* Nhãn góc */}
      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold bg-black/70 text-white backdrop-blur-sm pointer-events-none">
        Bản gốc
      </span>
      <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#E91E8C]/90 text-white backdrop-blur-sm pointer-events-none">
        Bản dịch AI
      </span>

      {/* Đường chia & tay nắm */}
      <div
        className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_10px_rgba(0,0,0,0.6)] pointer-events-none"
        style={{ left: `${percent}%` }}
      >
        <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[#E91E8C] text-white border-2 border-white shadow-lg flex items-center justify-center">
          <GripVertical size={16} />
        </div>
      </div>
    </div>
  );
}
