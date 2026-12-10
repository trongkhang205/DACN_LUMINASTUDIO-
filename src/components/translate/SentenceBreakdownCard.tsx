"use client";

import React from "react";
import { BookOpen, Loader2, Mic, Sparkles, Star, Volume2 } from "lucide-react";
import { TranslateBreakdownData } from "@/lib/translate-utils";

interface SentenceBreakdownCardProps {
  breakdown: TranslateBreakdownData | null;
  loading: boolean;
  sourceLang: string;
  sourceText: string;
  isSaved: boolean;
  onRequestBreakdown: () => void;
  onSaveVocab: () => void;
  onSpeak: (text: string, lang: string, speed: "normal" | "slow") => Promise<void>;
  onSelectPractice: (text: string, lang: string, phonetic?: string) => void;
  speakingKey: string | null;
}

export function SentenceBreakdownCard({
  breakdown,
  loading,
  sourceLang,
  sourceText,
  isSaved,
  onRequestBreakdown,
  onSaveVocab,
  onSpeak,
  onSelectPractice,
  speakingKey,
}: SentenceBreakdownCardProps) {
  if (!sourceText.trim()) return null;

  return (
    <div
      className="rounded-3xl border p-5 sm:p-6 space-y-5"
      style={{
        backgroundColor: "var(--bg-card)",
        borderColor: "var(--border-default)",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#E91E8C]/10 text-[#E91E8C] flex items-center justify-center">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-extrabold">Giải phẫu câu &amp; Từ điển AI</h3>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Phiên âm IPA / Romaji / Pinyin, cấu trúc ngữ pháp và ví dụ thực tế
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSaveVocab}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 lumina-press cursor-pointer"
            style={{
              backgroundColor: isSaved ? "rgba(245, 158, 11, 0.14)" : "var(--bg-input)",
              borderColor: isSaved ? "rgba(245, 158, 11, 0.4)" : "var(--border-default)",
              color: isSaved ? "#D97706" : "var(--text-main)",
            }}
          >
            <Star className={`w-4 h-4 ${isSaved ? "fill-current" : ""}`} />
            <span>{isSaved ? "Đã lưu Sổ tay" : "Lưu Sổ tay"}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={onRequestBreakdown}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#E91E8C] hover:bg-[#C01278] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 lumina-press cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Đang phân tích...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>{breakdown ? "Phân tích lại" : "Giải phẫu câu ngay"}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {loading && (
        <div className="space-y-3" aria-busy="true">
          <div className="h-12 rounded-2xl lumina-shimmer" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="h-20 rounded-2xl lumina-shimmer" />
            <div className="h-20 rounded-2xl lumina-shimmer" />
            <div className="h-20 rounded-2xl lumina-shimmer" />
          </div>
        </div>
      )}

      {!loading && !breakdown && (
        <p className="text-xs sm:text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
          Nhấn <strong>Giải phẫu câu ngay</strong> để AI bóc tách phiên âm chuẩn, từng cụm ngữ pháp, nghĩa mở rộng và câu ví dụ song ngữ cho đoạn bạn đang tra.
        </p>
      )}

      {!loading && breakdown && (
        <div className="space-y-5 lumina-enter">
          {/* Phonetic & Part of speech */}
          <div
            className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: "var(--bg-secondary)",
              borderColor: "var(--border-default)",
            }}
          >
            <div className="space-y-1">
              {breakdown.partOfSpeech && (
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#E91E8C]/12 text-[#E91E8C]">
                  {breakdown.partOfSpeech}
                </span>
              )}
              {breakdown.phonetic && (
                <p className="text-sm sm:text-base font-bold text-[#E91E8C]">
                  {breakdown.phonetic}
                </p>
              )}
            </div>

            {breakdown.definitions.length > 0 && (
              <ul className="space-y-1 text-xs sm:text-sm">
                {breakdown.definitions.map((def, idx) => (
                  <li key={idx} className="leading-snug">
                    <span className="font-bold text-[#E91E8C] mr-1.5">{idx + 1}.</span>
                    <span>{def}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Sentence Breakdown Segments */}
          {breakdown.breakdown.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Tách cụm cấu trúc &amp; Ngữ pháp
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {breakdown.breakdown.map((part, idx) => (
                  <div
                    key={`${part.segment}-${idx}`}
                    className="p-3.5 rounded-2xl border space-y-1 lumina-card-hover"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-default)",
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-extrabold text-sm">{part.segment}</p>
                      <button
                        type="button"
                        onClick={() => onSelectPractice(part.segment, sourceLang, part.reading)}
                        title="Đưa cụm này lên luyện phát âm"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#E91E8C] hover:bg-[#E91E8C]/12 cursor-pointer shrink-0"
                      >
                        <Mic className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {part.reading && (
                      <p className="text-xs font-semibold text-[#E91E8C]">{part.reading}</p>
                    )}
                    <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                      {part.role}
                    </p>
                    <p className="text-xs leading-snug">{part.meaning}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bilingual Examples */}
          {breakdown.examples.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Ví dụ sử dụng thực tế
              </p>
              <div className="space-y-2">
                {breakdown.examples.map((ex, idx) => {
                  const isBusy = speakingKey === `ex:${ex.source}`;
                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-2xl border flex items-start justify-between gap-3"
                      style={{
                        backgroundColor: "var(--bg-secondary)",
                        borderColor: "var(--border-default)",
                      }}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-sm font-semibold">{ex.source}</p>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {ex.target}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onSpeak(ex.source, sourceLang, "normal")}
                          aria-label="Nghe câu ví dụ"
                          className="w-8 h-8 rounded-xl border flex items-center justify-center text-[#E91E8C] cursor-pointer hover:bg-[#E91E8C]/10"
                          style={{ borderColor: "var(--border-default)" }}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectPractice(ex.source, sourceLang)}
                          aria-label="Luyện phát âm câu ví dụ này"
                          className="w-8 h-8 rounded-xl border flex items-center justify-center text-[#E91E8C] cursor-pointer hover:bg-[#E91E8C]/10"
                          style={{ borderColor: "var(--border-default)" }}
                        >
                          <Mic className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
