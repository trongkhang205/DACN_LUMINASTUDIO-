"use client";

import React, { useState } from "react";
import { Clock, Mic, Search, Star, Trash2, Volume2 } from "lucide-react";
import {
  getLanguageMeta,
  SavedVocabItem,
  TranslateHistoryItem,
} from "@/lib/translate-utils";

interface VocabNotebookDrawerProps {
  savedVocab: SavedVocabItem[];
  history: TranslateHistoryItem[];
  onDeleteVocab: (id: string) => void;
  onClearHistory: () => void;
  onLoadItem: (sourceText: string, sourceLang: string, targetLang: string) => void;
  onSpeak: (text: string, lang: string, speed: "normal" | "slow") => Promise<void>;
  onPractice: (text: string, lang: string, phonetic?: string) => void;
}

export function VocabNotebookDrawer({
  savedVocab,
  history,
  onDeleteVocab,
  onClearHistory,
  onLoadItem,
  onSpeak,
  onPractice,
}: VocabNotebookDrawerProps) {
  const [tab, setTab] = useState<"vocab" | "history">("vocab");
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const filteredVocab = q
    ? savedVocab.filter(
        (v) =>
          v.sourceText.toLowerCase().includes(q) ||
          v.translatedText.toLowerCase().includes(q)
      )
    : savedVocab;

  const filteredHistory = q
    ? history.filter(
        (h) =>
          h.sourceText.toLowerCase().includes(q) ||
          h.translatedText.toLowerCase().includes(q)
      )
    : history;

  return (
    <section
      className="rounded-3xl border p-5 sm:p-6 space-y-4"
      style={{
        backgroundColor: "var(--bg-card)",
        borderColor: "var(--border-default)",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("vocab")}
            className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-150"
            style={{
              backgroundColor: tab === "vocab" ? "#E91E8C" : "var(--bg-input)",
              color: tab === "vocab" ? "#FFFFFF" : "var(--text-main)",
            }}
          >
            <Star className="w-4 h-4" />
            <span>Sổ tay Từ vựng ({savedVocab.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("history")}
            className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-150"
            style={{
              backgroundColor: tab === "history" ? "#E91E8C" : "var(--bg-input)",
              color: tab === "history" ? "#FFFFFF" : "var(--text-main)",
            }}
          >
            <Clock className="w-4 h-4" />
            <span>Lịch sử dịch ({history.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lọc từ đã lưu..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl border text-xs outline-none focus:border-[#E91E8C]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-default)",
                color: "var(--text-main)",
              }}
            />
          </div>

          {tab === "history" && history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold text-rose-500 cursor-pointer hover:bg-rose-500/10"
              style={{ borderColor: "var(--border-default)" }}
            >
              Xóa lịch sử
            </button>
          )}
        </div>
      </div>

      {tab === "vocab" ? (
        filteredVocab.length === 0 ? (
          <p className="text-xs sm:text-sm text-center py-6" style={{ color: "var(--text-muted)" }}>
            Chưa có từ vựng nào được lưu. Nhấn biểu tượng Ngôi sao khi tra từ để tạo bộ Flashcard ôn phát âm cá nhân.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredVocab.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-2xl border flex items-start justify-between gap-3 lumina-card-hover"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  borderColor: "var(--border-default)",
                }}
              >
                <button
                  type="button"
                  onClick={() => onLoadItem(item.sourceText, item.sourceLang, item.targetLang)}
                  className="text-left min-w-0 flex-1 space-y-1 cursor-pointer"
                >
                  <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                    {getLanguageMeta(item.sourceLang).label} &rarr;{" "}
                    {getLanguageMeta(item.targetLang).label}
                  </p>
                  <p className="font-extrabold text-sm break-words">{item.sourceText}</p>
                  {item.phonetic && (
                    <p className="text-xs font-medium text-[#E91E8C]">{item.phonetic}</p>
                  )}
                  <p className="text-xs break-words" style={{ color: "var(--text-body)" }}>
                    {item.translatedText}
                  </p>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSpeak(item.sourceText, item.sourceLang, "normal")}
                    aria-label="Nghe phát âm"
                    className="w-8 h-8 rounded-lg border flex items-center justify-center text-[#E91E8C] cursor-pointer hover:bg-[#E91E8C]/10"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPractice(item.sourceText, item.sourceLang, item.phonetic)}
                    aria-label="Luyện phát âm"
                    className="w-8 h-8 rounded-lg border flex items-center justify-center text-[#E91E8C] cursor-pointer hover:bg-[#E91E8C]/10"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  >
                    <Mic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteVocab(item.id)}
                    aria-label="Xóa khỏi sổ tay"
                    className="w-8 h-8 rounded-lg border flex items-center justify-center text-rose-500 cursor-pointer hover:bg-rose-500/10"
                    style={{ backgroundColor: "var(--bg-card)", borderColor: "var(--border-default)" }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredHistory.length === 0 ? (
        <p className="text-xs sm:text-sm text-center py-6" style={{ color: "var(--text-muted)" }}>
          Chưa có lịch sử dịch nào trên thiết bị này.
        </p>
      ) : (
        <div className="space-y-2">
          {filteredHistory.slice(0, 15).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onLoadItem(item.sourceText, item.sourceLang, item.targetLang)}
              className="w-full text-left p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer transition-colors duration-150 hover:border-[#E91E8C]"
              style={{
                backgroundColor: "var(--bg-secondary)",
                borderColor: "var(--border-default)",
              }}
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-bold truncate">{item.sourceText}</p>
                <p className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
                  {item.translatedText}
                </p>
              </div>
              <span
                className="text-[11px] font-semibold shrink-0"
                style={{ color: "var(--text-muted)" }}
              >
                {getLanguageMeta(item.sourceLang).code.toUpperCase()} &rarr;{" "}
                {getLanguageMeta(item.targetLang).code.toUpperCase()}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
