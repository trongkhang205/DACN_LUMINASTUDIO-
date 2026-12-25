/**
 * NMT (Neural Machine Translation) Free Translator
 * Cung cấp dịch thuật tự động theo batch tốc độ cao, miễn phí, không cần API Key:
 * 1. EdgeFreeTranslator (Microsoft Edge Cognitive Services) - Rất mượt, nhanh, ít bị chặn
 * 2. GoogleFreeTranslator (Google Translate GTX Client) - Dự phòng tin cậy
 * 3. SmartFreeTranslator - Tự động thử Edge trước, nếu lỗi chuyển sang Google
 */

export interface SubtitleItem {
  text: string;
  [key: string]: any;
}

// Chuẩn hóa mã ngôn ngữ cho Google Translate
export function mapGoogleLang(code: string): string {
  if (!code || code === "auto") return "auto";
  const map: Record<string, string> = {
    zh: "zh-CN",
    "zh-CN": "zh-CN",
    "zh-TW": "zh-TW",
    ja: "ja",
    ko: "ko",
    en: "en",
    vi: "vi",
    fr: "fr",
    de: "de",
    es: "es",
    ru: "ru",
    th: "th",
    id: "id",
  };
  return map[code] || code;
}

// Chuẩn hóa mã ngôn ngữ cho Microsoft Edge Translator
export function mapEdgeLang(code: string): string {
  if (!code || code === "auto") return "";
  const map: Record<string, string> = {
    zh: "zh-Hans",
    "zh-CN": "zh-Hans",
    "zh-TW": "zh-Hant",
    ja: "ja",
    ko: "ko",
    en: "en",
    vi: "vi",
    fr: "fr",
    de: "de",
    es: "es",
    ru: "ru",
    th: "th",
    id: "id",
  };
  return map[code] || code;
}

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0";

// ==========================================
// 1. LỚP CƠ SỞ XỬ LÝ GOM NHÓM (BATCHING)
// ==========================================
export abstract class NMTBaseTranslator {
  sourceLang: string;
  targetLang: string;
  batchSize: number;

  constructor(sourceLang = "auto", targetLang = "vi", batchSize = 30) {
    this.sourceLang = sourceLang;
    this.targetLang = targetLang;
    this.batchSize = batchSize;
  }

  /**
   * Dịch danh sách các mục có thuộc tính 'text' theo lô (Batching)
   */
  async translateSubtitles<T extends SubtitleItem>(subtitles: T[]): Promise<T[]> {
    if (!subtitles || subtitles.length === 0) return [];

    // [V37-M19] Giới hạn cả số câu lẫn tổng ký tự mỗi batch (<= 3.500 ký tự) tránh tràn payload GTX/Edge
    const MAX_BATCH_CHARS = 3500;
    const batches: T[][] = [];
    let currentBatch: T[] = [];
    let currentChars = 0;

    for (const item of subtitles) {
      const len = (item.text || "").length + 1;
      if (
        currentBatch.length > 0 &&
        (currentBatch.length >= this.batchSize || currentChars + len > MAX_BATCH_CHARS)
      ) {
        batches.push(currentBatch);
        currentBatch = [];
        currentChars = 0;
      }
      currentBatch.push(item);
      currentChars += len;
    }
    if (currentBatch.length > 0) batches.push(currentBatch);

    const translatedResult: T[] = [];

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx];

      // Thay thế dấu \n bên trong 1 câu thành khoảng trắng để không bị nhầm lẫn
      const cleanTexts = batch.map((item) =>
        (item.text || "").replace(/\r?\n/g, " ").trim()
      );

      // Gộp tất cả câu trong batch thành 1 chuỗi duy nhất ngăn cách bởi \n
      const mergedText = cleanTexts.join("\n");

      // Gọi API dịch kèm retry
      const translatedMerged = await this.translateWithRetry(mergedText);

      // Tách ngược lại thành từng câu
      let translatedLines = translatedMerged.split(/\r?\n/);

      // Fallback: Nếu số dòng trả về bị lệch với số câu trong batch, dịch lẻ từng câu cho batch đó
      if (translatedLines.length !== batch.length) {
        console.warn(
          `[NMT Cảnh báo] Lệch số dòng ở batch ${bIdx} (${translatedLines.length} vs ${batch.length}), chuyển sang dịch lẻ từng câu...`
        );
        translatedLines = [];
        for (const t of cleanTexts) {
          if (!t) {
            translatedLines.push("");
            continue;
          }
          const singleTrans = await this.translateWithRetry(t);
          translatedLines.push(singleTrans.trim());
        }
      }

      for (let j = 0; j < batch.length; j++) {
        const item = batch[j];
        const transText = (translatedLines[j] || "").trim();
        translatedResult.push({
          ...item,
          text: transText || item.text,
        });
      }

      // Nghỉ nhẹ giữa các batch để tránh bị khóa IP tạm thời
      if (bIdx + 1 < batches.length) {
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    }

    return translatedResult;
  }

  /**
   * Tiện ích dịch một mảng chuỗi văn bản
   */
  async translateTexts(texts: string[]): Promise<string[]> {
    const wrapped = texts.map((t, idx) => ({ text: t, id: idx }));
    const result = await this.translateSubtitles(wrapped);
    return result.map((r) => r.text);
  }

  /**
   * Gọi API dịch kèm retry và exponential backoff
   */
  async translateWithRetry(text: string, retries = 3): Promise<string> {
    if (!text || !text.trim()) return "";

    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        return await this.requestApi(text);
      } catch (e: any) {
        if (
          e instanceof EdgeAuthError ||
          e instanceof RateLimitError ||
          e?.message?.includes('Edge Translate Auth') ||
          e?.message?.includes('Edge Auth') ||
          e?.message?.includes('HTTP error 429')
        ) {
          throw e;
        }
        console.warn(`[NMT] Lỗi kết nối (thử lại ${attempt + 1}/${retries}):`, e.message || e);
        if (attempt === retries - 1) {
          throw e;
        }
        const waitTime = Math.pow(2, attempt) * 1000;
        await new Promise((resolve) => setTimeout(resolve, waitTime));
      }
    }
    throw new Error("Không thể dịch đoạn văn bản sau nhiều lần thử.");
  }

  abstract requestApi(text: string): Promise<string>;
}

// ==========================================
// 2. KÊNH GOOGLE DỊCH (Google Free GTX Client + Circuit Breaker 429) [V18-Fix3]
// ==========================================
export class RateLimitError extends Error {}

export class GoogleFreeTranslator extends NMTBaseTranslator {
  private static rateLimitedUntil = 0;

  static isAvailable(): boolean {
    return Date.now() >= GoogleFreeTranslator.rateLimitedUntil;
  }

  async requestApi(text: string): Promise<string> {
    if (!GoogleFreeTranslator.isAvailable()) {
      throw new RateLimitError("Google GTX đang tạm nghỉ sau 429");
    }

    const sl = mapGoogleLang(this.sourceLang);
    const tl = mapGoogleLang(this.targetLang);

    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sl
    )}&tl=${encodeURIComponent(tl)}&dt=t`;

    // [V18-GĐ4] Thêm AbortSignal.timeout(12000) tránh treo socket Google Translate vô hạn
    const response = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "*/*",
      },
      body: `q=${encodeURIComponent(text)}`,
    });

    if (response.status === 429) {
      GoogleFreeTranslator.rateLimitedUntil = Date.now() + 5 * 60 * 1000;
      throw new RateLimitError("Google Translate HTTP error 429");
    }

    if (!response.ok) {
      throw new Error(`Google Translate HTTP error ${response.status}`);
    }

    const data = await response.json();

    if (!data || !Array.isArray(data[0])) {
      throw new Error("Dữ liệu trả về từ Google Translate không đúng định dạng");
    }

    // data[0] chứa các mẩu đã dịch [chunk, original, ...]
    const translatedChunks = data[0]
      .filter((chunk: any) => chunk && chunk[0])
      .map((chunk: any) => chunk[0]);

    return translatedChunks.join("");
  }
}

// ==========================================
// 2B. KÊNH GOOGLE CHROME DICT MIRROR (clients5.google.com) [V18-Fix3]
// ==========================================
export class GoogleChromeDictTranslator extends NMTBaseTranslator {
  private static rateLimitedUntil = 0;

  static isAvailable(): boolean {
    return Date.now() >= GoogleChromeDictTranslator.rateLimitedUntil;
  }

  async requestApi(text: string): Promise<string> {
    if (!GoogleChromeDictTranslator.isAvailable()) {
      throw new RateLimitError("Google Chrome Dict đang tạm nghỉ sau 429");
    }

    const sl = mapGoogleLang(this.sourceLang);
    const tl = mapGoogleLang(this.targetLang);

    const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(
      sl
    )}&tl=${encodeURIComponent(tl)}`;

    const response = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "*/*",
      },
      body: `q=${encodeURIComponent(text)}`,
    });

    if (response.status === 429) {
      GoogleChromeDictTranslator.rateLimitedUntil = Date.now() + 5 * 60 * 1000;
      throw new RateLimitError("Google Chrome Dict HTTP error 429");
    }

    if (!response.ok) {
      throw new Error(`Google Chrome Dict HTTP error ${response.status}`);
    }

    const data = await response.json();
    // Khi sl xác định: ["translated text"]; khi sl=auto: [["translated text", "detected_lang"]]
    if (Array.isArray(data) && data.length > 0) {
      const first = data[0];
      if (typeof first === "string") return first;
      if (Array.isArray(first) && typeof first[0] === "string") return first[0];
    }
    throw new Error("Dữ liệu trả về từ Google Chrome Dict không đúng định dạng");
  }
}

// ==========================================
// 3. KÊNH MICROSOFT / EDGE DỊCH
// ==========================================
export class EdgeAuthError extends Error {}

export class EdgeFreeTranslator extends NMTBaseTranslator {
  private static authToken: string | null = null;
  private static tokenExpiry = 0;
  private static isEdgeAvailable = true;
  private static lastAvailabilityCheck = 0;

  static isAvailable(): boolean {
    const now = Date.now();
    if (!EdgeFreeTranslator.isEdgeAvailable && now - EdgeFreeTranslator.lastAvailabilityCheck < 5 * 60 * 1000) {
      return false;
    }
    return true;
  }

  private async getToken(): Promise<string> {
    const now = Date.now();
    if (!EdgeFreeTranslator.isAvailable()) {
      throw new EdgeAuthError("Edge Translate Auth tạm thời không khả dụng");
    }

    if (EdgeFreeTranslator.authToken && now < EdgeFreeTranslator.tokenExpiry) {
      return EdgeFreeTranslator.authToken;
    }

    const authUrl = "https://edge.microsoft.com/translate/auth";
    try {
      const resp = await fetch(authUrl, {
        method: "GET",
        signal: AbortSignal.timeout(8_000),
        headers: {
          "User-Agent": DEFAULT_USER_AGENT,
        },
      });

      if (!resp.ok) {
        EdgeFreeTranslator.isEdgeAvailable = false;
        EdgeFreeTranslator.lastAvailabilityCheck = now;
        throw new EdgeAuthError(`Edge Translate Auth HTTP error ${resp.status}`);
      }

      const token = (await resp.text()).trim();
      if (!token) {
        EdgeFreeTranslator.isEdgeAvailable = false;
        EdgeFreeTranslator.lastAvailabilityCheck = now;
        throw new EdgeAuthError("Không lấy được token xác thực từ Edge");
      }

      EdgeFreeTranslator.authToken = token;
      EdgeFreeTranslator.tokenExpiry = now + 500 * 1000; // Làm mới sau ~8 phút
      EdgeFreeTranslator.isEdgeAvailable = true;
      return token;
    } catch (err: any) {
      EdgeFreeTranslator.isEdgeAvailable = false;
      EdgeFreeTranslator.lastAvailabilityCheck = now;
      throw new EdgeAuthError(err.message || "Edge Auth thất bại");
    }
  }

  async translateWithRetry(text: string, retries = 3): Promise<string> {
    try {
      return await super.translateWithRetry(text, retries);
    } catch (err: any) {
      if (err instanceof EdgeAuthError) {
        throw err; // Không retry lặp lại nếu lỗi auth Edge
      }
      throw err;
    }
  }

  async requestApi(text: string): Promise<string> {
    const token = await this.getToken();
    const from = mapEdgeLang(this.sourceLang);
    const to = mapEdgeLang(this.targetLang);

    const url = `https://api-edge.cognitive.microsofttranslator.com/translate?from=${encodeURIComponent(
      from
    )}&to=${encodeURIComponent(to)}&api-version=3.0&includeSentenceLength=true`;

    const payload = [{ Text: text }];

    const resp = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      // Nếu token hết hạn, xóa token để lần sau lấy lại
      if (resp.status === 401) {
        EdgeFreeTranslator.authToken = null;
        EdgeFreeTranslator.tokenExpiry = 0;
      }
      throw new Error(`Edge Translate HTTP error ${resp.status}`);
    }

    const data = await resp.json();
    if (!Array.isArray(data) || !data[0]?.translations?.[0]?.text) {
      throw new Error("Dữ liệu trả về từ Edge Translate không đúng định dạng");
    }

    return data[0].translations[0].text;
  }

  /**
   * Hỗ trợ dịch trực tiếp mảng các câu thông qua payload JSON của Edge
   * Giữ chính xác 100% ranh giới từng câu mà không cần split \n
   */
  async translateBatchDirect(texts: string[]): Promise<string[]> {
    if (!texts || texts.length === 0) return [];
    const token = await this.getToken();
    const from = mapEdgeLang(this.sourceLang);
    const to = mapEdgeLang(this.targetLang);

    const url = `https://api-edge.cognitive.microsofttranslator.com/translate?from=${encodeURIComponent(
      from
    )}&to=${encodeURIComponent(to)}&api-version=3.0&includeSentenceLength=true`;

    const payload = texts.map((t) => ({ Text: t || " " }));

    const resp = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      if (resp.status === 401) {
        EdgeFreeTranslator.authToken = null;
        EdgeFreeTranslator.tokenExpiry = 0;
      }
      throw new Error(`Edge Translate batch HTTP error ${resp.status}`);
    }

    const data = await resp.json();
    if (Array.isArray(data)) {
      return data.map((item: any, idx: number) => item?.translations?.[0]?.text || texts[idx]);
    }
    throw new Error("Kết quả Edge Translate batch không hợp lệ");
  }
}

// ==========================================
// 4. KÊNH THÔNG MINH KẾT HỢP (SMART FALLBACK)
// ==========================================
export class SmartFreeTranslator {
  /**
   * Dịch một danh sách văn bản với ưu tiên Edge Translator, dự phòng Google Translator
   */
  static async translateTexts(
    texts: string[],
    sourceLang = "auto",
    targetLang = "vi"
  ): Promise<string[]> {
    if (!texts || texts.length === 0) return [];

    // Nếu cùng ngôn ngữ thì không cần dịch
    if (sourceLang === targetLang && sourceLang !== "auto") {
      return texts;
    }

    if (/^(1|true)$/i.test(process.env.AI_LOCAL_ONLY ?? "")) throw new Error("NMT trực tuyến đã tắt trong chế độ cục bộ.");

    // [V18-Fix3] Chuỗi 3 tầng có circuit-breaker 429: GTX -> clients5 dict-chrome-ex -> Edge
    let lastError: any = null;

    if (GoogleFreeTranslator.isAvailable()) {
      try {
        const google = new GoogleFreeTranslator(sourceLang, targetLang);
        return await google.translateTexts(texts);
      } catch (err: any) {
        lastError = err;
        console.warn("[SmartFreeTranslator] Google GTX lỗi, chuyển sang clients5 mirror:", err?.message);
      }
    }

    if (GoogleChromeDictTranslator.isAvailable()) {
      try {
        const chromeDict = new GoogleChromeDictTranslator(sourceLang, targetLang);
        return await chromeDict.translateTexts(texts);
      } catch (err: any) {
        lastError = err;
        console.warn("[SmartFreeTranslator] Google Chrome Dict lỗi, chuyển sang Edge:", err?.message);
      }
    }

    if (EdgeFreeTranslator.isAvailable()) {
      try {
        const edge = new EdgeFreeTranslator(sourceLang, targetLang);
        return await edge.translateBatchDirect(texts);
      } catch (err: any) {
        lastError = err;
      }
    }

    console.error("[SmartFreeTranslator] Toàn bộ kênh NMT miễn phí thất bại:", lastError);
    throw new Error(`Không thể dịch nội dung: ${lastError?.message || "NMT unavailable"}`);
  }

  /**
   * Dịch danh sách các bong bóng thoại (TextBubble[])
   */
  static async translateBubbles<T extends { originalText?: string; translatedText?: string; text?: string }>(
    bubbles: T[],
    sourceLang = "auto",
    targetLang = "vi"
  ): Promise<T[]> {
    if (!bubbles || bubbles.length === 0) return bubbles;

    const sourceTexts = bubbles.map((b) => b.originalText || b.text || b.translatedText || "");
    const translatedTexts = await this.translateTexts(sourceTexts, sourceLang, targetLang);

    return bubbles.map((b, idx) => ({
      ...b,
      originalText: sourceTexts[idx] || b.originalText || "",
      translatedText: translatedTexts[idx] || b.translatedText || sourceTexts[idx] || "",
    }));
  }
}
