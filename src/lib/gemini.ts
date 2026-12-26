import { GoogleGenerativeAI } from "@google/generative-ai";

// ═══ [V24-LuminaFirst] Resilient AI Router: Priority #1 Local Fine-Tuned (lumina-story:4b) -> Fallback Gemini -> Groq ═══
let rrIndex = 0;
let groqRrIndex = 0;

// Cooldown theo cặp (provider|model|keyPrefix):
// - Local Ollama error/timeout: khóa nhanh 20 giây để các luồng kế tiếp rẽ sang Cloud ngay 0ms
// - Daily quota (PerDay): khóa 1 giờ ngay lập tức để không spam retry vô ích
// - Auth 401/403: khóa 10 phút
// - RPM 429 / 503 / 504 / timeout: khóa 90 giây
const gGemini = globalThis as unknown as {
  __luminaGeminiCooldown?: Map<string, number>;
  __luminaOllamaProbeCache?: { checkedAt: number; models: string[]; baseUrl: string };
  __luminaLocalInFlight?: number;
  __luminaLastProviderUsed?: string;
};
const PAIR_COOLDOWN: Map<string, number> =
  gGemini.__luminaGeminiCooldown ?? (gGemini.__luminaGeminiCooldown = new Map());

export function resetHybridAICachesForTests() {
  PAIR_COOLDOWN.clear();
  gGemini.__luminaOllamaProbeCache = undefined;
  gGemini.__luminaLocalInFlight = 0;
  gGemini.__luminaLastProviderUsed = undefined;
}

export function getLastAIProviderUsed(): string {
  return gGemini.__luminaLastProviderUsed || "lumina-story:4b";
}

export function hasUnexpectedHanziLeak(text: string, targetLang?: string): boolean {
  if (!text || !targetLang) return false;
  const primary = targetLang.trim().toLowerCase().split("-")[0];
  if (!primary || primary === "zh" || primary === "ja" || primary === "auto") {
    return false;
  }
  return /[\u4e00-\u9fff]/.test(text);
}

export function getAIRouterStatusSnapshot() {
  const now = Date.now();
  let activeCooldowns = 0;
  for (const [, until] of PAIR_COOLDOWN.entries()) {
    if (until > now) activeCooldowns++;
  }
  return {
    priorityMode: isLocalFirstMode() ? "local_first" : "cloud_first",
    localOnly: /^(1|true)$/i.test(process.env.AI_LOCAL_ONLY ?? ""),
    preferredLocalModel: (process.env.OLLAMA_MODEL || "lumina-story:4b").trim(),
    localInFlight: gGemini.__luminaLocalInFlight ?? 0,
    maxLocalConcurrency: getMaxLocalConcurrency(),
    geminiKeysCount: getRotatedGeminiKeys().length,
    groqKeysCount: getRotatedGroqKeys().length,
    activeCooldowns,
    lastProviderUsed: gGemini.__luminaLastProviderUsed || null,
  };
}

function isLocalFirstMode(): boolean {
  const mode = (process.env.AI_PRIORITY_MODE || "local_first").trim().toLowerCase();
  return mode !== "cloud_first";
}

function getMaxLocalConcurrency(): number {
  const raw = Number.parseInt(process.env.OLLAMA_MAX_CONCURRENCY || "3", 10);
  return Number.isFinite(raw) && raw >= 1 && raw <= 8 ? raw : 3;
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
  // Ưu tiên nhóm key AI Studio chuẩn (AIza...) trước các key Vertex Express (AQ...) để không đốt 4 lượt retry vô ích
  const aizaKeys = multi.filter((k) => k.startsWith("AIza"));
  const otherKeys = multi.filter((k) => !k.startsWith("AIza"));
  const ordered = aizaKeys.length > 0 ? [...aizaKeys, ...otherKeys] : multi;
  if (aizaKeys.length > 1) {
    const start = rrIndex++ % aizaKeys.length;
    return [...aizaKeys.slice(start), ...aizaKeys.slice(0, start), ...otherKeys];
  }
  if (aizaKeys.length === 1) {
    return ordered;
  }
  const start = rrIndex++ % ordered.length;
  return [...ordered.slice(start), ...ordered.slice(0, start)];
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
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/gi, "")
    .replace(/^(?:\s*<\/?(?:tool_call|think)>)+/gi, "")
    .replace(/(?:<\/?(?:tool_call|think)>\s*)+$/gi, "")
    .trim();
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

async function fetchWithAbort(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  label = "AI"
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === "AbortError" || controller.signal.aborted) {
      throw new Error(`${label} timeout after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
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
export async function askGroqText(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = [],
  options: { temperature?: number; maxOutputTokens?: number; timeoutMs?: number; onProvider?: (provider:string)=>void } = {}
): Promise<string | null> {
  const keys = getRotatedGroqKeys();
  if (keys.length === 0) return null;

  const envGroq = process.env.GROQ_MODEL?.trim();
  const safeEnvGroq =
    envGroq && envGroq !== "llama-3.3-70b-versatile" && envGroq !== "qwen/qwen3-32b"
      ? envGroq
      : null;
  const models = Array.from(
    new Set(
      [
        safeEnvGroq || "openai/gpt-oss-120b",
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
      ].filter(Boolean)
    )
  );
  const messages = buildOpenAIMessages(prompt, history);

  for (const modelName of models) {
    if ((PAIR_COOLDOWN.get(`groq-model-404|${modelName}`) || 0) > Date.now()) continue;
    for (const apiKey of keys) {
      const pairId = `groq|${modelName}|${apiKey.slice(0, 12)}`;
      if ((PAIR_COOLDOWN.get(pairId) || 0) > Date.now()) continue;

      try {
        const res = await fetchWithAbort(
          "https://api.groq.com/openai/v1/chat/completions",
          {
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
          },
          options.timeoutMs ?? 15_000,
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
          if (res.status === 404) {
            PAIR_COOLDOWN.set(`groq-model-404|${modelName}`, Date.now() + 6 * 60 * 60_000);
          }
          console.warn(
            `[askGroqText] ${modelName} HTTP ${res.status}: ${errBody.slice(0, 100)}`
          );
          if (res.status === 404) break;
          continue;
        }

        const data = await res.json();
        const text = stripThinkingTags(data?.choices?.[0]?.message?.content || "");
        if (text) {
          options.onProvider?.(`groq:${modelName}`);
          gGemini.__luminaLastProviderUsed = `groq:${modelName}`;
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
        process.env.GROQ_VISION_MODEL?.trim() || "meta-llama/llama-4-scout-17b-16e-instruct",
        "meta-llama/llama-4-scout-17b-16e-instruct",
      ].filter(Boolean)
    )
  );
  const messages = buildOpenAIMessages(prompt, [], imageParts);

  for (const modelName of models) {
    if ((PAIR_COOLDOWN.get(`groq-model-404|${modelName}`) || 0) > Date.now()) continue;
    for (const apiKey of keys) {
      const pairId = `groq-vis|${modelName}|${apiKey.slice(0, 12)}`;
      if ((PAIR_COOLDOWN.get(pairId) || 0) > Date.now()) continue;

      try {
        const res = await fetchWithAbort(
          "https://api.groq.com/openai/v1/chat/completions",
          {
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
          },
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
          if (res.status === 404) {
            PAIR_COOLDOWN.set(`groq-model-404|${modelName}`, Date.now() + 6 * 60 * 60_000);
          }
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

      const res = await fetchWithAbort(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
        },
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
  // [V37-H39] Cache dương 30s nhưng cache âm (offline/đang khởi động) chỉ 4s để nhận diện lại ngay khi Ollama bật!
  const ttlMs = cached && cached.models.length > 0 ? 30_000 : 4_000;
  if (!force && cached && cached.baseUrl === baseUrl && now - cached.checkedAt < ttlMs) {
    return cached.models;
  }

  try {
    const res = await fetchWithAbort(
      `${baseUrl}/api/tags`,
      { method: "GET" },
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

function pickOllamaModel(
  installed: string[],
  needVision: boolean,
  preferredOverride?: string
): string | null {
  if (installed.length === 0) return null;
  const preferred = (
    needVision
      ? process.env.OLLAMA_VISION_MODEL
      : preferredOverride?.trim() || process.env.OLLAMA_MANGAKA_MODEL?.trim() || process.env.OLLAMA_MODEL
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

  const textHints = [
    "lumina-story:4b",
    "lumina-story:4b-v3",
    "lumina-story",
    "qwen3:8b",
    "gemma3:12b",
    "qwen3:4b-instruct",
    "qwen2.5:7b",
    "qwen2.5:3b",
    "qwen2.5",
    "gemma3:4b",
    "gemma3",
    "llama3.2",
    "mistral",
    "phi",
  ];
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
  options: {
    temperature?: number;
    maxOutputTokens?: number;
    respectConcurrencyGuard?: boolean;
    systemPrompt?: string;
    numCtx?: number;
    preferredLocalModel?: string;
    onProvider?: (provider:string)=>void;
  } = {}
): Promise<string | null> {
  const localCdKey = imageParts.length > 0 ? "ollama|vision" : "ollama|text";
  if ((PAIR_COOLDOWN.get(localCdKey) || 0) > Date.now()) {
    return null;
  }

  const installed = await probeOllamaModels();
  const modelName = pickOllamaModel(installed, imageParts.length > 0, options.preferredLocalModel);
  if (!modelName) return null;

  // Xoay vòng RAM/VRAM 2 chiều: nếu Comic Renderer (:8002) vừa vẽ ảnh và còn đang giữ model -> xả ngay trước khi nạp Ollama!
  const gWarm = globalThis as { __luminaComicRendererWarm?: boolean };
  if (gWarm.__luminaComicRendererWarm) {
    gWarm.__luminaComicRendererWarm = false;
    const comicUrl = (process.env.LOCAL_COMIC_RENDERER_URL || "http://127.0.0.1:8002")
      .trim()
      .replace(/\/+$/, "")
      .replace("://localhost", "://127.0.0.1");
    await fetch(`${comicUrl}/api/v1/unload`, {
      method: "POST",
      signal: AbortSignal.timeout(1800),
    }).catch(() => {});
  }

  // [V24-LuminaFirst] Chống nghẽn do tranh luồng trên 1 GPU RTX 4060 (8 GB VRAM):
  // Tối đa 3 luồng Text đồng thời vào lumina-story:4b (nhường 1 slot cho ai-service trong OLLAMA_NUM_PARALLEL=4); luồng thứ 4+ rẽ ngay sang Cloud dự phòng (0ms chờ)!
  const maxSlots = getMaxLocalConcurrency();
  const currentInFlight = gGemini.__luminaLocalInFlight ?? 0;
  if (options.respectConcurrencyGuard && currentInFlight >= maxSlots) {
    console.log(
      `[askOllama→Overflow] Local GPU đủ ${currentInFlight}/${maxSlots} luồng -> nhường luồng dự phòng sang Cloud API (0ms delay)`
    );
    return null;
  }

  gGemini.__luminaLocalInFlight = currentInFlight + 1;

  const baseUrl = getOllamaBaseUrl();
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string; images?: string[] }> = [
    {
      role: "system",
      content:
        options.systemPrompt?.trim() ||
        "Bạn là trợ lý AI đa năng của Lumina Studio. Hãy tuân thủ chính xác mọi chỉ thị và định dạng đầu ra (JSON hoặc văn bản thuần) được yêu cầu trong tin nhắn người dùng.",
    },
  ];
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
    const clampedPredict = Math.min(3584, Math.max(256, options.maxOutputTokens ?? 2048));
    const payload: Record<string, any> = {
      model: modelName,
      messages,
      stream: false,
      think: false,
      keep_alive: imageParts.length > 0 ? "90s" : "10m",
      options: {
        num_ctx: options.numCtx ?? 4096,
        temperature: options.temperature ?? 0.35,
        num_predict: clampedPredict,
      },
    };
    const res = await fetchWithAbort(
      `${baseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      imageParts.length > 0 ? 50_000 : 35_000,
      "Ollama"
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      PAIR_COOLDOWN.set(localCdKey, Date.now() + 20_000);
      console.warn(`[askOllama] ${modelName} HTTP ${res.status}: ${errBody.slice(0, 100)}`);
      return null;
    }
    const data = await res.json();
    if (data?.done_reason === "length") {
      console.warn(`[askOllama] ${modelName} chạm giới hạn num_predict (${clampedPredict})`);
    }
    const rawContent = data?.message?.content || data?.message?.thinking || "";
    const text = stripThinkingTags(rawContent);
    if (text) {
      options.onProvider?.(`ollama:${modelName}`);
      gGemini.__luminaLastProviderUsed = `ollama:${modelName}`;
      console.log(`[askGemini→LocalPrimary] Thành công với ${modelName} (0đ / 0 token)`);
      return text;
    }
  } catch (err: any) {
    PAIR_COOLDOWN.set(localCdKey, Date.now() + 20_000);
    console.warn(`[askOllama] ${modelName} lỗi: ${String(err?.message || err).slice(0, 90)}`);
  } finally {
    gGemini.__luminaLocalInFlight = Math.max(0, (gGemini.__luminaLocalInFlight ?? 1) - 1);
  }
  return null;
}

export async function askGemini(
  prompt: string,
  history: { role: "user" | "model"; parts: { text: string }[] }[] = [],
  options: {
    temperature?: number;
    maxOutputTokens?: number;
    systemPrompt?: string;
    targetLang?: string;
    skipLocal?: boolean;
    preferredLocalModel?: string;
    priorityOverride?: "cloud_first" | "local_first";
    forceLocalOnly?: boolean;
    cloudBudgetMs?: number;
    validator?: (output: string) => boolean;
    onProvider?: (provider:string)=>void;
  } = {}
) {
  const safeHistory = sanitizeGeminiHistory(history);
  const localOnly = /^(1|true)$/i.test(process.env.AI_LOCAL_ONLY ?? "") || Boolean(options.forceLocalOnly);
  const effectiveLocalFirst =
    localOnly ||
    (options.priorityOverride
      ? options.priorityOverride === "local_first"
      : isLocalFirstMode());
  const localFirst = effectiveLocalFirst && !options.skipLocal;
  const overallStart = Date.now();
  const MAX_OVERALL_MS = 52_000;

  const passesQualityGate = (candidate: string, sourceLabel: string): boolean => {
    if (!candidate || !candidate.trim()) return false;
    if (options.targetLang && hasUnexpectedHanziLeak(candidate, options.targetLang)) {
      console.warn(`[QualityGate] ${sourceLabel} để sót chữ Hán khi dịch sang '${options.targetLang}' -> chuyển tầng sạch`);
      return false;
    }
    if (options.validator && !options.validator(candidate)) {
      console.warn(`[QualityGate] ${sourceLabel} chưa đạt kiểm định schema đầu ra -> chuyển tầng dự phòng`);
      return false;
    }
    return true;
  };

  // ── [V24-LuminaFirst] ƯU TIÊN #1: Model tự train lumina-story:4b trên GPU cục bộ (0đ, 0 token, chống tràn luồng) ──
  let triedLocalFirst = false;
  if (localFirst) {
    triedLocalFirst = true;
    const localText = await askOllamaChat(prompt, safeHistory, [], {
      respectConcurrencyGuard: !localOnly,
      temperature: options.temperature,
      maxOutputTokens: options.maxOutputTokens,
      systemPrompt: options.systemPrompt,
      preferredLocalModel: options.preferredLocalModel, onProvider: options.onProvider,
    });
    if (localText && passesQualityGate(localText, "lumina-local")) {
      return localText;
    }
    if (localOnly) {
      // Nếu bật AI_LOCAL_ONLY=1 mà lần 1 chưa qua QualityGate -> thử lại 1 nhịp với temperature thấp
      if (localText) {
        const retryLocal = await askOllamaChat(prompt, safeHistory, [], {
          respectConcurrencyGuard: false,
          temperature: 0.1,
          maxOutputTokens: options.maxOutputTokens,
          systemPrompt: options.systemPrompt,
          preferredLocalModel: options.preferredLocalModel, onProvider: options.onProvider,
        });
        if (retryLocal && passesQualityGate(retryLocal, "lumina-local-retry")) {
          return retryLocal;
        }
        return retryLocal || localText;
      }
      throw new Error("Chế độ AI_LOCAL_ONLY=1 đang bật nhưng Ollama Local chưa phản hồi hợp lệ.");
    }
  }

  const keys = getRotatedGeminiKeys();
  const startedAt = Date.now();
  const isFastCloudBudget = Boolean(options.cloudBudgetMs && options.cloudBudgetMs <= 12_000);
  const MAX_TOTAL_BUDGET_MS = isFastCloudBudget ? Math.max(9_500, options.cloudBudgetMs!) : (options.cloudBudgetMs ?? 18_000);
  const MAX_ATTEMPTS = isFastCloudBudget ? 2 : 4;
  let attempts = 0;

  const uniqueModels = getGeminiModels();
  let lastError: any = null;

  // ── DỰ PHÒNG #1 (hoặc Tier 1 khi AI_PRIORITY_MODE=cloud_first): Google Gemini Multi-Key × Multi-Model ──
  for (const modelName of uniqueModels) {
    const isLite = modelName.includes("lite");
    const attemptTimeoutMs = isFastCloudBudget ? 9_000 : isLite ? 8500 : 10500;

    for (const apiKey of keys) {
      if (attempts >= MAX_ATTEMPTS || Date.now() - startedAt > MAX_TOTAL_BUDGET_MS || Date.now() - overallStart > MAX_OVERALL_MS) break;
      const now = Date.now();
      const pairId = `${modelName}|${apiKey.slice(0, 14)}`;
      if ((PAIR_COOLDOWN.get(pairId) || 0) > now) continue;

      attempts++;
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: modelName });
        const chat = model.startChat({
          history: safeHistory,
          generationConfig: {
            maxOutputTokens: options.maxOutputTokens ?? 2560,
            temperature: options.temperature ?? 0.5,
          },
        });
        const fullPrompt = options.systemPrompt ? `${options.systemPrompt}\n\n${prompt}` : prompt;
        const result = await withTimeout(chat.sendMessage(fullPrompt), attemptTimeoutMs, "Gemini");
        const response = await result.response;
        const text = response.text();
        if (text && text.trim()) {
          if (passesQualityGate(text, `gemini:${modelName}`)) {
            options.onProvider?.(`gemini:${modelName}`);
            gGemini.__luminaLastProviderUsed = `gemini:${modelName}`;
            return text;
          }
          // Model lite bị QualityGate chặn (vd sót chữ Hán) -> nhảy thẳng sang model mạnh hơn (gemini-2.5-flash),
          // không gọi lặp 4 lần cùng 1 model lite qua 4 key khác nhau gây chậm 20–40s!
          if (isLite) break;
        }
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
          PAIR_COOLDOWN.set(pairId, Date.now() + 60 * 1000);
          continue;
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
        } else if (msg.toLowerCase().includes("timeout")) {
          PAIR_COOLDOWN.set(pairId, Date.now() + 15 * 1000);
        } else {
          PAIR_COOLDOWN.set(pairId, Date.now() + 60 * 1000);
        }
      }
    }
    if (attempts >= MAX_ATTEMPTS || Date.now() - startedAt > MAX_TOTAL_BUDGET_MS) break;
  }

  // ── DỰ PHÒNG #2: Groq Cloud Free API (tôn trọng cloudBudgetMs) ──
  const cloudElapsed = Date.now() - startedAt;
  const cloudCap = options.cloudBudgetMs ? options.cloudBudgetMs + 6_500 : MAX_OVERALL_MS;
  if (Date.now() - overallStart < MAX_OVERALL_MS && cloudElapsed < cloudCap) {
    const remainingGroqMs = Math.max(4_500, Math.min(15_000, cloudCap - cloudElapsed));
    const groqText = await askGroqText(
      options.systemPrompt ? `${options.systemPrompt}\n\n${prompt}` : prompt,
      safeHistory,
      { temperature: options.temperature, maxOutputTokens: options.maxOutputTokens, timeoutMs: remainingGroqMs, onProvider: options.onProvider }
    );
    if (groqText && passesQualityGate(groqText, "groq")) return groqText;
  }

  // ── DỰ PHÒNG #3 (chỉ chạy ở chế độ cloud_first khi chưa gọi Local ở đầu — luôn kiểm định passesQualityGate) ──
  if (!triedLocalFirst && !options.skipLocal && Date.now() - overallStart < 45_000) {
    const ollamaText = await askOllamaChat(prompt, safeHistory, [], {
      respectConcurrencyGuard: false,
      temperature: options.temperature,
      maxOutputTokens: options.maxOutputTokens,
      systemPrompt: options.systemPrompt,
      preferredLocalModel: options.preferredLocalModel, onProvider: options.onProvider,
    });
    if (ollamaText && passesQualityGate(ollamaText, "ollama-fallback")) return ollamaText;
  }

  console.error("[askGemini] Tất cả tầng AI (Lumina Local -> Gemini -> Groq) đều thất bại", lastError?.message);
  throw lastError || new Error("Chưa cấu hình Ollama Local / GEMINI_API_KEY / GROQ_API_KEY");
}

// ═══ [V18-GĐ3 + V23] Multimodal Audio/Image helper (Gemini -> Groq Vision/Whisper -> Ollama Local Vision) ═══
export async function askGeminiMultimodal(
  prompt: string,
  inlineParts: Array<{ mimeType: string; data: string }>,
  options: { temperature?: number; maxOutputTokens?: number } = {}
): Promise<string> {
  const localOnly = /^(1|true)$/i.test(process.env.AI_LOCAL_ONLY ?? "");
  const imageParts = inlineParts.filter((p) => p.mimeType.startsWith("image/"));
  const audioParts = inlineParts.filter((p) => p.mimeType.startsWith("audio/"));

  if (localOnly) {
    if (imageParts.length > 0) {
      const ollamaVis = await askOllamaChat(prompt, [], imageParts, options);
      if (ollamaVis) return ollamaVis;
    }
    throw new Error("Chế độ AI_LOCAL_ONLY=1 đang bật nhưng chưa có Ollama Vision model phù hợp cho tác vụ Multimodal.");
  }

  const keys = getRotatedGeminiKeys();
  const models = Array.from(new Set(["gemini-flash-lite-latest", "gemini-2.5-flash-lite", ...getGeminiModels()]));
  let lastError: any = null;
  let attempts = 0;

  // ── TIER 1: Google Gemini Multimodal ──
  for (const modelName of models) {
    if ((PAIR_COOLDOWN.get(`groq-model-404|${modelName}`) || 0) > Date.now()) continue;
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
        if (msg.includes("400") && !isKeyAuthErr) {
          PAIR_COOLDOWN.set(pairId, Date.now() + 60 * 1000);
          continue;
        }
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
      const ollamaScore = await askOllamaChat(augmentedPrompt, [], [], {
        ...options,
        respectConcurrencyGuard: true,
      });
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
