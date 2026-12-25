/**
 * V43 G09 — Shared Outcome & Coverage Contract
 * Used across Scanner, Novel Translation, Manga/Studio Bubble Translation, Audio, and Studio Frame pipelines.
 *
 * Rules:
 * - COMPLETE only when every unique expected ID has an accepted, non-blank result.
 * - Unknown / extra IDs NEVER compensate for missing expected IDs.
 * - Empty expected list yields NO_DIALOGUE only with explicit proof; otherwise REVIEW.
 * - Server flag V43_COVERAGE defaults OFF ("1" enables strict coverage responses on adapted endpoints).
 */

export type Outcome = "COMPLETE" | "PARTIAL" | "NO_DIALOGUE" | "REVIEW" | "STALE" | "FAILED";

export interface Segment {
  id: string;
  order: number;
  original: string;
  correctedSource?: string;
  speakerId?: string;
}

export interface SegmentResult {
  id: string;
  status: Outcome;
  text?: string;
  provider?: string;
  reason?: string;
}

export interface Coverage {
  status: Outcome;
  expected: number;
  accepted: number;
  missingIds: string[];
  duplicateIds: string[];
  unexpectedIds: string[];
  acceptedIds: string[];
}

export interface CoverageOptions {
  /** Must be explicitly true with OCR/detector evidence to emit NO_DIALOGUE on an empty expected list. */
  verifiedNoDialogue?: boolean;
  /** When true, requires non-empty trimmed text for a COMPLETE result to count as accepted (default true). */
  requireNonEmptyText?: boolean;
}

export function isV43CoverageEnabled(): boolean {
  return process.env.V43_COVERAGE === "1";
}

export function assessCoverage(
  expectedIds: readonly string[],
  results: readonly SegmentResult[],
  opts: CoverageOptions = {}
): Coverage {
  const requireText = opts.requireNonEmptyText !== false;
  const uniqueExpected: string[] = [];
  const expectedSet = new Set<string>();
  for (const raw of expectedIds) {
    const id = String(raw ?? "").trim();
    if (!id || expectedSet.has(id)) continue;
    expectedSet.add(id);
    uniqueExpected.push(id);
  }

  if (uniqueExpected.length === 0) {
    return {
      status: opts.verifiedNoDialogue ? "NO_DIALOGUE" : "REVIEW",
      expected: 0,
      accepted: 0,
      missingIds: [],
      duplicateIds: [],
      unexpectedIds: results.map((r) => String(r.id ?? "").trim()).filter(Boolean),
      acceptedIds: [],
    };
  }

  const seenCount = new Map<string, number>();
  const duplicateIds: string[] = [];
  const unexpectedIds: string[] = [];
  const acceptedSet = new Set<string>();
  let sawStale = false;
  let sawReview = false;

  for (const res of results) {
    const id = String(res?.id ?? "").trim();
    if (!id) continue;

    if (!expectedSet.has(id)) {
      if (!unexpectedIds.includes(id)) unexpectedIds.push(id);
      continue;
    }

    const prev = seenCount.get(id) ?? 0;
    seenCount.set(id, prev + 1);
    if (prev === 1) {
      duplicateIds.push(id);
    }

    if (res.status === "STALE") {
      sawStale = true;
      continue;
    }
    if (res.status === "REVIEW") {
      sawReview = true;
      continue;
    }

    const hasText = typeof res.text === "string" && res.text.trim().length > 0;
    if (res.status === "COMPLETE" && (!requireText || hasText)) {
      acceptedSet.add(id);
    }
  }

  const acceptedIds = uniqueExpected.filter((id) => acceptedSet.has(id));
  const missingIds = uniqueExpected.filter((id) => !acceptedSet.has(id));

  let status: Outcome;
  if (missingIds.length === 0) {
    status = "COMPLETE";
  } else if (acceptedIds.length > 0) {
    status = "PARTIAL";
  } else if (sawStale) {
    status = "STALE";
  } else if (sawReview) {
    status = "REVIEW";
  } else {
    status = "FAILED";
  }

  return {
    status,
    expected: uniqueExpected.length,
    accepted: acceptedIds.length,
    missingIds,
    duplicateIds,
    unexpectedIds,
    acceptedIds,
  };
}

export interface DerivationLink {
  segmentId: string;
  translationIds?: string[];
  audioIds?: string[];
  eventIds?: string[];
  panelIds?: string[];
}

export interface AffectedDerivations {
  translationIds: string[];
  audioIds: string[];
  eventIds: string[];
  panelIds: string[];
}

/**
 * Given edited source segment IDs, returns ONLY downstream derivatives directly linked to those segments
 * so unaffected chapters/segments/panels keep their approved artifacts intact.
 */
export function findAffectedDerivations(
  changedSegmentIds: readonly string[],
  links: readonly DerivationLink[]
): AffectedDerivations {
  const changed = new Set(changedSegmentIds.map((s) => String(s).trim()).filter(Boolean));
  const translationIds = new Set<string>();
  const audioIds = new Set<string>();
  const eventIds = new Set<string>();
  const panelIds = new Set<string>();

  for (const link of links) {
    if (!changed.has(link.segmentId)) continue;
    for (const id of link.translationIds ?? []) translationIds.add(id);
    for (const id of link.audioIds ?? []) audioIds.add(id);
    for (const id of link.eventIds ?? []) eventIds.add(id);
    for (const id of link.panelIds ?? []) panelIds.add(id);
  }

  return {
    translationIds: [...translationIds].sort(),
    audioIds: [...audioIds].sort(),
    eventIds: [...eventIds].sort(),
    panelIds: [...panelIds].sort(),
  };
}
