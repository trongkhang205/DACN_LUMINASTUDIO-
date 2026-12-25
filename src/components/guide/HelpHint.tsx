"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { HelpCircle, ExternalLink, X } from "lucide-react";

export interface HelpHintProps {
  title: string;
  whatItDoes: string;
  whenToUse: string;
  impact: string;
  articleSlug: string;
  isDark?: boolean;
  align?: "left" | "right";
  testId?: string;
}

export function HelpHint({
  title,
  whatItDoes,
  whenToUse,
  impact,
  articleSlug,
  isDark = false,
  align = "right",
  testId = "help-hint",
}: HelpHintProps) {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        data-testid={`${testId}-trigger`}
        aria-label={`Trợ giúp: ${title}`}
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center justify-center w-7 h-7 rounded-full border transition-colors motion-reduce:transition-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#E91E8C] ${
          isDark
            ? "bg-slate-900 border-slate-700 text-pink-300 hover:border-pink-500"
            : "bg-white border-pink-200 text-[#E91E8C] hover:bg-pink-50"
        }`}
      >
        <HelpCircle className="w-4 h-4" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label={`Giải thích: ${title}`}
          data-testid={`${testId}-popover`}
          className={`absolute top-full mt-2 z-50 w-72 sm:w-80 rounded-xl border p-3.5 shadow-xl text-left ${
            align === "left" ? "left-0" : "right-0"
          } ${
            isDark
              ? "bg-[#111527] border-pink-500/30 text-slate-100"
              : "bg-white border-pink-200 text-[#1A0A14]"
          }`}
        >
          <div className="flex items-start justify-between gap-2 mb-2">
            <h4 className="text-xs font-extrabold">{title}</h4>
            <button
              type="button"
              aria-label="Đóng trợ giúp"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              className="p-0.5 rounded hover:bg-pink-500/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <dl className="space-y-1.5 text-[11px] leading-relaxed">
            <div>
              <dt className="font-bold text-[#E91E8C]">Để làm gì:</dt>
              <dd className={isDark ? "text-slate-300" : "text-slate-700"}>{whatItDoes}</dd>
            </div>
            <div>
              <dt className="font-bold text-[#E91E8C]">Khi nào dùng:</dt>
              <dd className={isDark ? "text-slate-300" : "text-slate-700"}>{whenToUse}</dd>
            </div>
            <div>
              <dt className="font-bold text-[#E91E8C]">Ảnh hưởng thời gian / chi phí:</dt>
              <dd className={isDark ? "text-slate-300" : "text-slate-700"}>{impact}</dd>
            </div>
          </dl>
          <div className="mt-3 pt-2 border-t border-pink-500/15 flex items-center justify-between">
            <a
              href={`/guide/${articleSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`${testId}-full-link`}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#E91E8C] hover:underline"
            >
              <span>Mở bài hướng dẫn đầy đủ (tab mới, không mất nháp)</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
