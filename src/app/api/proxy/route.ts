import { NextRequest } from "next/server";
import { detectSafeImageExt, isSafeExternalUrl } from "@/lib/url-security";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB cứng chống OOM
const MAX_REDIRECT_HOPS = 2;
// [V18-MobileFix] Nới timeout 10s -> 14s giúp chương 30-40 trang không bị ngắt oan ở các trang cuối qua Tunnel/4G
const FETCH_TIMEOUT_MS = 14_000;

async function safeFetchWithValidatedRedirects(
  startUrl: string,
  headers: Record<string, string>
): Promise<{ response?: Response; blocked?: boolean; status?: number }> {
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const check = await isSafeExternalUrl(currentUrl);
    if (!check.safe) {
      return { blocked: true, status: 403 };
    }

    const res = await fetch(currentUrl, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return { status: 502 };
      try {
        currentUrl = new URL(loc, currentUrl).toString();
      } catch {
        return { blocked: true, status: 403 };
      }
      continue;
    }

    return { response: res };
  }

  return { status: 502 };
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const contentLenHeader = response.headers.get("content-length");
  if (contentLenHeader) {
    const declared = Number(contentLenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    return buf.byteLength <= maxBytes ? buf : null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export async function GET(request: NextRequest) {
  // Rate limit theo IP thật (hỗ trợ Cloudflare cf-connecting-ip) — 300 ảnh/phút đủ đọc lướt 6-8 chap Manga
  const ip = getClientIp(request);
  const rl = checkRateLimit(`proxy:${ip}`, 300, 60_000);
  if (!rl.allowed) {
    return new Response("Too Many Requests", {
      status: 429,
      headers: { "Retry-After": String(rl.retryAfterSec) },
    });
  }

  const { searchParams } = new URL(request.url);
  const imageUrl = searchParams.get("url");
  const rawRef = searchParams.get("ref");

  if (!imageUrl || imageUrl.length > 2048) {
    return new Response("Missing or invalid URL", { status: 400 });
  }

  // Kiểm tra SSRF ngay từ đầu
  const initialCheck = await isSafeExternalUrl(imageUrl);
  if (!initialCheck.safe) {
    console.warn(`[Proxy] SSRF blocked: ${imageUrl} — ${initialCheck.reason}`);
    return new Response("Forbidden", { status: 403 });
  }

  // Lấy Referer gốc từ nguồn truyện (nếu client truyền &ref=...) để vượt hotlink CDN (vd: s53.cc3t.net cần https://truyenqq.com.vn/)
  let sourceReferer: string | null = null;
  if (rawRef && rawRef.length <= 1024) {
    try {
      const parsedRef = new URL(rawRef);
      if (parsedRef.protocol === "http:" || parsedRef.protocol === "https:") {
        sourceReferer = parsedRef.origin + "/";
      }
    } catch {}
  }

  const candidateUrls: string[] = [imageUrl];
  if (imageUrl.includes("mangaqq") || imageUrl.includes("truyenqq")) {
    if (imageUrl.includes("/ebook/")) {
      const fallback = imageUrl.replace(/(img|st|i\d*)\.(mangaqq|truyenqq[a-z]*)\.com/g, "i.hinhhinh.com");
      if (fallback !== imageUrl) candidateUrls.push(fallback);
    } else {
      const fallback = imageUrl.replace(/(img|st|i\d*)\.(mangaqq|truyenqq[a-z]*)\.com/g, "i178.truyenvua.com");
      if (fallback !== imageUrl) candidateUrls.push(fallback);
    }
  }

  const fallbackReferers = [
    "https://truyenqq.com.vn/",
    "https://truyenqqviet.com/",
    "https://www.nettruyenviet.com/",
    "https://www.google.com/",
  ];

  for (const targetUrl of candidateUrls) {
    try {
      let parsedTarget: URL | null = null;
      let originReferer = "https://www.google.com/";
      try {
        parsedTarget = new URL(targetUrl);
        originReferer = parsedTarget.origin + "/";
      } catch {}

      const targetHost = parsedTarget?.hostname.toLowerCase() || "";
      const isMangaDexHost =
        targetHost === "mangadex.org" ||
        targetHost.endsWith(".mangadex.org") ||
        targetHost === "mangadex.network" ||
        targetHost.endsWith(".mangadex.network");
      const isTruyenQqCdn =
        /(^|\.)(cc3t\.net|hinhhinh\.com|truyenvua\.com|mangaqq\.com|truyenqq[a-z]*\.(com|vn|net))$/i.test(targetHost);

      const referersToTry = isMangaDexHost
        ? ["https://mangadex.org/", "https://mangadex.org/#retry"]
        : Array.from(
            new Set([
              ...(sourceReferer ? [sourceReferer] : []),
              ...(isTruyenQqCdn ? ["https://truyenqq.com.vn/", "https://truyenqqviet.com/"] : []),
              originReferer,
              ...fallbackReferers,
            ])
          ).slice(0, 4);

      for (let refIdx = 0; refIdx < referersToTry.length; refIdx++) {
        const currentReferer = referersToTry[refIdx];
        if (isMangaDexHost && refIdx > 0) {
          // Nghỉ 650ms trước lượt thử lại duy nhất cho MangaDex CDN khi gặp 502/429/timeout thoáng qua
          await new Promise((r) => setTimeout(r, 650));
        }
        try {
          // MangaDex CDN (uploads.mangadex.org) bật Bot-Challenge với User-Agent Mozilla/5.0 giả lập,
          // nhưng cho phép 200 OK ngay lập tức với User-Agent ứng dụng chuẩn API v5.
          const reqHeaders: Record<string, string> = isMangaDexHost
            ? {
                "User-Agent": "LuminaStudio/17.0 (https://luminatruyen.click)",
                Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
              }
            : {
                "User-Agent":
                  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
                Referer: currentReferer,
                Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
                "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
              };

          const result = await safeFetchWithValidatedRedirects(targetUrl, reqHeaders);

          if (result.blocked) {
            console.warn(`[Proxy] SSRF redirect blocked for: ${targetUrl}`);
            return new Response("Forbidden", { status: 403 });
          }

          const response = result.response;
          if (!response || !response.ok) continue;

          const rawCt = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
          // [V37-H07/Z2-04] Khi CDN trả 200 HTML chống hotlink (hoặc SVG/XML), tiếp tục thử Referer/mirror kế tiếp thay vì ngắt ngay bằng 415!
          if (rawCt.includes("svg") || rawCt.includes("html") || rawCt.includes("xml") || rawCt.includes("text/")) {
            continue;
          }

          const bytes = await readBoundedBytes(response, MAX_IMAGE_BYTES);
          if (!bytes) {
            return new Response("Image too large (max 8MB)", { status: 413 });
          }

          // [V37-H07] Bắt buộc kiểm tra magic-bytes thật của ảnh raster (chặn tệp giả mạo content-type)
          const buf = Buffer.from(bytes);
          const detectedExt = detectSafeImageExt(buf);
          if (!detectedExt) {
            continue;
          }
          const extToMime: Record<string, string> = {
            jpg: "image/jpeg",
            png: "image/png",
            webp: "image/webp",
            gif: "image/gif",
            avif: "image/avif",
          };
          const contentType = extToMime[detectedExt] || "image/jpeg";

          return new Response(buf, {
            headers: {
              "Content-Type": contentType,
              "Cache-Control": "public, max-age=86400",
              "X-Content-Type-Options": "nosniff",
              "Content-Security-Policy": "default-src 'none'; sandbox",
            },
          });
        } catch {}
      }
    } catch {}
  }

  return new Response("Error loading image", { status: 502 });
}
