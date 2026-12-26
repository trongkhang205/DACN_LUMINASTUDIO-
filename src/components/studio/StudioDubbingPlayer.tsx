"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback, useId } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  Loader2,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Cpu,
  Square,
  ListMusic,
} from "lucide-react";
import {
  DubbingEngineMode,
  DubbingLine,
  KOKORO_LOCAL_VOICES,
  claimExclusiveAudioStream,
  createDubbingPlaybackLedger,
  getKokoroVoiceMeta,
  markDubbingSegmentFailed,
  markDubbingSegmentHeard,
  normalizeTextForVietnameseSpeech,
  subscribeExclusiveAudioStream,
} from "@/lib/studio/dubbing";
import { dubbingLanguage, getLanguageMeta, supportsLocalSpeech, TRANSLATE_LANGUAGES } from "@/lib/translate-utils";

interface StudioDubbingPlayerProps {
  language?: string;
  lines: DubbingLine[];
  mode: "comic" | "novel";
  storageKey?: string;
  onActiveSectionChange?: (sectionIndex: number) => void;
}

interface SynthesizedAudioEntry {
  audioBase64?: string;
  fallback?: "browser";
  provider: string;
  pauseAfterMs: number;
  cached: boolean;
}

const SPEED_OPTIONS = [0.9, 1.0, 1.15] as const;
const MAX_CLIENT_AUDIO_CACHE = 40;

export function StudioDubbingPlayer({
  language = "auto",
  lines,
  mode,
  storageKey,
  onActiveSectionChange,
}: StudioDubbingPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingLine, setIsLoadingLine] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(1.0);
  const [engineMode, setEngineMode] = useState<DubbingEngineMode>("kokoro");
  const [manualLanguage, setManualLanguage] = useState("");
  const speechLanguage = manualLanguage || language;
  useEffect(() => setManualLanguage(""), [language]);
  const [showVoiceMap, setShowVoiceMap] = useState(false);
  const [showLinePicker, setShowLinePicker] = useState(false);
  const [voiceOverrides, setVoiceOverrides] = useState<Record<string, string>>({});
  const voiceOverridesRef = useRef<Record<string, string>>({});
  const [lastProvider, setLastProvider] = useState<string>("Kokoro-VI Offline");
  const [lastCached, setLastCached] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [playbackLedger, setPlaybackLedger] = useState(() => createDubbingPlaybackLedger());
  const reactInstanceId = useId();
  const streamSourceId = useMemo(() => `studio-dubbing:${reactInstanceId}`, [reactInstanceId]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cacheRef = useRef<Map<string, SynthesizedAudioEntry>>(new Map());
  const inFlightRef = useRef<Map<string, Promise<SynthesizedAudioEntry | null>>>(new Map());
  const playSessionRef = useRef(0);
  const requests = useRef(new AbortController());
  const mountedRef = useRef(true);

  const voiceStorageKey = useMemo(
    () => `lumina_dub_voices_v1:${storageKey || mode}`,
    [storageKey, mode]
  );

  // [V37-H14/A10] Đồng bộ ref tức thì để đổi giọng nhân vật giữa chừng có hiệu lực ngay câu kế tiếp + lưu bền vững localStorage
  useEffect(() => {
    voiceOverridesRef.current = voiceOverrides;
  }, [voiceOverrides]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(voiceStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          setVoiceOverrides(parsed as Record<string, string>);
          voiceOverridesRef.current = parsed as Record<string, string>;
        }
      }
    } catch {
      // ignore
    }
  }, [voiceStorageKey]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("lumina_dub_engine");
      if (saved === "edge" || saved === "kokoro" || saved === "browser") {
        setEngineMode(saved);
        setLastProvider(
          saved === "edge"
            ? "Edge Neural"
            : saved === "browser"
            ? "Trình duyệt (0 tải Server)"
            : "Kokoro-VI Local"
        );
      }
    } catch {
      // ignore
    }
  }, []);

  const uniqueSpeakers = useMemo(() => {
    const map = new Map<string, string>();
    for (const line of lines) {
      if (!map.has(line.speaker)) {
        map.set(line.speaker, line.defaultVoiceId);
      }
    }
    return Array.from(map.entries()).map(([speaker, defaultVoiceId]) => ({
      speaker,
      defaultVoiceId,
    }));
  }, [lines]);

  // Pure render helper: reads React state only (never refs during render)
  const getVoiceForLine = useCallback(
    (line: DubbingLine): string => {
      return voiceOverrides[line.speaker] || line.defaultVoiceId;
    },
    [voiceOverrides]
  );

  const stopPlayback = useCallback(() => {
    playSessionRef.current += 1;
    requests.current.abort();
    requests.current = new AbortController();
    inFlightRef.current.clear();
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setIsPlaying(false);
    setIsLoadingLine(false);
  }, []);

  // Dừng sạch âm thanh khi đóng modal, đổi danh sách thoại hoặc khi một trình phát âm thanh khác trong ứng dụng bắt đầu chạy!
  useEffect(() => {
    return subscribeExclusiveAudioStream(streamSourceId, () => {
      stopPlayback();
    });
  }, [streamSourceId, stopPlayback]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPlayback();
    };
  }, [stopPlayback]);

  // [V34-B08] Theo dõi chữ ký nội dung câu thoại thay vì tham chiếu mảng [lines] để re-render cha không ngắt tiếng!
  const linesSignature = useMemo(
    () => lines.map((l) => `${l.id}:${l.text}`).join("||"),
    [lines]
  );

  useEffect(() => {
    setActiveIndex(0);
    setErrorMsg(null);
    setPlaybackLedger(createDubbingPlaybackLedger());
    stopPlayback();
  }, [linesSignature, speechLanguage, stopPlayback]);

  const fetchAudioForLine = useCallback(
    async (
      line: DubbingLine,
      targetSpeed: number,
      targetEngine: DubbingEngineMode
    ): Promise<SynthesizedAudioEntry | null> => {
      const activeOverrides = voiceOverridesRef.current;
      const voiceId = activeOverrides[line.speaker] || line.defaultVoiceId;
      const voiceMeta = getKokoroVoiceMeta(voiceId);

      // [V32-3] Giảm tải máy chủ 100%: Chế độ "browser" tổng hợp giọng trực tiếp trên thiết bị người dùng (0 request tới /api/studio/dubbing!)
      if (targetEngine === "browser") {
        const canSpeak =
          typeof window !== "undefined" &&
          "speechSynthesis" in window &&
          typeof SpeechSynthesisUtterance !== "undefined";
        if (canSpeak) {
          return {
            fallback: "browser",
            provider: "Trình duyệt (0 tải Server)",
            pauseAfterMs: line.pauseAfterMs || 240,
            cached: true,
          };
        }
        // Trình duyệt không hỗ trợ Web Speech API -> tự lùi an toàn về Kokoro-VI Server!
        targetEngine = "kokoro";
      }

      const lang = dubbingLanguage(line.text, speechLanguage);
      const cacheKey = JSON.stringify([line.id, line.text, lang, targetEngine, voiceId, targetSpeed, line.shape, line.breathCue, line.gender, line.isNarrator]);
      const existing = cacheRef.current.get(cacheKey);
      if (existing) return existing;

      const pending = inFlightRef.current.get(cacheKey);
      if (pending) return pending;

      const controller=requests.current;
      const reqPromise = (async (): Promise<SynthesizedAudioEntry | null> => {
        try {
          const res = await fetch("/api/studio/dubbing", {
            signal: AbortSignal.any([controller.signal,AbortSignal.timeout(40_000)]),
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: line.text,
              language: lang,
              voiceId,
              engine: targetEngine,
              gender: activeOverrides[line.speaker] ? voiceMeta.gender : line.gender,
              isNarrator: line.isNarrator,
              speed: targetSpeed,
              shape: line.shape,
              strictEngine: lang === "vi",
              ...(line.breathCue ? { breathCue: line.breathCue } : {}),
            }),
          });
          const data = await res.json();
          if (!res.ok || !data?.success) {
            return null;
          }
          const entry: SynthesizedAudioEntry = {
            audioBase64: data.audioBase64,
            fallback: data.fallback,
            provider: data.provider || voiceId,
            pauseAfterMs: Number(data.pauseAfterMs) || line.pauseAfterMs || 240,
            cached: Boolean(data.cached),
          };
          // [V37-H14] Giới hạn trần 40 câu trong cacheRef chống phình RAM khi đọc truyện dài
          if (cacheRef.current.size >= MAX_CLIENT_AUDIO_CACHE) {
            const oldestKey = cacheRef.current.keys().next().value;
            if (oldestKey) cacheRef.current.delete(oldestKey);
          }
          if (entry.audioBase64) cacheRef.current.set(cacheKey, entry);
          return entry;
        } catch {
          return null;
        } finally {
          if(requests.current===controller) inFlightRef.current.delete(cacheKey);
        }
      })();

      inFlightRef.current.set(cacheKey, reqPromise);
      return reqPromise;
    },
    [speechLanguage]
  );

  const playAtIndex = useCallback(
    async (idx: number, targetSpeed: number, targetEngine: DubbingEngineMode = engineMode) => {
      if (idx < 0 || idx >= lines.length) {
        stopPlayback();
        return;
      }

      const sessionId = ++playSessionRef.current;
      claimExclusiveAudioStream(streamSourceId);
      if (pauseTimerRef.current) {
        clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }

      const line = lines[idx];
      setActiveIndex(idx);
      setIsPlaying(true);
      setIsLoadingLine(true);
      setErrorMsg(null);
      onActiveSectionChange?.(line.sectionIndex);

      const entry = await fetchAudioForLine(line, targetSpeed, targetEngine);
      if (!mountedRef.current || playSessionRef.current !== sessionId) return;
      setIsLoadingLine(false);

      if (!entry) {
        const msg = "Chưa nhận được âm thanh. Nhấn phát để thử lại câu này.";
        setErrorMsg(msg);
        setPlaybackLedger((prev) => markDubbingSegmentFailed(prev, line.id, msg));
        setIsPlaying(false);
        return;
      }

      // Kokoro serializes inference. Only prefetch once the active line is ready.
      const nextLine = lines[idx + 1];
      if (nextLine) void fetchAudioForLine(nextLine, targetSpeed, targetEngine);
      setLastProvider(
        entry.provider.startsWith("kokoro:")
          ? "Kokoro-VI Offline"
          : entry.provider.startsWith("piper:")
            ? "Piper Offline"
            : entry.provider.includes("edge") || entry.provider.includes("Neural")
              ? "Edge Neural"
              : entry.provider
      );
      setLastCached(entry.cached);

      const advanceToNext = () => {
        if (!mountedRef.current || playSessionRef.current !== sessionId) return;
        setPlaybackLedger((prev) => markDubbingSegmentHeard(prev, line.id));
        if (idx + 1 < lines.length) {
          // Áp dụng nhịp nghỉ động theo ngữ cảnh (150ms–620ms) giữa 2 lượt thoại/đoạn!
          const pauseMs = Math.max(120, Math.min(700, Math.round(entry.pauseAfterMs / targetSpeed)));
          pauseTimerRef.current = setTimeout(() => {
            pauseTimerRef.current = null;
            if (!mountedRef.current || playSessionRef.current !== sessionId) return;
            void playAtIndex(idx + 1, targetSpeed, targetEngine);
          }, pauseMs);
        } else {
          setIsPlaying(false);
        }
      };

      if (entry.audioBase64) {
        try {
          const audio = new Audio(entry.audioBase64);
          audioRef.current = audio;
          audio.onended = advanceToNext;
          audio.onerror = () => {
            if (!mountedRef.current || playSessionRef.current !== sessionId) return;
            const msg = "Trình duyệt không phát được đoạn âm thanh này.";
            setErrorMsg(msg);
            setPlaybackLedger((prev) => markDubbingSegmentFailed(prev, line.id, msg));
            setIsPlaying(false);
          };
          await audio.play();
          return;
        } catch {
          if (!mountedRef.current || playSessionRef.current !== sessionId) return;
          const msg = "Hãy bấm phát lại để trình duyệt cho phép phát âm thanh.";
          setErrorMsg(msg);
          setPlaybackLedger((prev) => markDubbingSegmentFailed(prev, line.id, msg));
          setIsPlaying(false);
          return;
        }
      }

      // [V37-A08 + V40-G07.2] Fallback Web Speech API tự nhận diện ngôn ngữ + chuẩn hóa đọc ngày/giờ/số Tiếng Việt!
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const detectedLang = dubbingLanguage(line.text, speechLanguage);
        const spokenText =
          detectedLang === "vi" ? normalizeTextForVietnameseSpeech(line.text) : line.text;
        const utter = new SpeechSynthesisUtterance(spokenText);
        utter.lang = getLanguageMeta(detectedLang).speechLocale || "vi-VN";
        const voices = window.speechSynthesis.getVoices();
        const nativeVoice = voices.find(v => v.lang.replace("_", "-").toLowerCase() === utter.lang.toLowerCase())
          || voices.find(v => v.lang.split(/[-_]/)[0].toLowerCase() === utter.lang.split("-")[0]);
        if (nativeVoice) utter.voice = nativeVoice;
        utter.rate = targetSpeed;
        utter.onend = advanceToNext;
        utter.onerror = () => {
          if (!mountedRef.current || playSessionRef.current !== sessionId) return;
          const msg = `Không phát được giọng ${utter.lang}. Hãy cài giọng này trên thiết bị hoặc chọn Tự nhiên.`;
          setErrorMsg(msg);
          setPlaybackLedger((prev) => markDubbingSegmentFailed(prev, line.id, msg));
          setIsPlaying(false);
        };
        window.speechSynthesis.speak(utter);
      } else {
        const msg = "Thiết bị này chưa hỗ trợ tổng hợp giọng nói.";
        setErrorMsg(msg);
        setPlaybackLedger((prev) => markDubbingSegmentFailed(prev, line.id, msg));
        setIsPlaying(false);
      }
    },
    [lines, fetchAudioForLine, onActiveSectionChange, stopPlayback, engineMode, streamSourceId, speechLanguage]
  );

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      void playAtIndex(activeIndex, speed, engineMode);
    }
  };

  const handleStep = (delta: number) => {
    const nextIdx = Math.max(0, Math.min(lines.length - 1, activeIndex + delta));
    setActiveIndex(nextIdx);
    onActiveSectionChange?.(lines[nextIdx].sectionIndex);
    if (isPlaying) {
      void playAtIndex(nextIdx, speed, engineMode);
    }
  };

  const handleChangeSpeed = (nextSpeed: (typeof SPEED_OPTIONS)[number]) => {
    setSpeed(nextSpeed);
    if (isPlaying) {
      void playAtIndex(activeIndex, nextSpeed, engineMode);
    }
  };

  const handleChangeEngine = (nextEngine: DubbingEngineMode) => {
    setEngineMode(nextEngine);
    // [V37-A09] Hiển thị đúng nhãn cho cả 3 chế độ kể cả Trình duyệt (0 tải Server)
    setLastProvider(
      nextEngine === "edge"
        ? "Edge Neural"
        : nextEngine === "browser"
          ? "Trình duyệt (0 tải Server)"
          : "Kokoro-VI Offline"
    );
    try {
      localStorage.setItem("lumina_dub_engine", nextEngine);
    } catch {
      // ignore
    }
    if (isPlaying) {
      void playAtIndex(activeIndex, speed, nextEngine);
    }
  };

  if (lines.length === 0) {
    return null;
  }

  const currentLine = lines[Math.min(activeIndex, lines.length - 1)];
  const currentLang = dubbingLanguage(currentLine.text, speechLanguage);
  const activeVoiceMeta = getKokoroVoiceMeta(getVoiceForLine(currentLine));
  const progressPct = Math.round(((activeIndex + 1) / lines.length) * 100);

  return (
    <div
      className="border-b px-3 sm:px-4 py-2.5 space-y-2 shrink-0"
      style={{
        backgroundColor: "var(--bg-secondary)",
        borderColor: "var(--border-default)",
      }}
      data-testid="studio-dubbing-player"
    >
      {/* Hàng điều khiển chính (gọn 1-2 dòng trên mobile 390px) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-sm cursor-pointer transition-colors"
            data-testid="dubbing-play-btn"
          >
            {isLoadingLine ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>
              {isLoadingLine
                ? "Đang tạo giọng · Dừng"
                : isPlaying
                  ? "Tạm dừng"
                  : mode === "comic"
                    ? "Nghe lồng tiếng"
                    : "Nghe truyện"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleStep(-1)}
            disabled={activeIndex === 0}
            className="p-1.5 rounded-lg border disabled:opacity-40 cursor-pointer"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            title="Câu trước"
            aria-label="Câu trước"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => handleStep(1)}
            disabled={activeIndex >= lines.length - 1}
            className="p-1.5 rounded-lg border disabled:opacity-40 cursor-pointer"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            title="Câu tiếp theo"
            aria-label="Câu tiếp theo"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          {isPlaying && (
            <button
              type="button"
              onClick={stopPlayback}
              className="p-1.5 rounded-lg border cursor-pointer"
              style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
              title="Dừng hẳn"
              aria-label="Dừng hẳn"
            >
              <Square className="w-3 h-3 text-red-500" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div
            className="inline-flex items-center rounded-lg border p-0.5 text-[11px] font-bold"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            title="Chọn giọng tự nhiên, ưu tiên giọng cục bộ hoặc dùng giọng trình duyệt"
          >
            {(
              [
                { id: "edge", label: "Tự nhiên" },
                { id: "kokoro", label: supportsLocalSpeech(currentLang) ? "Ưu tiên cục bộ" : "Tự động (mạng)" },
                { id: "browser", label: "Trình duyệt (0 tải)" },
              ] as const
            ).map((eng) => (
              <button
                key={eng.id}
                type="button"
                onClick={() => handleChangeEngine(eng.id)}
                data-testid={`dubbing-engine-${eng.id}`}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  engineMode === eng.id ? "bg-[#E91E8C] text-white" : ""
                }`}
                style={engineMode === eng.id ? undefined : { color: "var(--text-muted)" }}
              >
                {eng.label}
              </button>
            ))}
          </div>

          <select aria-label="Ngôn ngữ lồng tiếng" value={manualLanguage}
            onChange={e => setManualLanguage(e.target.value)}
            className="max-w-32 rounded px-1 py-1 text-xs"
            style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}>
            <option value="">Theo truyện ({dubbingLanguage(currentLine.text, language)})</option>
            {TRANSLATE_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <div
            className="inline-flex items-center rounded-lg border p-0.5 text-[11px] font-bold"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
          >
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => handleChangeSpeed(sp)}
                className={`px-1.5 py-0.5 rounded-md cursor-pointer transition-colors ${
                  speed === sp ? "bg-[#E91E8C] text-white" : ""
                }`}
                style={speed === sp ? undefined : { color: "var(--text-muted)" }}
              >
                {sp}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowLinePicker((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
            title="Mở danh sách câu thoại để bấm nhảy nhanh"
          >
            <ListMusic className="w-3 h-3 text-[#E91E8C]" />
            <span>Câu ({lines.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowVoiceMap((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer"
            style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
          >
            <SlidersHorizontal className="w-3 h-3 text-[#E91E8C]" />
            <span>Vai ({uniqueSpeakers.length})</span>
            {showVoiceMap ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>
        </div>
      </div>

      {/* Thanh phụ đề câu đang đọc + tiến độ + huy hiệu Model cục bộ */}
      <div
        className="rounded-xl border px-3 py-2 space-y-1.5"
        style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <Volume2 className={`w-3.5 h-3.5 shrink-0 ${isPlaying ? "text-[#E91E8C] animate-pulse" : "text-[#E91E8C]"}`} />
            <span className="font-extrabold text-[#E91E8C] truncate">
              {currentLine.speaker}
            </span>
            <span
              className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold border truncate"
              style={{ borderColor: "var(--border-default)", color: "var(--text-muted)" }}
            >
              {currentLang !== "vi" ? getLanguageMeta(currentLang).speechLocale : engineMode === "browser"
                ? "Giọng trình duyệt (0 tải)"
                : engineMode === "edge"
                  ? currentLine.isNarrator
                    ? "Nam trầm"
                    : currentLine.gender === "female"
                      ? "Nữ (Neural)"
                      : "Nam (Neural)"
                  : `Giọng: ${activeVoiceMeta.name}`}
            </span>
            <span
              className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#E91E8C]/10 text-[#E91E8C] shrink-0"
              data-testid="dubbing-emotion-badge"
            >
              {currentLine.emotionLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[10px] font-bold" style={{ color: "var(--text-muted)" }}>
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <Cpu className="w-3 h-3" />
              {lastProvider}
              {lastCached ? " • Cache" : ""}
            </span>
            <span>
              Câu {activeIndex + 1}/{lines.length} • {currentLine.sectionLabel}
            </span>
          </div>
        </div>

        <p
          className="text-xs leading-relaxed line-clamp-2"
          style={{ color: "var(--text-main)" }}
          data-testid="dubbing-active-subtitle"
          data-active-line-id={currentLine.id}
          data-heard={playbackLedger.heardIds.has(currentLine.id) ? "true" : "false"}
          data-failed={playbackLedger.failedIds.has(currentLine.id) ? "true" : "false"}
        >
          {currentLine.text}
        </p>

        {/* Thanh tiến độ bấm nhảy nhanh */}
        <div className="w-full h-1.5 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full bg-[#E91E8C] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {errorMsg && (
          <div role="alert" data-testid="dubbing-error-alert" className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-red-500">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void playAtIndex(activeIndex, speed, engineMode)}
              data-testid="dubbing-retry-btn"
              className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#E91E8C]/15 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white transition-colors cursor-pointer"
            >
              Thử lại câu này
            </button>
          </div>
        )}
      </div>

      {/* Bảng đổi giọng Kokoro-VI Local theo từng nhân vật */}
      {showVoiceMap && (
        <div
          className="rounded-xl border p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2"
          style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
        >
          {uniqueSpeakers.map(({ speaker, defaultVoiceId }) => {
            const currentVoice = voiceOverrides[speaker] || defaultVoiceId;
            return (
              <label
                key={speaker}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-bold truncate max-w-[42%]">{speaker}</span>
                <select
                  value={currentVoice}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVoiceOverrides((prev) => {
                      const next = { ...prev, [speaker]: val };
                      voiceOverridesRef.current = next;
                      try {
                        localStorage.setItem(voiceStorageKey, JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                      return next;
                    });
                  }}
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg text-[11px] font-semibold border focus:outline-none focus:border-[#E91E8C]"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-default)",
                    color: "var(--text-main)",
                  }}
                >
                  {KOKORO_LOCAL_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
      )}

      {/* [V37-A10] Danh sách bấm nhảy thẳng tới câu thoại bất kỳ */}
      {showLinePicker && (
        <div
          className="rounded-xl border p-2 max-h-44 overflow-y-auto space-y-1"
          style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
          data-testid="dubbing-line-picker"
        >
          {lines.map((ln, idx) => {
            const isCurrent = idx === activeIndex;
            const isHeard = playbackLedger.heardIds.has(ln.id);
            const isFailed = playbackLedger.failedIds.has(ln.id);
            return (
              <button
                key={ln.id}
                type="button"
                data-line-id={ln.id}
                data-heard={isHeard ? "true" : "false"}
                data-failed={isFailed ? "true" : "false"}
                onClick={() => {
                  setActiveIndex(idx);
                  onActiveSectionChange?.(ln.sectionIndex);
                  void playAtIndex(idx, speed, engineMode);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] flex items-center gap-2 transition-colors cursor-pointer ${
                  isCurrent
                    ? "bg-[#E91E8C]/15 border border-[#E91E8C]/40 font-bold"
                    : "hover:bg-black/5 dark:hover:bg-white/5"
                }`}
              >
                <span className="text-[10px] font-extrabold text-[#E91E8C] shrink-0">
                  #{idx + 1}
                </span>
                <span className="font-bold shrink-0 max-w-[90px] truncate">{ln.speaker}</span>
                <span className="truncate flex-1" style={{ color: "var(--text-muted)" }}>
                  {ln.text}
                </span>
                {isFailed ? (
                  <span className="text-[10px] font-bold text-red-500 shrink-0">Lỗi</span>
                ) : isHeard ? (
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">Đã nghe</span>
                ) : null}
                <span className="text-[10px] shrink-0 opacity-70">{ln.sectionLabel}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
