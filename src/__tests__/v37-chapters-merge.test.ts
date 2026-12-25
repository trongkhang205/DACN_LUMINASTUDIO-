import { describe, it, expect } from "vitest";
import {
  classifyProjectScale,
  formatChapterLabel,
  smartSplitTextIntoSegments,
  validateProjectMergeCompatibility,
} from "@/lib/studio/chapter-rules";

describe("V37 Phase 5 — 4-Tier Comic Chapters & Type-Safe Project Merge Rules", () => {
  it("formats Prologue (Chap 0), Main, Decimal Extra (Chap 1.5), and Special labels accurately", () => {
    expect(formatChapterLabel(0, "PROLOGUE")).toBe("Chap 0 • Mở đầu");
    expect(formatChapterLabel(1, "MAIN")).toBe("Chap 1");
    expect(formatChapterLabel(1.5, "EXTRA")).toBe("Chap 1.5 • Ngoại truyện");
    expect(formatChapterLabel(2.2, "SPECIAL")).toBe("Chap 2.2 • Đặc biệt");
  });

  it("classifies One-shot vs Series vs Novel vs Character Pack accurately", () => {
    expect(
      classifyProjectScale({
        workType: "COMIC_ORIGINAL",
        comicChapters: [{ id: "c1" }],
        pages: [{ id: "p1" }, { id: "p2" }, { id: "p3" }],
      }).kind
    ).toBe("oneshot");

    expect(
      classifyProjectScale({
        workType: "COMIC_ORIGINAL",
        comicChapters: [{ id: "c1" }, { id: "c2" }],
        pages: [{ id: "p1" }, { id: "p2" }, { id: "p3" }, { id: "p4" }],
      }).kind
    ).toBe("series");

    expect(
      classifyProjectScale({
        workType: "NOVEL_ORIGINAL",
        novelChapters: [{ id: "n1" }],
        pages: [],
      }).kind
    ).toBe("novel");

    expect(
      classifyProjectScale({
        workType: "CHARACTER_PACK",
        characters: [{ id: "ch1" }],
        pages: [],
        novelChapters: [],
      }).kind
    ).toBe("character_pack");
  });

  it("enforces strict type-safe merging (allows same-type + pack→comic, blocks comic↔novel)", () => {
    expect(validateProjectMergeCompatibility("COMIC_ORIGINAL", "COMIC_ADAPTATION")).toEqual({
      allowed: true,
      mode: "comic_to_comic",
    });
    expect(validateProjectMergeCompatibility("NOVEL_ORIGINAL", "NOVEL_ORIGINAL")).toEqual({
      allowed: true,
      mode: "novel_to_novel",
    });
    expect(validateProjectMergeCompatibility("CHARACTER_PACK", "COMIC_ORIGINAL")).toEqual({
      allowed: true,
      mode: "pack_to_comic",
    });
    const blocked1 = validateProjectMergeCompatibility("COMIC_ORIGINAL", "NOVEL_ORIGINAL");
    expect(blocked1.allowed).toBe(false);
    expect(blocked1.mode).toBe("blocked");

    const blocked2 = validateProjectMergeCompatibility("NOVEL_ORIGINAL", "COMIC_ADAPTATION");
    expect(blocked2.allowed).toBe(false);
    expect(blocked2.mode).toBe("blocked");
  });

  it("splits long text cleanly at paragraph boundaries without losing characters", () => {
    const p1 = "Đoạn một rất dài ".repeat(30).trim();
    const p2 = "Đoạn hai tiếp nối ".repeat(30).trim();
    const p3 = "Đoạn ba kết thúc ".repeat(30).trim();
    const segments = smartSplitTextIntoSegments(`${p1}\n\n${p2}\n\n${p3}`, 600);
    expect(segments.length).toBeGreaterThanOrEqual(2);
    expect(segments.join("\n\n")).toBe(`${p1}\n\n${p2}\n\n${p3}`);
  });
});
