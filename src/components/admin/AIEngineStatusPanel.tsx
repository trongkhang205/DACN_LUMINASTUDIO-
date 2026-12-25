"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Cpu, Database, Globe, RefreshCw, Server, AlertTriangle } from "lucide-react";

interface AIStatusPayload {
  checkedAt: string;
  ollama: {
    online: boolean;
    preferredModel: string;
    installedModels: string[];
    loadedModels: Array<{ name: string; vramMb: number; contextLen: number }>;
    isPrimaryInstalled: boolean;
    isPrimaryLoaded: boolean;
    primaryVramMb: number;
  };
  aiService: {
    online: boolean;
    version?: string;
    gpu?: { used_mb: number; total_mb: number; util_pct: number } | null;
    engines?: {
      kokoro_vi_tts_ready?: boolean;
      manga_detector_loaded?: boolean;
      lama_inpainter_loaded?: boolean;
      manga_warmup_mode?: string;
    } | null;
    bulkheads?: Record<string, { limit: number; free: number | null }> | null;
  };
  comicRenderer?: {
    online: boolean;
    loaded?: boolean;
    model?: string;
    vramUsedMb?: number;
  };
  router: {
    priorityMode: string;
    localOnly: boolean;
    preferredLocalModel: string;
    localInFlight: number;
    maxLocalConcurrency: number;
    geminiKeysCount: number;
    groqKeysCount: number;
    activeCooldowns: number;
    lastProviderUsed: string | null;
  };
  database: {
    online: boolean;
    latencyMs: number;
  };
}

export function AIEngineStatusPanel() {
  const [status, setStatus] = useState<AIStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchStatus = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await fetch("/api/ai/status", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as AIStatusPayload;
        setStatus(json);
      }
    } catch {
      // Giữ trạng thái gần nhất nếu rớt mạng thoáng qua
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus(false);
    const tick = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchStatus(false);
    };
    const onVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        void fetchStatus(false);
      }
    };
    const id = window.setInterval(tick, 8000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchStatus]);

  const gpuUsed = status?.aiService?.gpu?.used_mb ?? status?.ollama?.primaryVramMb ?? 0;
  const gpuTotal = status?.aiService?.gpu?.total_mb ?? 8188;
  const vramPct = gpuTotal > 0 ? Math.min(100, Math.round((gpuUsed / gpuTotal) * 100)) : 0;

  const localOnline = Boolean(status?.ollama?.online && status?.ollama?.isPrimaryInstalled);
  const aiSvcOnline = Boolean(status?.aiService?.online);
  const comicRendererOnline = Boolean(status?.comicRenderer?.online);
  const cloudTotalKeys = (status?.router?.geminiKeysCount ?? 0) + (status?.router?.groqKeysCount ?? 0);
  const dbOnline = Boolean(status?.database?.online);

  return (
    <section
      aria-label="Trạng thái Model AI và Hạ tầng thời gian thực"
      className="lg:col-span-4 bg-white rounded-[3rem] border border-pink-100 p-10 relative overflow-hidden shadow-[0_8px_40px_rgba(233,30,140,0.06)] space-y-8"
    >
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-[#E91E8C] to-[#F472B6]" />

      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <h2 className="text-xs font-black uppercase tracking-[0.4em] italic flex items-center text-[#1A0A14]">
            <Cpu size={20} className="mr-3 text-[#E91E8C] shrink-0" /> AI Model Status
          </h2>
          <p className="text-[11px] text-[#9D5E7B] leading-relaxed">
            Giám sát trực tiếp model tự huấn luyện, GPU VRAM và cụm dự phòng.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus(true)}
          aria-label="Làm mới trạng thái AI"
          title="Làm mới trạng thái AI"
          className="p-2.5 rounded-2xl bg-[#FDF2F8] border border-pink-200 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white transition-all cursor-pointer shrink-0"
        >
          <RefreshCw size={14} className={refreshing || loading ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="space-y-6">
        {/* 1. Local Primary Model: lumina-story:4b */}
        <div className="space-y-2.5">
          <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-wider">
            <span className="text-[#1A0A14] flex items-center gap-2">
              <Cpu size={14} className="text-[#E91E8C]" />
              <span>{status?.ollama?.preferredModel || "lumina-story:4b"} (Ưu tiên #1)</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full border ${
                localOnline
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {loading
                ? "Đang dò..."
                : localOnline
                ? status?.ollama?.isPrimaryLoaded
                  ? "Đang nạp VRAM"
                  : "Sẵn sàng (:11434)"
                : "Tắt"}
            </span>
          </div>
          <div className="flex justify-between text-[11px] text-[#6B2D50] font-medium">
            <span>
              Luồng Local: {status?.router?.localInFlight ?? 0}/{status?.router?.maxLocalConcurrency ?? 3}
            </span>
            <span>
              VRAM: {gpuUsed.toLocaleString()} / {gpuTotal.toLocaleString()} MB ({vramPct}%)
            </span>
          </div>
          <div className="h-1.5 bg-[#FDF2F8] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.max(localOnline ? 8 : 0, vramPct)}%`,
                backgroundColor: vramPct > 90 ? "#EF4444" : "#E91E8C",
              }}
            />
          </div>
        </div>

        {/* 2. Python AI Pipeline (:8001 Manga + Audio TTS) */}
        <div className="space-y-2">
          <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-wider">
            <span className="text-[#1A0A14] flex items-center gap-2">
              <Server size={14} className="text-[#A855F7]" />
              <span>AI Pipeline (:8001 Manga &amp; TTS)</span>
            </span>
            <span className={aiSvcOnline ? "text-emerald-600" : "text-rose-600"}>
              {loading ? "..." : aiSvcOnline ? "Online" : "Offline"}
            </span>
          </div>
          <p className="text-[11px] text-[#6B2D50]">
            Kokoro-VI TTS:{" "}
            <strong>{status?.aiService?.engines?.kokoro_vi_tts_ready ? "Sẵn sàng" : "Chờ"}</strong> ·
            Manga GPU:{" "}
            <strong>
              {status?.aiService?.engines?.manga_detector_loaded || status?.aiService?.engines?.lama_inpainter_loaded
                ? "Đã nạp CUDA"
                : "Nạp lười (0s boot)"}
            </strong>
          </p>
        </div>

        {/* 2b. Local Comic Renderer (:8002 Animagine XL 4.0) */}
        <div className="space-y-2">
          <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-wider">
            <span className="text-[#1A0A14] flex items-center gap-2">
              <Server size={14} className="text-[#E91E8C]" />
              <span>GPU Comic Renderer (:8002)</span>
            </span>
            <span className={comicRendererOnline ? "text-emerald-600" : "text-amber-600"}>
              {loading ? "..." : comicRendererOnline ? (status?.comicRenderer?.loaded ? "Đang giữ VRAM" : "Sẵn sàng (0MB chờ)") : "Offline"}
            </span>
          </div>
          <p className="text-[11px] text-[#6B2D50]">
            Engine: <strong>{status?.comicRenderer?.model || "Animagine XL 4.0 + IP-Adapter"}</strong>
          </p>
        </div>

        {/* 3. Cloud Fallback Pool */}
        <div className="space-y-2">
          <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-wider">
            <span className="text-[#1A0A14] flex items-center gap-2">
              <Globe size={14} className="text-[#0EA5E9]" />
              <span>Dự phòng Cloud (Gemini + Groq)</span>
            </span>
            <span className="text-[#0EA5E9]">{cloudTotalKeys} Keys</span>
          </div>
          <p className="text-[11px] text-[#6B2D50]">
            Gemini: <strong>{status?.router?.geminiKeysCount ?? 0}</strong> · Groq:{" "}
            <strong>{status?.router?.groqKeysCount ?? 0}</strong> · Cooldown:{" "}
            <strong>{status?.router?.activeCooldowns ?? 0}</strong>
          </p>
        </div>

        {/* 4. SQL Server Database */}
        <div className="space-y-2">
          <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-wider">
            <span className="text-[#1A0A14] flex items-center gap-2">
              <Database size={14} className="text-[#22C55E]" />
              <span>SQL Server Database</span>
            </span>
            <span className={dbOnline ? "text-emerald-600" : "text-rose-600"}>
              {loading ? "..." : dbOnline ? `${status?.database?.latencyMs ?? 0} ms` : "Lỗi kết nối"}
            </span>
          </div>
        </div>
      </div>

      <div className="p-5 bg-[#FFF5F9] rounded-3xl border border-pink-100 space-y-2 shadow-sm">
        <div className="flex items-center space-x-2.5 text-[#E91E8C]">
          {localOnline && dbOnline ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span className="text-[10px] font-black uppercase tracking-widest">
            {status?.router?.priorityMode === "local_first"
              ? "Chế độ: Local-First (0 Token Cloud)"
              : "Chế độ: Cloud-First"}
          </span>
        </div>
        <p className="text-[11px] text-[#6B2D50] font-medium leading-relaxed">
          {status?.router?.lastProviderUsed
            ? `Lượt AI gần nhất xử lý bởi: ${status.router.lastProviderUsed}`
            : "Tự động ưu tiên lumina-story:4b trên RTX 4060 và điều tiết tràn luồng sang Cloud."}
        </p>
      </div>
    </section>
  );
}
