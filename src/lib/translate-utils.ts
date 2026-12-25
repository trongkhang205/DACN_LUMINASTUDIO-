export interface TranslateLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  speechLocale: string;
  defaultFemaleVoice: string;
  defaultMaleVoice: string;
}

export const TRANSLATE_LANGUAGES: TranslateLanguageOption[] = [
  {
    code: "vi",
    label: "Tiếng Việt",
    nativeLabel: "Tiếng Việt",
    speechLocale: "vi-VN",
    defaultFemaleVoice: "kokoro:ngoc_huyen",
    defaultMaleVoice: "kokoro:manh_dung",
  },
  {
    code: "en",
    label: "Tiếng Anh",
    nativeLabel: "English",
    speechLocale: "en-US",
    defaultFemaleVoice: "en-US-JennyNeural",
    defaultMaleVoice: "en-US-GuyNeural",
  },
  {
    code: "ja",
    label: "Tiếng Nhật",
    nativeLabel: "日本語",
    speechLocale: "ja-JP",
    defaultFemaleVoice: "ja-JP-NanamiNeural",
    defaultMaleVoice: "ja-JP-KeitaNeural",
  },
  {
    code: "zh-CN",
    label: "Tiếng Trung",
    nativeLabel: "中文 (简体)",
    speechLocale: "zh-CN",
    defaultFemaleVoice: "zh-CN-XiaoxiaoNeural",
    defaultMaleVoice: "zh-CN-YunxiNeural",
  },
  {
    code: "ko",
    label: "Tiếng Hàn",
    nativeLabel: "한국어",
    speechLocale: "ko-KR",
    defaultFemaleVoice: "ko-KR-SunHiNeural",
    defaultMaleVoice: "ko-KR-InJoonNeural",
  },
  {
    code: "fr",
    label: "Tiếng Pháp",
    nativeLabel: "Français",
    speechLocale: "fr-FR",
    defaultFemaleVoice: "fr-FR-DeniseNeural",
    defaultMaleVoice: "fr-FR-HenriNeural",
  },
  {
    code: "de",
    label: "Tiếng Đức",
    nativeLabel: "Deutsch",
    speechLocale: "de-DE",
    defaultFemaleVoice: "de-DE-AmalaNeural",
    defaultMaleVoice: "de-DE-ConradNeural",
  },
  {
    code: "es",
    label: "Tiếng Tây Ban Nha",
    nativeLabel: "Español",
    speechLocale: "es-ES",
    defaultFemaleVoice: "es-ES-ElviraNeural",
    defaultMaleVoice: "es-ES-AlvaroNeural",
  },
  {
    code: "th",
    label: "Tiếng Thái",
    nativeLabel: "ภาษาไทย",
    speechLocale: "th-TH",
    defaultFemaleVoice: "th-TH-PremwadeeNeural",
    defaultMaleVoice: "th-TH-NiwatNeural",
  },
  {
    code: "ru",
    label: "Tiếng Nga",
    nativeLabel: "Русский",
    speechLocale: "ru-RU",
    defaultFemaleVoice: "ru-RU-SvetlanaNeural",
    defaultMaleVoice: "ru-RU-DmitryNeural",
  },
  {
    code: "id",
    label: "Tiếng Indonesia",
    nativeLabel: "Bahasa Indonesia",
    speechLocale: "id-ID",
    defaultFemaleVoice: "id-ID-GadisNeural",
    defaultMaleVoice: "id-ID-ArdiNeural",
  },
];

export const TRANSLATE_TONES = [
  { id: "natural", label: "Tự nhiên" },
  { id: "literary", label: "Văn học / Truyện" },
  { id: "formal", label: "Trang trọng" },
  { id: "slang", label: "Giải thích từ lóng / Văn hóa" },
] as const;

export type TranslateTone = (typeof TRANSLATE_TONES)[number]["id"];

export interface SentenceBreakdownPart {
  segment: string;
  reading?: string;
  role: string;
  meaning: string;
}

export interface TranslateBreakdownData {
  phonetic: string;
  partOfSpeech: string;
  definitions: string[];
  breakdown: SentenceBreakdownPart[];
  examples: Array<{ source: string; target: string }>;
  pronunciationTip: string;
}

export interface SavedVocabItem {
  id: string;
  sourceText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  phonetic?: string;
  pronunciationTip?: string;
  savedAt: number;
}

export interface TranslateHistoryItem {
  id: string;
  sourceText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  createdAt: number;
}

export function getLanguageMeta(code: string): TranslateLanguageOption {
  const clean = (code || "en").toLowerCase();
  return (
    TRANSLATE_LANGUAGES.find(
      (l) => l.code.toLowerCase() === clean || l.code.toLowerCase().split("-")[0] === clean
    ) || TRANSLATE_LANGUAGES[1]
  );
}

export function dubbingLanguage(text: string, hint?: string): string {
  const code = hint?.trim().toLowerCase();
  return TRANSLATE_LANGUAGES.find(l =>
    l.code.toLowerCase() === code || l.speechLocale.toLowerCase() === code
  )?.code ?? detectLanguageQuick(text);
}

export function supportsLocalSpeech(code: string): boolean {
  return ["vi", "ja", "en", "fr", "es"].includes(code);
}

export function detectLanguageQuick(text: string): string {
  const sample = (text || "").trim().slice(0, 1200);
  if (!sample) return "en";
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) return "ja";
  if (/[\uac00-\ud7af]/.test(sample)) return "ko";
  if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(sample)) return "zh-CN";
  if (/[\u0e00-\u0e7f]/.test(sample)) return "th";
  if (/[\u0400-\u04ff]/.test(sample)) return "ru";
  const uniqueVi = sample.match(
    /[ăđơưạảãằắặẳẵầấậẩẫẹẻẽềếệểễịỉĩọỏõồốộổỗờớợởỡụủũừứựửữỳỵỷỹ]/gi
  );
  if (uniqueVi && uniqueVi.length >= 1) return "vi";
  if (/[äöüß]/i.test(sample)) return "de";
  if (/[ñ¿¡]/i.test(sample)) return "es";
  if (/[çœæ]/i.test(sample)) return "fr";
  return "en";
}

export interface PronunciationTokenResult {
  word: string;
  status: "match" | "close" | "miss";
  spokenAs?: string;
}

export interface PronunciationEvaluation {
  score: number;
  level: "Xuất sắc" | "Khá tốt" | "Cần luyện thêm";
  matchedCount: number;
  totalCount: number;
  tokens: PronunciationTokenResult[];
}

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFC")
    .replace(/[\p{P}\p{S}]/gu, "")
    .trim();
}

function tokenizeForPronunciation(text: string, lang: string): string[] {
  const clean = (text || "").trim();
  if (!clean) return [];

  const isCharLang = lang === "ja" || lang === "zh-CN" || lang === "zh";
  if (isCharLang) {
    return Array.from(clean)
      .map((ch) => normalizeToken(ch))
      .filter(Boolean);
  }

  return clean
    .split(/\s+/)
    .map((w) => w.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, ""))
    .filter((w) => normalizeToken(w).length > 0);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function tokenSimilarity(a: string, b: string): number {
  const na = normalizeToken(a);
  const nb = normalizeToken(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const dist = levenshtein(na, nb);
  return Math.max(0, 1 - dist / maxLen);
}

/**
 * Chấm điểm phát âm từng từ bằng so khớp cửa sổ trượt + Levenshtein,
 * tránh hiện tượng thiếu 1 từ làm lệch đỏ toàn bộ các từ phía sau.
 */
export function evaluatePronunciation(
  expectedText: string,
  spokenText: string,
  lang: string
): PronunciationEvaluation {
  const expectedTokens = tokenizeForPronunciation(expectedText, lang);
  const spokenTokens = tokenizeForPronunciation(spokenText, lang);

  if (expectedTokens.length === 0) {
    return {
      score: 0,
      level: "Cần luyện thêm",
      matchedCount: 0,
      totalCount: 0,
      tokens: [],
    };
  }

  const usedSpoken = new Set<number>();
  const results: PronunciationTokenResult[] = [];
  let weightedSum = 0;
  let matchedCount = 0;

  for (let i = 0; i < expectedTokens.length; i++) {
    const exp = expectedTokens[i];
    let bestIdx = -1;
    let bestSim = 0;

    // Ưu tiên tìm trong cửa sổ gần vị trí i trước
    const windowStart = Math.max(0, i - 3);
    const windowEnd = Math.min(spokenTokens.length - 1, i + 4);

    for (let j = windowStart; j <= windowEnd; j++) {
      if (usedSpoken.has(j)) continue;
      const sim = tokenSimilarity(exp, spokenTokens[j]);
      if (sim > bestSim) {
        bestSim = sim;
        bestIdx = j;
      }
    }

    // Mở rộng ra toàn câu nếu chưa khớp tốt trong cửa sổ gần
    if (bestSim < 0.85) {
      for (let j = 0; j < spokenTokens.length; j++) {
        if (usedSpoken.has(j)) continue;
        const sim = tokenSimilarity(exp, spokenTokens[j]);
        if (sim > bestSim) {
          bestSim = sim;
          bestIdx = j;
        }
      }
    }

    if (bestIdx >= 0 && bestSim >= 0.88) {
      usedSpoken.add(bestIdx);
      matchedCount++;
      weightedSum += 1;
      results.push({ word: exp, status: "match", spokenAs: spokenTokens[bestIdx] });
    } else if (bestIdx >= 0 && bestSim >= 0.58) {
      usedSpoken.add(bestIdx);
      weightedSum += 0.6;
      results.push({ word: exp, status: "close", spokenAs: spokenTokens[bestIdx] });
    } else {
      results.push({ word: exp, status: "miss" });
    }
  }

  const score = Math.round((weightedSum / expectedTokens.length) * 100);
  const level =
    score >= 85 ? "Xuất sắc" : score >= 62 ? "Khá tốt" : "Cần luyện thêm";

  return {
    score,
    level,
    matchedCount,
    totalCount: expectedTokens.length,
    tokens: results,
  };
}
