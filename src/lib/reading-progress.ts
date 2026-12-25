export interface ReadingProgressSnapshot {
  novelId: string;
  chapterId: string;
  position: number; // 0..1
  anchor?: string | null;
  audioMs: number;
  contentVersion: number;
  progressVersion: number;
  voiceId?: string | null;
  updatedAt: string;
}

export function clampProgressPosition(pos: number): number {
  if (!Number.isFinite(pos)) return 0;
  return Math.max(0, Math.min(1, Math.round(pos * 10000) / 10000));
}

export function buildLocalProgressKey(userId: string, novelId: string, chapterId: string): string {
  const safeUser = (userId || "").trim();
  if (!safeUser) throw new Error("userId is required for local reading progress");
  return `lumina_reading_progress_v1:${safeUser}:${novelId}:${chapterId}`;
}

export function saveOfflineProgress(
  storage: Pick<Storage, "setItem"> | null | undefined,
  userId: string,
  snapshot: ReadingProgressSnapshot
): void {
  if (!storage || !userId || !snapshot.novelId || !snapshot.chapterId) return;
  try {
    storage.setItem(
      buildLocalProgressKey(userId, snapshot.novelId, snapshot.chapterId),
      JSON.stringify({
        ...snapshot,
        position: clampProgressPosition(snapshot.position),
        audioMs: Math.max(0, Math.floor(snapshot.audioMs || 0)),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadOfflineProgress(
  storage: Pick<Storage, "getItem"> | null | undefined,
  userId: string,
  novelId: string,
  chapterId: string
): ReadingProgressSnapshot | null {
  if (!storage || !userId || !novelId || !chapterId) return null;
  try {
    const raw = storage.getItem(buildLocalProgressKey(userId, novelId, chapterId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReadingProgressSnapshot>;
    if (
      parsed.novelId !== novelId ||
      parsed.chapterId !== chapterId ||
      typeof parsed.position !== "number"
    ) {
      return null;
    }
    return {
      novelId,
      chapterId,
      position: clampProgressPosition(parsed.position),
      anchor: typeof parsed.anchor === "string" ? parsed.anchor : null,
      audioMs: Math.max(0, Math.floor(parsed.audioMs || 0)),
      contentVersion: Math.max(0, Math.floor(parsed.contentVersion || 0)),
      progressVersion: Math.max(0, Math.floor(parsed.progressVersion || 0)),
      voiceId: typeof parsed.voiceId === "string" ? parsed.voiceId : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearOfflineProgress(
  storage: Pick<Storage, "removeItem"> | null | undefined,
  userId: string,
  novelId: string,
  chapterId: string
): void {
  if (!storage || !userId || !novelId || !chapterId) return;
  try {
    storage.removeItem(buildLocalProgressKey(userId, novelId, chapterId));
  } catch {
    // ignore
  }
}

export interface RestoreDecision {
  anchor: string | null;
  position: number;
  audioMs: number;
  source: "server" | "local" | "none";
}

export type RestoreNoticeReason = "source_changed" | "anchor_missing" | null;

export interface DetailedRestoreDecision extends RestoreDecision {
  anchorId: string | null;
  anchorOffset: number;
  noticeReason: RestoreNoticeReason;
}

function stableShortHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/**
 * Tạo khóa neo trang Manga bền vững theo định danh/URL gốc của trang ảnh (không phụ thuộc chỉ số trang i),
 * giúp giữ đúng trang đang đọc kể cả khi tác giả/nguồn chèn thêm trang mới vào đầu chương hoặc một ảnh khác bị lỗi tải.
 */
export function buildStableMangaPageAnchorId(
  rawUrlOrId: string | null | undefined,
  fallbackIndex = 0
): string {
  let raw = (rawUrlOrId || "").trim();
  if (!raw) return `img:idx-${Math.max(0, Math.floor(fallbackIndex))}`;

  if (raw.includes("/api/proxy?")) {
    try {
      const parsedProxy = new URL(raw, "http://127.0.0.1");
      const inner = parsedProxy.searchParams.get("url");
      if (inner) raw = inner.trim();
    } catch {
      // keep raw
    }
  }

  let normalized = raw;
  try {
    if (/^https?:\/\//i.test(raw)) {
      const u = new URL(raw);
      u.searchParams.delete("retry");
      u.searchParams.delete("t");
      const qs = u.searchParams.toString();
      normalized = `${u.pathname}${qs ? `?${qs}` : ""}`;
    } else {
      normalized = raw.split("#")[0].replace(/([?&])(retry|t)=[^&]*/g, "").replace(/[?&]$/, "");
    }
  } catch {
    normalized = raw;
  }

  const compactSlug = normalized
    .replace(/^\/?(?:api\/)?uploads\//i, "")
    .replace(/[^A-Za-z0-9._/-]/g, "_");
  const tail = compactSlug.slice(-64);
  return `img:${tail}:${stableShortHash(normalized)}`;
}

export function formatProgressAnchor(anchorId: string, offsetRatio = 0): string {
  const cleanId = (anchorId || "").trim().slice(0, 180);
  if (!cleanId) return "";
  const clamped = clampProgressPosition(offsetRatio);
  if (clamped <= 0) return cleanId;
  return `${cleanId}@${clamped.toFixed(4)}`;
}

export function parseProgressAnchor(
  rawAnchor: string | null | undefined
): { anchorId: string | null; offsetRatio: number } {
  const trimmed = (rawAnchor || "").trim();
  if (!trimmed) return { anchorId: null, offsetRatio: 0 };
  const atIdx = trimmed.lastIndexOf("@");
  if (atIdx > 0) {
    const suffix = trimmed.slice(atIdx + 1);
    if (/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(suffix)) {
      return {
        anchorId: trimmed.slice(0, atIdx),
        offsetRatio: clampProgressPosition(Number(suffix)),
      };
    }
  }
  return { anchorId: trimmed, offsetRatio: 0 };
}

function chooseLatestProgressSnapshot(
  server?: ReadingProgressSnapshot | null,
  local?: ReadingProgressSnapshot | null
): { chosen: ReadingProgressSnapshot; source: "server" | "local" } | null {
  if (!server && !local) return null;
  if (server && local) {
    if (local.progressVersion > server.progressVersion) {
      return { chosen: local, source: "local" };
    }
    if (server.progressVersion > local.progressVersion) {
      return { chosen: server, source: "server" };
    }
    const localTs = Date.parse(local.updatedAt) || 0;
    const serverTs = Date.parse(server.updatedAt) || 0;
    if (localTs > serverTs) {
      return { chosen: local, source: "local" };
    }
    return { chosen: server, source: "server" };
  }
  if (server) return { chosen: server, source: "server" };
  return { chosen: local!, source: "local" };
}

export function resolveRestoreTargetWithNotice(params: {
  server?: ReadingProgressSnapshot | null;
  local?: ReadingProgressSnapshot | null;
  currentContentVersion: number;
  validAnchors?: ReadonlySet<string> | string[];
  currentVoiceId?: string | null;
}): DetailedRestoreDecision {
  const { server, local, currentContentVersion, validAnchors, currentVoiceId } = params;
  const picked = chooseLatestProgressSnapshot(server, local);
  if (!picked) {
    return {
      anchor: null,
      anchorId: null,
      anchorOffset: 0,
      position: 0,
      audioMs: 0,
      source: "none",
      noticeReason: null,
    };
  }

  const { chosen, source } = picked;
  const parsed = parseProgressAnchor(chosen.anchor);
  const anchorSet = validAnchors
    ? validAnchors instanceof Set
      ? validAnchors
      : new Set(validAnchors)
    : null;

  const anchorValid = Boolean(
    chosen.anchor &&
      parsed.anchorId &&
      (!anchorSet || anchorSet.has(chosen.anchor) || anchorSet.has(parsed.anchorId))
  );
  const sameContent = chosen.contentVersion === currentContentVersion;
  const sameVoice = !chosen.voiceId || !currentVoiceId || chosen.voiceId === currentVoiceId;
  const hasMeaningfulProgress = Boolean(chosen.anchor || chosen.position > 0.02 || chosen.audioMs > 0);

  let noticeReason: RestoreNoticeReason = null;
  if (hasMeaningfulProgress) {
    if (!sameContent) {
      noticeReason = "source_changed";
    } else if (chosen.anchor && anchorSet && !anchorValid) {
      noticeReason = "anchor_missing";
    }
  }

  return {
    anchor: anchorValid ? chosen.anchor || null : null,
    anchorId: anchorValid ? parsed.anchorId : null,
    anchorOffset: anchorValid ? parsed.offsetRatio : 0,
    position: clampProgressPosition(chosen.position),
    audioMs: sameContent && sameVoice ? Math.max(0, Math.floor(chosen.audioMs || 0)) : 0,
    source,
    noticeReason,
  };
}

/**
 * Quyết định điểm khôi phục đọc & nghe (giữ nguyên cấu trúc trả về tương thích 100% V39):
 * - Khi nguồn đổi (contentVersion khác), ưu tiên anchor nếu còn hợp lệ trong validAnchors, nếu không thì dùng tỷ lệ scroll.
 * - Chỉ tua audio khi đúng bản nội dung (contentVersion khớp) và đúng giọng (voiceId khớp).
 */
export function resolveRestoreTarget(params: {
  server?: ReadingProgressSnapshot | null;
  local?: ReadingProgressSnapshot | null;
  currentContentVersion: number;
  validAnchors?: ReadonlySet<string> | string[];
  currentVoiceId?: string | null;
}): RestoreDecision {
  const detailed = resolveRestoreTargetWithNotice(params);
  return {
    anchor: detailed.anchor,
    position: detailed.position,
    audioMs: detailed.audioMs,
    source: detailed.source,
  };
}

/**
 * Chặn tab cũ không tương tác ghi đè tiến độ mới hơn từ thiết bị thứ hai khi nhận HTTP 409 hoặc đóng tab.
 */
export function canTabAdvanceAfterConflict(params: {
  lastUserInteractionMs: number;
  serverLatestUpdatedAt?: string | Date | null;
}): boolean {
  const { lastUserInteractionMs, serverLatestUpdatedAt } = params;
  if (!Number.isFinite(lastUserInteractionMs) || lastUserInteractionMs <= 0) return false;
  if (!serverLatestUpdatedAt) return true;
  const serverMs =
    serverLatestUpdatedAt instanceof Date
      ? serverLatestUpdatedAt.getTime()
      : Date.parse(serverLatestUpdatedAt);
  if (!Number.isFinite(serverMs) || serverMs <= 0) return true;
  return lastUserInteractionMs > serverMs;
}

export function shouldFlushProgress(
  lastSentAtMs: number,
  nowMs: number,
  minIntervalMs = 10_000,
  force = false
): boolean {
  if (force) return true;
  return nowMs - lastSentAtMs >= minIntervalMs;
}
