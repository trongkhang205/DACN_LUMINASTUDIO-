"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Volume2,
  VolumeX,
  Settings,
  Zap,
  Headphones,
  Heart,
  Loader2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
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
  content: string;
  language?: string;
  onEnded: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  isTranslating?: boolean;
}

export function AudioPlayer({
  chapterId,
  nextChapterId,
  title,
  content,
  language = "auto",
  onEnded,
  onPrev,
  onNext,
  isTranslating = false,
}: AudioPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // Mặc định Studio AI (NEURAL): Tiếng Việt dùng Kokoro-Vietnamese 24kHz cục bộ (0 mạng, ~0.4s); 10 tiếng quốc tế dùng Edge-TTS + Kokoro-82M dự phòng!
  const [engine, setEngine] = useState<"NEURAL" | "EDGE" | "GOOGLE">("NEURAL");
  const [gender, setGender] = useState<"female" | "male">("female");
  const [kokoroViVoice, setKokoroViVoice] = useState<string>("kokoro:ngoc_huyen");
  const [emotionMode, setEmotionMode] = useState<EmotionMode>("auto");
  const [speed, setSpeed] = useState(1.1);
  const [emotion, setEmotion] = useState("Kể chuyện");
  const [activeEngineBadge, setActiveEngineBadge] = useState<string>("STUDIO AI");
  const [pendingPlayOnTranslate, setPendingPlayOnTranslate] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsChanged, setSettingsChanged] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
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
  }, []);
  
  const audioRef = useRef<HTMLAudioElement | null>(null);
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
  const blobUrlRef = useRef<string | null>(null);
  const preloadedChunk0Ref = useRef<{ key: string; chunk: any; blobUrl: string } | null>(null);
  const preloadedPoolRef = useRef<Map<string, { key: string; chunk: any; blobUrl: string }>>(new Map());
  const [readyVoices, setReadyVoices] = useState<Record<string, boolean>>({});
  const nextPrewarmedRef = useRef<string>("");
  const pendingSeekMsRef = useRef<number | null>(null);
  const lastDispatchedViewIdxRef = useRef<number>(-1);
  const constraintsRef = useRef<HTMLDivElement>(null);
  const prewarmKeyRef = useRef<string>("");

  const buildPrewarmKey = (vId: string, eng: string = engine, emo: EmotionMode = emotionMode) =>
    `${chapterId}|${vId}|${eng}|${emo}|${content.slice(0, 120)}|${content.length}`;

  const currentPrewarmKey = buildPrewarmKey(voice);

  const ensureUnlockedAudioElement = () => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      (audioRef.current as any).playsInline = true;
    }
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

  const stopActiveSession = (clearSrc: boolean = false) => {
    playSessionIdRef.current += 1;
    lastDispatchedViewIdxRef.current = -1;
    if ((window as any)._audioAbortController) {
      try { (window as any)._audioAbortController.abort(); } catch {}
      (window as any)._audioAbortController = null;
    }
    if ((window as any)._karaokeRafId) {
      cancelAnimationFrame((window as any)._karaokeRafId);
      (window as any)._karaokeRafId = null;
    }
    if (audioRef.current) {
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

  useEffect(() => {
    if (isFirstMount.current) return;
    // Khi đang dịch stream từng đoạn -> KHÔNG ngắt/khởi động lại liên tục hàng chục lần! Chờ dịch xong hẳn mới nạp Audio 1 lần.
    if (isTranslating) {
      return;
    }
    const contentChanged = prevContentRef.current !== content;
    prevContentRef.current = content;

    const wasActive = isPlayingRef.current || isLoadingRef.current;
    const resumeChunkIdx = !contentChanged && currentPlayingIndexRef.current >= 0
      ? currentPlayingIndexRef.current
      : 0;

    // Giữ nguyên phần tử <audio> (clearSrc=false) để KHÔNG làm mất quyền phát tự động trên trình duyệt di động!
    stopActiveSession(false);

    if (wasActive && content.trim().length >= 20) {
      // ĐỔI GIỌNG / CẢM XÚC / ENGINE LIỀN MẠCH: phát tiếp ngay tại chunk hiện tại (không xoay đợi từ đầu, không bị tắt tiếng!)
      hotSwappingRef.current = true;
      setSettingsChanged(false);
      setIsPlaying(false);
      isPlayingRef.current = false;
      void handlePlay({ hotSwapFromChunk: resumeChunkIdx });
      return;
    }

    setSettingsChanged(true);
    setIsPlaying(false);
    setIsLoading(false);
    isPlayingRef.current = false;
    isLoadingRef.current = false;
  }, [voice, engine, emotionMode, content, isTranslating]);

  // ── Pre-Warm ngầm Chunk 0 (+ inline Blob URL RAM -> bấm Play phát liền <15ms!) + Chunk 1 ──
  useEffect(() => {
    if (!chapterId || !content || content.trim().length < 20 || isTranslating || isPlaying || isLoading || hotSwappingRef.current) return;
    if (prewarmKeyRef.current === currentPrewarmKey) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      prewarmKeyRef.current = currentPrewarmKey;
      fetch(`/api/translation/audio/${chapterId}?prewarm=1&inline=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voice,
          gender: activeVoiceOption.gender,
          speed: 1.0,
          engine,
          language,
          emotionMode,
          prewarm: true,
          inline: true,
          text: content,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || !data?.chunk0?.audio) return;
          const nextBlob = dataUrlToBlobUrl(data.chunk0.audio);
          if (preloadedChunk0Ref.current?.blobUrl && preloadedChunk0Ref.current.blobUrl.startsWith("blob:")) {
            URL.revokeObjectURL(preloadedChunk0Ref.current.blobUrl);
          }
          preloadedChunk0Ref.current = {
            key: currentPrewarmKey,
            chunk: data.chunk0,
            blobUrl: nextBlob,
          };
          preloadedPoolRef.current.set(currentPrewarmKey, {
            key: currentPrewarmKey,
            chunk: data.chunk0,
            blobUrl: nextBlob,
          });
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
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chapterId, voice, activeVoiceOption.gender, engine, emotionMode, language, content, isTranslating, isPlaying, isLoading, currentPrewarmKey]);

  // ── Smart Bounded Preload (V15): Trong lúc đang nghe giọng mặc định, tải ngầm Chunk 0 của 2 giọng thay thế gần nhất
  //    (nối tiếp nhau, 0 nghẽn CPU) để mở Cài đặt đổi giọng phát liền < 50ms! ──
  useEffect(() => {
    if (!isPlaying || isTranslating || !chapterId || !content || content.trim().length < 20) return;
    let cancelled = false;
    const altCandidates = useKokoroViVoices
      ? KOKORO_VI_VOICE_OPTIONS.filter((v) => v.id !== voice).slice(0, 2).map((v) => ({ id: v.id, gender: v.gender }))
      : [gender === "male" ? voicePair.female : voicePair.male];

    const timer = setTimeout(async () => {
      for (const alt of altCandidates) {
        if (cancelled) return;
        const altKey = buildPrewarmKey(alt.id);
        if (preloadedPoolRef.current.has(altKey)) {
          setReadyVoices((prev) => (prev[alt.id] ? prev : { ...prev, [alt.id]: true }));
          continue;
        }
        try {
          const r = await fetch(`/api/translation/audio/${chapterId}?prewarm=1&inline=1`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              voice: alt.id,
              gender: alt.gender,
              speed: 1.0,
              engine,
              language,
              emotionMode,
              prewarm: true,
              inline: true,
              text: content,
            }),
          });
          if (!r.ok || cancelled) continue;
          const data = await r.json();
          if (cancelled || !data?.chunk0?.audio) continue;
          const bUrl = dataUrlToBlobUrl(data.chunk0.audio);
          preloadedPoolRef.current.set(altKey, { key: altKey, chunk: data.chunk0, blobUrl: bUrl });
          setReadyVoices((prev) => ({ ...prev, [alt.id]: true }));
        } catch {}
      }
    }, 1800);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isPlaying, isTranslating, chapterId, voice, gender, engine, emotionMode, language, content, useKokoroViVoices]);

  // ── Tự phát ngay khi dịch xong nếu người dùng đang nghe hoặc đã bấm Play lúc đang dịch ──
  useEffect(() => {
    if (isTranslating && isPlaying) {
      audioRef.current?.pause();
      setIsPlaying(false);
      setPendingPlayOnTranslate(true);
    }
  }, [isTranslating, isPlaying]);

  useEffect(() => {
    if (pendingPlayOnTranslate && !isTranslating && content.trim().length > 20) {
      setPendingPlayOnTranslate(false);
      setTimeout(() => {
        window.dispatchEvent(new Event("nebula-force-play"));
      }, 120);
    }
  }, [pendingPlayOnTranslate, isTranslating, content]);

  // ── Cleanup khi chuyển chương hoặc unmount ───────────────────────────────
  useEffect(() => {
    stopActiveSession(true);
    currentPlayingIndexRef.current = -1;
    chunkStartViewIdxRef.current.clear();
    hotSwappingRef.current = false;
    setIsPlaying(false);
    setIsLoading(false);
    setSettingsChanged(false);
    isPlayingRef.current = false;
    isLoadingRef.current = false;
    
    // Reset isFirstMount để auto-play hoạt động đúng khi chuyển chương
    // Lần đầu mount thật sự sẽ được xử lý bởi setTimeout bên dưới
    isFirstMount.current = false;

    // Revoke Blob URL cũ để giải phóng bộ nhớ
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }

    // Cleanup khi unmount component
    return () => {
      stopActiveSession(true);
      if (audioRef.current) {
        audioRef.current = null;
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

  // Đánh dấu lần đầu mount xong sau 1 tick
  useEffect(() => {
    const t = setTimeout(() => { isFirstMount.current = false; }, 100);
    return () => clearTimeout(t);
  }, []);

  // Cập nhật playbackRate của audio ngay lập tức khi tốc độ thay đổi
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  // Lắng nghe sự kiện force-play từ ChapterReadView (sau khi auto-translate xong hoặc chuyển chương tự động)
  useEffect(() => {
    const forcePlay = () => {
      if (!isPlaying && !isLoading) {
         handlePlay();
      }
    };
    window.addEventListener("nebula-force-play", forcePlay);
    return () => window.removeEventListener("nebula-force-play", forcePlay);
  }, [isPlaying, isLoading, content, voice, engine]);

  // ── Nhận tín hiệu Click-to-Seek từ Karaoke (chính xác tới từng chữ trên cả Desktop & Mobile!) ──
  useEffect(() => {
     const handleSeek = (e: any) => {
        const { offsetMs } = e.detail;
        if (typeof offsetMs !== "number" || !Number.isFinite(offsetMs) || offsetMs < 0) return;
        ensureUnlockedAudioElement();

        const metadata = (window as any).NEBULA_AUDIO_METADATA;
        const targetMeta = metadata?.find((m: any) => m.offset >= offsetMs)
          || (Array.isArray(metadata) && metadata.length > 0 ? metadata[metadata.length - 1] : null);
        
        if (targetMeta) {
           const targetChunkIndex = targetMeta.chunkIndex;
           const targetChunk = (window as any)._allChunks?.find((c: any) => c.chunkIndex === targetChunkIndex);
           
           if (!targetChunk) {
              // Chunk chưa tải xong -> xếp hàng đợi tự nhảy đúng giây ngay khi chunk đó về tới!
              pendingSeekMsRef.current = offsetMs;
              toast.info("Đang đồng bộ đoạn bạn vừa chọn...");
              if (!isPlayingRef.current && !isLoadingRef.current) {
                void handlePlay();
              }
              return;
           }

           pendingSeekMsRef.current = null;
           const targetLocalTime = Math.max(0, (offsetMs - (targetChunk.baseOffset || 0)) / 1000);
           const currentPlayingIndex = (window as any)._currentPlayingIndex;
           
           // Nếu đang phát đúng chunk đó -> tua ngay tới đúng giây
           if (audioRef.current && currentPlayingIndex === targetChunkIndex) {
              const dur = audioRef.current.duration;
              const safeSec = isFinite(dur) && dur > 0.15 ? Math.min(targetLocalTime, Math.max(0, dur - 0.12)) : targetLocalTime;
              audioRef.current.currentTime = safeSec;
              if (audioRef.current.paused) {
                audioRef.current.play().then(() => {
                  setIsPlaying(true);
                  isPlayingRef.current = true;
                }).catch(() => {});
              }
           } else {
              // Nhảy sang chunk khác
              if ((window as any)._playChunk) {
                 void (window as any)._playChunk(targetChunkIndex, targetLocalTime);
                 setIsPlaying(true);
                 isPlayingRef.current = true;
              }
           }
        } else {
           pendingSeekMsRef.current = offsetMs;
           void handlePlay();
        }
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

    if (!isHotSwap && audioRef.current?.src && !audioRef.current.ended && !settingsChanged) {
      audioRef.current.play().then(() => {
        setIsPlaying(true);
        isPlayingRef.current = true;
      }).catch(() => {});
      return;
    }

    // Luôn ngắt hoàn toàn phiên phát / stream cũ trước khi mở phiên mới!
    stopActiveSession(false);
    const sessionId = playSessionIdRef.current;

    let spinnerTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      setSettingsChanged(false);

      const abortController = new AbortController();
      (window as any)._audioAbortController = abortController;

      let accumulatedMetadata: any[] = [];
      const allChunks: any[] = [];
      let currentPlayingIndex = -1;
      let waitingForChunkIndex = -1;
      let streamFinished = false;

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
              onEnded?.();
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

        // Next-Chapter Lookahead Pre-Warm: chỉ làm nóng Chunk 0 chương kế tiếp khi đang ở ĐOẠN CUỐI chương (không giành CPU khi đang đọc giữa chương hay đổi giọng!)
        if (
          nextChapterId &&
          targetChunk.totalChunks > 0 &&
          index >= targetChunk.totalChunks - 1 &&
          nextPrewarmedRef.current !== nextChapterId
        ) {
          nextPrewarmedRef.current = nextChapterId;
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
        let seekApplied = startTimeSec <= 0;
        const applyTargetSeek = () => {
           if (startTimeSec <= 0) return;
           const dur = audio.duration;
           if (!isFinite(dur) || dur <= 0) return;
           const safeSec = Math.min(Math.max(0, startTimeSec), Math.max(0, dur - 0.12));
           if (Math.abs(audio.currentTime - safeSec) > 0.2) {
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
            onEnded?.();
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
            onEnded?.();
          } else {
            waitingForChunkIndex = nextIndex;
            setIsLoading(true);
            isLoadingRef.current = true;
          }
        };

        audio.src = targetChunk.audio;
        audio.load();
      };

      (window as any)._playChunk = playChunk;
      (window as any)._allChunks = allChunks;

      // ── GẮN KARAOKE LISTENER ──
      if ((window as any)._karaokeRafId) {
        cancelAnimationFrame((window as any)._karaokeRafId);
      }

      const karaokeLoop = () => {
        if (sessionId !== playSessionIdRef.current) return;
        if (!audio.paused && !audio.ended) {
          const metadata = (window as any).NEBULA_AUDIO_METADATA;
          if (metadata && metadata.length > 0) {
            const ci = (window as any)._currentPlayingIndex ?? 0;
            const targetChunk = (window as any)._allChunks?.find((c: any) => c.chunkIndex === ci);
            if (targetChunk) {
              const baseOffset = targetChunk.baseOffset || 0;
              const currentMs = baseOffset + (audio.currentTime * 1000);
              const currentMetadata = metadata.filter((m: any) => m.chunkIndex === ci);
              if (currentMetadata.length > 0) {
                 let left = 0;
                 let right = currentMetadata.length - 1;
                 let idx = -1;
                 while (left <= right) {
                    const mid = Math.floor((left + right) / 2);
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
      (window as any)._karaokeRafId = requestAnimationFrame(karaokeLoop);

      const progressHandler = () => {
        if (sessionId !== playSessionIdRef.current) return;
        if (audio.currentTime > 0) {
           const ci = (window as any)._currentPlayingIndex ?? 0;
           const chunk = (window as any)._allChunks?.find((c: any) => c.chunkIndex === ci);
           const baseOffset = chunk?.baseOffset ?? 0;
           const globalMs = baseOffset + audio.currentTime * 1000;
           localStorage.setItem(`nebula_audio_progress_${chapterId}`, String(Math.floor(globalMs)));
        }
      };
      if ((audio as any)._progressHandler) {
        audio.removeEventListener("timeupdate", (audio as any)._progressHandler);
      }
      (audio as any)._progressHandler = progressHandler;
      audio.addEventListener("timeupdate", progressHandler);

      // Tách sẵn danh sách từ trên giao diện bằng bộ tách dùng chung (hỗ trợ đủ 11 ngôn ngữ kể cả JA/ZH/TH!)
      const viewWords = tokenizeForKaraoke(content, language);
      const normalizedViewWords = viewWords.map((w) => normalizeKaraokeToken(w));

      // Khi Hot-Swap từ chunk k -> khôi phục đúng vị trí chữ Karaoke của chunk k!
      if (isHotSwap) {
        const savedStart = chunkStartViewIdxRef.current.get(hotSwapChunk);
        (window as any)._lastVIdx = typeof savedStart === "number" ? savedStart : 0;
      } else {
        (window as any)._lastVIdx = 0;
      }

      const alignChunkMetadata = (data: any) => {
        let vIdx = (window as any)._lastVIdx || 0;
        if (data.chunkIndex === 0) vIdx = 0;
        else if (isHotSwap && data.chunkIndex === hotSwapChunk && chunkStartViewIdxRef.current.has(hotSwapChunk)) {
          vIdx = chunkStartViewIdxRef.current.get(hotSwapChunk)!;
        }
        chunkStartViewIdxRef.current.set(data.chunkIndex, vIdx);

        const rawList = Array.isArray(data.metadata) ? data.metadata : [];
        const totalMeta = rawList.length;
        const chunkTokensCount = data.chunkText
          ? tokenizeForKaraoke(data.chunkText, data.lang || language).length
          : totalMeta;
        const chunkStartIdx = vIdx;
        const estimatedChunkEnd = Math.min(
          viewWords.length - 1,
          chunkStartIdx + Math.max(1, chunkTokensCount)
        );
        // Khóa trần tìm kiếm theo độ dài thực của chunk hiện tại (tránh cửa sổ 360 từ khớp nhầm sang cuối trang!)
        const maxSearchAhead = Math.max(24, chunkTokensCount * 2);

        const mappedMeta = rawList.map((m: any, mPos: number) => {
          const cleanM = normalizeKaraokeToken(m.text || "");
          let foundIdx = -1;
          if (cleanM && viewWords.length > 0) {
            const searchWindow = Math.min(vIdx + maxSearchAhead, estimatedChunkEnd + 16, viewWords.length);
            for (let i = vIdx; i < searchWindow; i++) {
              const cleanV = normalizedViewWords[i];
              if (!cleanV) continue;
              const isExactMatch = cleanV === cleanM;
              const isContainsMatch =
                cleanV.length >= 2 && cleanM.length >= 2 && (cleanV.includes(cleanM) || cleanM.includes(cleanV));
              if (isExactMatch || isContainsMatch) {
                foundIdx = i;
                break;
              }
            }
          }

          let viewIdx = vIdx;
          if (foundIdx !== -1 && foundIdx <= estimatedChunkEnd + 12) {
            viewIdx = foundIdx;
            vIdx = Math.min(viewWords.length - 1, foundIdx + 1);
          } else if (totalMeta > 0 && viewWords.length > 0) {
            const ratio = mPos / Math.max(1, totalMeta - 1);
            const fallbackIdx = Math.min(
              estimatedChunkEnd,
              Math.max(vIdx, Math.round(chunkStartIdx + ratio * Math.max(0, estimatedChunkEnd - chunkStartIdx)))
            );
            viewIdx = fallbackIdx;
            if (fallbackIdx > vIdx) vIdx = fallbackIdx;
          }

          return { ...m, chunkIndex: data.chunkIndex, viewIdx };
        });

        (window as any)._lastVIdx = Math.min(viewWords.length - 1, Math.max(vIdx, chunkStartIdx + chunkTokensCount));
        return mappedMeta;
      };

      // ═══ NHÁNH PHÁT TỨC THÌ (< 15 ms, 0 vòng xoay!): Dùng Chunk 0 từ RAM Pool (kể cả giọng vừa đổi trong Cài đặt!) ═══
      let startFromChunk = isHotSwap ? hotSwapChunk : 0;
      const preloaded =
        preloadedPoolRef.current.get(currentPrewarmKey) ||
        (preloadedChunk0Ref.current?.key === currentPrewarmKey ? preloadedChunk0Ref.current : null);
      if (preloaded && (startFromChunk === 0) && globalResumeMs <= 0) {
        const c0Meta = alignChunkMetadata(preloaded.chunk);
        accumulatedMetadata = [...c0Meta];
        (window as any).NEBULA_AUDIO_METADATA = accumulatedMetadata;
        allChunks.push({ ...preloaded.chunk, audio: preloaded.blobUrl });
        playChunk(0);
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
          startFromChunk,
          text: content,
        }),
      });

      if (sessionId !== playSessionIdRef.current) return;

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

        // Kiểm tra nếu người dùng vừa bấm tua vào đúng chunk đang tải về tới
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
              } catch(e) {}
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
              onEnded?.();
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
          } catch(e) {}
        }
      }

      // Dọn pendingSeekMsRef nếu vẫn còn sót sau khi stream hoàn tất
      if (pendingSeekMsRef.current !== null && sessionId === playSessionIdRef.current) {
         pendingSeekMsRef.current = null;
      }

    } catch (error: any) {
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
        if (isPlayingRef.current || !isLoadingRef.current) {
          setIsLoading(false);
          isLoadingRef.current = false;
        }
      }
    }
  };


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
                      Nebula Tuning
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

        {/* Audio Visualizer (Only show when expanded) */}
        {!isMinimized && (
          <div className="absolute -bottom-1.5 left-10 right-10 h-1 flex items-end justify-between px-10 gap-1 overflow-hidden opacity-40 pointer-events-none">
            {[...Array(40)].map((_, i) => (
              <motion.div
                key={i}
                animate={{ height: isPlaying ? [2, 12, 2, 8, 4] : 2 }}
                transition={{ repeat: Infinity, duration: 0.5 + Math.random(), delay: i * 0.05 }}
                className={`w-full rounded-full ${isDark ? "bg-[#EC4899]" : "bg-[#E91E8C]"}`}
              />
            ))}
          </div>
        )}
      </motion.div>
    </AnimatePresence>
    </>
  );
}
