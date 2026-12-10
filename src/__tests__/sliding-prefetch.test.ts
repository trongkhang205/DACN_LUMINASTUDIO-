import { describe, it, expect } from "vitest";
import {
  selectNextChapterWindow,
  isValidPrefetchLang,
} from "@/services/SlidingPrefetchManager";

describe("SlidingPrefetchManager (V22 3-Chapter Rolling Window)", () => {
  const chapters = [
    { id: "c1" },
    { id: "c2" },
    { id: "c3" },
    { id: "c4" },
    { id: "c5" },
  ];

  it("returns the next 3 chapters (N+1, N+2, N+3) from any starting chapter", () => {
    expect(selectNextChapterWindow(chapters, "c1", 3).map((c) => c.id)).toEqual(["c2", "c3", "c4"]);
    expect(selectNextChapterWindow(chapters, "c2", 3).map((c) => c.id)).toEqual(["c3", "c4", "c5"]);
  });

  it("handles tail chapters gracefully without throwing", () => {
    expect(selectNextChapterWindow(chapters, "c4", 3).map((c) => c.id)).toEqual(["c5"]);
    expect(selectNextChapterWindow(chapters, "c5", 3)).toEqual([]);
    expect(selectNextChapterWindow(chapters, "unknown", 3)).toEqual([]);
  });

  it("validates supported target languages and rejects 'auto' or invalid codes", () => {
    expect(isValidPrefetchLang("vi")).toBe(true);
    expect(isValidPrefetchLang("ja")).toBe(true);
    expect(isValidPrefetchLang("th")).toBe(true);
    expect(isValidPrefetchLang("zh")).toBe(true);
    expect(isValidPrefetchLang("auto")).toBe(false);
    expect(isValidPrefetchLang("xx-invalid")).toBe(false);
  });
});
