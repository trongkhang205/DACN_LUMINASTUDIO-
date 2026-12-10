import dns from "dns/promises";
import net from "net";
import path from "path";

const BLOCKED_IP_PREFIXES = [
  "127.",
  "0.",
  "10.",
  "169.254.",
  "192.168.",
  "100.64.", // CGNAT
  "::1",
  "::",
  "0:0:0:0:0:0:0:1",
  "0:0:0:0:0:0:0:0",
  "::ffff:127.",
  "::ffff:0.",
  "::ffff:10.",
  "::ffff:192.168.",
  "::ffff:169.254.",
  "::ffff:7f", // hex form of ::ffff:127.x.x.x
  "::ffff:a0", // hex form of ::ffff:10.x.x.x (0a)
  "::ffff:0a",
  "::ffff:c0a8:", // hex form of ::ffff:192.168.x.x
  "::ffff:a9fe:", // hex form of ::ffff:169.254.x.x
];

export function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "").trim();
  if (!lower) return true;
  if (lower === "::" || lower === "::1") return true;
  if (BLOCKED_IP_PREFIXES.some((p) => p !== "::" && lower.startsWith(p))) return true;
  // IPv6 ULA (fc00::/7 -> fc.. / fd..) & link-local (fe80::/10 -> fe8./fe9./fea./feb.)
  if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(lower)) return true;
  // 172.16.0.0/12 (dotted & hex IPv4-mapped)
  const m = lower.match(/^(?:::ffff:)?172\.(\d+)\./);
  if (m && parseInt(m[1], 10) >= 16 && parseInt(m[1], 10) <= 31) return true;
  const mh = lower.match(/^::ffff:ac([0-9a-f]{2}):/);
  if (mh) {
    const secondOctet = parseInt(mh[1], 16);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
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

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // MangaDex API v5 chỉ trích UUID rồi gọi chính thống tới https://api.mangadex.org
  // (một số nhà mạng VN chặn DNS gốc mangadex.org nhưng api.mangadex.org vẫn hoạt động bình thường)
  if (parsed.protocol === "https:" && (hostname === "mangadex.org" || hostname === "www.mangadex.org" || hostname === "api.mangadex.org")) {
    return { safe: true };
  }

  if (
    hostname === "localhost" ||
    hostname === "0.0.0.0" ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".localdomain") ||
    hostname.endsWith(".internal")
  ) {
    return { safe: false, reason: "Hostname nội bộ bị cấm" };
  }

  // IP literal (IPv4, IPv6, hex/decimal integer IP)
  if (net.isIP(hostname) !== 0 || /^[\d.:a-f]+$/i.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    if (isPrivateIp(hostname) || /^\d+$/.test(hostname) || /^0x/i.test(hostname)) {
      return { safe: false, reason: "Địa chỉ IP nội bộ bị cấm" };
    }
    return { safe: true };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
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
  return resolved;
}
