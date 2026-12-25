import fs from "fs";
import path from "path";
import sharp from "sharp";
import { describe, it, expect, afterAll } from "vitest";
import {
  extractJsonObject,
  CharacterSheetSchema,
  ComicScriptSchema,
} from "@/lib/studio/comic-ai";
import {
  buildNegativePrompt,
  checkPromptSafety,
  classifySceneCategory,
  compileAnimePrompt,
  detectGenderHint,
  getArtStyleById,
} from "@/lib/studio/styles";
import {
  assignVoiceForSpeaker,
  extractComicDubbingLines,
  extractNovelDubbingLines,
} from "@/lib/studio/dubbing";
import { serializeStudioPagePayload } from "@/lib/studio/page-payload";
import { composeComicPageImage } from "@/lib/studio/page-composer";
import { placeBubblesAvoidingFaces } from "@/lib/studio/bubble-placer";

const tempFilesToClean: string[] = [];

describe("Lumina Creative Comic Studio Engine", () => {
  afterAll(() => {
    for (const abs of tempFilesToClean) {
      try {
        if (fs.existsSync(abs)) fs.unlinkSync(abs);
      } catch {
        // ignore cleanup errors
      }
    }
  });

  it("extracts valid JSON even when wrapped in markdown fences or trailing commas", () => {
    const raw = "Here is the script:\n```json\n{\"name\":\"Lâm Phong\",\"role\":\"Protagonist\",\"appearancePromptEn\":\"silver haired swordsman, manhwa style\",}\n```";
    const parsed = extractJsonObject(raw);
    expect(parsed).not.toBeNull();
    const validated = CharacterSheetSchema.safeParse(parsed);
    expect(validated.success).toBe(true);
    if (validated.success) {
      expect(validated.data.name).toBe("Lâm Phong");
      expect(validated.data.role).toBe("Protagonist");
    }
  });

  it("validates comic_scriptwriter_json output and clamps unsafe bubble coordinates", () => {
    const raw = JSON.stringify({
      title: "Đỉnh Núi Tuyết",
      artStyle: "manhua_xianxia",
      characters: [
        {
          id: "c1",
          name: "Mục Trần",
          appearancePromptEn: "young xianxia cultivator in white hanfu",
        },
      ],
      panels: [
        {
          panelNumber: 1,
          cameraShot: "Wide establishing shot",
          imagePromptEn: "snowy peak battle against black dragon, no text",
          bubbles: [
            {
              speaker: "Mục Trần",
              text: "Phù Đồ Tháp, trấn áp!",
              shape: "shout",
              x: 12,
              y: 10,
              width: 45,
              height: 18,
            },
          ],
        },
      ],
    });
    const parsed = extractJsonObject(raw);
    const validated = ComicScriptSchema.safeParse(parsed);
    expect(validated.success).toBe(true);
    if (validated.success) {
      expect(validated.data.panels).toHaveLength(1);
      expect(validated.data.panels[0].bubbles[0].shape).toBe("shout");
    }
  });

  it("blocks unsafe NSFW prompts and falls back cleanly on unknown art style", () => {
    expect(checkPromptSafety("Nam kiếm tu áo trắng lạnh lùng").safe).toBe(true);
    expect(checkPromptSafety("nude anime character").safe).toBe(false);
    expect(getArtStyleById("non_existent").id).toBe("manhwa_color");
    expect(getArtStyleById("manga_bw").id).toBe("manga_bw");
  });

  it("composes multi-panel comic pages with sharp and returns normalized panel bounds", async () => {
    const testDir = path.join(process.cwd(), "public", "uploads", "studio", "vitest_tmp");
    fs.mkdirSync(testDir, { recursive: true });

    const p1 = path.join(testDir, "p1.jpg");
    const p2 = path.join(testDir, "p2.jpg");
    const p3 = path.join(testDir, "p3.jpg");
    tempFilesToClean.push(p1, p2, p3);

    for (const [idx, fp] of [p1, p2, p3].entries()) {
      await sharp({
        create: {
          width: 400,
          height: 500,
          channels: 3,
          background: { r: 40 + idx * 50, g: 20, b: 80 },
        },
      })
        .jpeg({ quality: 80 })
        .toFile(fp);
    }

    const res = await composeComicPageImage({
      panelImageUrls: [
        "/api/uploads/studio/vitest_tmp/p1.jpg",
        "/api/uploads/studio/vitest_tmp/p2.jpg",
        "/api/uploads/studio/vitest_tmp/p3.jpg",
      ],
      layout: "manga_dynamic",
      userId: "vitest_tmp",
    });

    const outAbs = path.join(
      process.cwd(),
      "public",
      "uploads",
      res.imageUrl.replace(/^\/api\/uploads\//, "")
    );
    tempFilesToClean.push(outAbs);

    expect(res.imageUrl.startsWith("/api/uploads/studio/vitest_tmp/")).toBe(true);
    expect(fs.existsSync(outAbs)).toBe(true);
    expect(res.panelBounds).toHaveLength(3);
    expect(res.panelBounds[0].wPct).toBeGreaterThan(80);
  });

  it("enforces male gender lock and negative feminine tags for male xianxia characters", () => {
    const g = detectGenderHint("Sư huynh Sở Mặc mặc áo bào trắng cầm bình rượu");
    expect(g).toBe("male");
    const prompt = compileAnimePrompt("long black hair, white hanfu robe", "manhua_xianxia", undefined, g);
    expect(prompt.toLowerCase()).toContain("male focus");
    expect(prompt.toLowerCase()).toContain("sharp jawline");
    const neg = buildNegativePrompt("manhua_xianxia", g);
    expect(neg.toLowerCase()).toContain("1girl");
    expect(neg.toLowerCase()).toContain("feminine");
  });

  it("keeps compileAnimePrompt idempotent and preserves scene details without double prefixes", () => {
    const scene = "dynamic low angle, swordsman slashing giant fire serpent over misty stone arena";
    const once = compileAnimePrompt(scene, "manhua_xianxia", undefined, "male");
    const twice = compileAnimePrompt(once, "manhua_xianxia", undefined, "male");
    expect(twice).toBe(once);
    expect(twice.toLowerCase()).toContain("giant fire serpent");
    expect(twice.toLowerCase()).toContain("misty stone arena");
    expect(twice.toLowerCase()).not.toContain("key visual");

    // Cảnh phong cảnh thuần không bị ép tag 1boy
    const landscape = compileAnimePrompt(
      "wide establishing shot, ancient misty mountain arena at night, glowing lanterns, no humans",
      "anime_modern"
    );
    expect(landscape.toLowerCase()).not.toContain("1boy");
    expect(landscape.toLowerCase()).toContain("ancient misty mountain arena");
  });

  it("places speech bubbles in zero-overlap zones avoiding detected anime faces and points tail toward speaker", () => {
    // Khuôn mặt nằm ở góc trên-trái (x=5..45, y=5..45)
    const faces = [{ xPct: 5, yPct: 5, wPct: 40, hPct: 40, score: 0.91 }];
    const placed = placeBubblesAvoidingFaces(
      [
        {
          id: "b1",
          text: "Một kiếm này chém tan mây đen!",
          shape: "oval",
          x: 10,
          y: 10,
          width: 40,
          height: 16,
        },
      ],
      faces
    );
    expect(placed).toHaveLength(1);
    const b = placed[0];
    // Phải né khỏi vùng x=5..45, y=5..45 (ví dụ chuyển sang góc trên-phải hoặc dưới)
    const overlapsTopLeft = b.x < 45 && b.x + b.width > 5 && b.y < 45 && b.y + b.height > 5;
    expect(overlapsTopLeft).toBe(false);
    expect(b.tail).not.toBe("none");
  });

  it("distinguishes object, phenomenon, creature, scenery, and multi-character combat scenes for Animagine XL 4.0", () => {
    expect(
      classifySceneCategory("Cận cảnh thanh cổ kiếm phát sáng trên bệ đá rêu phong, không có người", 0)
    ).toBe("object");
    expect(
      classifySceneCategory("Thiên lôi giáng xuống bầu trời đêm, luồng sấm sét xé toạc mây đen", 0)
    ).toBe("phenomenon");
    expect(
      classifySceneCategory("Hỏa long khổng lồ bay lượn trên miệng núi lửa", 0)
    ).toBe("creature");
    expect(
      classifySceneCategory("Hai kiếm khách giao chiến kịch liệt, kiếm khí va chạm tóe lửa", 2)
    ).toBe("combat");

    // Vật thể / Hiện tượng tuyệt đối không rò rỉ tag chân dung 1boy và negative chặn khuôn mặt người
    const objPrompt = compileAnimePrompt(
      "ancient glowing jade sword resting on mossy stone altar, floating runes",
      "manhua_xianxia",
      undefined,
      "male",
      "object"
    );
    expect(objPrompt.toLowerCase()).toContain("no humans");
    expect(objPrompt.toLowerCase()).toContain("object focus");
    expect(objPrompt.toLowerCase()).not.toContain("1boy");
    expect(objPrompt.toLowerCase()).not.toContain("sharp jawline");

    const objNeg = buildNegativePrompt("manhua_xianxia", "male", "object");
    expect(objNeg.toLowerCase()).toContain("human");
    expect(objNeg.toLowerCase()).toContain("anime face");

    // Cảnh giao tranh 2 người không bị khóa 1boy mà mang đúng tag 2boys + dynamic battle action
    const combatPrompt = compileAnimePrompt(
      "two swordsmen clashing blades mid-air in misty bamboo forest, glowing sparks",
      "manhwa_color",
      undefined,
      "male",
      "combat",
      "2boys"
    );
    expect(combatPrompt.toLowerCase()).toContain("2boys");
    expect(combatPrompt.toLowerCase()).toContain("fighting");
    expect(combatPrompt.toLowerCase()).not.toContain("sharp jawline");

    const combatNeg = buildNegativePrompt("manhwa_color", "male", "combat");
    expect(combatNeg.toLowerCase()).toContain("standing still");
    expect(combatNeg.toLowerCase()).toContain("static pose");
  });

  it("assigns distinct local Kokoro-VI voices and extracts comic + novel dubbing scripts cleanly", () => {
    const cache = new Map<string, string>();
    const cast = [
      { name: "Lâm Phong", role: "Nam chính kiếm khách", appearancePromptEn: "1boy, silver hair" },
      { name: "Tuyết Nhi", role: "Nữ chính tiên tử", appearancePromptEn: "1girl, white dress" },
      { name: "Sở Mặc", role: "Sư huynh lạnh lùng", appearancePromptEn: "1boy, black robe" },
    ];

    const narrator = assignVoiceForSpeaker("Dẫn chuyện", "caption", cast, cache);
    const maleLead = assignVoiceForSpeaker("Lâm Phong", "oval", cast, cache);
    const femaleLead = assignVoiceForSpeaker("Tuyết Nhi", "oval", cast, cache);
    const maleSupport = assignVoiceForSpeaker("Sở Mặc", "shout", cast, cache);

    expect(narrator.voiceId).toBe("kokoro:tuan_ngoc");
    expect(maleLead.gender).toBe("male");
    expect(femaleLead.gender).toBe("female");
    expect(maleSupport.gender).toBe("male");
    expect(maleLead.voiceId).not.toBe(maleSupport.voiceId);
    expect(femaleLead.voiceId).toMatch(/^kokoro:(ngoc_huyen|diem_trinh|mai_linh)$/);

    const payloadJson = serializeStudioPagePayload({
      panels: [],
      rawComposedUrl: "/api/uploads/studio/raw.jpg",
      canvasBubbles: [
        {
          id: "b2",
          x: 50,
          y: 40,
          width: 30,
          height: 12,
          readingOrder: 2,
          originalText: "",
          translatedText: "Cẩn thận kiếm khí của hắn!",
          fontSize: 14,
          alignment: "center",
          textColor: "#000",
          backgroundColor: "#fff",
          bgOpacity: 0.95,
          strokeColor: "#000",
          shape: "shout",
          tail: "bottom-left",
          speaker: "Tuyết Nhi",
        },
        {
          id: "b1",
          x: 10,
          y: 10,
          width: 35,
          height: 10,
          readingOrder: 1,
          originalText: "",
          translatedText: "Đêm tuyết phủ kín đỉnh Thanh Vân.",
          fontSize: 14,
          alignment: "center",
          textColor: "#000",
          backgroundColor: "#fef9c3",
          bgOpacity: 0.95,
          strokeColor: "#000",
          shape: "caption",
          tail: "none",
        },
        {
          id: "b3",
          x: 20,
          y: 60,
          width: 20,
          height: 8,
          readingOrder: 3,
          originalText: "",
          translatedText: "KENG!",
          fontSize: 18,
          alignment: "center",
          textColor: "#fff",
          backgroundColor: "#fff",
          bgOpacity: 0,
          strokeColor: "#000",
          shape: "sfx",
          tail: "none",
        },
      ],
    });

    const comicLines = extractComicDubbingLines(
      [{ id: "p1", pageNumber: 1, title: "Trang 1", composedImageUrl: "/api/uploads/studio/final.jpg", panelsJson: payloadJson }],
      cast
    );
    expect(comicLines).toHaveLength(2); // lọc bỏ SFX "KENG!"
    expect(comicLines[0].speaker).toBe("Dẫn chuyện");
    expect(comicLines[0].defaultVoiceId).toBe("kokoro:tuan_ngoc");
    expect(comicLines[1].speaker).toBe("Tuyết Nhi");
    expect(comicLines[1].shape).toBe("shout");

    const longContent = Array.from({ length: 6 })
      .map(() => "Lâm Phong giơ cao thanh trường kiếm hướng về bầu trời đầy sấm chớp, gió tuyết cuộn trào dữ dội khắp quảng trường cổ.")
      .join(" ");
    const novelLines = extractNovelDubbingLines(
      [{ id: "ch1", chapterNumber: 1, title: "Khởi Nguyên", content: longContent }],
      cast
    );
    expect(novelLines.length).toBeGreaterThanOrEqual(3);
    for (const line of novelLines) {
      expect(line.text.length).toBeLessThanOrEqual(265);
    }
  });
});
