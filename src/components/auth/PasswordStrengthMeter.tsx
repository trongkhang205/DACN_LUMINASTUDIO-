"use client";

import React from "react";
import { Check, Circle } from "lucide-react";
import { evaluatePasswordStrength } from "@/lib/password-strength";

interface PasswordStrengthMeterProps {
  password: string;
}

const BAR_COLORS: Record<string, string> = {
  idle: "bg-slate-200 dark:bg-slate-700",
  weak: "bg-rose-500",
  fair: "bg-amber-500",
  good: "bg-sky-500",
  strong: "bg-emerald-500",
};

const LABEL_COLORS: Record<string, string> = {
  idle: "text-[var(--text-muted)]",
  weak: "text-rose-500",
  fair: "text-amber-600 dark:text-amber-400",
  good: "text-sky-600 dark:text-sky-400",
  strong: "text-emerald-600 dark:text-emerald-400",
};

export function PasswordStrengthMeter({ password }: PasswordStrengthMeterProps) {
  const result = evaluatePasswordStrength(password);

  if (!password) return null;

  return (
    <div className="mt-2.5 space-y-2.5" aria-live="polite">
      <div className="flex items-center justify-between text-xs">
        <span style={{ color: "var(--text-muted)" }}>Độ mạnh mật khẩu</span>
        <span className={`font-semibold ${LABEL_COLORS[result.tone]}`}>{result.label}</span>
      </div>

      <div className="grid grid-cols-4 gap-1.5" role="presentation">
        {[1, 2, 3, 4].map((step) => {
          const active = step <= result.score;
          return (
            <div
              key={step}
              className={`h-1.5 rounded-full transition-colors duration-200 ${
                active ? BAR_COLORS[result.tone] : "bg-pink-100 dark:bg-slate-800"
              }`}
            />
          );
        })}
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
        {result.checks.map((item) => (
          <li
            key={item.id}
            className="flex items-center gap-1.5 text-xs"
            style={{ color: item.passed ? "#10B981" : "var(--text-muted)" }}
          >
            {item.passed ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Circle className="w-3 h-3 shrink-0 opacity-60" />
            )}
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
