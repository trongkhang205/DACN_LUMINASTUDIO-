"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Sparkles, Send, BookOpen, AlertCircle, ShieldAlert, CheckCircle2 } from "lucide-react";
import type { GuideRole } from "@/lib/guide/catalog";
import { answerGuideQuestion, type GuideAnswerResult } from "@/lib/guide/answer";

export interface GuideAssistantProps {
  userRole: GuideRole;
  disabledFeatureIds?: string[];
}

export function GuideAssistant({ userRole, disabledFeatureIds }: GuideAssistantProps) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<GuideAnswerResult | null>(null);

  const runAsk = (raw: string) => {
    const trimmed = raw.trim();
    setQuestion(raw);
    const ans = answerGuideQuestion({
      question: trimmed,
      userRole,
      disabledFeatureIds,
    });
    setResult(ans);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runAsk(question);
  };

  return (
    <section
      data-testid="guide-assistant-box"
      className="rounded-2xl border border-pink-200 dark:border-pink-500/25 bg-white dark:bg-[#111527] p-5 sm:p-6 shadow-sm space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#E91E8C]" />
          <h2 className="text-sm sm:text-base font-extrabold">
            Trợ lý hướng dẫn có căn cứ (Lumina Guide)
          </h2>
        </div>
        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          Tra cứu cục bộ · 0 GPU · Không gửi bản thảo
        </span>
      </div>

      <p className="text-xs text-slate-600 dark:text-slate-300">
        Đặt câu hỏi bằng tiếng Việt có dấu hoặc không dấu. Trợ lý chỉ trả lời dựa trên 10 nhóm tài liệu đã duyệt — không bịa nút, không tự thao tác và hoạt động ngay cả khi AI tắt.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          data-testid="guide-assistant-input"
          placeholder="Ví dụ: Làm sao nối thêm 5 trang vào đúng chap đang vẽ?"
          aria-label="Hỏi trợ lý hướng dẫn Lumina"
          className="flex-1 px-3.5 py-2.5 rounded-xl border border-pink-200 dark:border-slate-700 bg-[#FFF5F9]/60 dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#E91E8C]"
        />
        <button
          type="submit"
          data-testid="guide-assistant-submit"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-[#E91E8C] text-white hover:opacity-95 cursor-pointer shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Hỏi ngay</span>
        </button>
      </form>

      {result && (
        <div
          data-testid="guide-assistant-result"
          data-status={result.status}
          className="rounded-xl border border-pink-100 dark:border-slate-800 bg-[#FFF5F9]/50 dark:bg-slate-900/60 p-4 space-y-3"
        >
          <div className="flex items-start gap-2">
            {result.status === "answered" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
            ) : result.status === "role_restricted" || result.status === "feature_disabled" ? (
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#E91E8C] mt-0.5 shrink-0" />
            )}
            <p className="text-xs sm:text-sm font-semibold leading-relaxed">{result.summary}</p>
          </div>

          {result.steps.length > 0 && (
            <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-700 dark:text-slate-300">
              {result.steps.map((st, idx) => (
                <li key={idx}>{st}</li>
              ))}
            </ol>
          )}

          {result.recoveryTip && (
            <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 rounded-lg px-3 py-2">
              Lưu ý khắc phục: {result.recoveryTip}
            </p>
          )}

          {result.clarificationOptions.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1" data-testid="guide-assistant-clarify-options">
              {result.clarificationOptions.map((opt) => (
                <button
                  key={opt.slug}
                  type="button"
                  onClick={() => runAsk(opt.prompt)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold border border-pink-300 dark:border-pink-500/40 bg-white dark:bg-slate-900 text-[#E91E8C] hover:bg-pink-50 dark:hover:bg-pink-500/10 cursor-pointer"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-pink-200/60 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            {result.sourceSlug && result.articleHref ? (
              <Link
                href={result.articleHref}
                data-testid="guide-assistant-source-link"
                className="inline-flex items-center gap-1 font-bold text-[#E91E8C] hover:underline"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Nguồn: {result.sourceTitle}</span>
              </Link>
            ) : (
              <Link href="/guide" className="text-xs font-bold text-[#E91E8C] hover:underline">
                Xem toàn bộ danh mục Lumina Guide
              </Link>
            )}

            {result.actionHref && result.actionLabel && (
              <Link
                href={result.actionHref}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#E91E8C] text-white"
              >
                {result.actionLabel}
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
