"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { Compass, X, ChevronLeft, ChevronRight, ExternalLink, RotateCcw } from "lucide-react";
import type { GuideRole } from "@/lib/guide/catalog";
import {
  type GuideTourGoal,
  getGuideTourByGoal,
  loadTourState,
  saveTourState,
  resolveTourStepPresentation,
} from "@/lib/guide/tours";

export interface GuideTourProps {
  goal: GuideTourGoal;
  isDark?: boolean;
  isJobRunning?: boolean;
  compact?: boolean;
}

function resolveSessionRole(session: ReturnType<typeof useSession>["data"]): GuideRole {
  if (!session?.user) return "guest";
  const raw = (session.user as { role?: number | string }).role;
  if (typeof raw === "number" && raw >= 1) return "admin";
  if (raw === "admin" || raw === "ADMIN") return "admin";
  return "author";
}

export function GuideTour({
  goal,
  isDark = false,
  isJobRunning = false,
  compact = false,
}: GuideTourProps) {
  const { data: session } = useSession();
  const accountId =
    (session?.user as { id?: string; email?: string } | undefined)?.id ||
    session?.user?.email ||
    "guest";
  const userRole = resolveSessionRole(session);
  const tour = getGuideTourByGoal(goal);

  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(1280);
  const [targetFound, setTargetFound] = useState(true);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const currentStep = tour.steps[Math.min(stepIndex, tour.steps.length - 1)];

  const refreshEnvironment = useCallback(() => {
    if (typeof window === "undefined") return;
    setViewportWidth(window.innerWidth);
    const el = document.querySelector(currentStep.targetSelector);
    setTargetFound(Boolean(el));
  }, [currentStep.targetSelector]);

  useEffect(() => {
    if (!open) return;
    refreshEnvironment();
    window.addEventListener("resize", refreshEnvironment);
    return () => window.removeEventListener("resize", refreshEnvironment);
  }, [open, refreshEnvironment]);

  const closeAndPersist = useCallback(
    (completed: boolean) => {
      saveTourState(accountId, goal, {
        dismissed: !completed,
        completed,
        lastStepIndex: stepIndex,
        updatedAt: Date.now(),
      });
      setOpen(false);
      queueMicrotask(() => triggerRef.current?.focus());
    },
    [accountId, goal, stepIndex]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeAndPersist(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, closeAndPersist]);

  const handleOpenTour = () => {
    if (isJobRunning) return;
    const saved = loadTourState(accountId, goal);
    setStepIndex(saved.completed ? 0 : Math.min(saved.lastStepIndex, tour.steps.length - 1));
    setOpen(true);
  };

  const presentation = resolveTourStepPresentation({
    step: currentStep,
    targetFound,
    userRole,
    viewportWidth,
  });

  const isLastStep = stepIndex >= tour.steps.length - 1;

  return (
    <div className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        disabled={isJobRunning}
        data-testid="guide-tour-trigger"
        onClick={handleOpenTour}
        title={isJobRunning ? "Đang có tác vụ chạy nền, tạm ẩn hướng dẫn tương tác" : `Xem nhanh ${tour.label}`}
        className={`inline-flex items-center gap-1 rounded-lg text-xs font-bold border transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-50 ${
          compact ? "px-2 py-1.5" : "px-2.5 py-1.5"
        } ${
          isDark
            ? "bg-slate-800 border-slate-700 text-pink-300 hover:border-pink-500"
            : "bg-white border-pink-200 text-[#E91E8C] hover:bg-pink-50"
        }`}
      >
        <Compass className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden md:inline">Hướng dẫn nhanh</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={tour.label}
          data-testid="guide-tour-dialog"
          data-presentation-mode={presentation.mode}
          className={`fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[1100] rounded-2xl border p-4 shadow-2xl space-y-3 ${
            isDark
              ? "bg-[#111527] border-pink-500/40 text-slate-100"
              : "bg-white border-pink-300 text-[#1A0A14]"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wide text-[#E91E8C]">
                {tour.label} · Bước {stepIndex + 1}/{tour.steps.length}
              </span>
              <h3 className="text-sm font-extrabold mt-0.5">{currentStep.title}</h3>
            </div>
            <button
              type="button"
              aria-label="Đóng hướng dẫn (Esc)"
              data-testid="guide-tour-close"
              onClick={() => closeAndPersist(false)}
              className="p-1 rounded-lg hover:bg-pink-500/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className={`text-xs leading-relaxed ${isDark ? "text-slate-300" : "text-slate-700"}`}>
            {currentStep.description}
          </p>

          <p className="text-[11px] rounded-lg px-2.5 py-1.5 bg-pink-500/10 text-[#E91E8C] font-semibold">
            {currentStep.sampleNote}
          </p>

          {presentation.mode === "text_fallback" && (
            <div
              data-testid="guide-tour-text-fallback"
              className={`rounded-xl border p-2.5 text-[11px] space-y-1.5 ${
                isDark
                  ? "bg-slate-900 border-amber-500/30 text-amber-200"
                  : "bg-amber-50 border-amber-200 text-amber-900"
              }`}
            >
              <div>{presentation.reason}</div>
              <a
                href={presentation.fallbackHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-[#E91E8C] hover:underline"
              >
                <span>Mở bài hướng dẫn chữ chi tiết (tab mới)</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          <div className="pt-2 border-t border-pink-500/15 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="guide-tour-skip"
              onClick={() => closeAndPersist(false)}
              className="text-xs font-semibold text-slate-500 hover:text-[#E91E8C] cursor-pointer"
            >
              Bỏ qua
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={stepIndex === 0}
                data-testid="guide-tour-prev"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-pink-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Lùi</span>
              </button>

              {isLastStep ? (
                <button
                  type="button"
                  data-testid="guide-tour-finish"
                  onClick={() => closeAndPersist(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#E91E8C] text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Hoàn tất</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="guide-tour-next"
                  onClick={() => setStepIndex((i) => Math.min(tour.steps.length - 1, i + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#E91E8C] text-white cursor-pointer"
                >
                  <span>Tiếp</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
