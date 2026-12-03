import { GoogleGenerativeAI } from "@google/generative-ai";

let rrIndex = 0;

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
  !process.env.GEMINI_MODEL.startsWith("gemini-1.5")
    ? process.env.GEMINI_MODEL
    : null,
  "gemini-2.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-flash-latest",
].filter(Boolean) as string[];

export async function askGemini(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = []
) {
  const keys = getRotatedGeminiKeys();
  if (keys.length === 0) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY trong .env");
  }

  let lastError: any = null;
  for (const modelName of Array.from(new Set(GEMINI_MODELS))) {
    for (const apiKey of keys) {
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: modelName });
        const chat = model.startChat({
          history,
          generationConfig: { maxOutputTokens: 2500, temperature: 0.65 },
        });
        const result = await chat.sendMessage(prompt);
        const response = await result.response;
        return response.text();
      } catch (error: any) {
        console.warn(`[askGemini] Model ${modelName} lỗi (${error.message?.substring(0, 60)}), thử tiếp...`);
        lastError = error;
      }
    }
  }

  console.error("[askGemini] Tất cả model đều thất bại", lastError?.message);
  throw lastError;
}
