interface Bucket {
  timestamps: number[];
}

// ═══ [V18-GĐ1] Lưu bucket trên globalThis + giới hạn tối đa 20.000 khóa chống phình RAM khi bị spam ═══
const gRateLimit = globalThis as unknown as {
  __luminaRateBuckets?: Map<string, Bucket>;
  __luminaRateLastPrune?: number;
};
const buckets: Map<string, Bucket> =
  gRateLimit.__luminaRateBuckets ?? (gRateLimit.__luminaRateBuckets = new Map());
const MAX_BUCKETS = 20_000;
let lastPrune = gRateLimit.__luminaRateLastPrune ?? Date.now();

/**
 * Trích xuất IP thật của người dùng ưu tiên Cloudflare Tunnel (`cf-connecting-ip`)
 * để tránh việc mọi traffic qua cloudflared bị gom chung 1 IP 127.0.0.1.
 */
export function getClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (fwd) return fwd;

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

  if (now - lastPrune > 5 * 60_000 || buckets.size > MAX_BUCKETS) {
    lastPrune = now;
    gRateLimit.__luminaRateLastPrune = now;
    for (const [k, b] of buckets.entries()) {
      if (b.timestamps.length === 0 || now - b.timestamps[b.timestamps.length - 1] > 10 * 60_000) {
        buckets.delete(k);
      }
    }
    // Cắt bớt các khóa cũ nhất nếu vẫn vượt ngưỡng MAX_BUCKETS
    if (buckets.size > MAX_BUCKETS) {
      const over = buckets.size - Math.floor(MAX_BUCKETS * 0.85);
      let removed = 0;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        if (++removed >= over) break;
      }
    }
  }

  const bucket = buckets.get(key) || { timestamps: [] };
  const cutoff = now - windowMs;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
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
