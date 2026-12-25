import net from "net";

interface Bucket {
  timestamps: number[];
  maxWindowMs: number;
}

// ═══ [V37-H03] Lưu bucket + maxWindowMs riêng từng khóa để bộ dọn rác không bao giờ xóa sớm khóa 15m/60m ═══
const gRateLimit = globalThis as unknown as {
  __luminaRateBuckets?: Map<string, Bucket>;
  __luminaRateLastPrune?: number;
};
const buckets: Map<string, Bucket> =
  gRateLimit.__luminaRateBuckets ?? (gRateLimit.__luminaRateBuckets = new Map());
const MAX_BUCKETS = 20_000;
let lastPrune = gRateLimit.__luminaRateLastPrune ?? Date.now();

function normalizeIpCandidate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim();
  if (!s || s.length > 64) return null;
  // Gỡ ngoặc vuông IPv6 + port nếu có (vd: [2001:db8::1]:443 hoặc 203.0.113.1:54321)
  if (s.startsWith("[")) {
    const endBracket = s.indexOf("]");
    if (endBracket !== -1) s = s.slice(1, endBracket);
  } else if (s.includes(":") && s.includes(".")) {
    // IPv4:port (không phải ::ffff:...)
    const parts = s.split(":");
    if (parts.length === 2 && net.isIPv4(parts[0])) {
      s = parts[0];
    }
  }
  return net.isIP(s) !== 0 ? s : null;
}

/**
 * Trích xuất IP thật của người dùng ưu tiên Cloudflare Tunnel (`cf-connecting-ip`),
 * xác thực chuẩn IPv4/IPv6 để ngăn chuỗi header rác làm nhiễu khóa rate-limit.
 */
export function getClientIp(req: Request): string {
  if (process.env.TRUST_PROXY_HEADERS === "false") {
    return "local";
  }

  const cfIp = normalizeIpCandidate(req.headers.get("cf-connecting-ip"));
  if (cfIp) return cfIp;

  const realIp = normalizeIpCandidate(req.headers.get("x-real-ip"));
  if (realIp) return realIp;

  const fwdRaw = req.headers.get("x-forwarded-for");
  if (fwdRaw) {
    const first = normalizeIpCandidate(fwdRaw.split(",")[0]);
    if (first) return first;
  }

  return "local";
}

/**
 * Sliding-window Rate Limiter chống spam các API AI / Upload / Audio / Proxy / Auth.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number = 60_000
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const now = Date.now();
  const safeWindowMs = Math.max(1_000, windowMs);

  if (now - lastPrune > 5 * 60_000 || buckets.size > MAX_BUCKETS) {
    lastPrune = now;
    gRateLimit.__luminaRateLastPrune = now;
    for (const [k, b] of buckets.entries()) {
      const ttl = Math.max(10 * 60_000, b.maxWindowMs || 0);
      if (b.timestamps.length === 0 || now - b.timestamps[b.timestamps.length - 1] > ttl) {
        buckets.delete(k);
      }
    }
    if (buckets.size > MAX_BUCKETS) {
      const over = buckets.size - Math.floor(MAX_BUCKETS * 0.85);
      let removed = 0;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        if (++removed >= over) break;
      }
    }
  }

  const bucket = buckets.get(key) || { timestamps: [], maxWindowMs: safeWindowMs };
  if (safeWindowMs > bucket.maxWindowMs) {
    bucket.maxWindowMs = safeWindowMs;
  }
  const cutoff = now - safeWindowMs;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + safeWindowMs - now) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, maxRequests - bucket.timestamps.length),
  };
}
