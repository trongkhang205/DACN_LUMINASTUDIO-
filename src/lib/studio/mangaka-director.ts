import { z } from "zod";
import type { PageLayoutTemplate } from "@/lib/studio/page-composer";

export type CombatBreathingPhase = "inhale" | "motion" | "impact" | "exhale";
export type FacingDirection = "left" | "right" | "front" | "none";
export type BreathEmotionCue =
  | "inhale_pause"
  | "panting_fast"
  | "calm_exhale"
  | "whisper"
  | "shout_impact"
  | "tense_low"
  | "normal";

export const PronounRuleSchema = z.object({
  speaker: z.string().min(1).max(60),
  listener: z.string().min(1).max(60),
  selfPronoun: z.string().min(1).max(30),
  otherPronoun: z.string().min(1).max(30),
  toneVi: z.string().max(120).optional().default(""),
});

export type PronounRule = z.infer<typeof PronounRuleSchema>;

export const CharacterVoiceProfileSchema = z.object({
  name: z.string().min(1).max(60),
  speechStyleVi: z.string().max(240).optional().default(""),
  verbalHabitVi: z.string().max(140).optional().default(""),
  elementOrSkillVi: z.string().max(160).optional().default(""),
  weaponOrPropVi: z.string().max(180).optional().default(""),
});

export type CharacterVoiceProfile = z.infer<typeof CharacterVoiceProfileSchema>;

export const VoicePronounBibleSchema = z.object({
  pronounRules: z.array(PronounRuleSchema).max(20).default([]),
  voiceProfiles: z.array(CharacterVoiceProfileSchema).max(12).default([]),
  propAnchorsEn: z.array(z.string().max(160)).max(8).default([]),
  lightingAnchorEn: z.string().max(220).optional().default(""),
});

export type VoicePronounBible = z.infer<typeof VoicePronounBibleSchema>;

export const LivingContinuityLedgerSchema = z.object({
  locationVi: z.string().max(220).optional().default(""),
  weatherAndLightVi: z.string().max(220).optional().default(""),
  physicalStates: z
    .array(
      z.object({
        character: z.string().max(60),
        conditionVi: z.string().max(180),
      })
    )
    .max(10)
    .default([]),
  activePropsVi: z.array(z.string().max(120)).max(8).default([]),
  lastDialogues: z
    .array(
      z.object({
        speaker: z.string().max(60),
        text: z.string().max(180),
      })
    )
    .max(4)
    .default([]),
  openHookVi: z.string().max(260).optional().default(""),
  completedBeatsVi: z.array(z.string().max(220)).max(12).default([]),
});

export type LivingContinuityLedger = z.infer<typeof LivingContinuityLedgerSchema>;

export interface PageBeatPlan {
  pageNumber: number;
  act: "khoi" | "thua" | "chuyen" | "hop";
  actLabelVi: string;
  goalVi: string;
  recommendedLayout: PageLayoutTemplate;
  encourageSilentPanel: boolean;
  combatFocus: boolean;
}

export interface StoredMangakaMeta {
  voiceBible?: VoicePronounBible | null;
  continuityLedger?: LivingContinuityLedger | null;
  scriptModelUsed?: string | null;
  lightingAnchorEn?: string | null;
  propAnchorsEn?: string[];
}

const CLICHE_DIALOGUE_PATTERNS: RegExp[] = [
  /^(ngươi|mày|hắn)\s+không\s+thoát\s+(được\s+)?đâu[.!]*$/i,
  /^hãy\s+xem\s+(đây|sức\s+mạnh\s+của\s+ta)[.!]*$/i,
  /^chết\s+đi[!.]*$/i,
  /^thật\s+(đáng\s+sợ|mạnh\s+mẽ|kinh\s+khủng)[.!]*$/i,
  /^ta\s+sẽ\s+không\s+(thua|bỏ\s+cuộc)[.!]*$/i,
  /^lực\s+lượng\s+này\s+thật\s+(mạnh|khủng\s+khiếp)[.!]*$/i,
  /^đến\s+lượt\s+ta\s+rồi[.!]*$/i,
];

/**
 * Kiểm tra câu thoại sáo rỗng rập khuôn thường do model nhỏ tự bịa.
 */
export function isClicheDialogueLine(text: string): boolean {
  const clean = (text || "").trim().replace(/[“”"'…]+/g, "").trim();
  if (!clean) return true;
  return CLICHE_DIALOGUE_PATTERNS.some((rx) => rx.test(clean));
}

/**
 * [V35-G1] Bóc tách nhanh Hồ Sơ Giọng Nói, Bảng Xưng Hô & Đạo Cụ Chủ Chốt từ đề cương / mô tả nhân vật.
 * Hoạt động tất định (0ms, không tốn LLM) làm khung neo chuẩn ngay từ đầu cho mọi chế độ!
 */
export function extractVoicePronounBible(
  sourceTextVi: string,
  castList?: Array<{ name: string; role?: string | null; personality?: string | null; appearancePromptEn?: string | null }>
): VoicePronounBible {
  const text = (sourceTextVi || "").replace(/\r\n/g, "\n");
  const voiceProfiles: CharacterVoiceProfile[] = [];
  const pronounRules: PronounRule[] = [];
  const propAnchorsEn: string[] = [];

  const seenNames = new Set<string>();
  const addProfile = (p: CharacterVoiceProfile) => {
    const key = p.name.trim().toLowerCase();
    if (!key || seenNames.has(key)) return;
    seenNames.add(key);
    voiceProfiles.push(p);
  };

  for (const c of castList || []) {
    if (!c?.name) continue;
    addProfile({
      name: c.name.trim(),
      speechStyleVi: (c.personality || "").slice(0, 180),
      verbalHabitVi: "",
      elementOrSkillVi: "",
      weaponOrPropVi: (c.appearancePromptEn || "").slice(0, 140),
    });
  }

  // Bóc nhân vật dạng đánh số Markdown: `1. **Kael (Nam, 19 tuổi – ...):**` kèm các dòng con `   - ...`
  const numberedCharRe = /(?:^|\n)\s*\d+\.\s*\*\*([^*(\n]{2,45})(?:\s*\(([^)\n]{2,90})\))?\s*[:：]?\*\*\s*[:：]?([\s\S]*?)(?=\n\s*\d+\.\s*\*\*|\n\s*#{2,4}\s|\n\s*---|$)/g;
  let nm: RegExpExecArray | null;
  while ((nm = numberedCharRe.exec(text)) !== null) {
    const name = nm[1].replace(/[:：]\s*$/, "").trim();
    const meta = (nm[2] || "").trim();
    const body = (nm[3] || "").replace(/\s*\n\s*/g, " ").trim();
    if (!name || /^(chương|trang|khung|hồ sơ|yêu cầu|mạch cốt truyện)/i.test(name)) continue;
    const weaponMatch = body.match(/Vũ\s*khí\s*[:：]\s*([^.\n]+)/i);
    addProfile({
      name,
      speechStyleVi: meta || body.slice(0, 160),
      verbalHabitVi: "",
      elementOrSkillVi: body.slice(0, 140),
      weaponOrPropVi: weaponMatch ? weaponMatch[1].trim().slice(0, 160) : "",
    });
  }

  // Bóc nhân vật dạng gạch đầu dòng: `- Ông lão Hàn (68 tuổi): ...`
  const bulletCharRe = /(?:^|\n)\s*[-*•]\s*(?:\*\*)?([^:：\n]{2,42})(?:\*\*)?\s*[:：]\s*([^\n]{15,360})/g;
  let bm: RegExpExecArray | null;
  while ((bm = bulletCharRe.exec(text)) !== null) {
    const rawName = bm[1].replace(/\*\*/g, "").trim();
    const desc = bm[2].trim();
    if (/^(tên|cấu trúc|độ dài|tông màu|nhịp điệu|chương|trang|khung|bối cảnh|vũ khí|hình ảnh|lời thoại|sfx|hiệu ứng|image prompt)/i.test(rawName)) {
      continue;
    }
    const cleanName = rawName.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (cleanName.length >= 2) {
      addProfile({
        name: cleanName,
        speechStyleVi: desc.slice(0, 180),
        verbalHabitVi: "",
        elementOrSkillVi: desc.slice(0, 140),
        weaponOrPropVi: "",
      });
    }
  }

  // Suy luận tự động các cặp xưng hô chuẩn văn hóa tiếng Việt theo vai vế / độ tuổi / quan hệ
  const lower = text.toLowerCase();
  const findByPattern = (rx: RegExp) =>
    voiceProfiles.find((v) => rx.test(`${v.name} ${v.speechStyleVi} ${v.elementOrSkillVi}`.toLowerCase()));

  const elderChar = findByPattern(/(ông lão|trưởng lão|sư phụ|lão giả|6[0-9]\s*tuổi|7[0-9]\s*tuổi)/i);
  const youngLead = voiceProfiles.find(
    (v) => v !== elderChar && /(chính|protagonist|1[4-9]\s*tuổi|20\s*tuổi|aang|kael|thiếu niên)/i.test(`${v.name} ${v.speechStyleVi}`.toLowerCase())
  ) || voiceProfiles[0];
  const rivalOrBoss = voiceProfiles.find(
    (v) => v !== youngLead && v !== elderChar && /(đối thủ|trùm|chỉ huy|sát thủ|sư đệ|antagonist|vex|draven|kren)/i.test(`${v.name} ${v.speechStyleVi}`.toLowerCase())
  );
  const allyChar = voiceProfiles.find(
    (v) => v !== youngLead && v !== elderChar && v !== rivalOrBoss
  );

  if (youngLead && elderChar) {
    pronounRules.push({
      speaker: youngLead.name,
      listener: elderChar.name,
      selfPronoun: "cháu",
      otherPronoun: "ông",
      toneVi: "lễ phép, kính trọng nhưng chân thành",
    });
    pronounRules.push({
      speaker: elderChar.name,
      listener: youngLead.name,
      selfPronoun: "ta",
      otherPronoun: "cháu / các ngươi",
      toneVi: "trầm tĩnh, điềm đạm, sâu sắc",
    });
  }

  if (elderChar && rivalOrBoss && /sư\s*(huynh|đệ)/i.test(lower)) {
    pronounRules.push({
      speaker: rivalOrBoss.name,
      listener: elderChar.name,
      selfPronoun: "ta",
      otherPronoun: "sư huynh",
      toneVi: "lạnh lùng, cay nghiệt, khiêu khích",
    });
  }

  if (youngLead && rivalOrBoss) {
    const isModernSciFi = /(katana|laser|exosuit|cyber|tàu điện|súng|thép|neon|chiến thuật)/i.test(lower);
    pronounRules.push({
      speaker: youngLead.name,
      listener: rivalOrBoss.name,
      selfPronoun: isModernSciFi ? "tôi" : "ta",
      otherPronoun: isModernSciFi ? "ngươi / hắn" : "ngươi",
      toneVi: "sắc bén, quyết liệt, không khoan nhượng",
    });
    pronounRules.push({
      speaker: rivalOrBoss.name,
      listener: youngLead.name,
      selfPronoun: "ta",
      otherPronoun: isModernSciFi ? "nhóc / ngươi" : "ngươi",
      toneVi: "ngạo mạn, áp đảo, lạnh gắt",
    });
  }

  if (youngLead && allyChar) {
    pronounRules.push({
      speaker: youngLead.name,
      listener: allyChar.name,
      selfPronoun: "tôi",
      otherPronoun: "cậu / cô",
      toneVi: "ăn ý, phối hợp nhanh, tin tưởng",
    });
    pronounRules.push({
      speaker: allyChar.name,
      listener: youngLead.name,
      selfPronoun: "tôi",
      otherPronoun: "cậu / anh",
      toneVi: "gọn gàng, thực tế, sắc sảo",
    });
  }

  // Trích xuất Đạo cụ & Vũ khí cố định (Prop Anchors EN)
  const propMap: Array<{ rx: RegExp; tag: string }> = [
    { rx: /(katana.*xanh\s*lam|electric\s*cyan|mạch năng lượng.*xanh)/i, tag: "black alloy katana with glowing electric cyan energy circuit along blade" },
    { rx: /(găng tay.*(cơ khí|thủy lực)|hydraulic gauntlets)/i, tag: "massive black hydraulic mechanical gauntlets with glowing red thermal cores" },
    { rx: /(súng trường.*(năng lượng|laser)|tia laser.*xanh ngọc)/i, tag: "sleek silver-grey long barrel energy sniper rifle firing emerald cyan laser" },
    { rx: /(song đao.*tím|dark violet|khói sét.*tím)/i, tag: "pair of curved black twin blades wreathed in dark violet lightning smoke" },
    { rx: /(đèn lồng.*đồng)/i, tag: "small hand-forged bronze lantern glowing with warm flame inside" },
    { rx: /(băng phách kiếm|kiếm băng)/i, tag: "translucent crystalline ice spirit sword radiating frost mist" },
    { rx: /(gậy.*khí thuật)/i, tag: "wooden airbender glider staff" },
    { rx: /(lò rèn|xưởng rèn)/i, tag: "glowing warm orange blacksmith forge hearth" },
  ];
  for (const pm of propMap) {
    if (pm.rx.test(text) && !propAnchorsEn.includes(pm.tag)) {
      propAnchorsEn.push(pm.tag);
    }
  }

  // Bóc ánh sáng & tông màu chủ đạo
  let lightingAnchorEn = "";
  if (/(mưa đêm|tầng thượng|nhà máy luyện kim|neon lạnh|tia lửa cam)/i.test(text)) {
    lightingAnchorEn = "heavy night rain, steel industrial rooftop, cold cyan neon rim light contrasting hot orange sparks";
  } else if (/(ga tàu điện ngầm|đèn báo động đỏ|hành lang)/i.test(text)) {
    lightingAnchorEn = "dark abandoned subway tunnel, flashing crimson alarm lights, heavy shadows and blue smoke";
  } else if (/(cầu vượt.*bình minh|bình minh.*xanh tím.*cam vàng)/i.test(text)) {
    lightingAnchorEn = "massive railway overpass at dawn, sky transitioning from violet blue to blazing golden orange sunrise";
  } else if (/(mưa.*lò rèn|xám xanh.*cam ấm)/i.test(text)) {
    lightingAnchorEn = "cold grey-blue torrential rain contrasting warm amber forge firelight";
  }

  return {
    pronounRules: pronounRules.slice(0, 12),
    voiceProfiles: voiceProfiles.slice(0, 8),
    propAnchorsEn: propAnchorsEn.slice(0, 5),
    lightingAnchorEn,
  };
}

/**
 * [V35-G1] Lập Dàn Ý 4 Hồi (Khởi – Thừa – Chuyển – Hợp) cho toàn bộ N trang của 1 chương
 * để mỗi trang giữ 1 chức năng điện ảnh riêng, KHÔNG BAO GIỜ bị lặp cảnh!
 */
export function buildChapter4ActBeatSheet(
  chapterSummaryVi: string,
  totalPages: number,
  isActionHeavy = true
): PageBeatPlan[] {
  const pages = Math.max(1, Math.min(8, Math.floor(totalPages || 1)));
  if (pages === 1) {
    return [
      {
        pageNumber: 1,
        act: "chuyen",
        actLabelVi: "Khởi → Cao Trào Trọn Vẹn",
        goalVi: chapterSummaryVi.slice(0, 260) || "Mở cảnh ấn tượng, xây xung đột và chốt cao trào giàu cảm xúc.",
        recommendedLayout: isActionHeavy ? "manga_impact_splash" : "manga_establishing",
        encourageSilentPanel: true,
        combatFocus: isActionHeavy,
      },
    ];
  }

  const plans: PageBeatPlan[] = [];
  for (let p = 1; p <= pages; p++) {
    const ratio = p / pages;
    if (p === 1) {
      plans.push({
        pageNumber: p,
        act: "khoi",
        actLabelVi: "Hồi 1: Khởi (Mở bối cảnh & Thiết lập xung đột)",
        goalVi: "Mở toàn cảnh thiết lập không khí, giới thiệu nhân vật đúng vị trí và khơi mào tình huống căng thẳng đầu tiên.",
        recommendedLayout: "manga_establishing",
        encourageSilentPanel: true,
        combatFocus: false,
      });
    } else if (p === pages) {
      plans.push({
        pageNumber: p,
        act: "hop",
        actLabelVi: "Hồi 4: Hợp (Bùng nổ quyết định & Dư chấn / Móc câu)",
        goalVi: "Đẩy cao trào quyết định (hoặc đòn kết thúc Splash lớn), hạ nhịp thở dư chấn và để lại câu thoại đắt giá mở sang chương/trang tiếp.",
        recommendedLayout: isActionHeavy ? "manga_impact_splash" : "manga_establishing",
        encourageSilentPanel: true,
        combatFocus: isActionHeavy,
      });
    } else if (ratio <= 0.55) {
      plans.push({
        pageNumber: p,
        act: "thua",
        actLabelVi: "Hồi 2: Thừa (Đào sâu đối thoại / Áp lực leo thang)",
        goalVi: "Phát triển tương tác nhân vật, lộ manh mối/chiêu thức hoặc rơi vào thế bất lợi buộc phải phản ứng.",
        recommendedLayout: isActionHeavy ? "manga_dialogue_rhythm" : "manga_dialogue_rhythm",
        encourageSilentPanel: false,
        combatFocus: isActionHeavy,
      });
    } else {
      plans.push({
        pageNumber: p,
        act: "chuyen",
        actLabelVi: "Hồi 3: Chuyển (Đảo chiều / Phản công / Biến cố bất ngờ)",
        goalVi: "Xoay chuyển cục diện, áp dụng 4 Nhịp Thở Chiến Đấu (Hít sâu → Xuất chiêu → Va chạm lớn → Dư chấn).",
        recommendedLayout: isActionHeavy ? "manga_impact_splash" : "manga_dynamic",
        encourageSilentPanel: true,
        combatFocus: isActionHeavy,
      });
    }
  }
  return plans;
}

/**
 * [V35-G1] Cập nhật Sổ Trí Nhớ Sống từ dữ liệu THẬT của trang vừa sinh
 * (giữ 2 câu thoại cuối thật, dấu vết cơ thể / áo rách / ướt mưa, đạo cụ, và móc câu mở).
 */
export function updateContinuityLedgerFromPage(
  prevLedger: LivingContinuityLedger | null | undefined,
  pageScript: {
    title?: string;
    episodeSummaryVi?: string;
    environmentAnchorEn?: string;
    panels: Array<{
      sceneDescriptionVi?: string;
      physicalStateVi?: string;
      bubbles?: Array<{ speaker?: string; text?: string; shape?: string }>;
    }>;
  }
): LivingContinuityLedger {
  const base: LivingContinuityLedger = prevLedger
    ? {
        locationVi: prevLedger.locationVi || "",
        weatherAndLightVi: prevLedger.weatherAndLightVi || "",
        physicalStates: [...(prevLedger.physicalStates || [])],
        activePropsVi: [...(prevLedger.activePropsVi || [])],
        lastDialogues: [],
        openHookVi: prevLedger.openHookVi || "",
        completedBeatsVi: [...(prevLedger.completedBeatsVi || [])],
      }
    : {
        locationVi: "",
        weatherAndLightVi: "",
        physicalStates: [],
        activePropsVi: [],
        lastDialogues: [],
        openHookVi: "",
        completedBeatsVi: [],
      };

  const spokenLines: Array<{ speaker: string; text: string }> = [];
  const stateMap = new Map<string, string>();
  for (const ps of base.physicalStates) {
    stateMap.set(ps.character.toLowerCase(), ps.conditionVi);
  }

  for (const panel of pageScript.panels || []) {
    const desc = (panel.sceneDescriptionVi || "").trim();
    if (panel.physicalStateVi && panel.physicalStateVi.trim()) {
      stateMap.set("cảnh/nhân vật", panel.physicalStateVi.trim().slice(0, 160));
    }
    // Tự phát hiện dấu vết chiến đấu bền vững để kế thừa sang trang sau
    if (/(rách tay áo|rách áo|chém nứt|nứt giáp|rỉ máu|ướt sũng|thở dốc|bị thương)/i.test(desc)) {
      const m = desc.match(/([^.,;]*(?:rách tay áo|rách áo|chém nứt|nứt giáp|rỉ máu|ướt sũng|thở dốc|bị thương)[^.,;]*)/i);
      if (m && m[1]) {
        stateMap.set("dấu vết mới nhất", m[1].trim().slice(0, 160));
      }
    }
    for (const b of panel.bubbles || []) {
      const txt = (b.text || "").trim();
      if (!txt || b.shape === "sfx") continue;
      spokenLines.push({
        speaker: (b.speaker || "Dẫn chuyện").trim(),
        text: txt.slice(0, 160),
      });
    }
  }

  const lastPanelDesc =
    pageScript.panels?.[pageScript.panels.length - 1]?.sceneDescriptionVi?.trim() || "";
  if (pageScript.episodeSummaryVi?.trim()) {
    base.completedBeatsVi = [...base.completedBeatsVi, pageScript.episodeSummaryVi.trim().slice(0, 200)].slice(-8);
  } else if (pageScript.title?.trim()) {
    base.completedBeatsVi = [...base.completedBeatsVi, pageScript.title.trim().slice(0, 160)].slice(-8);
  }

  base.lastDialogues = spokenLines.slice(-2);
  base.physicalStates = Array.from(stateMap.entries())
    .map(([character, conditionVi]) => ({ character, conditionVi }))
    .slice(-6);
  if (lastPanelDesc) {
    base.openHookVi = lastPanelDesc.slice(0, 220);
  }
  if (pageScript.environmentAnchorEn?.trim()) {
    base.weatherAndLightVi = pageScript.environmentAnchorEn.trim().slice(0, 180);
  }

  return base;
}

export function formatVoiceBibleForPrompt(bible?: VoicePronounBible | null): string {
  if (!bible) return "";
  const lines: string[] = [];
  if (Array.isArray(bible.pronounRules) && bible.pronounRules.length > 0) {
    lines.push("BẢNG XƯNG HÔ & KHẨU KHÍ BẮT BUỘC (GIỮ NHẤT QUÁN 100%):");
    for (const r of bible.pronounRules.slice(0, 8)) {
      lines.push(
        `- ${r.speaker} nói với ${r.listener}: xưng "${r.selfPronoun}", gọi "${r.otherPronoun}"${
          r.toneVi ? ` (${r.toneVi})` : ""
        }.`
      );
    }
  }
  if (Array.isArray(bible.propAnchorsEn) && bible.propAnchorsEn.length > 0) {
    lines.push(`ĐẠO CỤ / VŨ KHÍ CỐ ĐỊNH PHẢI GIỮ NGUYÊN: ${bible.propAnchorsEn.join(" ; ")}`);
  }
  if (bible.lightingAnchorEn) {
    lines.push(`NEO ÁNH SÁNG & TÔNG MÀU CẢNH: ${bible.lightingAnchorEn}`);
  }
  return lines.join("\n");
}

export function formatContinuityLedgerForPrompt(ledger?: LivingContinuityLedger | null): string {
  if (!ledger) return "";
  const lines: string[] = [];
  if (Array.isArray(ledger.completedBeatsVi) && ledger.completedBeatsVi.length > 0) {
    lines.push(`DIỄN BIẾN ĐÃ XẢY RA (KHÔNG LẶP LẠI): ${ledger.completedBeatsVi.slice(-3).join(" → ")}`);
  }
  if (Array.isArray(ledger.physicalStates) && ledger.physicalStates.length > 0) {
    lines.push(
      `TRẠNG THÁI CƠ THỂ & DẤU VẾT ĐANG CÓ (BẮT BUỘC KẾ THỪA): ${ledger.physicalStates
        .map((s) => `${s.character}: ${s.conditionVi}`)
        .join(" | ")}`
    );
  }
  if (Array.isArray(ledger.lastDialogues) && ledger.lastDialogues.length > 0) {
    lines.push(
      `CÂU THOẠI CUỐI TRANG/CHƯƠNG TRƯỚC (HÃY NỐI NHỊP TRỰC TIẾP): ${ledger.lastDialogues
        .map((d) => `${d.speaker}: "${d.text}"`)
        .join(" / ")}`
    );
  }
  if (ledger.openHookVi) {
    lines.push(`TÌNH HUỐNG NGAY TRƯỚC KHI MỞ TRANG NÀY: ${ledger.openHookVi}`);
  }
  return lines.join("\n");
}
