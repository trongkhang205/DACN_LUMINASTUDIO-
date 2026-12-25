/**
 * V43 G12 — Shared Bubble Source Selection & Coverage Merge for Manga + Studio
 * - chooseSource(segment): prefers approved correctedSource, then original; NEVER silently pivots on an intermediate translation.
 * - mergeBubbleResults(expected, results): uses shared assessCoverage() so Studio, manga jobs, and scan-batch enforce
 *   the exact same COMPLETE / PARTIAL / FAILED / STALE / NO_DIALOGUE contract.
 * - applyBubbleUpdatesGuarded: preserves manually edited bubbles & rejects late stale responses via editRevision.
 */
import { assessCoverage, type Coverage, type Segment, type SegmentResult } from "@/lib/content-coverage";

export interface BubbleSegment extends Segment {
  translatedText?: string;
  allowPivotFallback?: boolean;
  manuallyEdited?: boolean;
}

export function chooseSource(segment: BubbleSegment): string {
  const corrected = typeof segment.correctedSource === "string" ? segment.correctedSource.trim() : "";
  if (corrected) return corrected;
  const orig = typeof segment.original === "string" ? segment.original.trim() : "";
  if (orig) return orig;
  if (segment.allowPivotFallback && typeof segment.translatedText === "string" && segment.translatedText.trim()) {
    return segment.translatedText.trim();
  }
  return "";
}

export function mergeBubbleResults(
  expected: readonly Segment[],
  results: readonly SegmentResult[],
  opts?: { verifiedNoDialogue?: boolean }
): Coverage {
  return assessCoverage(
    expected.map((e) => e.id),
    results,
    opts
  );
}

export interface GuardedBubbleApplyResult<T extends { id: string; translatedText?: string; originalText?: string }> {
  applied: boolean;
  status: Coverage["status"];
  bubbles: T[];
  missingIds: string[];
  canMarkCompleted: boolean;
}

/**
 * Applies API translation results onto current Studio canvas bubbles safely:
 * - Rejects late responses if requestEditRevision !== currentEditRevision (returns STALE without touching manual edits).
 * - Never overwrites untranslated/missing bubbles with fake COMPLETE status.
 * - Retrying only missing IDs preserves previously translated bubbles intact.
 */
export function applyBubbleUpdatesGuarded<T extends { id: string; translatedText?: string; originalText?: string }>(params: {
  currentBubbles: readonly T[];
  results: readonly SegmentResult[];
  requestEditRevision: number;
  currentEditRevision: number;
}): GuardedBubbleApplyResult<T> {
  if (params.requestEditRevision !== params.currentEditRevision) {
    return {
      applied: false,
      status: "STALE",
      bubbles: [...params.currentBubbles],
      missingIds: [],
      canMarkCompleted: false,
    };
  }

  const expectedIds = params.currentBubbles
    .filter((b) => Boolean((b.originalText || b.translatedText || "").trim()))
    .map((b) => b.id);

  const coverage = assessCoverage(expectedIds, params.results);
  const byId = new Map<string, SegmentResult>();
  for (const r of params.results) {
    if (r.status === "COMPLETE" && typeof r.text === "string" && r.text.trim()) {
      byId.set(r.id, r);
    }
  }

  const nextBubbles = params.currentBubbles.map((b) => {
    const hit = byId.get(b.id);
    if (!hit) return b;
    return {
      ...b,
      originalText: b.originalText || b.translatedText || "",
      translatedText: hit.text!.trim(),
    };
  });

  return {
    applied: byId.size > 0,
    status: coverage.status,
    bubbles: nextBubbles,
    missingIds: coverage.missingIds,
    canMarkCompleted: coverage.status === "COMPLETE" || coverage.status === "NO_DIALOGUE",
  };
}
