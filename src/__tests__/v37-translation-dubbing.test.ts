import { describe, it, expect } from "vitest";
import { splitDialogues, splitTextIntoSafeChunks } from "@/lib/text-preprocessor";
import { detectLanguageQuick } from "@/lib/translate-utils";
import { computeChunkWordRanges } from "@/lib/karaoke-matcher";
import { extractComicDubbingLines } from "@/lib/studio/dubbing";

describe("[V37-Đợt 2] Translation, Language Detection, Karaoke & Dubbing Fixes", () => {
  it("[V37-C03] splitTextIntoSafeChunks preserves 100% of a 3600-char paragraph without newline", () => {
    const sentence = "Kael vung thanh katana xanh lam chém tan màn mưa thép trên tầng thượng nhà máy. ";
    const longPara = sentence.repeat(46).trim(); // ~3680 chars, 0 newlines
    expect(longPara.length).toBeGreaterThan(3000);

    const chunks = splitTextIntoSafeChunks(longPara, 1400);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(1400);
    }
    const joined = chunks.join(" ").replace(/\s+/g, " ");
    expect(joined).toBe(longPara.replace(/\s+/g, " "));
  });

  it("[V37-C04] splitDialogues never inserts newlines before closing quotes or inline hyphens", () => {
    const input = 'Kael nhìn Vex rồi nói: "Ta sẽ không lùi bước!" Hắn siết chặt kiếm-khí màu xanh lam.';
    const out = splitDialogues(input);
    // Không bao giờ tách trước dấu ngoặc đóng " hay ”
    expect(out).not.toMatch(/!\s*\n+"/);
    expect(out).toContain('"Ta sẽ không lùi bước!"');
    // Không tách giữa từ có gạch nối
    expect(out).toContain("kiếm-khí");

    const curly = splitDialogues("Aang mỉm cười: “Xin chào!” Rồi bước vào xưởng rèn.");
    expect(curly).not.toMatch(/\n+\u201D/);
    expect(curly).toContain("“Xin chào!”");
  });

  it("[V37-H15] detectLanguageQuick distinguishes French/Spanish/accented English from Vietnamese", () => {
    expect(detectLanguageQuick("C'était un été magnifique à Paris avec des cafés.")).not.toBe("vi");
    expect(detectLanguageQuick("El niño jugó con pasión bajo la lluvia.")).toBe("es");
    expect(detectLanguageQuick("The naïve café owner updated his résumé.")).not.toBe("vi");
    expect(detectLanguageQuick("Bầu trời đêm mưa tầm tã trên đỉnh núi tuyết.")).toBe("vi");
  });

  it("[V37-H10] computeChunkWordRanges supports multiVoice Radio Drama mode cleanly", () => {
    const sample =
      'Mưa rơi nặng hạt trên mái ngói cũ.\n\n"Ngươi là ai?" Kael hét lên.\n\n"Kẻ đến lấy mạng ngươi." Vex cười gằn.\n\nHai luồng ánh sáng va chạm dữ dội.';
    const singleRanges = computeChunkWordRanges(sample, "vi", "auto", false);
    const mvRanges = computeChunkWordRanges(sample, "vi", "auto", true);
    expect(singleRanges.length).toBeGreaterThanOrEqual(1);
    expect(mvRanges.length).toBeGreaterThanOrEqual(singleRanges.length);
    // End of last range must equal total words with no gaps
    expect(mvRanges[0].startWord).toBe(0);
    for (let i = 1; i < mvRanges.length; i++) {
      expect(mvRanges[i].startWord).toBe(mvRanges[i - 1].endWord);
    }
  });

  it("[V37-A07] extractComicDubbingLines preserves whisper shape and breathCue end-to-end", () => {
    const panelsJson = JSON.stringify({
      version: 2,
      panels: [
        {
          index: 1,
          sceneDescriptionVi: "Kael thở dốc dưới mưa",
          imageUrl: "/api/uploads/studio/p1.jpg",
          bubbles: [
            {
              speaker: "Kael",
              text: "Chết tiệt... hết sức rồi sao...",
              shape: "whisper",
              breathCue: "panting_fast",
            },
            {
              speaker: "Vex",
              text: "NGÃ XUỐNG ĐI!!",
              shape: "shout",
              breathCue: "shout_impact",
            },
          ],
        },
      ],
    });
    const lines = extractComicDubbingLines([
      { id: "pg1", composedImageUrl: "/api/uploads/studio/page1.jpg", panelsJson },
    ]);
    expect(lines.length).toBe(2);
    expect(lines[0].shape).toBe("whisper");
    expect(lines[0].breathCue).toBe("panting_fast");
    expect(lines[0].emotionLabel).toBe("Thở gấp");
    expect(lines[1].shape).toBe("shout");
    expect(lines[1].breathCue).toBe("shout_impact");
    expect(lines[1].emotionLabel).toBe("Bùng nổ");
  });
});
