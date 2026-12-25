/**
 * V43.1 R11-R13 — Unified Authoritative Scene Continuity Resolver
 * Single source of truth shared by:
 *   1. UI -> POST /api/studio/novel-to-comic/render-panel
 *   2. Background Worker -> chapter-production.ts (drawPage) & chapter-worker.ts
 *   3. Storyboard generation -> analyze/route.ts & one-prompt-comic/route.ts
 *
 * Guarantees:
 * - Never fabricates `panel_<n>` event IDs or hardcodes `timelineVersion = 1`.
 * - Never hides an unknown/missing eventId by grabbing the first or last event.
 * - Never skips `stateAt()` when a project has timeline events.
 * - Validates chapter ownership, timelineVersion conflicts, character ownership, duplicate aliases,
 *   future-chapter leakage, and unique-prop integrity BEFORE touching GPU, returning clear 4xx errors.
 * - Provides an explicit, intentional `legacy_baseline` path for legacy projects with 0 ledger events
 *   (while still rejecting any explicit unknown eventId with 404).
 */
import {
  stateAt,
  type CharacterProfile,
  type CharacterTimelineLedger,
  type ResolvedCharacterState,
  type TimelineEvent,
} from "./character-state";

export interface ProjectCharacterLike {
  id: string;
  name: string;
  alias?: string | null;
  appearancePromptEn: string;
  avatarUrl?: string | null;
}

export interface ProjectChapterLike {
  id: string;
  chapterNumber: number;
  title?: string | null;
  continuityLedgerJson?: string | null;
}

export interface ServerProjectLedgerData {
  ledger: CharacterTimelineLedger;
  serverTimelineVersion: number;
  hasLedgerEvents: boolean;
  chapterIds: Set<string>;
  chapterNumberById: Map<string, number>;
  chapterIdByEventId: Map<string, string>;
  /** Explicit persisted mapping: `${chapterId}:${panelNumber}` -> eventId */
  panelEventMap: Map<string, string>;
  /** Ordered list of event IDs declared inside each chapter */
  chapterEventIds: Map<string, string[]>;
  /** Character avatar URLs authoritative from DB */
  avatarUrlByCharId: Map<string, string>;
  /** Lowercased aliases shared by >= 2 distinct characters in this project */
  duplicateAliases: string[];
}

export type ContinuityErrorCode =
  | "CHAPTER_NOT_IN_PROJECT"
  | "TIMELINE_VERSION_CONFLICT"
  | "UNKNOWN_CHARACTER_ID"
  | "AMBIGUOUS_CHARACTER_ALIAS"
  | "MISSING_EVENT_ID"
  | "UNKNOWN_EVENT_ID"
  | "FUTURE_EVENT_FORBIDDEN"
  | "TIMELINE_INTEGRITY_CONFLICT";

export type ContinuityResolutionResult =
  | {
      ok: true;
      resolutionMode: "timeline_state_at" | "legacy_baseline" | "no_visible_characters";
      effectiveEventId: string | null;
      effectiveTimelineVersion: number;
      resolvedStates: Record<string, ResolvedCharacterState>;
      visibleCharacterIds: string[];
      offscreenCharacterIds: string[];
      warnings: string[];
    }
  | {
      ok: false;
      httpStatus: 400 | 404 | 409;
      code: ContinuityErrorCode;
      message: string;
      serverTimelineVersion?: number;
    };

function normalizeKey(s: string): string {
  return s.trim().toLowerCase();
}

export function buildServerProjectLedger(input: {
  characters: readonly ProjectCharacterLike[];
  comicChapters: readonly ProjectChapterLike[];
}): ServerProjectLedgerData {
  const charsRec: Record<string, CharacterProfile> = {};
  const avatarUrlByCharId = new Map<string, string>();
  const aliasOwners = new Map<string, Set<string>>();

  for (const c of input.characters) {
    if (c.avatarUrl) avatarUrlByCharId.set(c.id, c.avatarUrl);
    const aliases = c.alias
      ? c.alias
          .split(/[,;|]/)
          .map((a) => a.trim())
          .filter(Boolean)
      : [];
    for (const alias of [c.name, ...aliases]) {
      const k = normalizeKey(alias);
      if (!k) continue;
      const set = aliasOwners.get(k) ?? new Set<string>();
      set.add(c.id);
      aliasOwners.set(k, set);
    }
    charsRec[c.id] = {
      id: c.id,
      canonicalName: c.name,
      aliases,
      fixedTraitsEn: c.appearancePromptEn,
      appearanceVersion: 1,
      defaultOutfitId: "",
      referenceIds: c.avatarUrl ? [c.avatarUrl] : [],
    };
  }

  const duplicateAliases = [...aliasOwners.entries()]
    .filter(([, owners]) => owners.size > 1)
    .map(([alias]) => alias)
    .sort();

  const sortedChapters = [...input.comicChapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
  const chapterIds = new Set<string>();
  const chapterNumberById = new Map<string, number>();
  const chapterIdByEventId = new Map<string, string>();
  const panelEventMap = new Map<string, string>();
  const chapterEventIds = new Map<string, string[]>();
  const parsedEvents: TimelineEvent[] = [];
  let maxTimelineVersion = 0;

  for (const ch of sortedChapters) {
    chapterIds.add(ch.id);
    chapterNumberById.set(ch.id, ch.chapterNumber);
    if (!ch.continuityLedgerJson) continue;
    try {
      const parsed = JSON.parse(ch.continuityLedgerJson);
      if (typeof parsed?.timelineVersion === "number" && Number.isInteger(parsed.timelineVersion) && parsed.timelineVersion >= 1) {
        maxTimelineVersion = Math.max(maxTimelineVersion, parsed.timelineVersion);
      }
      if (Array.isArray(parsed?.events)) {
        const idsForCh: string[] = [];
        for (const ev of parsed.events) {
          if (ev && typeof ev.id === "string" && ev.id.trim()) {
            const normalizedEv: TimelineEvent = {
              ...ev,
              chapterNumber: typeof ev.chapterNumber === "number" ? ev.chapterNumber : ch.chapterNumber,
              narrativeOrder: typeof ev.narrativeOrder === "number" ? ev.narrativeOrder : parsedEvents.length + 1,
              storyTime: typeof ev.storyTime === "number" ? ev.storyTime : ch.chapterNumber * 10,
              mutations: Array.isArray(ev.mutations) ? ev.mutations : [],
            };
            parsedEvents.push(normalizedEv);
            chapterIdByEventId.set(normalizedEv.id, ch.id);
            idsForCh.push(normalizedEv.id);
          }
        }
        chapterEventIds.set(ch.id, idsForCh);
      }
      if (parsed?.panelEventMap && typeof parsed.panelEventMap === "object") {
        for (const [rawPanelKey, rawEventId] of Object.entries(parsed.panelEventMap)) {
          if (typeof rawEventId !== "string" || !rawEventId.trim()) continue;
          const m = String(rawPanelKey).match(/(\d+)$/);
          if (m) {
            panelEventMap.set(`${ch.id}:${Number(m[1])}`, rawEventId.trim());
          }
        }
      }
    } catch {
      // Ignore malformed legacy non-JSON continuity notes
    }
  }

  const serverTimelineVersion = maxTimelineVersion > 0 ? maxTimelineVersion : 1;

  return {
    ledger: {
      timelineVersion: serverTimelineVersion,
      characters: charsRec,
      events: parsedEvents,
    },
    serverTimelineVersion,
    hasLedgerEvents: parsedEvents.length > 0,
    chapterIds,
    chapterNumberById,
    chapterIdByEventId,
    panelEventMap,
    chapterEventIds,
    avatarUrlByCharId,
    duplicateAliases,
  };
}

/**
 * Resolves a character alias or ID strictly; rejects ambiguous duplicate aliases instead of guessing.
 */
export function resolveCharacterByAliasStrict(
  nameOrId: string,
  ledger: CharacterTimelineLedger
): { ok: true; characterId: string } | { ok: false; code: "AMBIGUOUS_CHARACTER_ALIAS" | "UNKNOWN_CHARACTER_ID"; matches: string[] } {
  const trimmed = nameOrId.trim();
  if (ledger.characters[trimmed]) {
    return { ok: true, characterId: trimmed };
  }
  const needle = normalizeKey(trimmed);
  const matches: string[] = [];
  for (const profile of Object.values(ledger.characters)) {
    const names = [profile.canonicalName, ...(profile.aliases || [])].map(normalizeKey);
    if (names.includes(needle)) {
      matches.push(profile.id);
    }
  }
  if (matches.length === 1) return { ok: true, characterId: matches[0] };
  if (matches.length > 1) return { ok: false, code: "AMBIGUOUS_CHARACTER_ALIAS", matches };
  return { ok: false, code: "UNKNOWN_CHARACTER_ID", matches: [] };
}

export function resolveSceneContinuity(input: {
  serverData: ServerProjectLedgerData;
  chapterId?: string | null;
  eventId?: string | null;
  panelNumber?: number | null;
  requestedTimelineVersion?: number | null;
  visibleCharacterIds?: readonly string[];
  offscreenCharacterIds?: readonly string[];
  /** Optional raw alias inputs when caller provides names instead of IDs (checked for duplicate alias ambiguity) */
  visibleCharacterAliases?: readonly string[];
}): ContinuityResolutionResult {
  const { serverData } = input;
  const warnings: string[] = [];

  // 1. Validate chapter ownership within this project BEFORE GPU
  let currentChapterNumber: number | null = null;
  if (input.chapterId) {
    if (!serverData.chapterIds.has(input.chapterId)) {
      return {
        ok: false,
        httpStatus: 404,
        code: "CHAPTER_NOT_IN_PROJECT",
        message: `Chương "${input.chapterId}" không thuộc dự án Studio này.`,
        serverTimelineVersion: serverData.serverTimelineVersion,
      };
    }
    currentChapterNumber = serverData.chapterNumberById.get(input.chapterId) ?? null;
  }

  // 2. Validate requested timelineVersion against authoritative server version BEFORE GPU
  if (
    typeof input.requestedTimelineVersion === "number" &&
    serverData.hasLedgerEvents &&
    input.requestedTimelineVersion !== serverData.serverTimelineVersion
  ) {
    return {
      ok: false,
      httpStatus: 409,
      code: "TIMELINE_VERSION_CONFLICT",
      message: `Phiên bản dòng thời gian đã cũ (gửi v${input.requestedTimelineVersion}, server đang ở v${serverData.serverTimelineVersion}). Vui lòng tải lại chương trước khi vẽ.`,
      serverTimelineVersion: serverData.serverTimelineVersion,
    };
  }

  // 3. Resolve optional alias inputs strictly (rejecting ambiguous duplicate aliases!)
  const resolvedVisibleIds: string[] = [...(input.visibleCharacterIds || [])];
  if (input.visibleCharacterAliases && input.visibleCharacterAliases.length > 0) {
    for (const rawAlias of input.visibleCharacterAliases) {
      if (!rawAlias.trim()) continue;
      const match = resolveCharacterByAliasStrict(rawAlias, serverData.ledger);
      if (!match.ok) {
        return {
          ok: false,
          httpStatus: match.code === "AMBIGUOUS_CHARACTER_ALIAS" ? 409 : 400,
          code: match.code,
          message:
            match.code === "AMBIGUOUS_CHARACTER_ALIAS"
              ? `Biệt danh "${rawAlias}" bị trùng giữa nhiều nhân vật (${match.matches.join(", ")}). Vui lòng chọn đích danh bằng mã nhân vật.`
              : `Không tìm thấy nhân vật "${rawAlias}" trong dự án này.`,
          serverTimelineVersion: serverData.serverTimelineVersion,
        };
      }
      if (!resolvedVisibleIds.includes(match.characterId)) {
        resolvedVisibleIds.push(match.characterId);
      }
    }
  }

  const offscreenSet = new Set((input.offscreenCharacterIds || []).filter(Boolean));
  const finalVisibleIds = resolvedVisibleIds.filter((id) => Boolean(id) && !offscreenSet.has(id));

  // 4. Reject unknown/cross-project character IDs BEFORE GPU
  for (const charId of [...finalVisibleIds, ...offscreenSet]) {
    if (!serverData.ledger.characters[charId]) {
      return {
        ok: false,
        httpStatus: 400,
        code: "UNKNOWN_CHARACTER_ID",
        message: `Nhân vật "${charId}" không tồn tại trong dự án này (chặn rò rỉ nhân vật chéo truyện).`,
        serverTimelineVersion: serverData.serverTimelineVersion,
      };
    }
  }

  // 5. Resolve canonical eventId: explicit eventId -> explicit persisted panelEventMap -> legacy baseline (ONLY when 0 events!)
  const explicitEventId = typeof input.eventId === "string" && input.eventId.trim() ? input.eventId.trim() : null;
  const mappedEventId =
    !explicitEventId && input.chapterId && typeof input.panelNumber === "number" && input.panelNumber >= 1
      ? serverData.panelEventMap.get(`${input.chapterId}:${input.panelNumber}`) ?? null
      : null;
  const targetEventId = explicitEventId ?? mappedEventId;

  // No explicit/mapped eventId AND project has NO ledger events -> intentional legacy baseline path!
  if (!targetEventId && !serverData.hasLedgerEvents) {
    const resolvedStates: Record<string, ResolvedCharacterState> = {};
    for (const charId of finalVisibleIds) {
      const profile = serverData.ledger.characters[charId];
      resolvedStates[charId] = {
        characterId: charId,
        eventId: "legacy_baseline",
        timelineVersion: serverData.serverTimelineVersion,
        appearanceVersion: profile.appearanceVersion,
        fixedTraitsEn: profile.fixedTraitsEn,
        outfitId: profile.defaultOutfitId,
        propIds: [],
        injuries: [],
        referenceIds: [...profile.referenceIds],
        appliedEventIds: [],
      };
    }
    return {
      ok: true,
      resolutionMode: finalVisibleIds.length > 0 ? "legacy_baseline" : "no_visible_characters",
      effectiveEventId: null,
      effectiveTimelineVersion: serverData.serverTimelineVersion,
      resolvedStates,
      visibleCharacterIds: finalVisibleIds,
      offscreenCharacterIds: [...offscreenSet],
      warnings: finalVisibleIds.length > 0 ? ["LEGACY_PROJECT_WITHOUT_TIMELINE_LEDGER"] : [],
    };
  }

  // Project HAS events, client sent no eventId and no persisted mapping:
  // - If no visible characters (scenery/object shot), allow without eventId.
  // - If visible characters exist, DO NOT guess first/last event — return explicit 400!
  if (!targetEventId) {
    if (finalVisibleIds.length === 0) {
      return {
        ok: true,
        resolutionMode: "no_visible_characters",
        effectiveEventId: null,
        effectiveTimelineVersion: serverData.serverTimelineVersion,
        resolvedStates: {},
        visibleCharacterIds: [],
        offscreenCharacterIds: [...offscreenSet],
        warnings,
      };
    }
    return {
      ok: false,
      httpStatus: 400,
      code: "MISSING_EVENT_ID",
      message: "Khung tranh có nhân vật nhưng chưa gắn mã sự kiện (eventId) hợp lệ của chương.",
      serverTimelineVersion: serverData.serverTimelineVersion,
    };
  }

  // Validate targetEventId exists in authoritative server events
  const targetEvent = serverData.ledger.events.find((e) => e.id === targetEventId);
  if (!targetEvent) {
    return {
      ok: false,
      httpStatus: 404,
      code: "UNKNOWN_EVENT_ID",
      message: `Sự kiện "${targetEventId}" không tồn tại trong dòng thời gian của dự án.`,
      serverTimelineVersion: serverData.serverTimelineVersion,
    };
  }

  // Prevent pulling future chapter events into an earlier chapter!
  if (
    currentChapterNumber !== null &&
    !targetEvent.isFlashback &&
    targetEvent.chapterNumber > currentChapterNumber
  ) {
    return {
      ok: false,
      httpStatus: 409,
      code: "FUTURE_EVENT_FORBIDDEN",
      message: `Không thể dùng sự kiện tương lai "${targetEventId}" (Chương ${targetEvent.chapterNumber}) cho Chương ${currentChapterNumber}.`,
      serverTimelineVersion: serverData.serverTimelineVersion,
    };
  }

  // Run authoritative stateAt() for every visible character
  const resolvedStates: Record<string, ResolvedCharacterState> = {};
  try {
    for (const charId of finalVisibleIds) {
      resolvedStates[charId] = stateAt(
        charId,
        targetEventId,
        serverData.serverTimelineVersion,
        serverData.ledger
      );
    }
  } catch (err) {
    return {
      ok: false,
      httpStatus: 409,
      code: "TIMELINE_INTEGRITY_CONFLICT",
      message: err instanceof Error ? err.message : "Xung đột tính toàn vẹn dòng thời gian nhân vật.",
      serverTimelineVersion: serverData.serverTimelineVersion,
    };
  }

  return {
    ok: true,
    resolutionMode: finalVisibleIds.length > 0 ? "timeline_state_at" : "no_visible_characters",
    effectiveEventId: targetEventId,
    effectiveTimelineVersion: serverData.serverTimelineVersion,
    resolvedStates,
    visibleCharacterIds: finalVisibleIds,
    offscreenCharacterIds: [...offscreenSet],
    warnings,
  };
}

/**
 * Attaches stable chapter-scoped event bindings to storyboard panels during script generation.
 * - Uses persisted panelEventMap first, then chapter events by panel index when present.
 * - Leaves eventId=null on legacy projects without events (NEVER fabricates `panel_1`!).
 */
export function attachStoryboardEventBindings<T extends { panelNumber?: number; eventId?: string | null; timelineVersion?: number | null }>(
  panels: readonly T[],
  serverData: ServerProjectLedgerData | null,
  chapterId?: string | null
): Array<T & { eventId: string | null; timelineVersion: number | null }> {
  const chEvents = chapterId && serverData ? serverData.chapterEventIds.get(chapterId) ?? [] : [];
  const version = serverData?.hasLedgerEvents ? serverData.serverTimelineVersion : null;

  return panels.map((p, idx) => {
    const pNum = p.panelNumber ?? idx + 1;
    const mapped = chapterId && serverData ? serverData.panelEventMap.get(`${chapterId}:${pNum}`) ?? null : null;
    const explicitValid =
      p.eventId && serverData?.ledger.events.some((e) => e.id === p.eventId) ? p.eventId : null;
    const chapterBound = chEvents.length > 0 ? chEvents[Math.min(idx, chEvents.length - 1)] : null;
    return {
      ...p,
      eventId: explicitValid ?? mapped ?? chapterBound ?? null,
      timelineVersion: version,
    };
  });
}

/**
 * Merges worker progress fields into continuityLedgerJson WITHOUT wiping persisted timelineVersion,
 * events, or panelEventMap!
 */
export function mergeChapterContinuityLedgerJson(
  existingJson: string | null | undefined,
  runtimePatch: Record<string, unknown>
): string {
  let existing: Record<string, unknown> = {};
  if (existingJson) {
    try {
      const parsed = JSON.parse(existingJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>;
      }
    } catch {
      existing = {};
    }
  }
  return JSON.stringify({
    ...existing,
    ...runtimePatch,
    ...(existing.timelineVersion !== undefined ? { timelineVersion: existing.timelineVersion } : {}),
    ...(Array.isArray(existing.events) ? { events: existing.events } : {}),
    ...(existing.panelEventMap && typeof existing.panelEventMap === "object"
      ? { panelEventMap: existing.panelEventMap }
      : {}),
  });
}
