import { describe, expect, it } from "vitest";
import {
  buildChapter4ActBeatSheet,
  extractVoicePronounBible,
  isClicheDialogueLine,
  updateContinuityLedgerFromPage,
} from "@/lib/studio/mangaka-director";
import {
  compileAnimePrompt,
  extractBreathingCombatTags,
} from "@/lib/studio/styles";
import {
  detectMetaArcPrompt,
  parseMetaArcBrief,
} from "@/lib/studio/arc-planner";
import { placeBubblesAvoidingFaces } from "@/lib/studio/bubble-placer";
import { analyzeLineContextPacing } from "@/lib/studio/dubbing";
import {
  computeFallbackPanelBounds,
  parseStudioPagePayload,
  serializeStudioPagePayload,
} from "@/lib/studio/page-payload";
import { validateAndSanitizePanelBubbles } from "@/lib/studio/comic-ai";

const BREAKOUT_PROTOCOL_BRIEF = `Hãy thiết kế kịch bản và phân khung chi tiết cho TOÀN BỘ 3 CHƯƠNG (TỔNG CỘNG 9 TRANG – 36 KHUNG TRANH) của bộ truyện hành động chiến đấu mang tên: "PHÁ VÂY HỦY DIỆT" (BREAKOUT PROTOCOL).
---
### 1. HỒ SƠ NHÂN VẬT CỐ ĐỊNH
1. **Kael (Nam, 19 tuổi – Nhân vật chính, kiếm sĩ tốc độ):**
   - Tóc đen nhọn hơi rối ướt mưa, đôi mắt màu vàng hổ phách sắc lạnh.
   - Vũ khí: Một thanh katana không vỏ bằng hợp kim đen, dọc sống lưỡi kiếm phát sáng đường mạch năng lượng màu xanh lam điện (electric cyan).
2. **Vex (Nam, 28 tuổi – Đối thủ Chương 1 & 2, chiến binh trọng giáp):**
   - Cao lớn vạm vỡ, đầu cạo ngắn màu bạc, một vết sẹo dài chạy xéo qua mắt trái.
   - Vũ khí: Hai găng tay cơ khí khổng lồ (Hydraulic Gauntlets) có lõi nhiệt năng màu đỏ rực ở khớp ngón tay.
3. **Sera (Nữ, 20 tuổi – Đồng minh xuất hiện từ Chương 2, xạ thủ trinh sát):**
   - Tóc đuôi ngựa cao màu bạc ánh xanh nhạt, mắt màu xanh ngọc.
   - Vũ khí: Súng trường năng lượng nòng dài màu xám bạc bắn ra tia laser mảnh màu xanh ngọc.
4. **Draven (Nam, 35 tuổi – Trùm cuối Chương 3, chỉ huy sát thủ):**
   - Cao gầy, tóc vuốt ngược màu trắng tuyết, mắt đỏ thẫm lạnh lùng.
   - Vũ khí: Cặp song đao cong màu đen tỏa ra luồng khói sét màu tím sẫm (dark violet).
---
### 3. MẠCH CỐT TRUYỆN 3 CHƯƠNG
#### CHƯƠNG 1: ĐÊM MƯA THÉP (Bối cảnh: Tầng thượng nhà máy luyện kim, mưa đêm sấm chớp, ánh đèn neon lạnh & tia lửa cam)
- **Trang 1 (Khung 1–4): Khai cuộc.** Kael và Vex đối diện giữa mưa tầm tã.
- **Trang 2 (Khung 5–8): Bị áp đảo.** Va chạm trực diện tóe tia lửa trắng cam.
- **Trang 3 (Khung 9–12): Phản công & Phá giáp.** Đường chém xanh lam phá nứt giáp vai Vex.
#### CHƯƠNG 2: LỐI THOÁT NGẦM (Bối cảnh: Sân ga tàu điện ngầm bỏ hoang, đèn báo động đỏ chớp tắt)
- **Trang 4 (Khung 13–16): Viện binh & Truy đuổi.** Sera xuất hiện nổ súng laser xanh ngọc.
- **Trang 5 (Khung 17–20): Hiệp đồng tác chiến.** Sera trượt dài bắn tỉa, Kael cắt đôi lính máy.
- **Trang 6 (Khung 21–24): Cắt đuôi Vex & Bóng tối xuất hiện.** Draven bước ra từ bóng tối.
#### CHƯƠNG 3: VƯỢT NGƯỠNG TỐI THƯỢNG (Bối cảnh: Cầu vượt đường sắt khổng lồ giữa bầu trời bình minh xanh tím sang cam vàng)
- **Trang 7 (Khung 25–28): Sức mạnh áp đảo.** Draven chém đứt tia laser.
- **Trang 8 (Khung 29–32): Thức tỉnh giới hạn.** Kael bộc phát lõi năng lượng xanh lam.
- **Trang 9 (Khung 33–36): Cú va chạm định mệnh.** Xanh lam điện va chạm trực diện Tím sẫm.`;

describe("V35-G1 Mangaka Core: Pronoun Bible, Continuity Ledger & Breathing Lexicon", () => {
  it("extracts Voice/Pronoun rules, fixed weapon props & lighting from Breakout Protocol brief", () => {
    const bible = extractVoicePronounBible(BREAKOUT_PROTOCOL_BRIEF);
    expect(bible.voiceProfiles.length).toBeGreaterThanOrEqual(4);
    expect(bible.pronounRules.length).toBeGreaterThanOrEqual(2);
    expect(bible.propAnchorsEn.some((p) => p.includes("electric cyan"))).toBe(true);
    expect(bible.propAnchorsEn.some((p) => p.includes("hydraulic mechanical gauntlets"))).toBe(true);
    expect(bible.lightingAnchorEn).toContain("night rain");
  });

  it("updates Living Continuity Ledger keeping last 2 real dialogues and battle physical damage", () => {
    const ledger1 = updateContinuityLedgerFromPage(null, {
      title: "Trang 1: Đêm Mưa Thép",
      episodeSummaryVi: "Kael đọ kiếm với Vex giữa mưa lớn.",
      environmentAnchorEn: "heavy night rain, steel rooftop",
      panels: [
        {
          sceneDescriptionVi: "Kael trượt dài chống tay xuống sàn ướt, áo rách tay áo phải và khóe miệng rỉ máu.",
          bubbles: [
            { speaker: "Vex", text: "Chỉ có bấy nhiêu thôi sao, nhóc?", shape: "oval" },
            { speaker: "Kael", text: "Khởi động... vừa mới xong thôi.", shape: "whisper" },
          ],
        },
      ],
    });
    expect(ledger1.lastDialogues).toHaveLength(2);
    expect(ledger1.lastDialogues[1].text).toContain("Khởi động");
    expect(ledger1.physicalStates.some((s) => /rách|máu/i.test(s.conditionVi))).toBe(true);
  });

  it("compiles breathing tags + 180-degree facing direction inside CLIP-75 budget", () => {
    const breathTags = extractBreathingCombatTags("Kael thở dốc giữa mưa lạnh, hơi thở phả khói", "", "inhale");
    expect(breathTags.length).toBeGreaterThan(0);
    const compiled = compileAnimePrompt(
      "close-up of Kael holding glowing cyan katana",
      "anime_film",
      undefined,
      "male",
      "combat",
      "1boy, fighting",
      "heavy night rain rooftop",
      [],
      {
        facingDirection: "right",
        combatPhase: "inhale",
        breathingTags: breathTags,
      }
    );
    expect(compiled.toLowerCase()).toContain("facing right");
    expect(compiled.length).toBeLessThan(520);
  });

  it("builds 4-act beat sheet across multi-page chapters without repetition", () => {
    const beats = buildChapter4ActBeatSheet("Kael đối đầu Vex và phá giáp", 4, true);
    expect(beats).toHaveLength(4);
    expect(beats[0].act).toBe("khoi");
    expect(beats[0].recommendedLayout).toBe("manga_establishing");
    expect(beats[3].act).toBe("hop");
    expect(beats[3].recommendedLayout).toBe("manga_impact_splash");
  });
});

describe("V35-G2 Arc Parser, Silent Panels & Anti-Cliche Filter", () => {
  it("parses Breakout Protocol Markdown multi-chapter brief into 3 chapters, 3 pages/ch, 4 chars", () => {
    const det = detectMetaArcPrompt(BREAKOUT_PROTOCOL_BRIEF);
    expect(det.kind).toBe("multi_chapter_brief");
    expect(det.detectedChapters).toBe(3);

    const plan = parseMetaArcBrief(BREAKOUT_PROTOCOL_BRIEF);
    expect(plan.seriesTitle).toContain("PHÁ VÂY HỦY DIỆT");
    expect(plan.totalChapters).toBe(3);
    expect(plan.pagesPerChapter).toBe(3);
    expect(plan.panelsPerPage).toBe(4);
    expect(plan.characters.map((c) => c.name)).toEqual(["Kael", "Vex", "Sera", "Draven"]);
    expect(plan.chapters[0].targetPages).toBe(3);
    expect(plan.chapters[0].colorToneVi).toContain("mưa đêm");
  });

  it("respects isSilentPanel (no forced narration box) and rejects cliche lines", () => {
    expect(isClicheDialogueLine("Ngươi không thoát được đâu!")).toBe(true);
    expect(isClicheDialogueLine("Khởi động... vừa mới xong thôi.")).toBe(false);

    const silentOut = validateAndSanitizePanelBubbles(
      [{ speaker: "Kael", text: "Câu thoại bị bỏ vì khung im lặng", shape: "oval", x: 8, y: 6, width: 42, height: 16 }],
      {
        panelIndex: 0,
        isNonHumanScene: false,
        allowedSpeakerNames: ["Kael"],
        fallbackNarrationVi: "Cận cảnh ánh mắt sắc lạnh của Kael dưới mưa.",
        isSilentPanel: true,
      }
    );
    expect(silentOut).toHaveLength(0);
  });
});

describe("V35-G3 Manga Asymmetric Layouts, Reading-Order Tails & Breathing Dubbing", () => {
  it("computes asymmetric bounds for manga_impact_splash (52% bottom splash) and persists mangakaMeta v4", () => {
    const bounds = computeFallbackPanelBounds(4, "manga_impact_splash");
    expect(bounds).toHaveLength(4);
    expect(bounds[3].hPct).toBeGreaterThanOrEqual(50);
    expect(bounds[3].wPct).toBeGreaterThanOrEqual(90);

    const serialized = serializeStudioPagePayload({
      panels: [{ panelNumber: 1, sceneDescriptionVi: "Test", isSilentPanel: true, combatPhase: "inhale" }],
      mangakaMeta: { scriptModelUsed: "gemini:flash", lightingAnchorEn: "night rain" },
    });
    const parsed = parseStudioPagePayload(serialized);
    expect(parsed.mangakaMeta?.scriptModelUsed).toBe("gemini:flash");
    expect(parsed.panels[0].isSilentPanel).toBe(true);
  });

  it("enforces reading order (bubble 1 above bubble 2) and points tails to left/right faces", () => {
    const faces = [
      { xPct: 16, yPct: 38, wPct: 16, hPct: 18 }, // Left char (Kael)
      { xPct: 68, yPct: 36, wPct: 18, hPct: 20 }, // Right char (Vex)
    ];
    const placed = placeBubblesAvoidingFaces(
      [
        { id: "b1", speaker: "Kael", speakerSide: "left", text: "Áo giáp nặng nề thế kia sao theo kịp?", shape: "oval", x: 10, y: 10, width: 40, height: 15 },
        { id: "b2", speaker: "Vex", speakerSide: "right", text: "Bắt được một lần là đủ nghiền nát!", shape: "shout", x: 50, y: 70, width: 42, height: 15 },
      ],
      faces
    );
    expect(placed[0].y).toBeLessThanOrEqual(placed[1].y);
    expect(placed[0].tail).toContain("left");
    expect(placed[1].tail).toContain("right");
  });

  it("adjusts dubbing prosody distinctly for combat breathing cues", () => {
    const inhale = analyzeLineContextPacing("Hít sâu...", "whisper", false, "inhale_pause");
    const impact = analyzeLineContextPacing("Phá giáp!", "shout", false, "shout_impact");
    expect(inhale.rateOffsetPct).toBeLessThan(0);
    expect(inhale.pauseAfterMs).toBeGreaterThan(450);
    expect(impact.rateOffsetPct).toBeGreaterThan(10);
    expect(impact.pauseAfterMs).toBeLessThan(200);
  });
});
