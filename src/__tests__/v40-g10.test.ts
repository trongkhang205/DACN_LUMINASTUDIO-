import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  GUIDE_ARTICLES,
  GUIDE_GROUPS,
  ALLOWED_GUIDE_ROUTE_PREFIXES,
  isAllowedGuideRoute,
  canRoleAccessGuideArticle,
  searchGuideArticles,
  getGuideArticleBySlug,
} from "@/lib/guide/catalog";

describe("V40 G10 — Trung tâm Lumina Guide và trợ giúp tại chỗ", () => {
  it("covers all 10 required topic groups with complete GuideArticle fields and valid local routes", () => {
    expect(GUIDE_GROUPS.length).toBeGreaterThanOrEqual(10);
    const requiredGroups = [
      "Bắt đầu",
      "Đọc, dịch và nghe",
      "Tiểu thuyết",
      "Nhân vật",
      "Truyện tranh",
      "Quản lý Chap",
      "Canvas",
      "Dùng AI",
      "Xuất bản",
      "Khắc phục sự cố",
    ];
    for (const grp of requiredGroups) {
      const found = GUIDE_ARTICLES.find((a) => a.group === grp);
      expect(found, `Missing required guide group: ${grp}`).toBeDefined();
    }

    const publicDir = path.resolve(process.cwd(), "public");
    for (const article of GUIDE_ARTICLES) {
      expect(article.slug.length).toBeGreaterThan(2);
      expect(article.title.length).toBeGreaterThan(3);
      expect(article.roles.length).toBeGreaterThan(0);
      expect(article.keywords.length).toBeGreaterThan(0);
      expect(article.featureId.length).toBeGreaterThan(2);
      expect(article.steps.length).toBeGreaterThanOrEqual(3);
      expect(article.expected.length).toBeGreaterThan(10);
      expect(article.recovery.length).toBeGreaterThanOrEqual(1);
      expect(article.reviewedBuild.length).toBeGreaterThan(2);
      expect(article.screenshotAlt.length).toBeGreaterThan(10);
      expect(isAllowedGuideRoute(article.actionHref)).toBe(true);

      const rel = article.screenshot.replace(/^\/+/, "");
      expect(fs.existsSync(path.join(publicDir, rel)), `Missing guide asset: ${article.screenshot}`).toBe(true);
    }
    expect(ALLOWED_GUIDE_ROUTE_PREFIXES.length).toBeGreaterThan(0);
  });

  it("blocks disallowed external or admin-arbitrary routes in isAllowedGuideRoute", () => {
    expect(isAllowedGuideRoute("https://evil.example/phish")).toBe(false);
    expect(isAllowedGuideRoute("javascript:alert(1)")).toBe(false);
    expect(isAllowedGuideRoute("/api/admin/users")).toBe(false);
    expect(isAllowedGuideRoute("/create?tab=prompt-comic")).toBe(true);
    expect(isAllowedGuideRoute("/studio")).toBe(true);
    expect(isAllowedGuideRoute("/guide")).toBe(true);
  });

  it("supports Vietnamese accent-insensitive search and synonyms (chap/chương, khung/panel, vẽ tiếp/nối trang)", () => {
    const chapRes = searchGuideArticles("chuong");
    expect(chapRes.matches.some((a) => a.slug === "quan-ly-chap")).toBe(true);

    const panelRes = searchGuideArticles("panel");
    expect(panelRes.matches.some((a) => a.slug === "truyen-tranh" || a.slug === "canvas")).toBe(true);

    const appendRes = searchGuideArticles("ve tiep");
    expect(appendRes.matches.some((a) => a.slug === "quan-ly-chap")).toBe(true);

    const emptyRes = searchGuideArticles("khong ton tai tu khoa nay xyz999");
    expect(emptyRes.matches).toHaveLength(0);
    expect(emptyRes.suggestions.length).toBeGreaterThanOrEqual(3);
  });

  it("checks role permissions for practice links and resolves articles by slug", () => {
    const publishArticle = getGuideArticleBySlug("xuat-ban");
    expect(publishArticle).toBeDefined();
    expect(canRoleAccessGuideArticle("guest", publishArticle!)).toBe(false);
    expect(canRoleAccessGuideArticle("author", publishArticle!)).toBe(true);

    const readArticle = getGuideArticleBySlug("doc-dich-nghe");
    expect(readArticle).toBeDefined();
    expect(canRoleAccessGuideArticle("guest", readArticle!)).toBe(true);
  });
});
