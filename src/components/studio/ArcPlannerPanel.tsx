"use client";

import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Cpu,
  Layers,
  Loader2,
  Sparkles,
  Users,
  Wand2,
  X,
  Zap,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import {
  detectMetaArcPrompt,
  ParsedMetaArcPlan,
} from "@/lib/studio/arc-planner";

interface GeneratedChapterCache {
  chapterNumber: number;
  title: string;
  scriptText: string;
  detectedPages: number;
  summaryVi: string;
  nextLedger?: unknown;
  scriptModelUsed?: string;
}

interface ArcPlannerPanelProps {
  isDark: boolean;
  promptText: string;
  activeProjectId?: string;
  scriptQualityMode?: "mangaka_hybrid" | "local_offline";
  gpuFocusActive: boolean;
  gpuFocusLabel?: string | null;
  onAcquireFocus: (label: string) => Promise<boolean>;
  onReleaseFocus: () => Promise<void>;
  onLoadChapterToPrompt: (opts: {
    title: string;
    scriptText: string;
    detectedPages: number;
    chapterNumber: number;
    enableFocus: boolean;
    voiceBible?: unknown;
    previousLedger?: unknown;
  }) => void;
}

export function ArcPlannerPanel({
  isDark,
  promptText,
  activeProjectId,
  scriptQualityMode = "mangaka_hybrid",
  gpuFocusActive,
  gpuFocusLabel,
  onAcquireFocus,
  onReleaseFocus,
  onLoadChapterToPrompt,
}: ArcPlannerPanelProps) {
  const detection = useMemo(() => detectMetaArcPrompt(promptText), [promptText]);
  const [dismissedHash, setDismissedHash] = useState<string>("");
  const [planning, setPlanning] = useState(false);
  const [arcPlan, setArcPlan] = useState<ParsedMetaArcPlan | null>(null);
  const [writingChapterNum, setWritingChapterNum] = useState<number | null>(null);
  const [chaptersMap, setChaptersMap] = useState<Record<number, GeneratedChapterCache>>({});

  const promptFingerprint = `${promptText.length}:${promptText.slice(0, 60)}`;
  const showDetectBanner =
    detection.kind === "multi_chapter_brief" &&
    !arcPlan &&
    dismissedHash !== promptFingerprint;

  const cardSurface = isDark
    ? "bg-slate-900/95 border-pink-500/40"
    : "bg-white border-pink-300 shadow-sm";
  const subtleSurface = isDark
    ? "bg-slate-950/80 border-slate-800"
    : "bg-[#FDF2F8] border-pink-200/80";

  const handlePlanArc = async () => {
    if (planning || !promptText.trim()) return;
    setPlanning(true);
    try {
      const res = await fetch("/api/studio/arc-planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "plan_arc",
          promptVi: promptText.trim(),
          projectId: activeProjectId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.arcPlan) {
        toast.error(data.message || "Không thể phân tích đề cương tổng hợp.");
        return;
      }
      setArcPlan(data.arcPlan as ParsedMetaArcPlan);
      setChaptersMap({});
      toast.success(
        `Đã tách xong "${data.arcPlan.seriesTitle}" (${data.arcPlan.totalChapters} chương · ${data.arcPlan.characters.length} nhân vật)!`
      );
    } catch {
      toast.error("Lỗi kết nối tới Đạo diễn Đa Chương.");
    } finally {
      setPlanning(false);
    }
  };

  const handleWriteChapter = async (chapterNumber: number) => {
    if (!arcPlan || writingChapterNum !== null) return;
    setWritingChapterNum(chapterNumber);
    try {
      const prevChap = chaptersMap[chapterNumber - 1];
      const prevArcChap = arcPlan.chapters.find((c) => c.chapterNumber === chapterNumber - 1);
      const previousChapterSummary =
        prevChap?.summaryVi ||
        (prevArcChap ? `Chương ${prevArcChap.chapterNumber} (${prevArcChap.title}): ${prevArcChap.summaryVi}` : undefined);

      const res = await fetch("/api/studio/arc-planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "write_chapter",
          arcPlan,
          chapterNumber,
          previousChapterSummary,
          previousLedger: prevChap?.nextLedger || undefined,
          scriptQualityMode,
          pagesCount: arcPlan.pagesPerChapter,
          panelsPerPage: arcPlan.panelsPerPage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.scriptText) {
        toast.error(data.message || `Không thể biên kịch Chương ${chapterNumber}.`);
        return;
      }
      setChaptersMap((prev) => ({
        ...prev,
        [chapterNumber]: {
          chapterNumber,
          title: data.title || `Chương ${chapterNumber}`,
          scriptText: data.scriptText,
          detectedPages: Number(data.detectedPages || arcPlan.pagesPerChapter || 4),
          summaryVi: data.summaryVi || "",
          nextLedger: data.nextLedger || undefined,
          scriptModelUsed: data.scriptModelUsed || undefined,
        },
      }));
      toast.success(`Đã viết xong kịch bản Chương ${chapterNumber} (${data.detectedPages} trang)!`);
    } catch {
      toast.error(`Lỗi kết nối khi biên kịch Chương ${chapterNumber}.`);
    } finally {
      setWritingChapterNum(null);
    }
  };

  if (!showDetectBanner && !arcPlan) {
    return null;
  }

  return (
    <div className="space-y-3">
      {/* Banner tự động nhận diện Prompt Tổng Hợp nhiều chương (KHÔNG ảnh hưởng cơ chế 1-Prompt thường!) */}
      {showDetectBanner && (
        <div
          data-testid="arc-detect-banner"
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardSurface}`}
        >
          <div className="space-y-0.5">
            <p className="text-xs font-extrabold text-[#E91E8C] flex items-center gap-1.5">
              <Layers className="w-4 h-4 shrink-0" />
              Phát hiện Prompt Tổng Hợp Đa Chương ({detection.detectedChapters} chương)
            </p>
            <p className={`text-[11px] leading-relaxed ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
              Khuyên dùng <strong>Đạo diễn Đa Chương + Tập trung GPU</strong> để tách đúng từng chương (Chương 1 → 2 → 3 → 4), giữ nhân vật/tông màu và tạm ngưng tác vụ GPU nền khi vẽ.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={planning}
              onClick={handlePlanArc}
              data-testid="arc-plan-analyze-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold bg-[#E91E8C] hover:bg-[#d1177c] text-white shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {planning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              {planning ? "Đang tách đề cương..." : "Mở Đạo diễn Đa Chương"}
            </button>
            <button
              type="button"
              onClick={() => setDismissedHash(promptFingerprint)}
              className={`px-3 py-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                  : "bg-white border-pink-200 text-[#6B2D50] hover:bg-pink-50"
              }`}
            >
              Chạy 1-Prompt thường
            </button>
          </div>
        </div>
      )}

      {/* Bảng Đạo diễn Đa Chương đã bóc tách (Series Bible + Dàn nhân vật + Từng chương nối tiếp) */}
      {arcPlan && (
        <section
          data-testid="arc-planner-panel"
          className={`p-4 rounded-2xl border space-y-4 ${cardSurface}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#E91E8C] text-white">
                  <Sparkles className="w-3 h-3" /> Đạo diễn Đa Chương
                </span>
                <span className={`text-[11px] font-bold ${isDark ? "text-slate-400" : "text-[#9D5E7B]"}`}>
                  {arcPlan.totalChapters} chương • {arcPlan.pagesPerChapter} trang/chương • {arcPlan.characters.length} nhân vật
                </span>
              </div>
              <h3 className={`text-sm sm:text-base font-extrabold ${isDark ? "text-white" : "text-[#1A0A14]"}`}>
                {arcPlan.seriesTitle}
              </h3>
              {arcPlan.pacingNoteVi && (
                <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-[#6B2D50]"}`}>
                  Nhịp điệu: {arcPlan.pacingNoteVi}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {gpuFocusActive ? (
                <button
                  type="button"
                  onClick={onReleaseFocus}
                  data-testid="arc-release-focus-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                  title={gpuFocusLabel || "Tắt Chế độ Tập trung GPU"}
                >
                  <Cpu className="w-3.5 h-3.5" /> Đang Tập trung GPU • Nhả khóa
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAcquireFocus(`Đa chương: ${arcPlan.seriesTitle}`)}
                  data-testid="arc-acquire-focus-btn"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer ${
                    isDark
                      ? "bg-slate-800 border-emerald-600/60 text-emerald-300 hover:bg-slate-700"
                      : "bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100"
                  }`}
                  title="Tạm ngưng các tác vụ GPU nền để dồn 100% RTX 4060 cho bộ truyện này (tự nhả sau 120s)"
                >
                  <Zap className="w-3.5 h-3.5" /> Bật Tập trung GPU
                </button>
              )}

              <button
                type="button"
                onClick={() => setArcPlan(null)}
                className="p-1.5 rounded-lg hover:bg-[#E91E8C]/10 cursor-pointer"
                title="Đóng bảng Đạo diễn Đa Chương"
                aria-label="Đóng bảng Đạo diễn Đa Chương"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Dàn nhân vật bóc tách được (Canon & OC) */}
          {arcPlan.characters.length > 0 && (
            <div className={`p-3 rounded-xl border space-y-2 ${subtleSurface}`}>
              <p className={`text-[11px] font-extrabold flex items-center gap-1.5 ${isDark ? "text-slate-200" : "text-[#1A0A14]"}`}>
                <Users className="w-3.5 h-3.5 text-[#E91E8C]" /> Dàn nhân vật đã neo quy tắc ({arcPlan.characters.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {arcPlan.characters.map((ch) => (
                  <span
                    key={ch.name}
                    title={ch.descriptionVi}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                      ch.group === "oc"
                        ? isDark
                          ? "bg-pink-950/60 border-pink-500/50 text-pink-200"
                          : "bg-pink-100 border-pink-300 text-[#E91E8C]"
                        : isDark
                        ? "bg-slate-900 border-slate-700 text-slate-200"
                        : "bg-white border-pink-200 text-[#1A0A14]"
                    }`}
                  >
                    {ch.name} {ch.group === "oc" ? "• OC" : ch.group === "canon" ? "• Canon" : ""}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Danh sách Chương 1..N (bấm viết từng chương hoặc Tiếp tục chương sau!) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {arcPlan.chapters.map((ch) => {
              const generated = chaptersMap[ch.chapterNumber];
              const isWriting = writingChapterNum === ch.chapterNumber;
              const nextChap = arcPlan.chapters.find((c) => c.chapterNumber === ch.chapterNumber + 1);

              return (
                <div
                  key={ch.chapterNumber}
                  className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 ${subtleSurface}`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#E91E8C] flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5" /> Chương {ch.chapterNumber}: {ch.title}
                      </span>
                      {generated && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" /> {generated.detectedPages} trang
                        </span>
                      )}
                    </div>
                    {ch.colorToneVi && (
                      <p className={`text-[10px] font-semibold ${isDark ? "text-amber-300" : "text-amber-700"}`}>
                        Tông màu: {ch.colorToneVi}
                      </p>
                    )}
                    <p className={`text-[11px] line-clamp-3 leading-relaxed ${isDark ? "text-slate-300" : "text-[#6B2D50]"}`}>
                      {ch.summaryVi}
                    </p>
                    {generated && (
                      <pre
                        className={`mt-1.5 p-2 rounded-lg text-[10px] leading-relaxed max-h-28 overflow-y-auto whitespace-pre-wrap border ${
                          isDark
                            ? "bg-slate-950 border-slate-800 text-slate-300"
                            : "bg-white border-pink-200 text-[#1A0A14]"
                        }`}
                      >
                        {generated.scriptText.slice(0, 650)}
                        {generated.scriptText.length > 650 ? "..." : ""}
                      </pre>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={writingChapterNum !== null}
                      onClick={() => handleWriteChapter(ch.chapterNumber)}
                      data-testid={`arc-write-chapter-${ch.chapterNumber}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border disabled:opacity-50 cursor-pointer ${
                        generated
                          ? isDark
                            ? "bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
                            : "bg-white border-pink-200 text-[#6B2D50] hover:bg-pink-50"
                          : "bg-[#E91E8C] border-[#E91E8C] text-white hover:bg-[#d1177c]"
                      }`}
                    >
                      {isWriting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5" />
                      )}
                      {isWriting
                        ? `Đang biên kịch Chương ${ch.chapterNumber}...`
                        : generated
                        ? `Viết lại Chương ${ch.chapterNumber}`
                        : `Viết kịch bản Chương ${ch.chapterNumber} (${ch.targetPages} trang)`}
                    </button>

                    {generated && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onLoadChapterToPrompt({
                              title: `${arcPlan.seriesTitle} — Chương ${ch.chapterNumber}: ${ch.title}`,
                              scriptText: generated.scriptText,
                              detectedPages: generated.detectedPages,
                              chapterNumber: ch.chapterNumber,
                              enableFocus: true,
                              voiceBible: arcPlan.voiceBible || undefined,
                              previousLedger: chaptersMap[ch.chapterNumber - 1]?.nextLedger || undefined,
                            })
                          }
                          data-testid={`arc-load-chapter-${ch.chapterNumber}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          <Zap className="w-3 h-3" /> Nạp vẽ ({generated.detectedPages} trang)
                        </button>
                        {nextChap && !chaptersMap[nextChap.chapterNumber] && (
                          <button
                            type="button"
                            disabled={writingChapterNum !== null}
                            onClick={() => handleWriteChapter(nextChap.chapterNumber)}
                            data-testid="arc-continue-next-chapter"
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              isDark
                                ? "bg-slate-800 border-pink-500/50 text-pink-300"
                                : "bg-white border-[#E91E8C] text-[#E91E8C]"
                            }`}
                          >
                            Tiếp Chương {nextChap.chapterNumber} <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
