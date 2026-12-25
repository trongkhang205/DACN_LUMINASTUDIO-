import { parseStudioPagePayload } from "@/lib/studio/page-payload";

export interface KokoroLocalVoiceOption {
  id: string;
  name: string;
  label: string;
  gender: "male" | "female";
  roleHint: string;
}

/**
 * 6 giọng Tiếng Việt cục bộ của Kokoro-Vietnamese 24kHz ONNX (chạy 100% trên máy qua ai-service :8001, 0 VRAM GPU).
 */
export const KOKORO_LOCAL_VOICES: KokoroLocalVoiceOption[] = [
  {
    id: "kokoro:tuan_ngoc",
    name: "Tuấn Ngọc",
    label: "Tuấn Ngọc (Nam trầm • Dẫn chuyện)",
    gender: "male",
    roleHint: "narrator",
  },
  {
    id: "kokoro:manh_dung",
    name: "Mạnh Dũng",
    label: "Mạnh Dũng (Nam chính • Hào sảng)",
    gender: "male",
    roleHint: "lead_male",
  },
  {
    id: "kokoro:hung_thinh",
    name: "Hưng Thịnh",
    label: "Hưng Thịnh (Nam phụ • Lạnh lùng)",
    gender: "male",
    roleHint: "support_male",
  },
  {
    id: "kokoro:ngoc_huyen",
    name: "Ngọc Huyền",
    label: "Ngọc Huyền (Nữ chính • Dịu dàng)",
    gender: "female",
    roleHint: "lead_female",
  },
  {
    id: "kokoro:diem_trinh",
    name: "Diễm Trinh",
    label: "Diễm Trinh (Nữ phụ • Sắc sảo)",
    gender: "female",
    roleHint: "support_female",
  },
  {
    id: "kokoro:mai_linh",
    name: "Mai Linh",
    label: "Mai Linh (Nữ trẻ • Năng động)",
    gender: "female",
    roleHint: "young_female",
  },
];

export const KOKORO_VOICE_IDS = new Set(KOKORO_LOCAL_VOICES.map((v) => v.id));

export const DEFAULT_NARRATOR_VOICE = "kokoro:tuan_ngoc";
const MALE_CHARACTER_VOICES = ["kokoro:manh_dung", "kokoro:hung_thinh", "kokoro:tuan_ngoc"];
const FEMALE_CHARACTER_VOICES = ["kokoro:ngoc_huyen", "kokoro:diem_trinh", "kokoro:mai_linh"];

export interface DubbingCastHint {
  name: string;
  alias?: string | null;
  role?: string | null;
  personality?: string | null;
  appearancePromptEn?: string | null;
}

export type DubbingEngineMode = "edge" | "kokoro" | "browser";
export type DubbingLineShape = "oval" | "shout" | "whisper" | "thought" | "caption" | "narration";
export type DubbingEmotion = "calm" | "shout" | "whisper" | "sad" | "tense" | "question";
export type DubbingBreathCue =
  | "inhale_pause"
  | "panting_fast"
  | "calm_exhale"
  | "whisper"
  | "shout_impact"
  | "tense_low"
  | "normal";

export interface LineContextPacing {
  emotion: DubbingEmotion;
  emotionLabel: string;
  rateOffsetPct: number;
  pitchHz: number;
  pauseAfterMs: number;
}

export interface DubbingLine {
  id: string;
  sectionIndex: number;
  sectionLabel: string;
  speaker: string;
  text: string;
  shape: DubbingLineShape;
  breathCue?: DubbingBreathCue;
  defaultVoiceId: string;
  gender: "male" | "female";
  isNarrator: boolean;
  emotion: DubbingEmotion;
  emotionLabel: string;
  pauseAfterMs: number;
}

const SHOUT_CONTEXT_RE =
  /(!!|!\?|chết đi|dừng lại|dừng tay|cẩn thận|xông lên|ra tay|đỡ lấy|gào|hét|quát|gầm lên|rống lên|đáng ghét|không thể nào|khốn kiếp|giết|phá trận|tuyệt đối không)/i;
const TENSE_CONTEXT_RE =
  /(nguy hiểm|nhanh lên|không kịp|chạy đi|tấn công|kiếm khí|đột nhiên|bất ngờ|sát khí|cảnh giác|tránh ra|cứu với)/i;
const WHISPER_OR_SAD_RE =
  /(thầm nghĩ|thì thầm|khẽ nói|lẩm bẩm|đau lòng|nước mắt|khóc|xin lỗi|vĩnh biệt|cô đơn|bi thương|thở dài|im lặng|tiếc nuối)/i;

/**
 * Phân tích ngữ cảnh + dấu câu để AI tự điều chỉnh nhịp tốc độ, cao độ và độ dài khoảng nghỉ (150ms–650ms)
 * giữa các câu thoại & đoạn dẫn chuyện (không đọc đều đơ như máy).
 */
export function analyzeLineContextPacing(
  text: string,
  shape: DubbingLineShape,
  isSectionBreak = false,
  breathCue?: DubbingBreathCue
): LineContextPacing {
  const clean = (text || "").trim();
  const letters = clean.replace(/[^A-Za-zÀ-ỹ]/g, "");
  const upperLetters = letters.replace(/[^A-ZÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴÝỶỸ]/g, "");
  const isMostlyCaps = letters.length >= 6 && upperLetters.length / letters.length >= 0.72;

  // [V35-G3] Ưu tiên nhãn nhịp thở chiến đấu (breathCue) do Đạo diễn Mangaka gắn sẵn!
  if (breathCue === "shout_impact") {
    return {
      emotion: "shout",
      emotionLabel: "Bùng nổ",
      rateOffsetPct: 14,
      pitchHz: 4,
      pauseAfterMs: isSectionBreak ? 260 : 150,
    };
  }
  if (breathCue === "panting_fast") {
    return {
      emotion: "tense",
      emotionLabel: "Thở gấp",
      rateOffsetPct: 10,
      pitchHz: 2,
      pauseAfterMs: isSectionBreak ? 340 : 210,
    };
  }
  if (breathCue === "inhale_pause" || breathCue === "calm_exhale") {
    return {
      emotion: "whisper",
      emotionLabel: breathCue === "inhale_pause" ? "Hít sâu" : "Lắng đọng",
      rateOffsetPct: -12,
      pitchHz: -2,
      pauseAfterMs: isSectionBreak ? 680 : 540,
    };
  }
  if (breathCue === "whisper" || shape === "whisper") {
    return {
      emotion: "whisper",
      emotionLabel: "Thì thầm",
      rateOffsetPct: -13,
      pitchHz: -3,
      pauseAfterMs: isSectionBreak ? 620 : 500,
    };
  }
  if (breathCue === "tense_low") {
    return {
      emotion: "tense",
      emotionLabel: "Căng thẳng",
      rateOffsetPct: -4,
      pitchHz: -2,
      pauseAfterMs: isSectionBreak ? 440 : 300,
    };
  }

  if (shape === "shout" || SHOUT_CONTEXT_RE.test(clean) || isMostlyCaps) {
    return {
      emotion: "shout",
      emotionLabel: "Kịch tính",
      rateOffsetPct: 12,
      pitchHz: 3,
      pauseAfterMs: isSectionBreak ? 280 : 165,
    };
  }

  if (shape === "thought" || /(\.\.\.|…)/.test(clean) || WHISPER_OR_SAD_RE.test(clean)) {
    const isSad = /(đau lòng|nước mắt|khóc|xin lỗi|vĩnh biệt|bi thương|cô đơn)/i.test(clean);
    return {
      emotion: isSad ? "sad" : "whisper",
      emotionLabel: isSad ? "Trầm lắng" : "Thì thầm",
      rateOffsetPct: -11,
      pitchHz: -2,
      pauseAfterMs: isSectionBreak ? 600 : 500,
    };
  }

  if (TENSE_CONTEXT_RE.test(clean)) {
    return {
      emotion: "tense",
      emotionLabel: "Gấp gáp",
      rateOffsetPct: 8,
      pitchHz: 2,
      pauseAfterMs: isSectionBreak ? 320 : 190,
    };
  }

  if (/\?/.test(clean)) {
    return {
      emotion: "question",
      emotionLabel: "Hỏi đáp",
      rateOffsetPct: 2,
      pitchHz: 2,
      pauseAfterMs: isSectionBreak ? 420 : 290,
    };
  }

  if (shape === "caption" || shape === "narration") {
    return {
      emotion: "calm",
      emotionLabel: "Kể chuyện",
      rateOffsetPct: -4,
      pitchHz: -2,
      pauseAfterMs: isSectionBreak ? 620 : 420,
    };
  }

  return {
    emotion: "calm",
    emotionLabel: "Đối thoại",
    rateOffsetPct: 3,
    pitchHz: 0,
    pauseAfterMs: isSectionBreak ? 420 : 240,
  };
}

export function getKokoroVoiceMeta(voiceId: string): KokoroLocalVoiceOption {
  return (
    KOKORO_LOCAL_VOICES.find((v) => v.id === voiceId) || KOKORO_LOCAL_VOICES[0]
  );
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function normalizeSpeakerKey(speaker: string): string {
  return speaker.trim().toLowerCase().replace(/\s+/g, " ");
}

function isNarratorSpeaker(speaker: string, shape?: string): boolean {
  if (shape === "caption" || shape === "narration") return true;
  const key = normalizeSpeakerKey(speaker);
  if (!key) return true;
  return /^(dẫn chuyện|người kể|tự sự|narrator|narration|lời dẫn|mô tả|chương)$/.test(key);
}

function detectDialoguePronounGender(text: string): "male" | "female" | null {
  const low = (text || "").toLowerCase();
  const femaleSelf =
    /(thiếp|tiểu nữ|muội|tỷ tỷ|sư muội|sư tỷ|cô nương|tiểu thư|nữ nhi|nô tỳ|mẹ ơi|chị ấy)/i;
  const maleSelf =
    /(lão tử|bản tọa|bản vương|huynh trưởng|sư huynh|sư đệ|tiểu tử|đại ca|trẫm|bần đạo|bần tăng|tại hạ|tiểu đệ|anh trai)/i;
  const isF = femaleSelf.test(low);
  const isM = maleSelf.test(low);
  if (isF && !isM) return "female";
  if (isM && !isF) return "male";
  return null;
}

function detectAttributionSpeaker(
  contextText: string,
  castHints?: DubbingCastHint[]
): { speaker: string; gender: "male" | "female" } | null {
  const low = (contextText || "").toLowerCase();
  if (!low.trim()) return null;

  if (castHints && castHints.length > 0) {
    for (const c of castHints) {
      const name = (c.name || "").trim();
      const alias = (c.alias || "").trim();
      if (name.length >= 2 && low.includes(name.toLowerCase())) {
        return { speaker: name, gender: detectSpeakerGender(name, castHints) };
      }
      if (alias.length >= 2 && low.includes(alias.toLowerCase())) {
        return { speaker: name || alias, gender: detectSpeakerGender(name || alias, castHints) };
      }
    }
  }

  const femaleAttr =
    /(nàng|cô gái|thiếu nữ|sư muội|sư tỷ|tiểu thư|cô nương|công chúa|nữ tử|tiên tử|hoàng hậu|mỹ nữ|cô ấy|chị ấy|bà ấy)/i;
  const maleAttr =
    /(hắn|chàng|thiếu niên|sư huynh|sư phụ|lão giả|lão tổ|đại hiệp|kiếm khách|công tử|vương gia|hoàng đế|tướng quân|anh ấy|ông ấy|gã)/i;

  const fMatch = low.match(femaleAttr);
  const mMatch = low.match(maleAttr);
  if (fMatch && (!mMatch || (fMatch.index ?? 0) >= (mMatch.index ?? 0))) {
    return { speaker: "Nhân vật nữ", gender: "female" };
  }
  if (mMatch) {
    return { speaker: "Nhân vật nam", gender: "male" };
  }
  return null;
}

export function detectSpeakerGender(
  speaker: string,
  castHints?: DubbingCastHint[]
): "male" | "female" {
  const key = normalizeSpeakerKey(speaker);
  const matchedHint = (castHints || []).find((c) => {
    const cname = normalizeSpeakerKey(c.name || "");
    const calias = normalizeSpeakerKey(c.alias || "");
    return (
      (cname && (cname === key || key.includes(cname) || cname.includes(key))) ||
      (calias && (calias === key || key.includes(calias)))
    );
  });

  const combined = [
    speaker,
    matchedHint?.role || "",
    matchedHint?.personality || "",
    matchedHint?.appearancePromptEn || "",
  ]
    .join(" ")
    .toLowerCase();

  const femalePattern =
    /\b(1girl|female|woman|girl|lady|princess|maiden|empress|queen|witch|goddess)\b|(tiên tử|sư muội|sư tỷ|công chúa|thiếu nữ|tiểu thư|nữ chính|nữ phụ|nữ hiệp|nữ tử|cô nương|muội|tỷ|mỹ nữ|hoàng hậu|yêu nữ|nhi$|tuyết|ngọc|linh|hương|hoa|lan|vy|my|nguyệt|dao|nhã|yến|diễm|huyền|mai|như|thảo|quỳnh|trúc)/i;
  const malePattern =
    /\b(1boy|male|man|boy|swordsman|warrior|prince|emperor|king|master|elder)\b|(sư huynh|sư phụ|đại hiệp|kiếm khách|thiếu niên|nam chính|nam phụ|nam tử|công tử|lão gia|lão tổ|huynh|đệ|vương gia|hoàng đế|tướng quân|ma tôn|phong|mặc|long|thiên|hạo|khang|minh|kiệt|hùng|dũng|vũ|trần|lâm|sở|tần|tiêu|diệp|hàn)/i;

  if (femalePattern.test(combined) && !/\b(1boy|male focus|young man)\b/i.test(combined)) {
    return "female";
  }
  if (malePattern.test(combined)) {
    return "male";
  }
  // Fallback trung tính theo tên để 2 nhân vật khác nhau dễ có giọng tương phản
  return stableHash(key) % 2 === 0 ? "male" : "female";
}

/**
 * Phân vai giọng đọc cục bộ Kokoro-VI nhất quán cho từng nhân vật xuyên suốt toàn bộ các trang/chương.
 */
export function assignVoiceForSpeaker(
  speaker: string,
  shape?: string,
  castHints?: DubbingCastHint[],
  assignedCache?: Map<string, string>
): { voiceId: string; voiceLabel: string; gender: "male" | "female"; isNarrator: boolean } {
  if (isNarratorSpeaker(speaker, shape)) {
    const meta = getKokoroVoiceMeta(DEFAULT_NARRATOR_VOICE);
    return {
      voiceId: meta.id,
      voiceLabel: meta.name,
      gender: meta.gender,
      isNarrator: true,
    };
  }

  const key = normalizeSpeakerKey(speaker);
  if (assignedCache && assignedCache.has(key)) {
    const cachedId = assignedCache.get(key)!;
    const meta = getKokoroVoiceMeta(cachedId);
    return {
      voiceId: meta.id,
      voiceLabel: meta.name,
      gender: meta.gender,
      isNarrator: false,
    };
  }

  const gender = detectSpeakerGender(speaker, castHints);
  const pool = gender === "female" ? FEMALE_CHARACTER_VOICES : MALE_CHARACTER_VOICES;

  let chosenId = pool[stableHash(key) % pool.length];
  if (assignedCache) {
    // Ưu tiên chọn giọng trong pool chưa bị trùng với nhân vật khác trước đó
    const usedIds = new Set(assignedCache.values());
    const unused = pool.find((id) => !usedIds.has(id));
    if (unused) {
      chosenId = unused;
    } else {
      const sameGenderCount = Array.from(assignedCache.values()).filter((id) =>
        pool.includes(id)
      ).length;
      chosenId = pool[sameGenderCount % pool.length];
    }
    assignedCache.set(key, chosenId);
  }

  const meta = getKokoroVoiceMeta(chosenId);
  return {
    voiceId: meta.id,
    voiceLabel: meta.name,
    gender: meta.gender,
    isNarrator: false,
  };
}

function cleanSpeechText(raw: string): string {
  return (raw || "")
    .replace(/\s+/g, " ")
    .replace(/^["'“”«»「」『』—–\-•\s]+|["'“”«»「」『』\s]+$/g, "")
    .trim();
}

export interface ComicPageDubbingInput {
  id?: string;
  pageNumber?: number;
  title?: string;
  composedImageUrl?: string | null;
  panelsJson?: string | null;
}

/**
 * Rút trích danh sách thoại lồng tiếng từ các trang Truyện Tranh (ưu tiên canvasBubbles đã chỉnh sửa trên Studio).
 */
export function extractComicDubbingLines(
  pages: ComicPageDubbingInput[],
  castHints?: DubbingCastHint[]
): DubbingLine[] {
  const validPages = pages.filter((p) => Boolean(p.composedImageUrl));
  const lines: DubbingLine[] = [];
  const assignedCache = new Map<string, string>();
  let seq = 1;

  validPages.forEach((pg, pageIdx) => {
    const payload = parseStudioPagePayload(pg.panelsJson);
    const sectionLabel = `Trang ${pageIdx + 1}`;
    let pageAdded = 0;

    if (payload.canvasBubbles && payload.canvasBubbles.length > 0) {
      const sorted = [...payload.canvasBubbles].sort(
        (a, b) => (a.readingOrder ?? 0) - (b.readingOrder ?? 0)
      );
      for (const b of sorted) {
        if (b.shape === "sfx") continue;
        const text = cleanSpeechText(b.translatedText || b.originalText || "");
        if (!/[\p{L}\p{N}]/u.test(text)) continue;
        const shape: DubbingLineShape =
          b.shape === "shout"
            ? "shout"
            : b.shape === "whisper"
              ? "whisper"
              : b.shape === "cloud"
                ? "thought"
                : b.shape === "caption"
                  ? "caption"
                  : "oval";
        const breathCue = (b as { breathCue?: DubbingBreathCue }).breathCue;
        const speaker =
          shape === "caption"
            ? "Dẫn chuyện"
            : (b.speaker || "").trim() || "Nhân vật";
        const assigned = assignVoiceForSpeaker(speaker, shape, castHints, assignedCache);
        const pacing = analyzeLineContextPacing(text, shape, false, breathCue);
        lines.push({
          id: `comic_dub_${pageIdx}_${seq++}`,
          sectionIndex: pageIdx,
          sectionLabel,
          speaker: assigned.isNarrator ? "Dẫn chuyện" : speaker,
          text,
          shape,
          breathCue,
          defaultVoiceId: assigned.voiceId,
          gender: assigned.gender,
          isNarrator: assigned.isNarrator,
          emotion: pacing.emotion,
          emotionLabel: pacing.emotionLabel,
          pauseAfterMs: pacing.pauseAfterMs,
        });
        pageAdded++;
      }
    }

    if (pageAdded === 0 && payload.panels.length > 0) {
      for (const panel of payload.panels) {
        const bubbles = panel.bubbles || [];
        for (const b of bubbles) {
          if (b.shape === "sfx") continue;
          const text = cleanSpeechText(b.text || "");
          if (!/[\p{L}\p{N}]/u.test(text)) continue;
          const shape: DubbingLineShape =
            b.shape === "shout"
              ? "shout"
              : b.shape === "whisper"
                ? "whisper"
                : b.shape === "cloud"
                  ? "thought"
                  : b.shape === "caption"
                    ? "caption"
                    : "oval";
          const breathCue = b.breathCue as DubbingBreathCue | undefined;
          const speaker =
            shape === "caption"
              ? "Dẫn chuyện"
              : (b.speaker || panel.charactersInPanel?.[0] || "").trim() || "Nhân vật";
          const assigned = assignVoiceForSpeaker(speaker, shape, castHints, assignedCache);
          const pacing = analyzeLineContextPacing(text, shape, false, breathCue);
          lines.push({
            id: `comic_dub_${pageIdx}_${seq++}`,
            sectionIndex: pageIdx,
            sectionLabel,
            speaker: assigned.isNarrator ? "Dẫn chuyện" : speaker,
            text,
            shape,
            breathCue,
            defaultVoiceId: assigned.voiceId,
            gender: assigned.gender,
            isNarrator: assigned.isNarrator,
            emotion: pacing.emotion,
            emotionLabel: pacing.emotionLabel,
            pauseAfterMs: pacing.pauseAfterMs,
          });
          pageAdded++;
        }
      }
    }

    // Nếu trang truyện cũ không có bóng thoại nhưng có mô tả cảnh, dùng giọng Dẫn chuyện đọc tóm tắt khung!
    if (pageAdded === 0 && payload.panels.length > 0) {
      for (const panel of payload.panels) {
        const desc = cleanSpeechText(panel.sceneDescriptionVi || "");
        if (!desc || desc.length < 6) continue;
        const pacing = analyzeLineContextPacing(desc, "narration", true);
        lines.push({
          id: `comic_dub_${pageIdx}_${seq++}`,
          sectionIndex: pageIdx,
          sectionLabel,
          speaker: "Dẫn chuyện",
          text: desc,
          shape: "narration",
          defaultVoiceId: DEFAULT_NARRATOR_VOICE,
          gender: "male",
          isNarrator: true,
          emotion: pacing.emotion,
          emotionLabel: pacing.emotionLabel,
          pauseAfterMs: pacing.pauseAfterMs,
        });
      }
    }
  });

  // Cuối mỗi trang nghỉ dài hơn nhẹ để chuyển trang tự nhiên
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].sectionIndex !== lines[i + 1].sectionIndex) {
      lines[i].pauseAfterMs = Math.max(lines[i].pauseAfterMs, 560);
    }
  }

  return lines;
}

export interface InternetMangaBubbleInput {
  id?: string;
  translatedText?: string;
  originalText?: string;
  shape?: string;
  speaker?: string;
  readingOrder?: number;
  y?: number;
  x?: number;
}

export interface InternetMangaPageDubbingInput {
  pageIndex: number;
  bubbles?: InternetMangaBubbleInput[] | null;
}

/**
 * Rút trích danh sách thoại lồng tiếng cho Truyện Tranh Manga gốc lấy từ Internet (đã quét OCR & dịch trên /read hoặc /studio).
 * Tự bỏ SFX, sắp đúng readingOrder, đoán giới tính Nam/Nữ theo đại từ & xoay vòng A→B tự nhiên khi đối đáp!
 */
export function extractInternetMangaDubbingLines(
  pages: InternetMangaPageDubbingInput[],
  castHints?: DubbingCastHint[]
): DubbingLine[] {
  const lines: DubbingLine[] = [];
  const assignedCache = new Map<string, string>();
  let seq = 1;
  let lastSpeakerKey = "";

  const sortedPages = [...pages].sort((a, b) => a.pageIndex - b.pageIndex);

  for (const pg of sortedPages) {
    const rawBubbles = Array.isArray(pg.bubbles) ? pg.bubbles : [];
    if (rawBubbles.length === 0) continue;

    const ordered = [...rawBubbles].sort((a, b) => {
      const ra = typeof a.readingOrder === "number" ? a.readingOrder : 9999;
      const rb = typeof b.readingOrder === "number" ? b.readingOrder : 9999;
      if (ra !== rb) return ra - rb;
      return (a.y ?? 0) - (b.y ?? 0);
    });

    const sectionLabel = `Trang ${pg.pageIndex + 1}`;
    for (let i = 0; i < ordered.length; i++) {
      const b = ordered[i];
      const rawShape = (b.shape || "oval").toLowerCase();
      if (rawShape === "sfx") continue;

      const text = cleanSpeechText(b.translatedText || b.originalText || "");
      if (!/[\p{L}\p{N}]/u.test(text)) continue;

      const shape: DubbingLineShape =
        rawShape === "shout"
          ? "shout"
          : rawShape === "whisper"
            ? "whisper"
            : rawShape === "cloud" || rawShape === "thought"
              ? "thought"
              : rawShape === "caption" || rawShape === "narration"
                ? "caption"
                : "oval";

      let speaker = (b.speaker || "").trim();
      if (shape === "caption") {
        speaker = "Dẫn chuyện";
      } else if (!speaker) {
        const pronounGender = detectDialoguePronounGender(text);
        if (pronounGender === "female") {
          speaker = "Nhân vật nữ";
        } else if (pronounGender === "male") {
          speaker = "Nhân vật nam";
        } else {
          // Xoay vòng đối đáp A→B tự nhiên khi Manga không ghi tên người nói
          speaker = lastSpeakerKey === "Nhân vật nam" ? "Nhân vật nữ" : "Nhân vật nam";
        }
      }

      const assigned = assignVoiceForSpeaker(speaker, shape, castHints, assignedCache);
      if (!assigned.isNarrator) {
        lastSpeakerKey = speaker;
      }
      const isLastInPage = i === ordered.length - 1;
      const pacing = analyzeLineContextPacing(text, shape, isLastInPage);
      lines.push({
        id: `manga_dub_${pg.pageIndex}_${seq++}`,
        sectionIndex: pg.pageIndex,
        sectionLabel,
        speaker: assigned.isNarrator ? "Dẫn chuyện" : speaker,
        text,
        shape,
        defaultVoiceId: assigned.voiceId,
        gender: assigned.gender,
        isNarrator: assigned.isNarrator,
        emotion: pacing.emotion,
        emotionLabel: pacing.emotionLabel,
        pauseAfterMs: pacing.pauseAfterMs,
      });
    }
  }

  return lines;
}

export interface NovelChapterDubbingInput {
  id: string;
  chapterNumber: number;
  title: string;
  content: string;
}

function splitParagraphIntoSpeechChunks(paragraph: string, maxLen = 260): string[] {
  const cleaned = paragraph.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const sentences = cleaned.match(/[^.!?…]+[.!?…]*\s*/g) || [cleaned];
  const chunks: string[] = [];
  let buf = "";

  for (const s of sentences) {
    const part = s.trim();
    if (!part) continue;
    if (buf.length + part.length + 1 <= maxLen) {
      buf = buf ? `${buf} ${part}` : part;
    } else {
      if (buf) chunks.push(buf);
      if (part.length > maxLen) {
        // Cắt theo dấu phẩy nếu câu quá dài
        const clauses = part.split(/(?<=[,;:])\s+/);
        let sub = "";
        for (const c of clauses) {
          if (sub.length + c.length + 1 <= maxLen) {
            sub = sub ? `${sub} ${c}` : c;
          } else {
            if (sub) chunks.push(sub);
            sub = c.slice(0, maxLen);
          }
        }
        buf = sub;
      } else {
        buf = part;
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/**
 * Tách nội dung Tiểu thuyết / Truyện Chữ AI thành luồng Radio Drama đa giọng:
 * - Tách rạch ròi lời dẫn ngoài ngoặc (Dẫn chuyện) và lời thoại trong ngoặc kép ("..." / “...” / — ...).
 * - Nhận diện Nam/Nữ theo lời dẫn trước/sau ngoặc + bộ nhớ lượt đối đáp A→B→A→B!
 * - Gắn nhịp nghỉ & sắc thái cảm xúc động cho từng câu!
 */
export function extractNovelDubbingLines(
  chapters: NovelChapterDubbingInput[],
  castHints?: DubbingCastHint[]
): DubbingLine[] {
  const lines: DubbingLine[] = [];
  const assignedCache = new Map<string, string>();
  let seq = 1;

  // Bộ nhớ lượt hội thoại A→B→A→B cho các dòng thoại liên tiếp không ghi tên
  const recentSpeakers: string[] = [];
  const recordSpeaker = (name: string) => {
    const idx = recentSpeakers.indexOf(name);
    if (idx !== -1) recentSpeakers.splice(idx, 1);
    recentSpeakers.unshift(name);
    if (recentSpeakers.length > 2) recentSpeakers.pop();
  };

  chapters.forEach((ch, chIdx) => {
    const sectionLabel = `Chương ${ch.chapterNumber}`;
    const headingText = cleanSpeechText(`Chương ${ch.chapterNumber}: ${ch.title}`);
    if (headingText) {
      lines.push({
        id: `novel_dub_${chIdx}_${seq++}`,
        sectionIndex: chIdx,
        sectionLabel,
        speaker: "Dẫn chuyện",
        text: headingText,
        shape: "narration",
        defaultVoiceId: DEFAULT_NARRATOR_VOICE,
        gender: "male",
        isNarrator: true,
        emotion: "calm",
        emotionLabel: "Kể chuyện",
        pauseAfterMs: 600,
      });
    }

    const paragraphs = (ch.content || "")
      .split(/\n+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2);

    let lastNarrationContext = "";

    for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
      const para = paragraphs[pIdx];
      const isLastPara = pIdx === paragraphs.length - 1;

      // Trường hợp 1: Gạch đầu dòng đối thoại kiểu Việt Nam ("— Ngươi đi đâu?" hoặc "- Đừng lại gần!")
      if (/^[—–\-]\s*\S/.test(para)) {
        const rawDialog = para.replace(/^[—–\-]\s*/, "").trim();
        const attrFromCtx =
          detectAttributionSpeaker(rawDialog, castHints) ||
          detectAttributionSpeaker(lastNarrationContext, castHints);
        const pronounGender = detectDialoguePronounGender(rawDialog);

        let speaker = "";
        if (attrFromCtx) {
          speaker = attrFromCtx.speaker;
        } else if (pronounGender) {
          speaker = pronounGender === "female" ? "Nhân vật nữ" : "Nhân vật nam";
        } else if (recentSpeakers.length >= 2) {
          speaker = recentSpeakers[1]; // Đảo lượt A→B→A→B
        } else if (recentSpeakers.length === 1) {
          const prevG = detectSpeakerGender(recentSpeakers[0], castHints);
          speaker = prevG === "male" ? "Nhân vật nữ" : "Nhân vật nam";
        } else {
          speaker = "Nhân vật nam";
        }

        recordSpeaker(speaker);
        const shape: DubbingLineShape = SHOUT_CONTEXT_RE.test(rawDialog)
          ? "shout"
          : WHISPER_OR_SAD_RE.test(rawDialog)
            ? "thought"
            : "oval";
        const assigned = assignVoiceForSpeaker(speaker, shape, castHints, assignedCache);
        const chunks = splitParagraphIntoSpeechChunks(rawDialog, 250);
        chunks.forEach((ck, ci) => {
          const cleanChunk = cleanSpeechText(ck);
          if (!cleanChunk || cleanChunk.length < 2) return;
          const pacing = analyzeLineContextPacing(cleanChunk, shape, isLastPara && ci === chunks.length - 1);
          lines.push({
            id: `novel_dub_${chIdx}_${seq++}`,
            sectionIndex: chIdx,
            sectionLabel,
            speaker: assigned.isNarrator ? "Dẫn chuyện" : speaker,
            text: cleanChunk,
            shape,
            defaultVoiceId: assigned.voiceId,
            gender: assigned.gender,
            isNarrator: assigned.isNarrator,
            emotion: pacing.emotion,
            emotionLabel: pacing.emotionLabel,
            pauseAfterMs: pacing.pauseAfterMs,
          });
        });
        lastNarrationContext = "";
        continue;
      }

      // Trường hợp 2: Đoạn có ngoặc kép ("..." hoặc “...” hoặc «...» hoặc 「...」) -> tách rạch ròi Dẫn chuyện & Thoại!
      const quoteRegex = /(["“«「][^"”»」]{2,}["”»」])/g;
      const parts = para.split(quoteRegex).filter((seg) => seg.trim().length > 0);
      const hasQuoted = parts.some((seg) => /^["“«「]/.test(seg.trim()));

      if (!hasQuoted) {
        lastNarrationContext = para;
        const chunks = splitParagraphIntoSpeechChunks(para, 260);
        chunks.forEach((ck, ci) => {
          const cleanChunk = cleanSpeechText(ck);
          if (!cleanChunk || cleanChunk.length < 2) return;
          const pacing = analyzeLineContextPacing(cleanChunk, "narration", isLastPara && ci === chunks.length - 1);
          lines.push({
            id: `novel_dub_${chIdx}_${seq++}`,
            sectionIndex: chIdx,
            sectionLabel,
            speaker: "Dẫn chuyện",
            text: cleanChunk,
            shape: "narration",
            defaultVoiceId: DEFAULT_NARRATOR_VOICE,
            gender: "male",
            isNarrator: true,
            emotion: pacing.emotion,
            emotionLabel: pacing.emotionLabel,
            pauseAfterMs: pacing.pauseAfterMs,
          });
        });
        continue;
      }

      for (let sIdx = 0; sIdx < parts.length; sIdx++) {
        const seg = parts[sIdx].trim();
        const isQuote = /^["“«「]/.test(seg);
        if (!isQuote) {
          lastNarrationContext = seg;
          const cleanNar = cleanSpeechText(seg);
          if (!cleanNar || cleanNar.length < 2) continue;
          const pacing = analyzeLineContextPacing(cleanNar, "narration", false);
          lines.push({
            id: `novel_dub_${chIdx}_${seq++}`,
            sectionIndex: chIdx,
            sectionLabel,
            speaker: "Dẫn chuyện",
            text: cleanNar,
            shape: "narration",
            defaultVoiceId: DEFAULT_NARRATOR_VOICE,
            gender: "male",
            isNarrator: true,
            emotion: pacing.emotion,
            emotionLabel: pacing.emotionLabel,
            pauseAfterMs: sIdx < parts.length - 1 ? 180 : pacing.pauseAfterMs,
          });
          continue;
        }

        const prevSeg = sIdx > 0 ? parts[sIdx - 1] : lastNarrationContext;
        const nextSeg = sIdx + 1 < parts.length ? parts[sIdx + 1] : "";
        const attr =
          detectAttributionSpeaker(prevSeg, castHints) ||
          detectAttributionSpeaker(nextSeg, castHints);
        const pronounGender = detectDialoguePronounGender(seg);

        let speaker = "";
        if (attr) {
          speaker = attr.speaker;
        } else if (pronounGender) {
          speaker = pronounGender === "female" ? "Nhân vật nữ" : "Nhân vật nam";
        } else if (recentSpeakers.length >= 2) {
          speaker = recentSpeakers[1];
        } else if (recentSpeakers.length === 1) {
          const prevG = detectSpeakerGender(recentSpeakers[0], castHints);
          speaker = prevG === "male" ? "Nhân vật nữ" : "Nhân vật nam";
        } else {
          speaker = "Nhân vật nam";
        }
        recordSpeaker(speaker);

        const shape: DubbingLineShape = SHOUT_CONTEXT_RE.test(seg) || SHOUT_CONTEXT_RE.test(prevSeg)
          ? "shout"
          : WHISPER_OR_SAD_RE.test(seg) || WHISPER_OR_SAD_RE.test(prevSeg)
            ? "thought"
            : "oval";
        const assigned = assignVoiceForSpeaker(speaker, shape, castHints, assignedCache);
        const chunks = splitParagraphIntoSpeechChunks(seg, 250);
        chunks.forEach((ck, ci) => {
          const cleanChunk = cleanSpeechText(ck);
          if (!cleanChunk || cleanChunk.length < 2) return;
          const pacing = analyzeLineContextPacing(
            cleanChunk,
            shape,
            isLastPara && sIdx === parts.length - 1 && ci === chunks.length - 1
          );
          lines.push({
            id: `novel_dub_${chIdx}_${seq++}`,
            sectionIndex: chIdx,
            sectionLabel,
            speaker: assigned.isNarrator ? "Dẫn chuyện" : speaker,
            text: cleanChunk,
            shape,
            defaultVoiceId: assigned.voiceId,
            gender: assigned.gender,
            isNarrator: assigned.isNarrator,
            emotion: pacing.emotion,
            emotionLabel: pacing.emotionLabel,
            pauseAfterMs: pacing.pauseAfterMs,
          });
        });
      }
      lastNarrationContext = "";
    }
  });

  return lines;
}

/**
 * [V40-G07.2] Chuẩn hóa số, ngày tháng, giờ giấc sang dạng lời nói Tiếng Việt tự nhiên cho TTS
 * mà vẫn bảo toàn 100% tên riêng (Lục Trầm, Bạch Linh Nhi, Nguyễn...) và không làm đổi văn bản hiển thị phụ đề.
 */
export function normalizeTextForVietnameseSpeech(raw: string): string {
  if (!raw) return "";
  let out = raw;

  // 1) Ngày/tháng/năm (DD/MM/YYYY) — tránh lặp chữ "ngày" nếu phía trước đã có "ngày"
  out = out.replace(
    /(?:(ngày)\s+)?\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/(\d{4})\b/gi,
    (_m, prefix: string | undefined, dd: string, mm: string, yyyy: string) => {
      const head = prefix ? prefix : "ngày";
      return `${head} ${Number(dd)} tháng ${Number(mm)} năm ${yyyy}`;
    }
  );

  // 2) Ngày/tháng ngắn khi có từ chỉ thời gian đứng trước ("ngày 24/12", "đêm 24/12")
  out = out.replace(
    /\b(ngày|đêm|sáng|trưa|chiều|tối)\s+(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\b(?!\/\d)/gi,
    (_m, prefix: string, dd: string, mm: string) =>
      `${prefix} ${Number(dd)} tháng ${Number(mm)}`
  );

  // 3) Giờ 24h (HH:MM, ví dụ 00:17 -> "0 giờ 17 phút", 18:00 -> "18 giờ")
  out = out.replace(
    /\b([01]?\d|2[0-3]):([0-5]\d)\b(?!:\d)/g,
    (_m, hh: string, mm: string) => {
      const h = Number(hh);
      const m = Number(mm);
      return m === 0 ? `${h} giờ` : `${h} giờ ${m} phút`;
    }
  );

  // 4) Dấu chấm phân tách hàng nghìn kiểu Việt Nam (13.500 -> 13500, 1.250.000 -> 1250000)
  out = out.replace(/\b(\d{1,3}(?:\.\d{3})+)\b/g, (num) => num.replace(/\./g, ""));

  // 5) Số thập phân dấu phẩy (1,5 -> "1 phẩy 5")
  out = out.replace(/\b(\d+),(\d+)\b/g, "$1 phẩy $2");

  // 6) Phần trăm (95% -> "95 phần trăm")
  out = out.replace(/(\d+(?:\s+phẩy\s+\d+)?)\s*%/g, "$1 phần trăm");

  return out.replace(/\s+/g, " ").trim();
}

export interface DubbingPlaybackLedger {
  heardIds: ReadonlySet<string>;
  failedIds: ReadonlySet<string>;
  lastError: string | null;
}

export function createDubbingPlaybackLedger(): DubbingPlaybackLedger {
  return {
    heardIds: new Set<string>(),
    failedIds: new Set<string>(),
    lastError: null,
  };
}

/**
 * Đánh dấu đoạn âm thanh bị lỗi: tuyệt đối KHÔNG bao giờ đưa vào heardIds.
 */
export function markDubbingSegmentFailed(
  ledger: DubbingPlaybackLedger,
  lineId: string,
  errorMessage: string
): DubbingPlaybackLedger {
  const nextHeard = new Set(ledger.heardIds);
  nextHeard.delete(lineId);
  const nextFailed = new Set(ledger.failedIds);
  if (lineId) nextFailed.add(lineId);
  return {
    heardIds: nextHeard,
    failedIds: nextFailed,
    lastError: errorMessage || "Không thể phát đoạn âm thanh này.",
  };
}

/**
 * Chỉ đánh dấu đã nghe khi đoạn âm thanh thực sự phát hoàn tất không lỗi.
 */
export function markDubbingSegmentHeard(
  ledger: DubbingPlaybackLedger,
  lineId: string
): DubbingPlaybackLedger {
  const nextHeard = new Set(ledger.heardIds);
  if (lineId) nextHeard.add(lineId);
  const nextFailed = new Set(ledger.failedIds);
  nextFailed.delete(lineId);
  return {
    heardIds: nextHeard,
    failedIds: nextFailed,
    lastError: null,
  };
}

export const LUMINA_EXCLUSIVE_AUDIO_EVENT = "lumina-exclusive-audio-start";

function resolveAudioEventTarget(target?: EventTarget | null): EventTarget | null {
  if (target) return target;
  if (typeof window !== "undefined") return window;
  return null;
}

/**
 * Đảm bảo toàn ứng dụng chỉ có tối đa 1 luồng âm thanh phát tại một thời điểm
 * (giữa Global AudioPlayer và mọi phiên StudioDubbingPlayer).
 */
export function claimExclusiveAudioStream(
  sourceId: string,
  target?: EventTarget | null
): void {
  const bus = resolveAudioEventTarget(target);
  if (!bus || !sourceId) return;
  bus.dispatchEvent(
    new CustomEvent(LUMINA_EXCLUSIVE_AUDIO_EVENT, {
      detail: { sourceId },
    })
  );
}

export function subscribeExclusiveAudioStream(
  sourceId: string,
  onOtherClaimed: (otherSourceId: string) => void,
  target?: EventTarget | null
): () => void {
  const bus = resolveAudioEventTarget(target);
  if (!bus || !sourceId) return () => {};
  const handler = (event: Event) => {
    const otherId = (event as CustomEvent<{ sourceId?: string }>)?.detail?.sourceId;
    if (otherId && otherId !== sourceId) {
      onOtherClaimed(otherId);
    }
  };
  bus.addEventListener(LUMINA_EXCLUSIVE_AUDIO_EVENT, handler);
  return () => {
    bus.removeEventListener(LUMINA_EXCLUSIVE_AUDIO_EVENT, handler);
  };
}
