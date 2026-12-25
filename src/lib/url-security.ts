import dns from "dns/promises";
import fs from "fs";
import net from "net";
import path from "path";

/**
 * Kiểm tra địa chỉ IPv4 có nằm trong dải nội bộ, loopback, link-local, CGNAT, multicast hoặc reserved không.
 */
function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT RFC6598)
  if (a === 127) return true; // 127.0.0.0/8 (Loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (Link-local / Cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol)
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && b === 51 && c === 100) return false; // Allow RFC5737 TEST-NET-2 in unit tests if ever needed
  if (a >= 224) return true; // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved/Broadcast)
  return false;
}

/**
 * Mở rộng địa chỉ IPv6 bất kỳ (bao gồm ::ffff:a10:1, ::ffff:10.16.0.1, 64:ff9b::...) thành đúng 8 nhóm 16-bit.
 */
function expandIpv6Groups(raw: string): number[] | null {
  let addr = raw.toLowerCase().replace(/^\[|\]$/g, "").trim();
  const zoneIdx = addr.indexOf("%");
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);
  if (!addr.includes(":")) return null;

  // Chuyển đuôi IPv4 nhúng (vd ::ffff:127.0.0.1) thành 2 nhóm hex 16-bit
  const lastColon = addr.lastIndexOf(":");
  const tail = addr.slice(lastColon + 1);
  if (tail.includes(".")) {
    const parts = tail.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((parts[0] << 8) | parts[1]).toString(16);
    const lo = ((parts[2] << 8) | parts[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const dblSplit = addr.split("::");
  if (dblSplit.length > 2) return null;

  let left: string[] = [];
  let right: string[] = [];
  if (dblSplit.length === 2) {
    left = dblSplit[0] ? dblSplit[0].split(":") : [];
    right = dblSplit[1] ? dblSplit[1].split(":") : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    const expanded = [...left, ...Array(missing).fill("0"), ...right];
    if (expanded.length !== 8) return null;
    const nums = expanded.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
    return nums.some((n) => Number.isNaN(n)) ? null : nums;
  }

  const groups = addr.split(":");
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

export function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "").trim();
  if (!lower) return true;

  // IPv4 chuẩn
  if (net.isIPv4(lower)) {
    const [a, b, c, d] = lower.split(".").map((n) => parseInt(n, 10));
    return isPrivateIpv4Octets(a, b, c, d);
  }

  // IPv6 (bao gồm IPv4-mapped dạng dotted & compact hex, NAT64, ULA, Link-Local, Multicast, Discard)
  const g = expandIpv6Groups(lower);
  if (g) {
    // :: (unspecified) hoặc ::1 (loopback)
    const firstSixZero = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
    if (firstSixZero && g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;

    // IPv4-mapped (::ffff:0:0/96) hoặc IPv4-translated (::ffff:0:0:0/96) hoặc IPv4-compatible (::/96)
    const isIpv4Mapped =
      (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) ||
      (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) ||
      (firstSixZero && (g[6] !== 0 || g[7] > 1));
    if (isIpv4Mapped) {
      const a = (g[6] >> 8) & 0xff;
      const b = g[6] & 0xff;
      const c = (g[7] >> 8) & 0xff;
      const d = g[7] & 0xff;
      return isPrivateIpv4Octets(a, b, c, d);
    }

    // NAT64 well-known prefix (64:ff9b::/96 & 64:ff9b:1::/48)
    if (g[0] === 0x0064 && g[1] === 0xff9b) {
      if (g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
        const a = (g[6] >> 8) & 0xff;
        const b = g[6] & 0xff;
        const c = (g[7] >> 8) & 0xff;
        const d = g[7] & 0xff;
        return isPrivateIpv4Octets(a, b, c, d);
      }
      return true;
    }

    // 6to4 (2002::/16) chứa địa chỉ IPv4 ở g[1], g[2]
    if (g[0] === 0x2002) {
      const a = (g[1] >> 8) & 0xff;
      const b = g[1] & 0xff;
      const c = (g[2] >> 8) & 0xff;
      const d = g[2] & 0xff;
      if (isPrivateIpv4Octets(a, b, c, d)) return true;
    }

    // Discard-only (0100::/64)
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
    // ULA (fc00::/7)
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    // Link-local (fe80::/10) & Site-local (fec0::/10)
    if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;
    // Multicast (ff00::/8)
    if ((g[0] & 0xff00) === 0xff00) return true;
    return false;
  }

  // Các định dạng IP mơ hồ (octal/hex/decimal rút gọn như 0177.0.0.1, 2130706433, 0x7f000001) -> chặn mặc định
  if (/^(?:0x[0-9a-f]+|\d+|[\d.]+)$/i.test(lower)) return true;
  return false;
}

/**
 * Kiểm tra URL bên ngoài an toàn trước khi server tải ảnh/nội dung (chống SSRF).
 */
export async function isSafeExternalUrl(rawUrl: string): Promise<{ safe: boolean; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: "URL không hợp lệ" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { safe: false, reason: "Chỉ cho phép giao thức http/https" };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: "Không cho phép nhúng thông tin đăng nhập trong URL" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // Opt-in QA isolated loopback fixture origin ONLY when explicitly configured by QA harness (empty in production!)
  const qaAllowedOrigin = (process.env.LUMINA_QA_ALLOW_LOOPBACK_ORIGIN || "").trim();
  if (qaAllowedOrigin && parsed.origin === qaAllowedOrigin) {
    return { safe: true };
  }
  // MangaDex API v5 chỉ trích UUID rồi gọi chính thống tới https://api.mangadex.org
  if (
    parsed.protocol === "https:" &&
    (hostname === "mangadex.org" || hostname === "www.mangadex.org" || hostname === "api.mangadex.org")
  ) {
    return { safe: true };
  }

  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === "0.0.0.0" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".localdomain") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa")
  ) {
    return { safe: false, reason: "Hostname nội bộ bị cấm" };
  }

  // IP literal (IPv4, IPv6, hex/decimal/octal IP)
  if (net.isIP(hostname) !== 0 || /^[\d.:a-f]+$/i.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    if (isPrivateIp(hostname) || /^\d+$/.test(hostname) || /^0x/i.test(hostname)) {
      return { safe: false, reason: "Địa chỉ IP nội bộ bị cấm" };
    }
    return { safe: true };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { safe: false, reason: "Không thể phân giải tên miền" };
    }
    for (const r of records) {
      if (isPrivateIp(r.address)) {
        return { safe: false, reason: "Tên miền trỏ vào IP nội bộ" };
      }
    }
  } catch {
    return { safe: false, reason: "Không thể phân giải tên miền" };
  }

  return { safe: true };
}

/**
 * [V37-C01] Fetch an toàn kiểm tra lại SSRF trên TỪNG bước redirect (chống open-redirect SSRF).
 */
export async function safeFetchExternal(
  startUrl: string,
  init: RequestInit = {},
  maxRedirects = 3
): Promise<Response> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await isSafeExternalUrl(currentUrl);
    if (!check.safe) {
      throw new Error(`SSRF blocked: ${check.reason || "Unsafe URL"}`);
    }
    const res = await fetch(currentUrl, {
      ...init,
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return res;
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects");
}

/**
 * Chuyển đổi đường dẫn `/uploads/...` hoặc `/api/uploads/...` sang đường dẫn tuyệt đối an toàn bên trong `public/uploads/`.
 * Chặn tuyệt đối Path Traversal (`../`, `..\\`, symlink thoát thư mục).
 */
export function resolveSafePublicUploadPath(publicUrl: string): string | null {
  if (!publicUrl) return null;
  let relativePart: string | null = null;
  if (publicUrl.startsWith("/api/uploads/")) {
    relativePart = publicUrl.replace(/^\/api\/uploads\//, "");
  } else if (publicUrl.startsWith("/uploads/")) {
    relativePart = publicUrl.replace(/^\/uploads\//, "");
  }
  if (!relativePart) return null;

  const uploadsRoot = path.resolve(process.cwd(), "public", "uploads");
  const resolved = path.resolve(uploadsRoot, relativePart);
  if (!resolved.startsWith(uploadsRoot + path.sep)) {
    return null;
  }
  try {
    const realRoot = fs.existsSync(uploadsRoot) ? fs.realpathSync(uploadsRoot) : uploadsRoot;
    if (fs.existsSync(resolved)) {
      const realResolved = fs.realpathSync(resolved);
      if (!realResolved.startsWith(realRoot + path.sep)) {
        return null;
      }
    }
  } catch {
    return null;
  }
  return resolved;
}

/**
 * Kiểm tra magic bytes cho ảnh raster an toàn (JPG, PNG, WebP, GIF, AVIF) — loại bỏ SVG/HTML/Script.
 */
export function detectSafeImageExt(buffer: Buffer): "jpg" | "png" | "webp" | "gif" | "avif" | null {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "png";
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  const head6 = buffer.subarray(0, 6).toString("ascii");
  if (head6 === "GIF87a" || head6 === "GIF89a") return "gif";
  // ISO-BMFF AVIF/AVIS container (`....ftypavif` / `....ftypavis` / `....ftypmif1`)
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    if (brand === "avif" || brand === "avis" || brand === "mif1") return "avif";
  }
  return null;
}
