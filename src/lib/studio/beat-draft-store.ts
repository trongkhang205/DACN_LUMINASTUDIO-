import type { ChapterBeatSheet } from "./chapter-beat-planner";
import type { ChapterFormatPreset } from "./chapter-rules";
import type { CastEntry } from "./panel-cast";

export interface BeatDraftRecord {
  version: 1;
  userId: string;
  projectId: string;
  chapterId: string;
  inputHash: string;
  ideaSnapshot: string;
  format: ChapterFormatPreset;
  pages: number;
  renderMode: string;
  sheet: ChapterBeatSheet;
  roster: (CastEntry & { avatarUrl?: string | null })[];
  approved: boolean;
  updatedAt: string;
}

export function buildBeatDraftKey(userId: string, projectId: string, chapterId: string): string {
  const safeUser = (userId || "anon").trim();
  return `lumina_beat_draft_v1:${safeUser}:${projectId}:${chapterId}`;
}

export function computeBeatInputHash(idea: string, lockedCharacterIds: string[]): string {
  const normalizedIdea = idea.normalize("NFC").trim().replace(/\s+/g, " ");
  const sortedIds = [...lockedCharacterIds].map((s) => s.trim()).filter(Boolean).sort();
  const raw = `${normalizedIdea}\u0000${sortedIds.join(",")}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a_${(h >>> 0).toString(16).padStart(8, "0")}_${raw.length}`;
}

export function loadBeatDraft(
  storage: Pick<Storage, "getItem"> | null | undefined,
  userId: string,
  projectId: string,
  chapterId: string
): BeatDraftRecord | null {
  if (!storage || !userId || !projectId || !chapterId) return null;
  try {
    const raw = storage.getItem(buildBeatDraftKey(userId, projectId, chapterId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BeatDraftRecord>;
    if (
      parsed.version !== 1 ||
      parsed.userId !== userId ||
      parsed.projectId !== projectId ||
      parsed.chapterId !== chapterId ||
      !parsed.sheet ||
      typeof parsed.inputHash !== "string"
    ) {
      return null;
    }
    return parsed as BeatDraftRecord;
  } catch {
    return null;
  }
}

export function saveBeatDraft(
  storage: Pick<Storage, "setItem"> | null | undefined,
  record: BeatDraftRecord
): void {
  if (!storage || !record.userId || !record.projectId || !record.chapterId) return;
  try {
    storage.setItem(
      buildBeatDraftKey(record.userId, record.projectId, record.chapterId),
      JSON.stringify(record)
    );
  } catch {
    // ignore quota errors
  }
}

export function clearBeatDraft(
  storage: Pick<Storage, "removeItem"> | null | undefined,
  userId: string,
  projectId: string,
  chapterId: string
): void {
  if (!storage || !userId || !projectId || !chapterId) return;
  try {
    storage.removeItem(buildBeatDraftKey(userId, projectId, chapterId));
  } catch {
    // ignore
  }
}

/**
 * Khi đầu vào (ý tưởng hoặc nhân vật khóa) thay đổi so với dàn ý đã lưu,
 * tuyệt đối không mang cờ đã duyệt sang nội dung mới.
 */
export function resolveDraftApprovalState(
  draft: Pick<BeatDraftRecord, "inputHash" | "approved"> | null,
  currentInputHash: string
): { stale: boolean; approved: boolean } {
  if (!draft) return { stale: false, approved: false };
  const stale = draft.inputHash !== currentInputHash;
  return { stale, approved: stale ? false : Boolean(draft.approved) };
}
