import { GoogleGenerativeAI } from "@google/generative-ai";

// ═══ [V23-HybridGroqOllama] 3-Tier Resilient AI Router: Gemini -> Groq Cloud -> Ollama Local ═══
let rrIndex = 0;
let groqRrIndex = 0;

// Cooldown theo cặp (provider|model|keyPrefix):
// - Daily quota (PerDay): khóa 1 giờ ngay lập tức để không spam retry vô ích
// - Auth 401/403: khóa 10 phút
// - RPM 429 / 503 / 504 / timeout: khóa 90 giây
const gGemini = globalThis as unknown as {
  __luminaGeminiCooldown?: Map<string, number>;
  __luminaOllamaProbeCache?: { checkedAt: number; models: string[]; baseUrl: string };
};
const PAIR_COOLDOWN: Map<string, number> =
  gGemini.__luminaGeminiCooldown ?? (gGemini.__luminaGeminiCooldown = new Map());

export function resetHybridAICachesForTests() {
  PAIR_COOLDOWN.clear();
  gGemini.__luminaOllamaProbeCache = undefined;
}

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

export function getRotatedGroqKeys(): string[] {
  const multi = (process.env.GROQ_API_KEYS || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  const single = (process.env.GROQ_API_KEY || "").trim();
  if (single && !multi.includes(single)) multi.push(single);
  if (multi.length <= 1) return multi;
  const start = groqRrIndex++ % multi.length;
  return [...multi.slice(start), ...multi.slice(0, start)];
}

function stripThinkingTags(text: string): string {
  return String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function getGeminiModels(): string[] {
  const envModel = process.env.GEMINI_MODEL?.trim();
  const customEnv =
    envModel &&
    !envModel.startsWith("gemini-2.0") &&
    !envModel.startsWith("gemini-1.5") &&
    !envModel.startsWith("gemini-3.1") &&
    envModel !== "gemini-flash-latest" &&
    envModel !== "gemini-2.5-flash"
      ? envModel
      : null;
  return Array.from(
    new Set(
      [
        customEnv,
        "gemini-flash-lite-latest",
        "gemini-3.5-flash-lite",
        "gemini-2.5-flash",
      ].filter(Boolean) as string[]
    )
  );
}

function isDailyQuotaError(msg: string): boolean {
  const low = msg.toLowerCase();
  return (
    low.includes("perday") ||
    low.includes("per_day") ||
    low.includes("generaterequestsperday") ||
    low.includes("daily limit") ||
    low.includes("requests per day")
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label = "AI"): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timeout after ${timeoutMs}ms`)), timeoutMs);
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
  while (out.length > 0 && out[out.length - 1].role !== "model") {
    out.pop();
  }
  return out;
}

type OpenAIMsg = { role: "user" | "assistant" | "system"; content: any };

function buildOpenAIMessages(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = [],
  imageParts: Array<{ mimeType: string; data: string }> = []
): OpenAIMsg[] {
  const msgs: OpenAIMsg[] = [];
  for (const h of sanitizeGeminiHistory(history)) {
    const text = h.parts.map((p) => p.text).join("\n").trim();
    if (!text) continue;
    msgs.push({
      role: h.role === "model" ? "assistant" : "user",
      content: text,
    });
  }
  if (imageParts.length > 0) {
    const contentParts: any[] = [{ type: "text", text: prompt }];
    for (const img of imageParts) {
      contentParts.push({
        type: "image_url",
        image_url: { url: `data:${img.mimeType};base64,${img.data}` },
      });
    }
    msgs.push({ role: "user", content: contentParts });
  } else {
    msgs.push({ role: "user", content: prompt });
  }
  return msgs;
}

// ═══ [V23-HybridGroqOllama] Tier 2: Groq Cloud Free API (Llama 3.3 70B Text + Llama 4 Scout Vision + Whisper Audio) ═══
async function askGroqText(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = [],
  options: { temperature?: number; maxOutputTokens?: number } = {}
): Promise<string | null> {
  const keys = getRotatedGroqKeys();
  if (keys.length === 0) return null;

  const models = Array.from(
    new Set(
      [
        process.env.GROQ_MODEL?.trim() || "qwen/qwen3.8-27b",
        "openai/gpt-oss-20b",
        "openai/gpt-oss-120b",
      ].filter(Boolean)
    )
  );
  const messages = buildOpenAIMessages(prompt, history);

  for (const modelName of models) {
    for (const apiKey of keys) {
      const pairId = `groq|${modelName}|${apiKey.slice(0, 12)}`;
      if ((PAIR_COOLDOWN.get(pairId) || 0) > Date.now()) continue;

      try {
        const res = await withTimeout(
          fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: modelName,
              messages,
              temperature: options.temperature ?? 0.45,
              max_tokens: options.maxOutputTokens ?? 2048,
            }),
          }),
          15_000,
          "Groq"
        );

        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          const isAuth = res.status === 401 || res.status === 403;
          const cooldownMs = isAuth
            ? 10 * 60_000
            : res.status === 404
            ? 60 * 60_000
            : isDailyQuotaError(errBody)
            ? 60 * 60_000
            : 60_000;
          PAIR_COOLDOWN.set(pairId, Date.now() + cooldownMs);
          console.warn(
            `[askGroqText] ${modelName} HTTP ${res.status}: ${errBody.slice(0, 100)}`
          );
          if (res.status === 404) break;
          continue;
        }

        const data = await res.json();
        const text = stripThinkingTags(data?.choices?.[0]?.message?.content || "");
        if (text) {
          console.log(`[askGemini→Groq] Thành công với ${modelName}`);
          return text;
        }
      } catch (err: any) {
        PAIR_COOLDOWN.set(pairId, Date.now() + 45_000);
        console.warn(`[askGroqText] ${modelName} lỗi: ${String(err?.message || err).slice(0, 90)}`);
      }
    }
  }
  return null;
}

async function askGroqVision(
  prompt: string,
  imageParts: Array<{ mimeType: string; data: string }>,
  options: { temperature?: number; maxOutputTokens?: number } = {}
): Promise<string | null> {
  const keys = getRotatedGroqKeys();
  if (keys.length === 0 || imageParts.length === 0) return null;

  const models = Array.from(
    new Set(
      [
        process.env.GROQ_VISION_MODEL?.trim() || "qwen/qwen3.8-27b",
      ].filter(Boolean)
    )
  );
  const messages = buildOpenAIMessages(prompt, [], imageParts);

  for (const modelName of models) {
    for (const apiKey of keys) {
      const pairId = `groq-vis|${modelName}|${apiKey.slice(0, 12)}`;
      if ((PAIR_COOLDOWN.get(pairId) || 0) > Date.now()) continue;

      try {
        const res = await withTimeout(
          fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: modelName,
              messages,
              temperature: options.temperature ?? 0.2,
              max_tokens: options.maxOutputTokens ?? 1536,
            }),
          }),
          20_000,
          "GroqVision"
        );

        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          const cooldownMs =
            res.status === 401 || res.status === 403
              ? 10 * 60_000
              : res.status === 404
              ? 60 * 60_000
              : 60_000;
          PAIR_COOLDOWN.set(pairId, Date.now() + cooldownMs);
          console.warn(
            `[askGroqVision] ${modelName} HTTP ${res.status}: ${errBody.slice(0, 100)}`
          );
          if (res.status === 404) break;
          continue;
        }

        const data = await res.json();
        const text = stripThinkingTags(data?.choices?.[0]?.message?.content || "");
        if (text) {
          console.log(`[askGeminiMultimodal→GroqVision] Thành công với ${modelName}`);
          return text;
        }
      } catch (err: any) {
        PAIR_COOLDOWN.set(pairId, Date.now() + 45_000);
        console.warn(`[askGroqVision] ${modelName} lỗi: ${String(err?.message || err).slice(0, 90)}`);
      }
    }
  }
  return null;
}

async function transcribeAudioViaGroqWhisper(
  audioPart: { mimeType: string; data: string }
): Promise<string | null> {
  const keys = getRotatedGroqKeys();
  if (keys.length === 0) return null;

  const ext = audioPart.mimeType.includes("wav")
    ? "wav"
    : audioPart.mimeType.includes("mp4") || audioPart.mimeType.includes("m4a")
    ? "m4a"
    : audioPart.mimeType.includes("ogg")
    ? "ogg"
    : "webm";

  for (const apiKey of keys) {
    const pairId = `groq-whisper|${apiKey.slice(0, 12)}`;
    if ((PAIR_COOLDOWN.get(pairId) || 0) > Date.now()) continue;
    try {
      const buf = Buffer.from(audioPart.data, "base64");
      const form = new FormData();
      form.append("file", new Blob([buf], { type: audioPart.mimeType }), `speech.${ext}`);
      form.append("model", "whisper-large-v3-turbo");
      form.append("response_format", "json");

      const res = await withTimeout(
        fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
        }),
        18_000,
        "GroqWhisper"
      );
      if (!res.ok) {
        PAIR_COOLDOWN.set(pairId, Date.now() + 60_000);
        continue;
      }
      const data = await res.json();
      if (typeof data?.text === "string" && data.text.trim()) {
        return data.text.trim();
      }
    } catch {
      PAIR_COOLDOWN.set(pairId, Date.now() + 45_000);
    }
  }
  return null;
}

// ═══ [V23-HybridGroqOllama] Tier 3: Ollama Local Self-Hosted (100% Free & Unlimited trên RTX 4060) ═══
function getOllamaBaseUrl(): string {
  return (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").trim().replace(/\/+$/, "");
}

export async function probeOllamaModels(force = false): Promise<string[]> {
  const baseUrl = getOllamaBaseUrl();
  const now = Date.now();
  const cached = gGemini.__luminaOllamaProbeCache;
  if (!force && cached && cached.baseUrl === baseUrl && now - cached.checkedAt < 30_000) {
    return cached.models;
  }

  try {
    const res = await withTimeout(
      fetch(`${baseUrl}/api/tags`, { method: "GET" }),
      1200,
      "OllamaProbe"
    );
    if (!res.ok) {
      gGemini.__luminaOllamaProbeCache = { checkedAt: now, models: [], baseUrl };
      return [];
    }
    const data = await res.json();
    const models: string[] = Array.isArray(data?.models)
      ? data.models.map((m: any) => String(m?.name || "")).filter(Boolean)
      : [];
    gGemini.__luminaOllamaProbeCache = { checkedAt: now, models, baseUrl };
    return models;
  } catch {
    gGemini.__luminaOllamaProbeCache = { checkedAt: now, models: [], baseUrl };
    return [];
  }
}

function pickOllamaModel(installed: string[], needVision: boolean): string | null {
  if (installed.length === 0) return null;
  const preferred = (
    needVision ? process.env.OLLAMA_VISION_MODEL : process.env.OLLAMA_MODEL
  )?.trim();

  if (preferred) {
    const exact = installed.find((m) => m === preferred || m.startsWith(`${preferred}:`));
    if (exact) return exact;
  }

  const visionHints = ["gemma3", "qwen2.5vl", "qwen2-vl", "llava", "minicpm-v", "llama3.2-vision", "moondream"];
  if (needVision) {
    for (const hint of visionHints) {
      const hit = installed.find((m) => m.toLowerCase().includes(hint));
      if (hit) return hit;
    }
    return null;
  }

  const textHints = ["qwen2.5:3b", "qwen2.5:7b", "qwen2.5", "gemma3:4b", "gemma3", "llama3.2", "mistral", "phi"];
  for (const hint of textHints) {
    const hit = installed.find((m) => m.toLowerCase().includes(hint));
    if (hit) return hit;
  }
  return installed[0];
}

async function askOllamaChat(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = [],
  imageParts: Array<{ mimeType: string; data: string }> = [],
  options: { temperature?: number; maxOutputTokens?: number } = {}
): Promise<string | null> {
  const installed = await probeOllamaModels();
  const modelName = pickOllamaModel(installed, imageParts.length > 0);
  if (!modelName) return null;

  const baseUrl = getOllamaBaseUrl();
  const messages: Array<{ role: "user" | "assistant"; content: string; images?: string[] }> = [];
  for (const h of sanitizeGeminiHistory(history)) {
    const text = h.parts.map((p) => p.text).join("\n").trim();
    if (!text) continue;
    messages.push({ role: h.role === "model" ? "assistant" : "user", content: text });
  }
  const userMsg: { role: "user"; content: string; images?: string[] } = {
    role: "user",
    content: prompt,
  };
  if (imageParts.length > 0) {
    userMsg.images = imageParts.map((p) => p.data);
  }
  messages.push(userMsg);

  try {
    const res = await withTimeout(
      fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: modelName,
          messages,
          stream: false,
          keep_alive: "90s",
          options: {
            temperature: options.temperature ?? 0.4,
            num_predict: options.maxOutputTokens ?? 1536,
          },
        }),
      }),
      imageParts.length > 0 ? 60_000 : 48_000,
      "Ollama"
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.warn(`[askOllama] ${modelName} HTTP ${res.status}: ${errBody.slice(0, 100)}`);
      return null;
    }
    const data = await res.json();
    const text = stripThinkingTags(data?.message?.content || "");
    if (text) {
      console.log(`[askGemini→OllamaLocal] Thành công với ${modelName} (100% Unlimited)`);
      return text;
    }
  } catch (err: any) {
    console.warn(`[askOllama] ${modelName} lỗi: ${String(err?.message || err).slice(0, 90)}`);
  }
  return null;
}

export async function askGemini(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = []
) {
  const keys = getRotatedGeminiKeys();
  const safeHistory = sanitizeGeminiHistory(history);
  const startedAt = Date.now();
  const MAX_TOTAL_BUDGET_MS = 18_000;
  const MAX_ATTEMPTS = 4;
  let attempts = 0;

  const uniqueModels = getGeminiModels();
  let lastError: any = null;

  // ── TIER 1: Google Gemini Multi-Key × Multi-Model ──
  for (const modelName of uniqueModels) {
    const isLite = modelName.includes("lite");
    const attemptTimeoutMs = isLite ? 7500 : 9500;

    for (const apiKey of keys) {
      if (attempts >= MAX_ATTEMPTS || Date.now() - startedAt > MAX_TOTAL_BUDGET_MS) break;
      const now = Date.now();
      const pairId = `${modelName}|${apiKey.slice(0, 14)}`;
      if ((PAIR_COOLDOWN.get(pairId) || 0) > now) continue;

      attempts++;
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: modelName });
        const chat = model.startChat({
          history: safeHistory,
          generationConfig: { maxOutputTokens: 2048, temperature: 0.55 },
        });
        const result = await withTimeout(chat.sendMessage(prompt), attemptTimeoutMs, "Gemini");
        const response = await result.response;
        const text = response.text();
        if (text && text.trim()) return text;
      } catch (error: any) {
        const msg = String(error?.message || "");
        console.warn(`[askGemini] Model ${modelName} lỗi (${msg.substring(0, 90)}), thử tiếp...`);
        lastError = error;

        const isKeyAuthErr =
          msg.includes("401") ||
          msg.includes("403") ||
          msg.includes("API_KEY_INVALID") ||
          msg.includes("API key not valid");

        if (msg.includes("400") && !isKeyAuthErr) {
          throw error;
        }
        if (msg.includes("404") || msg.includes("not found")) {
          // Chỉ khóa đúng cặp (model|key) này vì key cũ vẫn hỗ trợ gemini-2.5-flash còn key mới thì không
          PAIR_COOLDOWN.set(pairId, Date.now() + 60 * 60 * 1000);
          continue;
        }
        if (isKeyAuthErr) {
          PAIR_COOLDOWN.set(pairId, Date.now() + 10 * 60 * 1000);
        } else if (isDailyQuotaError(msg)) {
          PAIR_COOLDOWN.set(pairId, Date.now() + 60 * 60 * 1000);
        } else {
          PAIR_COOLDOWN.set(pairId, Date.now() + 90 * 1000);
        }
      }
    }
    if (attempts >= MAX_ATTEMPTS || Date.now() - startedAt > MAX_TOTAL_BUDGET_MS) break;
  }

  // ── TIER 2: Groq Cloud Free API (Llama 3.3 70B / Llama 3.1 8B) ──
  const groqText = await askGroqText(prompt, safeHistory);
  if (groqText) return groqText;

  // ── TIER 3: Ollama Local Unlimited (Qwen2.5 / Gemma3 trên GPU RTX 4060) ──
  const ollamaText = await askOllamaChat(prompt, safeHistory);
  if (ollamaText) return ollamaText;

  console.error("[askGemini] Tất cả tầng AI (Gemini -> Groq -> Ollama) đều thất bại", lastError?.message);
  throw lastError || new Error("Chưa cấu hình GEMINI_API_KEY / GROQ_API_KEY hoặc Ollama chưa bật");
}

// ═══ [V18-GĐ3 + V23] Multimodal Audio/Image helper (Gemini -> Groq Vision/Whisper -> Ollama Local Vision) ═══
export async function askGeminiMultimodal(
  prompt: string,
  inlineParts: Array<{ mimeType: string; data: string }>,
  options: { temperature?: number; maxOutputTokens?: number } = {}
): Promise<string> {
  const keys = getRotatedGeminiKeys();
  const models = Array.from(new Set(["gemini-flash-lite-latest", "gemini-3.5-flash-lite", ...getGeminiModels()]));
  let lastError: any = null;
  let attempts = 0;

  // ── TIER 1: Google Gemini Multimodal ──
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
        const result = await withTimeout(model.generateContent(parts), 16_000, "GeminiMultimodal");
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
        if (msg.includes("404") || msg.includes("not found")) {
          PAIR_COOLDOWN.set(pairId, Date.now() + 60 * 60_000);
          continue;
        }
        const cooldownMs = isKeyAuthErr
          ? 10 * 60_000
          : isDailyQuotaError(msg)
          ? 60 * 60_000
          : 90_000;
        PAIR_COOLDOWN.set(pairId, Date.now() + cooldownMs);
      }
    }
    if (attempts >= 4) break;
  }

  const imageParts = inlineParts.filter((p) => p.mimeType.startsWith("image/"));
  const audioParts = inlineParts.filter((p) => p.mimeType.startsWith("audio/"));

  // ── TIER 2A: Groq Vision (Llama 4 Scout) nếu có ảnh ──
  if (imageParts.length > 0) {
    const groqVis = await askGroqVision(prompt, imageParts, options);
    if (groqVis) return groqVis;
  }

  // ── TIER 2B: Groq Whisper STT -> Groq/Ollama Text nếu là luyện phát âm (audio) ──
  if (audioParts.length > 0) {
    const spokenTranscript = await transcribeAudioViaGroqWhisper(audioParts[0]);
    if (spokenTranscript) {
      const augmentedPrompt = `${prompt}\n\n[AUDIO TRANSCRIPT FROM WHISPER STT]: "${spokenTranscript}"\nHãy chấm điểm phát âm dựa trên bản ghi âm đã bóc băng ở trên.`;
      const groqScore = await askGroqText(augmentedPrompt, [], options);
      if (groqScore) return groqScore;
      const ollamaScore = await askOllamaChat(augmentedPrompt, [], [], options);
      if (ollamaScore) return ollamaScore;
    }
  }

  // ── TIER 3: Ollama Local Vision (Gemma3 / Qwen2.5-VL) nếu có ảnh ──
  if (imageParts.length > 0) {
    const ollamaVis = await askOllamaChat(prompt, [], imageParts, options);
    if (ollamaVis) return ollamaVis;
  }

  throw lastError || new Error("Tất cả tầng AI Multimodal (Gemini -> Groq -> Ollama) đều thất bại");
}
