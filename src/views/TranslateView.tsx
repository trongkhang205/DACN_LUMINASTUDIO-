"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  Check,
  Copy,
  Image as ImageIcon,
  Languages,
  Loader2,
  Mic,
  Sparkles,
  Star,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { LanguagePicker } from "@/components/translate/LanguagePicker";
import { PronunciationCoach } from "@/components/translate/PronunciationCoach";
import { SentenceBreakdownCard } from "@/components/translate/SentenceBreakdownCard";
import { ImageTranslatePanel } from "@/components/translate/ImageTranslatePanel";
import { VocabNotebookDrawer } from "@/components/translate/VocabNotebookDrawer";
import { useSession } from "next-auth/react";
import { PersonalMemory } from "@/components/translate/PersonalMemory";
import { approvedMatch, bookKey, type Book, type TranslationExample } from "@/lib/translation-examples";
import { TranslationExamples } from "@/components/translate/TranslationExamples";
import {
  detectLanguageQuick,
  getLanguageMeta,
  SavedVocabItem,
  TRANSLATE_TONES,
  TranslateBreakdownData,
  TranslateHistoryItem,
  TranslateTone,
} from "@/lib/translate-utils";

const VOCAB_STORAGE_KEY = "lumina_translate_vocab_v1";
const HISTORY_STORAGE_KEY = "lumina_translate_history_v1";

export function TranslateView({personalMemory=false}:{personalMemory?:boolean}) {
  return personalMemory ? <ScopedTranslate /> : <TranslateContent />;
}

function ScopedTranslate() {
  const {data,status}=useSession();
  const id=(data?.user as {id?:string}|undefined)?.id;
  let scope="";
  if(status==="unauthenticated") scope=bookKey(null);
  else if(status==="authenticated" && id) {
    try { scope=bookKey(id); } catch { /* Unidentified sessions never use guest storage. */ }
  }
  return <TranslateContent key={scope} scope={scope} />;
}

function TranslateContent({scope}:{scope?:string}) {
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<"text" | "image">("text");
  const [sourceLang, setSourceLang] = useState<string>("auto");
  const [targetLang, setTargetLang] = useState<string>("vi");
  const [detectedSourceLang, setDetectedSourceLang] = useState<string>("");
  const [mode, setMode] = useState<"fast" | "ai">("fast");
  const [tone, setTone] = useState<TranslateTone>("natural");

  const [sourceText, setSourceText] = useState<string>("");
  const [translationInfo, setTranslationInfo] = useState("");
  const [machineText, setTranslatedText] = useState<string>("");
  const [book,setBook]=useState<Book|null>(null);
  const [chosen,setChosen]=useState<TranslationExample|null>(null);
  const suggestion=book && activeTab==="text" ? approvedMatch(book.rows,sourceLang,targetLang,sourceText) : undefined;
  const usingMemory=!!suggestion && chosen===suggestion;
  const translatedText=usingMemory ? suggestion.answer : machineText;
  const autoTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [translating, setTranslating] = useState<boolean>(false);
  const [breakdown, setBreakdown] = useState<TranslateBreakdownData | null>(null);
  const [breakdownLoading, setBreakdownLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  // Target phrase currently loaded in Pronunciation Coach
  const [practiceTarget, setPracticeTarget] = useState<{
    text: string;
    lang: string;
    phonetic?: string;
    tip?: string;
  } | null>(null);

  // Audio playback
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // LocalStorage Vocab & History
  const [savedVocab, setSavedVocab] = useState<SavedVocabItem[]>([]);
  const [history, setHistory] = useState<TranslateHistoryItem[]>([]);

  // Đọc URL query params (?text=...&sl=...&tl=...) & LocalStorage khi mở trang
  useEffect(() => {
    const qText = searchParams.get("text");
    const qSl = searchParams.get("sl");
    const qTl = searchParams.get("tl");
    if (qSl) setSourceLang(qSl);
    if (qTl) setTargetLang(qTl);
    if (qText) setSourceText(qText);

    try {
      const rawVocab = localStorage.getItem(VOCAB_STORAGE_KEY);
      if (rawVocab) setSavedVocab(JSON.parse(rawVocab));
      const rawHist = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (rawHist) setHistory(JSON.parse(rawHist));
    } catch {}
  }, [searchParams]);

  const persistVocab = (next: SavedVocabItem[]) => {
    setSavedVocab(next);
    try {
      localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(next.slice(0, 120)));
    } catch {}
  };

  const pushHistory = useCallback(
    (src: string, tr: string, sLang: string, tLang: string) => {
      if (!src.trim() || !tr.trim()) return;
      setHistory((prev) => {
        const filtered = prev.filter(
          (item) =>
            !(
              item.sourceText.toLowerCase() === src.trim().toLowerCase() &&
              item.targetLang === tLang
            )
        );
        const next: TranslateHistoryItem[] = [
          {
            id: `h_${Date.now()}`,
            sourceText: src.trim(),
            translatedText: tr.trim(),
            sourceLang: sLang,
            targetLang: tLang,
            createdAt: Date.now(),
          },
          ...filtered,
        ].slice(0, 30);
        try {
          localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    []
  );

  // ═══ [V18-GĐ3] AbortController + Sequence ID chống stale overwrite khi bấm Xóa (X) / spam Ctrl+Enter / đổi ngôn ngữ ═══
  const translateAbortRef = useRef<AbortController | null>(null);
  const translateSeqRef = useRef(0);
  const skipNextAutoTranslateRef = useRef(false);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      translateAbortRef.current?.abort();
      ttsAbortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try { window.speechSynthesis.cancel(); } catch {}
      }
    };
  }, []);

  const cancelInFlightTranslation = useCallback(() => {
    translateSeqRef.current += 1;
    translateAbortRef.current?.abort();
    translateAbortRef.current = null;
    setTranslating(false);
    setBreakdownLoading(false);
  }, []);

  const performTranslate = useCallback(
    async (opts?: { includeBreakdown?: boolean; forceMode?: "fast" | "ai" }) => {
      const clean = sourceText.trim();
      if (!clean) {
        cancelInFlightTranslation();
        setTranslatedText("");
        setBreakdown(null);
        return;
      }

      const seq = ++translateSeqRef.current;
      translateAbortRef.current?.abort();
      const ac = new AbortController();
      translateAbortRef.current = ac;

      setChosen(null);
      if(scope && autoTimer.current!==null) clearTimeout(autoTimer.current);
      const wantBreakdown = Boolean(opts?.includeBreakdown);
      const effectiveMode = opts?.forceMode ?? mode;

      if (wantBreakdown) setBreakdownLoading(true);
      else setTranslating(true);

      try {
        const res = await fetch("/api/translate/text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ac.signal,
          body: JSON.stringify({
            text: clean,
            sourceLang,
            targetLang,
            mode: effectiveMode,
            tone,
            includeBreakdown: wantBreakdown,
          }),
        });
        if (seq !== translateSeqRef.current || ac.signal.aborted) return;
        const data = await res.json().catch(() => ({}));
        if (seq !== translateSeqRef.current || ac.signal.aborted) return;
        if (!res.ok) {
          toast.error(data.error || "Không thể dịch văn bản lúc này.");
          return;
        }

        const det = data.detectedSourceLang || detectLanguageQuick(clean);
        setDetectedSourceLang(det);
        const details: Record<string,string> = {
          AI_LENGTH_LIMIT:"Đoạn dài hơn 2.500 ký tự nên dùng dịch nhanh. Chia nhỏ để dùng AI.",
          AI_UNAVAILABLE:"AI chưa trả kết quả hợp lệ nên đã chuyển sang dịch nhanh.",
          NMT_UNAVAILABLE:"Dịch nhanh tạm bận nên đã chuyển sang AI.",
          SAME_LANGUAGE:"Hai ngôn ngữ giống nhau, giữ nguyên văn bản.",
        };
        const label = data.mode === "ai" ? data.provider || "AI" : data.provider === "source" ? "Bản gốc" : "Nhanh (NMT)";
        setTranslationInfo([label,details[data.reason]].filter(Boolean).join(" · "));
        setTranslatedText(data.translatedText || "");
        if (wantBreakdown) {
          setBreakdown(data.breakdown || null);
          if (!data.breakdown) {
            toast.info("Đã dịch xong. AI phân tích chi tiết tạm bận, bạn có thể thử lại sau ít giây.");
          }
        }
        pushHistory(clean, data.translatedText || "", det, targetLang);
      } catch (err: any) {
        if (err?.name === "AbortError" || seq !== translateSeqRef.current) return;
        toast.error("Lỗi kết nối máy chủ dịch thuật.");
      } finally {
        if (seq === translateSeqRef.current) {
          setTranslating(false);
          setBreakdownLoading(false);
          if (translateAbortRef.current === ac) translateAbortRef.current = null;
        }
      }
    },
    [sourceText, sourceLang, targetLang, mode, tone, pushHistory, cancelInFlightTranslation, scope]
  );

  // Auto-translate nhẹ ở chế độ Fast sau 650ms dừng gõ (tự hủy nếu người dùng xóa sạch hoặc hoán đổi ngôn ngữ)
  useEffect(() => {
    cancelInFlightTranslation();
    setChosen(null);
    if (activeTab !== "text") {
      setBook(null);
      return;
    }
    if(!skipNextAutoTranslateRef.current){
      setTranslatedText("");
      setBreakdown(null);
    }
    const clean = sourceText.trim();
    if (!clean) {
      cancelInFlightTranslation();
      setTranslatedText("");
      setBreakdown(null);
      return;
    }
    if (skipNextAutoTranslateRef.current) {
      skipNextAutoTranslateRef.current = false;
      return;
    }
    if (mode !== "fast") return;

    const timer = setTimeout(() => {
      performTranslate({ forceMode: "fast", includeBreakdown: false });
    }, 650);
    autoTimer.current=timer;
    return () => { clearTimeout(timer); autoTimer.current=null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceText, sourceLang, targetLang, mode, activeTab, tone]);

  // Phát âm qua /api/translate/tts + AbortController chống spam chồng âm
  const handleSpeak = useCallback(
    async (text: string, lang: string, speed: "normal" | "slow") => {
      const clean = text.trim();
      if (!clean) return;
      const seq = ++ttsSeqRef.current;
      ttsAbortRef.current?.abort();
      const ac = new AbortController();
      ttsAbortRef.current = ac;

      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try { window.speechSynthesis.cancel(); } catch {}
      }

      const key = `${speed}:${clean}`;
      setSpeakingKey(key);

      try {
        const res = await fetch("/api/translate/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ac.signal,
          body: JSON.stringify({ text: clean, lang, speed }),
        });
        if (seq !== ttsSeqRef.current || ac.signal.aborted) return;
        const data = await res.json().catch(() => ({}));
        if (seq !== ttsSeqRef.current || ac.signal.aborted) return;

        if (res.ok && data.audioBase64) {
          if (!audioRef.current) audioRef.current = new Audio();
          const audio = audioRef.current;
          audio.pause();
          audio.src = data.audioBase64;
          audio.onended = () => { if (seq === ttsSeqRef.current) setSpeakingKey(null); };
          audio.onerror = () => { if (seq === ttsSeqRef.current) setSpeakingKey(null); };
          await audio.play();
          return;
        }

        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(clean);
          const meta = getLanguageMeta(lang === "auto" ? detectLanguageQuick(clean) : lang);
          utter.lang = data.speechLocale || meta.speechLocale;
          utter.rate = speed === "slow" ? 0.72 : 1.0;
          utter.onend = () => { if (seq === ttsSeqRef.current) setSpeakingKey(null); };
          utter.onerror = () => { if (seq === ttsSeqRef.current) setSpeakingKey(null); };
          window.speechSynthesis.speak(utter);
          return;
        }

        toast.error("Trình duyệt không hỗ trợ phát âm thanh.");
        if (seq === ttsSeqRef.current) setSpeakingKey(null);
      } catch (err: any) {
        if (err?.name === "AbortError" || seq !== ttsSeqRef.current) return;
        setSpeakingKey(null);
        toast.error("Không thể phát âm đoạn văn bản này.");
      }
    },
    []
  );

  useEffect(()=>{
    if(!scope) return;
    setCopied(false);
    if(!ttsAbortRef.current) return;
    ttsSeqRef.current++;
    ttsAbortRef.current?.abort();
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
    setSpeakingKey(null);
    ttsAbortRef.current=null;
  },[scope,sourceText,sourceLang,targetLang,activeTab,usingMemory]);

  function chooseReviewed() {
    if(!suggestion) return;
    if(autoTimer.current!==null) clearTimeout(autoTimer.current);
    cancelInFlightTranslation();
    setBreakdown(null);
    setChosen(suggestion);
  }

  const handleSwapLanguages = () => {
    cancelInFlightTranslation();
    const nextSource = targetLang;
    const nextTarget = sourceLang === "auto" ? detectedSourceLang || "en" : sourceLang;
    setSourceLang(nextSource);
    setTargetLang(nextTarget);
    if (translatedText.trim()) {
      skipNextAutoTranslateRef.current = true;
      setSourceText(translatedText);
      setTranslationInfo("");
      setTranslatedText(sourceText);
      setBreakdown(null);
    }
  };

  const effectiveSourceLang =
    sourceLang === "auto"
      ? detectedSourceLang || detectLanguageQuick(sourceText)
      : sourceLang;

  const currentPracticeText = practiceTarget?.text || sourceText.trim();
  const currentPracticeLang = practiceTarget?.lang || effectiveSourceLang;
  const currentPracticePhonetic = practiceTarget?.phonetic || breakdown?.phonetic;
  const currentPracticeTip = practiceTarget?.tip || breakdown?.pronunciationTip;

  const isCurrentSaved = savedVocab.some(
    (v) =>
      v.sourceText.toLowerCase() === sourceText.trim().toLowerCase() &&
      v.targetLang === targetLang
  );

  const handleToggleSaveCurrent = () => {
    const src = sourceText.trim();
    const tr = translatedText.trim();
    if (!src) return;

    if (isCurrentSaved) {
      persistVocab(
        savedVocab.filter(
          (v) =>
            !(
              v.sourceText.toLowerCase() === src.toLowerCase() &&
              v.targetLang === targetLang
            )
        )
      );
      toast.info("Đã bỏ khỏi Sổ tay Từ vựng.");
      return;
    }

    const nextItem: SavedVocabItem = {
      id: `v_${Date.now()}`,
      sourceText: src,
      translatedText: tr || src,
      sourceLang: effectiveSourceLang,
      targetLang,
      phonetic: breakdown?.phonetic,
      pronunciationTip: breakdown?.pronunciationTip,
      savedAt: Date.now(),
    };
    persistVocab([nextItem, ...savedVocab]);
    toast.success("Đã lưu vào Sổ tay Từ vựng cá nhân.");
  };

  const handleCopy = async () => {
    if (!translatedText.trim()) return;
    try {
      await navigator.clipboard.writeText(translatedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Không thể sao chép vào bộ nhớ tạm.");
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <main className="flex-1 pt-24 sm:pt-32 pb-16 sm:pb-20">
        <div className="container-nebula space-y-6">
          {/* Page Header & Mode Tabs */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#E91E8C]/10 text-[#E91E8C]">
                <Languages className="w-3.5 h-3.5" />
                <span>Lumina Translate &amp; Pronunciation Lab</span>
              </div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight">
                Dịch thuật AI &amp; Luyện phát âm
              </h1>
              <p className="text-xs sm:text-sm max-w-2xl" style={{ color: "var(--text-muted)" }}>
                Dịch nhanh văn bản, dịch trực tiếp trên hình ảnh giữ nguyên nền, giải phẫu cấu trúc câu và luyện phát âm chấm điểm từng từ.
              </p>
            </div>

            {/* Primary Mode Tabs */}
            <div
              className="inline-flex p-1 rounded-2xl border self-start md:self-auto"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-default)",
              }}
              role="tablist"
              aria-label="Chế độ dịch"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "text"}
                onClick={() => setActiveTab("text")}
                className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors duration-150"
                style={{
                  backgroundColor: activeTab === "text" ? "#E91E8C" : "transparent",
                  color: activeTab === "text" ? "#FFFFFF" : "var(--text-main)",
                }}
              >
                <Languages className="w-4 h-4" />
                <span>Văn bản &amp; Phát âm</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "image"}
                onClick={() => setActiveTab("image")}
                className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors duration-150"
                style={{
                  backgroundColor: activeTab === "image" ? "#E91E8C" : "transparent",
                  color: activeTab === "image" ? "#FFFFFF" : "var(--text-main)",
                }}
              >
                <ImageIcon className="w-4 h-4" />
                <span>Dịch Hình Ảnh</span>
              </button>
            </div>
          </div>

          {/* Language Bar */}
          <div
            className="rounded-2xl border p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-default)",
              boxShadow: "var(--shadow-xs)",
            }}
          >
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <LanguagePicker
                value={sourceLang}
                onChange={(code) => {
                  setSourceLang(code);
                  setBreakdown(null);
                }}
                allowAuto
                detectedCode={detectedSourceLang}
                ariaLabel="Chọn ngôn ngữ nguồn"
              />

              <button
                type="button"
                onClick={handleSwapLanguages}
                aria-label="Hoán đổi ngôn ngữ nguồn và đích"
                className="min-h-[42px] w-full sm:w-10 rounded-xl border flex items-center justify-center text-[#E91E8C] lumina-press cursor-pointer hover:bg-[#E91E8C]/10"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  borderColor: "var(--border-default)",
                }}
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>

              <LanguagePicker
                value={targetLang}
                onChange={(code) => {
                  setTargetLang(code);
                  setBreakdown(null);
                }}
                ariaLabel="Chọn ngôn ngữ đích"
              />
            </div>

            {activeTab === "text" && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex p-1 rounded-xl border"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-default)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setMode("fast")}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors duration-150"
                    style={{
                      backgroundColor: mode === "fast" ? "#E91E8C" : "transparent",
                      color: mode === "fast" ? "#FFFFFF" : "var(--text-muted)",
                    }}
                  >
                    Nhanh (Tức thì)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("ai")}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors duration-150"
                    style={{
                      backgroundColor: mode === "ai" ? "#E91E8C" : "transparent",
                      color: mode === "ai" ? "#FFFFFF" : "var(--text-muted)",
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>AI Ngữ cảnh</span>
                  </button>
                </div>

                {mode === "ai" && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TRANSLATE_TONES.map((t) => {
                      const active = tone === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTone(t.id)}
                          className="px-2.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors duration-150"
                          style={{
                            backgroundColor: active ? "rgba(233, 30, 140, 0.12)" : "var(--bg-input)",
                            borderColor: active ? "#E91E8C" : "var(--border-default)",
                            color: active ? "#E91E8C" : "var(--text-muted)",
                          }}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {activeTab === "text" ? (
            <div className="space-y-6">
              {/* Two-Column Translator Box (Stacks cleanly on Mobile) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Source Panel */}
                <div
                  className="rounded-3xl border flex flex-col overflow-hidden"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    borderColor: "var(--border-default)",
                    boxShadow: "var(--shadow-sm)",
                  }}
                >
                  <div className="relative flex-1 p-4 sm:p-5">
                    <textarea
                      value={sourceText}
                      onChange={(e) => {
                        setSourceText(e.target.value);
                        setPracticeTarget(null);
                      }}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !translating) {
                          performTranslate({ forceMode: mode, includeBreakdown: false });
                        }
                      }}
                      rows={6}
                      maxLength={5000}
                      placeholder="Nhập hoặc dán từ vựng, câu hội thoại hoặc đoạn văn cần dịch... (Ctrl+Enter để dịch ngay)"
                      className="w-full h-full min-h-[150px] resize-none bg-transparent outline-none text-base sm:text-lg leading-relaxed pr-8"
                      style={{ color: "var(--text-main)" }}
                    />
                    {sourceText && (
                      <button
                        type="button"
                        onClick={() => {
                          cancelInFlightTranslation();
                          setSourceText("");
                          setTranslatedText("");
                          setBreakdown(null);
                          setPracticeTarget(null);
                        }}
                        aria-label="Xóa văn bản nguồn"
                        className="absolute top-3.5 right-3.5 w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer hover:bg-[#E91E8C]/10"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div
                    className="px-4 py-3 border-t flex flex-wrap items-center justify-between gap-2"
                    style={{ borderColor: "var(--border-default)" }}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!sourceText.trim() || Boolean(speakingKey)}
                        onClick={() => handleSpeak(sourceText, effectiveSourceLang, "normal")}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 hover:border-[#E91E8C]"
                        style={{
                          backgroundColor: "var(--bg-input)",
                          borderColor: "var(--border-default)",
                        }}
                      >
                        <Volume2 className="w-4 h-4 text-[#E91E8C]" />
                        <span>Nghe gốc</span>
                      </button>
                      <button
                        type="button"
                        disabled={!sourceText.trim()}
                        onClick={() =>
                          setPracticeTarget({
                            text: sourceText.trim(),
                            lang: effectiveSourceLang,
                            phonetic: breakdown?.phonetic,
                            tip: breakdown?.pronunciationTip,
                          })
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 hover:border-[#E91E8C]"
                        style={{
                          backgroundColor: "var(--bg-input)",
                          borderColor: "var(--border-default)",
                        }}
                      >
                        <Mic className="w-4 h-4 text-[#E91E8C]" />
                        <span>Luyện nói</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {sourceText.length} / 5.000
                      </span>
                      <button
                        type="button"
                        disabled={!sourceText.trim() || translating}
                        onClick={() => performTranslate({ forceMode: mode, includeBreakdown: false })}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 lumina-press cursor-pointer"
                      >
                        {translating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Dịch ngay</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Target Panel */}
                <div
                  className="rounded-3xl border flex flex-col overflow-hidden"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-default)",
                    boxShadow: "var(--shadow-sm)",
                  }}
                >
                  <div className="flex-1 p-4 sm:p-5 min-h-[150px]">
                    {suggestion && <div data-testid="approved-match" className="mb-3 rounded-xl border p-3 text-sm">
                      <p className="font-semibold">Bạn đã duyệt</p>
                      {!usingMemory && <p className="whitespace-pre-wrap break-words">{suggestion.answer}</p>}
                      {usingMemory ? <button type="button" className="underline py-2"
                        onClick={()=>{setChosen(null); if(!machineText) void performTranslate();}}>
                        Xem bản máy
                      </button> : <button type="button" className="underline py-2" onClick={chooseReviewed}>
                        Dùng bản đã sửa
                      </button>}
                    </div>}
                    {!usingMemory && !translating && translatedText && translationInfo && (
                      <p role="status" className="mb-3 text-sm font-medium">{translationInfo} · Đối chiếu tên, số liệu và nghĩa câu với bản gốc.</p>
                    )}
                    {translating ? (
                      <div className="space-y-2.5 pt-1" aria-busy="true">
                        <div className="h-5 w-4/5 rounded-lg lumina-shimmer" />
                        <div className="h-5 w-3/5 rounded-lg lumina-shimmer" />
                        <div className="h-5 w-2/3 rounded-lg lumina-shimmer" />
                      </div>
                    ) : translatedText ? (
                      <p className="text-base sm:text-lg leading-relaxed whitespace-pre-wrap break-words font-medium">
                        {translatedText}
                      </p>
                    ) : (
                      <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                        Bản dịch sẽ xuất hiện tại đây...
                      </p>
                    )}
                  </div>

                  <div
                    className="px-4 py-3 border-t flex flex-wrap items-center justify-between gap-2"
                    style={{ borderColor: "var(--border-default)" }}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!translatedText.trim() || Boolean(speakingKey)}
                        onClick={() => handleSpeak(translatedText, targetLang, "normal")}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 hover:border-[#E91E8C]"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          borderColor: "var(--border-default)",
                        }}
                      >
                        <Volume2 className="w-4 h-4 text-[#E91E8C]" />
                        <span>Nghe bản dịch</span>
                      </button>

                      <button
                        type="button"
                        disabled={!translatedText.trim()}
                        onClick={() =>
                          setPracticeTarget({
                            text: translatedText.trim(),
                            lang: targetLang,
                          })
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 hover:border-[#E91E8C]"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          borderColor: "var(--border-default)",
                        }}
                      >
                        <Mic className="w-4 h-4 text-[#E91E8C]" />
                        <span>Luyện nói bản dịch</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!sourceText.trim()}
                        onClick={handleToggleSaveCurrent}
                        aria-label="Lưu vào sổ tay từ vựng"
                        className="w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer disabled:opacity-45"
                        style={{
                          backgroundColor: isCurrentSaved
                            ? "rgba(245, 158, 11, 0.14)"
                            : "var(--bg-card)",
                          borderColor: isCurrentSaved
                            ? "rgba(245, 158, 11, 0.4)"
                            : "var(--border-default)",
                          color: isCurrentSaved ? "#D97706" : "var(--text-muted)",
                        }}
                      >
                        <Star className={`w-4 h-4 ${isCurrentSaved ? "fill-current" : ""}`} />
                      </button>

                      <button
                        type="button"
                        disabled={!translatedText.trim()}
                        onClick={handleCopy}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          borderColor: "var(--border-default)",
                        }}
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Đã chép</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Sao chép</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  {scope !== undefined ? (scope && <PersonalMemory
                    book={book} setBook={setBook} scope={scope} language={sourceLang} source={sourceText} target={targetLang}
                    translation={!translating && translationInfo ? translatedText : ""}
                  />) : <TranslationExamples
                    source={sourceText.trim()}
                    language={effectiveSourceLang}
                    translation={targetLang === "vi" && !translating && translationInfo ? translatedText : ""}
                  />}
                </div>
              </div>

              {/* Pronunciation Coach */}
              <PronunciationCoach
                text={currentPracticeText}
                lang={currentPracticeLang}
                phonetic={currentPracticePhonetic}
                pronunciationTip={currentPracticeTip}
                onSpeak={handleSpeak}
                speakingKey={speakingKey}
              />

              {/* Sentence Breakdown & Dictionary */}
              <SentenceBreakdownCard
                breakdown={breakdown}
                loading={breakdownLoading}
                sourceLang={effectiveSourceLang}
                sourceText={sourceText}
                isSaved={isCurrentSaved}
                onRequestBreakdown={() =>
                  performTranslate({ forceMode: "ai", includeBreakdown: true })
                }
                onSaveVocab={handleToggleSaveCurrent}
                onSpeak={handleSpeak}
                onSelectPractice={(txt, lng, ph) => {
                  setPracticeTarget({ text: txt, lang: lng, phonetic: ph });
                  toast.info("Đã đưa cụm từ lên Phòng Luyện Phát Âm.");
                }}
                speakingKey={speakingKey}
              />
            </div>
          ) : (
            <div className="space-y-6">
              <ImageTranslatePanel
                sourceLang={sourceLang}
                targetLang={targetLang}
                onSpeak={handleSpeak}
                onPracticeFromImage={(txt, lng) => {
                  const resolved = lng === "auto" ? detectLanguageQuick(txt) : lng;
                  setPracticeTarget({ text: txt, lang: resolved });
                  toast.info("Đã chọn câu từ ảnh để luyện phát âm bên dưới.");
                }}
                onSaveVocab={(src, tr, sLang, tLang) => {
                  const nextItem: SavedVocabItem = {
                    id: `v_${Date.now()}`,
                    sourceText: src,
                    translatedText: tr,
                    sourceLang: sLang,
                    targetLang: tLang,
                    savedAt: Date.now(),
                  };
                  persistVocab([nextItem, ...savedVocab]);
                  toast.success("Đã lưu câu từ ảnh vào Sổ tay Từ vựng.");
                }}
              />

              {practiceTarget && (
                <PronunciationCoach
                  text={practiceTarget.text}
                  lang={practiceTarget.lang}
                  phonetic={practiceTarget.phonetic}
                  onSpeak={handleSpeak}
                  speakingKey={speakingKey}
                />
              )}
            </div>
          )}

          {/* Vocabulary Notebook & History */}
          <VocabNotebookDrawer
            savedVocab={savedVocab}
            history={history}
            onDeleteVocab={(id) => persistVocab(savedVocab.filter((v) => v.id !== id))}
            onClearHistory={() => {
              setHistory([]);
              try {
                localStorage.removeItem(HISTORY_STORAGE_KEY);
              } catch {}
            }}
            onLoadItem={(txt, sLang, tLang) => {
              cancelInFlightTranslation();
              setActiveTab("text");
              setSourceLang(sLang);
              setTargetLang(tLang);
              setSourceText(txt);
              setTranslatedText("");
              setBreakdown(null);
              setPracticeTarget({ text: txt, lang: sLang });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onSpeak={handleSpeak}
            onPractice={(txt, lng, ph) => {
              setActiveTab("text");
              setPracticeTarget({ text: txt, lang: lng, phonetic: ph });
            }}
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
