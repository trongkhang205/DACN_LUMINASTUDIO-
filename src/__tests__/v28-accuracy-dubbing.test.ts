import { describe, it, expect } from "vitest";
import {
  buildNegativePrompt,
  compileAnimePrompt,
  compactPromptForClip75,
  estimateClipTokens,
} from "@/lib/studio/styles";
import {
  analyzeLineContextPacing,
  extractInternetMangaDubbingLines,
  extractNovelDubbingLines,
} from "@/lib/studio/dubbing";
import { splitEmotionAwareChunks } from "@/lib/audio-emotion";

describe("V28 Drawing Accuracy (CLIP-75, Environment Anchor, Weapon Guards)", () => {
  it("compacts verbose prompts under 72 CLIP tokens while preserving quality tail", () => {
    const bloated = [
      "2boys, fighting, dynamic dutch angle",
      "left side: long black hair white hanfu robe glowing ice sword",
      "right side: black armor crimson cape dark energy spear",
      "ancient snowy temple courtyard at night, falling snow, glowing red lanterns, moonlight",
      "extra filler tag one, extra filler tag two, extra filler tag three, extra filler tag four",
      "more filler five, more filler six, more filler seven, more filler eight, more filler nine",
      "masterpiece, best quality, no text",
    ].join(", ");
    const compacted = compactPromptForClip75(bloated, 72);
    expect(estimateClipTokens(compacted)).toBeLessThanOrEqual(76);
    expect(compacted).toContain("2boys");
    expect(compacted).toContain("masterpiece");
    expect(compacted).toContain("no text");
  });

  it("injects environmentAnchorEn for scenes but skips it for isolated object close-ups", () => {
    const anchor = "snowy ancient stone temple courtyard at night, moonlight";
    const charPrompt = compileAnimePrompt(
      "standing ready holding silver blade",
      "manhua_xianxia",
      undefined,
      "male",
      "character",
      "1boy, solo",
      anchor
    );
    expect(charPrompt.toLowerCase()).toContain("snowy ancient stone temple courtyard");

    const objPrompt = compileAnimePrompt(
      "glowing jade sword on stone pedestal",
      "manhua_xianxia",
      undefined,
      "neutral",
      "object",
      "no humans",
      anchor
    );
    expect(objPrompt.toLowerCase()).toContain("no humans");
    expect(objPrompt.toLowerCase()).not.toContain("snowy ancient stone temple courtyard");
  });

  it("adds weapon and hand geometry guards to combat and object negative prompts", () => {
    const combatNeg = buildNegativePrompt("manhwa_color", "neutral", "combat");
    expect(combatNeg).toContain("bent sword");
    expect(combatNeg).toContain("extra arms");
    const objNeg = buildNegativePrompt("manhwa_color", "neutral", "object");
    expect(objNeg).toContain("deformed weapon");
    expect(objNeg).toContain("human");
  });
});

describe("V28 Expressive Dubbing (Context Pacing, Male/Female Turn-Taking, Internet Manga, Radio Drama)", () => {
  it("computes context-aware pacing and dynamic pauses (150ms–650ms)", () => {
    const shout = analyzeLineContextPacing("Chết đi!! Bước qua xác ta trước đã!", "shout");
    expect(shout.emotion).toBe("shout");
    expect(shout.rateOffsetPct).toBeGreaterThanOrEqual(10);
    expect(shout.pitchHz).toBeGreaterThanOrEqual(2);
    expect(shout.pauseAfterMs).toBeLessThanOrEqual(200);

    const whisper = analyzeLineContextPacing("Sư huynh... muội xin lỗi...", "thought");
    expect(["whisper", "sad"]).toContain(whisper.emotion);
    expect(whisper.rateOffsetPct).toBeLessThanOrEqual(-8);
    expect(whisper.pauseAfterMs).toBeGreaterThanOrEqual(450);

    const narration = analyzeLineContextPacing("Đêm tuyết phủ kín sơn môn Thanh Vân Tông.", "narration", true);
    expect(narration.emotion).toBe("calm");
    expect(narration.pauseAfterMs).toBeGreaterThanOrEqual(550);
  });

  it("extracts Internet Manga bubbles in readingOrder, skips SFX, and distinguishes genders", () => {
    const lines = extractInternetMangaDubbingLines([
      {
        pageIndex: 0,
        bubbles: [
          { id: "b3", translatedText: "BÙM!", shape: "sfx", readingOrder: 2 },
          { id: "b2", translatedText: "Sư huynh, muội tới giúp huynh đây!", shape: "oval", readingOrder: 3 },
          { id: "b1", translatedText: "Cẩn thận phía sau!!", shape: "shout", readingOrder: 1 },
          { id: "b0", translatedText: "Đêm định mệnh tại Thanh Vân Sơn.", shape: "caption", readingOrder: 0 },
        ],
      },
    ]);

    expect(lines.length).toBe(3);
    expect(lines[0].isNarrator).toBe(true);
    expect(lines[1].emotion).toBe("shout");
    expect(lines[2].gender).toBe("female");
    expect(lines[2].defaultVoiceId).toMatch(/kokoro:(ngoc_huyen|diem_trinh|mai_linh)/);
  });

  it("splits mixed Novel paragraphs into Narrator + Male/Female dialogue with A->B->A->B turn-taking", () => {
    const lines = extractNovelDubbingLines(
      [
        {
          id: "ch1",
          chapterNumber: 1,
          title: "Kiếm Ý Đêm Tuyết",
          content: [
            'Lâm Phong lạnh giọng quát: "Mau dừng tay lại ngay!"',
            'Sư muội Tuyết Nhi khẽ đáp: "Sư huynh... muội không thể lùi bước."',
            "— Tại sao muội lại cố chấp như vậy?",
            "— Vì đây là lời hứa cuối cùng của muội.",
          ].join("\n"),
        },
      ],
      [
        { name: "Lâm Phong", role: "Nam chính", appearancePromptEn: "1boy, young swordsman" },
        { name: "Tuyết Nhi", role: "Sư muội", appearancePromptEn: "1girl, young maiden" },
      ]
    );

    const speakers = lines.map((l) => l.speaker);
    expect(speakers).toContain("Dẫn chuyện");
    expect(speakers).toContain("Lâm Phong");
    expect(speakers).toContain("Tuyết Nhi");

    const lamPhongLine = lines.find((l) => l.speaker === "Lâm Phong");
    const tuyetNhiLine = lines.find((l) => l.speaker === "Tuyết Nhi");
    expect(lamPhongLine?.gender).toBe("male");
    expect(tuyetNhiLine?.gender).toBe("female");
    expect(lamPhongLine?.emotion).toBe("shout");
  });

  it("supports Web Novel Radio Drama multiVoice chunks while keeping exact word order for Karaoke sync", () => {
    const sample =
      'Gió đêm lạnh buốt. Hắn rút kiếm gầm lên: "Đứng lại!" Nàng khẽ lắc đầu đáp: "Đừng đuổi theo thiếp nữa..."';
    const chunks = splitEmotionAwareChunks(sample, 1.0, "auto", true);

    expect(chunks.length).toBeGreaterThanOrEqual(4);
    const roles = chunks.map((c) => c.speakerRole);
    expect(roles).toContain("narrator");
    expect(roles).toContain("male");
    expect(roles).toContain("female");

    // Kiểm tra bảo toàn 100% từ gốc để Karaoke highlight không bao giờ bị lệch!
    const normOriginal = sample.replace(/\s+/g, " ").trim();
    const normJoined = chunks.map((c) => c.text).join(" ").replace(/\s+/g, " ").trim();
    expect(normJoined).toBe(normOriginal);

    // Regression: không bị tràn giới tính từ lời dẫn của câu thoại kế tiếp (Lâm Phong -> Nam, Tuyết Nhi -> Nữ)
    const complex =
      'Đêm khuya thanh vắng trên đỉnh Thanh Vân. Lâm Phong lạnh giọng quát: "Mau dừng tay lại ngay!" Sư muội Tuyết Nhi khẽ đáp: "Sư huynh... muội không thể lùi bước nữa..."';
    const cChunks = splitEmotionAwareChunks(complex, 1.0, "auto", true);
    const quote1 = cChunks.find((c) => c.text.includes("Mau dừng tay"));
    const quote2 = cChunks.find((c) => c.text.includes("muội không thể lùi bước"));
    expect(quote1?.speakerRole).toBe("male");
    expect(quote2?.speakerRole).toBe("female");
  });
});
