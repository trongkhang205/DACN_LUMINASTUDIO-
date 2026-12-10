"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Columns2,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Star,
  Upload,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { getLanguageMeta } from "@/lib/translate-utils";

interface ImageBubbleItem {
  id: string;
  original: string;
  translated: string;
}

interface ImageTranslatePanelProps {
  sourceLang: string;
  targetLang: string;
  onSpeak: (text: string, lang: string, speed: "normal" | "slow") => Promise<void>;
  onPracticeFromImage: (text: string, lang: string) => void;
  onSaveVocab: (source: string, translated: string, srcLang: string, tgtLang: string) => void;
}

export function ImageTranslatePanel({
  sourceLang,
  targetLang,
  onSpeak,
  onPracticeFromImage,
  onSaveVocab,
}: ImageTranslatePanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [originalUrl, setOriginalUrl] = useState<string>("");
  const [translatedUrl, setTranslatedUrl] = useState<string>("");
  const [bubbles, setBubbles] = useState<ImageBubbleItem[]>([]);
  const [viewMode, setViewMode] = useState<"translated" | "compare" | "bubbles">("translated");
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  // ═══ [V18-GĐ3] AbortController + SeqID chống spam Ctrl+V/kéo thả ảnh + dọn Blob URL khi unmount ═══
  const abortRef = useRef<AbortController | null>(null);
  const reqSeqRef = useRef(0);
  const previewUrlRef = useRef<string>("");

  useEffect(() => {
    return () => {
      reqSeqRef.current += 1;
      abortRef.current?.abort();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
    };
  }, []);

  const runTranslateFile = async (file: File) => {
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Chỉ hỗ trợ ảnh định dạng PNG, JPG hoặc WEBP.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Ảnh vượt quá 10MB. Vui lòng chọn ảnh nhỏ hơn.");
      return;
    }

    const seq = ++reqSeqRef.current;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setSelectedFile(file);
    const localPreview = URL.createObjectURL(file);
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = localPreview;
    setPreviewUrl(localPreview);
    setTranslatedUrl("");
    setBubbles([]);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("sourceLang", sourceLang);
      formData.append("targetLang", targetLang);

      const res = await fetch("/api/translate/image", {
        method: "POST",
        body: formData,
        signal: ac.signal,
      });
      if (seq !== reqSeqRef.current || ac.signal.aborted) return;
      const data = await res.json().catch(() => ({}));
      if (seq !== reqSeqRef.current || ac.signal.aborted) return;
      if (!res.ok) {
        setError(data.error || "Không thể dịch hình ảnh này.");
        return;
      }

      setOriginalUrl(data.originalUrl || localPreview);
      setTranslatedUrl(data.translatedUrl || "");
      setBubbles(Array.isArray(data.bubbles) ? data.bubbles : []);
      setViewMode("translated");
      toast.success(
        `Đã dịch ảnh thành công (${Array.isArray(data.bubbles) ? data.bubbles.length : 0} vùng chữ).`
      );
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== reqSeqRef.current) return;
      setError("Lỗi kết nối máy chủ khi dịch hình ảnh.");
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
        if (abortRef.current === ac) abortRef.current = null;
      }
    }
  };

  // Hỗ trợ dán ảnh trực tiếp bằng Ctrl+V
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            runTranslateFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceLang, targetLang]);

  const handleDownloadPng = async () => {
    if (!translatedUrl) return;
    try {
      const resp = await fetch(translatedUrl);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `lumina-translated-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Không thể tải ảnh về máy.");
    }
  };

  const targetMeta = getLanguageMeta(targetLang);

  return (
    <div className="space-y-5">
      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) runTranslateFile(f);
        }}
        className="rounded-3xl border border-dashed p-6 sm:p-8 text-center space-y-3 transition-colors duration-200 hover:border-[#E91E8C]"
        style={{
          backgroundColor: "var(--bg-card)",
          borderColor: "var(--border-medium)",
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) runTranslateFile(f);
            e.target.value = "";
          }}
        />
        <div className="w-12 h-12 rounded-2xl bg-[#E91E8C]/10 text-[#E91E8C] flex items-center justify-center mx-auto">
          {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : <Upload className="w-6 h-6" />}
        </div>
        <div className="space-y-1">
          <p className="text-sm sm:text-base font-bold">
            {loading
              ? "Đang xóa chữ gốc bằng LaMa GPU & dịch trực tiếp lên ảnh..."
              : "Tải ảnh, kéo thả vào đây hoặc nhấn Ctrl+V để dán ảnh chụp màn hình"}
          </p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Hỗ trợ PNG, JPG, WEBP (&le; 10MB). Dịch sang {targetMeta.label} và bóc tách từng câu để luyện phát âm.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 lumina-press cursor-pointer"
          >
            <ImageIcon className="w-4 h-4" />
            <span>Chọn hình ảnh từ máy</span>
          </button>

          {selectedFile && !loading && (
            <button
              type="button"
              onClick={() => runTranslateFile(selectedFile)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer hover:border-[#E91E8C]"
              style={{
                backgroundColor: "var(--bg-secondary)",
                borderColor: "var(--border-default)",
              }}
            >
              Dịch lại theo ngôn ngữ mới
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl border text-sm flex items-start gap-2.5 bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Result Viewer */}
      {(translatedUrl || previewUrl) && (
        <div
          className="rounded-3xl border overflow-hidden"
          style={{
            backgroundColor: "var(--bg-card)",
            borderColor: "var(--border-default)",
            boxShadow: "var(--shadow-sm)",
          }}
        >
          {/* Toolbar */}
          <div
            className="p-3.5 sm:p-4 border-b flex flex-wrap items-center justify-between gap-2.5"
            style={{ borderColor: "var(--border-default)" }}
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: "translated", label: "Ảnh đã dịch", icon: ImageIcon },
                { id: "compare", label: "So sánh Trước / Sau", icon: Columns2 },
                { id: "bubbles", label: `Chữ bóc tách (${bubbles.length})`, icon: Layers },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = viewMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setViewMode(tab.id as any)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-150"
                    style={{
                      backgroundColor: active ? "#E91E8C" : "var(--bg-input)",
                      color: active ? "#FFFFFF" : "var(--text-main)",
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {translatedUrl && (
              <button
                type="button"
                onClick={handleDownloadPng}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 lumina-press cursor-pointer hover:border-[#E91E8C]"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  borderColor: "var(--border-default)",
                }}
              >
                <Download className="w-3.5 h-3.5 text-[#E91E8C]" />
                <span>Tải ảnh PNG</span>
              </button>
            )}
          </div>

          <div className="p-4 sm:p-6">
            {viewMode === "translated" && (
              <div className="flex justify-center">
                <img
                  src={translatedUrl || previewUrl}
                  alt="Kết quả dịch hình ảnh"
                  className="max-h-[72vh] w-auto rounded-2xl border object-contain"
                  style={{ borderColor: "var(--border-default)" }}
                />
              </div>
            )}

            {viewMode === "compare" && (
              <div className="space-y-3 max-w-3xl mx-auto">
                <div className="relative overflow-hidden rounded-2xl border select-none" style={{ borderColor: "var(--border-default)" }}>
                  <img
                    src={translatedUrl || previewUrl}
                    alt="Ảnh sau khi dịch"
                    className="w-full h-auto block"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                  >
                    <img
                      src={originalUrl || previewUrl}
                      alt="Ảnh gốc trước khi dịch"
                      className="w-full h-auto block"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-[#E91E8C] pointer-events-none"
                    style={{ left: `${sliderPos}%` }}
                  />
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold" style={{ color: "var(--text-muted)" }}>
                    Ảnh gốc
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sliderPos}
                    onChange={(e) => setSliderPos(Number(e.target.value))}
                    aria-label="Thanh trượt so sánh ảnh gốc và ảnh đã dịch"
                    className="flex-1 accent-[#E91E8C] cursor-pointer"
                  />
                  <span className="text-xs font-bold text-[#E91E8C]">Ảnh đã dịch</span>
                </div>
              </div>
            )}

            {viewMode === "bubbles" && (
              <div className="space-y-2.5">
                {bubbles.length === 0 ? (
                  <p className="text-sm text-center py-8" style={{ color: "var(--text-muted)" }}>
                    Chưa có vùng chữ nào được bóc tách từ ảnh này.
                  </p>
                ) : (
                  bubbles.map((b, idx) => (
                    <div
                      key={b.id}
                      className="p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{
                        backgroundColor: "var(--bg-secondary)",
                        borderColor: "var(--border-default)",
                      }}
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                          #{idx + 1} · Gốc: {b.original || "(không rõ)"}
                        </p>
                        <p className="text-sm font-bold">{b.translated}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {b.original && (
                          <button
                            type="button"
                            onClick={() => onSpeak(b.original, sourceLang === "auto" ? "auto" : sourceLang, "normal")}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#E91E8C]"
                            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                          >
                            <Volume2 className="w-3.5 h-3.5 text-[#E91E8C]" />
                            <span>Nghe gốc</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onPracticeFromImage(
                              b.original || b.translated,
                              b.original ? (sourceLang === "auto" ? "auto" : sourceLang) : targetLang
                            )
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#E91E8C]/12 text-[#E91E8C] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#E91E8C]/20"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Luyện nói</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveVocab(
                              b.original || b.translated,
                              b.translated,
                              sourceLang === "auto" ? "en" : sourceLang,
                              targetLang
                            )
                          }
                          aria-label="Lưu vào sổ tay từ vựng"
                          className="w-9 h-9 rounded-xl border flex items-center justify-center text-amber-500 cursor-pointer hover:bg-amber-500/10"
                          style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                        >
                          <Star className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
