import { describe, it, expect } from "vitest";
import {
  findChunkStartInViewWords,
  computeChunkWordRanges,
  resolveLocalTimeFromMeta,
  findActiveWordAtTime,
} from "@/lib/karaoke-matcher";
import { tokenizeForKaraoke, normalizeKaraokeToken } from "@/lib/karaoke-tokenizer";

describe("karaoke-matcher (V18/V19 Lockstep Sync)", () => {
  it("anchors chunk start using 4-word sequence without drifting on repeated words", () => {
    const text =
      "Trong rừng sâu có một thanh kiếm cổ. Thanh kiếm ấy là bảo vật truyền đời. Trong rừng sâu gió thổi mạnh qua tán lá xanh mướt.";
    const tokens = tokenizeForKaraoke(text, "vi").map((w) => normalizeKaraokeToken(w));
    const chunk2 = "Trong rừng sâu gió thổi mạnh qua tán lá";
    // Hint near the second occurrence (around index 16)
    const idx = findChunkStartInViewWords(chunk2, tokens, "vi", 16);
    expect(idx).toBeGreaterThan(10);
    expect(tokens[idx]).toBe("trong");
    expect(tokens[idx + 3]).toBe("gio");
  });

  it("handles CJK (Japanese/Chinese) tokens without spaces cleanly", () => {
    const text = "第一章北灵院烈日如炎灼热的阳光从天空中倾洒下来";
    const tokens = tokenizeForKaraoke(text, "zh-CN").map((w) => normalizeKaraokeToken(w));
    const idx = findChunkStartInViewWords("灼热的阳光", tokens, "zh-CN", 7);
    expect(idx).toBeGreaterThanOrEqual(5);
    expect(tokens[idx].startsWith("灼")).toBe(true);
  });

  it("handles tail extrapolation when viewIdx exceeds last metadata entry", () => {
    const meta = [
      { viewIdx: 0, offset: 0 },
      { viewIdx: 2, offset: 1000 },
    ];
    const t = resolveLocalTimeFromMeta(meta, 0, 5000, 5, 0.8);
    expect(t).toBeGreaterThan(1.0);
    expect(t).toBeLessThanOrEqual(4.85);
  });

  it("produces contiguous, non-overlapping chunk ranges covering 100% of chapter words", () => {
    const paragraph =
      "Lý Thanh Vân bước lên đỉnh núi sương mù. Ánh bình minh rọi xuống thanh cổ kiếm trên tay chàng. " +
      "Gió núi gào thét dữ dội như muốn cản bước người thiếu niên. Nhưng ánh mắt chàng vẫn kiên định không hề lung lay. " +
      "Phía trước là vực thẳm vạn trượng, phía sau là quê hương đã chìm trong khói lửa.";
    const text = `${paragraph}\n\n${paragraph}\n\n${paragraph}`;
    const totalWords = tokenizeForKaraoke(text, "vi").length;
    const ranges = computeChunkWordRanges(text, "vi", "auto");

    expect(ranges.length).toBeGreaterThan(0);
    expect(ranges[0].startWord).toBe(0);
    expect(ranges[ranges.length - 1].endWord).toBe(totalWords);

    for (let i = 0; i < ranges.length - 1; i++) {
      expect(ranges[i].endWord).toBe(ranges[i + 1].startWord);
      expect(ranges[i].wordCount).toBeGreaterThan(0);
    }
  });

  it("resolves exact and interpolated local seek time cleanly", () => {
    const meta = [
      { viewIdx: 50, offset: 10000 },
      { viewIdx: 54, offset: 12000 },
      { viewIdx: 58, offset: 14000 },
    ];
    // Exact hit on #word-54 -> (12000 - 10000) / 1000 = 2.0s
    expect(resolveLocalTimeFromMeta(meta, 10000, 6000, 54, 0.5)).toBeCloseTo(2.0, 3);
    // Midpoint interpolation on #word-56 -> 3.0s
    expect(resolveLocalTimeFromMeta(meta, 10000, 6000, 56, 0.5)).toBeCloseTo(3.0, 3);
    // Empty metadata falls back to proportional ratio
    expect(resolveLocalTimeFromMeta([], 0, 8000, 10, 0.25)).toBeCloseTo(2.0, 3);
  });

  it("binary-searches active word monotonically at any playback timestamp", () => {
    const meta = [
      { viewIdx: 0, offset: 0 },
      { viewIdx: 1, offset: 320 },
      { viewIdx: 2, offset: 680 },
      { viewIdx: 3, offset: 1150 },
      { viewIdx: 4, offset: 1600 },
    ];
    expect(findActiveWordAtTime(meta, 0)?.viewIdx).toBe(0);
    expect(findActiveWordAtTime(meta, 319)?.viewIdx).toBe(0);
    expect(findActiveWordAtTime(meta, 700)?.viewIdx).toBe(2);
    expect(findActiveWordAtTime(meta, 5000)?.viewIdx).toBe(4);
    expect(findActiveWordAtTime([], 500)).toBeNull();
  });
});
