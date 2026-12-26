import { z } from "zod";
import { askGemini, getLastAIProviderUsed } from "@/lib/gemini";
import {
  buildNegativePrompt,
  classifySceneCategory,
  compileAnimePrompt,
  detectExplicitScriptPages,
  detectGenderHint,
  extractBreathingCombatTags,
  extractCharacterTraitsForScene,
  extractVisualEffectTags,
  getArtStyleById,
  isSceneryOrCreatureOnlyPrompt,
  SceneCategory,
  stripCompiledPromptNoise,
} from "@/lib/studio/styles";
import {
  buildChapter4ActBeatSheet,
  extractVoicePronounBible,
  formatContinuityLedgerForPrompt,
  formatVoiceBibleForPrompt,
  isClicheDialogueLine,
  type LivingContinuityLedger,
  type PageBeatPlan,
  updateContinuityLedgerFromPage,
  type VoicePronounBible,
} from "@/lib/studio/mangaka-director";

export type ScriptQualityMode = "mangaka_hybrid" | "local_offline";

// ═══ Zod Schemas chuẩn hóa đầu ra từ lumina-story:4b v2.1 ═══

export const CharacterSheetSchema = z.object({
  name: z.string().min(1).max(160),
  alias: z.string().max(200).optional().default(""),
  role: z.enum(["Protagonist", "Antagonist", "Support", "Mentor"]).catch("Protagonist"),
  gender: z.enum(["male", "female", "neutral"]).catch("neutral"),
  personality: z.string().max(10_000).optional().default(""),
  catchphrase: z.string().max(2_000).optional().default(""),
  appearancePromptEn: z.string().min(8).max(2_000),
  negativePromptEn: z.string().max(1_000).optional().default(""),
});

export type CharacterSheetResult = z.infer<typeof CharacterSheetSchema>;

export const ScriptBubbleSchema = z.object({
  id: z.string().nullish().transform((v) => v || undefined).optional(),
  speaker: z.string().nullish().transform((v) => v || ""),
  text: z.string().min(1).max(320),
  shape: z.enum(["oval", "cloud", "shout", "whisper", "caption", "sfx"]).catch("oval"),
  breathCue: z
    .enum(["inhale_pause", "panting_fast", "calm_exhale", "whisper", "shout_impact", "tense_low", "normal"])
    .nullish()
    .catch("normal")
    .transform((v) => v || "normal")
    .optional(),
  speakerSide: z
    .enum(["left", "right", "center"])
    .nullish()
    .catch("center")
    .transform((v) => v || "center")
    .optional(),
  x: z.coerce.number().min(2).max(80).catch(8),
  y: z.coerce.number().min(2).max(80).catch(6),
  width: z.coerce.number().min(15).max(75).catch(42),
  height: z.coerce.number().min(8).max(45).catch(16),
});

export const ScriptPanelSchema = z.object({
  panelNumber: z.coerce.number().int().min(1).max(12).catch(1),
  aspectRatio: z.string().nullish().transform((v) => v || "3:4"),
  sceneType: z
    .enum(["character", "combat", "object", "phenomenon", "scenery", "creature"])
    .catch("character"),
  subjectCountTag: z.string().max(80).nullish().catch("").transform((v) => v || ""),
  cameraShot: z.string().nullish().transform((v) => v || "Medium shot"),
  sceneDescriptionVi: z.string().nullish().transform((v) => v || ""),
  characterIds: z.array(z.string()).nullish().catch([]).transform((v) => v || []),
  imagePromptEn: z.string().min(8).max(1400),
  negativePromptEn: z.string().nullish().transform((v) => v || ""),
  isSilentPanel: z.boolean().nullish().catch(false).transform((v) => Boolean(v)),
  combatPhase: z.enum(["inhale", "motion", "impact", "exhale"]).nullable().optional().catch(null),
  facingDirection: z
    .enum(["left", "right", "front", "none"])
    .nullish()
    .catch("none")
    .transform((v) => v || "none"),
  physicalStateVi: z.string().max(260).nullish().catch("").transform((v) => v || ""),
  bubbles: z.array(ScriptBubbleSchema).nullish().catch([]).transform((v) => v || []),
});

export const ExtractedCharacterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  alias: z.string().nullish().transform((v) => v || ""),
  role: z.string().nullish().transform((v) => v || "Protagonist"),
  gender: z.enum(["male", "female", "neutral"]).catch("neutral"),
  personality: z.string().nullish().transform((v) => v || ""),
  appearancePromptEn: z.string().min(5),
});

export const ComicScriptSchema = z.object({
  title: z.string().min(1).max(180),
  episodeSummaryVi: z.string().max(800).nullish().catch("").transform((v) => v || ""),
  environmentAnchorEn: z.string().max(320).nullish().catch("").transform((v) => v || ""),
  genre: z.string().nullish().transform((v) => v || "Fantasy"),
  artStyle: z.string().nullish().transform((v) => v || "manhwa_color"),
  recommendedLayout: z
    .enum([
      "webtoon_solo_cinematic", "webtoon_duo_breath", "webtoon_trio_flow",
      "webtoon_vertical",
      "grid_2x2",
      "grid_3x2",
      "manga_dynamic",
      "manga_establishing",
      "manga_impact_splash",
      "manga_dialogue_rhythm",
      "single",
    ])
    .nullish()
    .catch(undefined)
    .transform((v) => v || undefined)
    .optional(),
  scriptModelUsed: z.string().optional(),
  characters: z.array(ExtractedCharacterSchema).nullish().catch([]).transform((v) => v || []),
  panels: z.array(ScriptPanelSchema).min(1).max(8),
});

export type ComicScriptResult = z.infer<typeof ComicScriptSchema> & {
  voiceBible?: VoicePronounBible | null;
  continuityLedger?: LivingContinuityLedger | null;
};

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();

  // [V37-M33] Balanced-brace scanner (chống lỗi khi LLM viết thêm đoạn văn chứa `{...}` phía sau JSON)
  const candidates: string[] = [];
  let depth = 0;
  let startIdx = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) startIdx = i;
      depth++;
    } else if (ch === "}") {
      if (depth > 0) {
        depth--;
        if (depth === 0 && startIdx !== -1) {
          candidates.push(cleaned.slice(startIdx, i + 1));
          startIdx = -1;
        }
      }
    }
  }

  // Fallback legacy slice if unbalanced
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      const repaired = cand.replace(/,\s*([}\]])/g, "$1");
      try {
        const parsed = JSON.parse(repaired);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}

/**
 * Nén thông minh văn bản mô tả dài (hàng nghìn - hàng chục nghìn ký tự) trước khi gửi vào Ollama 4B
 * để KHÔNG BAO GIỜ bị vượt ngữ cảnh hay timeout, trong khi vẫn giữ trọn vẹn phần đầu + chi tiết ngoại hình/hành động + phần kết!
 */
export function buildCompactContextBrief(raw: string, maxChars = 1800): string {
  const clean = (raw || "").replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!clean || clean.length <= maxChars) return clean;
  const headLen = Math.floor(maxChars * 0.65);
  const tailLen = Math.max(120, maxChars - headLen - 16);
  const head = clean.slice(0, headLen).trim();
  const tail = clean.slice(-tailLen).trim();
  return `${head}\n[...]\n${tail}`;
}

/**
 * [V30 — Chống lặp hành động trên 6-8 khung]
 * Sinh lịch trình nhịp kể chuyện đa dạng theo đúng số khung (3..8), cấm lặp "combat" 4-5 khung liền nhau!
 */
export function buildStoryBeatBlueprint(panelCount: number): string {
  const count = Math.max(1, Math.min(8, Math.floor(panelCount || 4)));
  const blueprints: Record<number, string[]> = {
    1: ["- Khung 1: Một khoảnh khắc quyết định duy nhất, bố cục dọc điện ảnh."],
    2: ["- Khung 1: Thiết lập không gian và hành động.", "- Khung 2: Cận cảnh phản ứng và điểm chuyển."],
    3: [
      "- Khung 1 (scenery hoặc phenomenon): Toàn cảnh bối cảnh & dị tượng/khí thế mở màn (Wide establishing shot).",
      "- Khung 2 (character hoặc combat): Nhân vật xuất hiện, đối đầu trực diện và tung hành động chính (Medium / Low angle).",
      "- Khung 3 (combat hoặc character): Cao trào quyết định hoặc kết thúc bất ngờ gợi mở tập sau (Close-up / Dynamic shot).",
    ],
    4: [
      "- Khung 1 (scenery hoặc phenomenon): Toàn cảnh bối cảnh & dị tượng mở màn (Wide establishing shot).",
      "- Khung 2 (character): Trung cảnh nhân vật chính xuất hiện đúng trang phục/vũ khí, phản ứng với tình huống Khung 1.",
      "- Khung 3 (combat): Góc thấp kịch tính — xung đột, đối đầu, tung chiêu thức đúng nguyên tố/vũ khí.",
      "- Khung 4 (character hoặc phenomenon): Cao trào bùng nổ hoặc cú ngoặt gợi mở trang tiếp theo.",
    ],
    6: [
      "- Khung 1 (scenery hoặc phenomenon): Toàn cảnh bối cảnh, thời tiết & dị tượng mở màn (Wide establishing shot).",
      "- Khung 2 (character): Trung cảnh nhân vật chính xuất hiện, biểu cảm và trạng thái trước biến cố.",
      "- Khung 3 (object hoặc character): Cận cảnh vật phẩm/vũ khí/manh mối hoặc sự xuất hiện của đối thủ/đồng đội.",
      "- Khung 4 (character): Đối thoại căng thẳng giữa 2 nhân vật, lộ rõ mâu thuẫn (KHÔNG phải cảnh đấm đá lặp lại).",
      "- Khung 5 (combat): Xung đột bùng nổ — tung chiêu thức chủ lực đúng nguyên tố/vũ khí (Dynamic low angle).",
      "- Khung 6 (phenomenon hoặc character): Dư chấn cao trào, cận mặt cảm xúc hoặc nút thắt mở sang trang sau.",
    ],
    8: [
      "- Khung 1 (scenery hoặc phenomenon): Toàn cảnh không gian & dị tượng bầu trời/môi trường mở màn (Wide establishing shot).",
      "- Khung 2 (character): Trung cảnh nhân vật chính bước vào cảnh, đúng trang phục & vũ khí yêu cầu.",
      "- Khung 3 (object hoặc scenery): Cận cảnh vũ khí/bảo vật/dấu hiệu lạ phát sáng hoặc chi tiết môi trường nguy hiểm.",
      "- Khung 4 (character): Đối thủ hoặc đồng đội lộ diện, 2 bên đối thoại căng thẳng trước trận chiến.",
      "- Khung 5 (combat): Đòn giao tranh mở màn — góc thấp kịch tính, rõ chiêu thức và vị trí trái/phải.",
      "- Khung 6 (character): Biến cố bất ngờ — cận biểu cảm sốc/quyết tâm hoặc tình thế xoay chuyển (KHÔNG lặp đấm đá).",
      "- Khung 7 (combat hoặc phenomenon): Tuyệt chiêu quyết định kết hợp dị tượng/nguyên tố đặc trưng.",
      "- Khung 8 (scenery hoặc character): Hậu quả sau đòn đánh, khung rộng lắng đọng hoặc kết mở sang trang tiếp theo.",
    ],
  };

  if (blueprints[count]) return blueprints[count].join("\n");
  // Cho count = 5 hoặc 7: lấy mẫu gần nhất và cắt vừa khít count
  const base = count <= 5 ? blueprints[6] : blueprints[8];
  return base.slice(0, count).join("\n");
}

export async function expandCharacterFromPrompt(input: {
  userPromptVi: string;
  artStyleId: string;
  storyTitle?: string;
}): Promise<CharacterSheetResult> {
  const style = getArtStyleById(input.artStyleId);
  const compactPromptVi = buildCompactContextBrief(input.userPromptVi, 2200);
  const inferredGender = detectGenderHint(compactPromptVi);
  const prompt = [
    `Bạn là họa sĩ thiết kế nhân vật Anime/Manhwa và kỹ sư tag prompt cho Animagine XL 4.0.`,
    `Từ câu mô tả tiếng Việt của người đọc, trả về DUY NHẤT 1 JSON hồ sơ nhân vật (KHÔNG giải thích ngoài JSON).`,
    input.storyTitle ? `Bối cảnh bộ truyện: "${input.storyTitle}"` : "",
    `Phong cách vẽ: ${style.name}`,
    `Mô tả của người đọc: "${compactPromptVi}"`,
    ``,
    `QUY TẮC CHO appearancePromptEn:`,
    `- Viết dạng TAG tiếng Anh ngắn gọn (15-28 từ ngăn cách bởi dấu phẩy), KHÔNG viết tiếng Việt.`,
    `- Mô tả RÕ ngoại hình: giới tính, kiểu & màu tóc, màu mắt, trang phục chủ đạo, phụ kiện/vũ khí, biểu cảm.`,
    `- KHÔNG thêm các từ rác như "masterpiece", "key visual", "luminous" (hệ thống tự thêm sau).`,
    ``,
    `JSON đầu ra:`,
    `{`,
    `  "name": "Tên nhân vật",`,
    `  "alias": "Biệt danh tiếng Việt",`,
    `  "role": "Protagonist" | "Antagonist" | "Support" | "Mentor",`,
    `  "gender": "male" | "female" | "neutral",`,
    `  "personality": "Tính cách 1-2 câu tiếng Việt",`,
    `  "catchphrase": "1 câu thoại đặc trưng tiếng Việt",`,
    `  "appearancePromptEn": "handsome east asian young swordsman, long white hair, sharp amber eyes, black hanfu robe with red trim, glowing blue sword, calm expression",`,
    `  "negativePromptEn": ""`,
    `}`,
  ]
    .filter(Boolean)
    .join("\n");

  const raw = await askGemini(prompt, [], {
    temperature: 0.4,
    maxOutputTokens: 650,
    targetLang: "vi",
    preferredLocalModel: process.env.OLLAMA_STUDIO_MODEL || "lumina-story:4b-v3",
  });

  const parsedObj = extractJsonObject(raw);
  if (parsedObj) {
    const validated = CharacterSheetSchema.safeParse(parsedObj);
    if (validated.success) {
      const data = validated.data;
      const gender = data.gender !== "neutral" ? data.gender : inferredGender;
      const cleanVisualTraits = extractCharacterTraitsForScene(data.appearancePromptEn) || stripCompiledPromptNoise(data.appearancePromptEn);
      return {
        ...data,
        gender,
        // Lưu ngoại hình tinh gọn chuẩn Visual Anchor (không nhét trùng lặp prefix dài)
        appearancePromptEn: cleanVisualTraits,
        negativePromptEn: buildNegativePrompt(style.id, gender),
      };
    }
  }

  return {
    name: "Nhân vật Lumina",
    alias: "Kẻ Lữ Hành",
    role: "Protagonist",
    gender: inferredGender,
    personality: input.userPromptVi.slice(0, 180),
    catchphrase: "Hành trình này mới chỉ bắt đầu!",
    appearancePromptEn:
      inferredGender === "female"
        ? "beautiful east asian young woman, flowing dark hair, bright anime eyes, ornate fantasy outfit, dynamic pose"
        : "handsome east asian young warrior, sharp jawline, dark hair, detailed fantasy robe, confident gaze",
    negativePromptEn: buildNegativePrompt(style.id, inferredGender),
  };
}

export interface ExistingCastCharacter {
  id: string;
  name: string;
  appearancePromptEn: string;
  personality?: string | null;
}

function isPureLandscapeShot(cameraShot: string, rawScene: string, charIds: string[]): boolean {
  if (charIds.length === 0 && isSceneryOrCreatureOnlyPrompt(rawScene)) return true;
  const shotLow = (cameraShot || "").toLowerCase();
  const sceneLow = (rawScene || "").toLowerCase();
  if (
    (shotLow.includes("establishing") || shotLow.includes("extreme wide")) &&
    /\b(arena|pavilion|mountain|forest|city|sky|sunset|temple|courtyard|hall|battlefield|landscape|scenery)\b/i.test(sceneLow) &&
    charIds.length === 0
  ) {
    return true;
  }
  return false;
}

const TEMPLATE_PLACEHOLDER_RE =
  /^(lời thoại tiếng việt|mô tả cảnh|nội dung thoại|tên nhân vật|placeholder|dialogue here)/i;
const CJK_LEAK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g;

/**
 * Cắt câu tiếng Việt sạch theo ranh giới từ/dấu câu (KHÔNG bao giờ cắt đứt giữa từ).
 */
export function trimVietnameseCleanly(text: string, maxChars = 90): string {
  const cleaned = (text || "")
    .replace(CJK_LEAK_RE, "")
    .replace(/#{1,6}[ \t]*TRANG[ \t]*\d+[^\n*]*?(?=\*|Khung\s*\d+|\n|$)/gi, " ")
    .replace(/#{1,6}\s+/g, " ")
    .replace(/\*{1,3}|__|`/g, "")
    .replace(/^[ \t•-]*(?:Khung|Ô|Panel)\s*\d+[ \t]*(?:\([^)\n]*\)?)?[ \t]*[:—–-]?/gim, " ")
    .replace(/\b(?:Hình ảnh|Góc máy|Bố cục|Chú thích cuối chương)\s*:\s*/gi, " ")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^["'“”‘’•\-–—:\s]+|["'“”‘’]+$/g, "")
    .trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return cleaned;
  const cut = cleaned.slice(0, maxChars);
  const lastPunct = Math.max(cut.lastIndexOf("."), cut.lastIndexOf("!"), cut.lastIndexOf("?"), cut.lastIndexOf(","));
  if (lastPunct >= Math.floor(maxChars * 0.55)) {
    return cut.slice(0, lastPunct + 1).trim();
  }
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 15 ? cut.slice(0, lastSpace) : cut).trim() + "…";
}

export function isNonsensicalOrTemplateBubble(text: string): boolean {
  const clean = (text || "").trim();
  if (!clean || clean.length < 2) return true;
  if (TEMPLATE_PLACEHOLDER_RE.test(clean)) return true;
  const stripped = clean.replace(/[\s\p{P}\p{S}0-9]/gu, "");
  if (stripped.length < 2) return true;
  if (CJK_LEAK_RE.test(clean)) return true;
  return false;
}

/**
 * Hậu kiểm tất định cho từng bóng thoại:
 * - Chặn "nhân vật ma" nói trong khung scenery/phenomenon/object/creature (ép về Dẫn chuyện / caption hoặc sfx).
 * - Gỡ sạch chữ Hán/Nhật/Hàn rò rỉ, cắt theo ranh giới từ, tự chuẩn hóa shape (caption / shout / sfx / oval).
 */
export function validateAndSanitizePanelBubbles(
  bubbles: ComicScriptResult["panels"][number]["bubbles"],
  opts: {
    panelIndex: number;
    isNonHumanScene: boolean;
    allowedSpeakerNames: string[];
    fallbackNarrationVi?: string;
    isSilentPanel?: boolean;
  }
): ComicScriptResult["panels"][number]["bubbles"] {
  const allowedLower = new Set(opts.allowedSpeakerNames.map((n) => n.toLowerCase()));
  const out: ComicScriptResult["panels"][number]["bubbles"] = [];

  for (let bIdx = 0; bIdx < (bubbles || []).length; bIdx++) {
    const b = bubbles[bIdx];
    const cleanText = trimVietnameseCleanly(b.text || "", 132);
    if (!cleanText || TEMPLATE_PLACEHOLDER_RE.test(cleanText) || isClicheDialogueLine(cleanText)) continue;

    let speaker = (b.speaker || "").trim();
    let shape = b.shape || "oval";
    const isShortSfx =
      shape === "sfx" ||
      (/^[A-ZÀ-Ỹ\s!~—–-]+$/.test(cleanText) && cleanText.split(/\s+/).length <= 3 && /!/.test(cleanText));

    // [V35-G2] Khung Im Lặng (Silent Panel): chỉ cho phép giữ SFX ngắn, không ép thoại dài!
    if (opts.isSilentPanel && !isShortSfx) {
      continue;
    }

    if (opts.isNonHumanScene || opts.allowedSpeakerNames.length === 0) {
      if (isShortSfx) {
        shape = "sfx";
        speaker = "";
      } else {
        speaker = "Dẫn chuyện";
        shape = "caption";
      }
    } else {
      const spLow = speaker.toLowerCase();
      const isNarrator = !speaker || spLow === "dẫn chuyện" || spLow === "narrator";
      if (isNarrator && shape !== "sfx") {
        speaker = "Dẫn chuyện";
        shape = "caption";
      } else if (!isNarrator && allowedLower.size > 0 && !allowedLower.has(spLow)) {
        speaker = opts.allowedSpeakerNames[0];
      }
      if (shape === "oval" && /!!$/.test(cleanText) && cleanText.length <= 46) {
        shape = "shout";
      }
    }

    // Tự gán phía người nói trái/phải khi khung có 2 nhân vật (phục vụ đặt đuôi bóng chuẩn Trục 180°)
    let speakerSide = b.speakerSide;
    if (!speakerSide && opts.allowedSpeakerNames.length >= 2 && speaker && speaker !== "Dẫn chuyện") {
      const idxInCast = opts.allowedSpeakerNames.findIndex((n) => n.toLowerCase() === speaker.toLowerCase());
      speakerSide = idxInCast === 0 ? "left" : idxInCast === 1 ? "right" : "center";
    }

    out.push({
      ...b,
      id: b.id || `p${opts.panelIndex + 1}_b${bIdx + 1}`,
      speaker,
      text: cleanText,
      shape,
      speakerSide: speakerSide || "center",
    });
  }

  // [V35-G2] TÔN TRỌNG TUYỆT ĐỐI KHUNG IM LẶNG (Silent Panel): KHÔNG nhét hộp dẫn chuyện thừa!
  if (out.length === 0 && !opts.isSilentPanel && opts.fallbackNarrationVi) {
    const cleanFallback = trimVietnameseCleanly(opts.fallbackNarrationVi, 96);
    if (cleanFallback) {
      out.push({
        id: `p${opts.panelIndex + 1}_b1`,
        speaker: "Dẫn chuyện",
        text: cleanFallback,
        shape: "caption",
        breathCue: "normal",
        speakerSide: "center",
        x: 8,
        y: 6,
        width: 48,
        height: 16,
      });
    }
  }

  return out;
}

/**
 * [V35-G2] Tầng 2 — Biên tập & Chuốt mạch lời thoại Mangaka (Dialogue Continuity & Breathing Reviewer):
 * - Hết "mù" trang trước: nhận đủ `voiceBible` (Bảng Xưng Hô), `continuityLedger` (2 câu thoại cuối + trạng thái cơ thể), `storyBibleVi`.
 * - Hỗ trợ Hybrid Cloud-First timeout 8s (Gemini/Groq 70B -> tự fallback lumina-story:4b Local).
 * - Tôn trọng Khung Im Lặng (Silent Panels), luật Show Don't Tell, hội thoại Tung–Hứng 2 bóng & 4 Nhịp Thở Chiến Đấu!
 */
async function polishComicScriptDialogues(
  script: ComicScriptResult,
  opts: {
    mode: "one_prompt" | "novel_adapt";
    sourceTextVi: string;
    previousPageSummary?: string;
    storyBibleVi?: string;
    voiceBible?: VoicePronounBible | null;
    continuityLedger?: LivingContinuityLedger | null;
    scriptQualityMode?: ScriptQualityMode;
    existingCast?: ExistingCastCharacter[];
  }
): Promise<ComicScriptResult> {
  if (!script.panels || script.panels.length === 0) return script;

  // [V37-H37] Nạp đầy đủ tên nhân vật từ CẢ script.characters LẪN existingCast đã khóa để không bao giờ coi khung có nhân vật khóa là cảnh không người!
  const charNameMap = new Map<string, string>();
  const combinedCharacters: Array<{ id?: string; name: string; role?: string; gender?: string; personality?: string | null }> = [];
  const seenCharNames = new Set<string>();
  for (const c of script.characters || []) {
    charNameMap.set(c.id.toLowerCase(), c.name);
    charNameMap.set(c.name.toLowerCase(), c.name);
    if (!seenCharNames.has(c.name.toLowerCase())) {
      seenCharNames.add(c.name.toLowerCase());
      combinedCharacters.push(c);
    }
  }
  for (const ec of opts.existingCast || []) {
    charNameMap.set(ec.id.toLowerCase(), ec.name);
    charNameMap.set(ec.name.toLowerCase(), ec.name);
    if (!seenCharNames.has(ec.name.toLowerCase())) {
      seenCharNames.add(ec.name.toLowerCase());
      combinedCharacters.push({
        id: ec.id,
        name: ec.name,
        role: "Cast",
        gender: detectGenderHint(`${ec.name} ${ec.appearancePromptEn}`),
        personality: ec.personality,
      });
    }
  }

  const quotedLines = Array.from((opts.sourceTextVi || "").matchAll(/[“"]([^”"\n]{4,120})[”"]/g))
    .map((m) => m[1].trim())
    .slice(0, 10);

  const castSummary = combinedCharacters
    .map((c) => `- ${c.name} (${c.role || "Cast"}, ${c.gender || "neutral"}): ${c.personality || "nhân vật trong truyện"}`)
    .join("\n");

  const voiceBibleBlock = formatVoiceBibleForPrompt(opts.voiceBible);
  const ledgerBlock = formatContinuityLedgerForPrompt(opts.continuityLedger);

  const panelSummary = script.panels
    .map((p) => {
      const presentNames = (p.characterIds || [])
        .map((cid) => charNameMap.get(cid.toLowerCase()) || cid)
        .filter(Boolean);
      const isNonHuman =
        p.sceneType === "scenery" ||
        p.sceneType === "phenomenon" ||
        p.sceneType === "object" ||
        p.sceneType === "creature" ||
        presentNames.length === 0;
      const draftLines = (p.bubbles || [])
        .map((b) => `[${b.speaker || "Dẫn chuyện"}|${b.shape}]: "${b.text}"`)
        .join(" ; ");
      const phaseTag = p.combatPhase ? ` | nhịp=${p.combatPhase}` : "";
      const silentTag = p.isSilentPanel ? " | [KHUNG IM LẶNG: giữ trống hoặc chỉ 1 SFX ngắn!]" : "";
      return `Khung ${p.panelNumber} | loại=${p.sceneType}${phaseTag}${silentTag} | ${
        isNonHuman ? "KHÔNG CÓ NGƯỜI (chỉ Dẫn chuyện/caption hoặc sfx)" : `nhân vật có mặt: ${presentNames.join(", ")}`
      } | mô tả cảnh: "${p.sceneDescriptionVi || p.cameraShot}" | thoại nháp: ${draftLines || "(trống)"}`;
    })
    .join("\n");

  const reviewPrompt = [
    `Bạn là Tổng Biên Tập Kịch Bản Manga / Webtoon chuyên nghiệp tiếng Việt.`,
    `Nhiệm vụ: Nâng tầm toàn bộ lời thoại từ Khung 1 đến Khung ${script.panels.length} để đọc lên MƯỢT MÀ, GIÀU CẢM XÚC, CÓ NHỊP THỞ như tác giả con người viết — KHÔNG BAO GIỜ bị "cục cục" hay thuyết minh lộ liễu!`,
    ``,
    voiceBibleBlock,
    ledgerBlock,
    opts.previousPageSummary && !ledgerBlock
      ? `TÓM TẮT TRANG TRƯỚC (bắt buộc nối mạch): "${opts.previousPageSummary.slice(0, 400)}"`
      : "",
    opts.mode === "novel_adapt"
      ? `ĐOẠN TIỂU THUYẾT GỐC (ưu tiên giữ/rút gọn lời thoại thật trong ngoặc kép):\n"""\n${opts.sourceTextVi.slice(0, 2200)}\n"""`
      : `KỊCH BẢN / Ý TƯỞNG GỐC:\n"""\n${opts.sourceTextVi.slice(0, 2200)}\n"""`,
    quotedLines.length > 0 ? `CÁC CÂU THOẠI TRỰC TIẾP TRONG NGUYÊN TÁC:\n${quotedLines.map((q) => `- "${q}"`).join("\n")}` : "",
    castSummary ? `DÀN NHÂN VẬT:\n${castSummary}` : "",
    ``,
    `DANH SÁCH KHUNG TRANH HIỆN TẠI:`,
    panelSummary,
    ``,
    `6 LUẬT MANGAKA BẮT BUỘC:`,
    `1. CHỈ trả về DUY NHẤT 1 JSON hợp lệ: { "panels": [ { "panelNumber": 1, "isSilentPanel": false, "bubbles": [ { "speaker": "...", "text": "...", "shape": "caption"|"oval"|"shout"|"whisper"|"cloud"|"sfx", "breathCue": "inhale_pause"|"panting_fast"|"calm_exhale"|"whisper"|"shout_impact"|"tense_low"|"normal" } ] } ] }`,
    `2. LUẬT TUNG – HỨNG & NỐI MẠCH: Câu thoại khung sau PHẢI phản hồi trực tiếp ý/cảm xúc khung trước (hoặc câu cuối trang trước). Khung có 2 nhân vật đối thoại hãy cho 2 bóng ngắn ăn khớp (Hỏi -> Đáp / Ngắt lời bằng "—").`,
    `3. LUẬT SHOW, DON'T TELL: CẤM nhân vật nói mô tả lại thứ hình ảnh đã vẽ sẵn (VD hình đã mưa không cần nói "Trời đang mưa to quá"). Hãy viết cảm xúc, ý ẩn (subtext), sự mỉa mai, áp lực hoặc quyết tâm thật!`,
    `4. LUẬT KHOẢNG LẶNG & 4 NHỊP THỞ CHIẾN ĐẤU: Khung nhịp "inhale" (tụ khí/cận mắt) hoặc đánh dấu KHUNG IM LẶNG -> đặt "isSilentPanel": true và chỉ để "bubbles": [] hoặc 1 SFX ngắn ("XÈO...", "KENG—!"). Khung "impact" (va chạm lớn) chỉ 1 tiếng hô cực ngắn hoặc SFX ("RẦM!!"). Khung "exhale" (dư chấn) thả câu thoại đắt giá nhất!`,
    `5. BÁM CHẶT BẢNG XƯNG HÔ ở trên (không đổi đại từ lung tung). Dùng "whisper" cho câu thì thầm/lẩm bẩm/thở dốc.`,
    `6. CẤM câu sáo rỗng ("Ngươi không thoát đâu!", "Hãy xem đây!", "Thật đáng sợ!"), CẤM chữ Hán/Anh/ký tự rác.`,
  ]
    .filter(Boolean)
    .join("\n");

  const useCloudFirst = opts.scriptQualityMode !== "local_offline";

  try {
    const raw = await askGemini(reviewPrompt, [], {
      temperature: 0.42,
      maxOutputTokens: 1350,
      targetLang: "vi",
      preferredLocalModel: process.env.OLLAMA_MODEL || "lumina-story:4b",
      priorityOverride: useCloudFirst ? "cloud_first" : "local_first",
      forceLocalOnly: !useCloudFirst,
      cloudBudgetMs: useCloudFirst ? 22_000 : undefined,
    });
    const parsed = extractJsonObject(raw);
    const polishedPanels = Array.isArray(parsed?.panels) ? parsed.panels : null;
    if (!polishedPanels || polishedPanels.length === 0) return script;

    const byNum = new Map<
      number,
      {
        isSilentPanel?: boolean;
        bubbles: Array<{ speaker?: string; text?: string; shape?: string; breathCue?: string }>;
      }
    >();
    for (const item of polishedPanels) {
      if (!item || typeof item !== "object") continue;
      const obj = item as { panelNumber?: unknown; isSilentPanel?: unknown; bubbles?: unknown };
      const num = Number(obj.panelNumber);
      if (Number.isFinite(num) && Array.isArray(obj.bubbles)) {
        byNum.set(num, {
          isSilentPanel: typeof obj.isSilentPanel === "boolean" ? obj.isSilentPanel : undefined,
          bubbles: obj.bubbles as Array<{ speaker?: string; text?: string; shape?: string; breathCue?: string }>,
        });
      }
    }

    const updatedPanels = script.panels.map((p, idx) => {
      const replacement = byNum.get(p.panelNumber);
      if (!replacement) return p;

      const effectiveSilent = replacement.isSilentPanel ?? p.isSilentPanel ?? false;
      const presentNames = (p.characterIds || [])
        .map((cid) => charNameMap.get(cid.toLowerCase()) || "")
        .filter(Boolean);
      const isNonHuman =
        p.sceneType === "scenery" ||
        p.sceneType === "phenomenon" ||
        p.sceneType === "object" ||
        p.sceneType === "creature" ||
        presentNames.length === 0;

      const merged = (replacement.bubbles || []).slice(0, 2).map((nb, bIdx) => {
        const prev = p.bubbles[bIdx] || p.bubbles[0];
        const rawShape = String(nb.shape || prev?.shape || "oval");
        const validShape = (
          ["oval", "cloud", "shout", "whisper", "caption", "sfx"].includes(rawShape) ? rawShape : "oval"
        ) as "oval" | "cloud" | "shout" | "whisper" | "caption" | "sfx";
        const rawCue = String(nb.breathCue || prev?.breathCue || "normal");
        const validCue = (
          ["inhale_pause", "panting_fast", "calm_exhale", "whisper", "shout_impact", "tense_low", "normal"].includes(
            rawCue
          )
            ? rawCue
            : "normal"
        ) as "inhale_pause" | "panting_fast" | "calm_exhale" | "whisper" | "shout_impact" | "tense_low" | "normal";
        return {
          id: prev?.id || `p${idx + 1}_b${bIdx + 1}`,
          speaker: String(nb.speaker ?? prev?.speaker ?? ""),
          text: String(nb.text ?? ""),
          shape: validShape,
          breathCue: validCue,
          speakerSide: prev?.speakerSide || "center",
          x: prev?.x ?? (bIdx === 0 ? 8 : 48),
          y: prev?.y ?? (bIdx === 0 ? 6 : 72),
          width: prev?.width ?? 44,
          height: prev?.height ?? 16,
        };
      });

      const sanitized = validateAndSanitizePanelBubbles(merged, {
        panelIndex: idx,
        isNonHumanScene: isNonHuman,
        allowedSpeakerNames: presentNames,
        fallbackNarrationVi: p.sceneDescriptionVi,
        isSilentPanel: effectiveSilent,
      });

      return {
        ...p,
        isSilentPanel: effectiveSilent,
        bubbles: effectiveSilent ? sanitized : sanitized.length > 0 ? sanitized : p.bubbles,
      };
    });

    // [V37-H37] Chạy Hậu Kiểm Speaker & Quality Gate SAU KHI polishComicScriptDialogues hoàn tất
    const auditedPanels = auditAndPolishMangakaBubbles(updatedPanels, combinedCharacters);

    const nextLedger = updateContinuityLedgerFromPage(opts.continuityLedger, {
      title: script.title,
      episodeSummaryVi: script.episodeSummaryVi,
      environmentAnchorEn: script.environmentAnchorEn,
      panels: auditedPanels,
    });

    return {
      ...script,
      panels: auditedPanels,
      scriptModelUsed: getLastAIProviderUsed(),
      voiceBible: opts.voiceBible || script.voiceBible || null,
      continuityLedger: nextLedger,
    };
  } catch (err) {
    console.warn("[ComicAI] Dialogue polish fallback cleanly:", err instanceof Error ? err.message : err);
    return script;
  }
}

/**
 * [V36-G2] Bộ Hậu Kiểm Thoại & Người Nói (Dialogue Speaker & Quality Gate):
 * 1. Sửa lỗi trùng tên người nói trong khung hội thoại tung-hứng 2 nhân vật (ví dụ 2 bóng thoại đối đáp
 *    nhưng LLM gán nhầm cùng 1 tên "Sera" cho cả câu hỏi lẫn câu đáp -> tự tách về đúng 2 nhân vật & cân trái/phải).
 * 2. Giữ khung cao trào `impact` sạch sẽ: nếu đã có SFX hoặc tiếng hét (`shout`), bỏ hộp dẫn chuyện dài thừa.
 * 3. Rút gọn lời thoại lê thê (>28 từ) tại dấu câu tự nhiên để bong bóng thoại Manga sắc gọn, không tràn khung.
 */
export function auditAndPolishMangakaBubbles(
  panels: ComicScriptResult["panels"],
  characters: Array<{ id?: string; name: string }>
): ComicScriptResult["panels"] {
  const charById = new Map<string, string>();
  const allCharNames: string[] = [];
  for (const c of characters || []) {
    const cleanName = (c?.name || "").trim();
    if (!cleanName) continue;
    if (c.id) charById.set(c.id.toLowerCase(), cleanName);
    charById.set(cleanName.toLowerCase(), cleanName);
    if (!allCharNames.some((n) => n.toLowerCase() === cleanName.toLowerCase())) {
      allCharNames.push(cleanName);
    }
  }

  return (panels || []).map((panel) => {
    let bubbles = [...(panel.bubbles || [])];
    if (bubbles.length === 0) return panel;

    // 1. Khung cao trào impact đã có tiếng hét hoặc SFX -> lọc bỏ hộp dẫn chuyện dài dòng thừa thãi
    if (panel.combatPhase === "impact") {
      const hasActionAudio = bubbles.some((b) => b.shape === "shout" || b.shape === "sfx");
      if (hasActionAudio) {
        bubbles = bubbles.filter((b) => {
          if (b.shape !== "caption") return true;
          const words = b.text.trim().split(/\s+/).filter(Boolean).length;
          return words <= 10;
        });
      }
    }

    // 2. Xác định danh sách nhân vật có mặt trong khung để sửa trùng speaker trong hội thoại tung-hứng
    const panelCharNames: string[] = [];
    for (const cid of panel.characterIds || []) {
      const resolved = charById.get(String(cid || "").trim().toLowerCase());
      if (resolved && !panelCharNames.some((n) => n.toLowerCase() === resolved.toLowerCase())) {
        panelCharNames.push(resolved);
      }
    }
    if (panelCharNames.length < 2 && allCharNames.length >= 2) {
      const sceneHaystack = `${panel.sceneDescriptionVi || ""} ${panel.imagePromptEn || ""}`.toLowerCase();
      for (const name of allCharNames) {
        if (
          sceneHaystack.includes(name.toLowerCase()) &&
          !panelCharNames.some((n) => n.toLowerCase() === name.toLowerCase())
        ) {
          panelCharNames.push(name);
        }
      }
    }

    const speechIndices: number[] = [];
    bubbles.forEach((b, i) => {
      if (b.shape === "oval" || b.shape === "shout" || b.shape === "whisper") {
        speechIndices.push(i);
      }
    });

    if (speechIndices.length >= 2 && panelCharNames.length >= 2) {
      for (let k = 1; k < speechIndices.length; k++) {
        const prevIdx = speechIndices[k - 1];
        const curIdx = speechIndices[k];
        const prevSpk = (bubbles[prevIdx].speaker || "").trim();
        const curSpk = (bubbles[curIdx].speaker || "").trim();
        if (prevSpk && curSpk && prevSpk.toLowerCase() === curSpk.toLowerCase()) {
          const alternate = panelCharNames.find(
            (n) => n.toLowerCase() !== prevSpk.toLowerCase()
          );
          if (alternate) {
            bubbles[curIdx] = {
              ...bubbles[curIdx],
              speaker: alternate,
              speakerSide: bubbles[prevIdx].speakerSide === "left" ? "right" : "left",
            };
          }
        }
      }
    }

    // 3. Cắt gọn bóng thoại lê thê (> 28 từ) tại ranh giới câu tự nhiên (bỏ qua SFX)
    bubbles = bubbles.map((b) => {
      if (b.shape === "sfx") return b;
      const words = b.text.trim().split(/\s+/).filter(Boolean);
      if (words.length <= 28) return b;
      return {
        ...b,
        text: trimVietnameseCleanly(b.text, 128),
      };
    });

    return { ...panel, bubbles };
  });
}

function finalizeScriptPanels(
  result: ComicScriptResult,
  styleId: string,
  count: number,
  existingCast?: ExistingCastCharacter[],
  sourceContextVi?: string,
  lockedEnvironmentAnchorEn?: string,
  voiceBible?: VoicePronounBible | null
): ComicScriptResult {
  const style = getArtStyleById(styleId);
  const pageEnvironmentAnchor = stripCompiledPromptNoise(
    lockedEnvironmentAnchorEn || result.environmentAnchorEn || ""
  ).slice(0, 120);
  const charAnchorMap = new Map<string, { name: string; traits: string; gender: "male" | "female" | "neutral" }>();

  for (const c of result.characters) {
    const g = c.gender !== "neutral" ? c.gender : detectGenderHint(`${c.name} ${c.appearancePromptEn}`);
    const traits = extractCharacterTraitsForScene(c.appearancePromptEn);
    const entry = { name: c.name, traits, gender: g };
    charAnchorMap.set(c.id.toLowerCase(), entry);
    charAnchorMap.set(c.name.toLowerCase(), entry);
  }
  for (const ec of existingCast || []) {
    const g = detectGenderHint(`${ec.name} ${ec.appearancePromptEn}`);
    const traits = extractCharacterTraitsForScene(ec.appearancePromptEn);
    const entry = { name: ec.name, traits, gender: g };
    charAnchorMap.set(ec.id.toLowerCase(), entry);
    charAnchorMap.set(ec.name.toLowerCase(), entry);
  }

  const normalizedPanels = result.panels.slice(0, count).map((p, idx) => {
    const matchedEntries = (p.characterIds || [])
      .map((cid) => charAnchorMap.get(cid.toLowerCase()))
      .filter((x): x is { name: string; traits: string; gender: "male" | "female" | "neutral" } => Boolean(x));

    const cleanScene = stripCompiledPromptNoise(p.imagePromptEn);
    const pureLandscape = isPureLandscapeShot(p.cameraShot || "", cleanScene, p.characterIds || []);
    const sceneType: SceneCategory = pureLandscape
      ? "scenery"
      : classifySceneCategory(
          `${p.cameraShot || ""} ${cleanScene} ${p.sceneDescriptionVi || ""}`,
          matchedEntries.length,
          p.sceneType
        );

    const isNonHumanScene =
      sceneType === "object" ||
      sceneType === "phenomenon" ||
      sceneType === "scenery" ||
      sceneType === "creature";

    let visualFx = extractVisualEffectTags(p.sceneDescriptionVi, cleanScene);
    const sourceFx = sourceContextVi ? extractVisualEffectTags(sourceContextVi) : null;
    if (
      sourceFx &&
      sourceFx.tags.length > 0 &&
      (sceneType === "phenomenon" ||
        (idx === 0 && (sceneType === "scenery" || sourceFx.hasMajorEffect)) ||
        (idx === Math.min(count, result.panels.length) - 1 && sourceFx.hasMajorEffect))
    ) {
      // Bảo đảm dị tượng/hiệu ứng cốt lõi người dùng mô tả trong đề bài KHÔNG BAO GIỜ bị model bỏ sót!
      const mergedFxTags = Array.from(new Set([...visualFx.tags, ...sourceFx.tags])).slice(0, 2);
      visualFx = {
        tags: mergedFxTags,
        hasMajorEffect: visualFx.hasMajorEffect || sourceFx.hasMajorEffect,
        suppressesSparks: visualFx.suppressesSparks || sourceFx.suppressesSparks,
        matchedIds: Array.from(new Set([...visualFx.matchedIds, ...sourceFx.matchedIds])),
      };
    }

    const primary = !isNonHumanScene ? matchedEntries[0] : undefined;
    const secondary = !isNonHumanScene && matchedEntries.length >= 2 ? matchedEntries[1] : undefined;

    const shotPrefix =
      p.cameraShot && !cleanScene.toLowerCase().includes(p.cameraShot.toLowerCase().slice(0, 8))
        ? `${p.cameraShot.toLowerCase()}, `
        : "";

    let subjectCountTag = (p.subjectCountTag || "").trim();
    if (!isNonHumanScene && !subjectCountTag) {
      if (matchedEntries.length >= 2) {
        const males = matchedEntries.filter((e) => e.gender === "male").length;
        const females = matchedEntries.filter((e) => e.gender === "female").length;
        if (males >= 2 && females === 0) subjectCountTag = sceneType === "combat" ? "2boys, fighting" : "2boys";
        else if (females >= 2 && males === 0) subjectCountTag = sceneType === "combat" ? "2girls, fighting" : "2girls";
        else if (males >= 1 && females >= 1) subjectCountTag = sceneType === "combat" ? "1boy, 1girl, fighting" : "1boy, 1girl";
        else subjectCountTag = sceneType === "combat" ? "multiple others, fighting" : "2people";
      } else if (matchedEntries.length === 1 && primary) {
        if (sceneType === "combat") {
          subjectCountTag = primary.gender === "female" ? "1girl, fighting" : "1boy, fighting";
        }
      }
    }

    let combinedCore = `${shotPrefix}${cleanScene}`;
    if (!isNonHumanScene && primary?.traits && secondary?.traits) {
      const pShort = primary.traits.split(",").slice(0, 4).join(", ").trim();
      const sShort = secondary.traits.split(",").slice(0, 4).join(", ").trim();
      const hasSpatial = /\b(left side|right side)\b/i.test(combinedCore);
      if (!hasSpatial) {
        combinedCore =
          sceneType === "combat"
            ? `${combinedCore}, left side: ${pShort}, right side: ${sShort}`
            : `${combinedCore}, left side: ${pShort}, right side: ${sShort}, two characters interacting`;
      }
    } else if (!isNonHumanScene && primary?.traits) {
      const firstTraitWord = primary.traits.split(",")[0]?.trim().toLowerCase() || "";
      if (!firstTraitWord || !combinedCore.toLowerCase().includes(firstTraitWord.slice(0, 12))) {
        combinedCore = `${combinedCore}, ${primary.traits.split(",").slice(0, 5).join(", ").trim()}`;
      }
    }

    const panelGender = isNonHumanScene
      ? "neutral"
      : matchedEntries.length === 1
      ? primary!.gender
      : matchedEntries.length >= 2
      ? "neutral"
      : isSceneryOrCreatureOnlyPrompt(cleanScene)
      ? "neutral"
      : detectGenderHint(`${p.sceneDescriptionVi} ${cleanScene}`);

    const sanitizedBubbles = validateAndSanitizePanelBubbles(p.bubbles || [], {
      panelIndex: idx,
      isNonHumanScene,
      allowedSpeakerNames: matchedEntries.map((m) => m.name),
      fallbackNarrationVi: p.sceneDescriptionVi,
      isSilentPanel: p.isSilentPanel,
    });

    // [V35-G2] Gắn Tag Nhịp Thở, Hướng Nhìn 180°, Đạo Cụ & Ánh Sáng Cảnh vào prompt vẽ Animagine XL 4.0
    const breathingTags = extractBreathingCombatTags(
      `${p.sceneDescriptionVi || ""} ${p.physicalStateVi || ""}`,
      cleanScene,
      p.combatPhase || null
    );
    const propAnchor = (voiceBible?.propAnchorsEn || [])[0] || undefined;

    return {
      ...p,
      panelNumber: idx + 1,
      sceneType,
      subjectCountTag,
      characterIds: isNonHumanScene ? [] : (p.characterIds || []).slice(0, 2),
      imagePromptEn: compileAnimePrompt(
        combinedCore,
        style.id,
        undefined,
        panelGender,
        sceneType,
        subjectCountTag,
        sceneType === "object" ? undefined : pageEnvironmentAnchor,
        visualFx.tags,
        {
          facingDirection: p.facingDirection || "none",
          combatPhase: p.combatPhase || null,
          propAnchorEn: sceneType === "combat" || sceneType === "object" ? propAnchor : undefined,
          lightingAnchorEn: voiceBible?.lightingAnchorEn || undefined,
          breathingTags,
          maxClipTokens: 145,
        }
      ),
      negativePromptEn: buildNegativePrompt(style.id, panelGender, sceneType),
      bubbles: sanitizedBubbles,
    };
  });

  // Chống lặp câu thoại y hệt nhau giữa các khung liên tiếp (P1..PN), nhưng TÔN TRỌNG khung im lặng!
  const seenBubbleTexts = new Set<string>();
  const dedupedPanels = normalizedPanels.map((panel, pIdx) => {
    const filtered = panel.bubbles.filter((b) => {
      const key = b.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      if (!key) return false;
      if (seenBubbleTexts.has(key)) return false;
      seenBubbleTexts.add(key);
      return true;
    });
    if (filtered.length === 0 && !panel.isSilentPanel && panel.sceneDescriptionVi) {
      const cleanDesc = trimVietnameseCleanly(panel.sceneDescriptionVi, 88);
      if (cleanDesc) {
        return {
          ...panel,
          bubbles: [
            {
              id: `p${pIdx + 1}_b1`,
              speaker: "Dẫn chuyện",
              text: cleanDesc,
              shape: "caption" as const,
              x: 8,
              y: 6,
              width: 48,
              height: 16,
            },
          ],
        };
      }
    }
    return { ...panel, bubbles: filtered };
  });

  const auditedPanels = auditAndPolishMangakaBubbles(
    dedupedPanels,
    [
      ...(existingCast || []).map((c) => ({ id: c.id, name: c.name })),
      ...(result.characters || []).map((c) => ({ id: c.id, name: c.name })),
    ]
  );

  return {
    ...result,
    environmentAnchorEn: pageEnvironmentAnchor,
    artStyle: style.id,
    characters: result.characters.map((c) => {
      const g = c.gender !== "neutral" ? c.gender : detectGenderHint(`${c.name} ${c.appearancePromptEn}`);
      return {
        ...c,
        gender: g,
        appearancePromptEn: extractCharacterTraitsForScene(c.appearancePromptEn) || c.appearancePromptEn,
      };
    }),
    panels: auditedPanels,
  };
}

/**
 * Tự động cắt kịch bản truyện tranh dài (có đánh dấu TRANG 1 / TRANG 2 / PAGE 1... hoặc văn bản > 2200 ký tự)
 * thành đúng phân đoạn cho từng Trang N, đồng thời giữ lại phần Mở đầu (Tên truyện, Nhân vật, Bối cảnh, Tông màu)
 * để không vượt cửa sổ ngữ cảnh LLM và mỗi trang vẽ đúng nội dung của TRANG đó!
 */
export function slicePromptScriptForPage(
  rawText: string,
  pageNumber = 1,
  totalPages = 1
): { pageText: string; detectedPages: number; hasExplicitPages: boolean } {
  const clean = (rawText || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return { pageText: "", detectedPages: 1, hasExplicitPages: false };

  const { preamble, sections } = detectExplicitScriptPages(clean);

  if (sections.length >= 2) {
    const safePreamble = preamble.slice(0, 560);
    const reqNum = Math.max(1, Math.floor(pageNumber || 1));
    const exactMatch = sections.find((s) => s.pageNumber === reqNum);
    const targetIdx = Math.max(0, Math.min(sections.length - 1, reqNum - 1));
    const chosen = (exactMatch || sections[targetIdx] || sections[0]).body;
    const combined = safePreamble ? `${safePreamble}\n\n${chosen}` : chosen;
    return {
      pageText: combined.slice(0, 3400),
      detectedPages: sections.length,
      hasExplicitPages: true,
    };
  }

  const safeTotal = Math.max(1, Math.min(8, Math.floor(totalPages || 1)));
  if (clean.length > 2200 && safeTotal > 1) {
    const chunks = splitChapterIntoPageChunks(clean, safeTotal);
    const idx = Math.max(0, Math.min(chunks.length - 1, Math.floor(pageNumber || 1) - 1));
    return {
      pageText: (chunks[idx] || clean).slice(0, 3400),
      detectedPages: chunks.length,
      hasExplicitPages: false,
    };
  }

  return {
    pageText: clean.slice(0, 3400),
    detectedPages: 1,
    hasExplicitPages: false,
  };
}

/**
 * Chia trọn 1 chương tiểu thuyết dài (3.000 - 20.000+ ký tự) thành N phân đoạn (Trang 1..N)
 * theo đúng ranh giới đoạn văn, giúp chuyển thể trọn chương thành 8 - 30+ khung tranh mà không làm vỡ ngữ cảnh!
 */
export function splitChapterIntoPageChunks(fullText: string, requestedPages: number): string[] {
  const clean = (fullText || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const totalPages = Math.max(1, Math.min(8, Math.floor(requestedPages || 1)));
  if (totalPages === 1) return [clean.slice(0, 3800)];

  const paragraphs = clean
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length <= 1) {
    const chunkSize = Math.max(400, Math.ceil(clean.length / totalPages));
    const chunks: string[] = [];
    for (let i = 0; i < totalPages; i++) {
      const part = clean.slice(i * chunkSize, (i + 1) * chunkSize).trim();
      if (part) chunks.push(part.slice(0, 3800));
    }
    return chunks.length > 0 ? chunks : [clean.slice(0, 3800)];
  }

  const targetChars = Math.max(500, Math.ceil(clean.length / totalPages));
  const chunks: string[] = [];
  let buf: string[] = [];
  let bufLen = 0;

  for (let i = 0; i < paragraphs.length; i++) {
    const para = paragraphs[i];
    const remainingPages = totalPages - chunks.length;
    const remainingParas = paragraphs.length - i;

    if (
      buf.length > 0 &&
      remainingPages > 1 &&
      (bufLen + para.length > targetChars * 1.15 || remainingParas <= remainingPages - 1)
    ) {
      chunks.push(buf.join("\n\n").slice(0, 3800));
      buf = [para];
      bufLen = para.length;
    } else {
      buf.push(para);
      bufLen += para.length + 2;
    }
  }
  if (buf.length > 0) {
    chunks.push(buf.join("\n\n").slice(0, 3800));
  }
  return chunks.slice(0, totalPages);
}

/**
 * Chuyển thể 1 đoạn tiểu thuyết thành Dàn Nhân Vật + Kịch bản 3-8 khung bám sát từng diễn biến & bối cảnh!
 */
export async function analyzeNovelExcerptToComic(input: {
  excerpt: string;
  title?: string;
  artStyleId: string;
  panelCount: number;
  existingCast?: ExistingCastCharacter[];
  pageNumber?: number;
  totalPages?: number;
  previousPageSummary?: string;
  storyBibleVi?: string;
  lockedEnvironmentAnchorEn?: string;
  scriptQualityMode?: ScriptQualityMode;
  voiceBible?: VoicePronounBible | null;
  continuityLedger?: LivingContinuityLedger | null;
}): Promise<ComicScriptResult> {
  const style = getArtStyleById(input.artStyleId);
  const count = Math.max(1, Math.min(8, input.panelCount || 4));
  const trimmedExcerpt = buildCompactContextBrief(input.excerpt, 3800);
  const effectiveVoiceBible =
    input.voiceBible || extractVoicePronounBible(`${input.storyBibleVi || ""}\n${trimmedExcerpt}`, input.existingCast);
  const voiceBlock = formatVoiceBibleForPrompt(effectiveVoiceBible);
  const ledgerBlock = formatContinuityLedgerForPrompt(input.continuityLedger);
  const storyBibleBlock = input.storyBibleVi
    ? `HỒ SƠ CỐT TRUYỆN & THẾ GIỚI QUAN CHUNG (Giữ nhất quán xuyên suốt các trang):\n"${buildCompactContextBrief(input.storyBibleVi, 700)}"`
    : "";
  const lockedEnvBlock = input.lockedEnvironmentAnchorEn
    ? `NEO BỐI CẢNH ĐÃ KHÓA TỪ TRANG TRƯỚC (BẮT BUỘC giữ thống nhất ánh sáng/thời tiết): "${input.lockedEnvironmentAnchorEn}"`
    : "";
  const pageContextBlock =
    input.totalPages && input.totalPages > 1
      ? `TIẾN ĐỘ CHUYỂN THỂ TRỌN CHƯƠNG: Đây là Trang ${input.pageNumber || 1}/${input.totalPages}.${
          input.previousPageSummary
            ? ` Tóm tắt trang trước (hãy nối tiếp tự nhiên): "${input.previousPageSummary}"`
            : ""
        }`
      : "";

  const castBlock =
    input.existingCast && input.existingCast.length > 0
      ? `DANH SÁCH NHÂN VẬT ĐÃ CHỌN KHÓA NGOẠI HÌNH:\n${input.existingCast
          .map((c) => `- id="${c.id}" | name="${c.name}" | visual="${extractCharacterTraitsForScene(c.appearancePromptEn)}"`)
          .join("\n")}`
      : `Trích xuất 1-2 nhân vật chính thực sự xuất hiện trong đoạn tiểu thuyết, ghi rõ gender ("male" hoặc "female") và appearancePromptEn ngắn gọn 12-20 từ tiếng Anh (chỉ tóc, mắt, trang phục, vũ khí).`;

  const requiredEffects = extractVisualEffectTags(trimmedExcerpt);
  const effectsDirective =
    requiredEffects.tags.length > 0
      ? `DỊ TƯỢNG / HIỆU ỨNG BẮT BUỘC PHẢI VẼ ĐÚNG THEO ĐOẠN GỐC (KHÔNG ĐƯỢC THAY BẰNG HIỆU ỨNG KHÁC):\n- ${requiredEffects.tags.join("\n- ")}`
      : "";

  const prompt = [
    `Bạn là Đạo diễn Storyboard Truyện Tranh chuyên nghiệp cho Animagine XL 4.0.`,
    `Chuyển thể đoạn tiểu thuyết sau thành JSON kịch bản gồm ĐÚNG ${count} khung tranh BÁM SÁT TỪNG CẢNH, NHÂN VẬT, DỊ TƯỢNG VÀ LỜI THOẠI trong văn bản gốc.`,
    `Phong cách: ${style.name}.`,
    storyBibleBlock,
    voiceBlock,
    ledgerBlock,
    lockedEnvBlock,
    pageContextBlock,
    castBlock,
    effectsDirective,
    ``,
    `ĐOẠN TIỂU THUYẾT NGUỒN:`,
    `"""`,
    trimmedExcerpt,
    `"""`,
    ``,
    `QUY TẮC BẮT BUỘC ĐỂ ANIMAGINE XL 4.0 VẼ ĐÚNG CON NGƯỜI, VẬT THỂ, DỊ TƯỢNG VÀ GIAO TRANH:`,
    `1. CHỈ trả về JSON hợp lệ, không viết chữ ngoài JSON. TUYỆT ĐỐI bám sát 100% nội dung đoạn gốc, CẤM bịa chi tiết ngoài truyện.`,
    `2. TẠO "environmentAnchorEn": 1 chuỗi 8-14 từ tiếng Anh neo ĐÚNG bối cảnh, thời tiết, ánh sáng của chính đoạn tiểu thuyết trên.`,
    `3. GẮN ĐÚNG "sceneType" cho TỪNG KHUNG: "scenery" (bối cảnh không người) | "object" (cận cảnh vũ khí/bảo vật/đồ vật) | "phenomenon" (dị tượng bầu trời/sấm sét/huyết nguyệt/pháp trận/vết nứt hư không/băng phong) | "creature" (quái thú/rồng/yêu ma) | "combat" (giao tranh/tung chiêu/đọ kiếm) | "character" (nhân vật thoại/biểu cảm).`,
    `4. QUY TẮC 1 HÀNH ĐỘNG / 1 KHUNG & TỐI ĐA 2 NHÂN VẬT: Nếu "sceneType" là "scenery"/"object"/"phenomenon"/"creature" -> để "characterIds": [], "subjectCountTag": "no humans". Nếu 2 người cùng khung -> tách rõ "left side: ..., right side: ...".`,
    `5. Mỗi panel.imagePromptEn viết 100% bằng DANBOORU TAGS TIẾNG ANH cụ thể (18-32 từ, <= 55 CLIP tokens) theo đúng thứ tự: [chủ thể], [tư thế/hành động cụ thể], [vũ khí/đạo cụ + màu sắc], [góc máy], [bối cảnh + ánh sáng]. CẤM viết câu văn xuôi hay cảm xúc trừu tượng không vẽ được (vd: "wanting to save", "filled with determination").`,
    `6. LỜI THOẠI TIẾNG VIỆT BÁM NGUYÊN TÁC: Ưu tiên rút/chuyển thể sát lời thoại thật trong dấu ngoặc kép ("...") của đoạn tiểu thuyết; khung không người bắt buộc "speaker": "Dẫn chuyện", "shape": "caption"; khung có người ghi đúng tên nhân vật trong characterIds; KHÔNG lặp lại câu thoại giống nhau giữa các khung.`,
    ``,
    `Cấu trúc JSON (thay toàn bộ nội dung trong <...> bằng dữ liệu thật từ đoạn gốc):`,
    `{`,
    `  "title": "${input.title || "<Tên cảnh truyện>"}",`,
    `  "episodeSummaryVi": "<Tóm tắt 1-2 câu diễn biến thật của trang này>",`,
    `  "environmentAnchorEn": "<8-14 từ tiếng Anh mô tả đúng bối cảnh + ánh sáng + thời tiết trong đoạn gốc>",`,
    `  "genre": "<Thể loại>",`,
    `  "artStyle": "${style.id}",`,
    `  "characters": [`,
    `    { "id": "char_1", "name": "<Tên thật trong truyện>", "alias": "", "role": "Protagonist", "gender": "male", "personality": "<Ngắn gọn>", "appearancePromptEn": "<12-20 từ tiếng Anh mô tả đúng tóc, mắt, trang phục, vũ khí từ đoạn gốc>" }`,
    `  ],`,
    `  "panels": [`,
    `    {`,
    `      "panelNumber": 1,`,
    `      "aspectRatio": "3:4",`,
    `      "sceneType": "phenomenon",`,
    `      "subjectCountTag": "no humans",`,
    `      "cameraShot": "Wide establishing shot",`,
    `      "sceneDescriptionVi": "<Mô tả cụ thể cảnh thật khung 1 bằng tiếng Việt>",`,
    `      "characterIds": [],`,
    `      "imagePromptEn": "<Danbooru tags tiếng Anh mô tả chính xác cảnh + dị tượng khung 1>",`,
    `      "bubbles": [`,
    `        { "id": "b1", "speaker": "Dẫn chuyện", "text": "<Lời dẫn hoặc lời thoại bám sát nguyên tác>", "shape": "caption", "x": 8, "y": 6, "width": 44, "height": 16 }`,
    `      ]`,
    `    }`,
    `  ]`,
    `}`,
  ]
    .filter(Boolean)
    .join("\n");

  const useCloudFirst = input.scriptQualityMode !== "local_offline";
  const raw = await askGemini(prompt, [], {
    temperature: 0.35,
    maxOutputTokens: 2400,
    targetLang: "vi",
    preferredLocalModel: process.env.OLLAMA_MODEL || "lumina-story:4b",
    priorityOverride: useCloudFirst ? "cloud_first" : "local_first",
    forceLocalOnly: !useCloudFirst,
    cloudBudgetMs: useCloudFirst ? 8_000 : undefined,
  });

  const parsedObj = extractJsonObject(raw);
  if (parsedObj) {
    const validated = ComicScriptSchema.safeParse(parsedObj);
    if (validated.success) {
      const finalized = finalizeScriptPanels(
        validated.data,
        style.id,
        count,
        input.existingCast,
        trimmedExcerpt,
        input.lockedEnvironmentAnchorEn,
        effectiveVoiceBible
      );
      return polishComicScriptDialogues(finalized, {
        mode: "novel_adapt",
        sourceTextVi: trimmedExcerpt,
        previousPageSummary: input.previousPageSummary,
        storyBibleVi: input.storyBibleVi,
        voiceBible: effectiveVoiceBible,
        continuityLedger: input.continuityLedger,
        scriptQualityMode: input.scriptQualityMode,
        existingCast: input.existingCast,
      });
    }
  }

  // Fallback bền bỉ (cắt câu sạch theo ranh giới từ, gắn đúng Dẫn chuyện/caption, giữ đúng dị tượng từ văn bản gốc!)
  const sentences = trimmedExcerpt
    .split(/(?<=[.!?…。！？\n])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);
  const chunkSize = Math.max(1, Math.ceil(sentences.length / count));
  const fallbackGender = detectGenderHint(trimmedExcerpt);
  const shotCycle = [
    { shot: "Wide establishing shot", scene: "wide establishing shot, dramatic eastern fantasy landscape, misty mountains, atmospheric sky, no humans", isLandscape: true },
    { shot: "Medium action shot", scene: "medium shot, warrior standing ready in ancient courtyard, wind blowing robes, holding weapon, dramatic lighting", isLandscape: false },
    { shot: "Dynamic low angle", scene: "dynamic low angle action shot, glowing energy aura, intense battle clash, dramatic lighting", isLandscape: false },
    { shot: "Close-up", scene: "dramatic close-up shot, determined fierce eyes, glowing rim light, emotional climax", isLandscape: false },
  ];

  const fallbackPanels = Array.from({ length: count }).map((_, idx) => {
    const rawSlice = sentences.slice(idx * chunkSize, (idx + 1) * chunkSize).join(" ");
    const cleanSlice = trimVietnameseCleanly(rawSlice, 88);
    const tpl = shotCycle[idx % shotCycle.length];
    const sliceFx = extractVisualEffectTags(rawSlice, tpl.scene);
    const cat: SceneCategory =
      tpl.isLandscape && sliceFx.hasMajorEffect
        ? "phenomenon"
        : tpl.isLandscape
        ? "scenery"
        : "character";
    const quoteMatch = rawSlice.match(/[“"]([^”"\n]{4,90})[”"]/);
    const bubbleText = quoteMatch ? trimVietnameseCleanly(quoteMatch[1], 88) : cleanSlice;
    const isDirectQuote = Boolean(quoteMatch) && !tpl.isLandscape;
    return {
      panelNumber: idx + 1,
      aspectRatio: "3:4",
      cameraShot: tpl.shot,
      sceneType: cat,
      subjectCountTag: tpl.isLandscape
        ? "no humans"
        : fallbackGender === "female"
          ? "1girl"
          : "1boy",
      sceneDescriptionVi: cleanSlice || `Phân cảnh ${idx + 1}`,
      characterIds: !tpl.isLandscape && input.existingCast?.[0] ? [input.existingCast[0].id] : [],
      imagePromptEn: compileAnimePrompt(
        tpl.scene,
        style.id,
        undefined,
        tpl.isLandscape ? "neutral" : fallbackGender,
        cat,
        undefined,
        undefined,
        sliceFx.tags
      ),
      negativePromptEn: buildNegativePrompt(
        style.id,
        tpl.isLandscape ? "neutral" : fallbackGender,
        cat
      ),
      isSilentPanel: false,
      combatPhase: null,
      facingDirection: "none" as const,
      physicalStateVi: "",
      bubbles: bubbleText
        ? [
            {
              id: `p${idx + 1}_b1`,
              speaker: isDirectQuote ? (input.existingCast?.[0]?.name || "Nhân vật") : "Dẫn chuyện",
              text: bubbleText,
              shape: (isDirectQuote ? "oval" : "caption") as "caption" | "oval",
              x: 8,
              y: 6,
              width: 48,
              height: 16,
            },
          ]
        : [],
    };
  });

  return {
    title: input.title || "Trang Truyện Chuyển Thể",
    episodeSummaryVi: trimmedExcerpt.slice(0, 220),
    environmentAnchorEn: "eastern fantasy mountain courtyard, dramatic atmospheric lighting, drifting mist",
    genre: "Fantasy",
    artStyle: style.id,
    characters: (input.existingCast || []).map((c) => ({
      id: c.id,
      name: c.name,
      alias: "",
      role: "Protagonist",
      gender: detectGenderHint(c.appearancePromptEn),
      personality: c.personality || "",
      appearancePromptEn: extractCharacterTraitsForScene(c.appearancePromptEn),
    })),
    panels: fallbackPanels,
  };
}

/**
 * 1-PROMPT COMIC FACTORY:
 * Từ 1 câu ý tưởng ngắn -> sáng tác trọn gói Tên truyện + Nhân vật + Kịch bản đa góc máy 3-6 khung!
 */
export async function generateComicFromOnePrompt(input: {
  ideaPromptVi: string;
  artStyleId: string;
  panelCount?: number;
  existingCast?: ExistingCastCharacter[];
  previousEpisodeSummary?: string;
  storyBibleVi?: string;
  lockedEnvironmentAnchorEn?: string;
  episodeNumber?: number;
  pageNumber?: number;
  totalPages?: number;
  scriptQualityMode?: ScriptQualityMode;
  voiceBible?: VoicePronounBible | null;
  continuityLedger?: LivingContinuityLedger | null;
}): Promise<ComicScriptResult> {
  const style = getArtStyleById(input.artStyleId);
  const count = Math.max(1, Math.min(8, input.panelCount || 4));
  const epNum = input.episodeNumber || 1;
  const pageNum = input.pageNumber || epNum;
  const totalPages = Math.max(1, input.totalPages || 1);
  const compactIdea = buildCompactContextBrief(input.ideaPromptVi, 3400);

  const effectiveVoiceBible =
    input.voiceBible ||
    extractVoicePronounBible(`${input.storyBibleVi || ""}\n${compactIdea}`, input.existingCast);
  const voiceBlock = formatVoiceBibleForPrompt(effectiveVoiceBible);
  const ledgerBlock = formatContinuityLedgerForPrompt(input.continuityLedger);
  const isActionHeavy = /(chiến đấu|giao tranh|kiếm|đao|laser|súng|bùng nổ|phá giáp|hủy diệt|va chạm|hỏa thuật|lôi|combat|action)/i.test(
    `${compactIdea} ${input.storyBibleVi || ""}`
  );
  const beatPlans: PageBeatPlan[] = buildChapter4ActBeatSheet(compactIdea, totalPages, isActionHeavy);
  const currentBeat = beatPlans[Math.min(beatPlans.length - 1, Math.max(0, pageNum - 1))];

  const castSection =
    input.existingCast && input.existingCast.length > 0
      ? `DÀN NHÂN VẬT ĐÃ CHỌN KHÓA NGOẠI HÌNH (BẮT BUỘC giữ đúng tên, id và ngoại hình — KHÔNG bịa tên mới thay thế):\n${input.existingCast
          .map((c) => `- id="${c.id}" | name="${c.name}" | visual="${extractCharacterTraitsForScene(c.appearancePromptEn)}"`)
          .join("\n")}`
      : `Tự sáng tạo 1-2 nhân vật chính ấn tượng (tên hay, gender rõ ràng, appearancePromptEn 12-20 từ tiếng Anh gồm tóc, mắt, trang phục, vũ khí).`;

  const storyBibleSection = input.storyBibleVi
    ? `KINH THÁNH CỐT TRUYỆN & THẾ GIỚI QUAN CỦA BỘ TRUYỆN (BẮT BUỘC xuyên suốt):\n"${buildCompactContextBrief(input.storyBibleVi, 700)}"`
    : "";

  const lockedEnvSection = input.lockedEnvironmentAnchorEn
    ? `NEO BỐI CẢNH ĐÃ KHÓA TỪ TRANG TRƯỚC (BẮT BUỘC giữ nhất quán không gian/thời tiết/tông màu): "${input.lockedEnvironmentAnchorEn}"`
    : "";

  const prevSection = ledgerBlock
    ? ledgerBlock
    : input.previousEpisodeSummary
    ? `DIỄN BIẾN TRANG/TẬP TRƯỚC (BẮT BUỘC nối tiếp trực tiếp, KHÔNG kể lại từ đầu cho Trang/Tập ${epNum}):\n"${input.previousEpisodeSummary}"`
    : `Đây là Trang/Tập 1 mở màn bộ truyện tranh.`;

  const requiredEffects = extractVisualEffectTags(compactIdea);
  const effectsDirective =
    requiredEffects.tags.length > 0
      ? `DỊ TƯỢNG / HIỆU ỨNG BẮT BUỘC PHẢI XUẤT HIỆN ĐÚNG THEO Ý TƯỞNG (CẤM ĐỔI SANG HIỆU ỨNG KHÁC):\n- ${requiredEffects.tags.join("\n- ")}`
      : "";

  const beatBlueprint = buildStoryBeatBlueprint(count);

  const prompt = [
    `Bạn là Tác giả Manga & Đạo diễn Hành động Điện ảnh chuyên nghiệp (Lumina Mangaka Engine).`,
    `Nhiệm vụ: Từ Ý TƯỞNG / KỊCH BẢN của người đọc, sáng tác kịch bản Trang ${pageNum}/${totalPages} (Tập ${epNum}) gồm ĐÚNG ${count} khung truyện tranh BÁM SÁT 100% nhân vật, trang phục/vết rách, vũ khí, bối cảnh và dị tượng.`,
    `VAI TRÒ TRANG NÀY TRONG NHỊP 4 HỒI: ${currentBeat.actLabelVi} — ${currentBeat.goalVi} (Gợi ý bố cục: ${currentBeat.recommendedLayout}).`,
    beatBlueprint,
    `Phong cách vẽ: ${style.name}.`,
    storyBibleSection,
    voiceBlock,
    lockedEnvSection,
    castSection,
    prevSection,
    effectsDirective,
    ``,
    `Ý TƯỞNG / KỊCH BẢN CỦA NGƯỜI ĐỌC:\n"""\n${compactIdea}\n"""`,
    ``,
    `QUY TẮC MANGAKA BẮT BUỘC:`,
    `1. CHỈ trả về DUY NHẤT 1 JSON hợp lệ. TUYỆT ĐỐI KHÔNG bịa vật phẩm/nhân vật lạc đề ngoài ý tưởng người đọc.`,
    `2. BẮT BUỘC có "environmentAnchorEn" (8-14 từ tiếng Anh neo ĐÚNG bối cảnh, thời tiết, ánh sáng) và "recommendedLayout" ("manga_impact_splash" | "manga_establishing" | "manga_dialogue_rhythm" | "manga_dynamic" | "grid_2x2" | "grid_3x2" | "webtoon_vertical").`,
    `3. 4 NHỊP THỞ CHIẾN ĐẤU & TRỤC 180°: Với mỗi khung, gắn "combatPhase" ("inhale" | "motion" | "impact" | "exhale" | null), "facingDirection" ("left" | "right" | "front" | "none" — nhân vật đứng trái nhìn "right", đứng phải nhìn "left"!), và "physicalStateVi" (ghi rõ trạng thái ướt mưa/áo rách/vết thương để nối sang khung sau).`,
    `4. KHUNG IM LẶNG (SILENT PANEL): Với khung nhịp "inhale" (cận mắt/hít sâu/tụ lực) hoặc mở cảnh lắng đọng -> đặt "isSilentPanel": true và để "bubbles": [] hoặc chỉ 1 SFX ngắn! KHÔNG ép mọi khung đều phải có chữ!`,
    `5. Mỗi panel.imagePromptEn viết 100% bằng DANBOORU TAGS TIẾNG ANH cụ thể (18-32 từ, <= 55 CLIP tokens) theo đúng thứ tự: [chủ thể], [tư thế võ thuật/hành động cụ thể], [vũ khí/dị tượng + màu sắc ánh sáng], [góc máy], [bối cảnh]. CẤM câu văn xuôi hay cảm xúc trừu tượng không vẽ được. Khi có 2 người cùng khung, tách rõ "left side: ..., right side: ...".`,
    `6. MẠCH LỜI THOẠI TUNG–HỨNG & SHOW DON'T TELL: Bám chặt BẢNG XƯNG HÔ, câu sau phản hồi trực tiếp câu trước, khung đối thoại có thể có 2 bóng ngắn ăn khớp. Dùng shape "whisper" cho thì thầm/thở dốc, "shout" cho hét, "caption" cho dẫn chuyện, "sfx" cho âm thanh. CẤM thoại sáo rỗng hay lặp ý.`,
    ``,
    `Cấu trúc JSON:`,
    `{`,
    `  "title": "<Tên tập/trang truyện hấp dẫn bám sát ý tưởng>",`,
    `  "episodeSummaryVi": "<Tóm tắt 2 câu diễn biến Trang ${pageNum}>",`,
    `  "environmentAnchorEn": "<8-14 từ tiếng Anh neo đúng bối cảnh + thời tiết + ánh sáng>",`,
    `  "recommendedLayout": "${currentBeat.recommendedLayout}",`,
    `  "genre": "<Thể loại>",`,
    `  "artStyle": "${style.id}",`,
    `  "characters": [`,
    `    { "id": "char_1", "name": "<Tên nhân vật đúng ý tưởng>", "alias": "", "role": "Protagonist", "gender": "male", "personality": "<Ngắn gọn>", "appearancePromptEn": "<12-20 từ tiếng Anh đúng màu tóc, trang phục, vũ khí>" }`,
    `  ],`,
    `  "panels": [`,
    `    {`,
    `      "panelNumber": 1,`,
    `      "aspectRatio": "3:4",`,
    `      "sceneType": "phenomenon",`,
    `      "subjectCountTag": "no humans",`,
    `      "cameraShot": "Wide establishing shot",`,
    `      "isSilentPanel": false,`,
    `      "combatPhase": "inhale",`,
    `      "facingDirection": "right",`,
    `      "physicalStateVi": "<Trạng thái cơ thể / trang phục hiện tại>",`,
    `      "sceneDescriptionVi": "<Mô tả cảnh thật khung 1 bằng tiếng Việt>",`,
    `      "characterIds": [],`,
    `      "imagePromptEn": "<Danbooru tags tiếng Anh bám đúng bối cảnh + dị tượng khung 1>",`,
    `      "bubbles": [`,
    `        { "id": "b1", "speaker": "Dẫn chuyện", "text": "<Lời dẫn súc tích bám đúng khung 1>", "shape": "caption", "breathCue": "normal", "x": 8, "y": 6, "width": 44, "height": 16 }`,
    `      ]`,
    `    }`,
    `  ]`,
    `}`,
  ]
    .filter(Boolean)
    .join("\n");

  const useCloudFirst = input.scriptQualityMode !== "local_offline";
  const raw = await askGemini(prompt, [], {
    temperature: 0.45,
    maxOutputTokens: 2600,
    targetLang: "vi",
    preferredLocalModel: process.env.OLLAMA_MODEL || "lumina-story:4b",
    priorityOverride: useCloudFirst ? "cloud_first" : "local_first",
    forceLocalOnly: !useCloudFirst,
    cloudBudgetMs: useCloudFirst ? 8_000 : undefined,
  });

  const parsedObj = extractJsonObject(raw);
  if (parsedObj) {
    const validated = ComicScriptSchema.safeParse(parsedObj);
    if (validated.success) {
      const finalized = finalizeScriptPanels(
        {
          ...validated.data,
          recommendedLayout: validated.data.recommendedLayout || currentBeat.recommendedLayout,
          scriptModelUsed: getLastAIProviderUsed(),
        },
        style.id,
        count,
        input.existingCast,
        compactIdea,
        input.lockedEnvironmentAnchorEn,
        effectiveVoiceBible
      );
      return polishComicScriptDialogues(finalized, {
        mode: "one_prompt",
        sourceTextVi: compactIdea,
        previousPageSummary: input.previousEpisodeSummary,
        storyBibleVi: input.storyBibleVi,
        voiceBible: effectiveVoiceBible,
        continuityLedger: input.continuityLedger,
        scriptQualityMode: input.scriptQualityMode,
        existingCast: input.existingCast,
      });
    }
  }

  return analyzeNovelExcerptToComic({
    excerpt: compactIdea,
    title: `Tập ${epNum}: ${compactIdea.slice(0, 48)}`,
    artStyleId: style.id,
    panelCount: count,
    existingCast: input.existingCast,
    storyBibleVi: input.storyBibleVi,
    lockedEnvironmentAnchorEn: input.lockedEnvironmentAnchorEn,
    scriptQualityMode: input.scriptQualityMode,
    voiceBible: effectiveVoiceBible,
    continuityLedger: input.continuityLedger,
  });
}
