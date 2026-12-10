import { GoogleGenerativeAI } from "@google/generative-ai";

let rrIndex = 0;

// Cooldown theo cặp (model|keyPrefix) giống key_router.py:
// Khi 1 key lỗi 400/403/429 hoặc treo timeout trên 1 model -> bỏ qua ngay, không tốn thời gian chờ lại!
const gGemini = globalThis as unknown as {
  __luminaGeminiCooldown?: Map<string, number>;
};
const PAIR_COOLDOWN: Map<string, number> =
  gGemini.__luminaGeminiCooldown ?? (gGemini.__luminaGeminiCooldown = new Map());

function getRotatedGeminiKeys(): string[] {
  const multi = (process.env.GEMINI_API_KEYS || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  for (const k of [process.env.GEMINI_API_KEY, process.env.GOOGLE_GENERATIVE_AI_API_KEY]) {
    if (k && !multi.includes(k.trim())) multi.push(k.trim());
  }
  if (multi.length <= 1) return multi;
  const start = rrIndex++ % multi.length;
  return [...multi.slice(start), ...multi.slice(0, start)];
}

const GEMINI_MODELS = [
  process.env.GEMINI_MODEL &&
  !process.env.GEMINI_MODEL.startsWith("gemini-2.0") &&
  !process.env.GEMINI_MODEL.startsWith("gemini-1.5") &&
  process.env.GEMINI_MODEL !== "gemini-flash-latest"
    ? process.env.GEMINI_MODEL
    : null,
  "gemini-2.5-flash",
  "gemini-flash-lite-latest",
].filter(Boolean) as string[];

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini timeout after ${timeoutMs}ms`)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ═══ [V18-GĐ1] Chuẩn hóa lịch sử chat Gemini (bắt đầu bằng user, luân phiên user/model, kết thúc bằng model) ═══
export function sanitizeGeminiHistory(
  history: { role: "user" | "model"; parts: { text: string }[] }[] = []
): { role: "user" | "model"; parts: { text: string }[] }[] {
  const out: { role: "user" | "model"; parts: { text: string }[] }[] = [];
  for (const item of history) {
    if (!item || (item.role !== "user" && item.role !== "model")) continue;
    const text = (item.parts || [])
      .map((p) => String(p?.text || "").trim())
      .filter(Boolean)
      .join("\n")
      .trim();
    if (!text) continue;
    if (out.length === 0 && item.role !== "user") continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === item.role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${text}`;
    } else {
      out.push({ role: item.role, parts: [{ text }] });
    }
  }
  // Gemini startChat() yêu cầu lượt cuối của history trước sendMessage phải là "model"
  while (out.length > 0 && out[out.length - 1].role !== "model") {
    out.pop();
  }
  return out;
}

export async function askGemini(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = []
) {
  const keys = getRotatedGeminiKeys();
  if (keys.length === 0) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY trong .env");
  }

  const safeHistory = sanitizeGeminiHistory(history);
  const startedAt = Date.now();
  const MAX_TOTAL_BUDGET_MS = 22_000;
  const MAX_ATTEMPTS = 4;
  let attempts = 0;

  const uniqueModels = Array.from(new Set(GEMINI_MODELS));
  let lastError: any = null;

  for (const modelName of uniqueModels) {
    const isLite = modelName.includes("lite");
    const attemptTimeoutMs = isLite ? 7500 : 9500;

    for (const apiKey of keys) {
      if (attempts >= MAX_ATTEMPTS || Date.now() - startedAt > MAX_TOTAL_BUDGET_MS) break;
      const now = Date.now();
      const pairId = `${modelName}|${apiKey.slice(0, 14)}`;
      const until = PAIR_COOLDOWN.get(pairId) || 0;
      if (until > now) continue;

      attempts++;
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: modelName });
        const chat = model.startChat({
          history: safeHistory,
          generationConfig: { maxOutputTokens: 2048, temperature: 0.55 },
        });
        const result = await withTimeout(chat.sendMessage(prompt), attemptTimeoutMs);
        const response = await result.response;
        const text = response.text();
        if (text && text.trim()) return text;
      } catch (error: any) {
        const msg = String(error?.message || "");
        console.warn(`[askGemini] Model ${modelName} lỗi (${msg.substring(0, 80)}), thử tiếp...`);
        lastError = error;

        const isKeyAuthErr =
          msg.includes("401") ||
          msg.includes("403") ||
          msg.includes("API_KEY_INVALID") ||
          msg.includes("API key not valid");

        // [V18-GĐ1] KHÔNG bao giờ phạt cooldown key vì lỗi payload 400 của client!
        if (msg.includes("400") && !isKeyAuthErr) {
          throw error;
        }
        if (msg.includes("404") || msg.includes("not found")) {
          break;
        }
        if (isKeyAuthErr) {
          PAIR_COOLDOWN.set(pairId, Date.now() + 10 * 60 * 1000);
        } else {
          // 429 / 503 / timeout -> cooldown 60s
          PAIR_COOLDOWN.set(pairId, Date.now() + 60 * 1000);
        }
      }
    }
    if (attempts >= MAX_ATTEMPTS || Date.now() - startedAt > MAX_TOTAL_BUDGET_MS) break;
  }

  // Fallback cuối: chỉ thử 1 key không bị khóa auth nếu vẫn còn ngân sách thời gian
  if (Date.now() - startedAt <= MAX_TOTAL_BUDGET_MS) {
    try {
      const genAI = new GoogleGenerativeAI(keys[0]);
      const model = genAI.getGenerativeModel({ model: "gemini-flash-lite-latest" });
      const chat = model.startChat({
        history: safeHistory,
        generationConfig: { maxOutputTokens: 2048, temperature: 0.55 },
      });
      const result = await withTimeout(chat.sendMessage(prompt), 8500);
      const text = result.response.text();
      if (text && text.trim()) return text;
    } catch (err) {
      lastError = err;
    }
  }

  console.error("[askGemini] Tất cả model đều thất bại", lastError?.message);
  throw lastError;
}

// ═══ [V18-GĐ3] Gemini Multimodal Audio/Image helper (dùng cho Phòng Luyện Phát Âm AI) ═══
export async function askGeminiMultimodal(
  prompt: string,
  inlineParts: Array<{ mimeType: string; data: string }>,
  options: { temperature?: number; maxOutputTokens?: number } = {}
): Promise<string> {
  const keys = getRotatedGeminiKeys();
  if (keys.length === 0) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY trong .env");
  }
  const models = Array.from(new Set(["gemini-2.5-flash", ...GEMINI_MODELS]));
  let lastError: any = null;
  let attempts = 0;

  for (const modelName of models) {
    for (const apiKey of keys) {
      if (attempts >= 4) break;
      const pairId = `${modelName}|${apiKey.slice(0, 14)}`;
      if ((PAIR_COOLDOWN.get(pairId) || 0) > Date.now()) continue;
      attempts++;
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            maxOutputTokens: options.maxOutputTokens ?? 1024,
            temperature: options.temperature ?? 0.2,
          },
        });
        const parts: any[] = [
          { text: prompt },
          ...inlineParts.map((p) => ({ inlineData: { mimeType: p.mimeType, data: p.data } })),
        ];
        const result = await withTimeout(model.generateContent(parts), 18_000);
        const text = result.response.text();
        if (text && text.trim()) return text;
      } catch (error: any) {
        const msg = String(error?.message || "");
        lastError = error;
        const isKeyAuthErr =
          msg.includes("401") ||
          msg.includes("403") ||
          msg.includes("API_KEY_INVALID") ||
          msg.includes("API key not valid");
        if (msg.includes("400") && !isKeyAuthErr) throw error;
        if (msg.includes("404") || msg.includes("not found")) break;
        PAIR_COOLDOWN.set(pairId, Date.now() + (isKeyAuthErr ? 10 * 60_000 : 60_000));
      }
    }
    if (attempts >= 4) break;
  }
  throw lastError || new Error("Gemini Multimodal thất bại");
}
