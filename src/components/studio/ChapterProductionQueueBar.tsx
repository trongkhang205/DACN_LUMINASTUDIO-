"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { StudioChapterReaderModal } from "./StudioChapterReaderModal";
import {
  fetchChapterPagesDelta,
  type VersionedStudioPage,
} from "@/lib/studio/project-list";
import { formatAppendProgressVi } from "@/lib/studio/page-plan";
import type { CancelledBatchRemainder } from "@/lib/studio/chapter-execution";
import type { Script } from "@/lib/studio/chapter-execution";
import {pageSource,storyInstructions,type StoryReview} from "@/lib/studio/story-review";

function ScriptReview({job,approve}:{job:Job;approve:(review:unknown)=>void}) {
  const [data,setData]=useState<{pages:Script[];review:StoryReview}>();
  const [loading,setLoading]=useState(false);
  const [index,setIndex]=useState(0);
  const [checked,setChecked]=useState<number[]>([]);
  async function open(){
    setLoading(true);
    try {
      const res=await fetch("/api/studio/jobs/"+job.id,{cache:"no-store"});
      const row=(await res.json()).job;
      if (!res.ok || row.result.reviewToken!==job.reviewToken) throw new Error();
      setData({pages:Array.from({length:job.total},(_,i)=>row.result.scriptsByPage[i+1]),
        review:JSON.parse(row.payloadJson).beatSheet.review});
    } catch {toast.error("Không tải được phiên kịch bản. Vui lòng thử lại.");}
    finally {setLoading(false);}
  }
  if (!data) return <button type="button" onClick={open} disabled={loading}>{loading?"Đang tải…":"Duyệt kịch bản"}</button>;
  const page=data.pages[index];
  function update(next:Script){
    if (!data) return;
    setData({...data,pages:data.pages.map((p,i)=>i===index ? next : p)});
    setChecked(checked.filter(i=>i!==index));
  }
  const isPageValid = (p: Script) =>
    Boolean(p.summary.trim()) &&
    !p.panels.some(
      (panel) =>
        panel.prompt.trim().length < 12 ||
        (panel.needsCorrection && panel.dialogue.trim() && !panel.speaker)
    );
  const validIndexes = data.pages.map((p, i) => (isPageValid(p) ? i : -1)).filter((i) => i >= 0);
  const invalidPageNumbers = data.pages
    .map((p, i) => (isPageValid(p) ? -1 : (job.baseCount ?? 0) + i + 1))
    .filter((n) => n > 0);

  function checkAllValidPages() {
    if (!data) return;
    setChecked(validIndexes);
    if (invalidPageNumbers.length > 0) {
      const firstInvalidIdx = data.pages.findIndex((p) => !isPageValid(p));
      if (firstInvalidIdx >= 0) setIndex(firstInvalidIdx);
      toast.warning(
        `Đã xác nhận ${validIndexes.length}/${job.total} trang hợp lệ. Trang cần sửa tay: ${invalidPageNumbers.join(", ")}.`
      );
    } else {
      toast.success(`Đã xác nhận đủ ${validIndexes.length}/${job.total} trang hợp lệ — bạn có thể bấm "Duyệt và vẽ".`);
    }
  }

  const input="block w-full rounded-lg border border-pink-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs";
  return <div className="w-full min-w-0 space-y-2.5 whitespace-normal break-words rounded-xl border border-pink-200/80 dark:border-slate-700 p-3 bg-white/80 dark:bg-slate-950/60">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <select className="rounded-lg border border-pink-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold" aria-label="Trang cần duyệt" value={index} onChange={e=>setIndex(Number(e.target.value))}>
        {data.pages.map((_,i)=><option key={i} value={i}>Trang {(job.baseCount??0)+i+1} {checked.includes(i)?"✓":""}</option>)}
      </select>
      <button
        type="button"
        onClick={checkAllValidPages}
        className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-pink-300 dark:border-pink-500/40 text-[#E91E8C] hover:bg-pink-50 dark:hover:bg-pink-500/10 cursor-pointer"
      >
        Xác nhận nhanh trang hợp lệ ({validIndexes.length}/{job.total})
      </button>
    </div>
    <div className="max-h-44 overflow-auto whitespace-pre-wrap text-xs opacity-85">{storyInstructions(data.review)}{"\n"}
      {data.review.hasSource ? pageSource(data.review,job.total,index+1) : data.review.source}</div>
    <label className="block text-xs font-semibold">Tóm tắt<textarea className={input} maxLength={400} value={page.summary} onChange={e=>update({...page,summary:e.target.value})}/></label>
    {page.panels.map((panel,k)=><div key={k} className="space-y-1.5">
      {panel.needsCorrection && <div className="border-l-2 border-amber-500 pl-2 text-xs">
        <p className="text-amber-600 dark:text-amber-300 font-semibold">AI đã thử sửa một lần. Hãy đối chiếu hành động, nhân vật và chọn lại người nói.</p>
        <label className="block mt-1">Người nói khung {k+1}
          <select className={input} value={panel.speaker ?? ""} onChange={e=>update({...page,panels:page.panels.map((p,i)=>i===k?{...p,speaker:e.target.value}:p)})}>
            <option value="">Chọn nếu có thoại</option>
            <option value="__caption">Lời dẫn</option>
            {panel.speakerChoices?.map(name=><option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      </div>}
      <label className="block text-xs font-semibold">Khung {k+1} · {panel.cast.join(", ")}
        <textarea className={input} maxLength={520} value={panel.prompt} onChange={e=>update({...page,panels:page.panels.map((p,i)=>i===k?{...p,prompt:e.target.value}:p)})}/>
      </label>
      <label className="block text-xs font-semibold">Thoại · {panel.speaker && panel.speaker!=="__caption" ? panel.speaker : "Lời dẫn"}
        <input className={input} disabled={!panel.needsCorrection && !panel.speaker && panel.bubbleType!=="box"} maxLength={120} value={panel.dialogue} onChange={e=>update({...page,panels:page.panels.map((p,i)=>i===k?{...p,dialogue:e.target.value}:p)})}/>
      </label>
    </div>)}
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-pink-100 dark:border-slate-800">
      <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
        <input type="checkbox" checked={checked.includes(index)} disabled={!isPageValid(page)}
          onChange={e=>setChecked(e.target.checked?[...checked,index]:checked.filter(i=>i!==index))}/>
        <span>Đã đối chiếu ý nghĩa, mạch truyện, nhân vật, hành động, đạo cụ và thoại</span>
      </label>
      <button
        type="button"
        disabled={checked.length!==job.total}
        onClick={()=>approve({token:job.reviewToken,pages:data.pages})}
        className="px-3.5 py-2 rounded-lg text-xs font-extrabold bg-[#E91E8C] text-white disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
      >
        Duyệt và vẽ ({checked.length}/{job.total})
      </button>
    </div>
  </div>;
}
import type { StudioCharacterDTO, StudioComicChapterDTO } from "./types";

type Job = {
  id: string;
  projectId: string;
  chapterId: string;
  title: string;
  status: string;
  operation: "produce" | "append" | "upgrade" | null;
  baseCount?: number;
  progressPct: number;
  stageMessage: string;
  reviewToken?:string;
  errorMessage?: string;
  queuePosition: number;
  pageIds: string[];
  total: number;
  upgraded: number[];
  temperature?: number;
  cancelledRemainder?: CancelledBatchRemainder | null;
};

type ReaderState = {
  job: Job;
  projectTitle: string;
  chapter: StudioComicChapterDTO;
  pages: VersionedStudioPage[];
  characters: StudioCharacterDTO[];
};

function jobSignature(j: Job): string {
  return `${j.status}:${j.pageIds.join(",")}:${j.upgraded.join(",")}`;
}

export function ChapterProductionQueueBar({
  refresh,
}: {
  refresh: (changedProjectIds?: string[]) => Promise<void>;
}) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [dismissedCancelledIds, setDismissedCancelledIds] = useState<string[]>([]);
  const [reader, setReader] = useState<ReaderState>();
  const readerRef = useRef<ReaderState | undefined>(undefined);
  useEffect(() => {
    readerRef.current = reader;
  }, [reader]);
  const readAbortRef = useRef<AbortController | null>(null);
  const readSeqRef = useRef(0);
  const readTriggerRef = useRef<HTMLButtonElement | null>(null);

  const poll = useCallback(async () => {
    const res = await fetch("/api/studio/jobs?chapters=1", { cache: "no-store" });
    if (!res.ok) throw new Error("Chưa tải được tiến độ.");
    const data = await res.json();
    const next: Job[] = data.jobs;
    setJobs(next);
    window.dispatchEvent(new CustomEvent("chapter-jobs-polled", { detail: next }));
    return next;
  }, []);

  const read = useCallback(async (job: Job) => {
    readAbortRef.current?.abort();
    const ac = new AbortController();
    readAbortRef.current = ac;
    const seq = ++readSeqRef.current;
    const existing =
      readerRef.current?.job.projectId === job.projectId &&
      readerRef.current?.job.chapterId === job.chapterId
        ? readerRef.current.pages
        : [];
    try {
      const delta = await fetchChapterPagesDelta(job.projectId, job.chapterId, existing, ac.signal);
      if (ac.signal.aborted || seq !== readSeqRef.current) return;
      setReader({
        job,
        projectTitle: delta.projectTitle,
        chapter: delta.chapter,
        pages: delta.mergedPages,
        characters: delta.characters,
      });
    } catch {
      if (!ac.signal.aborted && seq === readSeqRef.current) {
        toast.error("Không tải được trang mới của Chap. Kiểm tra kết nối rồi thử lại.");
      }
    }
  }, []);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    let previous = new Map<string, string>();
    async function update() {
      try {
        const next = await poll();
        if (closed) return;
        const current = new Map(next.map((j) => [j.id, jobSignature(j)]));
        const changedProjectIds = Array.from(
          new Set(
            next
              .filter((j) => previous.has(j.id) && previous.get(j.id) !== current.get(j.id))
              .map((j) => j.projectId)
          )
        );
        if (changedProjectIds.length > 0) {
          await refresh(changedProjectIds);
        }
        previous = current;
      } catch {
        /* retry while mounted */
      }
      if (!closed) timer = setTimeout(update, 4000);
    }
    void update();
    const wake = () => void poll().catch(() => {});
    window.addEventListener("chapter-queued", wake);
    return () => {
      closed = true;
      clearTimeout(timer);
      readAbortRef.current?.abort();
      window.removeEventListener("chapter-queued", wake);
    };
  }, [poll, refresh]);

  useEffect(() => {
    if (!reader) return;
    const live = jobs.find((j) => j.id === reader.job.id);
    if (live && jobSignature(live) !== jobSignature(reader.job)) {
      void read(live);
    }
  }, [reader, jobs, read]);

  async function act(job: Job, action: string, page?: number, review?:unknown) {
    if (
      action === "cancel" &&
      !confirm(
        job.operation === "upgrade"
          ? "Dừng nâng Ultra các trang còn lại? Chap vẫn hoàn tất, giữ các trang đã lưu và có thể nâng lại."
          : "Hủy đợt sản xuất hiện tại? Các trang đã hoàn tất vẫn được giữ nguyên và bạn có thể xem phần chưa làm để quyết định tiếp. Chọn Tạm dừng nếu chỉ muốn nghỉ rồi chạy tiếp đợt này."
      )
    ) {
      return;
    }
    try {
      const res = await fetch("/api/studio/jobs/" + job.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, review, pageNumbers: page ? [page] : undefined }),
      });
      if (!res.ok) {
        toast.error((await res.json()).message || "Hãy kiểm tra lại tiến độ.");
        return;
      }
      await poll();
      if (action === "cancel" || action === "resume" || action === "pause") {
        await refresh([job.projectId]);
      }
    } catch {
      toast.error("Không cập nhật được tác vụ. Hãy kiểm tra tiến độ.");
    }
  }

  const activeJobs = jobs.filter(
    (j) => j.status !== "COMPLETED" && j.status !== "CANCELLED"
  );
  // Keep latest CANCELLED job visible unless dismissed or superseded by an active/newer job on the same chapter
  const latestJobPerChapter = new Map<string, string>();
  for (const j of jobs) {
    if (j.chapterId && !latestJobPerChapter.has(j.chapterId)) {
      latestJobPerChapter.set(j.chapterId, j.id);
    }
  }
  const cancelledVisible = jobs.filter(
    (j) =>
      j.status === "CANCELLED" &&
      !dismissedCancelledIds.includes(j.id) &&
      (!j.chapterId || latestJobPerChapter.get(j.chapterId) === j.id) &&
      !activeJobs.some((a) => a.chapterId === j.chapterId)
  );
  const completedVisible =
    activeJobs.length === 0 && cancelledVisible.length === 0
      ? jobs.filter((j) => j.status === "COMPLETED").slice(0, 2)
      : [];
  const visible = [...activeJobs, ...cancelledVisible.slice(0, 2), ...completedVisible];

  if (!visible.length && !reader) return null;

  return (
    <>
      <aside
        data-testid="chapter-queue"
        aria-label="Hàng đợi Chap"
        className="max-h-[28dvh] shrink-0 overflow-y-auto text-xs border-b border-pink-400/25 px-3"
      >
        {visible.map((j) => {
          const base = j.baseCount ?? 0;
          const savedTotal = base + j.pageIds.length;
          const appendStatusLabel =
            base > 0 && j.status !== "COMPLETED" && j.status !== "CANCELLED"
              ? formatAppendProgressVi(base, j.pageIds.length, j.total)
              : null;

          if (j.status === "CANCELLED") {
            const rem = j.cancelledRemainder;
            const keptPages = rem?.savedPagesTotal ?? savedTotal;
            const remaining = rem?.remainingInBatch ?? Math.max(0, j.total - j.pageIds.length);
            return (
              <div
                key={j.id}
                data-testid="cancelled-batch-remainder"
                className="flex flex-wrap gap-2 items-center py-2 [&_button]:font-bold [&_button]:text-[#E91E8C]"
              >
                <strong className="max-w-full truncate">{j.title}</strong>
                <span>
                  Đã hủy đợt · Đã giữ {keptPages} trang hoàn tất · Còn {remaining}/{j.total} trang chưa làm
                  {rem?.unfinishedSummaries?.length
                    ? ` (${rem.unfinishedSummaries.slice(0, 2).join(" · ")})`
                    : ""}
                </span>
                {keptPages > 0 && (
                  <button
                    type="button"
                    data-testid="live-read"
                    onClick={(e) => {
                      readTriggerRef.current = e.currentTarget;
                      void read(j);
                    }}
                  >
                    Đọc trang đã lưu ({keptPages} trang)
                  </button>
                )}
                {remaining > 0 && (
                  <button
                    type="button"
                    data-testid="continue-cancelled-remainder"
                    onClick={() => {
                      window.dispatchEvent(
                        new CustomEvent("lumina-append-remainder", {
                          detail: {
                            projectId: j.projectId,
                            chapterId: j.chapterId,
                            remainingPages: remaining,
                            summaries: rem?.unfinishedSummaries ?? [],
                          },
                        })
                      );
                      setDismissedCancelledIds((prev) => [...prev, j.id]);
                    }}
                  >
                    Viết tiếp {remaining} trang còn lại
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDismissedCancelledIds((prev) => [...prev, j.id])}
                >
                  Giữ nguyên &amp; đóng
                </button>
              </div>
            );
          }

          return (
            <div
              key={j.id}
              className="flex flex-wrap gap-2 items-center py-2 [&_button]:font-bold [&_button]:text-[#E91E8C]"
            >
              <strong className="max-w-full truncate">{j.title}</strong>
              <progress max="100" value={j.progressPct} className="accent-[#E91E8C] w-24" />
              <span data-testid="queue-stage-label">
                {j.status === "QUEUED"
                  ? appendStatusLabel
                    ? `${appendStatusLabel} · Hàng đợi #${j.queuePosition}`
                    : "Hàng đợi #" + j.queuePosition
                  : j.stageMessage || appendStatusLabel}{" "}
                · {j.progressPct}% {j.temperature ? j.temperature + "°C" : ""}
              </span>
              {j.errorMessage && <span className="break-all">{j.errorMessage}</span>}
              {savedTotal > 0 && (
                <button
                  type="button"
                  data-testid="live-read"
                  onClick={(e) => {
                    readTriggerRef.current = e.currentTarget;
                    void read(j);
                  }}
                >
                  {base > 0
                    ? `Đọc ngay (${savedTotal} trang)`
                    : `Đọc ngay (${j.pageIds.length}/${j.total} trang)`}
                </button>
              )}
              {j.status === "COMPLETED" ? (
                <>
                  <span className="opacity-80">
                    Hoàn tất đợt ({savedTotal} trang) · Có thể viết tiếp hoặc tạo Chap sau
                  </span>
                  <select
                    aria-label="Nâng trang lên Ultra"
                    className="max-w-full bg-transparent"
                    value=""
                    onChange={(e) => void act(j, "upgrade_hero_pages", Number(e.target.value))}
                  >
                    <option value="">Nâng lên Ultra…</option>
                    {j.pageIds.map((id, i) => (
                      <option key={id} disabled={j.upgraded.includes(i + 1)} value={i + 1}>
                        Trang {base + i + 1}
                      </option>
                    ))}
                  </select>
                </>
              ) : !j.operation ? (
                <span>Cần xác minh dữ liệu Chap trước khi thao tác.</span>
              ) : (
                <>
                  {j.reviewToken ? <ScriptReview key={j.reviewToken} job={j} approve={review=>void act(j,"resume",undefined,review)} /> :
                  <button
                    type="button"
                    data-testid={j.status === "PAUSED" ? "queue-resume-batch" : "queue-pause-batch"}
                    onClick={() => void act(j, j.status === "PAUSED" ? "resume" : "pause")}
                  >
                    {j.status === "PAUSED"
                      ? j.operation === "upgrade"
                        ? "Tiếp tục nâng nét"
                        : "Tiếp tục đợt bị dừng (từ trang " + (base + Math.min(j.total, j.pageIds.length + 1)) + ")"
                      : "Tạm dừng"}
                  </button>}
                  <button
                    type="button"
                    data-testid="queue-cancel-batch"
                    onClick={() => void act(j, "cancel")}
                  >
                    Hủy
                  </button>
                </>
              )}
            </div>
          );
        })}
      </aside>
      {reader && (
        <StudioChapterReaderModal
          mode="comic"
          title={reader.projectTitle}
          pages={reader.pages}
          comicChapters={[reader.chapter]}
          characters={reader.characters}
          onClose={() => {
            setReader(undefined);
            readAbortRef.current?.abort();
            requestAnimationFrame(() => readTriggerRef.current?.focus());
          }}
        />
      )}
    </>
  );
}
