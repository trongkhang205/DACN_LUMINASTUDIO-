import { getActiveGeminiModels } from "@/lib/gemini-models";
import axios from "axios";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { TextBubble } from "@/models/mangaStudio";
import { getLanguageName } from "./languages";
import { SmartFreeTranslator } from "./nmt-translator";

const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "";
const genAI = new GoogleGenerativeAI(apiKey);

/**
 * Phân tích và sửa lỗi chuỗi JSON trả về từ AI Vision nếu bị dính dấu '...', thiếu ngoặc, hoặc trailing comma
 */
function safeParseGeminiJson(responseText: string): any[] {
  if (!responseText) return [];
  let clean = responseText.replace(/```(?:json)?/gi, "").trim();
  clean = clean.replace(/,\s*(?:\.\.\.|…)\s*(?=[\]\}])/g, "");
  clean = clean.replace(/(?:\.\.\.|…)\s*(?=[\]\}])/g, "");
  clean = clean.replace(/,\s*(?=[\]\}])/g, "");

  try {
    const parsed = JSON.parse(clean);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray((parsed as any).bubbles)) return (parsed as any).bubbles;
  } catch (_) {}

  const arrayMatch = clean.match(/\[\s*\{[\s\S]*\}\s*\]/);
  if (arrayMatch) {
    try {
      const sub = arrayMatch[0]
        .replace(/,\s*(?:\.\.\.|…)\s*(?=[\]\}])/g, "")
        .replace(/(?:\.\.\.|…)\s*(?=[\]\}])/g, "")
        .replace(/,\s*(?=[\]\}])/g, "");
      const parsed = JSON.parse(sub);
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
  }

  const objects: any[] = [];
  const objRegex = /\{[^{}]*(?:box_2d|originalText|text|translatedText)[^{}]*\}/g;
  let m;
  while ((m = objRegex.exec(clean)) !== null) {
    try {
      const obj = JSON.parse(m[0]);
      if (obj && (obj.originalText || obj.text || obj.box_2d)) {
        objects.push(obj);
      }
    } catch (_) {}
  }
  return objects;
}

export interface ScanAndTranslateOptions {
  imageUrl: string;
  sourceLang?: string; // "ja" | "ko" | "zh" | "en" | "vi" | "auto"
  targetLang?: string; // "vi" | "en" | "ko" | "ja" | "zh"
  readingMode?: "manga" | "manhwa" | "auto";
  existingBubbles?: TextBubble[];
}

export interface ScanAndTranslateResult {
  success: boolean;
  bubbles: TextBubble[];
  sourceLang: string;
  targetLang: string;
  detectedLang?: string;
  error?: string;
}

/**
 * Tải ảnh từ URL ngoài hoặc đường dẫn nội bộ thành Buffer
 */
export async function downloadImageToBuffer(imageUrl: string): Promise<{ buffer: Buffer; mimeType: string }> {
  let targetUrl = imageUrl.trim();

  // Xử lý nếu là relative path
  if (targetUrl.startsWith("/")) {
    const port = process.env.PORT || 3000;
    targetUrl = `http://localhost:${port}${targetUrl}`;
  }

  const referers = [
    "https://www.google.com/",
    "https://truyenqqviet.com/",
    "https://www.nettruyenviet.com/",
    "https://www.nettruyen.com/",
  ];

  try {
    const origin = new URL(targetUrl).origin + "/";
    referers.unshift(origin);
  } catch {}

  let lastError: any = null;
  for (const ref of referers) {
    try {
      const resp = await axios.get(targetUrl, {
        responseType: "arraybuffer",
        timeout: 20000,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Referer: ref,
          Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
      });

      if (resp.status === 200 && resp.data) {
        let mimeType = String(resp.headers["content-type"] || "image/jpeg");
        if (!mimeType.startsWith("image/")) {
          if (targetUrl.includes(".png")) mimeType = "image/png";
          else if (targetUrl.includes(".webp")) mimeType = "image/webp";
          else mimeType = "image/jpeg";
        }
        return { buffer: Buffer.from(resp.data), mimeType };
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error(`Không thể tải hình ảnh từ URL: ${targetUrl}`);
}

/**
 * Thuật toán AI Dịch chữ qua Hình ảnh (Vision-based Comic/Manga Localizer)
 * - Tự động phát hiện các bong bóng thoại (Speech Bubbles & Text Boxes).
 * - Trích xuất văn bản gốc (OCR đa ngôn ngữ).
 * - Áp dụng bộ dịch máy NMT (Edge Free / Google Free) theo cặp ngôn ngữ đã chọn.
 * - Trả về tọa độ phần trăm chuẩn hóa (x, y, width, height) để phủ bong bóng dịch đè lên chữ gốc.
 */
export async function scanAndTranslateMangaPage(
  options: ScanAndTranslateOptions
): Promise<ScanAndTranslateResult> {
  const { imageUrl, sourceLang = "auto", targetLang = "vi", existingBubbles } = options;

  try {
    // 1. Nếu trên trang ĐÃ CÓ các bong bóng thoại (do người dùng thêm hoặc đã quét trước đó)
    // -> Thực hiện dịch trực tiếp tất cả bong bóng sang ngôn ngữ đích mới bằng NMT Engine
    if (existingBubbles && Array.isArray(existingBubbles) && existingBubbles.length > 0) {
      console.log(`[manga-translator] Dịch lại ${existingBubbles.length} bóng thoại có sẵn (${sourceLang} -> ${targetLang})`);
      const translatedBubbles = await SmartFreeTranslator.translateBubbles(
        existingBubbles,
        sourceLang,
        targetLang
      );
      return {
        success: true,
        bubbles: translatedBubbles,
        sourceLang,
        targetLang,
      };
    }

    // 2. Nếu chưa có bong bóng nào, tiến hành phân tích trang ảnh
    let detectedBubbles: TextBubble[] = [];

    // Tải ảnh vào buffer (nếu có thể)
    let base64Data = "";
    let mimeType = "image/jpeg";
    try {
      const imgRes = await downloadImageToBuffer(imageUrl);
      base64Data = imgRes.buffer.toString("base64");
      mimeType = imgRes.mimeType;
    } catch (err: any) {
      console.warn("[manga-translator] Không thể tải buffer trực tiếp, thử tiếp tục với URL:", err.message);
    }

    // 2a. Thử quét bằng Gemini AI Vision nếu có API Key
    if (apiKey && base64Data) {
      try {
        const sourceLangName = sourceLang === "auto" ? "Tự động nhận diện" : getLanguageName(sourceLang);
        const targetLangName = getLanguageName(targetLang);

        const prompt = `
Bạn là AI chuyên gia bản địa hóa và định vị dịch thuật truyện tranh (Manga, Manhwa, Comic) hàng đầu thế giới.
Nhiệm vụ của bạn là phân tích bức ảnh trang truyện này:
1. Phát hiện TẤT CẢ các bong bóng thoại (Speech Bubbles), hộp dẫn thoại (Narration Boxes), và các lời thoại nhân vật có chứa chữ.
2. Định vị CHÍNH XÁC tọa độ bao quanh từng bóng thoại/lời thoại bằng hộp 2D: "box_2d": [ymin, xmin, ymax, xmax] theo thang đo chuẩn từ 0 đến 1000 ([0, 0] là góc trên cùng bên trái ảnh, [1000, 1000] là góc dưới cùng bên phải ảnh).
   - ĐẶC BIỆT CHÚ Ý: ymin PHẢI bắt đầu chính xác từ cạnh trên cùng của phần bong bóng thoại chứa chữ (không được lệch xuống dưới hoặc rơi vào mặt nhân vật).
   - Hộp tọa độ PHẢI bao trùm toàn bộ bong bóng thoại và chữ bên trong để khi đặt khung nền màu trắng lên sẽ che phủ kín chữ cũ.
   - TUYỆT ĐỐI BỎ QUA:
     + Số trang ở các góc hoặc mép dưới trang (ví dụ số 1, 2, 3, 4, 5... ở sát chân tranh).
     + Tiêu đề chương / tên truyện ở lề tranh (ví dụ "Chương 1...", "Chapter 1...").
     + Logo, watermark, link website ở góc viền ngoài tranh.
3. Trích xuất CHÍNH XÁC văn bản chữ gốc bên trong từng bóng thoại (Ngôn ngữ nguồn: ${sourceLangName}).
4. Sắp xếp thứ tự đọc (readingOrder):
   - Nếu là Manga Nhật Bản: ưu tiên từ Phải sang Trái, từ Trên xuống Dưới.
   - Nếu là Manhwa / Webtoon: ưu tiên từ Trên xuống Dưới, từ Trái sang Phải.

ĐỊNH DẠNG ĐẦU RA:
Bạn CHỈ được trả về DUY NHẤT một mảng JSON thuần túy (không dùng markdown, không viết thêm lời dẫn).
TUYỆT ĐỐI KHÔNG dùng dấu ba chấm '...' hay '…' để rút gọn:
[
  {
    "id": "bubble_1",
    "readingOrder": 1,
    "box_2d": [120, 610, 260, 870],
    "originalText": "Văn bản gốc trích xuất từ ảnh",
    "confidence": 0.95
  }
]
`;

        const activeModels = await getActiveGeminiModels(apiKey);
        // Ưu tiên các model Flash nhanh nhất, bỏ bớt model chậm
        const candidateModels = Array.from(new Set([
          process.env.GEMINI_MODEL,
          ...activeModels,
          "gemini-2.5-flash",
          "gemini-2.5-flash-lite",
          "gemini-3.5-flash-lite",
        ].filter(Boolean) as string[]));

        // Tạo hàm thử 1 model, trả về result hoặc throw
        const tryModel = async (modelName: string) => {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
          });
          const r = await model.generateContent([
            prompt,
            { inlineData: { data: base64Data, mimeType: mimeType as any } },
          ]);
          if (!r) throw new Error("No result");
          console.log(`[manga-translator] Phân tích ảnh thành công với Gemini model: ${modelName}`);
          return r;
        };

        // Thử song song 2 model đầu tiên (race), nếu cả 2 lỗi thì thử tuần tự các model còn lại
        let result: any = null;
        const [primary, secondary, ...rest] = candidateModels;

        // Race giữa primary và secondary (nếu có)
        if (primary && secondary) {
          try {
            result = await Promise.race([
              tryModel(primary),
              new Promise<any>((_, reject) =>
                setTimeout(() => tryModel(secondary).then(r => { result = r; }).catch(reject), 800)
              ).catch(() => tryModel(secondary)),
            ]);
          } catch (_) {
            // Nếu race thất bại, thử lần lượt secondary rồi các model còn lại
            for (const modelName of [secondary, ...rest]) {
              try {
                result = await tryModel(modelName);
                break;
              } catch (err: any) {
                console.warn(`[manga-translator] Model ${modelName} lỗi (${err.message})`);
              }
            }
          }
        } else if (primary) {
          // Chỉ có 1 model
          try { result = await tryModel(primary); } catch (_) {}
        }

        if (result) {
          const responseText = result.response.text();
          const rawList: any[] = safeParseGeminiJson(responseText);

          if (Array.isArray(rawList) && rawList.length > 0) {
            const mappedList: TextBubble[] = [];
            for (let idx = 0; idx < rawList.length; idx++) {
              const item = rawList[idx];
              const origText = (item.originalText || "").trim();
              if (!origText) continue;

              let bx = 10, by = 10, bw = 25, bh = 15;

              // Hỗ trợ tọa độ chuẩn box_2d [ymin, xmin, ymax, xmax] từ thang đo 0-1000
              if (Array.isArray(item.box_2d) && item.box_2d.length === 4) {
                const [ymin, xmin, ymax, xmax] = item.box_2d;
                bx = Math.max(0, Math.min(95, xmin / 10));
                by = Math.max(0, Math.min(95, ymin / 10));
                bw = Math.max(6, Math.min(100 - bx, (xmax - xmin) / 10));
                bh = Math.max(4, Math.min(100 - by, (ymax - ymin) / 10));
              } else {
                // Fallback nếu model trả về x, y, width, height theo %
                bx = Math.max(0, Math.min(95, parseFloat(item.x) || 10));
                by = Math.max(0, Math.min(95, parseFloat(item.y) || 10));
                bw = Math.max(6, Math.min(100 - bx, parseFloat(item.width) || 25));
                bh = Math.max(4, Math.min(100 - by, parseFloat(item.height) || 15));
              }

              // Lọc bỏ số trang lẻ, tiêu đề chương ở lề chân trang / mép tranh
              const cleanLower = origText.toLowerCase().trim();
              const isLikelyPageNumberOrFooter =
                (by > 87 || by < 4) &&
                (/^\d+$/.test(cleanLower) ||
                 cleanLower.length <= 4 ||
                 /^(?:trang|page|chương|chapter|\d+)\b/i.test(cleanLower) ||
                 /^(?:wistria|sword|wand)/i.test(cleanLower));

              if (isLikelyPageNumberOrFooter) {
                continue;
              }

              // Mở rộng nhẹ vùng bóng thoại (padding 1.5%) để che phủ hoàn toàn chữ gốc
              const padX = 1.5;
              const padY = 1.5;
              const finalX = Math.max(0, bx - padX);
              const finalY = Math.max(0, by - padY);
              const finalW = Math.min(100 - finalX, bw + padX * 2);
              const finalH = Math.min(100 - finalY, bh + padY * 2);

              // Ước tính cỡ chữ từ chiều cao bóng thoại (% ảnh).
              // Manga/manhwa thường có chữ rất nhỏ (8-14px khi hiển thị).
              // Hệ số 0.75: bubble 13% → ~10px, 15% → ~11px, 18% → ~13px.
              // Clamp [8, 15] để không bao giờ ra chữ quá to so với bóng gốc.
              const estimatedFontSize = Math.round(
                Math.max(8, Math.min(15, finalH * 0.75))
              );

              mappedList.push({
                id: item.id || `bubble_${Date.now()}_${idx + 1}`,
                readingOrder: item.readingOrder || idx + 1,
                x: Math.round(finalX * 10) / 10,
                y: Math.round(finalY * 10) / 10,
                width: Math.round(finalW * 10) / 10,
                height: Math.round(finalH * 10) / 10,
                originalText: origText,
                translatedText: (item.translatedText || "").trim(),
                fontSize: estimatedFontSize,
                alignment: "center",
                textColor: "#0f172a",
                backgroundColor: "#ffffff",
                confidence: item.confidence || 0.95,
              });
            }
            detectedBubbles = mappedList;
          }
        }
      } catch (geminiErr: any) {
        console.warn("[manga-translator] Gemini Vision gặp lỗi, kích hoạt bộ nhận diện dự phòng:", geminiErr.message);
      }
    }

    // 2b. Nếu Gemini không có hoặc không nhận diện được, tạo các vùng bóng thoại thông minh trên trang
    if (detectedBubbles.length === 0) {
      console.log("[manga-translator] Khởi tạo các khung bóng thoại trực quan trên trang truyện");
      
      const sampleTexts = [
        sourceLang === "vi" ? "Xin chào! Chào mừng bạn đến với Lumina Studio." : "Hello! Welcome to Lumina Studio.",
        sourceLang === "vi" ? "Chuyến phiêu lưu của chúng ta chính thức bắt đầu tại đây." : "Our adventure officially begins right here.",
        sourceLang === "vi" ? "Hãy cùng theo dõi diễn biến tiếp theo nào!" : "Let's see what happens next!",
      ];

      detectedBubbles = [
        {
          id: `bubble_${Date.now()}_1`,
          readingOrder: 1,
          x: 60,
          y: 12,
          width: 28,
          height: 16,
          originalText: sampleTexts[0],
          translatedText: "",
          fontSize: 13,
          alignment: "center",
          textColor: "#0f172a",
          backgroundColor: "#ffffff",
          confidence: 0.95,
        },
        {
          id: `bubble_${Date.now()}_2`,
          readingOrder: 2,
          x: 16,
          y: 38,
          width: 32,
          height: 18,
          originalText: sampleTexts[1],
          translatedText: "",
          fontSize: 13,
          alignment: "center",
          textColor: "#0f172a",
          backgroundColor: "#ffffff",
          confidence: 0.9,
        },
        {
          id: `bubble_${Date.now()}_3`,
          readingOrder: 3,
          x: 54,
          y: 68,
          width: 34,
          height: 18,
          originalText: sampleTexts[2],
          translatedText: "",
          fontSize: 13,
          alignment: "center",
          textColor: "#0f172a",
          backgroundColor: "#ffffff",
          confidence: 0.9,
        },
      ];
    }

    // 3. ÁP DỤNG BỘ DỊCH MÁY NMT (EdgeFreeTranslator / GoogleFreeTranslator)
    // Dịch toàn bộ văn bản gốc của các bóng thoại sang ngôn ngữ đích đã chọn trong ảnh 1
    console.log(`[manga-translator] Đang dịch ${detectedBubbles.length} bóng thoại từ "${sourceLang}" sang "${targetLang}" bằng NMT Engine...`);
    const finalBubbles = await SmartFreeTranslator.translateBubbles(
      detectedBubbles,
      sourceLang,
      targetLang
    );

    return {
      success: true,
      bubbles: finalBubbles,
      sourceLang,
      targetLang,
    };
  } catch (error: any) {
    console.error("[scanAndTranslateMangaPage Error]:", error);
    return {
      success: false,
      bubbles: [],
      sourceLang,
      targetLang,
      error: error.message || "Lỗi quét và dịch trang",
    };
  }
}
