import type { PageLayoutTemplate } from "./layout-geometry";

export type Script = {
  summary: string;
  layout?: PageLayoutTemplate;
  panels: {
    prompt: string;
    dialogue: string;
    shot: string;
    cast: string[];
    castIds?: (string | null)[];
    seed: number;
    scene: number;
    sceneCategory?: "character" | "action" | "scenery" | "object";
    speaker?: string;
    speakerChoices?: string[];
    needsCorrection?: boolean;
    bubbleType?: "oval" | "shout" | "thought" | "box" | "whisper";
    eventId?: string | null;
    timelineVersion?: number | null;
  }[];
};

export type StagedRenderedPage = {
  title: string;
  layoutTemplate: PageLayoutTemplate;
  composedImageUrl: string;
  panelsJson: string;
};

export type BasePageEntry = {
  id: string;
  pageNumber: number;
  updatedAt: string;
};

export type BatchPageSlot = {
  batchIndex: number;
  chapterPageNumber: number;
  projectPageNumber: number;
};

export type CancelledBatchRemainder = {
  savedPagesTotal: number;
  completedInBatch: number;
  remainingInBatch: number;
  unfinishedBatchPages: number[];
  unfinishedSummaries: string[];
};

export type CheckpointBatchV2 = {
  version: 2;
  requestId: string;
  requestHash: string;
  previousChapterStatus: "DRAFT" | "COMPLETED";
  baseRevision: string;
  base: BasePageEntry[];
  ids: string[];
  slots: Record<number, BatchPageSlot>;
  sourceOffset: number;
  instructionLength: number;
  lastContext: {
    lastPageSummaryVi: string;
    rollingSummaries: string[];
    totalChapterPages: number;
  } | null;
};

export type Checkpoint = {
  lease: string;
  operation: "produce" | "append" | "upgrade";
  slotIds?: string[];
  staged?: { index: number; upgrade: boolean; page: StagedRenderedPage };
  batch?: CheckpointBatchV2;
  cancelledRemainder?: CancelledBatchRemainder;
  previousChapterStatus: "COMPLETED" | null;
  completedPageNumbers: number[];
  pageIds: string[];
  scriptsByPage: Record<number, Script>;
  reviewToken?: string;
  authorReviewed?: boolean;
  currentSceneIndex: number;
  rollingLedger: string[];
  heroPageNumbers: number[];
  upgradedHeroPages: number[];
  pendingUpgrades: number[];
  lastHeartbeatAt: string;
  gpuTempC: number | null;
  pageVersions: Record<number, string>;
  panelTimesMs: number[];
  renderSamples?: Record<string, number[]>;
};

export function emptyCheckpoint(): Checkpoint {
  return {
    lease: "",
    operation: "produce",
    slotIds: undefined,
    staged: undefined,
    batch: undefined,
    cancelledRemainder: undefined,
    previousChapterStatus: null,
    completedPageNumbers: [],
    pageIds: [],
    scriptsByPage: {},
    currentSceneIndex: 1,
    rollingLedger: [],
    heroPageNumbers: [],
    upgradedHeroPages: [],
    pendingUpgrades: [],
    lastHeartbeatAt: "",
    gpuTempC: null,
    pageVersions: {},
    panelTimesMs: [],
  };
}

function isValidBatchV2(batch: unknown, total: number): batch is CheckpointBatchV2 {
  if (!batch || typeof batch !== "object") return false;
  const b = batch as Partial<CheckpointBatchV2>;
  return (
    b.version === 2 &&
    typeof b.requestId === "string" &&
    b.requestId.length > 0 &&
    typeof b.baseRevision === "string" &&
    /^[a-f0-9]{64}$/.test(b.baseRevision) &&
    Array.isArray(b.base) &&
    b.base.length >= 1 &&
    b.base.every(
      (p) =>
        p &&
        typeof p.id === "string" &&
        Number.isInteger(p.pageNumber) &&
        typeof p.updatedAt === "string"
    ) &&
    Array.isArray(b.ids) &&
    b.ids.length === total &&
    new Set(b.ids).size === total &&
    b.ids.every((id) => typeof id === "string" && id.length > 0 && !b.base!.some((bp) => bp.id === id)) &&
    typeof b.sourceOffset === "number" &&
    b.sourceOffset >= 0
  );
}

// Inspect the stored checkpoint before applying defaults. Missing fields are not evidence of production.
export function operationFor(raw: Record<string, unknown>, total: number): Checkpoint["operation"] | null {
  const { completedPageNumbers: done, pageIds: ids, pendingUpgrades: pending, operation } = raw;
  const upgraded = raw.upgradedHeroPages;
  if (
    !Number.isInteger(total) ||
    total < 1 ||
    !Array.isArray(done) ||
    !Array.isArray(ids) ||
    !Array.isArray(pending) ||
    !Array.isArray(upgraded) ||
    upgraded.some((n) => !done.includes(n) || pending.includes(n)) ||
    new Set(upgraded).size !== upgraded.length ||
    ids.length !== done.length ||
    ids.length > total ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => typeof id !== "string" || !id) ||
    done.some((n, i) => n !== i + 1) ||
    pending.some((n) => !done.includes(n)) ||
    new Set(pending).size !== pending.length
  ) {
    return null;
  }
  if (operation === "upgrade") {
    if (raw.batch !== undefined && !isValidBatchV2(raw.batch, total)) return null;
    return done.length === total && raw.previousChapterStatus === "COMPLETED" ? "upgrade" : null;
  }
  if (operation === "append") {
    if (pending.length || !isValidBatchV2(raw.batch, total)) return null;
    return ids.every((id, i) => (raw.batch as CheckpointBatchV2).ids[i] === id) ? "append" : null;
  }
  if (operation === "produce") {
    return pending.length || raw.batch !== undefined ? null : "produce";
  }
  if (operation !== undefined) return null;
  if (raw.batch !== undefined) return null;
  if (pending.length) return done.length === total ? "upgrade" : null;
  return done.length < total ? "produce" : null;
}

export function cancelChapter(cp: Checkpoint, totalPlannedPages?: number) {
  const upgrade = cp.operation === "upgrade";
  const inferredTotal =
    totalPlannedPages ??
    cp.batch?.ids.length ??
    cp.slotIds?.length ??
    Math.max(cp.pageIds.length, Object.keys(cp.scriptsByPage).length);
  const unfinishedBatchPages =
    !upgrade && inferredTotal > cp.completedPageNumbers.length
      ? Array.from({ length: inferredTotal }, (_, i) => i + 1).filter(
          (n) => !cp.completedPageNumbers.includes(n)
        )
      : [];
  const cancelledRemainder: CancelledBatchRemainder | undefined =
    !upgrade && inferredTotal > 0
      ? {
          savedPagesTotal: (cp.batch?.base.length ?? 0) + cp.pageIds.length,
          completedInBatch: cp.pageIds.length,
          remainingInBatch: unfinishedBatchPages.length,
          unfinishedBatchPages,
          unfinishedSummaries: unfinishedBatchPages
            .map((n) => cp.scriptsByPage[n]?.summary)
            .filter((s): s is string => Boolean(s)),
        }
      : undefined;

  return {
    status: upgrade ? ("COMPLETED" as const) : ("CANCELLED" as const),
    chapterStatus: upgrade ? ("COMPLETED" as const) : ("DRAFT" as const),
    checkpoint: {
      ...cp,
      lease: "",
      staged: undefined,
      pendingUpgrades: [],
      ...(cancelledRemainder ? { cancelledRemainder } : {}),
    },
  };
}

export function ownedLease(id: string, lease: string) {
  return {
    id,
    status: { in: ["SCRIPTING", "RENDERING"] },
    resultJson: { startsWith: JSON.stringify({ lease }).slice(0, -1) },
  };
}

export const LEASE_MS = 90_000;
export const expiredLease = (updated: Date, now = Date.now()) => now - updated.getTime() > LEASE_MS;

export function currentLease(id: string, lease: string, now = Date.now()) {
  return { ...ownedLease(id, lease), updatedAt: { gte: new Date(now - LEASE_MS) } };
}

const shared = globalThis as typeof globalThis & { chapterDrain?: Promise<void> };
/** A single drain consumes all queued rows. SQL arbitrates claims across Next processes. */
export function chapterSingleFlight(drain: () => Promise<void>) {
  if (!shared.chapterDrain) {
    shared.chapterDrain = Promise.resolve()
      .then(drain)
      .finally(() => {
        delete shared.chapterDrain;
      });
  }
  return shared.chapterDrain;
}

type Phases = {
  script: (n: number) => Promise<Script>;
  saveScript: (n: number) => Promise<void>;
  release: () => Promise<void>;
  render: (n: number, upgrade: boolean) => Promise<string>;
  commit?: (n: number, upgrade: boolean) => Promise<void>;
};

export async function runChapterPhases(cp: Checkpoint, pages: number, work: Phases) {
  let scripting = false;
  try {
    for (let n = 1; n <= pages; n++) {
      if (cp.scriptsByPage[n] || cp.completedPageNumbers.includes(n)) continue;
      scripting = true;
      const script = await work.script(n);
      cp.scriptsByPage[n] = script;
      cp.rollingLedger.push(script.summary);
      await work.saveScript(n);
    }
  } finally {
    if (scripting) await work.release();
  }
  // A monthly issue is four bounded batches, all sharing the same chapter and lease.
  for (let start = 1; start <= pages; start += 10) {
    for (let n = start; n <= Math.min(start + 9, pages); n++) {
      if (cp.completedPageNumbers.includes(n)) continue;
      const id = await work.render(n, false);
      cp.completedPageNumbers.push(n);
      cp.pageIds.push(id);
      await work.commit?.(n, false);
    }
  }
  cp.pendingUpgrades = cp.pendingUpgrades.filter((n) => !cp.upgradedHeroPages.includes(n));
  for (const n of [...new Set(cp.pendingUpgrades)]) {
    await work.render(n, true);
    cp.upgradedHeroPages.push(n);
    cp.pendingUpgrades = cp.pendingUpgrades.filter((x) => x !== n);
    await work.commit?.(n, true);
  }
}

export const pendingStatuses = ["QUEUED", "SCRIPTING", "RENDERING", "PAUSED"];
export function productionBusy(status: string) {
  return pendingStatuses.includes(status);
}

export function assertPageMembership(expected: string[], actual: string[]) {
  if (actual.length !== expected.length || actual.some((id, i) => id !== expected[i])) {
    throw new Error("Trang của Chap đã thay đổi. Hãy kiểm tra trước khi tiếp tục.");
  }
}

export function assertUpgradeVersion(saved: string | undefined, actual: Date) {
  if (saved !== actual.toISOString()) {
    throw new Error("Trang đã chỉnh sửa. Hãy nâng nét từ trình biên tập.");
  }
}
