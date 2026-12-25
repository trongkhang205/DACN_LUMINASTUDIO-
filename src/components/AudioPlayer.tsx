"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Settings,
  Headphones,
  Heart,
  Loader2,
  ChevronDown,
  ChevronUp,
  X,
  ArrowUpRight,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { AudioSceneVisualizerModal } from "@/components/studio/AudioSceneVisualizerModal";
import { motion, AnimatePresence, useDragControls } from "motion/react";
import { toast } from "sonner";
import {
  EMOTION_MODES,
  EmotionMode,
  KOKORO_VI_VOICE_OPTIONS,
  getKokoroViVoiceLabel,
  getVoicePairForLang,
} from "@/lib/audio-emotion";
import {
  normalizeKaraokeToken,
  tokenizeForKaraoke,
} from "@/lib/karaoke-tokenizer";
import {
  findChunkStartInViewWords,
  computeChunkWordRanges,
  resolveLocalTimeFromMeta,
  findActiveWordAtTime,
} from "@/lib/karaoke-matcher";
import { useWakeLock } from "@/hooks/useWakeLock";
import { useMediaSession } from "@/hooks/useMediaSession";
import {
  claimExclusiveAudioStream,
  subscribeExclusiveAudioStream,
} from "@/lib/studio/dubbing";

const GLOBAL_AUDIO_STREAM_SOURCE_ID = "lumina-global-audio-player";

function dataUrlToBlobUrl(dataUrl: string): string {
  if (!dataUrl || !dataUrl.startsWith("data:")) return dataUrl;
  try {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return dataUrl;
    const header = dataUrl.slice(5, commaIdx);
    const mime = header.split(";")[0] || "audio/wav";
    const b64 = dataUrl.slice(commaIdx + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return dataUrl;
  }
}

function detectClientLang(content: string, hintLang?: string): string {
  if (hintLang?.toLowerCase().split("-")[0] === "ja") return "ja";
  const sample = (content || "").slice(0, 600);
  if (/[\u3040-\u30ff]/.test(sample)) return "ja";
  if (/[\uac00-\ud7af]/.test(sample)) return "ko";
  if (/[\u4e00-\u9fff]/.test(sample)) return hintLang === "zh-TW" ? "zh-TW" : "zh-CN";
  if (/[\u0e00-\u0e7f]/.test(sample)) return "th";
  if (/[\u0400-\u04ff]/.test(sample)) return "ru";
  if (hintLang && hintLang !== "auto") return hintLang;
  if (/[ăđơưạảãằắặẳẵầấậẩẫẹẻẽềếệểễịỉĩọỏõồốộổỗờớợởỡụủũừứựửữỳỵỷỹ]/i.test(sample)) return "vi";
  return "en";
}

interface AudioPlayerProps {
  chapterId: string;
  nextChapterId?: string;
  title: string;
  novelTitle?: string;
  coverImage?: string;
  content: string;
  language?: string;
  onEnded: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  isTranslating?: boolean;
  // [V20-GlobalAudio] Hỗ trợ chế độ Mini-Player nổi khi rời trang chương sang Trang chủ / BXH / Truyện khác
  presentationMode?: "full" | "mini";
  chapterUrl?: string;
  viewingOtherChapter?: { title: string; onSwitch: () => void } | null;
  onPlaybackChange?: (playing: boolean, hasActiveSession: boolean) => void;
  onDismiss?: () => void;
}

export function AudioPlayer({
  chapterId,
  nextChapterId,
  title,
  novelTitle,
  coverImage,
  content,
  language = "auto",
  onEnded,
  onPrev,
  onNext,
  isTranslating = false,
  presentationMode = "full",
  chapterUrl,
  viewingOtherChapter = null,
  onPlaybackChange,
  onDismiss,
}: AudioPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // Mặc định Studio AI (NEURAL): Tiếng Việt dùng Kokoro-Vietnamese 24kHz cục bộ (0 mạng, ~0.4s); 10 tiếng quốc tế dùng Edge-TTS + Kokoro-82M dự phòng!
  const [engine, setEngine] = useState<"NEURAL" | "EDGE" | "GOOGLE">("NEURAL");
  const [gender, setGender] = useState<"female" | "male">("female");
  const [kokoroViVoice, setKokoroViVoice] = useState<string>("kokoro:ngoc_huyen");
  const [emotionMode, setEmotionMode] = useState<EmotionMode>("auto");
  const [multiVoice, setMultiVoice] = useState<boolean>(false);
  const [speed, setSpeed] = useState(1.1);
  const [emotion, setEmotion] = useState("Kể chuyện");
  const [activeEngineBadge, setActiveEngineBadge] = useState<string>("STUDIO AI");
  const [pendingPlayOnTranslate, setPendingPlayOnTranslate] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showVisualizerModal, setShowVisualizerModal] = useState(false);
  const [visualizerExcerpt, setVisualizerExcerpt] = useState("");
  const [settingsChanged, setSettingsChanged] = useState(false);

  const openAudioSceneVisualizer = useCallback(() => {
    const clean = (content || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (clean.length < 15) {
      toast.error("Chương này chưa có đủ nội dung văn bản để hình dung.");
      return;
    }
    // [V37-M16] Tính vị trí thực trên TOÀN CHƯƠNG (qua Karaoke viewIdx hoặc currentChunk / totalChunks) thay vì chỉ % của 1 đoạn ngắn!
    const words = tokenizeForKaraoke(clean, latestLangRef.current || language || "vi");
    let pct = 0;
    if (lastDispatchedViewIdxRef.current > 0 && words.length > 1) {
      pct = Math.max(0, Math.min(1, lastDispatchedViewIdxRef.current / words.length));
    } else {
      const el = audioRef.current;
      const dur = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const cur = el && Number.isFinite(el.currentTime) ? el.currentTime : 0;
      const localPct = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
      const ci = Number((window as any)._currentPlayingIndex ?? 0);
      const chunksArr: any[] = Array.isArray((window as any)._allChunks) ? (window as any)._allChunks : [];
      const totalChunks = Math.max(1, Number(chunksArr[0]?.totalChunks || chunksArr.length || 1));
      pct = Math.max(0, Math.min(1, (ci + localPct) / totalChunks));
    }
    const center = Math.floor(pct * clean.length);
    const start = Math.max(0, center - 300);
    const end = Math.min(clean.length, start + 900);
    setVisualizerExcerpt(clean.slice(start, end).trim());
    setShowVisualizerModal(true);
  }, [content, language]);
  const [autoPlay, setAutoPlay] = useState(false);
  // [V18-BgAudio] Tùy chọn giữ sáng màn hình khi đang nghe (mặc định tắt để khóa màn hình nghe nền tiết kiệm pin)
  const [keepScreenAwake, setKeepScreenAwake] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('light');

  const effectiveLang = detectClientLang(content, language);
  const useKokoroViVoices = effectiveLang === "vi" && engine === "NEURAL";
  const voicePair = getVoicePairForLang(effectiveLang);
  const activeVoiceOption = useKokoroViVoices
    ? {
        id: kokoroViVoice,
        label: getKokoroViVoiceLabel(kokoroViVoice),
        gender: (KOKORO_VI_VOICE_OPTIONS.find((v) => v.id === kokoroViVoice)?.gender || "female") as "female" | "male",
      }
    : gender === "male"
    ? voicePair.male
    : voicePair.female;
  const voice = activeVoiceOption.id;

  useEffect(() => {
    const checkTheme = () => {
      const docTheme = document.documentElement.getAttribute('data-theme');
      if (docTheme === 'light' || docTheme === 'dark') {
        setTheme(docTheme);
        return;
      }
      const saved = localStorage.getItem('lumina_theme');
      if (saved === 'light' || saved === 'dark') {
        setTheme(saved);
        return;
      }
      setTheme(window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    };

    checkTheme();

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.activeTheme) setTheme(detail.activeTheme);
      else if (detail?.theme) setTheme(detail.theme);
      else checkTheme();
    };

    window.addEventListener('lumina-theme-change', handler);

    const observer = new MutationObserver(() => checkTheme());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

    return () => {
      window.removeEventListener('lumina-theme-change', handler);
      observer.disconnect();
    };
  }, []);

  const isDark = theme === 'dark';
  
  useEffect(() => {
    // Chỉ chạy ở client: khôi phục cài đặt tự phát, giọng đọc, engine và chế độ cảm xúc
    const savedAutoPlay = localStorage.getItem("nebula_autoplay") === "true";
    setAutoPlay(savedAutoPlay);
    const savedWake = localStorage.getItem("nebula_keep_awake") === "true";
    setKeepScreenAwake(savedWake);
    const savedGender = localStorage.getItem("nebula_voice_gender");
    if (savedGender === "male" || savedGender === "female") {
      setGender(savedGender);
    }
    const savedKokoroVoice = localStorage.getItem("nebula_kokoro_vi_voice");
    if (savedKokoroVoice && KOKORO_VI_VOICE_OPTIONS.some((v) => v.id === savedKokoroVoice)) {
      setKokoroViVoice(savedKokoroVoice);
    }
    const savedEngine = localStorage.getItem("nebula_audio_engine_v9");
    if (savedEngine === "NEURAL" || savedEngine === "EDGE" || savedEngine === "GOOGLE") {
      setEngine(savedEngine);
    }
    const savedEmotion = localStorage.getItem("nebula_emotion_mode") as EmotionMode | null;
    if (savedEmotion && ["auto", "storyteller", "dramatic", "gentle", "cheerful"].includes(savedEmotion)) {
      setEmotionMode(savedEmotion);
    }
    const savedMultiVoice = localStorage.getItem("nebula_multi_voice_drama") === "true";
    setMultiVoice(savedMultiVoice);
  }, []);
  
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onPrevRef = useRef(onPrev);
  const onNextRef = useRef(onNext);
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onPrevRef.current = onPrev;
    onNextRef.current = onNext;
    onEndedRef.current = onEnded;
  }, [onPrev, onNext, onEnded]);
  const dragControls = useDragControls();
  const isFirstMount = useRef(true);
  const playSessionIdRef = useRef(0);
  const isPlayingRef = useRef(false);
  const isLoadingRef = useRef(false);
  const speedRef = useRef(speed);
  const currentPlayingIndexRef = useRef(-1);
  const chunkStartViewIdxRef = useRef<Map<number, number>>(new Map());
  const chunkBlobUrlsRef = useRef<string[]>([]);
  const prevContentRef = useRef<string>(content);
  const hotSwappingRef = useRef(false);
  const hotSwapDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeLoadSigRef = useRef<string>("");
  const handlePlayRef = useRef<(opts?: { hotSwapFromChunk?: number }) => Promise<void>>(async () => {});
  const blobUrlRef = useRef<string | null>(null);
  const preloadedChunk0Ref = useRef<{ key: string; chunk: any; blobUrl: string } | null>(null);
  const preloadedPoolRef = useRef<Map<string, { key: string; chunk: any; blobUrl: string }>>(new Map());
  const [readyVoices, setReadyVoices] = useState<Record<string, boolean>>({});
  const latestMultiVoiceRef = useRef<boolean>(multiVoice);
  const nextPrewarmedRef = useRef<string>("");
  const pendingSeekMsRef = useRef<number | null>(null);
  // [V18-Fix] Theo dõi mục tiêu tua theo đúng viewIdx & chunkIndex (kể cả khi tua lùi/tiến vào chunk chưa tải hoặc trước khi bấm Play!)
  const pendingSeekTargetRef = useRef<{
    viewIdx: number;
    chunkIndex: number;
    ratioInChunk: number;
  } | null>(null);
  const wasPlayingBeforeTranslateRef = useRef(false);
  const latestContentRef = useRef(content);
  const latestLangRef = useRef(effectiveLang);
  const latestEmotionRef = useRef(emotionMode);
  useEffect(() => {
    latestContentRef.current = content;
    latestLangRef.current = effectiveLang;
    latestEmotionRef.current = emotionMode;
    latestMultiVoiceRef.current = multiVoice;
  }, [content, effectiveLang, emotionMode, multiVoice]);
  const lastDispatchedViewIdxRef = useRef<number>(-1);
  // [V18-Fix2] Khóa chống nháy/tele ngược về đầu chunk trong ~50ms lúc audio.currentTime đang nhảy vị trí seek
  const seekLockUntilRef = useRef<number>(0);
  const seekTargetSecRef = useRef<number | null>(null);
  const constraintsRef = useRef<HTMLDivElement>(null);
  const prewarmKeyRef = useRef<string>("");

  // [V19-Modular] Thuật toán findChunkStartInViewWords, computeChunkWordRanges, resolveLocalTimeFromMeta
  // đã được tách ra pure module @/lib/karaoke-matcher để giảm độ phức tạp & kiểm thử đơn vị 100%.

  const buildPrewarmKey = (
    vId: string,
    eng: string = engine,
    emo: EmotionMode = emotionMode,
    mv: boolean = multiVoice
  ) =>
    `${chapterId}|${vId}|${eng}|${emo}|mv${mv ? 1 : 0}|${content}`;

  const currentPrewarmKey = buildPrewarmKey(voice);

  const ensureUnlockedAudioElement = () => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
    }
    try {
      (audioRef.current as any).playsInline = true;
      audioRef.current.setAttribute("playsinline", "true");
      audioRef.current.setAttribute("webkit-playsinline", "true");
    } catch {}
    return audioRef.current;
  };

  const revokeSessionBlobs = () => {
    const keepUrls = new Set<string>();
    if (preloadedChunk0Ref.current?.blobUrl) keepUrls.add(preloadedChunk0Ref.current.blobUrl);
    preloadedPoolRef.current.forEach((v) => {
      if (v?.blobUrl) keepUrls.add(v.blobUrl);
    });
    for (const url of chunkBlobUrlsRef.current) {
      if (url && url.startsWith("blob:") && !keepUrls.has(url)) {
        try { URL.revokeObjectURL(url); } catch {}
      }
    }
    chunkBlobUrlsRef.current = [];
  };

  const stopActiveSession = (clearSrc: boolean = false, clearGlobals: boolean = false) => {
    playSessionIdRef.current += 1;
    activeLoadSigRef.current = "";
    lastDispatchedViewIdxRef.current = -1;
    if (clearGlobals && typeof window !== "undefined") {
      (window as any).NEBULA_AUDIO_METADATA = [];
      (window as any)._allChunks = [];
      (window as any)._currentPlayingIndex = -1;
      (window as any)._lastVIdx = 0;
    }
    if (hotSwapDebounceRef.current) {
      clearTimeout(hotSwapDebounceRef.current);
      hotSwapDebounceRef.current = null;
    }
    if ((window as any)._audioAbortController) {
      try { (window as any)._audioAbortController.abort(); } catch {}
      (window as any)._audioAbortController = null;
    }
    if ((window as any)._karaokeRafId) {
      cancelAnimationFrame((window as any)._karaokeRafId);
      (window as any)._karaokeRafId = null;
    }
    if (audioRef.current) {
      if ((audioRef.current as any)._progressHandler) {
        audioRef.current.removeEventListener("timeupdate", (audioRef.current as any)._progressHandler);
        (audioRef.current as any)._progressHandler = null;
      }
      audioRef.current.oncanplay = null;
      audioRef.current.onloadeddata = null;
      audioRef.current.onloadedmetadata = null;
      audioRef.current.onerror = null;
      audioRef.current.onended = null;
      audioRef.current.pause();
      if (clearSrc) {
        audioRef.current.removeAttribute("src");
        try { audioRef.current.load(); } catch {}
      }
    }
    revokeSessionBlobs();
  };

  // Đồng bộ ref cho các callback bất đồng bộ
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => { isLoadingRef.current = isLoading; }, [isLoading]);
  useEffect(() => {
    speedRef.current = speed;
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  const putPreloadedPool = (key: string, entry: { key: string; chunk: any; blobUrl: string }) => {
    const pool = preloadedPoolRef.current;
    if (pool.has(key)) {
      const old = pool.get(key);
      if (old?.blobUrl && old.blobUrl !== entry.blobUrl && old.blobUrl.startsWith("blob:")) {
        try { URL.revokeObjectURL(old.blobUrl); } catch {}
      }
      pool.delete(key);
    }
    pool.set(key, entry);
    // Giới hạn tối đa 8 Blob URL trong RAM (LRU) -> chống rò rỉ bộ nhớ nếu spam đổi 12 ngôn ngữ liên tục!
    while (pool.size > 8) {
      const oldestKey = pool.keys().next().value;
      if (!oldestKey) break;
      const oldest = pool.get(oldestKey);
      pool.delete(oldestKey);
      if (oldest?.blobUrl && oldest.blobUrl.startsWith("blob:") && preloadedChunk0Ref.current?.blobUrl !== oldest.blobUrl) {
        try { URL.revokeObjectURL(oldest.blobUrl); } catch {}
      }
    }
  };

  useEffect(() => {
    if (isFirstMount.current) return;
    if (hotSwapDebounceRef.current) {
      clearTimeout(hotSwapDebounceRef.current);
      hotSwapDebounceRef.current = null;
    }
    // Khi đang dịch stream từng đoạn -> KHÔNG ngắt/khởi động lại liên tục hàng chục lần! Chờ dịch xong hẳn mới nạp Audio 1 lần.
    if (isTranslating) {
      return;
    }
    const contentChanged = prevContentRef.current !== content;
    prevContentRef.current = content;

    const wasActive =
      isPlayingRef.current ||
      isLoadingRef.current ||
      hotSwappingRef.current ||
      wasPlayingBeforeTranslateRef.current;
    if (contentChanged) {
      currentPlayingIndexRef.current = -1;
      chunkStartViewIdxRef.current.clear();
      pendingSeekTargetRef.current = null;
      pendingSeekMsRef.current = null;
    }
    const resumeChunkIdx = !contentChanged && currentPlayingIndexRef.current >= 0
      ? currentPlayingIndexRef.current
      : 0;

    // Giữ nguyên phần tử <audio> (clearSrc=false) để KHÔNG làm mất quyền phát tự động trên trình duyệt di động!
    // [V18-Fix] Khi đổi ngôn ngữ/nội dung mới -> xóa sạch NEBULA_AUDIO_METADATA & _allChunks cũ để click tua không đọc nhầm ngôn ngữ trước!
    stopActiveSession(false, contentChanged);

    if (wasActive && content.trim().length >= 20) {
      wasPlayingBeforeTranslateRef.current = false;
      // CHỐNG SPAM ĐỔI CÀI ĐẶT / GIỌNG LIÊN TỤC: gom mọi cú click trong 180ms thành ĐÚNG 1 yêu cầu duy nhất!
      hotSwappingRef.current = true;
      setSettingsChanged(false);
      setIsPlaying(false);
      isPlayingRef.current = false;
      setIsLoading(true);
      isLoadingRef.current = true;
      hotSwapDebounceRef.current = setTimeout(() => {
        hotSwapDebounceRef.current = null;
        void handlePlayRef.current({ hotSwapFromChunk: resumeChunkIdx });
      }, 180);
      return () => {
        if (hotSwapDebounceRef.current) {
          clearTimeout(hotSwapDebounceRef.current);
          hotSwapDebounceRef.current = null;
        }
      };
    }

    wasPlayingBeforeTranslateRef.current = false;
    hotSwappingRef.current = false;
    setSettingsChanged(true);
    setIsPlaying(false);
    setIsLoading(false);
    isPlayingRef.current = false;
    isLoadingRef.current = false;
  }, [voice, engine, emotionMode, multiVoice, content, isTranslating]);

  // ── Pre-Warm ngầm Chunk 0 (+ inline Blob URL RAM -> bấm Play phát liền <15ms!) + Chunk 1 ──
  useEffect(() => {
    if (!chapterId || !content || content.trim().length < 20 || isTranslating || isPlaying || isLoading || hotSwappingRef.current) return;
    if (prewarmKeyRef.current === currentPrewarmKey) return;

    let cancelled = false;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      prewarmKeyRef.current = currentPrewarmKey;
      fetch(`/api/translation/audio/${chapterId}?prewarm=1&inline=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          voice,
          gender: activeVoiceOption.gender,
          speed: 1.0,
          engine,
          language,
          emotionMode,
          multiVoice,
          prewarm: true,
          inline: true,
          text: content,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || ac.signal.aborted || !data?.chunk0?.audio) return;
          const nextBlob = dataUrlToBlobUrl(data.chunk0.audio);
          if (preloadedChunk0Ref.current?.blobUrl && preloadedChunk0Ref.current.blobUrl.startsWith("blob:")) {
            const oldUrl = preloadedChunk0Ref.current.blobUrl;
            const stillInPool = Array.from(preloadedPoolRef.current.values()).some((v) => v.blobUrl === oldUrl);
            if (!stillInPool) URL.revokeObjectURL(oldUrl);
          }
          const entry = {
            key: currentPrewarmKey,
            chunk: data.chunk0,
            blobUrl: nextBlob,
          };
          preloadedChunk0Ref.current = entry;
          putPreloadedPool(currentPrewarmKey, entry);
          setReadyVoices((prev) => ({ ...prev, [voice]: true }));
          if (data.chunk0.emotionLabel) setEmotion(data.chunk0.emotionLabel);
          if (data.chunk0.engine) {
            const eng = String(data.chunk0.engine);
            if (eng.startsWith("kokoro:")) setActiveEngineBadge("KOKORO 24K");
            else if (eng.startsWith("kokoro-multi:")) setActiveEngineBadge("KOKORO");
            else if (eng.startsWith("piper:")) setActiveEngineBadge("PIPER");
            else if (eng.startsWith("edge:")) setActiveEngineBadge("EDGE");
            else if (eng.startsWith("gtts:")) setActiveEngineBadge("GTTS");
          }
        })
        .catch(() => {});
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      ac.abort();
    };
  }, [chapterId, voice, activeVoiceOption.gender, engine, emotionMode, multiVoice, language, content, isTranslating, isPlaying, isLoading, currentPrewarmKey]);

  // ── Smart Bounded Preload (V15): Trong lúc đang nghe giọng mặc định, tải ngầm Chunk 0 của 2 giọng thay thế gần nhất
  //    (nối tiếp nhau, 0 nghẽn CPU, tự Abort nếu user spam đổi cài đặt!) để mở Cài đặt đổi giọng phát liền < 50ms! ──
  useEffect(() => {
    if (!isPlaying || isTranslating || !chapterId || !content || content.trim().length < 20) return;
    let cancelled = false;
    const ac = new AbortController();
    const altCandidates = useKokoroViVoices
      ? KOKORO_VI_VOICE_OPTIONS.filter((v) => v.id !== voice).slice(0, 2).map((v) => ({ id: v.id, gender: v.gender }))
      : [gender === "male" ? voicePair.female : voicePair.male];

    const timer = setTimeout(async () => {
      for (const alt of altCandidates) {
        if (cancelled || ac.signal.aborted) return;
        const altKey = buildPrewarmKey(alt.id);
        if (preloadedPoolRef.current.has(altKey)) {
          setReadyVoices((prev) => (prev[alt.id] ? prev : { ...prev, [alt.id]: true }));
          continue;
        }
        try {
          const r = await fetch(`/api/translation/audio/${chapterId}?prewarm=1&inline=1`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: ac.signal,
            body: JSON.stringify({
              voice: alt.id,
              gender: alt.gender,
              speed: 1.0,
              engine,
              language,
              emotionMode,
              multiVoice,
              prewarm: true,
              inline: true,
              text: content,
            }),
          });
          if (!r.ok || cancelled || ac.signal.aborted) continue;
          const data = await r.json();
          if (cancelled || ac.signal.aborted || !data?.chunk0?.audio) continue;
          const bUrl = dataUrlToBlobUrl(data.chunk0.audio);
          putPreloadedPool(altKey, { key: altKey, chunk: data.chunk0, blobUrl: bUrl });
          setReadyVoices((prev) => ({ ...prev, [alt.id]: true }));
        } catch {}
      }
    }, 1800);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      ac.abort();
    };
  }, [isPlaying, isTranslating, chapterId, voice, gender, engine, emotionMode, multiVoice, language, content, useKokoroViVoices]);

  // ── Tự phát ngay khi dịch xong nếu người dùng đang nghe hoặc đã bấm Play lúc đang dịch ──
  useEffect(() => {
    if (isTranslating && (isPlaying || isPlayingRef.current || isLoadingRef.current || hotSwappingRef.current)) {
      wasPlayingBeforeTranslateRef.current = true;
      stopActiveSession(false, true);
      setIsPlaying(false);
      isPlayingRef.current = false;
      setIsLoading(false);
      isLoadingRef.current = false;
      hotSwappingRef.current = false;
      setPendingPlayOnTranslate(true);
    }
  }, [isTranslating, isPlaying]);

  useEffect(() => {
    if (pendingPlayOnTranslate && !isTranslating && content.trim().length > 20) {
      setPendingPlayOnTranslate(false);
      const t = setTimeout(() => {
        if (!isPlayingRef.current && !isLoadingRef.current && !hotSwappingRef.current) {
          void handlePlayRef.current();
        }
      }, 150);
      return () => clearTimeout(t);
    }
  }, [pendingPlayOnTranslate, isTranslating, content]);

  // ── Cleanup khi chuyển chương hoặc unmount ───────────────────────────────
  useEffect(() => {
    if (hotSwapDebounceRef.current) {
      clearTimeout(hotSwapDebounceRef.current);
      hotSwapDebounceRef.current = null;
    }
    stopActiveSession(true);
    currentPlayingIndexRef.current = -1;
    chunkStartViewIdxRef.current.clear();
    hotSwappingRef.current = false;
    setIsPlaying(false);
    setIsLoading(false);
    setSettingsChanged(false);
    isPlayingRef.current = false;
    isLoadingRef.current = false;
    
    // [V18-GĐ2] Giữ nguyên isFirstMount=true trong 150ms đầu để localStorage hydration không trigger false settingsChanged!
    // (Sau 150ms, timer ở effect [] sẽ hạ isFirstMount về false)

    // Revoke Blob URL cũ để giải phóng bộ nhớ
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }

    // Cleanup khi unmount component (dọn sạch cả biến global window._* tránh rò rỉ bộ nhớ)
    return () => {
      if (hotSwapDebounceRef.current) {
        clearTimeout(hotSwapDebounceRef.current);
        hotSwapDebounceRef.current = null;
      }
      stopActiveSession(true);
      try {
        delete (window as any)._allChunks;
        delete (window as any)._playChunk;
        delete (window as any).NEBULA_AUDIO_METADATA;
        delete (window as any)._currentPlayingIndex;
        delete (window as any)._lastVIdx;
      } catch {}
      if (audioRef.current) {
        try {
          audioRef.current.pause();
          audioRef.current.removeAttribute("src");
        } catch {}
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      if (preloadedChunk0Ref.current?.blobUrl && preloadedChunk0Ref.current.blobUrl.startsWith("blob:")) {
        URL.revokeObjectURL(preloadedChunk0Ref.current.blobUrl);
        preloadedChunk0Ref.current = null;
      }
      preloadedPoolRef.current.forEach((v) => {
        if (v?.blobUrl && v.blobUrl.startsWith("blob:")) {
          try { URL.revokeObjectURL(v.blobUrl); } catch {}
        }
      });
      preloadedPoolRef.current.clear();
      setReadyVoices({});
    };
  }, [chapterId]);

  // Đánh dấu lần đầu mount xong sau khi hydrate xong localStorage
  useEffect(() => {
    const t = setTimeout(() => { isFirstMount.current = false; }, 150);
    return () => clearTimeout(t);
  }, []);

  // ═══ [V19-Modular] Media Session API & Wake Lock đã tách sang hooks độc lập ═══
  const onMediaPlay = useCallback(() => {
    claimExclusiveAudioStream(GLOBAL_AUDIO_STREAM_SOURCE_ID);
    ensureUnlockedAudioElement();
    if (audioRef.current?.src && audioRef.current.paused && !audioRef.current.ended) {
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
          isPlayingRef.current = true;
        })
        .catch(() => {
          void handlePlayRef.current();
        });
    } else {
      void handlePlayRef.current();
    }
  }, []);

  const onMediaPause = useCallback(() => {
    audioRef.current?.pause();
    setIsPlaying(false);
    isPlayingRef.current = false;
  }, []);

  const onMediaStop = useCallback(() => {
    stopActiveSession(false);
    setIsPlaying(false);
    isPlayingRef.current = false;
  }, []);

  const onMediaPrev = useCallback(() => {
    onPrevRef.current?.();
  }, []);

  const onMediaNext = useCallback(() => {
    onNextRef.current?.();
  }, []);

  const { updateMediaSessionPosition } = useMediaSession({
    audioRef,
    speedRef,
    isPlaying,
    speed,
    title,
    novelTitle,
    coverImage,
    chapterId,
    hasPrev: Boolean(onPrev),
    hasNext: Boolean(onNext),
    onPlayAction: onMediaPlay,
    onPauseAction: onMediaPause,
    onStopAction: onMediaStop,
    onPrevAction: onMediaPrev,
    onNextAction: onMediaNext,
  });

  // ═══ [V18-BgAudio] Tự đồng bộ lại chữ Karaoke & cuộn đúng vị trí ngay khi mở lại màn hình / quay về tab ═══
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const el = audioRef.current;
      if (!el || el.paused || el.ended) return;
      const metadata: any[] = Array.isArray((window as any).NEBULA_AUDIO_METADATA)
        ? (window as any).NEBULA_AUDIO_METADATA
        : [];
      const ci = (window as any)._currentPlayingIndex ?? -1;
      const chunks: any[] = Array.isArray((window as any)._allChunks) ? (window as any)._allChunks : [];
      const chunk = chunks.find((c: any) => c.chunkIndex === ci);
      if (!chunk || metadata.length === 0) return;

      const currentMs = (chunk.baseOffset || 0) + (el.currentTime || 0) * 1000;
      const chunkMeta = metadata.filter((m: any) => m.chunkIndex === ci);
      const hit = findActiveWordAtTime(chunkMeta, currentMs);
      if (hit && typeof hit.viewIdx === "number") {
        lastDispatchedViewIdxRef.current = hit.viewIdx;
        window.dispatchEvent(new CustomEvent("nebula-word-sync", { detail: { index: hit.viewIdx } }));
        document.getElementById(`word-${hit.viewIdx}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      updateMediaSessionPosition();
    };

    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [updateMediaSessionPosition]);

  useWakeLock(keepScreenAwake && isPlaying);

  // ═══ [V20-GlobalAudio] Đồng bộ trạng thái phát lên GlobalAudioContext + tự bắt lại Karaoke khi quay về chương ═══
  const prevPresentationRef = useRef(presentationMode);
  const presentationSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const hasSession = Boolean(isPlaying || isLoading || audioRef.current?.src);
    onPlaybackChange?.(isPlaying, hasSession);
  }, [isPlaying, isLoading, onPlaybackChange]);

  useEffect(() => {
    const prevMode = prevPresentationRef.current;
    prevPresentationRef.current = presentationMode;
    if (presentationSyncTimerRef.current) {
      clearTimeout(presentationSyncTimerRef.current);
      presentationSyncTimerRef.current = null;
    }
    if (prevMode === "mini" && presentationMode === "full") {
      const el = audioRef.current;
      if (!el || el.ended) return;
      const metadata: any[] = Array.isArray((window as any).NEBULA_AUDIO_METADATA)
        ? (window as any).NEBULA_AUDIO_METADATA
        : [];
      const ci = (window as any)._currentPlayingIndex ?? -1;
      const chunks: any[] = Array.isArray((window as any)._allChunks) ? (window as any)._allChunks : [];
      const chunk = chunks.find((c: any) => c.chunkIndex === ci);
      if (!chunk || metadata.length === 0) return;
      const currentMs = (chunk.baseOffset || 0) + (el.currentTime || 0) * 1000;
      const chunkMeta = metadata.filter((m: any) => m.chunkIndex === ci);
      const hit = findActiveWordAtTime(chunkMeta, currentMs);
      if (hit && typeof hit.viewIdx === "number") {
        lastDispatchedViewIdxRef.current = hit.viewIdx;
        presentationSyncTimerRef.current = setTimeout(() => {
          presentationSyncTimerRef.current = null;
          window.dispatchEvent(new CustomEvent("nebula-word-sync", { detail: { index: hit.viewIdx } }));
          document.getElementById(`word-${hit.viewIdx}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 140);
      }
    }
    return () => {
      if (presentationSyncTimerRef.current) {
        clearTimeout(presentationSyncTimerRef.current);
        presentationSyncTimerRef.current = null;
      }
    };
  }, [presentationMode]);

  const handleStopAndDismiss = useCallback(() => {
    stopActiveSession(true);
    setIsPlaying(false);
    isPlayingRef.current = false;
    setIsLoading(false);
    isLoadingRef.current = false;
    onPlaybackChange?.(false, false);
    onDismiss?.();
  }, [onDismiss, onPlaybackChange]);

  const stopActiveSessionOnExclusiveRef = useRef(stopActiveSession);
  useEffect(() => {
    stopActiveSessionOnExclusiveRef.current = stopActiveSession;
  });

  useEffect(() => {
    return subscribeExclusiveAudioStream(GLOBAL_AUDIO_STREAM_SOURCE_ID, () => {
      stopActiveSessionOnExclusiveRef.current(false);
      setIsPlaying(false);
      isPlayingRef.current = false;
      setIsLoading(false);
      isLoadingRef.current = false;
    });
  }, []);

  // Lắng nghe sự kiện force-play từ ChapterReadView (sau khi auto-translate xong hoặc chuyển chương tự động)
  useEffect(() => {
    const forcePlay = () => {
      const txt = (latestContentRef.current || "").trim();
      if (!txt || txt.startsWith("Đang tải bản dịch")) return;
      if (!isPlayingRef.current && !isLoadingRef.current) {
         void handlePlayRef.current();
      }
    };
    window.addEventListener("nebula-force-play", forcePlay);
    return () => window.removeEventListener("nebula-force-play", forcePlay);
  }, []);

  // ── Nhận tín hiệu Click-to-Seek từ Karaoke (chính xác tới từng chữ — lùi/tiến/chunk chưa tải/đủ 11 ngôn ngữ!) ──
  // ═══ [V18-Fix] Toàn bộ logic Click-to-Seek dùng `viewIdx` + `chunkWordRanges` dùng chung 1-1 với Backend ═══
  useEffect(() => {
     const handleSeek = (e: any) => {
        const detail = e?.detail || {};
        const rawOffsetMs = detail.offsetMs;
        const viewIdx = typeof detail.viewIdx === "number" && detail.viewIdx >= 0 ? detail.viewIdx : null;
        const hintChunkIndex = typeof detail.chunkIndex === "number" && detail.chunkIndex >= 0 ? detail.chunkIndex : null;

        if (viewIdx === null && (typeof rawOffsetMs !== "number" || !Number.isFinite(rawOffsetMs) || rawOffsetMs < 0)) {
          return;
        }
        ensureUnlockedAudioElement();

        const curContent = latestContentRef.current || "";
        const curLang = latestLangRef.current || "vi";
        const curEmo = latestEmotionRef.current || "auto";
        if (curContent.trim().length < 5) return;

        const metadata: any[] = Array.isArray((window as any).NEBULA_AUDIO_METADATA)
          ? (window as any).NEBULA_AUDIO_METADATA
          : [];
        const loadedChunks: any[] = Array.isArray((window as any)._allChunks)
          ? (window as any)._allChunks
          : [];

        // 1. Tính phạm vi từ [startWord, endWord) chuẩn xác của mọi chunk 0..N-1 (đồng bộ cả chế độ Radio Drama multiVoice!)
        const ranges = computeChunkWordRanges(curContent, curLang, curEmo, latestMultiVoiceRef.current);
        let targetChunkIndex: number | null = hintChunkIndex;
        let ratioInChunk = 0;

        if (viewIdx !== null && ranges.length > 0) {
          // Ưu tiên kiểm tra xem viewIdx có nằm trong khoảng thực tế của một chunk đã tải sẵn không
          let matchedLoadedChunkIdx: number | null = null;
          if (metadata.length > 0) {
            const exactM = metadata.find((m: any) => m.viewIdx === viewIdx);
            if (exactM && typeof exactM.chunkIndex === "number") {
              matchedLoadedChunkIdx = exactM.chunkIndex;
            } else {
              // Kiểm tra theo dải [minViewIdx..maxViewIdx] của từng chunk đã nạp
              const byChunk = new Map<number, { min: number; max: number }>();
              for (let i = 0; i < metadata.length; i++) {
                const m = metadata[i];
                if (typeof m.chunkIndex !== "number" || typeof m.viewIdx !== "number") continue;
                const cur = byChunk.get(m.chunkIndex);
                if (!cur) byChunk.set(m.chunkIndex, { min: m.viewIdx, max: m.viewIdx });
                else {
                  if (m.viewIdx < cur.min) cur.min = m.viewIdx;
                  if (m.viewIdx > cur.max) cur.max = m.viewIdx;
                }
              }
              for (const [ci, bounds] of byChunk.entries()) {
                if (viewIdx >= bounds.min && viewIdx <= bounds.max) {
                  matchedLoadedChunkIdx = ci;
                  break;
                }
              }
            }
          }

          const plannedRange =
            ranges.find((r) => viewIdx >= r.startWord && viewIdx < r.endWord) ||
            (viewIdx >= ranges[ranges.length - 1].endWord ? ranges[ranges.length - 1] : ranges[0]);

          targetChunkIndex = matchedLoadedChunkIdx !== null ? matchedLoadedChunkIdx : plannedRange.chunkIndex;
          const refRange = ranges[targetChunkIndex] || plannedRange;
          ratioInChunk =
            refRange.wordCount > 1
              ? Math.max(0, Math.min(0.95, (viewIdx - refRange.startWord) / refRange.wordCount))
              : 0;
        } else if (typeof rawOffsetMs === "number" && metadata.length > 0) {
          const fallbackMeta =
            metadata.find((m: any) => m.offset >= rawOffsetMs) || metadata[metadata.length - 1];
          if (fallbackMeta && typeof fallbackMeta.chunkIndex === "number") {
            targetChunkIndex = fallbackMeta.chunkIndex;
          }
        }

        if (targetChunkIndex === null) {
          targetChunkIndex = 0;
        }

        const targetChunk = loadedChunks.find((c: any) => c.chunkIndex === targetChunkIndex && !c.failed && c.audio);

        // 2. Nếu chunk đích ĐÃ CÓ SẴN trong RAM -> tua tức thì (<20ms) không cần tải lại!
        if (targetChunk && (window as any)._playChunk) {
          pendingSeekMsRef.current = null;
          pendingSeekTargetRef.current = null;

          const baseOffset = targetChunk.baseOffset || 0;
          const chunkDurMs = Number(targetChunk.durationMs) || 4000;
          const chunkMeta = metadata.filter((m: any) => m.chunkIndex === targetChunkIndex);

          let targetLocalTime = 0;
          if (viewIdx !== null) {
            targetLocalTime = resolveLocalTimeFromMeta(chunkMeta, baseOffset, chunkDurMs, viewIdx, ratioInChunk);
          } else if (typeof rawOffsetMs === "number") {
            targetLocalTime = Math.max(0, (rawOffsetMs - baseOffset) / 1000);
          }

          if (viewIdx !== null) {
            lastDispatchedViewIdxRef.current = viewIdx;
            window.dispatchEvent(new CustomEvent("nebula-word-sync", { detail: { index: viewIdx } }));
          }

          const currentPlayingIndex = (window as any)._currentPlayingIndex;
          const el = audioRef.current;
          if (el && currentPlayingIndex === targetChunkIndex && el.src && el.readyState >= 1) {
            const dur = el.duration;
            const safeSec = isFinite(dur) && dur > 0.15 ? Math.min(Math.max(0, targetLocalTime), Math.max(0, dur - 0.12)) : Math.max(0, targetLocalTime);
            // [V18-Fix2] Khóa karaokeLoop trong lúc trình duyệt đang hoàn tất seek để tuyệt đối không nháy ngược về vị trí cũ!
            seekTargetSecRef.current = safeSec;
            seekLockUntilRef.current = Date.now() + 650;
            try {
              el.currentTime = safeSec;
            } catch {}
            if (el.paused) {
              el.play().then(() => {
                setIsPlaying(true);
                isPlayingRef.current = true;
              }).catch(() => {});
            }
          } else {
            seekTargetSecRef.current = Math.max(0, targetLocalTime);
            seekLockUntilRef.current = Date.now() + 900;
            void (window as any)._playChunk(targetChunkIndex, targetLocalTime);
            setIsPlaying(true);
            isPlayingRef.current = true;
          }
          return;
        }

        // 3. Nếu chunk đích CHƯA TẢI (người đọc bấm tua sang đoạn sau khi đang stream, tua lùi về chunk 0..k-1 sau hot-swap, hoặc bấm chữ trước khi ấn Play!)
        // -> Nhảy thẳng luồng stream tới đúng `targetChunkIndex` và phát ngay từ chính chữ vừa bấm!
        pendingSeekMsRef.current = typeof rawOffsetMs === "number" ? rawOffsetMs : null;
        pendingSeekTargetRef.current = {
          viewIdx: viewIdx ?? 0,
          chunkIndex: targetChunkIndex,
          ratioInChunk,
        };
        if (viewIdx !== null) {
          lastDispatchedViewIdxRef.current = viewIdx;
          window.dispatchEvent(new CustomEvent("nebula-word-sync", { detail: { index: viewIdx } }));
        }
        setIsLoading(true);
        isLoadingRef.current = true;
        void handlePlayRef.current({ hotSwapFromChunk: targetChunkIndex });
     };
     window.addEventListener("nebula-audio-seek", handleSeek);
     return () => window.removeEventListener("nebula-audio-seek", handleSeek);
  }, []);

  // ── Fetch audio và phát (hỗ trợ cả phát mới lẫn đổi giọng liền mạch giữa chương!) ──
  const handlePlay = async (opts?: { hotSwapFromChunk?: number }) => {
    const hotSwapChunk =
      typeof opts?.hotSwapFromChunk === "number" && opts.hotSwapFromChunk >= 0
        ? opts.hotSwapFromChunk
        : -1;
    const isHotSwap = hotSwapChunk >= 0;
    const loadSig = `${chapterId}|${voice}|${engine}|${emotionMode}|${language}|${content.length}|${hotSwapChunk}`;

    // Chống spam bấm Play liên tục 5 lần khi đúng cấu hình đó đang tải dở
    if (!isHotSwap && isLoadingRef.current && activeLoadSigRef.current === loadSig) {
      return;
    }

    if (!isHotSwap && audioRef.current?.src && !audioRef.current.ended && !settingsChanged) {
      claimExclusiveAudioStream(GLOBAL_AUDIO_STREAM_SOURCE_ID);
      audioRef.current.play().then(() => {
        setIsPlaying(true);
        isPlayingRef.current = true;
      }).catch(() => {});
      return;
    }

    // Luôn ngắt hoàn toàn phiên phát / stream cũ trước khi mở phiên mới!
    claimExclusiveAudioStream(GLOBAL_AUDIO_STREAM_SOURCE_ID);
    stopActiveSession(false);
    activeLoadSigRef.current = loadSig;
    const sessionId = playSessionIdRef.current;

    let spinnerTimer: ReturnType<typeof setTimeout> | null = null;
    let streamFinished = false;
    try {
      setSettingsChanged(false);

      const abortController = new AbortController();
      (window as any)._audioAbortController = abortController;

      let accumulatedMetadata: any[] = [];
      const allChunks: any[] = [];
      let currentPlayingIndex = -1;
      let waitingForChunkIndex = -1;

      (window as any).NEBULA_AUDIO_METADATA = [];

      if (!audioRef.current) {
        audioRef.current = new Audio();
      }
      const audio = audioRef.current;

      // Đọc tiến độ đã lưu (chỉ áp dụng khi bắt đầu mới, KHÔNG áp dụng khi đang đổi giọng giữa chương)
      let globalResumeMs = -1;
      if (!isHotSwap) {
        const savedProgressRaw = localStorage.getItem(`nebula_audio_progress_${chapterId}`);
        if (savedProgressRaw) {
          const val = parseFloat(savedProgressRaw);
          if (!isNaN(val) && val > 2000) {
            globalResumeMs = val;
          }
        }
      }

      const toSessionChunk = (rawChunk: any) => {
        if (!rawChunk || !rawChunk.audio || rawChunk.failed) return rawChunk;
        if (typeof rawChunk.audio === "string" && rawChunk.audio.startsWith("data:")) {
          const bUrl = dataUrlToBlobUrl(rawChunk.audio);
          if (bUrl.startsWith("blob:")) {
            chunkBlobUrlsRef.current.push(bUrl);
          }
          return { ...rawChunk, audio: bUrl };
        }
        return rawChunk;
      };

      const playChunk = async (index: number, startTimeSec: number = 0) => {
        if (sessionId !== playSessionIdRef.current) return;

        const targetChunk = allChunks.find(c => c.chunkIndex === index);
        if (!targetChunk) {
           waitingForChunkIndex = index;
           if (!streamFinished) {
             setIsLoading(true);
             isLoadingRef.current = true;
           }
           return;
        }
        
        if (targetChunk.failed || !targetChunk.audio) {
           console.warn(`Chunk ${index} failed, advancing cleanly...`);
           currentPlayingIndex = index;
           currentPlayingIndexRef.current = index;
           (window as any)._currentPlayingIndex = index;
           const nextIndex = index + 1;
           if (nextIndex >= targetChunk.totalChunks) {
              setIsLoading(false);
              setIsPlaying(false);
              isLoadingRef.current = false;
              isPlayingRef.current = false;
              toast.error("Một số đoạn âm thanh không tải được.");
           } else if (allChunks.some(c => c.chunkIndex === nextIndex)) {
              playChunk(nextIndex);
           } else {
              waitingForChunkIndex = nextIndex;
              if (!streamFinished) {
                setIsLoading(true);
                isLoadingRef.current = true;
              }
           }
           return;
        }
        
        waitingForChunkIndex = -1;
        hotSwappingRef.current = false;
        if (spinnerTimer) {
          clearTimeout(spinnerTimer);
          spinnerTimer = null;
        }
        setIsLoading(false);
        isLoadingRef.current = false;
        currentPlayingIndex = index;
        currentPlayingIndexRef.current = index;
        (window as any)._currentPlayingIndex = index;
        (audio as any)._currentChunkBaseOffset = targetChunk.baseOffset ?? 0;

        // Cập nhật Live Emotion Sync HUD & nhãn Engine thực tế
        if (targetChunk.emotionLabel) {
          setEmotion(targetChunk.emotionLabel);
        }
        if (targetChunk.engine) {
          const eng = String(targetChunk.engine);
          if (eng.startsWith("kokoro:")) setActiveEngineBadge("KOKORO 24K");
          else if (eng.startsWith("kokoro-multi:")) setActiveEngineBadge("KOKORO");
          else if (eng.startsWith("piper:")) setActiveEngineBadge("PIPER");
          else if (eng.startsWith("edge:")) setActiveEngineBadge("EDGE");
          else if (eng.startsWith("fpt:")) setActiveEngineBadge("FPT");
          else if (eng.startsWith("gtts:")) setActiveEngineBadge("GTTS");
        }

        // Next-Chapter Lookahead Pre-Warm (gắn key kèm giọng/engine/multiVoice để đổi cài đặt vẫn prewarm lại chuẩn!)
        const prewarmKey = `${nextChapterId}|${voice}|${engine}|${multiVoice}`;
        if (
          nextChapterId &&
          targetChunk.totalChunks > 0 &&
          index >= targetChunk.totalChunks - 1 &&
          nextPrewarmedRef.current !== prewarmKey
        ) {
          nextPrewarmedRef.current = prewarmKey;
          setTimeout(() => {
            if (sessionId !== playSessionIdRef.current) return;
            fetch(`/api/translation/audio/${nextChapterId}?prewarm=1`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                voice,
                gender: activeVoiceOption.gender,
                speed: 1.0,
                engine,
                language,
                emotionMode,
                multiVoice,
                prewarm: true,
              }),
            }).catch(() => {});
          }, 1500);
        }
        
        // Xóa sạch handler cũ TRƯỚC khi nạp src mới để tuyệt đối không đụng race condition readyState của chunk trước!
        audio.oncanplay = null;
        audio.onloadeddata = null;
        audio.onerror = null;
        audio.onended = null;

        let started = false;
        let seekApplied = false;
        if (startTimeSec > 0) {
          seekTargetSecRef.current = startTimeSec;
          seekLockUntilRef.current = Date.now() + 900;
        } else {
          seekTargetSecRef.current = null;
          seekLockUntilRef.current = 0;
        }
        const applyTargetSeek = () => {
           const dur = audio.duration;
           if (!isFinite(dur) || dur <= 0) {
             if (startTimeSec <= 0) {
               try { audio.currentTime = 0; seekApplied = true; } catch {}
             }
             return;
           }
           const safeSec = startTimeSec <= 0 ? 0 : Math.min(Math.max(0, startTimeSec), Math.max(0, dur - 0.12));
           if (startTimeSec > 0) seekTargetSecRef.current = safeSec;
           if (Math.abs(audio.currentTime - safeSec) > 0.15) {
             try {
               audio.currentTime = safeSec;
               seekApplied = true;
             } catch {}
           } else {
             seekApplied = true;
           }
        };

        const startPlayback = () => {
           if (started || sessionId !== playSessionIdRef.current) return;
           started = true;
           audio.oncanplay = null;
           audio.onloadeddata = null;
           audio.playbackRate = speedRef.current;
           audio.volume = typeof targetChunk.clientVolume === "number"
             ? Math.max(0.75, Math.min(1.0, targetChunk.clientVolume))
             : 0.96;

           applyTargetSeek();
           audio.play().then(() => {
              if (sessionId !== playSessionIdRef.current) return;
              // Trên iOS Safari / Chrome Android, đôi khi browser reset currentTime về 0 lúc bắt đầu play() -> ép lại 1 nhịp nếu lệch!
              if (startTimeSec > 0 && (!seekApplied || Math.abs(audio.currentTime - startTimeSec) > 0.35)) {
                applyTargetSeek();
              }
              setIsPlaying(true);
              isPlayingRef.current = true;
           }).catch((e: any) => {
              if (sessionId !== playSessionIdRef.current) return;
              if (e?.name === "AbortError") return;
              console.warn("Playback error:", e);
              setIsPlaying(false);
              isPlayingRef.current = false;
              if (e?.name === "NotAllowedError") {
                toast.info("Bấm nút Phát để trình duyệt điện thoại mở tiếng!");
              }
           });
        };

        audio.onloadedmetadata = applyTargetSeek;
        audio.onloadeddata = startPlayback;
        audio.oncanplay = startPlayback;

        audio.onerror = () => {
          if (sessionId !== playSessionIdRef.current) return;
          console.warn(`Audio element error on chunk ${index}, advancing...`);
          const nextIndex = currentPlayingIndex + 1;
          if (allChunks.some(c => c.chunkIndex === nextIndex)) {
            playChunk(nextIndex);
          } else if (nextIndex >= targetChunk.totalChunks || streamFinished) {
            setIsLoading(false);
            setIsPlaying(false);
            isLoadingRef.current = false;
            isPlayingRef.current = false;
            toast.error("Lỗi phát đoạn âm thanh, vui lòng bấm Play lại.");
          } else {
            waitingForChunkIndex = nextIndex;
            setIsLoading(true);
            isLoadingRef.current = true;
          }
        };

        audio.onended = () => {
          if (sessionId !== playSessionIdRef.current) return;
          const nextIndex = currentPlayingIndex + 1;
          if (allChunks.some(c => c.chunkIndex === nextIndex)) {
            playChunk(nextIndex);
          } else if (nextIndex >= targetChunk.totalChunks || streamFinished) {
            localStorage.removeItem(`nebula_audio_progress_${chapterId}`);
            setIsLoading(false);
            setIsPlaying(false);
            isLoadingRef.current = false;
            isPlayingRef.current = false;
            onEndedRef.current?.();
          } else {
            waitingForChunkIndex = nextIndex;
            setIsLoading(true);
            isLoadingRef.current = true;
          }
        };

        // [V18-BgAudio] KHÔNG gọi audio.load() khi nối đoạn nền -> giữ nguyên phiên phát nền của Safari iOS / Android Chrome khi khóa màn hình!
        audio.src = targetChunk.audio;
        if (startTimeSec <= 0) {
          // [V37-H11] Đặt started = true đồng bộ TRƯỚC audio.play() để oncanplay/onloadeddata không gọi play() 2 lần gây race condition!
          started = true;
          audio.playbackRate = speedRef.current;
          audio.volume = typeof targetChunk.clientVolume === "number"
            ? Math.max(0.75, Math.min(1.0, targetChunk.clientVolume))
            : 0.96;
          audio.play().then(() => {
            if (sessionId !== playSessionIdRef.current) return;
            audio.oncanplay = null;
            audio.onloadeddata = null;
            setIsPlaying(true);
            isPlayingRef.current = true;
            updateMediaSessionPosition();
          }).catch(() => {
            // Nếu blob đang parse, nhả cờ để onloadeddata / oncanplay -> startPlayback() tự tiếp quản!
            started = false;
          });
        } else if (audio.readyState >= 2) {
          startPlayback();
        }
      };

      (window as any)._playChunk = playChunk;
      (window as any)._allChunks = allChunks;

      // ── GẮN KARAOKE LISTENER ──
      if ((window as any)._karaokeRafId) {
        cancelAnimationFrame((window as any)._karaokeRafId);
        (window as any)._karaokeRafId = 0;
      }

      // ═══ [V18-GĐ2 + V37-H11] O(1) Map Index cho Karaoke rAF & TỰ DỪNG rAF KHI PAUSE (0% CPU rỗi khi tạm dừng!) ═══
      let cachedMetaLen = 0;
      const metaByChunk = new Map<number, any[]>();
      const chunkByIndex = new Map<number, any>();

      const scheduleKaraokeRaf = () => {
        if (sessionId !== playSessionIdRef.current) return;
        if ((window as any)._karaokeRafId) return;
        (window as any)._karaokeRafId = requestAnimationFrame(karaokeLoop);
      };

      const karaokeLoop = () => {
        (window as any)._karaokeRafId = 0;
        if (sessionId !== playSessionIdRef.current) return;
        // Dừng ngay vòng rAF khi đang tạm dừng hoặc kết thúc -> tiết kiệm pin & CPU!
        if (audio.paused || audio.ended) return;

        const isSettlingSeek =
          audio.seeking ||
          pendingSeekTargetRef.current !== null ||
          (seekTargetSecRef.current !== null &&
            Date.now() < seekLockUntilRef.current &&
            Math.abs(audio.currentTime - seekTargetSecRef.current) > 0.35);
        if (
          seekTargetSecRef.current !== null &&
          (!audio.seeking &&
            (Math.abs(audio.currentTime - seekTargetSecRef.current) <= 0.35 ||
              Date.now() >= seekLockUntilRef.current))
        ) {
          seekTargetSecRef.current = null;
        }
        if (!isSettlingSeek) {
          const metadata = (window as any).NEBULA_AUDIO_METADATA;
          if (metadata && metadata.length > 0) {
            if (metadata.length !== cachedMetaLen) {
              metaByChunk.clear();
              for (let i = 0; i < metadata.length; i++) {
                const item = metadata[i];
                const arr = metaByChunk.get(item.chunkIndex);
                if (arr) arr.push(item);
                else metaByChunk.set(item.chunkIndex, [item]);
              }
              cachedMetaLen = metadata.length;
            }
            const ci = (window as any)._currentPlayingIndex ?? 0;
            let targetChunk = chunkByIndex.get(ci);
            if (!targetChunk) {
              targetChunk = (window as any)._allChunks?.find((c: any) => c.chunkIndex === ci);
              if (targetChunk) chunkByIndex.set(ci, targetChunk);
            }
            if (targetChunk) {
              const baseOffset = targetChunk.baseOffset || 0;
              const currentMs = baseOffset + audio.currentTime * 1000;
              const currentMetadata = metaByChunk.get(ci);
              if (currentMetadata && currentMetadata.length > 0) {
                let left = 0;
                let right = currentMetadata.length - 1;
                let idx = -1;
                while (left <= right) {
                  const mid = (left + right) >> 1;
                  const m = currentMetadata[mid];
                  const next = currentMetadata[mid + 1];
                  if (currentMs >= m.offset && (!next || currentMs < next.offset)) {
                    idx = mid;
                    break;
                  }
                  if (currentMs < m.offset) right = mid - 1;
                  else left = mid + 1;
                }
                if (idx !== -1) {
                  const viewIdx = currentMetadata[idx].viewIdx !== undefined ? currentMetadata[idx].viewIdx : idx;
                  if (viewIdx !== lastDispatchedViewIdxRef.current) {
                    lastDispatchedViewIdxRef.current = viewIdx;
                    window.dispatchEvent(new CustomEvent("nebula-word-sync", { detail: { index: viewIdx } }));
                  }
                }
              }
            }
          }
        }
        (window as any)._karaokeRafId = requestAnimationFrame(karaokeLoop);
      };
      if ((audio as any)._karaokePlayHandler) {
        audio.removeEventListener("play", (audio as any)._karaokePlayHandler);
      }
      (audio as any)._karaokePlayHandler = scheduleKaraokeRaf;
      audio.addEventListener("play", scheduleKaraokeRaf);
      if (!audio.paused && !audio.ended) {
        scheduleKaraokeRaf();
      }

      let lastProgressSaveTs = 0;
      let lastMediaPosTs = 0;
      const progressHandler = () => {
        if (sessionId !== playSessionIdRef.current) return;
        const nowTs = Date.now();
        if (nowTs - lastMediaPosTs >= 1200) {
          lastMediaPosTs = nowTs;
          updateMediaSessionPosition();
        }
        if (nowTs - lastProgressSaveTs < 4000) return;
        lastProgressSaveTs = nowTs;
        if (audio.currentTime > 0) {
          const ci = (window as any)._currentPlayingIndex ?? 0;
          const chunk = chunkByIndex.get(ci) || (window as any)._allChunks?.find((c: any) => c.chunkIndex === ci);
          const baseOffset = chunk?.baseOffset ?? 0;
          const globalMs = baseOffset + audio.currentTime * 1000;
          try {
            localStorage.setItem(`nebula_audio_progress_${chapterId}`, String(Math.floor(globalMs)));
          } catch {}
        }
      };
      if ((audio as any)._progressHandler) {
        audio.removeEventListener("timeupdate", (audio as any)._progressHandler);
      }
      (audio as any)._progressHandler = progressHandler;
      audio.addEventListener("timeupdate", progressHandler);

      // Tách sẵn danh sách từ trên giao diện bằng bộ tách dùng chung (hỗ trợ đủ 11 ngôn ngữ & Radio Drama multiVoice!)
      const viewWords = tokenizeForKaraoke(content, effectiveLang);
      const normalizedViewWords = viewWords.map((w) => normalizeKaraokeToken(w));
      const plannedRanges = computeChunkWordRanges(content, effectiveLang, emotionMode, multiVoice);

      // Khi Hot-Swap / nhảy tới chunk k -> khôi phục đúng vị trí chữ Karaoke của chunk k (kể cả khi nhảy thẳng sang chunk chưa tải!)
      if (isHotSwap) {
        const savedStart = chunkStartViewIdxRef.current.get(hotSwapChunk);
        const plannedStart = plannedRanges[hotSwapChunk]?.startWord;
        (window as any)._lastVIdx =
          typeof savedStart === "number"
            ? savedStart
            : typeof plannedStart === "number"
            ? plannedStart
            : 0;
      } else {
        (window as any)._lastVIdx = 0;
      }

      const alignChunkMetadata = (data: any) => {
        // ═══ [V18-Fix2] Khớp neo chặt theo nội dung chunk + cấm substring match xa gây tele & đứng chữ! ═══
        const plannedRange = plannedRanges[data.chunkIndex];
        let hintStart = (window as any)._lastVIdx || 0;
        if (data.chunkIndex === 0) {
          hintStart = 0;
        } else if (plannedRange) {
          hintStart = plannedRange.startWord;
        } else if (isHotSwap && data.chunkIndex === hotSwapChunk && chunkStartViewIdxRef.current.has(hotSwapChunk)) {
          hintStart = chunkStartViewIdxRef.current.get(hotSwapChunk)!;
        }

        const chunkLang = data.lang || effectiveLang;
        const isNoSpace = /^(ja|zh|th)/i.test(chunkLang);
        const chunkStartIdx =
          data.chunkIndex === 0
            ? 0
            : data.chunkText
            ? findChunkStartInViewWords(data.chunkText, normalizedViewWords, chunkLang, hintStart)
            : hintStart;

        chunkStartViewIdxRef.current.set(data.chunkIndex, chunkStartIdx);

        const rawList = Array.isArray(data.metadata) ? data.metadata : [];
        const totalMeta = rawList.length;
        const chunkTokensCount = data.chunkText
          ? tokenizeForKaraoke(data.chunkText, chunkLang).length
          : totalMeta;

        const nextPlannedStart = plannedRanges[data.chunkIndex + 1]?.startWord;
        const estimatedChunkEnd = Math.min(
          Math.max(0, viewWords.length - 1),
          nextPlannedStart && nextPlannedStart > chunkStartIdx
            ? nextPlannedStart - 1
            : chunkStartIdx + Math.max(1, chunkTokensCount) - 1
        );

        let vIdx = chunkStartIdx;
        // Cửa sổ khớp cực chặt (tối đa 5 từ phía trước cho Latin/VI/EN, 3 cụm cho CJK) -> TUYỆT ĐỐI không bao giờ khớp nhầm chữ "là" vào "lại"/"làm" cách 20 từ!
        const tightLookAhead = isNoSpace ? 3 : 5;

        const mappedMeta = rawList.map((m: any, mPos: number) => {
          const cleanM = normalizeKaraokeToken(m.text || "");
          let foundIdx = -1;
          if (cleanM && viewWords.length > 0) {
            const searchEnd = Math.min(vIdx + tightLookAhead, estimatedChunkEnd + 1, viewWords.length);
            for (let i = vIdx; i < searchEnd; i++) {
              const cleanV = normalizedViewWords[i];
              if (!cleanV) continue;
              const isExactMatch = cleanV === cleanM;
              const isSafeCjkOverlap =
                isNoSpace &&
                cleanV.length >= 1 &&
                cleanM.length >= 1 &&
                (cleanV.includes(cleanM) || cleanM.includes(cleanV));
              if (isExactMatch || isSafeCjkOverlap) {
                foundIdx = i;
                break;
              }
            }
          }

          let viewIdx = vIdx;
          if (foundIdx !== -1 && foundIdx <= estimatedChunkEnd) {
            viewIdx = foundIdx;
            vIdx = Math.min(estimatedChunkEnd, foundIdx + 1);
          } else if (totalMeta > 0 && viewWords.length > 0) {
            const ratio = mPos / Math.max(1, totalMeta - 1);
            const expectedIdx = Math.round(
              chunkStartIdx + ratio * Math.max(0, estimatedChunkEnd - chunkStartIdx)
            );
            // Tiến mượt theo tỷ lệ câu, không bao giờ nhảy cóc quá 1 từ khi bị miss normalization (vd số "100" -> "một trăm")
            viewIdx = Math.min(estimatedChunkEnd, Math.max(vIdx, Math.min(vIdx + 1, expectedIdx)));
            vIdx = Math.min(estimatedChunkEnd, Math.max(vIdx, viewIdx));
          }

          return { ...m, chunkIndex: data.chunkIndex, viewIdx };
        });

        (window as any)._lastVIdx = Math.min(
          Math.max(0, viewWords.length - 1),
          estimatedChunkEnd + 1
        );
        return mappedMeta;
      };

      // ═══ NHÁNH PHÁT TỨC THÌ (< 15 ms, 0 vòng xoay!): Dùng Chunk 0 từ RAM Pool (kể cả giọng vừa đổi hoặc bấm tua từ đầu!) ═══
      let startFromChunk = isHotSwap ? hotSwapChunk : 0;
      const preloaded =
        preloadedPoolRef.current.get(currentPrewarmKey) ||
        (preloadedChunk0Ref.current?.key === currentPrewarmKey ? preloadedChunk0Ref.current : null);
      if (preloaded && startFromChunk === 0 && (globalResumeMs <= 0 || pendingSeekTargetRef.current?.chunkIndex === 0)) {
        const c0Meta = alignChunkMetadata(preloaded.chunk);
        accumulatedMetadata = [...c0Meta];
        (window as any).NEBULA_AUDIO_METADATA = accumulatedMetadata;
        allChunks.push({ ...preloaded.chunk, audio: preloaded.blobUrl });
        let initialSeekSec = 0;
        if (pendingSeekTargetRef.current && pendingSeekTargetRef.current.chunkIndex === 0) {
          const tgt = pendingSeekTargetRef.current;
          pendingSeekTargetRef.current = null;
          pendingSeekMsRef.current = null;
          initialSeekSec = resolveLocalTimeFromMeta(
            c0Meta,
            preloaded.chunk.baseOffset ?? 0,
            Number(preloaded.chunk.durationMs) || 4000,
            tgt.viewIdx,
            tgt.ratioInChunk
          );
        }
        playChunk(0, initialSeekSec);
        if ((preloaded.chunk.totalChunks || 1) <= 1) {
          streamFinished = true;
          return;
        }
        startFromChunk = 1;
      } else {
        // Chỉ hiện vòng xoay nếu thực sự đợi >180ms (kèm timeout an toàn 12s chống kẹt spinner!)
        spinnerTimer = setTimeout(() => {
          if (sessionId === playSessionIdRef.current) {
            setIsLoading(true);
            isLoadingRef.current = true;
          }
        }, 180);
      }

      // [V43.1-R09] Gửi mapping phân vai theo speakerId thật (lưu bền theo truyện), mốc resumeSegmentId và expectedRevision
      const speakerVoiceMap: Record<string, string> = {};
      if (multiVoice) {
        const malePool = ["kokoro:manh_dung", "kokoro:hung_thinh", "kokoro:tuan_ngoc"];
        let mCursor = 0;
        const storyScope =
          typeof window !== "undefined" ? window.location.pathname.split("/").filter(Boolean)[1] || chapterId : chapterId;
        const storageKey = `lumina_speaker_voices_${storyScope}`;
        try {
          const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
          if (saved && typeof saved === "object") Object.assign(speakerVoiceMap, saved);
        } catch {}
        const matches = content.matchAll(/(?:^|\n)\s*([A-ZÀ-Ỹ][\p{L}]{1,18}(?:\s+[A-ZÀ-Ỹ][\p{L}]{1,18})?)\s*(?:[:：]|(?:nói|bảo|đáp|hỏi|hét|gọi|thì thầm)\b)/gu);
        for (const m of matches) {
          const sp = m[1]?.trim();
          if (sp && !speakerVoiceMap[sp]) {
            speakerVoiceMap[sp] = malePool[mCursor++ % malePool.length];
          }
        }
        try {
          if (Object.keys(speakerVoiceMap).length > 0) {
            localStorage.setItem(storageKey, JSON.stringify(speakerVoiceMap));
          }
        } catch {}
      }

      const savedRevKey = `lumina_audio_rev_${chapterId}`;
      const savedSegKey = `lumina_audio_seg_${chapterId}`;
      let resumeSegmentId: string | undefined;
      let expectedRevision: string | undefined;
      try {
        const sSeg = localStorage.getItem(savedSegKey);
        const sRev = localStorage.getItem(savedRevKey);
        if (sSeg && sRev && startFromChunk > 0) {
          resumeSegmentId = sSeg;
          expectedRevision = sRev;
        }
      } catch {}

      const response = await fetch(`/api/translation/audio/${chapterId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortController.signal,
        body: JSON.stringify({
          voice,
          gender: activeVoiceOption.gender,
          speed: 1.0,
          engine,
          language,
          emotionMode,
          multiVoice,
          startFromChunk,
          speakerVoiceMap,
          ...(resumeSegmentId && expectedRevision ? { resumeSegmentId, expectedRevision } : {}),
          text: content,
        }),
      });

      if (sessionId !== playSessionIdRef.current) return;

      if (response.status === 409) {
         const conflict = await response.json().catch(() => ({}));
         try {
           localStorage.removeItem(savedSegKey);
           if (conflict.activeRevision) localStorage.setItem(savedRevKey, String(conflict.activeRevision));
         } catch {}
         throw new Error(conflict.error || "Bản dịch chương đã thay đổi — vui lòng bấm phát lại cho phiên bản mới.");
      }
      if (!response.ok) {
         const err = await response.json().catch(()=>({}));
         throw new Error(err.error || "Lỗi khởi tạo AI Audio");
      }
      if (!response.body) throw new Error("Không có dữ liệu stream");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      const processIncomingChunk = (rawData: any) => {
        if (sessionId !== playSessionIdRef.current || !rawData || rawData.error) return;
        const data = toSessionChunk(rawData);
        const mappedMeta = alignChunkMetadata(data);
        accumulatedMetadata = [...accumulatedMetadata, ...mappedMeta];
        (window as any).NEBULA_AUDIO_METADATA = accumulatedMetadata;

        allChunks.push(data);
        if (data.chunkIndex === startFromChunk) {
          setIsLoading(false);
          isLoadingRef.current = false;
        }

        // [V18-Fix] Kiểm tra nếu người dùng vừa bấm tua tới đúng chunk đang tải về (theo viewIdx chính xác!)
        const pendingTarget = pendingSeekTargetRef.current;
        if (pendingTarget && pendingTarget.chunkIndex === data.chunkIndex) {
          pendingSeekTargetRef.current = null;
          pendingSeekMsRef.current = null;
          const chunkStartMs = data.baseOffset ?? 0;
          const chunkDurMs = Number(data.durationMs) || Math.max(2000, (data.chunkText?.length || 120) * 65);
          const localSec = resolveLocalTimeFromMeta(
            mappedMeta,
            chunkStartMs,
            chunkDurMs,
            pendingTarget.viewIdx,
            pendingTarget.ratioInChunk
          );
          void playChunk(data.chunkIndex, localSec);
          return;
        }

        // Kiểm tra nếu người dùng vừa bấm tua vào đúng chunk đang tải về tới (theo offsetMs)
        const qMs = pendingSeekMsRef.current;
        if (qMs !== null) {
          const chunkStartMs = data.baseOffset ?? 0;
          const chunkDurMs = Number(data.durationMs) || Math.max(2000, (data.chunkText?.length || 120) * 65);
          if (qMs >= chunkStartMs && qMs < chunkStartMs + chunkDurMs) {
            pendingSeekMsRef.current = null;
            void playChunk(data.chunkIndex, Math.max(0, (qMs - chunkStartMs) / 1000));
            return;
          }
        }

        // Logic phát / nối chunk / resume chính xác (dùng durationMs thực, KHÔNG BAO GIỜ dùng Infinity!)
        if (waitingForChunkIndex === data.chunkIndex || (currentPlayingIndex === data.chunkIndex - 1 && audio.ended)) {
          playChunk(data.chunkIndex);
        } else if (currentPlayingIndex === -1) {
          if (globalResumeMs > 0) {
            const chunkStartMs = data.baseOffset ?? 0;
            const chunkDurMs = Number(data.durationMs) || Math.max(2000, (data.chunkText?.length || 120) * 65);
            const chunkEndMs = chunkStartMs + chunkDurMs;

            if (globalResumeMs >= chunkStartMs && globalResumeMs < chunkEndMs) {
              const localTimeSec = (globalResumeMs - chunkStartMs) / 1000;
              toast.success(`Tiếp tục từ ${(globalResumeMs / 1000 / 60).toFixed(1)} phút...`);
              playChunk(data.chunkIndex, localTimeSec);
              globalResumeMs = -1;
            } else if (globalResumeMs < chunkStartMs) {
              playChunk(data.chunkIndex);
              globalResumeMs = -1;
            }
          } else {
            playChunk(data.chunkIndex);
          }
        }
      };

      // Đọc Stream
      let streamBuffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (sessionId !== playSessionIdRef.current) {
          try { reader.cancel(); } catch {}
          return;
        }
        if (done) {
           streamFinished = true;
           if (streamBuffer.trim()) {
              try {
                 processIncomingChunk(JSON.parse(streamBuffer));
              } catch {}
           }
           // Nếu tiến độ resume cũ nằm sát cuối chương (lớn hơn tổng thời lượng) -> xóa tiến độ cũ & phát lại sạch từ đầu!
           if (currentPlayingIndex === -1 && allChunks.length > 0) {
              localStorage.removeItem(`nebula_audio_progress_${chapterId}`);
              playChunk(allChunks[0].chunkIndex, 0);
           } else if (waitingForChunkIndex !== -1 && !allChunks.some(c => c.chunkIndex === waitingForChunkIndex)) {
              waitingForChunkIndex = -1;
              setIsLoading(false);
              setIsPlaying(false);
              isLoadingRef.current = false;
              isPlayingRef.current = false;
              onEndedRef.current?.();
           }
           break;
        }
        
        streamBuffer += decoder.decode(value, { stream: true });
        const lines = streamBuffer.split('\n');
        streamBuffer = lines.pop() || "";
        
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            processIncomingChunk(JSON.parse(line));
          } catch {}
        }
      }

      // Dọn pendingSeekMsRef nếu vẫn còn sót sau khi stream hoàn tất
      if (pendingSeekMsRef.current !== null && sessionId === playSessionIdRef.current) {
         pendingSeekMsRef.current = null;
      }

    } catch (error: any) {
      streamFinished = true;
      if (error?.name === "AbortError" || sessionId !== playSessionIdRef.current) {
        return;
      }
      console.error("Audio Error:", error);
      toast.error("Không thể khởi động Engine AI.");
    } finally {
      if (spinnerTimer) {
        clearTimeout(spinnerTimer);
        spinnerTimer = null;
      }
      if (sessionId === playSessionIdRef.current) {
        hotSwappingRef.current = false;
        activeLoadSigRef.current = "";
        setIsLoading(false);
        isLoadingRef.current = false;
      }
    }
  };
  useEffect(() => {
    handlePlayRef.current = handlePlay;
  });


  const togglePlay = () => {
    ensureUnlockedAudioElement();
    if (isTranslating) {
      setPendingPlayOnTranslate((prev) => {
        const next = !prev;
        if (next) {
          toast.info("Đang dịch ngôn ngữ — sẽ tự động phát ngay khi dịch xong!");
        }
        return next;
      });
      return;
    }
    if (isLoading && !isPlaying) {
      stopActiveSession(true);
      hotSwappingRef.current = false;
      setIsLoading(false);
      setIsPlaying(false);
      isLoadingRef.current = false;
      isPlayingRef.current = false;
      return;
    }
    if (isPlaying) {
      audioRef.current?.pause();
      setIsPlaying(false);
      isPlayingRef.current = false;
    } else {
      void handlePlay();
    }
  };



  // ── UI ───────────────────────────────────────────────────────────────────
  return (
    <>
      {/* [V18-BgAudio] Phần tử <audio playsInline> gắn cố định trên DOM giúp iOS Safari & Android Chrome duy trì phát âm thanh nền ổn định */}
      <audio ref={audioRef} playsInline preload="auto" className="hidden" aria-hidden="true" />

      {/* ═══ [V20-GlobalAudio] CHẾ ĐỘ MINI-PLAYER NỔI KHI LƯỢN TRANG CHỦ / BXH / TRUYỆN KHÁC ═══ */}
      {presentationMode === "mini" ? (
        <div
          data-testid="global-audio-mini-player"
          role="region"
          aria-label="Trình phát âm thanh thu gọn"
          className="fixed bottom-[76px] left-3 right-3 md:bottom-5 md:left-5 md:right-auto md:w-[390px] z-[915] select-none"
        >
          <div
            className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border backdrop-blur-2xl transition-all ${
              isDark
                ? "bg-[#0B0E18]/96 border-[#EC4899]/35 text-slate-100 shadow-[0_14px_38px_rgba(0,0,0,0.65)]"
                : "bg-white/96 border-pink-200 text-[#1A0A14] shadow-[0_12px_34px_rgba(233,30,140,0.18)]"
            }`}
          >
            {/* Cover / Equalizer Badge */}
            <Link
              href={chapterUrl || "#"}
              className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0 flex items-center justify-center bg-gradient-to-br from-[#E91E8C] to-[#F472B6] text-white shadow-sm"
              title="Quay lại chương đang nghe"
            >
              {coverImage ? (
                <img src={coverImage} alt={novelTitle || title} className="w-full h-full object-cover" />
              ) : (
                <Headphones size={18} />
              )}
              <span
                className={`absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full border-2 ${
                  isDark ? "border-[#0B0E18]" : "border-white"
                } ${isPlaying ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`}
              />
            </Link>

            {/* Title & Return Link */}
            <Link
              href={chapterUrl || "#"}
              data-testid="mini-audio-return"
              className="flex-1 min-w-0 group"
              title="Bấm để quay lại chương đang nghe"
            >
              <div className="flex items-center gap-1">
                <span className={`text-[9px] font-black uppercase tracking-wider ${isDark ? "text-pink-400" : "text-[#E91E8C]"}`}>
                  {isLoading ? "Đang tải..." : isPlaying ? "Đang nghe" : "Tạm dừng"}
                </span>
                <ArrowUpRight size={10} className="opacity-60 group-hover:opacity-100 transition-opacity" />
              </div>
              <p className="text-xs font-extrabold truncate leading-tight">
                {title}
              </p>
              {novelTitle && (
                <p className={`text-[10px] truncate leading-tight ${isDark ? "text-slate-400" : "text-[#7A4B63]"}`}>
                  {novelTitle}
                </p>
              )}
            </Link>

            {/* Switch to currently viewed chapter B (Spotify-style) */}
            {viewingOtherChapter && (
              <button
                type="button"
                onClick={viewingOtherChapter.onSwitch}
                data-testid="mini-audio-switch"
                className={`px-2.5 py-1.5 rounded-xl text-[10px] font-extrabold shrink-0 cursor-pointer transition-all ${
                  isDark
                    ? "bg-pink-500/20 text-pink-200 hover:bg-pink-500/35 border border-pink-500/30"
                    : "bg-pink-50 text-[#C01278] hover:bg-pink-100 border border-pink-200"
                }`}
                title={`Chuyển sang nghe ${viewingOtherChapter.title}`}
              >
                Nghe chương này
              </button>
            )}

            {/* Nút Hình dung cảnh đang nghe thành Truyện Tranh (Mini-Player) */}
            <button
              type="button"
              onClick={openAudioSceneVisualizer}
              aria-label="Hình dung cảnh đang nghe thành truyện tranh"
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all border cursor-pointer ${
                isDark
                  ? "bg-pink-500/15 border-pink-500/30 text-pink-300 hover:bg-pink-500 hover:text-white"
                  : "bg-pink-50 border-pink-200 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white"
              }`}
              title="Hình dung đúng đoạn đang nghe thành tranh truyện tranh (~5 giây)"
            >
              <Sparkles size={15} />
            </button>

            {/* Play / Pause */}
            <button
              type="button"
              onClick={togglePlay}
              data-testid="mini-audio-toggle"
              aria-label={isPlaying ? "Tạm dừng âm thanh" : "Phát tiếp âm thanh"}
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer shadow-md ${
                isDark
                  ? "bg-white text-slate-900 hover:bg-pink-50"
                  : "bg-[#E91E8C] text-white hover:bg-[#C01278]"
              }`}
            >
              {isLoading ? (
                <Loader2 size={18} className="animate-spin" />
              ) : isPlaying ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play size={18} fill="currentColor" className="ml-0.5" />
              )}
            </button>

            {/* Stop & Dismiss */}
            <button
              type="button"
              onClick={handleStopAndDismiss}
              data-testid="mini-audio-close"
              aria-label="Tắt hẳn âm thanh"
              title="Tắt hẳn âm thanh"
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                isDark
                  ? "text-slate-400 hover:text-white hover:bg-white/10"
                  : "text-[#8E5B74] hover:text-[#1A0A14] hover:bg-pink-100/80"
              }`}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      ) : (
        <>
      {/* Vùng giới hạn phạm vi lơ lửng: giữ thanh phát luôn nằm trong khung nhìn màn hình */}
      <div
        ref={constraintsRef}
        className="fixed top-20 bottom-4 left-4 right-4 pointer-events-none z-[1999]"
      />

      <AnimatePresence>
        <motion.div
          drag
          dragListener={false}
          dragControls={dragControls}
          dragConstraints={constraintsRef}
          dragElastic={0.15}
          dragMomentum={false}
          initial={{ y: 100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 100, opacity: 0 }}
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[2000] select-none ${
            isMinimized ? "w-auto max-w-[90vw]" : "w-[95%] max-w-[960px]"
          }`}
        >
        <div
          className={`flex items-center backdrop-blur-2xl transition-all duration-300 rounded-[2.2rem] border ${
            isDark
              ? "bg-[#0B0E18]/96 border-[#EC4899]/25 shadow-[0_0_40px_rgba(0,0,0,0.7),0_0_25px_rgba(236,72,153,0.15)]"
              : "bg-white/95 border-pink-200/90 shadow-[0_12px_40px_rgba(233,30,140,0.12),0_2px_12px_rgba(0,0,0,0.04)]"
          } ${
            isMinimized
              ? "px-3.5 py-2.5 gap-3"
              : "px-4 py-3 sm:px-6 sm:py-3.5 gap-3 sm:gap-5 justify-between"
          }`}
        >
          {/* Left: Engine Status / Mini Play Button */}
          <div className="flex items-center gap-3 shrink-0">
            <div
              onPointerDown={(e) => dragControls.start(e)}
              onClick={() => isMinimized && togglePlay()}
              className="relative cursor-grab active:cursor-grabbing transition-transform hover:scale-105 active:scale-95 group touch-none"
            >
              <div
                className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center text-white shadow-md transition-all ${
                  isMinimized && isPlaying
                    ? "bg-emerald-500"
                    : isDark
                    ? "bg-[#EC4899] shadow-[#EC4899]/30"
                    : "bg-gradient-to-br from-[#E91E8C] to-[#F472B6] shadow-pink-500/25"
                }`}
              >
                {isLoading ? (
                  <Loader2 size={20} className="animate-spin" />
                ) : isMinimized && isPlaying ? (
                  <Pause size={20} fill="currentColor" />
                ) : (
                  <Headphones size={20} />
                )}
              </div>
              <div
                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-emerald-400 rounded-full border-2 ${
                  isDark ? "border-[#0B0E18]" : "border-white"
                } ${isPlaying ? "animate-pulse" : ""}`}
              />
            </div>

            {!isMinimized && (
              <div className="hidden sm:block space-y-0.5">
                <p className={`text-[8px] font-black uppercase tracking-[0.25em] ${isDark ? "text-[#64748B]" : "text-[#9D5E7B]"}`}>
                  {activeVoiceOption.label}
                </p>
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 text-white text-[8px] font-black rounded-md uppercase ${isDark ? "bg-[#EC4899]" : "bg-[#E91E8C]"}`}>
                    {activeEngineBadge}
                  </span>
                  <span className={`text-[9px] font-bold ${isDark ? "text-emerald-400" : "text-emerald-600"}`}>
                    {effectiveLang.toUpperCase()}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Center: Main Player HUD */}
          {!isMinimized ? (
            <div className="flex-1 min-w-0 flex flex-col items-center px-1 sm:px-3">
              <p className={`text-[10px] font-black uppercase tracking-[0.16em] mb-2 truncate w-full text-center ${
                isDark ? "text-[#CBD5E1]" : "text-[#1A0A14]"
              }`}>
                Đang truyền tải: <span className={isDark ? "text-pink-300" : "text-[#E91E8C]"}>{title}</span>
              </p>
              <div className="flex items-center gap-6 sm:gap-8">
                <button
                  onClick={onPrev}
                  disabled={!onPrev}
                  className={`transition-colors disabled:opacity-20 cursor-pointer ${
                    isDark ? "text-[#64748B] hover:text-[#EC4899]" : "text-[#9D5E7B] hover:text-[#E91E8C]"
                  }`}
                  title="Chương trước"
                >
                  <SkipBack size={18} />
                </button>
                <button
                  onClick={togglePlay}
                  className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition-all shadow-lg active:scale-95 cursor-pointer ${
                    pendingPlayOnTranslate
                      ? "bg-amber-500 text-white animate-pulse"
                      : isDark
                      ? "bg-white text-slate-900 hover:scale-105 hover:shadow-[0_0_20px_rgba(236,72,153,0.45)]"
                      : "bg-[#E91E8C] text-white hover:scale-105 hover:bg-[#DB2777] shadow-pink-500/30"
                  }`}
                  title={
                    isTranslating
                      ? pendingPlayOnTranslate
                        ? "Đang chờ bản dịch để tự động phát..."
                        : "Bấm để tự động phát ngay khi dịch xong"
                      : isPlaying
                      ? "Tạm dừng"
                      : "Phát âm thanh"
                  }
                >
                  {isTranslating && pendingPlayOnTranslate ? (
                    <Loader2 size={22} className="animate-spin" />
                  ) : isPlaying ? (
                    <Pause size={22} fill="currentColor" />
                  ) : (
                    <Play size={22} fill="currentColor" className="ml-0.5" />
                  )}
                </button>
                <button
                  onClick={onNext}
                  disabled={!onNext}
                  className={`transition-colors disabled:opacity-20 cursor-pointer ${
                    isDark ? "text-[#64748B] hover:text-[#EC4899]" : "text-[#9D5E7B] hover:text-[#E91E8C]"
                  }`}
                  title="Chương tiếp"
                >
                  <SkipForward size={18} />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col min-w-0 pr-2">
              <p className={`text-[8px] font-black uppercase tracking-widest leading-none mb-1 ${isDark ? "text-[#EC4899]" : "text-[#E91E8C]"}`}>
                Playing
              </p>
              <p className={`text-[10px] font-bold max-w-[140px] truncate ${isDark ? "text-[#E2E8F0]" : "text-[#1A0A14]"}`}>
                {title}
              </p>
            </div>
          )}

          {/* Right: Controls & Popover */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {!isMinimized && (
              <div className="hidden md:flex flex-col items-end mr-1">
                <div className={`flex items-center gap-1.5 ${isDark ? "text-[#EC4899]" : "text-[#E91E8C]"}`}>
                  <Heart size={11} fill="currentColor" className={isPlaying ? "animate-pulse" : ""} />
                  <span className="text-[9px] font-black uppercase tracking-widest italic">{emotion}</span>
                </div>
                <p className={`text-[8px] font-black uppercase tracking-widest ${isDark ? "text-[#475569]" : "text-[#9D5E7B]/70"}`}>
                  Emotion Sync
                </p>
              </div>
            )}

            {/* Nút Hình dung cảnh đang nghe thành Truyện Tranh */}
            <button
              type="button"
              onClick={openAudioSceneVisualizer}
              aria-label="Hình dung cảnh đang nghe thành truyện tranh"
              className={`h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-bold transition-all border cursor-pointer ${
                isDark
                  ? "bg-pink-500/15 border-[#EC4899]/35 text-pink-300 hover:bg-[#EC4899] hover:text-white"
                  : "bg-[#FDF2F8] border-pink-200 text-[#E91E8C] hover:bg-[#E91E8C] hover:text-white"
              }`}
              title="Hình dung ngay đoạn tiểu thuyết bạn đang nghe thành tranh truyện tranh (~5 giây)"
            >
              <Sparkles size={15} />
              <span className="hidden sm:inline">Hình dung</span>
            </button>

            {/* Settings Popover */}
            <div className="relative">
              <button
                onClick={() => setShowSettings(!showSettings)}
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center transition-all border cursor-pointer ${
                  showSettings
                    ? isDark
                      ? "bg-[#EC4899] text-white border-[#EC4899]"
                      : "bg-[#E91E8C] text-white border-[#E91E8C]"
                    : isDark
                    ? "bg-[#0F172A] border-[#EC4899]/20 text-[#94A3B8] hover:text-[#EC4899] hover:bg-[#EC4899]/15"
                    : "bg-[#FDF2F8] border-pink-200 text-[#9D5E7B] hover:text-[#E91E8C] hover:bg-pink-100/60"
                }`}
                title="Cài đặt giọng đọc AI"
              >
                <Settings size={16} />
              </button>

              <AnimatePresence>
                {showSettings && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: 10 }}
                    className={`absolute bottom-full right-0 mb-4 w-68 rounded-3xl p-6 shadow-2xl backdrop-blur-2xl z-[2001] border ${
                      isDark
                        ? "bg-[#0F172A]/98 border-[#EC4899]/25 text-[#F8FAFC]"
                        : "bg-white/98 border-pink-200 text-[#1A0A14] shadow-[0_20px_50px_rgba(233,30,140,0.18)]"
                    }`}
                  >
                    <p className={`text-[10px] font-black uppercase tracking-widest mb-5 ${isDark ? "text-[#EC4899]" : "text-[#E91E8C]"}`}>
                      Lumina Tuning
                    </p>

                    <div className="space-y-4">
                      <div className="space-y-2">
                        <label className={`text-[8px] font-black uppercase tracking-widest ${isDark ? "text-[#64748B]" : "text-[#9D5E7B]"}`}>
                          {useKokoroViVoices ? "Giọng Studio 24kHz (VI)" : `Giọng AI (${effectiveLang.toUpperCase()})`}
                        </label>
                        {useKokoroViVoices ? (
                          <div className="grid grid-cols-2 gap-1.5">
                            {KOKORO_VI_VOICE_OPTIONS.map((opt) => {
                              const active = kokoroViVoice === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  onClick={() => {
                                    ensureUnlockedAudioElement();
                                    setKokoroViVoice(opt.id);
                                    setGender(opt.gender);
                                    localStorage.setItem("nebula_kokoro_vi_voice", opt.id);
                                    localStorage.setItem("nebula_voice_gender", opt.gender);
                                  }}
                                  className={`py-1.5 px-2 rounded-xl text-[9px] font-bold transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
                                    active
                                      ? isDark
                                        ? "bg-[#EC4899] text-white shadow-md shadow-[#EC4899]/30"
                                        : "bg-[#E91E8C] text-white shadow-md shadow-pink-500/25"
                                      : isDark
                                      ? "bg-[#020617] text-[#94A3B8] border border-[#EC4899]/15 hover:bg-[#EC4899]/10"
                                      : "bg-[#FDF2F8] text-[#9D5E7B] border border-pink-100 hover:bg-pink-100/50"
                                  }`}
                                >
                                  {readyVoices[opt.id] && !active && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title="Đã tải ngầm sẵn" />
                                  )}
                                  <span className="truncate">{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            {[voicePair.female, voicePair.male].map((opt) => {
                              const active = gender === opt.gender;
                              return (
                                <button
                                  key={opt.id}
                                  onClick={() => {
                                    ensureUnlockedAudioElement();
                                    setGender(opt.gender);
                                    localStorage.setItem("nebula_voice_gender", opt.gender);
                                  }}
                                  className={`py-2 px-1.5 rounded-xl text-[9px] font-bold transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
                                    active
                                      ? isDark
                                        ? "bg-[#EC4899] text-white shadow-md shadow-[#EC4899]/30"
                                        : "bg-[#E91E8C] text-white shadow-md shadow-pink-500/25"
                                      : isDark
                                      ? "bg-[#020617] text-[#94A3B8] border border-[#EC4899]/15 hover:bg-[#EC4899]/10"
                                      : "bg-[#FDF2F8] text-[#9D5E7B] border border-pink-100 hover:bg-pink-100/50"
                                  }`}
                                >
                                  {readyVoices[opt.id] && !active && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title="Đã tải ngầm sẵn" />
                                  )}
                                  <span className="truncate">{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <label className={`text-[8px] font-black uppercase tracking-widest ${isDark ? "text-[#64748B]" : "text-[#9D5E7B]"}`}>
                          Cảm xúc giọng đọc
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {EMOTION_MODES.map((m, idx) => {
                            const active = emotionMode === m.id;
                            return (
                              <button
                                key={m.id}
                                onClick={() => {
                                  setEmotionMode(m.id);
                                  localStorage.setItem("nebula_emotion_mode", m.id);
                                  setEmotion(m.shortLabel);
                                }}
                                className={`py-1.5 px-2 rounded-xl text-[9px] font-bold transition-all cursor-pointer ${
                                  idx === 0 ? "col-span-2" : ""
                                } ${
                                  active
                                    ? isDark
                                      ? "bg-[#EC4899] text-white shadow-sm shadow-[#EC4899]/30"
                                      : "bg-[#E91E8C] text-white shadow-sm shadow-pink-500/25"
                                    : isDark
                                    ? "bg-[#020617] text-[#94A3B8] border border-[#EC4899]/15 hover:bg-[#EC4899]/10"
                                    : "bg-[#FDF2F8] text-[#9D5E7B] border border-pink-100 hover:bg-pink-100/50"
                                }`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = !multiVoice;
                            setMultiVoice(next);
                            localStorage.setItem("nebula_multi_voice_drama", String(next));
                          }}
                          data-testid="novel-radio-drama-toggle"
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[10px] font-bold border transition-all cursor-pointer ${
                            multiVoice
                              ? isDark
                                ? "bg-[#EC4899]/20 border-[#EC4899] text-pink-200"
                                : "bg-[#FDF2F8] border-[#E91E8C] text-[#E91E8C]"
                              : isDark
                              ? "bg-[#020617] border-[#EC4899]/15 text-[#94A3B8] hover:bg-[#EC4899]/10"
                              : "bg-[#FDF2F8] border-pink-100 text-[#9D5E7B] hover:bg-pink-100/50"
                          }`}
                        >
                          <span className="text-left">
                            <span className="block font-black uppercase tracking-wider text-[9px]">
                              Phân vai đa giọng (Radio Drama)
                            </span>
                            <span className="block text-[9px] font-medium opacity-80">
                              Tách giọng Dẫn chuyện / Nhân vật Nam / Nữ
                            </span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase ${
                              multiVoice ? "bg-[#E91E8C] text-white" : "bg-black/10 dark:bg-white/10"
                            }`}
                          >
                            {multiVoice ? "BẬT" : "TẮT"}
                          </span>
                        </button>
                      </div>

                      <div className="space-y-2">
                        <label className={`text-[8px] font-black uppercase tracking-widest ${isDark ? "text-[#64748B]" : "text-[#9D5E7B]"}`}>
                          Tốc độ: {speed}x
                        </label>
                        <input
                          type="range"
                          min="0.5"
                          max="2.0"
                          step="0.1"
                          value={speed}
                          onChange={(e) => setSpeed(parseFloat(e.target.value))}
                          className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer ${
                            isDark ? "bg-[#1E293B] accent-[#EC4899]" : "bg-pink-100 accent-[#E91E8C]"
                          }`}
                        />
                      </div>

                      <div className="space-y-2">
                        <label className={`text-[8px] font-black uppercase tracking-widest ${isDark ? "text-[#64748B]" : "text-[#9D5E7B]"}`}>
                          Engine AI Core
                        </label>
                        <div className={`flex p-1 rounded-xl border ${
                          isDark ? "bg-[#020617] border-[#EC4899]/15" : "bg-[#FDF2F8] border-pink-100"
                        }`}>
                          {(["NEURAL", "EDGE", "GOOGLE"] as const).map((e) => {
                            const active = engine === e;
                            return (
                              <button
                                key={e}
                                onClick={() => {
                                  setEngine(e);
                                  localStorage.setItem("nebula_audio_engine_v9", e);
                                }}
                                className={`flex-1 py-1.5 rounded-lg text-[8px] font-black uppercase transition-all cursor-pointer ${
                                  active
                                    ? isDark
                                      ? "bg-[#EC4899] text-white"
                                      : "bg-[#E91E8C] text-white shadow-sm"
                                    : isDark
                                    ? "text-[#475569] hover:text-[#94A3B8]"
                                    : "text-[#9D5E7B] hover:text-[#E91E8C]"
                                }`}
                              >
                                {e === "NEURAL" ? "Studio AI" : e === "EDGE" ? "MS Edge" : "Dự phòng"}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className={`pt-2 border-t flex items-center justify-between ${
                        isDark ? "border-[#EC4899]/15" : "border-pink-100"
                      }`}>
                        <label
                          className={`text-[9px] font-black uppercase tracking-widest cursor-pointer ${
                            isDark ? "text-[#94A3B8]" : "text-[#7A355A]"
                          }`}
                          onClick={() => {
                            const newVal = !autoPlay;
                            setAutoPlay(newVal);
                            localStorage.setItem("nebula_autoplay", String(newVal));
                          }}
                        >
                          Tự Động Phát Chương Tiếp
                        </label>
                        <button
                          onClick={() => {
                            const newVal = !autoPlay;
                            setAutoPlay(newVal);
                            localStorage.setItem("nebula_autoplay", String(newVal));
                          }}
                          className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${
                            autoPlay
                              ? isDark
                                ? "bg-[#EC4899]"
                                : "bg-[#E91E8C]"
                              : isDark
                              ? "bg-[#1E293B]"
                              : "bg-pink-100"
                          }`}
                        >
                          <div
                            className={`absolute top-1 left-1 w-3 h-3 rounded-full transition-transform ${
                              isDark ? "bg-white" : "bg-white shadow-sm"
                            } ${autoPlay ? "translate-x-5" : "translate-x-0"}`}
                          />
                        </button>
                      </div>

                      {/* [V18-BgAudio] Tùy chọn Giữ sáng màn hình (Wake Lock) — mặc định tắt để khóa máy nghe nền */}
                      <div className={`pt-2 border-t flex items-center justify-between ${
                        isDark ? "border-[#EC4899]/15" : "border-pink-100"
                      }`}>
                        <label
                          className={`text-[9px] font-black uppercase tracking-widest cursor-pointer ${
                            isDark ? "text-[#94A3B8]" : "text-[#7A355A]"
                          }`}
                          onClick={() => {
                            const newVal = !keepScreenAwake;
                            setKeepScreenAwake(newVal);
                            localStorage.setItem("nebula_keep_awake", String(newVal));
                          }}
                        >
                          Giữ Sáng Màn Hình
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const newVal = !keepScreenAwake;
                            setKeepScreenAwake(newVal);
                            localStorage.setItem("nebula_keep_awake", String(newVal));
                          }}
                          className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${
                            keepScreenAwake
                              ? isDark
                                ? "bg-[#EC4899]"
                                : "bg-[#E91E8C]"
                              : isDark
                              ? "bg-[#1E293B]"
                              : "bg-pink-100"
                          }`}
                        >
                          <div
                            className={`absolute top-1 left-1 w-3 h-3 rounded-full transition-transform bg-white shadow-sm ${
                              keepScreenAwake ? "translate-x-5" : "translate-x-0"
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Minimize / Expand Toggle */}
            <button
              onClick={() => setIsMinimized(!isMinimized)}
              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center transition-all border cursor-pointer ${
                isDark
                  ? "bg-[#0F172A] border-[#EC4899]/20 text-[#94A3B8] hover:text-[#EC4899] hover:bg-[#EC4899]/15"
                  : "bg-[#FDF2F8] border-pink-200 text-[#9D5E7B] hover:text-[#E91E8C] hover:bg-pink-100/60"
              }`}
              title={isMinimized ? "Mở rộng thanh phát" : "Thu nhỏ thanh phát"}
            >
              {isMinimized ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {/* Audio Visualizer — [V18-GĐ2] Pure CSS scaleY (0 Math.random() / 0 layout reflow) */}
        {!isMinimized && (
          <div className="absolute -bottom-1.5 left-10 right-10 h-3 flex items-end justify-between px-10 gap-1 overflow-hidden opacity-45 pointer-events-none">
            {Array.from({ length: 32 }, (_, i) => (
              <div
                key={i}
                className={`w-full h-full rounded-full ${isDark ? "bg-[#EC4899]" : "bg-[#E91E8C]"} ${
                  isPlaying ? "lumina-audio-bar" : "scale-y-[0.2] origin-bottom transition-transform duration-300"
                }`}
                style={
                  isPlaying
                    ? ({
                        ["--bar-dur" as any]: `${(0.65 + ((i * 19) % 10) * 0.08).toFixed(2)}s`,
                        ["--bar-delay" as any]: `${((i % 8) * 0.07).toFixed(2)}s`,
                      } as React.CSSProperties)
                    : undefined
                }
              />
            ))}
          </div>
        )}
      </motion.div>
    </AnimatePresence>
        </>
      )}

      {/* Modal Hình dung cảnh đang nghe thành Truyện Tranh (Audio vẫn phát liên tục!) */}
      <AudioSceneVisualizerModal
        isOpen={showVisualizerModal}
        onClose={() => setShowVisualizerModal(false)}
        chapterId={chapterId}
        chapterTitle={title}
        novelTitle={novelTitle}
        chapterUrl={chapterUrl}
        excerpt={visualizerExcerpt}
      />
    </>
  );
}
