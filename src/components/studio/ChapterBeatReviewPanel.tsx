"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { CHAPTER_FORMAT_PRESETS as presets, type ChapterFormatPreset } from "@/lib/studio/chapter-rules";
import { ChapterBeatSheet, type BeatScene } from "@/lib/studio/chapter-beat-planner";
import {
  buildPlan,
  formatAppendProgressVi,
  MAX_APPEND_BATCH_PAGES,
  planAppendBatches,
  planFits,
  totalPanels,
  type PageSpec,
} from "@/lib/studio/page-plan";
import type { CancelledBatchRemainder } from "@/lib/studio/chapter-execution";
import { ChapterLayoutPicker, LayoutChoices } from "./ChapterLayoutPicker";
import { castMember, invalidCast, type CastEntry } from "@/lib/studio/panel-cast";
import {
  clearBeatDraft,
  computeBeatInputHash,
  loadBeatDraft,
  resolveDraftApprovalState,
  saveBeatDraft,
  type BeatDraftRecord,
} from "@/lib/studio/beat-draft-store";
import type { StudioComicChapterDTO, StudioCharacterDTO } from "./types";
import { buildContinuitySnapshot, buildStoryCoverageLedger, computeSourceVersion, extractSourceBeats, formatContinuityForPrompt, planLengthAllocation } from "@/lib/studio/story-coverage";
import { StoryChoices } from "@/lib/studio/story-review";

function priorNotes(chapter?: StudioComicChapterDTO | null) {
  try {
    const raw = JSON.parse(chapter?.continuityLedgerJson || "{}");
    return [raw.lastPageSummaryVi || chapter?.summaryVi,raw.lastDialogue,raw.authorLocks,raw.unresolvedHooks]
      .filter(v=>typeof v==="string").join("\n");
  } catch { return chapter?.summaryVi ?? ""; }
}

type AppendMetaState = {
  requestId: string;
  baseRevision: string;
  baseCount: number;
  pages?: PageSpec[];
  instruction: string;
};

type ChapterJobSummary = {
  id: string;
  projectId: string;
  chapterId: string;
  status: string;
  operation: "produce" | "append" | "upgrade" | null;
  baseCount?: number;
  pageIds: string[];
  total: number;
  reviewToken?:string;
  stageMessage: string;
  cancelledRemainder?: CancelledBatchRemainder | null;
};

type Props = {
  projectId: string;
  chapterId: string;
  existingChapter?: StudioComicChapterDTO | null;
  existingPageCount?: number;
  idea: string;
  lockedCharacters: string[];
  characterProfiles: StudioCharacterDTO[];
  hasSource: boolean;
  localOnly: boolean;
  artStyle: string;
  adaptiveResolution: boolean;
  onRestoreIdea?: (previousIdea: string) => void;
  onCreateNextChapter?: () => Promise<void> | void;
  onProjectsChanged?: () => Promise<void> | void;
};

export function ChapterBeatReviewPanel(props: Props) {
  const { data: session } = useSession();
  const userId = ((session?.user as { id?: string } | undefined)?.id || "").trim();

  const existingCount = props.existingPageCount ?? 0;
  const isAppendMode = existingCount > 0;
  const isPublished =
    Boolean(props.existingChapter?.publishedChapterId) ||
    props.existingChapter?.status === "PUBLISHED";

  const [format, setFormat] = useState<ChapterFormatPreset>("webtoon_standard");
  const [pages, setPages] = useState<number>(isAppendMode ? 5 : 18);
  const [pendingSplitTotal, setPendingSplitTotal] = useState<number | null>(null);
  const [confirmedSplitRemainder, setConfirmedSplitRemainder] = useState<number>(0);
  const [renderMode, setRenderMode] = useState("hybrid_draft_hero");
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<ChapterBeatSheet>();
  const [appendMeta, setAppendMeta] = useState<AppendMetaState | undefined>(undefined);
  const [chapterJobs, setChapterJobs] = useState<ChapterJobSummary[]>([]);
  const [roster, setRoster] = useState<(CastEntry & { avatarUrl?: string | null })[]>([]);
  const [approved, setApproved] = useState(false);
  const [draftInputHash, setDraftInputHash] = useState("");
  const [draftIdeaSnapshot, setDraftIdeaSnapshot] = useState("");
  const [draftUpdatedAt, setDraftUpdatedAt] = useState("");
  const [hydratedKey, setHydratedKey] = useState("");

  // Đồng bộ định dạng với readingMode của Chap đã có trang để không lệch kiểu đọc khi nối
  useEffect(() => {
    if (!isAppendMode || !props.existingChapter) return;
    const mode = props.existingChapter.readingMode;
    if (mode === "webtoon_scroll" && presets[format].mode !== "webtoon_scroll") {
      setFormat("webtoon_standard");
    } else if (mode === "manga_page" && presets[format].mode !== "manga_page") {
      setFormat("manga_weekly");
    }
    if (pages > MAX_APPEND_BATCH_PAGES) {
      setPages(5);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAppendMode, props.existingChapter?.id, props.existingChapter?.readingMode]);

  const refreshChapterJobs = useCallback(async () => {
    if (!props.chapterId) return;
    try {
      const res = await fetch("/api/studio/jobs?chapters=1", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.jobs)) {
        setChapterJobs(
          (data.jobs as ChapterJobSummary[]).filter((j) => j.chapterId === props.chapterId)
        );
      }
    } catch {
      /* ignore transient job poll errors */
    }
  }, [props.chapterId]);

  useEffect(() => {
    void refreshChapterJobs();
    const onPolled = (e: Event) => {
      const list = (e as CustomEvent).detail as ChapterJobSummary[] | undefined;
      if (Array.isArray(list)) {
        setChapterJobs(list.filter((j) => j.chapterId === props.chapterId));
      }
    };
    const onRemainder = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { chapterId?: string; remainingPages?: number; summaries?: string[] }
        | undefined;
      if (!detail || detail.chapterId !== props.chapterId) return;
      const nextCount = Math.max(1, Math.min(MAX_APPEND_BATCH_PAGES, detail.remainingPages || 3));
      setPages(nextCount);
      setPendingSplitTotal(null);
      if (detail.summaries?.length && props.onRestoreIdea && !props.idea.trim()) {
        props.onRestoreIdea(detail.summaries.join(". "));
      }
    };
    window.addEventListener("chapter-jobs-polled", onPolled);
    window.addEventListener("lumina-append-remainder", onRemainder);
    return () => {
      window.removeEventListener("chapter-jobs-polled", onPolled);
      window.removeEventListener("lumina-append-remainder", onRemainder);
    };
  }, [props.chapterId, props.idea, props.onRestoreIdea, refreshChapterJobs]);

  const activeOrPausedJob = useMemo(
    () =>
      chapterJobs.find((j) =>
        ["QUEUED", "SCRIPTING", "RENDERING", "PAUSED"].includes(j.status)
      ) || null,
    [chapterJobs]
  );
  const pausedJob = activeOrPausedJob?.status === "PAUSED" ? activeOrPausedJob : null;
  const latestCancelledJob = useMemo(() => {
    if (activeOrPausedJob) return null;
    const first = chapterJobs[0];
    return first?.status === "CANCELLED" ? first : null;
  }, [activeOrPausedJob, chapterJobs]);

  const [mode,setMode] = useState<StoryChoices["mode"]>("fixed");
  const [hooks,setHooks] = useState("");
  const [expand,setExpand] = useState(false);
  const [notes,setNotes] = useState<string>();
  const [sourceOverride,setSourceOverride] = useState<boolean>();
  const hasSource = sourceOverride ?? props.hasSource;
  const sourceVersion = useMemo(()=>computeSourceVersion(props.idea),[props.idea]);
  const [omissions,setOmissions] = useState({version:"",ids:[] as string[]});
  const omitted = hasSource && omissions.version===sourceVersion ? omissions.ids : [];
  const beats = useMemo(()=>extractSourceBeats(hasSource ? props.idea : ""),[hasSource,props.idea]);
  const allocation = planLengthAllocation({beats,targetPages:pages,mode,hasSourceText:hasSource,openHooksVi:hooks ? [hooks] : []});
  const coverage = buildStoryCoverageLedger({sourceText:hasSource ? props.idea : "",lengthMode:mode,totalPages:pages,omittedBeatIds:omitted});
  const previous = priorNotes(props.existingChapter);
  const memory = isAppendMode ? [previous,previous.includes("SỔ LIÊN TỤC") ? "" : formatContinuityForPrompt(buildContinuitySnapshot({
    projectId:props.projectId,targetChapterNumber:props.existingChapter?.chapterNumber ?? 1,
    upToPageCount:existingCount,roster:props.characterProfiles.filter(c=>c.projectId===props.projectId && props.lockedCharacters.includes(c.id))
  }))].filter(Boolean).join("\n") : "";
  const choices: StoryChoices = {mode,hooks,expand,hasSource,omitted,locks:notes ?? memory};
  const choiceKey = userId ? ["lumina_story_v1",userId,props.projectId,props.chapterId,existingCount].join(":") : "";
  const [loadedChoiceKey,setLoadedChoiceKey]=useState("");
  const serialized=JSON.stringify({sourceVersion,choices,edited:notes!==undefined});
  useEffect(()=>{
    if (!choiceKey) {setNotes(undefined);setHooks("");setLoadedChoiceKey("");return;}
    try {
      const saved=JSON.parse(localStorage.getItem(choiceKey) || "null");
      const restored=StoryChoices.safeParse(saved?.choices);
      setMode(restored.data?.mode ?? "fixed");
      setHooks(restored.data?.hooks ?? "");
      setExpand(restored.data?.expand ?? false);
      setSourceOverride(restored.data?.hasSource);
      setNotes(saved?.edited ? restored.data?.locks : undefined);
      setOmissions({version:saved?.sourceVersion ?? "",ids:restored.data?.omitted ?? []});
    } catch { toast.error("Không đọc được lựa chọn đã lưu."); }
    setLoadedChoiceKey(choiceKey);
  },[choiceKey]);
  useEffect(()=>{
    if (choiceKey && loadedChoiceKey===choiceKey && props.idea.trim()) {
      try {localStorage.setItem(choiceKey,serialized);}
      catch {toast.error("Thiết bị không lưu được lựa chọn. Hãy giữ bản nháp.");}
    }
  },[choiceKey,loadedChoiceKey,serialized,props.idea]);
  const currentInputHash = computeBeatInputHash(JSON.stringify([existingCount,sourceVersion,choices,props.existingChapter?.updatedAt]), props.lockedCharacters);

  // Nạp dàn ý đã lưu theo đúng tài khoản + dự án + Chap
  useEffect(() => {
    const scopeKey = `${userId}:${props.projectId}:${props.chapterId}:${isAppendMode ? `append_${existingCount}` : "create"}`;
    if (!userId || !props.projectId || !props.chapterId) {
      setHydratedKey("");
      return;
    }
    if (isAppendMode) {
      // Phần nối phụ thuộc trực tiếp vào baseRevision thời gian thực của Chap nên reset khi số trang nền đổi
      setSheet(undefined);
      setAppendMeta(undefined);
      setApproved(false);
      setPages((prev) => (prev >= 1 && prev <= MAX_APPEND_BATCH_PAGES ? prev : 5));
      setPendingSplitTotal(null);
      setHydratedKey(scopeKey);
      return;
    }
    const saved = loadBeatDraft(typeof window !== "undefined" ? window.localStorage : null, userId, props.projectId, props.chapterId);
    if (saved) {
      const parsedSheet = ChapterBeatSheet.safeParse(saved.sheet);
      if (parsedSheet.success && Object.hasOwn(presets, saved.format) &&
          parsedSheet.data.totalPlannedPages === saved.pages &&
          (!parsedSheet.data.pagePlan || planFits(saved.format, parsedSheet.data, parsedSheet.data.pagePlan))) {
        const approvalState = resolveDraftApprovalState(saved, currentInputHash);
        setFormat(saved.format);
        setPages(saved.pages);
        setRenderMode(saved.renderMode);
        setSheet(parsedSheet.data);
        setRoster(saved.roster || []);
        setDraftInputHash(saved.inputHash);
        setDraftIdeaSnapshot(saved.ideaSnapshot);
        setDraftUpdatedAt(saved.updatedAt);
        setApproved(approvalState.approved);
      }
    } else {
      setSheet(undefined);
      setRoster([]);
      setApproved(false);
      setDraftInputHash("");
      setDraftIdeaSnapshot("");
      setDraftUpdatedAt("");
    }
    setHydratedKey(scopeKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, props.projectId, props.chapterId, isAppendMode, existingCount]);

  const inputChanged = Boolean(sheet && draftInputHash && draftInputHash !== currentInputHash);

  useEffect(() => {
    if (inputChanged && approved) {
      setApproved(false);
    }
  }, [inputChanged, approved]);

  useEffect(() => {
    if (isAppendMode) return;
    const scopeKey = `${userId}:${props.projectId}:${props.chapterId}:create`;
    if (!hydratedKey || hydratedKey !== scopeKey || !sheet) return;
    const record: BeatDraftRecord = {
      version: 1,
      userId,
      projectId: props.projectId,
      chapterId: props.chapterId,
      inputHash: draftInputHash || currentInputHash,
      ideaSnapshot: draftIdeaSnapshot || props.idea,
      format,
      pages,
      renderMode,
      sheet,
      roster,
      approved: inputChanged ? false : approved,
      updatedAt: draftUpdatedAt || new Date().toISOString(),
    };
    saveBeatDraft(typeof window !== "undefined" ? window.localStorage : null, record);
  }, [
    isAppendMode,
    hydratedKey,
    userId,
    props.projectId,
    props.chapterId,
    sheet,
    roster,
    format,
    pages,
    renderMode,
    approved,
    draftInputHash,
    draftIdeaSnapshot,
    draftUpdatedAt,
    currentInputHash,
    props.idea,
    inputChanged,
  ]);

  const p = presets[format];
  const minPages = isAppendMode ? 1 : p.min;
  const maxPages = isAppendMode ? MAX_APPEND_BATCH_PAGES : p.max;
  const field = "w-full min-w-0 rounded-lg border border-pink-300/50 bg-white p-2 dark:bg-[#0B0D17]";
  const action = "rounded-lg bg-[#E91E8C] text-white px-3 py-2 font-bold disabled:opacity-50 cursor-pointer";

  const change = (next?: ChapterBeatSheet, options?: { syncInput?: boolean; nextAppend?: AppendMetaState }) => {
    setApproved(false);
    setSheet(next);
    if (options && "nextAppend" in options) {
      setAppendMeta(options.nextAppend);
    } else if (!next) {
      setAppendMeta(undefined);
    }
    const now = new Date().toISOString();
    setDraftUpdatedAt(now);
    if (!next) {
      setDraftInputHash("");
      setDraftIdeaSnapshot("");
      if (!isAppendMode && userId && props.projectId && props.chapterId) {
        clearBeatDraft(typeof window !== "undefined" ? window.localStorage : null, userId, props.projectId, props.chapterId);
      }
    } else if (options?.syncInput) {
      setDraftInputHash(currentInputHash);
      setDraftIdeaSnapshot(props.idea);
    }
  };

  async function handleResumePausedBatch() {
    if (!pausedJob || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/jobs/${pausedJob.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resume" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Không thể chạy tiếp đợt đang dừng.");
      window.dispatchEvent(new Event("chapter-queued"));
      await refreshChapterJobs();
      await props.onProjectsChanged?.();
      toast.success("Đã tiếp tục đợt sản xuất bị dừng từ đúng trang còn thiếu!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không thể tiếp tục đợt bị dừng.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFinishChapterStory() {
    if (!props.projectId || !props.chapterId || busy || isPublished) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/projects/${props.projectId}/chapters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapterId: props.chapterId, status: "COMPLETED" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Không thể cập nhật trạng thái Chap.");
      await props.onProjectsChanged?.();
      toast.success(`Đã đánh dấu hoàn tất câu chuyện của Chap (${existingCount} trang).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không thể kết thúc Chap.");
    } finally {
      setBusy(false);
    }
  }

  async function produce() {
    if (!approved || !sheet || !valid || inputChanged || isPublished || activeOrPausedJob) return;
    if (isAppendMode && !appendMeta) {
      toast.error("Hãy lập Beat Sheet cho phần nối trước khi chạy.");
      return;
    }
    setBusy(true);
    try {
      const { projectId, chapterId, localOnly, lockedCharacters, artStyle, adaptiveResolution } = props;
      const resolvedPlan = sheet.pagePlan ?? buildPlan(format, sheet);
      const res = await fetch("/api/studio/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          jobType: "chapter_production",
          payload: {
            projectId,
            chapterId,
            approved,
            intent: isAppendMode ? "append" : "create",
            ...(isAppendMode && appendMeta
              ? {
                  append: {
                    ...appendMeta,
                    pages: resolvedPlan.pages,
                  },
                }
              : {}),
            formatPreset: format,
            beatSheet: { ...sheet, pagePlan: resolvedPlan },
            renderMode,
            adaptiveResolution,
            artStyle,
            localOnly,
            lockedCharacterIds: lockedCharacters,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      change(undefined);
      window.dispatchEvent(new Event("chapter-queued"));
      await refreshChapterJobs();
      await props.onProjectsChanged?.();
      toast.success(
        isAppendMode
          ? `Đã xếp hàng đợt nối +${pages} trang (giữ nguyên ${existingCount} trang đã lưu)${
              confirmedSplitRemainder > 0 ? ` · Còn ${confirmedSplitRemainder} trang cho đợt kế tiếp.` : "."
            }`
          : "Đã đưa Chap vào hàng đợi."
      );
      setConfirmedSplitRemainder(0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không thể tạo tác vụ.");
    } finally {
      setBusy(false);
    }
  }

  async function plan() {
    if (isPublished || activeOrPausedJob) return;
    if (isAppendMode && pages > MAX_APPEND_BATCH_PAGES) {
      setPendingSplitTotal(pages);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/studio/chapter-beats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId:props.projectId,chapterId:props.chapterId,lockedCharacters:props.lockedCharacters,
          localOnly:props.localOnly,choices,
          append: isAppendMode,
          chapterIdeaVi: props.idea,
          formatPreset: format,
          totalPlannedPages: pages,
        }),
      });
      const data = await res.json();
      if (res.status === 422 && data.code === "APPEND_SPLIT_REQUIRED") {
        setPendingSplitTotal(pages);
        return;
      }
      if (!res.ok) throw new Error(data.message);
      setRoster(data.roster ?? []);
      const parsedSheet = ChapterBeatSheet.parse(data.beatSheet);
      change(parsedSheet, {
        syncInput: true,
        nextAppend: isAppendMode ? (data.append as AppendMetaState) : undefined,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Chưa lập được phân cảnh.");
    } finally {
      setBusy(false);
    }
  }

  function update(i: number, patch: Partial<BeatScene>) {
    if (!sheet) return;
    const scenes = sheet.scenes.map((s, j) => {
      if (j === i) {
        const next = { ...s, ...patch };
        if (next.heroSplashPage !== null && (next.heroSplashPage < next.pageStart || next.heroSplashPage > next.pageEnd)) {
          next.heroSplashPage = Math.max(next.pageStart, Math.min(next.pageEnd, next.heroSplashPage));
        }
        return next;
      }
      if (j === i + 1 && patch.pageEnd !== undefined) {
        const nextStart = patch.pageEnd + 1;
        const nextEnd = Math.max(nextStart, s.pageEnd);
        const clampedHero =
          s.heroSplashPage !== null && (s.heroSplashPage < nextStart || s.heroSplashPage > nextEnd)
            ? nextStart
            : s.heroSplashPage;
        return { ...s, pageStart: nextStart, pageEnd: nextEnd, heroSplashPage: clampedHero };
      }
      return s;
    });
    const pagePlan = buildPlan(format, { ...sheet, scenes }, sheet.pagePlan);
    change(
      {
        ...sheet,
        scenes,
        pagePlan,
        estimatedPanels: totalPanels(pagePlan),
      },
      {
        nextAppend: appendMeta ? { ...appendMeta, pages: pagePlan.pages } : undefined,
      }
    );
  }

  const validSheet =
    ChapterBeatSheet.safeParse(sheet).success &&
    !!sheet &&
    (!sheet.pagePlan ||
      (planFits(format, sheet, sheet.pagePlan) && totalPanels(sheet.pagePlan) === sheet.estimatedPanels));
  const valid = validSheet && !sheet?.scenes.some((s) => invalidCast(s.castNames, roster));
  const estPanels = sheet?.estimatedPanels ?? pages * p.panels;
  const secPerPanel = renderMode === "draft_all" ? 9 : renderMode === "fast_all" ? 14 : 11;
  const heroPanels =
    renderMode === "hybrid_draft_hero" && sheet
      ? (sheet.pagePlan ?? buildPlan(format, sheet)).pages.reduce(
          (n, v) => n + (v.hero ? v.panelCount : 0),
          0
        )
      : 0;
  const estMinutes = Math.max(
    1,
    Math.round((pages * 6 + (estPanels - heroPanels) * secPerPanel + heroPanels * 18) / 60)
  );

  function selectFormat(id: ChapterFormatPreset) {
    if (id === format) return;
    if (isAppendMode && props.existingChapter && presets[id].mode !== props.existingChapter.readingMode) {
      toast.error("Phần nối giữ nguyên kiểu đọc của Chap hiện tại để không lệch trải nghiệm đọc.");
      return;
    }
    setFormat(id);
    if (!isAppendMode) {
      setPages(pages >= presets[id].min && pages <= presets[id].max ? pages : presets[id].pages);
    }
    change(undefined);
  }

  const splitProposal = useMemo(() => {
    if (!isAppendMode || !pendingSplitTotal || pendingSplitTotal <= MAX_APPEND_BATCH_PAGES) return null;
    try {
      return planAppendBatches(pendingSplitTotal, MAX_APPEND_BATCH_PAGES);
    } catch {
      return null;
    }
  }, [isAppendMode, pendingSplitTotal]);

  const allowedFormats = Object.entries(presets).filter(
    ([, v]) => !isAppendMode || !props.existingChapter || v.mode === props.existingChapter.readingMode
  );

  return (
    <section
      className="min-w-0 space-y-3 rounded-xl border border-pink-400/30 p-3 text-xs"
      data-testid="chapter-beats"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-sm">
          {isAppendMode ? `Viết tiếp Chap (${existingCount} trang đã lưu)` : "Sản xuất Chap nền"}
        </h3>
        <span className="text-[11px] opacity-80">
          {p.label} · {isAppendMode ? `+${pages} trang nối (${existingCount} → ${existingCount + pages})` : `${pages} trang`} · ~{estPanels} khung · {props.lockedCharacters.length} NV khóa
        </span>
      </div>

      {(isAppendMode || activeOrPausedJob || latestCancelledJob) && (
        <div
          data-testid="chapter-continuation-choices"
          className="rounded-lg border border-pink-400/40 bg-pink-500/5 p-2.5 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold" data-testid="chapter-batch-progress">
              {activeOrPausedJob
                ? (activeOrPausedJob.baseCount ?? 0) > 0
                  ? formatAppendProgressVi(
                      activeOrPausedJob.baseCount ?? 0,
                      activeOrPausedJob.pageIds.length,
                      activeOrPausedJob.total
                    )
                  : `Đợt hiện tại: đã lưu ${activeOrPausedJob.pageIds.length}/${activeOrPausedJob.total} trang (${activeOrPausedJob.status})`
                : `Đã lưu ${existingCount} trang · ${
                    isPublished
                      ? "Chap đã phát hành (chỉ đọc)"
                      : props.existingChapter?.status === "COMPLETED"
                      ? "Hoàn tất đợt trước · Có thể đọc, viết tiếp Chap này hoặc tạo Chap sau"
                      : "Bản nháp đang mở"
                  }`}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {pausedJob?.reviewToken && <p role="status">Mở “Duyệt kịch bản” trên hàng đợi để tiếp tục.</p>}
              {pausedJob && !pausedJob.reviewToken && (
                <button
                  type="button"
                  data-testid="choice-resume-batch"
                  disabled={busy}
                  onClick={handleResumePausedBatch}
                  className={action}
                >
                  Tiếp tục đợt bị dừng
                </button>
              )}
              {isAppendMode && !isPublished && !activeOrPausedJob && (
                <span
                  data-testid="choice-append-chapter"
                  className="rounded-lg border border-[#E91E8C] bg-[#E91E8C]/15 text-[#E91E8C] px-2.5 py-1.5 font-bold"
                >
                  Đang chọn: Viết tiếp Chap này
                </span>
              )}
              {isAppendMode &&
                !isPublished &&
                !activeOrPausedJob &&
                props.existingChapter?.status !== "COMPLETED" && (
                  <button
                    type="button"
                    data-testid="choice-finish-chapter"
                    disabled={busy}
                    onClick={handleFinishChapterStory}
                    className="rounded-lg border border-emerald-500/60 px-2.5 py-1.5 font-bold text-emerald-600 dark:text-emerald-400 cursor-pointer"
                  >
                    Kết thúc Chap ({existingCount} trang)
                  </button>
                )}
              {props.onCreateNextChapter && (
                <button
                  type="button"
                  data-testid="choice-next-chapter"
                  disabled={busy}
                  onClick={() => void props.onCreateNextChapter?.()}
                  className="rounded-lg border border-pink-400/60 px-2.5 py-1.5 font-bold cursor-pointer"
                >
                  Tạo Chap sau
                </button>
              )}
            </div>
          </div>

          {latestCancelledJob && (
            <div
              data-testid="chapter-cancelled-summary"
              className="rounded-md border border-amber-400/50 bg-amber-500/10 p-2 flex flex-wrap items-center justify-between gap-2"
            >
              <span>
                Đợt trước đã hủy · Đã giữ{" "}
                {latestCancelledJob.cancelledRemainder?.savedPagesTotal ?? existingCount} trang hoàn tất · Còn{" "}
                {latestCancelledJob.cancelledRemainder?.remainingInBatch ??
                  Math.max(0, latestCancelledJob.total - latestCancelledJob.pageIds.length)}{" "}
                trang chưa làm
                {latestCancelledJob.cancelledRemainder?.unfinishedSummaries?.length
                  ? `: ${latestCancelledJob.cancelledRemainder.unfinishedSummaries.join(" · ")}`
                  : ""}
              </span>
              {(latestCancelledJob.cancelledRemainder?.remainingInBatch ?? 0) > 0 && (
                <button
                  type="button"
                  data-testid="prefill-cancelled-remainder"
                  className="rounded-md bg-[#E91E8C] text-white px-2.5 py-1 font-bold cursor-pointer"
                  onClick={() => {
                    const rem = latestCancelledJob.cancelledRemainder!;
                    setPages(Math.min(MAX_APPEND_BATCH_PAGES, rem.remainingInBatch));
                    setPendingSplitTotal(null);
                    if (rem.unfinishedSummaries.length && props.onRestoreIdea && !props.idea.trim()) {
                      props.onRestoreIdea(rem.unfinishedSummaries.join(". "));
                    }
                    change(undefined);
                  }}
                >
                  Viết tiếp +{Math.min(MAX_APPEND_BATCH_PAGES, latestCancelledJob.cancelledRemainder!.remainingInBatch)} trang còn lại
                </button>
              )}
            </div>
          )}

          {isAppendMode && !isPublished && !activeOrPausedJob && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold opacity-80">Chọn nhanh số trang nối:</span>
              {[1, 3, 5, 10].map((count) => (
                <button
                  key={count}
                  type="button"
                  data-testid={`append-preset-${count}`}
                  disabled={busy}
                  onClick={() => {
                    setPages(count);
                    setPendingSplitTotal(null);
                    setConfirmedSplitRemainder(0);
                    change(undefined);
                  }}
                  className={`rounded-md px-2.5 py-1 font-bold border cursor-pointer ${
                    pages === count && !pendingSplitTotal
                      ? "bg-[#E91E8C] text-white border-[#E91E8C]"
                      : "border-pink-300/60"
                  }`}
                >
                  +{count} trang
                </button>
              ))}
              {confirmedSplitRemainder > 0 && (
                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                  (Đợt này +{pages} trang · Còn {confirmedSplitRemainder} trang cho đợt nối kế tiếp)
                </span>
              )}
            </div>
          )}
        </div>
      )}

      <p>Trước khi vẽ, mở hàng đợi để kiểm tra kịch bản và duyệt từng trang.</p>
      <fieldset disabled={busy || isPublished} className="grid min-w-0 gap-2 rounded-lg border border-pink-400/30 p-3">
        <legend className="px-1 font-semibold">Phân bổ nội dung</legend>
        <div className="flex flex-wrap items-center gap-3">
          <select aria-label="Độ dài truyện" value={mode} onChange={e=>setMode(e.target.value as StoryChoices["mode"])}>
            <option value="fixed">Cố định</option><option value="flexible">Linh hoạt</option><option value="open">Sáng tác mở</option>
          </select>
          <label><input type="checkbox" checked={hasSource} onChange={e=>setSourceOverride(e.target.checked)} /> Chuyển thể văn bản nguồn</label>
        </div>
        {mode==="flexible" && beats.length>0 && <p>Đề xuất {allocation.recommendedRange.minPages}–{allocation.recommendedRange.maxPages} trang. Có thể ngắt sau {allocation.suggestedBreakPoints.map(p=>p.afterBeatId).join(", ") || "cảnh cuối"}. Bạn quyết định số trang.</p>}
        {mode==="open" && <label>Nút thắt chưa giải quyết
          <textarea className="block w-full border rounded p-2" value={hooks} maxLength={800} onChange={e=>setHooks(e.target.value)} placeholder="Dừng ở đâu, giữ lại điều gì cho đợt sau?" />
        </label>}
        <label><input type="checkbox" checked={expand} onChange={e=>setExpand(e.target.checked)} /> Cho phép AI sáng tác thêm khi thiếu nội dung</label>
        {hasSource && <details data-testid="story-coverage">
          <summary className="cursor-pointer">{beats.length} tình tiết · {coverage.pendingCount} chờ kể · {coverage.omittedCount} chủ động bỏ</summary>
          <div className="max-h-60 overflow-auto space-y-2 py-2">
            {coverage.entries.slice(0,500).map(entry=><label key={entry.beatId} className="block break-words">
              <input type="checkbox" checked={omitted.includes(entry.beatId)} onChange={e=>setOmissions({version:sourceVersion,ids:e.target.checked ? [...omitted,entry.beatId] : omitted.filter(id=>id!==entry.beatId)})} />
              {" "}Bỏ #{entry.order} · {entry.plannedPages.length ? "Dự kiến trang "+entry.plannedPages.join(", ") : "Đã loại"}
              {allocation.omissionCandidates.some(c=>c.beatId===entry.beatId) && " · Cân nhắc gộp"} — {entry.excerptVi}
            </label>)}
          </div>
        </details>}
        {hasSource && (beats.length>500 || !coverage.pendingCount) && <p role="alert">Giữ ít nhất một tình tiết và chia nguồn thành tối đa 500 tình tiết mỗi đợt.</p>}
        <label>Dữ kiện tác giả khóa · vị trí, thời gian, xưng hô, vật đang giữ hoặc đã mất, thương tích và lời cuối
          <textarea className="block w-full border rounded p-2" rows={isAppendMode ? 6 : 2} value={choices.locks} maxLength={3500} onChange={e=>setNotes(e.target.value)} />
        </label>
        {choices.locks.length>3500 && <p role="alert">Rút gọn dữ kiện xuống 3.500 ký tự để tiếp tục.</p>}
      </fieldset>
      {!isAppendMode && <LayoutChoices value={format} choose={selectFormat} disabled={busy} />}
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0">
          {isAppendMode ? "Kiểu trang nối" : "Định dạng"}
          <select
            className={field}
            disabled={busy || Boolean(activeOrPausedJob)}
            value={format}
            onChange={(e) => {
              const id = e.target.value as ChapterFormatPreset;
              selectFormat(id);
            }}
          >
            {allowedFormats.map(([id, v]) => (
              <option key={id} value={id}>
                {v.label} · {isAppendMode ? `1–${MAX_APPEND_BATCH_PAGES} trang/đợt` : `${v.min}–${v.max} trang`}
              </option>
            ))}
          </select>
        </label>
        <label className="w-28">
          {isAppendMode ? "Số trang nối" : "Số trang"}
          <input
            className={field}
            type="number"
            disabled={busy || Boolean(activeOrPausedJob) || isPublished}
            min={minPages}
            max={isAppendMode ? 60 : maxPages}
            value={pendingSplitTotal ?? pages}
            onChange={(e) => {
              const raw = Number(e.target.value);
              if (isAppendMode && Number.isInteger(raw) && raw > MAX_APPEND_BATCH_PAGES) {
                setPendingSplitTotal(raw);
              } else {
                setPendingSplitTotal(null);
                setConfirmedSplitRemainder(0);
                setPages(raw);
              }
              change(undefined);
            }}
          />
        </label>
        <button
          type="button"
          className={action}
          data-testid="generate-beats"
          disabled={
            busy ||
            isPublished ||
            Boolean(activeOrPausedJob) ||
            Boolean(splitProposal) ||
            !props.chapterId ||
            choices.locks.length>3500 || (hasSource && (beats.length>500 || !coverage.pendingCount)) ||
            props.idea.trim().length < 6 ||
            !Number.isInteger(pages) ||
            pages < minPages ||
            pages > maxPages
          }
          onClick={plan}
        >
          {busy
            ? "Đang chia cảnh…"
            : sheet
            ? "Lập lại Beat Sheet"
            : isAppendMode
            ? `Lập phân cảnh nối (+${pages} trang)`
            : "Lập Beat Sheet"}
        </button>
      </div>

      {splitProposal && pendingSplitTotal && (
        <div
          role="alert"
          data-testid="append-split-banner"
          className="rounded-lg border border-amber-400/60 bg-amber-500/10 p-2.5 space-y-2"
        >
          <p className="font-semibold">
            Đợt nối +{pendingSplitTotal} trang vượt giới hạn an toàn {MAX_APPEND_BATCH_PAGES} trang/đợt trên máy 16GB RAM.
            Hệ thống đề xuất chia thành {splitProposal.batches.length} đợt ({splitProposal.batches.map((b) => `+${b}`).join(" → ")} trang).
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="confirm-split-batch"
              className={action}
              onClick={() => {
                const firstBatch = splitProposal.batches[0];
                setPages(firstBatch);
                setConfirmedSplitRemainder(pendingSplitTotal - firstBatch);
                setPendingSplitTotal(null);
                change(undefined);
              }}
            >
              Xác nhận chia đợt (chạy +{splitProposal.batches[0]} trang trước)
            </button>
            <button
              type="button"
              className="rounded-lg border border-pink-400/50 px-3 py-2 font-bold cursor-pointer"
              onClick={() => {
                setPages(MAX_APPEND_BATCH_PAGES);
                setPendingSplitTotal(null);
                setConfirmedSplitRemainder(0);
              }}
            >
              Giữ tối đa +{MAX_APPEND_BATCH_PAGES} trang
            </button>
          </div>
        </div>
      )}

      {inputChanged && (
        <div
          role="alert"
          data-testid="beat-stale-warning"
          className="rounded-lg border border-amber-400/60 bg-amber-500/10 p-2.5 space-y-2"
        >
          <p className="font-semibold">
            Ý tưởng hoặc danh sách nhân vật khóa đã thay đổi so với dàn ý đã lưu
            {draftUpdatedAt ? ` (${new Date(draftUpdatedAt).toLocaleTimeString("vi-VN")})` : ""}. Cờ duyệt cũ đã được hủy — hãy lập lại dàn ý hoặc khôi phục bản trước.
          </p>
          <div className="flex flex-wrap gap-2">
            {props.onRestoreIdea && draftIdeaSnapshot && (
              <button
                type="button"
                data-testid="restore-previous-idea"
                className="rounded-md border border-pink-400/60 px-2.5 py-1.5 font-bold cursor-pointer"
                onClick={() => props.onRestoreIdea?.(draftIdeaSnapshot)}
              >
                Khôi phục ý tưởng bản dàn ý trước
              </button>
            )}
            <button
              type="button"
              className="rounded-md bg-[#E91E8C] text-white px-2.5 py-1.5 font-bold cursor-pointer"
              disabled={busy || props.idea.trim().length < 6}
              onClick={plan}
            >
              Lập lại dàn ý mới
            </button>
          </div>
        </div>
      )}

      {!sheet && (
        <p>
          {isPublished
            ? "Chap này đã phát hành công khai. Hãy bấm “Tạo Chap sau” để tiếp tục câu chuyện hoặc quản lý bản nháp riêng."
            : activeOrPausedJob
            ? pausedJob
              ? "Chap đang có đợt sản xuất tạm dừng — bấm “Tiếp tục đợt bị dừng” để vẽ nốt từ trang còn thiếu (không tạo đợt nối mới đè lên đợt cũ)."
              : "Chap đang có đợt sản xuất hoạt động trong hàng đợi."
            : isAppendMode
            ? `Nhập diễn biến tiếp nối sau trang ${existingCount} ở khung phía trên, chọn số trang muốn nối (+1/+3/+5/+10) rồi duyệt phân cảnh.`
            : "Chọn Chap trống, nhập ý tưởng ở trên và duyệt từng phân cảnh trước khi vẽ."}
        </p>
      )}

      {sheet && (
        <>
          <label className="block">
            Tên Chap {isAppendMode ? "(giữ nguyên tiêu đề & bìa Chap gốc)" : ""}
            <input
              className={field}
              disabled={isAppendMode}
              value={sheet.chapterTitleVi}
              onChange={(e) => change({ ...sheet, chapterTitleVi: e.target.value })}
            />
          </label>
          <p>
            {sheet.arcTitle} · {sheet.colorMood} · {sheet.estimatedPanels} khung dự kiến
          </p>
          <ChapterLayoutPicker
            format={format}
            sheet={sheet}
            disabled={busy}
            change={(pagePlan) =>
              change(
                { ...sheet, pagePlan, estimatedPanels: totalPanels(pagePlan) },
                {
                  nextAppend: appendMeta ? { ...appendMeta, pages: pagePlan.pages } : undefined,
                }
              )
            }
          />
          {sheet.scenes.map((s, i) => (
            <fieldset key={s.sceneIndex} className="min-w-0 grid gap-2 rounded-lg border border-pink-300/30 p-2">
              <legend className="font-bold">
                Cảnh {i + 1} ·{" "}
                {isAppendMode
                  ? `Trang ${existingCount + s.pageStart}–${existingCount + s.pageEnd} (đợt nối ${s.pageStart}–${s.pageEnd})`
                  : `Trang ${s.pageStart}–${s.pageEnd}`}{" "}
                · {s.pacingGoal}
              </legend>
              <input
                aria-label="Tiêu đề cảnh"
                className={field}
                value={s.sceneTitleVi}
                onChange={(e) => update(i, { sceneTitleVi: e.target.value })}
              />
              <textarea
                aria-label="Tóm tắt cảnh"
                className={field}
                value={s.summaryVi}
                onChange={(e) => update(i, { summaryVi: e.target.value })}
              />
              <div className="min-w-0 space-y-2" data-testid="scene-cast">
                <p className="font-semibold">
                  Nhân vật xuất hiện {s.castNames.length ? "" : "· Cảnh không người"}
                </p>
                {s.castNames.map((name, j) => {
                  const member = castMember(name, roster);
                  const issue = invalidCast([name], roster);
                  const setName = (value: string) =>
                    update(i, { castNames: s.castNames.map((n, k) => (j === k ? value : n)) });
                  return (
                    <div key={j} className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        {member?.avatarUrl && (
                          <Image
                            unoptimized
                            width={36}
                            height={36}
                            className="size-9 shrink-0 rounded-md object-cover"
                            alt=""
                            src={member.avatarUrl}
                          />
                        )}
                        <input
                          aria-label={`Cảnh ${i + 1}, nhân vật ${j + 1}`}
                          className={field}
                          maxLength={160}
                          placeholder="Nhập tên hoặc bí danh"
                          value={name === member?.id ? member.name : name}
                          onChange={(e) => setName(e.target.value)}
                        />
                        <button
                          type="button"
                          className="shrink-0 p-2 font-bold text-[#E91E8C]"
                          aria-label={`Bỏ nhân vật ${j + 1} ở cảnh ${i + 1}`}
                          onClick={() => update(i, { castNames: s.castNames.filter((_, k) => k !== j) })}
                        >
                          Bỏ
                        </button>
                      </div>
                      {issue && (
                        <p role="alert">Chưa xác định được nhân vật. Hãy chọn đúng hồ sơ hoặc sửa tên.</p>
                      )}
                      {roster.length > 0 && (
                        <select
                          className={field}
                          aria-label={`Hồ sơ nhân vật ${j + 1} ở cảnh ${i + 1}`}
                          value={member?.id ?? ""}
                          onChange={(e) => setName(e.target.value)}
                        >
                          <option value="" disabled={!!member}>
                            {issue ? "Chọn hồ sơ đã khóa" : "Chưa gắn ảnh tham chiếu"}
                          </option>
                          {roster.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                              {c.alias ? " · " + c.alias : ""} · {c.id.slice(0, 6)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="rounded-md border border-pink-400/50 px-3 py-2 font-semibold disabled:opacity-50"
                  disabled={s.castNames.length >= 12}
                  onClick={() => update(i, { castNames: [...s.castNames, ""] })}
                >
                  + Thêm nhân vật
                </button>
              </div>
              <label>
                Khóa bối cảnh (tiếng Anh)
                <input
                  className={field}
                  value={s.locationAnchorEn}
                  onChange={(e) => update(i, { locationAnchorEn: e.target.value })}
                />
              </label>
              <input
                aria-label="Thoại chính"
                className={field}
                value={s.keyDialogueBeatVi}
                onChange={(e) => update(i, { keyDialogueBeatVi: e.target.value })}
              />
              <div className="flex flex-wrap gap-2">
                {pages >= p.scenes && i < p.scenes - 1 && (
                  <label>
                    Trang cuối (trong đợt)
                    <input
                      type="number"
                      min={s.pageStart}
                      max={sheet.scenes[i + 1].pageEnd - 1}
                      className={field}
                      value={s.pageEnd}
                      onChange={(e) => update(i, { pageEnd: Number(e.target.value) })}
                    />
                  </label>
                )}
                <label>
                  Trang cao trào (trong đợt)
                  <input
                    type="number"
                    className={field}
                    placeholder="Không có"
                    min={s.pageStart}
                    max={s.pageEnd}
                    value={s.heroSplashPage ?? ""}
                    onChange={(e) => update(i, { heroSplashPage: Number(e.target.value) || null })}
                  />
                </label>
              </div>
            </fieldset>
          ))}
          {!validSheet && (
            <p role="alert" className="font-semibold text-amber-700 dark:text-amber-300">
              {(() => {
                const bad = sheet?.scenes.find(
                  (sc) =>
                    sc.heroSplashPage !== null &&
                    (sc.heroSplashPage < sc.pageStart || sc.heroSplashPage > sc.pageEnd)
                );
                if (bad) {
                  return `Cảnh ${bad.sceneIndex}: Trang cao trào (${bad.heroSplashPage}) phải nằm trong khoảng Trang ${bad.pageStart}–${bad.pageEnd} (hoặc để trống).`;
                }
                const emptyText = sheet?.scenes.find(
                  (sc) => !sc.sceneTitleVi.trim() || !sc.summaryVi.trim() || !/[a-zA-Z]{3}/.test(sc.locationAnchorEn)
                );
                if (emptyText) {
                  return `Cảnh ${emptyText.sceneIndex}: Vui lòng điền đủ tiêu đề, tóm tắt và khóa bối cảnh tiếng Anh.`;
                }
                return "Kiểm tra tên nhân vật, nội dung, phạm vi trang và trang cao trào của mỗi cảnh.";
              })()}
            </p>
          )}
          <label className="flex items-center gap-2 font-bold">
            <input
              type="checkbox"
              data-testid="approve-beats"
              disabled={!valid || inputChanged}
              checked={approved && !inputChanged}
              onChange={(e) => setApproved(e.target.checked)}
            />
            {isAppendMode
              ? `Tôi đã duyệt phần nối +${pages} trang (giữ nguyên ${existingCount} trang nền)`
              : "Tôi đã duyệt các phân cảnh"}
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Chế độ vẽ"
                value={renderMode}
                className="rounded-lg border border-pink-300/50 bg-white p-2 dark:bg-[#0B0D17]"
                onChange={(e) => setRenderMode(e.target.value)}
              >
                <option value="hybrid_draft_hero">
                  {isAppendMode ? "Nháp + Ultra trang cao trào mới (không đụng trang nền)" : "Nháp + Ultra cho trang cao trào"}
                </option>
                <option value="draft_all">Toàn bộ bản nháp</option>
                <option value="fast_all">Toàn bộ bản nhanh</option>
              </select>
              <span data-testid="chapter-time-estimate" className="text-[11px] opacity-85">
                <strong>{estPanels} khung</strong> · {heroPanels} khung Ultra · khoảng {estMinutes} phút trên RTX 4060, chưa gồm thời gian xếp hàng
              </span>
            </div>
            <button
              type="button"
              data-testid="queue-chapter"
              disabled={!approved || !valid || busy || inputChanged || isPublished || Boolean(activeOrPausedJob)}
              className={action}
              onClick={produce}
            >
              {isAppendMode ? `Vẽ nối +${pages} trang vào Chap này` : "Vẽ Chap trong nền"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
