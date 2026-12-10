"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { TRANSLATE_LANGUAGES } from "@/lib/translate-utils";

interface LanguagePickerProps {
  value: string;
  onChange: (code: string) => void;
  allowAuto?: boolean;
  detectedCode?: string;
  ariaLabel: string;
}

export function LanguagePicker({
  value,
  onChange,
  allowAuto = false,
  detectedCode,
  ariaLabel,
}: LanguagePickerProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const options = allowAuto
    ? [
        {
          code: "auto",
          label: detectedCode
            ? `Tự phát hiện (${
                TRANSLATE_LANGUAGES.find((l) => l.code === detectedCode)?.label || detectedCode
              })`
            : "Tự phát hiện ngôn ngữ",
          nativeLabel: "Auto",
        },
        ...TRANSLATE_LANGUAGES,
      ]
    : TRANSLATE_LANGUAGES;

  const selected = options.find((o) => o.code === value) || options[0];

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="min-h-[42px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-2 w-full sm:w-auto sm:min-w-[185px] lumina-press cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E91E8C]"
        style={{
          backgroundColor: "var(--bg-input)",
          borderColor: open ? "#E91E8C" : "var(--border-default)",
          color: "var(--text-main)",
        }}
      >
        <span className="truncate">{selected.label}</span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-[#E91E8C] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 mt-2 w-60 max-h-72 overflow-y-auto rounded-2xl border p-1.5 z-50 backdrop-blur-xl"
          style={{
            backgroundColor: "var(--bg-card)",
            borderColor: "var(--border-medium)",
            boxShadow: "var(--shadow-lg)",
          }}
        >
          {options.map((opt) => {
            const active = opt.code === value;
            return (
              <li key={opt.code} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.code);
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-left text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors duration-150 hover:bg-[#E91E8C]/10"
                  style={{
                    backgroundColor: active ? "rgba(233, 30, 140, 0.12)" : "transparent",
                    color: active ? "#E91E8C" : "var(--text-main)",
                  }}
                >
                  <div className="min-w-0">
                    <p className="truncate">{opt.label}</p>
                    {opt.nativeLabel !== opt.label && (
                      <p className="text-[11px] font-normal truncate" style={{ color: "var(--text-muted)" }}>
                        {opt.nativeLabel}
                      </p>
                    )}
                  </div>
                  {active && <Check className="w-4 h-4 shrink-0 text-[#E91E8C]" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
