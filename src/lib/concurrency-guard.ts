/**
 * Bộ bảo vệ Công Bằng Theo Người Dùng (Per-User Fair Concurrency Guard):
 * - Ngăn 1 người dùng mở nhiều tab spam chiếm toàn bộ GPU RTX 4060 của những người dùng khác.
 * - Tự giải phóng slot nếu yêu cầu bị đứt kết nối bất thường (TTL an toàn 180s).
 */

interface SlotEntry {
  token: symbol;
  acquiredAt: number;
  ttlMs: number;
}

const g = globalThis as unknown as {
  __luminaUserSlots?: Map<string, SlotEntry[]>;
};

const slotStore: Map<string, SlotEntry[]> =
  g.__luminaUserSlots || (g.__luminaUserSlots = new Map<string, SlotEntry[]>());
const MAX_SLOT_KEYS = 10_000;
let lastSlotPruneAt = 0;

function pruneStaleSlots(now: number) {
  if (now - lastSlotPruneAt < 60_000 && slotStore.size <= MAX_SLOT_KEYS) return;
  lastSlotPruneAt = now;
  for (const [k, entries] of slotStore.entries()) {
    const alive = entries.filter((e) => now - e.acquiredAt < e.ttlMs);
    if (alive.length === 0) slotStore.delete(k);
    else if (alive.length !== entries.length) slotStore.set(k, alive);
  }
  if (slotStore.size > MAX_SLOT_KEYS) {
    let over = slotStore.size - Math.floor(MAX_SLOT_KEYS * 0.85);
    for (const k of slotStore.keys()) {
      slotStore.delete(k);
      if (--over <= 0) break;
    }
  }
}

export interface UserSlotResult {
  allowed: boolean;
  activeCount: number;
  maxConcurrent: number;
  release: () => void;
}

export function acquireUserSlot(
  bucket: string,
  userId: string,
  maxConcurrent = 1,
  ttlMs = 180_000
): UserSlotResult {
  const key = `${bucket}:${userId || "anon"}`;
  const now = Date.now();
  pruneStaleSlots(now);

  const existing = (slotStore.get(key) || []).filter(
    (entry) => now - entry.acquiredAt < entry.ttlMs
  );

  if (existing.length >= maxConcurrent) {
    slotStore.set(key, existing);
    return {
      allowed: false,
      activeCount: existing.length,
      maxConcurrent,
      release: () => {},
    };
  }

  const token = Symbol(key);
  const next = [...existing, { token, acquiredAt: now, ttlMs }];
  slotStore.set(key, next);

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    const cur = slotStore.get(key);
    if (!cur) return;
    const filtered = cur.filter((e) => e.token !== token);
    if (filtered.length === 0) {
      slotStore.delete(key);
    } else {
      slotStore.set(key, filtered);
    }
  };

  return {
    allowed: true,
    activeCount: next.length,
    maxConcurrent,
    release,
  };
}

export function getActiveUserSlotCount(bucket: string, userId: string): number {
  const key = `${bucket}:${userId || "anon"}`;
  const now = Date.now();
  const existing = (slotStore.get(key) || []).filter(
    (entry) => now - entry.acquiredAt < entry.ttlMs
  );
  return existing.length;
}
