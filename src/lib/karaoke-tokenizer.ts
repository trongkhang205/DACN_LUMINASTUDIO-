/**
 * Bộ tách từ Karaoke dùng chung giữa ChapterReadView & AudioPlayer cho ĐỦ 11 NGÔN NGỮ (V8)
 * - Ngôn ngữ không khoảng trắng (Nhật ja, Trung zh-CN/zh-TW, Thái th): dùng Intl.Segmenter(locale, { granularity: "word" })
 * - Ngôn ngữ có khoảng trắng (vi, en, ko, fr, de, es, ru, id): tách theo khoảng trắng bảo toàn từ gốc
 * - Chuẩn hóa Unicode dấu câu (/[\p{P}\p{S}]/gu) + bỏ dấu Tiếng Việt NFD để khớp mọi ngôn ngữ
 */

const NO_SPACE_LANGS = new Set(["ja", "zh", "zh-CN", "zh-TW", "th"]);

function detectNoSpaceLocale(text: string, lang?: string): string | null {
  const cleanLang = (lang || "").trim();
  const shortLang = cleanLang.split("-")[0].toLowerCase();
  if (cleanLang === "zh-TW") return "zh-TW";
  if (NO_SPACE_LANGS.has(cleanLang) || NO_SPACE_LANGS.has(shortLang)) {
    if (shortLang === "zh") return "zh-CN";
    return shortLang;
  }
  const sample = (text || "").slice(0, 400);
  if (/[\u3040-\u30ff]/.test(sample)) return "ja";
  if (/[\u0e00-\u0e7f]/.test(sample)) return "th";
  if (/[\u4e00-\u9fff]/.test(sample) && !/[\uac00-\ud7af]/.test(sample)) return "zh-CN";
  return null;
}

export function isNoSpaceLanguage(text: string, lang?: string): boolean {
  return detectNoSpaceLocale(text, lang) !== null;
}

/**
 * Tách 1 đoạn văn thành mảng token hiển thị cho Karaoke.
 * - Với ngôn ngữ có khoảng trắng: trả về các từ (nối nhau bằng dấu cách khi render).
 * - Với ja / zh / th: trả về các cụm từ ngắn do Intl.Segmenter tách (nối liền không thêm dấu cách thừa).
 */
export function tokenizeForKaraoke(text: string, lang?: string): string[] {
  const trimmed = (text || "").trim();
  if (!trimmed) return [];

  const noSpaceLocale = detectNoSpaceLocale(trimmed, lang);
  if (noSpaceLocale) {
    // Dùng Intl.Segmenter chuẩn trình duyệt & Node 20+
    const IntlAny = Intl as unknown as {
      Segmenter?: new (
        locales?: string | string[],
        options?: { granularity?: "grapheme" | "word" | "sentence" }
      ) => { segment: (input: string) => Iterable<{ segment: string; isWordLike?: boolean }> };
    };

    if (typeof IntlAny.Segmenter === "function") {
      try {
        const segmenter = new IntlAny.Segmenter(noSpaceLocale, { granularity: "word" });
        const rawSegments = Array.from(segmenter.segment(trimmed));
        const merged: string[] = [];
        for (const item of rawSegments) {
          const seg = item.segment;
          if (!seg || /^\s+$/.test(seg)) continue;
          // Gắn dấu câu ngắn vào token trước để không bị nhấp nháy dấu câu riêng lẻ
          if (!item.isWordLike && merged.length > 0 && seg.length <= 2) {
            merged[merged.length - 1] += seg;
          } else {
            merged.push(seg);
          }
        }
        if (merged.length > 0) return merged;
      } catch {
        // Fallback cắt cụm 2 ký tự bên dưới
      }
    }

    // Fallback dự phòng nếu môi trường không hỗ trợ Intl.Segmenter
    const fallback: string[] = [];
    const matches = trimmed.match(/[A-Za-z0-9]+|[\u3040-\u30ff\u4e00-\u9fff\u0e00-\u0e7f]{1,2}|[^\s]/g);
    if (matches) {
      for (const m of matches) {
        if (m.trim()) fallback.push(m.trim());
      }
    }
    return fallback.length > 0 ? fallback : [trimmed];
  }

  return trimmed.split(/\s+/).filter(Boolean);
}

/**
 * Chuẩn hóa 1 từ/cụm để so khớp Karaoke bất kể dấu câu Unicode (¡ ¿ « » 「」 。、 —)
 * hay dấu Tiếng Việt / chữ hoa-thường.
 */
export function normalizeKaraokeToken(str: string): string {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, "");
}
