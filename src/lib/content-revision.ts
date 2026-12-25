/**
 * V43 G09 — Optimistic Concurrency & Revision Protection
 * Overwrite protection is ALWAYS enforced regardless of feature flags.
 * Any mismatched revision rejects with HTTP 409 (for mutations) or STALE (for open streams).
 */

export interface Revision {
  sourceId: string;
  contentRevision: number;
  glossaryRevision: number;
  editRevision: number;
}

export type RevisionCheckResult =
  | { ok: true }
  | { ok: false; httpStatus: 409; outcome: "STALE"; reason: string };

export function sameRevision(a: Revision, b: Revision): boolean {
  if (!a || !b) return false;
  return (
    String(a.sourceId) === String(b.sourceId) &&
    Number(a.contentRevision) === Number(b.contentRevision) &&
    Number(a.glossaryRevision) === Number(b.glossaryRevision) &&
    Number(a.editRevision) === Number(b.editRevision)
  );
}

export function assertRevisionMatch(expected: Revision, current: Revision): RevisionCheckResult {
  if (sameRevision(expected, current)) {
    return { ok: true };
  }
  const diffs: string[] = [];
  if (String(expected.sourceId) !== String(current.sourceId)) diffs.push("sourceId");
  if (Number(expected.contentRevision) !== Number(current.contentRevision)) diffs.push("contentRevision");
  if (Number(expected.glossaryRevision) !== Number(current.glossaryRevision)) diffs.push("glossaryRevision");
  if (Number(expected.editRevision) !== Number(current.editRevision)) diffs.push("editRevision");
  return {
    ok: false,
    httpStatus: 409,
    outcome: "STALE",
    reason: `Revision conflict on ${diffs.join(", ")}`,
  };
}

export function bumpEditRevision(rev: Revision): Revision {
  return { ...rev, editRevision: Number(rev.editRevision) + 1 };
}
