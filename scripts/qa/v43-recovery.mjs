/**
 * V43 G16 — Recovery Verification & Fair Aging GPU Queue Scheduler
 * - verifyRecovery(before, after) returns { changedApprovedIds, orphanFiles, duplicateJobs, gpuOverlaps, ok }.
 * - scheduleNextGpuJob(queue, nowMs): prioritizes urgent audio/reading work at safe job boundaries
 *   while applying wait-time aging so background studio/manga jobs are NEVER starved.
 */
import { checkIntervals } from "./v43-load.mjs";

export function verifyRecovery(before, after) {
  const beforeApproved = new Map();
  for (const item of before?.approvedItems ?? []) {
    beforeApproved.set(String(item.id), String(item.digest));
  }
  const afterApproved = new Map();
  for (const item of after?.approvedItems ?? []) {
    afterApproved.set(String(item.id), String(item.digest));
  }

  const changedApprovedIds = [];
  for (const [id, digest] of beforeApproved.entries()) {
    if (!afterApproved.has(id) || afterApproved.get(id) !== digest) {
      changedApprovedIds.push(id);
    }
  }

  const referencedFiles = new Set((after?.referencedFiles ?? []).map((f) => String(f)));
  const orphanFiles = (after?.storedFiles ?? [])
    .map((f) => String(f))
    .filter((f) => !referencedFiles.has(f));

  const seenJobKeys = new Set();
  const duplicateJobs = [];
  for (const job of after?.jobs ?? []) {
    const key = String(job.dedupeKey ?? job.id);
    if (seenJobKeys.has(key)) {
      duplicateJobs.push(key);
    } else {
      seenJobKeys.add(key);
    }
  }

  const intervalAudit = checkIntervals(after?.gpuSpans ?? []);

  return {
    changedApprovedIds,
    orphanFiles,
    duplicateJobs,
    gpuOverlaps: intervalAudit.overlaps.length,
    maxActiveGpu: intervalAudit.maxActive,
    ok:
      changedApprovedIds.length === 0 &&
      orphanFiles.length === 0 &&
      duplicateJobs.length === 0 &&
      intervalAudit.overlaps.length === 0 &&
      intervalAudit.maxActive <= 1,
  };
}

const BASE_PRIORITY = {
  audio_low_buffer: 100,
  reading_active: 80,
  manga_page: 50,
  studio_render: 30,
  background_prefetch: 10,
};

/**
 * Selects next single-flight GPU job using priority + anti-starvation wait aging (+1 priority per 1000ms waited).
 */
export function scheduleNextGpuJob(queue, nowMs) {
  if (!Array.isArray(queue) || queue.length === 0) return null;
  let best = null;
  let bestScore = -Infinity;
  for (const job of queue) {
    const base = BASE_PRIORITY[job.kind] ?? 20;
    const waitedSec = Math.max(0, (nowMs - Number(job.enqueuedAtMs ?? nowMs)) / 1000);
    const score = base + waitedSec; // 100s wait lifts background job above urgent threshold -> zero starvation!
    if (score > bestScore) {
      bestScore = score;
      best = job;
    }
  }
  return best;
}
