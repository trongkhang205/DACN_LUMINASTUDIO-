import { describe, it, expect } from "vitest";
import { detectSafeImageExt, isPrivateIp, isSafeExternalUrl } from "@/lib/url-security";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sanitizeChapterId } from "@/lib/manga-chapter-cache";
import { chunkArray } from "@/lib/story-delete";
import {
  createPasswordResetChallenge,
  verifyPasswordResetChallenge,
} from "@/lib/password-reset";

describe("Security Guards (SSRF, Rate Limit, Path Traversal)", () => {
  it("blocks all private, loopback, link-local, and IPv6 local addresses", () => {
    const blocked = [
      "127.0.0.1",
      "10.0.0.5",
      "192.168.1.1",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.254",
      "::1",
      "::ffff:127.0.0.1",
      "fe80::1",
      "fc00::1",
    ];
    for (const ip of blocked) {
      expect(isPrivateIp(ip), `Expected ${ip} to be private`).toBe(true);
    }
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("1.1.1.1")).toBe(false);
    expect(isPrivateIp("172.32.0.1")).toBe(false);
  });

  it("blocks SSRF URLs (localhost, file://, cloud metadata, internal hostnames)", async () => {
    const dangerousUrls = [
      "http://127.0.0.1:8001/health",
      "http://localhost:3000/api/admin/users",
      "http://169.254.169.254/latest/meta-data/",
      "file:///C:/Windows/System32/drivers/etc/hosts",
      "javascript:alert(1)",
      "http://internal.local/secret",
    ];
    for (const url of dangerousUrls) {
      const res = await isSafeExternalUrl(url);
      expect(res.safe, `Expected ${url} to be blocked`).toBe(false);
    }
  });

  it("allows safe public HTTPS domains like mangadex.org", async () => {
    const res = await isSafeExternalUrl("https://api.mangadex.org/manga");
    expect(res.safe).toBe(true);
  });

  it("enforces sliding-window rate limit and prioritizes Cloudflare client IP", () => {
    const req = new Request("https://luminatruyen.click/api/search", {
      headers: {
        "cf-connecting-ip": "203.0.113.42",
        "x-forwarded-for": "127.0.0.1",
      },
    });
    expect(getClientIp(req)).toBe("203.0.113.42");

    const key = `vitest-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it("sanitizes chapterId against path traversal", () => {
    expect(sanitizeChapterId("5b405690-69a2-41ff")).toBe("5b405690-69a2-41ff");
    expect(sanitizeChapterId("../etc/passwd")).not.toContain("..");
    expect(sanitizeChapterId("")).toBeNull();
    expect(sanitizeChapterId("a".repeat(200))).toBeNull();
  });

  it("blocks numeric/hex obfuscated loopback IPs in SSRF check", async () => {
    expect((await isSafeExternalUrl("http://2130706433/")).safe).toBe(false);
    expect((await isSafeExternalUrl("http://0x7f000001/")).safe).toBe(false);
    expect((await isSafeExternalUrl("http://[::1]:3000/")).safe).toBe(false);
  });

  it("falls back to x-real-ip, x-forwarded-for, then local in getClientIp", () => {
    const r1 = new Request("https://example.com", { headers: { "x-real-ip": "198.51.100.5" } });
    const r2 = new Request("https://example.com", { headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.1" } });
    const r3 = new Request("https://example.com");
    expect(getClientIp(r1)).toBe("198.51.100.5");
    expect(getClientIp(r2)).toBe("198.51.100.7");
    expect(getClientIp(r3)).toBe("local");
    // Reject spoofed non-IP garbage headers
    const r4 = new Request("https://example.com", { headers: { "cf-connecting-ip": "not-an-ip-spoof" } });
    expect(getClientIp(r4)).toBe("local");
  });

  it("[V37-H01] blocks compact hex IPv4-mapped IPv6, full CGNAT 100.64/10, multicast, and NAT64", () => {
    const blocked = [
      "::ffff:a10:1", // 10.16.0.1
      "::ffff:0a00:0001", // 10.0.0.1
      "::ffff:7f00:1", // 127.0.0.1
      "::ffff:a9fe:a9fe", // 169.254.169.254
      "::ffff:c0a8:101", // 192.168.1.1
      "100.65.0.1", // CGNAT upper half
      "100.127.255.254", // CGNAT end
      "224.0.0.1", // Multicast
      "240.0.0.1", // Reserved
      "64:ff9b::10.0.0.1", // NAT64 private
      "ff02::1", // IPv6 multicast
    ];
    for (const ip of blocked) {
      expect(isPrivateIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }
    expect(isPrivateIp("100.128.0.1")).toBe(false);
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
  });

  it("[V37-H07] detects raster image magic bytes and rejects HTML/SVG spoofing", () => {
    const htmlBuf = Buffer.from("<html><body>Hotlink denied</body></html>");
    expect(detectSafeImageExt(htmlBuf)).toBeNull();
    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
    expect(detectSafeImageExt(jpgBuf)).toBe("jpg");
    const avifBuf = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
    expect(detectSafeImageExt(avifBuf)).toBe("avif");
  });

  it("[V37-H08] chunks large chapter ID arrays safely below SQL Server 2100-param limit", () => {
    const ids = Array.from({ length: 2350 }, (_, i) => `ch-${i}`);
    const chunks = chunkArray(ids, 500);
    expect(chunks.length).toBe(5);
    expect(chunks[0].length).toBe(500);
    expect(chunks[4].length).toBe(350);
  });

  it("[V37-H06] enforces single active OTP per userId", () => {
    process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || "test-secret-key-for-vitest-123456";
    const first = createPasswordResetChallenge({
      userId: "user-v37-otp-1",
      email: "user@example.com",
      currentPasswordHash: "hash_v1",
      otpOverride: "111111",
    });
    const second = createPasswordResetChallenge({
      userId: "user-v37-otp-1",
      email: "user@example.com",
      currentPasswordHash: "hash_v1",
      otpOverride: "222222",
    });
    const oldCheck = verifyPasswordResetChallenge({
      challengeToken: first.challengeToken,
      otp: "111111",
      expectedEmail: "user@example.com",
      currentPasswordHash: "hash_v1",
    });
    expect(oldCheck.ok).toBe(false);
    const newCheck = verifyPasswordResetChallenge({
      challengeToken: second.challengeToken,
      otp: "222222",
      expectedEmail: "user@example.com",
      currentPasswordHash: "hash_v1",
    });
    expect(newCheck.ok).toBe(true);
  });
});
