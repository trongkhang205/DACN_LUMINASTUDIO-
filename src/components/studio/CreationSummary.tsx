"use client";

import React, { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  BASIC_WIZARD_STEPS,
  STUDIO_ACTION_DEFINITIONS,
  estimateCreationImpact,
  listActiveAdvancedOverrides,
  type AdvancedResetScope,
  type BasicWizardStepId,
  type SharedCreationState,
  type StudioExperienceMode,
} from "@/lib/studio/creation-mode";

interface CreationSummaryProps {
  isDark: boolean;
  mode: StudioExperienceMode;
  onModeChange: (next: StudioExperienceMode) => void;
  basicStep: BasicWizardStepId;
  onBasicStepChange: (next: BasicWizardStepId) => void;
  state: SharedCreationState;
  defaultSeed: number;
  projectTitle?: string | null;
  chapterLabel?: string | null;
  lockedCastCount: number;
  onSeedChange: (seed: number) => void;
  onResetScope: (scope: AdvancedResetScope) => void;
  onJumpToSection?: (step: BasicWizardStepId) => void;
}

export function CreationSummary({
  isDark,
  mode,
  onModeChange,
  basicStep,
  onBasicStepChange,
  state,
  defaultSeed,
  projectTitle,
  chapterLabel,
  lockedCastCount,
  onSeedChange,
  onResetScope,
  onJumpToSection,
}: CreationSummaryProps) {
  const [showActionLegend, setShowActionLegend] = useState(false);

  const defaultRefState: SharedCreationState = {
    ...state,
    pageBaseSeed: defaultSeed,
    scriptQualityMode: "mangaka_hybrid",
    renderQuality: "fast",
    adaptiveResolution: true,
    environmentAnchorEn: "",
    layoutTemplate: "manga_impact_splash",
    panelCount: 4,
  };
  const activeOverrides = listActiveAdvancedOverrides(state, defaultRefState);
  const impact = estimateCreationImpact({
    productionMode: state.productionMode,
    panelCount: state.panelCount,
    targetPages: state.targetPages,
    renderQuality: state.renderQuality,
    adaptiveResolution: state.adaptiveResolution,
    projectTitle,
    chapterLabel,
  });

  const stepIndex = Math.max(
    0,
    BASIC_WIZARD_STEPS.findIndex((s) => s.id === basicStep)
  );
  const currentStep = BASIC_WIZARD_STEPS[stepIndex] || BASIC_WIZARD_STEPS[0];

  const handleScopedReset = (scope: AdvancedResetScope, label: string) => {
    if (
      scope === "all_advanced" &&
      !confirm("Đặt lại toàn bộ tùy chọn nâng cao về mặc định? Ý tưởng và danh sách nhân vật vẫn được giữ nguyên.")
    ) {
      return;
    }
    onResetScope(scope);
    void label;
  };

  return (
    <section
      data-testid="creation-summary"
      aria-label="Chế độ sáng tác và tóm tắt trước khi tạo"
      className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 motion-reduce:transition-none ${
        isDark
          ? "bg-slate-900/90 border-slate-800 text-slate-100"
          : "bg-[#FFF5F9] border-pink-200 text-[#1A0A14]"
      }`}
    >
      {/* Mode Switcher + Save Destination */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Chế độ giao diện Studio"
          className={`inline-flex items-center p-1 rounded-xl border text-xs font-bold ${
            isDark ? "bg-slate-950 border-slate-800" : "bg-white border-pink-200"
          }`}
        >
          <button
            type="button"
            data-testid="studio-mode-basic"
            aria-pressed={mode === "basic"}
            onClick={() => onModeChange("basic")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg cursor-pointer transition-colors motion-reduce:transition-none ${
              mode === "basic"
                ? "bg-[#E91E8C] text-white"
                : isDark
                  ? "text-slate-300 hover:text-white"
                  : "text-[#6B2D50] hover:text-[#1A0A14]"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Cơ bản</span>
          </button>
          <button
            type="button"
            data-testid="studio-mode-advanced"
            aria-pressed={mode === "advanced"}
            onClick={() => onModeChange("advanced")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg cursor-pointer transition-colors motion-reduce:transition-none ${
              mode === "advanced"
                ? "bg-[#E91E8C] text-white"
                : isDark
                  ? "text-slate-300 hover:text-white"
                  : "text-[#6B2D50] hover:text-[#1A0A14]"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Nâng cao</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span
            data-testid="creation-save-destination"
            className={`px-2.5 py-1 rounded-lg border font-semibold ${
              isDark
                ? "bg-slate-950 border-slate-800 text-slate-300"
                : "bg-white border-pink-200 text-[#6B2D50]"
            }`}
          >
            Nơi lưu: {impact.saveDestinationVi}
          </span>
          <button
            type="button"
            data-testid="toggle-action-guide"
            aria-expanded={showActionLegend}
            onClick={() => setShowActionLegend((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-[#E91E8C] hover:underline cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
            <span>Phân biệt 6 nút thao tác</span>
          </button>
        </div>
      </div>

      {/* BASIC MODE: 4-step guided flow + plain impact summary + active advanced overrides */}
      {mode === "basic" ? (
        <div className="space-y-3" data-testid="studio-basic-flow">
          <ol className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" aria-label="4 bước sáng tác cơ bản">
            {BASIC_WIZARD_STEPS.map((step, idx) => {
              const isCurrent = step.id === basicStep;
              return (
                <li key={step.id}>
                  <button
                    type="button"
                    data-testid={`basic-step-${step.id}`}
                    aria-current={isCurrent ? "step" : undefined}
                    onClick={() => {
                      onBasicStepChange(step.id);
                      onJumpToSection?.(step.id);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors motion-reduce:transition-none ${
                      isCurrent
                        ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                        : isDark
                          ? "bg-slate-950 border-slate-800 text-slate-300 hover:border-pink-500/40"
                          : "bg-white border-pink-200 text-[#6B2D50] hover:border-[#E91E8C]/40"
                    }`}
                  >
                    <span className="block truncate">{step.shortLabel}</span>
                    <span className={`block text-[10px] font-normal truncate ${isCurrent ? "text-pink-100" : "opacity-75"}`}>
                      Bước {idx + 1}/4
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div
            className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
              isDark ? "bg-slate-950/80 border-slate-800" : "bg-white border-pink-100"
            }`}
          >
            <div className="space-y-1 min-w-0">
              <p className="font-extrabold text-[#E91E8C]">
                Bước {currentStep.order}/4: {currentStep.title}
              </p>
              <p className={isDark ? "text-slate-300" : "text-[#6B2D50]"}>{currentStep.helperVi}</p>
              <p className="text-[11px] font-semibold" data-testid="basic-impact-summary">
                Dự kiến: <strong>{impact.totalPanels} khung</strong> · {impact.estTimeLabelVi} ·{" "}
                {lockedCastCount > 0 ? `${lockedCastCount} nhân vật khóa` : "chưa khóa nhân vật"} ·{" "}
                {impact.qualityLabelVi}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="basic-step-prev"
                disabled={stepIndex <= 0}
                onClick={() => {
                  const prev = BASIC_WIZARD_STEPS[Math.max(0, stepIndex - 1)];
                  onBasicStepChange(prev.id);
                  onJumpToSection?.(prev.id);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold disabled:opacity-40 cursor-pointer ${
                  isDark ? "bg-slate-900 border-slate-700" : "bg-[#FDF2F8] border-pink-200"
                }`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Quay lại</span>
              </button>
              <button
                type="button"
                data-testid="basic-step-next"
                disabled={stepIndex >= BASIC_WIZARD_STEPS.length - 1}
                onClick={() => {
                  const next = BASIC_WIZARD_STEPS[Math.min(BASIC_WIZARD_STEPS.length - 1, stepIndex + 1)];
                  onBasicStepChange(next.id);
                  onJumpToSection?.(next.id);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E91E8C] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <span>Bước tiếp</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* List any active Advanced settings still in effect without mutating them */}
          {activeOverrides.length > 0 && (
            <div
              role="status"
              data-testid="basic-active-overrides"
              className={`rounded-xl border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                isDark
                  ? "bg-amber-950/30 border-amber-500/30 text-amber-200"
                  : "bg-amber-50 border-amber-200 text-amber-900"
              }`}
            >
              <div className="space-y-0.5">
                <p className="font-bold">Thiết lập Nâng cao đang giữ nguyên hiệu lực:</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {activeOverrides.map((ov) => (
                    <li key={ov.scope}>{ov.label}</li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => onModeChange("advanced")}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#E91E8C] text-white cursor-pointer shrink-0"
              >
                Mở Nâng cao để chỉnh
              </button>
            </div>
          )}
        </div>
      ) : (
        /* ADVANCED MODE: Seed control + Scoped Resets */
        <div
          data-testid="studio-advanced-controls"
          className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
            isDark ? "bg-slate-950/80 border-slate-800" : "bg-white border-pink-100"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 font-bold">
              <span>Seed ảnh gốc:</span>
              <input
                type="number"
                min={1}
                max={2147483647}
                value={state.pageBaseSeed}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(n) && n >= 1) onSeedChange(n);
                }}
                data-testid="advanced-seed-input"
                className={`w-32 px-2.5 py-1 rounded-lg border text-xs font-mono ${
                  isDark
                    ? "bg-slate-900 border-slate-700 text-white"
                    : "bg-[#FDF2F8] border-pink-200 text-[#1A0A14]"
                }`}
              />
            </label>
            <span className="text-[11px] opacity-80">
              ({impact.totalPanels} khung · {impact.estTimeLabelVi})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="advanced-reset-seed"
              onClick={() => handleScopedReset("seed", "Seed")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                isDark ? "bg-slate-900 border-slate-700 hover:border-pink-500" : "bg-[#FDF2F8] border-pink-200 hover:border-[#E91E8C]"
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              Đặt lại Seed
            </button>
            <button
              type="button"
              data-testid="advanced-reset-render"
              onClick={() => handleScopedReset("render", "Chất lượng GPU")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                isDark ? "bg-slate-900 border-slate-700 hover:border-pink-500" : "bg-[#FDF2F8] border-pink-200 hover:border-[#E91E8C]"
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              Đặt lại chất lượng
            </button>
            <button
              type="button"
              data-testid="advanced-reset-all"
              onClick={() => handleScopedReset("all_advanced", "Toàn bộ nâng cao")}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-400/50 text-amber-600 dark:text-amber-300 text-[11px] font-bold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Đặt lại nâng cao
            </button>
          </div>
        </div>
      )}

      {/* 6-action distinction legend */}
      {showActionLegend && (
        <div
          data-testid="studio-action-guide"
          className={`rounded-xl border p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] ${
            isDark ? "bg-slate-950/90 border-slate-800" : "bg-white border-pink-100"
          }`}
        >
          {STUDIO_ACTION_DEFINITIONS.map((act) => (
            <div key={act.id} className="space-y-0.5">
              <p className="font-extrabold text-[#E91E8C]">{act.label}</p>
              <p className={isDark ? "text-slate-300" : "text-[#6B2D50]"}>{act.description}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
