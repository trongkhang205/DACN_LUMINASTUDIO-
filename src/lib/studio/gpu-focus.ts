import crypto from "crypto";

export interface GpuFocusLease {
  leaseId: string;
  userId: string;
  username: string;
  label: string;
  acquiredAt: number;
  expiresAt: number;
}

export interface GpuFocusStatus {
  active: boolean;
  lease: GpuFocusLease | null;
  remainingSec: number;
}

const DEFAULT_TTL_MS = 120_000; // Tự động nhả sau 120 giây nếu client mất kết nối -> chống deadlock 100%

const g = globalThis as typeof globalThis & {
  __luminaGpuFocusLease?: GpuFocusLease | null;
};

function pruneExpiredLease(): GpuFocusLease | null {
  const cur = g.__luminaGpuFocusLease || null;
  if (!cur) return null;
  if (Date.now() >= cur.expiresAt) {
    g.__luminaGpuFocusLease = null;
    return null;
  }
  return cur;
}

export function getGpuFocusStatus(): GpuFocusStatus {
  const cur = pruneExpiredLease();
  if (!cur) {
    return { active: false, lease: null, remainingSec: 0 };
  }
  return {
    active: true,
    lease: cur,
    remainingSec: Math.max(0, Math.ceil((cur.expiresAt - Date.now()) / 1000)),
  };
}

export function isGpuFocusActive(): boolean {
  return pruneExpiredLease() !== null;
}

export function acquireGpuFocus(params: {
  userId: string;
  username?: string;
  label?: string;
  ttlMs?: number;
  forceAdmin?: boolean;
}): { ok: boolean; status: GpuFocusStatus; message: string } {
  const cur = pruneExpiredLease();
  const ttl = Math.max(20_000, Math.min(300_000, params.ttlMs || DEFAULT_TTL_MS));
  const now = Date.now();

  if (cur && cur.userId !== params.userId && !params.forceAdmin) {
    return {
      ok: false,
      status: getGpuFocusStatus(),
      message: `GPU đang ở Chế độ Tập trung cho phiên "${cur.label}" (${cur.username}), còn tối đa ${Math.ceil(
        (cur.expiresAt - now) / 1000
      )}s.`,
    };
  }

  const lease: GpuFocusLease = {
    leaseId: cur && cur.userId === params.userId ? cur.leaseId : crypto.randomUUID(),
    userId: params.userId,
    username: params.username || "Creator",
    label: (params.label || "Sáng tác 1-Prompt Tập trung").slice(0, 120),
    acquiredAt: cur && cur.userId === params.userId ? cur.acquiredAt : now,
    expiresAt: now + ttl,
  };
  g.__luminaGpuFocusLease = lease;

  return {
    ok: true,
    status: getGpuFocusStatus(),
    message: `Đã bật Chế độ Tập trung GPU (tạm ngưng tác vụ GPU nền, tự động nhả sau ${Math.round(ttl / 1000)}s nếu ngừng thao tác).`,
  };
}

export function renewGpuFocus(params: {
  userId: string;
  ttlMs?: number;
}): { ok: boolean; status: GpuFocusStatus } {
  const cur = pruneExpiredLease();
  if (!cur || cur.userId !== params.userId) {
    return { ok: false, status: getGpuFocusStatus() };
  }
  const ttl = Math.max(20_000, Math.min(300_000, params.ttlMs || DEFAULT_TTL_MS));
  cur.expiresAt = Date.now() + ttl;
  return { ok: true, status: getGpuFocusStatus() };
}

export function releaseGpuFocus(params: {
  userId: string;
  forceAdmin?: boolean;
}): { ok: boolean; status: GpuFocusStatus; message: string } {
  const cur = pruneExpiredLease();
  if (!cur) {
    return {
      ok: true,
      status: getGpuFocusStatus(),
      message: "GPU đang ở trạng thái chia sẻ bình thường.",
    };
  }
  if (cur.userId !== params.userId && !params.forceAdmin) {
    return {
      ok: false,
      status: getGpuFocusStatus(),
      message: "Chỉ chủ phiên sáng tác hoặc Admin mới có thể nhả Chế độ Tập trung này.",
    };
  }
  g.__luminaGpuFocusLease = null;
  return {
    ok: true,
    status: getGpuFocusStatus(),
    message: "Đã tắt Chế độ Tập trung GPU — các tác vụ nền trở lại bình thường.",
  };
}

/**
 * Xả VRAM nhàn rỗi của ai-service (:8001) (CTD/RT-DETR/LaMa ONNX) để gom toàn bộ 8GB VRAM RTX 4060 cho phiên vẽ.
 */
export async function releaseBackgroundMangaVram(): Promise<boolean> {
  const aiServiceUrl = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
    .replace("://localhost", "://127.0.0.1")
    .replace(/\/+$/, "");
  const headers: Record<string, string> = process.env.AI_SERVICE_SECRET
    ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
    : {};
  try {
    const res = await fetch(`${aiServiceUrl}/api/v1/release-gpu`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
