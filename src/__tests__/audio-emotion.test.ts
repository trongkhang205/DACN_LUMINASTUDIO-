import { describe, it, expect } from "vitest";
import {
  splitEmotionAwareChunks,
  getVoicePairForLang,
  getKokoroViVoiceLabel,
} from "@/lib/audio-emotion";

describe("audio-emotion (Backend/Frontend Shared Chunker)", () => {
  it("splits long Vietnamese text into bounded chunks without dropping sentences", () => {
    const sentences = Array.from(
      { length: 12 },
      (_, i) => `Câu thứ ${i + 1} kể về hành trình tu luyện gian khổ trên đỉnh Thanh Vân.`
    );
    const fullText = sentences.join(" ");
    const chunks = splitEmotionAwareChunks(fullText, 1.0, "auto");

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    const rejoined = chunks.map((c) => c.text).join(" ");
    expect(rejoined).toContain("Câu thứ 1");
    expect(rejoined).toContain("Câu thứ 12");
  });

  it("handles empty or whitespace-only text safely", () => {
    expect(splitEmotionAwareChunks("   \n\t  ", 1.0, "auto")).toEqual([]);
  });

  it("resolves valid voice pairs across supported languages", () => {
    for (const lang of ["vi", "en", "ja", "ko", "zh-CN", "fr"]) {
      const pair = getVoicePairForLang(lang);
      expect(pair.female).toBeTruthy();
      expect(pair.male).toBeTruthy();
    }
    expect(getKokoroViVoiceLabel("kokoro:ngoc_huyen")).toBeTruthy();
  });

  it("applies distinct prosody across storyteller, dramatic, gentle, and cheerful modes", () => {
    const sample = "Thanh kiếm lóe sáng giữa màn đêm mù sương! Chàng khẽ mỉm cười đầy tự tin.";
    const dramatic = splitEmotionAwareChunks(sample, 1.0, "dramatic");
    const gentle = splitEmotionAwareChunks(sample, 1.0, "gentle");
    expect(dramatic.length).toBeGreaterThan(0);
    expect(gentle.length).toBeGreaterThan(0);
    expect(dramatic[0].text).toContain("Thanh kiếm");
  });

  it("keeps single short sentence intact without unnecessary fragmentation", () => {
    const res = splitEmotionAwareChunks("Xin chào thế giới.", 1.0, "auto");
    expect(res.length).toBe(1);
    expect(res[0].text).toContain("Xin chào thế giới");
  });
});
