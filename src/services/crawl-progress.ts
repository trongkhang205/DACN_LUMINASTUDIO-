/**
 * V43 G10 — Resumable Crawl Progress, Stable Source Keys & Safe Checkpoint Serialization
 * - Separates existing, saved, blocked, invalid, failed, pending, and cancelled item states.
 * - Uses stable (sourceOrigin, sourceChapterKey) instead of positional integer chapterNumber.
 * - Never persists plaintext cookies or auth headers in checkpoints.
 * - Prevents auto-publishing when any item is failed, blocked, invalid, or pending.
 */
import { createHash } from "node:crypto";

export type CrawlItemStatus =
  | "existing"
  | "saved"
  | "blocked"
  | "invalid"
  | "failed"
  | "pending"
  | "cancelled";

export interface CrawlItemRecord {
  sourceKey: string;
  order: number;
  title?: string;
  status: CrawlItemStatus;
  contentHash?: string;
  attempts?: number;
  leaseOwner?: string | null;
  leaseExpiresAtMs?: number | null;
  reason?: string;
}

export interface CrawlSummary {
  expected: number;
  saved: number;
  existing: number;
  blocked: number;
  invalid: number;
  failedIds: string[];
  pendingIds: string[];
  cancelledIds: string[];
  complete: boolean;
  canAutoPublish: boolean;
  outcome: "COMPLETE" | "PARTIAL" | "FAILED" | "CANCELLED";
}

export function stableChapterSourceKey(sourceOrigin: string, rawChapterIdOrUrl: string): string {
  const origin = String(sourceOrigin ?? "").trim().toLowerCase().replace(/\/+$/, "");
  const key = String(rawChapterIdOrUrl ?? "").trim();
  const digest = createHash("sha256").update(`${origin}|${key}`).digest("hex").slice(0, 16);
  return `${key.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48)}#${digest}`;
}

export function summarizeCrawl(items: readonly CrawlItemRecord[]): CrawlSummary {
  const seen = new Set<string>();
  let saved = 0;
  let existing = 0;
  let blocked = 0;
  let invalid = 0;
  const failedIds: string[] = [];
  const pendingIds: string[] = [];
  const cancelledIds: string[] = [];

  for (const item of items) {
    const key = String(item.sourceKey ?? "").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    switch (item.status) {
      case "saved":
        saved += 1;
        break;
      case "existing":
        existing += 1;
        break;
      case "blocked":
        blocked += 1;
        failedIds.push(key);
        break;
      case "invalid":
        invalid += 1;
        failedIds.push(key);
        break;
      case "failed":
        failedIds.push(key);
        break;
      case "cancelled":
        cancelledIds.push(key);
        break;
      case "pending":
      default:
        pendingIds.push(key);
        break;
    }
  }

  const expected = seen.size;
  const completedCount = saved + existing;
  const complete = expected > 0 && completedCount === expected && failedIds.length === 0 && pendingIds.length === 0 && cancelledIds.length === 0;
  const canAutoPublish = complete && blocked === 0 && invalid === 0;

  let outcome: CrawlSummary["outcome"];
  if (complete) {
    outcome = "COMPLETE";
  } else if (cancelledIds.length > 0 && completedCount === 0) {
    outcome = "CANCELLED";
  } else if (completedCount > 0) {
    outcome = "PARTIAL";
  } else {
    outcome = "FAILED";
  }

  return {
    expected,
    saved,
    existing,
    blocked,
    invalid,
    failedIds,
    pendingIds,
    cancelledIds,
    complete,
    canAutoPublish,
    outcome,
  };
}

/**
 * Reclaims pending/expired-lease items atomically for a new worker without duplicating active leases.
 */
export function claimExpiredLeaseItems(
  items: readonly CrawlItemRecord[],
  workerId: string,
  nowMs: number,
  leaseTtlMs = 60_000,
  limit = 10
): CrawlItemRecord[] {
  const claimed: CrawlItemRecord[] = [];
  for (const item of items) {
    if (claimed.length >= limit) break;
    if (item.status !== "pending" && item.status !== "failed") continue;
    const leaseActive =
      item.leaseOwner &&
      item.leaseOwner !== workerId &&
      typeof item.leaseExpiresAtMs === "number" &&
      item.leaseExpiresAtMs > nowMs;
    if (leaseActive) continue;
    claimed.push({
      ...item,
      leaseOwner: workerId,
      leaseExpiresAtMs: nowMs + leaseTtlMs,
      attempts: (item.attempts ?? 0) + 1,
    });
  }
  return claimed;
}

/**
 * Computes which existing items truly changed contentHash so re-crawling updates ONLY changed chapters (0 redundant fetches).
 */
export function planIncrementalDelta(
  incoming: readonly { sourceKey: string; contentHash: string }[],
  storedHashes: ReadonlyMap<string, string>
): { unchangedKeys: string[]; changedKeys: string[]; newKeys: string[] } {
  const unchangedKeys: string[] = [];
  const changedKeys: string[] = [];
  const newKeys: string[] = [];
  for (const item of incoming) {
    const prev = storedHashes.get(item.sourceKey);
    if (!prev) {
      newKeys.push(item.sourceKey);
    } else if (prev === item.contentHash) {
      unchangedKeys.push(item.sourceKey);
    } else {
      changedKeys.push(item.sourceKey);
    }
  }
  return { unchangedKeys, changedKeys, newKeys };
}

/**
 * Strips any sensitive fields (customCookie, cookie, authorization, token) before persisting a crawl checkpoint.
 */
export function sanitizeCheckpointMetadata<T extends Record<string, unknown>>(meta: T): Omit<T, "customCookie" | "cookie" | "authorization"> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (/cookie|authorization|password|secret|token/i.test(k)) continue;
    clean[k] = v;
  }
  return clean as Omit<T, "customCookie" | "cookie" | "authorization">;
}

/**
 * Merges freshly scraped metadata into an existing story WITHOUT overwriting non-empty manually edited fields.
 */
export function mergeStoryMetadataPreservingEdits(
  existing: {
    title?: string | null;
    originalTitle?: string | null;
    author?: string | null;
    description?: string | null;
    coverImage?: string | null;
    category?: string | null;
    tags?: string | null;
    mainCharacter?: string | null;
  },
  incoming: {
    title?: string | null;
    originalTitle?: string | null;
    author?: string | null;
    description?: string | null;
    coverImage?: string | null;
    category?: string | null;
    tags?: string | null;
    mainCharacter?: string | null;
  }
) {
  const keepOrFill = (cur?: string | null, next?: string | null) =>
    cur && cur.trim() && cur.trim() !== "Đang cập nhật" && cur.trim() !== "Đang cập nhật..."
      ? cur
      : next ?? cur ?? undefined;

  return {
    title: keepOrFill(existing.title, incoming.title),
    originalTitle: keepOrFill(existing.originalTitle, incoming.originalTitle),
    author: keepOrFill(existing.author, incoming.author),
    description: keepOrFill(existing.description, incoming.description),
    coverImage: keepOrFill(existing.coverImage, incoming.coverImage),
    category: keepOrFill(existing.category, incoming.category),
    tags: keepOrFill(existing.tags, incoming.tags),
    mainCharacter: keepOrFill(existing.mainCharacter, incoming.mainCharacter),
  };
}
