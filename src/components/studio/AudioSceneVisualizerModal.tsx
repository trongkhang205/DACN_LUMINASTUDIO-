"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Loader2,
  X,
  Download,
  Clapperboard,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { COMIC_ART_STYLES } from "@/lib/studio/styles";

interface AudioSceneVisualizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapterId: string;
  chapterTitle: string;
  novelTitle?: string;
  chapterUrl?: string;
  excerpt: string;
}

export function AudioSceneVisualizerModal({
  isOpen,
  onClose,
  chapterId,
  chapterTitle,
  novelTitle,
  chapterUrl,
  excerpt,
}: AudioSceneVisualizerModalProps) {
  const router = useRouter();
  const [artStyle, setArtStyle] = useState("manhua_xianxia");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    imageUrl: string;
    sceneTitleVi: string;
    quoteVi: string;
    latencyMs: number;
    model: string;
    cached?: boolean;
  } | null>(null);

  const runVisualize = async (styleId: string) => {
    if (!excerpt || excerpt.trim().length < 12) {
      setErrorMsg("Đoạn văn đang nghe quá ngắn để minh họa.");
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/studio/audio-visualize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapterId,
          novelTitle,
          excerpt,
          artStyle: styleId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể minh họa cảnh đang nghe.");
        return;
      }
      setResult({
        imageUrl: data.imageUrl,
        sceneTitleVi: data.sceneTitleVi,
        quoteVi: data.quoteVi,
        latencyMs: data.latencyMs,
        model: data.model,
        cached: data.cached,
      });
    } catch {
      setErrorMsg("Lỗi kết nối máy chủ vẽ truyện tranh.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && excerpt) {
      runVisualize(artStyle);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const handleExpandToFullComic = () => {
    try {
      sessionStorage.setItem(
        "lumina_audio_to_comic_excerpt",
        JSON.stringify({
          excerpt,
          title: `${novelTitle || "Truyện"} — ${chapterTitle}`,
          chapterId,
        })
      );
    } catch {
      // ignore storage errors
    }
    // Lấy storyId từ chapterUrl (/read/[storyId]/[chapterId]) nếu có
    const match = chapterUrl?.match(/\/read\/([^/]+)\//);
    const storyId = match?.[1];
    const dest = storyId
      ? `/studio?mode=novel&storyId=${encodeURIComponent(storyId)}&chapterId=${encodeURIComponent(chapterId)}`
      : `/studio?mode=novel`;
    toast.success("Đang mang đúng đoạn bạn đang nghe sang Xưởng Truyện Tranh 4 khung!");
    onClose();
    router.push(dest);
  };

  return (
    <div
      className="fixed inset-0 z-[5000] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)", color: "var(--text-main)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{ borderColor: "var(--border-default)" }}
        >
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold flex items-center gap-1.5 truncate">
              <Sparkles className="w-4 h-4 text-[#E91E8C] shrink-0" />
              Hình Dung Cảnh Đang Nghe (Audio vẫn phát)
            </h3>
            <p className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
              {novelTitle ? `${novelTitle} • ` : ""}
              {chapterTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ hình dung"
            className="p-1.5 rounded-lg hover:bg-[#E91E8C]/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Chọn nhanh phong cách */}
        <div
          className="px-4 py-2 border-b flex flex-wrap items-center gap-1.5"
          style={{ borderColor: "var(--border-default)" }}
        >
          {COMIC_ART_STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              disabled={loading}
              onClick={() => {
                setArtStyle(st.id);
                runVisualize(st.id);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                artStyle === st.id
                  ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                  : "border-[var(--border-default)]"
              }`}
            >
              {st.shortLabel}
            </button>
          ))}
        </div>

        {/* Khung ảnh minh họa */}
        <div className="p-4 overflow-y-auto space-y-3">
          <div className="relative aspect-[3/4] max-h-[52vh] mx-auto rounded-xl overflow-hidden border border-pink-200/40 bg-slate-950 flex items-center justify-center">
            {loading ? (
              <div className="p-6 text-center space-y-2.5 text-white">
                <Loader2 className="w-8 h-8 animate-spin text-[#E91E8C] mx-auto" />
                <p className="text-xs font-bold">Đang phác họa cảnh bạn đang nghe (~5 giây)...</p>
                <p className="text-[11px] text-slate-400 line-clamp-2">&ldquo;{excerpt.slice(0, 120)}...&rdquo;</p>
              </div>
            ) : errorMsg ? (
              <div className="p-6 text-center space-y-3 text-white">
                <p className="text-xs font-semibold text-amber-300">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => runVisualize(artStyle)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#E91E8C] text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Thử lại
                </button>
              </div>
            ) : result ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={result.imageUrl}
                  alt={result.sceneTitleVi}
                  className="w-full h-full object-cover"
                />
                {result.quoteVi && (
                  <div className="absolute inset-x-3 bottom-3 px-3 py-2 rounded-xl bg-white/95 text-slate-950 border-2 border-slate-900 shadow-lg text-xs font-bold text-center leading-snug">
                    {result.quoteVi}
                  </div>
                )}
              </>
            ) : null}
          </div>

          {result && (
            <div className="flex items-center justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
              <span className="font-bold truncate">{result.sceneTitleVi}</span>
              <span className="font-mono shrink-0">
                {result.cached ? "Cache 0ms" : `${(result.latencyMs / 1000).toFixed(1)}s`} • {result.model}
              </span>
            </div>
          )}

          {/* Hành động */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleExpandToFullComic}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-sm cursor-pointer"
            >
              <Clapperboard className="w-4 h-4" /> Mở rộng thành trang 4 khung trong Studio
            </button>
            {result?.imageUrl && (
              <a
                href={result.imageUrl}
                download={`lumina-scene-${chapterId}.jpg`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border"
                style={{ borderColor: "var(--border-default)", color: "var(--text-main)" }}
              >
                <Download className="w-3.5 h-3.5 text-[#E91E8C]" /> Tải ảnh
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
