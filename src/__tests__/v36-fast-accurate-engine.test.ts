import { describe, expect, it } from "vitest";
import { compileAnimePrompt, estimateClipTokens } from "@/lib/studio/styles";
import { auditAndPolishMangakaBubbles, ComicScriptResult } from "@/lib/studio/comic-ai";
import { resolveEffectiveWorkerQuality } from "@/lib/studio/image-gen";

describe("V36 — Fast, Accurate & Sharp Mangaka Engine", () => {
  it("preserves full outfit, weapon, lighting, and lineart details when maxClipTokens=145 while keeping default <=75 backward-compatible", () => {
    const detailedScene =
      "young male speed swordsman with spiky wet black hair, sharp amber eyes, small bandage across nose bridge, white-silver high-collar tactical jacket with torn right sleeve, fingerless black gloves, slashing black alloy katana with glowing electric cyan circuit against towering armored rival wearing metal half-mask and massive red hydraulic gauntlets";

    const legacyShort = compileAnimePrompt(
      detailedScene,
      "cyberpunk",
      undefined,
      "male",
      "combat",
      "2boys",
      "heavy night rain on steel foundry rooftop, cold cyan neon and orange sparks",
      ["glowing electric cyan slash arc"],
      {
        facingDirection: "right",
        propAnchorEn: "black alloy katana with glowing electric cyan circuit",
        lightingAnchorEn: "cold cyan neon rim light contrasting hot orange sparks",
        breathingTags: ["rain droplets on eyelashes", "dynamic speed lines"],
      }
    );
    expect(estimateClipTokens(legacyShort)).toBeLessThanOrEqual(76);

    const longClip = compileAnimePrompt(
      detailedScene,
      "cyberpunk",
      undefined,
      "male",
      "combat",
      "2boys",
      "heavy night rain on steel foundry rooftop, cold cyan neon and orange sparks",
      ["glowing electric cyan slash arc"],
      {
        facingDirection: "right",
        propAnchorEn: "black alloy katana with glowing electric cyan circuit",
        lightingAnchorEn: "cold cyan neon rim light contrasting hot orange sparks",
        breathingTags: ["rain droplets on eyelashes", "dynamic speed lines"],
        maxClipTokens: 145,
      }
    );

    expect(estimateClipTokens(longClip)).toBeGreaterThan(75);
    expect(estimateClipTokens(longClip)).toBeLessThanOrEqual(152);
    expect(longClip.toLowerCase()).toContain("bandage across nose");
    expect(longClip.toLowerCase()).toContain("electric cyan");
    expect(longClip.toLowerCase()).toContain("steel foundry rooftop");
    expect(longClip.toLowerCase()).toContain("masterpiece");
  });

  it("repairs duplicate speaker in a 2-character tung-hứng dialogue panel and balances left/right sides", () => {
    const mockPanels: ComicScriptResult["panels"] = [
      {
        panelNumber: 2,
        aspectRatio: "3:4",
        sceneType: "character",
        subjectCountTag: "1boy, 1girl",
        cameraShot: "Medium shot",
        sceneDescriptionVi: "Sera và Kael phối hợp tác chiến dưới ga tàu ngầm",
        characterIds: ["c_sera", "c_kael"],
        imagePromptEn: "Sera and Kael back to back in dark subway",
        negativePromptEn: "",
        isSilentPanel: false,
        combatPhase: "motion",
        facingDirection: "left",
        physicalStateVi: "",
        bubbles: [
          {
            id: "b1",
            speaker: "Sera",
            text: "Cậu dọn sạch đường phía trước, tôi lo góc cao.",
            shape: "oval",
            speakerSide: "left",
            x: 8,
            y: 8,
            width: 42,
            height: 16,
          },
          {
            id: "b2",
            speaker: "Sera",
            text: "Rõ. Cứ giữ nguyên góc ngắm đó cho tôi.",
            shape: "oval",
            speakerSide: "left",
            x: 50,
            y: 26,
            width: 42,
            height: 16,
          },
        ],
      },
    ];

    const audited = auditAndPolishMangakaBubbles(mockPanels, [
      { id: "c_sera", name: "Sera" },
      { id: "c_kael", name: "Kael" },
    ]);

    expect(audited[0].bubbles[0].speaker).toBe("Sera");
    expect(audited[0].bubbles[1].speaker).toBe("Kael");
    expect(audited[0].bubbles[1].speakerSide).toBe("right");
  });

  it("strips wordy narration caption from impact panels that already have shout/SFX and trims overly wordy speech bubbles", () => {
    const longSpeech =
      "Ngươi tưởng rằng chỉ bằng vài đòn đánh tầm thường như thế này là có thể chặn được bước tiến của ta giữa cơn bão thép này sao, thật quá ngây thơ và nực cười cho một kẻ chỉ biết trốn chạy trong bóng tối suốt bao năm qua!";

    const mockPanels: ComicScriptResult["panels"] = [
      {
        panelNumber: 4,
        aspectRatio: "16:9",
        sceneType: "combat",
        subjectCountTag: "2boys, fighting",
        cameraShot: "Impact splash",
        sceneDescriptionVi: "Cú va chạm bùng nổ giữa Kael và Draven",
        characterIds: ["c_kael", "c_draven"],
        imagePromptEn: "Kael and Draven blades clashing",
        negativePromptEn: "",
        isSilentPanel: false,
        combatPhase: "impact",
        facingDirection: "front",
        physicalStateVi: "",
        bubbles: [
          {
            id: "cap1",
            speaker: "Dẫn chuyện",
            text: "Cú va chạm kinh thiên động địa giữa hai nguồn năng lượng khiến toàn bộ cây cầu sắt rung chuyển dữ dội chưa từng thấy.",
            shape: "caption",
            x: 6,
            y: 6,
            width: 50,
            height: 16,
          },
          {
            id: "sh1",
            speaker: "Draven",
            text: longSpeech,
            shape: "shout",
            x: 12,
            y: 24,
            width: 46,
            height: 18,
          },
          {
            id: "sfx1",
            speaker: "",
            text: "KENG—!!",
            shape: "sfx",
            x: 62,
            y: 12,
            width: 24,
            height: 12,
          },
        ],
      },
    ];

    const audited = auditAndPolishMangakaBubbles(mockPanels, [
      { id: "c_kael", name: "Kael" },
      { id: "c_draven", name: "Draven" },
    ]);

    // Long caption removed on impact panel with shout + sfx
    expect(audited[0].bubbles.some((b) => b.shape === "caption")).toBe(false);
    // Wordy speech bubble trimmed cleanly <= 135 chars
    const shout = audited[0].bubbles.find((b) => b.shape === "shout");
    expect(shout).toBeDefined();
    expect(shout!.text.length).toBeLessThanOrEqual(135);
    // SFX preserved untouched
    expect(audited[0].bubbles.find((b) => b.shape === "sfx")?.text).toBe("KENG—!!");
  });

  it("V43.3: promotes default fast mode to ultra (22-step DPM++ + Face Detailer) on >=16GB Cloud GPU while protecting 8GB local RTX 4060", () => {
    expect(resolveEffectiveWorkerQuality("fast", { vramTotalMb: 20019 })).toBe("ultra");
    expect(resolveEffectiveWorkerQuality("draft", { vramTotalMb: 20019 })).toBe("draft");
    expect(resolveEffectiveWorkerQuality("ultra", { vramTotalMb: 20019 })).toBe("ultra");
    expect(resolveEffectiveWorkerQuality("fast", { vramTotalMb: 8188 })).toBe("fast");
    expect(resolveEffectiveWorkerQuality("fast", null)).toBe("fast");
  });

  it("V43.3: prioritizes concrete action before long character description in combat scenes so CLIP Chunk 1 preserves the action", () => {
    const longCharDesc =
      "long flowing silver hair, intricate golden embroidered white hanfu robe with jade waist pendant and embroidered silk sleeves";
    const actionCore = "leaping midair slashing downward with glowing purple lightning sword";
    const compiled = compileAnimePrompt(
      actionCore,
      "manhua_xianxia",
      longCharDesc,
      "male",
      "combat",
      "1boy",
      "snowy temple roof at night",
      [],
      { maxClipTokens: 145 }
    ).toLowerCase();

    const actionPos = compiled.indexOf("leaping midair slashing downward");
    const charPos = compiled.indexOf("long flowing silver hair");
    expect(actionPos).toBeGreaterThan(-1);
    expect(charPos).toBeGreaterThan(-1);
    expect(actionPos).toBeLessThan(charPos);
  });
});
