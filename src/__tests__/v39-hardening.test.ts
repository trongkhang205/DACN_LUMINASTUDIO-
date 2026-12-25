import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { isStudioUploadOwnedByUser } from "@/lib/studio/page-composer";

describe("V39.1 Final Hardening Security & Integrity Regression Tests", () => {
  it("blocks path traversal in isStudioUploadOwnedByUser", () => {
    expect(isStudioUploadOwnedByUser("/api/uploads/studio/userA/page1.jpg", "userA")).toBe(true);
    expect(isStudioUploadOwnedByUser("/uploads/studio/userA/page1.jpg", "userA")).toBe(true);
    expect(isStudioUploadOwnedByUser("/api/uploads/studio/userA/../userB/secret.jpg", "userA")).toBe(false);
    expect(isStudioUploadOwnedByUser("/api/uploads/studio/userA\\..\\userB\\secret.jpg", "userA")).toBe(false);
    expect(isStudioUploadOwnedByUser("/api/uploads/studio/userB/page1.jpg", "userA")).toBe(false);
  });

  it("escapes HTML closing tags in novel JSON-LD to prevent stored XSS", () => {
    const src = fs.readFileSync(path.resolve("src/app/novel/[id]/page.tsx"), "utf8");
    expect(src).toContain(".replace(/</g, '\\\\u003c')");
  });

  it("protects POST /api/manga/translate/job/[id] with adminGuard", () => {
    const src = fs.readFileSync(path.resolve("src/app/api/manga/translate/job/[id]/route.ts"), "utf8");
    expect(src).toContain("adminGuard()");
  });

  it("clears StudioComicChapter.publishedChapterId and sets 60s timeout in story-delete.ts", () => {
    const src = fs.readFileSync(path.resolve("src/lib/story-delete.ts"), "utf8");
    expect(src).toContain("publishedChapterId: null");
    expect(src).toContain("timeout: 60_000");
  });

  it("deletes StudioComicPage before StudioProject in DELETE /api/studio/projects/[id]", () => {
    const src = fs.readFileSync(path.resolve("src/app/api/studio/projects/[id]/route.ts"), "utf8");
    const pageDelIdx = src.indexOf("prisma.studioComicPage.deleteMany");
    const projDelIdx = src.indexOf("prisma.studioProject.delete");
    expect(pageDelIdx).toBeGreaterThan(-1);
    expect(projDelIdx).toBeGreaterThan(pageDelIdx);
  });

  it("removes hardcoded live admin password from README.md", () => {
    const readmePath = path.resolve("README.md");
    if (!fs.existsSync(readmePath)) return;
    const readme = fs.readFileSync(readmePath, "utf8");
    expect(readme).not.toContain("LuminaAdmin@2026");
  });
});
