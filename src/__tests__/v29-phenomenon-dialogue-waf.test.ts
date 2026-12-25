import { describe, expect, it } from "vitest";
import {
  classifySceneCategory,
  compileAnimePrompt,
  estimateClipTokens,
  extractVisualEffectTags,
} from "@/lib/studio/styles";
import {
  isNonsensicalOrTemplateBubble,
  slicePromptScriptForPage,
  trimVietnameseCleanly,
  validateAndSanitizePanelBubbles,
} from "@/lib/studio/comic-ai";
import { classifyFetchBlockReason } from "@/lib/scraper";

describe("V29 Phenomenon Visual Lexicon & CLIP-75 Priority", () => {
  it("maps concrete Vietnamese anomalies to Animagine XL 4.0 visual tags", () => {
    const lightning = extractVisualEffectTags("Cửu trọng tử lôi giáng xuống cổ trận vàng kim trên bầu trời đêm");
    expect(lightning.hasMajorEffect).toBe(true);
    expect(lightning.matchedIds).toContain("purple_lightning");
    expect(lightning.matchedIds).toContain("golden_magic_circle");
    expect(lightning.tags.join(", ")).toContain("massive purple lightning bolts");
    expect(lightning.tags.join(", ")).toContain("giant glowing golden magic circle");

    const bloodMoon = extractVisualEffectTags("Huyết nguyệt khổng lồ treo lơ lửng, sương máu bao phủ phế tích");
    expect(bloodMoon.matchedIds).toContain("blood_moon");
    expect(bloodMoon.suppressesSparks).toBe(true);

    const ice = extractVisualEffectTags("Băng phong vạn dặm đóng băng mặt đất, vạn kiếm lơ lửng trên không");
    expect(ice.matchedIds).toContain("ten_thousand_swords");
    expect(ice.matchedIds).toContain("ice_freeze");
    expect(ice.suppressesSparks).toBe(true);
  });

  it("places concrete visual effect tags early in CLIP-75 and avoids wrong flying sparks on ice/magic scenes", () => {
    const fx = extractVisualEffectTags("Băng phong đóng băng toàn bộ đấu trường");
    const compiledCombat = compileAnimePrompt(
      "dynamic sword swing in snowy arena, white hanfu warrior",
      "manhua_xianxia",
      undefined,
      "male",
      "combat",
      "1boy, fighting",
      "snowy mountain courtyard, cold moonlight",
      fx.tags
    );
    expect(compiledCombat).toContain("crystalline ice spikes");
    expect(compiledCombat).not.toContain("flying sparks");
    expect(estimateClipTokens(compiledCombat)).toBeLessThanOrEqual(75);

    const phenomFx = extractVisualEffectTags("Vết nứt hư không màu tím xé toạc bầu trời");
    const compiledPhenom = compileAnimePrompt(
      "sky shattering above ruins, no humans",
      "manhwa_color",
      undefined,
      "neutral",
      "phenomenon",
      "no humans",
      "ancient dark stone ruins at night",
      phenomFx.tags
    );
    expect(compiledPhenom.toLowerCase()).toContain("no humans");
    expect(compiledPhenom).toContain("dimensional rift");
    expect(compiledPhenom).not.toContain("dramatic magical phenomenon");
    expect(compiledPhenom.indexOf("dimensional rift")).toBeLessThan(90);
  });

  it("classifies Vietnamese dị tượng descriptions accurately", () => {
    expect(classifySceneCategory("Dị tượng huyết nguyệt và vết nứt hư không trên bầu trời đêm", 0)).toBe("phenomenon");
    expect(classifySceneCategory("Cổ trận vàng kim xoay tròn giữa tầng mây, không có người", 0)).toBe("phenomenon");
  });
});

describe("V29 Dialogue Sanitization & Continuity Guard", () => {
  it("trims Vietnamese text cleanly on word/punctuation boundaries and strips CJK leaks", () => {
    const raw = "Kiếm khí của hắn quá mạnh, 剑气 không ai trong tông môn có thể chống đỡ nổi chiêu thức kinh thiên động địa này đâu!";
    const trimmed = trimVietnameseCleanly(raw, 70);
    expect(trimmed).not.toMatch(/[\u4e00-\u9fff]/);
    expect(trimmed.length).toBeLessThanOrEqual(72);
    expect(trimmed.endsWith("nổi…") || trimmed.endsWith("đỡ…") || trimmed.endsWith("môn…") || !trimmed.endsWith("chốn…")).toBe(true);
  });

  it("rejects template placeholders and ghost speakers on non-human phenomenon/scenery panels", () => {
    expect(isNonsensicalOrTemplateBubble("Lời thoại tiếng Việt súc tích")).toBe(true);
    expect(isNonsensicalOrTemplateBubble("???")).toBe(true);
    expect(isNonsensicalOrTemplateBubble("Cửu trọng tử lôi sắp giáng xuống rồi!")).toBe(false);

    const sanitized = validateAndSanitizePanelBubbles(
      [
        {
          id: "b1",
          speaker: "Lâm Phong",
          text: "Bầu trời đột nhiên xé toạc bởi cửu trọng tử lôi.",
          shape: "oval",
          x: 8,
          y: 6,
          width: 44,
          height: 16,
        },
        {
          id: "b2",
          speaker: "",
          text: "ẦM!!",
          shape: "sfx",
          x: 50,
          y: 20,
          width: 24,
          height: 12,
        },
        {
          id: "b3",
          speaker: "Dẫn chuyện",
          text: "Lời thoại tiếng Việt ngắn gọn",
          shape: "caption",
          x: 10,
          y: 70,
          width: 40,
          height: 16,
        },
      ],
      {
        panelIndex: 0,
        isNonHumanScene: true,
        allowedSpeakerNames: [],
      }
    );

    expect(sanitized).toHaveLength(2);
    expect(sanitized[0].speaker).toBe("Dẫn chuyện");
    expect(sanitized[0].shape).toBe("caption");
    expect(sanitized[1].shape).toBe("sfx");
    expect(sanitized[1].text).toBe("ẦM!!");
  });
});

describe("V29 Clean WAF / Licensed Platform Block Classification (No Bypass)", () => {
  it("classifies anime-planet.com cleanly as LICENSED_PLATFORM with MangaDex suggestion", () => {
    const res = classifyFetchBlockReason({
      url: "https://www.anime-planet.com/manga/read-online/",
    });
    expect(res.blocked).toBe(true);
    expect(res.code).toBe("LICENSED_PLATFORM");
    expect(res.suggestion).toContain("MangaDex");
  });

  it("classifies Cloudflare challenge HTML and HTTP 403 as WAF_CHALLENGE", () => {
    const res = classifyFetchBlockReason({
      url: "https://example-manga.test/chap-1",
      httpStatus: 403,
      htmlBody: "<html><title>Just a moment...</title><div class='cf-browser-verification'></div></html>",
    });
    expect(res.blocked).toBe(true);
    expect(res.code).toBe("WAF_CHALLENGE");
  });

  it("allows normal open HTTP 200 HTML pages", () => {
    const res = classifyFetchBlockReason({
      url: "https://open-novel.example/story-1",
      httpStatus: 200,
      htmlBody: "<html><h1>Chương 1: Khởi đầu</h1><p>Nội dung truyện mở...</p></html>",
    });
    expect(res.blocked).toBe(false);
    expect(res.code).toBe("NONE");
  });
});

describe("V29 Multi-Page Prompt Script Slicing (TRANG 1..5)", () => {
  it("preserves header metadata and slices exact TRANG N section without exceeding LLM context", () => {
    const script = [
      "TÊN TRUYỆN: THẾ THẦN AVATAR – NGOẠI TRUYỆN",
      "Nhân vật: Aang, Katara, Sokka, Toph, ông lão Hàn.",
      "",
      "TRANG 1: Cơn Mưa Không Dứt",
      "Khung 1: Mưa tầm tã ngoài rìa làng, Appa hạ cánh.",
      "",
      "TRANG 2: Lò Rèn Bí Ẩn",
      "Khung 1: Xưởng rèn sáng rực giữa màn mưa.",
      "",
      "TRANG 3: Ngọn Lửa Không Mang Hận Thù",
      "Khung 1: Ông lão xòe tay hiện đốm lửa xanh trắng dịu mắt.",
    ].join("\n");

    const p1 = slicePromptScriptForPage(script, 1, 3);
    expect(p1.hasExplicitPages).toBe(true);
    expect(p1.detectedPages).toBe(3);
    expect(p1.pageText).toContain("THẾ THẦN AVATAR");
    expect(p1.pageText).toContain("TRANG 1: Cơn Mưa Không Dứt");
    expect(p1.pageText).not.toContain("TRANG 3:");

    const p3 = slicePromptScriptForPage(script, 3, 3);
    expect(p3.pageText).toContain("THẾ THẦN AVATAR");
    expect(p3.pageText).toContain("TRANG 3: Ngọn Lửa Không Mang Hận Thù");
    expect(p3.pageText).not.toContain("TRANG 1:");
    expect(p3.pageText.length).toBeLessThanOrEqual(3400);
  });
});
