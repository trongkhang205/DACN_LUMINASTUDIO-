import { describe, expect, it } from "vitest";
import {
  deleteStudioUploadSafely,
  isStudioUploadOwnedByUser,
} from "@/lib/studio/page-composer";
import { isSafeExternalUrl } from "@/lib/url-security";
import { readFileSync } from "fs";
import path from "path";

const repoRoot = process.cwd();

describe("V34-B01 Studio Remix Upload Ownership Protection", () => {
  it("accepts uploads belonging to the exact user folder and blocks cross-user URLs", () => {
    const ownerA = "d1d5d07f-480a-4843-bb78-e206b33faab5";
    const userB = "99999999-aaaa-bbbb-cccc-111111111111";
    const ownerUrl = `/api/uploads/studio/${ownerA}/char_lamphong.jpg`;
    const legacyUrl = `/uploads/studio/${ownerA}/cover.jpg`;

    expect(isStudioUploadOwnedByUser(ownerUrl, ownerA)).toBe(true);
    expect(isStudioUploadOwnedByUser(legacyUrl, ownerA)).toBe(true);
    expect(isStudioUploadOwnedByUser(ownerUrl, userB)).toBe(false);
    expect(isStudioUploadOwnedByUser("/api/uploads/studio/../etc/passwd", ownerA)).toBe(false);
    expect(isStudioUploadOwnedByUser("https://evil.example/img.png", ownerA)).toBe(false);
    expect(isStudioUploadOwnedByUser(null, ownerA)).toBe(false);
  });

  it("refuses to delete a file when ownerUserId does not match the upload path", () => {
    const ownerA = "d1d5d07f-480a-4843-bb78-e206b33faab5";
    const userB = "99999999-aaaa-bbbb-cccc-111111111111";
    const ownerUrl = `/api/uploads/studio/${ownerA}/nonexistent_guard_test.jpg`;
    expect(deleteStudioUploadSafely(ownerUrl, userB)).toBe(false);
  });
});

describe("V34-B11 Fail-Closed RBAC & Admin Route Guards", () => {
  const adminRoutes = [
    "src/app/api/admin/novels/route.ts",
    "src/app/api/admin/story/approve/route.ts",
    "src/app/api/admin/story/pending/route.ts",
    "src/app/api/admin/story/scrape/route.ts",
  ];

  it("enforces adminGuard() instead of fail-open role < 1 checks across all 4 admin routes", () => {
    for (const rel of adminRoutes) {
      const src = readFileSync(path.join(repoRoot, rel), "utf-8");
      expect(src).toContain("adminGuard");
      expect(src).not.toMatch(/\brole\s*<\s*1\b/);
    }
  });

  it("middleware uses fail-closed Number.isFinite(role) check", () => {
    const src = readFileSync(path.join(repoRoot, "src/middleware.ts"), "utf-8");
    expect(src).toContain("Number.isFinite");
    expect(src).toMatch(/role\s*<\s*1|role\s*>=\s*1/);
  });

  it("admin/story/approve does not blindly spread raw updateData into prisma.story.update", () => {
    const src = readFileSync(path.join(repoRoot, "src/app/api/admin/story/approve/route.ts"), "utf-8");
    expect(src).not.toContain("...updateData");
  });
});

describe("V34-B14 SSRF URL Validation", () => {
  it("blocks localhost, loopback, private IPs, and non-http protocols", async () => {
    const unsafeUrls = [
      "http://127.0.0.1:8001/health",
      "http://localhost:3000/api/admin/users",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/internal",
      "file:///C:/Windows/win.ini",
    ];
    for (const u of unsafeUrls) {
      const res = await isSafeExternalUrl(u);
      expect(res.safe).toBe(false);
    }
  });
});

describe("V34-B18/B20/B21/B25/B26 Security & Cache Integrity Static Invariants", () => {
  it("prevents custom styled manga scans from polluting shared chapter cache (B18)", () => {
    const batchCore = readFileSync(path.join(repoRoot, "src/lib/manga-scan-batch-core.ts"), "utf-8");
    const scanPage = readFileSync(path.join(repoRoot, "src/app/api/manga/translate/scan-page/route.ts"), "utf-8");
    expect(batchCore).toContain("!isCustomStyle");
    expect(scanPage).toContain("!isCustomStyle");
    expect(scanPage).toContain("chapterImage.findMany");
  });

  it("implements POST handler and verifyChapterAccess on /api/manga/translate/job/[id] (B20)", () => {
    const jobRoute = readFileSync(path.join(repoRoot, "src/app/api/manga/translate/job/[id]/route.ts"), "utf-8");
    expect(jobRoute).toContain("export async function POST");
    expect(jobRoute).toContain("verifyChapterAccess");
  });

  it("terminates SSE stream cleanly on PARTIAL status with closed guard (B21)", () => {
    const sseRoute = readFileSync(path.join(repoRoot, "src/app/api/manga/translate/job/[id]/stream/route.ts"), "utf-8");
    expect(sseRoute).toContain("PARTIAL");
    expect(sseRoute).toContain("safeClose");
  });

  it("blocks unapproved stories in SlidingPrefetchManager and avoids caching failed partial batches (B25/B26)", () => {
    const prefetchMgr = readFileSync(path.join(repoRoot, "src/services/SlidingPrefetchManager.ts"), "utf-8");
    const translateRoute = readFileSync(
      path.join(repoRoot, "src/app/api/translation/translate/[chapterId]/route.ts"),
      "utf-8"
    );
    expect(prefetchMgr).toContain("story_not_approved");
    expect(prefetchMgr).toContain("failedBatches === 0");
    expect(translateRoute).toContain("failedBatches === 0");
  });

  it("preserves original page title on Canvas PATCH & widens UpdateCharSchema limits (B05/B07)", () => {
    const charRoute = readFileSync(path.join(repoRoot, "src/app/api/studio/characters/[id]/route.ts"), "utf-8");
    const pagesRoute = readFileSync(path.join(repoRoot, "src/app/api/studio/pages/route.ts"), "utf-8");
    expect(charRoute).toContain("10_000");
    expect(charRoute).toContain("8_000");
    expect(pagesRoute).toContain("existing.title");
  });
});
