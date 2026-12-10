import { describe, it, expect } from "vitest";
import { resolveStoryDisplayTitle } from "@/lib/title-display-prefs";
import { normalizeTranslationLang } from "@/lib/chapter-translation-cache";

describe("Bilingual Title Resolver & Multi-Lang Cache Keys", () => {
  it("resolves vi, bilingual, and original display modes accurately", () => {
    expect(resolveStoryDisplayTitle("Đại Quân Khủng Long Ở Dị Giới", "恐龙大军在异界", "vi")).toEqual({
      primary: "Đại Quân Khủng Long Ở Dị Giới",
      secondary: null,
    });
    expect(resolveStoryDisplayTitle("Đại Quân Khủng Long Ở Dị Giới", "恐龙大军在异界", "bilingual")).toEqual({
      primary: "Đại Quân Khủng Long Ở Dị Giới",
      secondary: "恐龙大军在异界",
    });
    expect(resolveStoryDisplayTitle("Đại Quân Khủng Long Ở Dị Giới", "恐龙大军在异界", "original")).toEqual({
      primary: "恐龙大军在异界",
      secondary: null,
    });
    expect(resolveStoryDisplayTitle("Đại Quân Khủng Long Ở Dị Giới", "恐龙大军在异界", "original", true)).toEqual({
      primary: "恐龙大军在异界",
      secondary: "Đại Quân Khủng Long Ở Dị Giới",
    });
  });

  it("suppresses duplicate secondary title when original matches Vietnamese title", () => {
    expect(resolveStoryDisplayTitle("Tinh Thần Kiếm Đạo", "Tinh Thần Kiếm Đạo", "bilingual")).toEqual({
      primary: "Tinh Thần Kiếm Đạo",
      secondary: null,
    });
    expect(resolveStoryDisplayTitle("Tinh Thần Kiếm Đạo", null, "original")).toEqual({
      primary: "Tinh Thần Kiếm Đạo",
      secondary: null,
    });
  });

  it("normalizes ChapterTranslation cache language keys consistently", () => {
    expect(normalizeTranslationLang("zh")).toBe("zh-CN");
    expect(normalizeTranslationLang("zh-Hans")).toBe("zh-CN");
    expect(normalizeTranslationLang("zh-TW")).toBe("zh-TW");
    expect(normalizeTranslationLang("EN")).toBe("en");
    expect(normalizeTranslationLang("")).toBe("vi");
  });

  it("handles empty Vietnamese title gracefully by falling back to originalTitle", () => {
    expect(resolveStoryDisplayTitle("", "妖神", "vi")).toEqual({
      primary: "妖神",
      secondary: null,
    });
  });
});
