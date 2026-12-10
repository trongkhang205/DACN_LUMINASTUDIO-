/**
 * Động cơ Cảm xúc & Cặp Giọng Nữ/Nam Bản Ngữ cho ĐỦ 11+ Ngôn Ngữ (V8)
 * - Dùng rate + pitch (giữ volume="+0%" trên Edge-TTS server để đạt 100% ổn định, không 1006).
 * - Điều chỉnh gain nhẹ qua HTMLAudioElement.volume ở phía trình duyệt.
 * - Hoạt động 0ms (không tốn quota AI, không thêm độ trễ).
 */

export type EmotionMode = "auto" | "storyteller" | "dramatic" | "gentle" | "cheerful";

export type DetectedEmotionId =
  | "narrative"
  | "dramatic"
  | "melancholic"
  | "dialogue"
  | "cheerful"
  | "storyteller"
  | "gentle";

export interface VoiceOption {
  id: string;
  label: string;
  gender: "female" | "male";
}

export const KOKORO_VI_VOICE_OPTIONS: VoiceOption[] = [
  { id: "kokoro:ngoc_huyen", label: "Nữ (Ngọc Huyền)", gender: "female" },
  { id: "kokoro:diem_trinh", label: "Nữ (Diễm Trinh)", gender: "female" },
  { id: "kokoro:mai_linh", label: "Nữ (Mai Linh)", gender: "female" },
  { id: "kokoro:manh_dung", label: "Nam (Mạnh Dũng)", gender: "male" },
  { id: "kokoro:hung_thinh", label: "Nam (Hưng Thịnh)", gender: "male" },
  { id: "kokoro:tuan_ngoc", label: "Nam (Tuấn Ngọc)", gender: "male" },
];

export function getKokoroViVoiceLabel(voiceId: string): string {
  const hit = KOKORO_VI_VOICE_OPTIONS.find((v) => v.id === voiceId);
  return hit ? hit.label : "Nữ (Ngọc Huyền)";
}

export interface LangVoicePair {
  lang: string;
  female: VoiceOption;
  male: VoiceOption;
}

export const LANG_VOICE_PAIRS: Record<string, LangVoicePair> = {
  vi: {
    lang: "vi",
    female: { id: "vi-VN-HoaiMyNeural", label: "Nữ (Hoài My)", gender: "female" },
    male: { id: "vi-VN-NamMinhNeural", label: "Nam (Nam Minh)", gender: "male" },
  },
  en: {
    lang: "en",
    female: { id: "en-US-AriaNeural", label: "Nữ (Aria)", gender: "female" },
    male: { id: "en-US-GuyNeural", label: "Nam (Guy)", gender: "male" },
  },
  ja: {
    lang: "ja",
    female: { id: "ja-JP-NanamiNeural", label: "Nữ (Nanami)", gender: "female" },
    male: { id: "ja-JP-KeitaNeural", label: "Nam (Keita)", gender: "male" },
  },
  ko: {
    lang: "ko",
    female: { id: "ko-KR-SunHiNeural", label: "Nữ (SunHi)", gender: "female" },
    male: { id: "ko-KR-InJoonNeural", label: "Nam (InJoon)", gender: "male" },
  },
  "zh-CN": {
    lang: "zh-CN",
    female: { id: "zh-CN-XiaoxiaoNeural", label: "Nữ (Xiaoxiao)", gender: "female" },
    male: { id: "zh-CN-YunxiNeural", label: "Nam (Yunxi)", gender: "male" },
  },
  zh: {
    lang: "zh-CN",
    female: { id: "zh-CN-XiaoxiaoNeural", label: "Nữ (Xiaoxiao)", gender: "female" },
    male: { id: "zh-CN-YunxiNeural", label: "Nam (Yunxi)", gender: "male" },
  },
  "zh-TW": {
    lang: "zh-TW",
    female: { id: "zh-TW-HsiaoChenNeural", label: "Nữ (HsiaoChen)", gender: "female" },
    male: { id: "zh-TW-YunJheNeural", label: "Nam (YunJhe)", gender: "male" },
  },
  fr: {
    lang: "fr",
    female: { id: "fr-FR-DeniseNeural", label: "Nữ (Denise)", gender: "female" },
    male: { id: "fr-FR-HenriNeural", label: "Nam (Henri)", gender: "male" },
  },
  de: {
    lang: "de",
    // Đã xác minh trực tiếp qua edge_tts.list_voices(): KatjaNeural bị Microsoft gỡ, Tanja/Christoph đang sống!
    female: { id: "de-DE-TanjaNeural", label: "Nữ (Tanja)", gender: "female" },
    male: { id: "de-DE-ChristophNeural", label: "Nam (Christoph)", gender: "male" },
  },
  es: {
    lang: "es",
    female: { id: "es-ES-ElviraNeural", label: "Nữ (Elvira)", gender: "female" },
    male: { id: "es-ES-AlvaroNeural", label: "Nam (Alvaro)", gender: "male" },
  },
  ru: {
    lang: "ru",
    female: { id: "ru-RU-SvetlanaNeural", label: "Nữ (Svetlana)", gender: "female" },
    male: { id: "ru-RU-DmitryNeural", label: "Nam (Dmitry)", gender: "male" },
  },
  th: {
    lang: "th",
    female: { id: "th-TH-PremwadeeNeural", label: "Nữ (Premwadee)", gender: "female" },
    male: { id: "th-TH-NiwatNeural", label: "Nam (Niwat)", gender: "male" },
  },
  id: {
    lang: "id",
    female: { id: "id-ID-GadisNeural", label: "Nữ (Gadis)", gender: "female" },
    male: { id: "id-ID-ArdiNeural", label: "Nam (Ardi)", gender: "male" },
  },
};

export const EMOTION_MODES: Array<{ id: EmotionMode; label: string; shortLabel: string }> = [
  { id: "auto", label: "Tự động theo truyện", shortLabel: "Tự động" },
  { id: "storyteller", label: "Kể chuyện trầm ấm", shortLabel: "Trầm ấm" },
  { id: "dramatic", label: "Kịch tính / Chiến đấu", shortLabel: "Kịch tính" },
  { id: "gentle", label: "Nhẹ nhàng / Lãng mạn", shortLabel: "Nhẹ nhàng" },
  { id: "cheerful", label: "Tươi sáng / Sôi nổi", shortLabel: "Tươi sáng" },
];

export interface ChunkProsody {
  emotionId: DetectedEmotionId;
  emotionLabel: string;
  rateDeltaPct: number;
  pitchHz: number;
  clientVolume: number;
}

const PRESET_PROSODY: Record<Exclude<EmotionMode, "auto">, ChunkProsody> = {
  storyteller: {
    emotionId: "storyteller",
    emotionLabel: "Trầm ấm",
    rateDeltaPct: -5,
    pitchHz: -2,
    clientVolume: 0.94,
  },
  dramatic: {
    emotionId: "dramatic",
    emotionLabel: "Kịch tính",
    rateDeltaPct: 8,
    pitchHz: 4,
    clientVolume: 1.0,
  },
  gentle: {
    emotionId: "gentle",
    emotionLabel: "Nhẹ nhàng",
    rateDeltaPct: -8,
    pitchHz: 2,
    clientVolume: 0.9,
  },
  cheerful: {
    emotionId: "cheerful",
    emotionLabel: "Tươi sáng",
    rateDeltaPct: 6,
    pitchHz: 3,
    clientVolume: 0.98,
  },
};

// Từ khóa cảm xúc gọn nhẹ phủ đủ 11 ngôn ngữ (chạy O(1), 0ms)
const DRAMATIC_RE =
  /([!！]{1,3}|[!?？！]{2}|¡)|\b(chém|giết|chiến|kiếm|nổ|bùng|gầm|quát|hét|dừng lại|cẩn thận|nguy hiểm|tấn công|strike|attack|kill|sword|roar|shout|stop|danger|fight|explode|battle|combattre|attaquer|arrête|angriff|kampf|stopp|ataque|peligro|detente|атака|бой|стой|меч|serang|berhenti|bahaya)\b|(殺|斬|戦|剣|止まれ|逃げ|爆発|叫|싸우|공격|멈춰|검|위험|죽|หยุด|สู้|ดาบ|อันตราย)/i;

const MELANCHOLIC_RE =
  /(\.{3}|…|—)|\b(buồn|khóc|nước mắt|cô đơn|lặng lẽ|đêm|mưa|kỷ niệm|chia ly|nhớ|thở dài|đau lòng|mất mát|sad|tears|cry|lonely|silent|night|rain|memory|sigh|sorrow|farewell|triste|larmes|nuit|pluie|solitude|traurig|tränen|nacht|regen|tristeza|lágrimas|noche|lluvia|груст|слез|ночь|дождь|sedih|tangis|malam|hujan)\b|(涙|泣|悲|寂|雨|夜|ため息|別れ|눈물|슬프|외롭|밤|비|한숨|เศร้า|น้ำตา|คืน|ฝน|เหงา)/i;

const CHEERFUL_RE =
  /\b(cười|vui|hạnh phúc|tuyệt vời|chiến thắng|mỉm cười|rạng rỡ|hào hứng|smile|laugh|happy|joy|wonderful|victory|excited|sourire|joie|heureux|victoire|lächeln|freude|glücklich|sonrisa|feliz|alegría|улыб|радост|счаст|senyum|bahagia|gembira)\b|(笑|嬉|喜|幸|勝利|웃|기쁘|행복|승리|ยิ้ม|ดีใจ|ความสุข)/i;

const DIALOGUE_RE = /(["“”「」『』«»]|^\s*[-–—]\s+)/;

export function getVoicePairForLang(lang?: string): LangVoicePair {
  const clean = (lang || "vi").trim();
  if (LANG_VOICE_PAIRS[clean]) return LANG_VOICE_PAIRS[clean];
  const short = clean.split("-")[0].toLowerCase();
  return LANG_VOICE_PAIRS[short] || LANG_VOICE_PAIRS.vi;
}

export function analyzeChunkEmotion(text: string, mode: EmotionMode = "auto"): ChunkProsody {
  if (mode !== "auto" && PRESET_PROSODY[mode]) {
    return PRESET_PROSODY[mode];
  }

  const s = (text || "").trim();
  if (!s) {
    return {
      emotionId: "narrative",
      emotionLabel: "Kể chuyện",
      rateDeltaPct: 0,
      pitchHz: 0,
      clientVolume: 0.95,
    };
  }

  const exclamations = (s.match(/[!！]/g) || []).length;
  const hasDramatic = exclamations >= 1 || DRAMATIC_RE.test(s);
  const hasMelancholic = MELANCHOLIC_RE.test(s);
  const hasDialogue = DIALOGUE_RE.test(s);
  const hasCheerful = CHEERFUL_RE.test(s);

  if (hasDramatic && (exclamations >= 1 || !hasMelancholic)) {
    return {
      emotionId: "dramatic",
      emotionLabel: "Kịch tính",
      rateDeltaPct: 8,
      pitchHz: 4,
      clientVolume: 1.0,
    };
  }

  if (hasMelancholic) {
    return {
      emotionId: "melancholic",
      emotionLabel: "Trầm lắng",
      rateDeltaPct: -10,
      pitchHz: -3,
      clientVolume: 0.9,
    };
  }

  if (hasCheerful) {
    return {
      emotionId: "cheerful",
      emotionLabel: "Tươi sáng",
      rateDeltaPct: 6,
      pitchHz: 3,
      clientVolume: 0.98,
    };
  }

  if (hasDialogue) {
    return {
      emotionId: "dialogue",
      emotionLabel: "Hội thoại",
      rateDeltaPct: 4,
      pitchHz: 3,
      clientVolume: 1.0,
    };
  }

  return {
    emotionId: "narrative",
    emotionLabel: "Kể chuyện",
    rateDeltaPct: 0,
    pitchHz: 0,
    clientVolume: 0.95,
  };
}

export function formatEdgeProsody(baseSpeed: number, prosody: ChunkProsody): { rate: string; pitch: string } {
  const basePct = Math.round(((baseSpeed || 1.0) - 1.0) * 100);
  const combinedPct = Math.max(-35, Math.min(50, basePct + prosody.rateDeltaPct));
  const clampedPitch = Math.max(-6, Math.min(6, Math.round(prosody.pitchHz)));
  return {
    rate: `${combinedPct >= 0 ? "+" : ""}${combinedPct}%`,
    pitch: `${clampedPitch >= 0 ? "+" : ""}${clampedPitch}Hz`,
  };
}

// ═══ [V18-Fix] Chia chunk dùng chung 1-1 giữa Backend TTS & Frontend AudioPlayer để tua chính xác tới bất kỳ từ nào (kể cả chunk chưa tải!) ═══
export interface SmartAudioChunk {
  text: string;
  emotionId: string;
  emotionLabel: string;
  rateStr: string;
  pitchStr: string;
  clientVolume: number;
}

export function splitAudioSentences(text: string): string[] {
  const clean = text.replace(/<[^>]*>?/gm, " ").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const raw = clean.match(/[^.!?\n。！？]+[.!?\n。！？]*/g) || [clean];
  return raw.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}

export function splitEmotionAwareChunks(
  text: string,
  speed: number,
  emotionMode: EmotionMode
): SmartAudioChunk[] {
  const sentences = splitAudioSentences(text);
  if (sentences.length === 0) return [];

  const chunks: SmartAudioChunk[] = [];
  let current = "";
  let currentEmotion = "";

  const pushChunk = (chunkText: string) => {
    const trimmed = chunkText.trim();
    if (!trimmed) return;
    const prosody = analyzeChunkEmotion(trimmed, emotionMode);
    const { rate, pitch } = formatEdgeProsody(speed, prosody);
    chunks.push({
      text: trimmed,
      emotionId: prosody.emotionId,
      emotionLabel: prosody.emotionLabel,
      rateStr: rate,
      pitchStr: pitch,
      clientVolume: prosody.clientVolume,
    });
  };

  for (const s of sentences) {
    const isFirstChunk = chunks.length === 0;
    const maxLen = isFirstChunk ? 140 : chunks.length === 1 ? 240 : 320;
    const sentProsody = analyzeChunkEmotion(s, emotionMode);

    const emotionSwitched =
      emotionMode === "auto" &&
      !isFirstChunk &&
      currentEmotion &&
      currentEmotion !== sentProsody.emotionId &&
      current.length >= 110;

    if (current.length > 0 && (current.length + s.length + 1 > maxLen || emotionSwitched)) {
      pushChunk(current);
      current = s;
      currentEmotion = sentProsody.emotionId;
    } else {
      current = current ? `${current} ${s}` : s;
      if (!currentEmotion) currentEmotion = sentProsody.emotionId;
    }
  }

  if (current.trim()) {
    pushChunk(current);
  }

  return chunks;
}
