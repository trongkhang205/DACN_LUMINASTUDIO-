import crypto from "crypto";
import fs from "fs";
import path from "path";
import sharp from "sharp";
import { checkPromptSafety } from "@/lib/studio/styles";
import { DetectedFaceBox } from "@/lib/studio/bubble-placer";

export type RenderQualityMode = "draft" | "fast" | "ultra";

export interface ImageGenRequest {
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  seed?: number;
  steps?: number;
  quality?: RenderQualityMode;
  sceneCategory?: string;
  enableFaceDetailer?: boolean;
  userId: string;
  prefix?: string;
  stableKey?: string;
  referenceImageUrl?: string | null;
  referenceImageUrls?: string[];
  ipAdapterScale?: number;
  /** [V36-G3] Đường dẫn ảnh khung đã vẽ (ví dụ khung Nháp) để Nâng Siêu Nét giữ nguyên bố cục qua /api/v1/refine */
  refineSourceImageUrl?: string | null;
  refineStrength?: number;
  bypassCache?: boolean;
  localRendererOnly?: boolean;
  unloadAfter?: boolean;
}

export interface ImageGenResult {
  imageUrl: string;
  localPath: string;
  provider: string;
  model: string;
  quality: RenderQualityMode;
  seed: number;
  width: number;
  height: number;
  latencyMs: number;
  faces: DetectedFaceBox[];
  facesRefined?: number;
  usedRegionalMask?: boolean;
  cached?: boolean;
  gpuTempC?: number;
}

interface WorkerHealth {
  url: string;
  available: boolean;
  gpuName?: string;
  modelName?: string;
  vramTotalMb?: number;
  hyperSdReady?: boolean;
  ipAdapterReady?: boolean;
  faceDetectorReady?: boolean;
  checkedAt: number;
}

/**
 * [V43.3] Tự động mở khóa 22 bước chuẩn DPM++ 2M SDE Karras + 2-Pass Face Detailer
 * khi người dùng chạy chế độ mặc định ("fast") trên Cloud GPU >= 16GB VRAM (vd RunPod RTX 4000 Ada 20GB).
 * - Giữ nguyên "draft" cho nhu cầu phác thảo nhanh ~8s.
 * - Giữ nguyên "fast" trên RTX 4060 8GB cục bộ để bảo vệ VRAM tuyệt đối.
 */
export function resolveEffectiveWorkerQuality(
  requested: RenderQualityMode,
  worker?: Pick<WorkerHealth, "vramTotalMb"> | null
): RenderQualityMode {
  if (requested === "fast" && typeof worker?.vramTotalMb === "number" && worker.vramTotalMb >= 16_000) {
    return "ultra";
  }
  return requested;
}

const _workerHealthMap = new Map<string, WorkerHealth>();
let _workerRoundRobin = 0;

// Prompt Hash Cache (tránh vẽ lại trùng lặp trên GPU khi cùng prompt + seed + quality)
const _promptHashCache = new Map<string, ImageGenResult>();
const MAX_PROMPT_CACHE = 120;

let _comfyCheckCache: { available: boolean; checkedAt: number } = {
  available: false,
  checkedAt: 0,
};

function getConfiguredWorkerUrls(): string[] {
  const pool = (process.env.COMIC_RENDERER_WORKERS || "").trim();
  const single = (process.env.LOCAL_COMIC_RENDERER_URL || "http://127.0.0.1:8002").trim();
  const raw = pool ? pool.split(",") : [single];
  return raw
    .map((u) => u.trim().replace(/\/+$/, "").replace("://localhost", "://127.0.0.1"))
    .filter(Boolean);
}

function sanitizeUserFolder(userId: string): string {
  const clean = (userId || "guest").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return clean || "guest";
}

function getStudioUploadDir(userId: string): { dir: string; folder: string } {
  const folder = sanitizeUserFolder(userId);
  const dir = path.join(process.cwd(), "public", "uploads", "studio", folder);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return { dir, folder };
}

function readLocalReferenceAsBase64(referenceImageUrl?: string | null): string | null {
  if (!referenceImageUrl) return null;
  const clean = referenceImageUrl.split("?")[0].trim();
  let rel = "";
  if (clean.startsWith("/api/uploads/")) rel = clean.slice("/api/uploads/".length);
  else if (clean.startsWith("/uploads/")) rel = clean.slice("/uploads/".length);
  else return null;

  const root = path.resolve(process.cwd(), "public", "uploads");
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep) || !fs.existsSync(abs)) return null;
  return fs.readFileSync(abs).toString("base64");
}

async function persistImageBuffer(
  rawBuffer: Buffer,
  userId: string,
  prefix: string,
  targetW: number,
  targetH: number,
  stableKey?: string
): Promise<{ imageUrl: string; localPath: string; width: number; height: number }> {
  const { dir, folder } = getStudioUploadDir(userId);
  const safeStable =
    stableKey && /^[a-zA-Z0-9_-]{4,120}$/.test(stableKey) ? stableKey : null;
  const fileName = safeStable
    ? `${prefix}_${safeStable}.jpg`
    : `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.jpg`;
  const absPath = path.join(dir, fileName);
  const tmpPath = `${absPath}.tmp.jpg`;

  try {
    const meta = await sharp(rawBuffer).metadata();
    const outBuf = await sharp(rawBuffer)
      .rotate()
      .jpeg({ quality: 93, mozjpeg: true })
      .toBuffer();

    fs.writeFileSync(tmpPath, outBuf);
    await sharp(tmpPath, { failOn: "warning" }).resize(1, 1).toBuffer();
    fs.renameSync(tmpPath, absPath);
    return {
      imageUrl: `/api/uploads/studio/${folder}/${fileName}`,
      localPath: absPath,
      width: meta.width || targetW,
      height: meta.height || targetH,
    };
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        /* ignore cleanup race */
      }
    }
  }
}

async function releaseOllamaVramIfNeeded(): Promise<void> {
  const ollamaBase = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(
    "://localhost",
    "://127.0.0.1"
  );
  // [V37-M33] Quét /api/ps để xả toàn bộ model Ollama đang nằm trên VRAM (không bỏ sót model khác)
  let runningModels: string[] = [];
  try {
    const psRes = await fetch(`${ollamaBase}/api/ps`, { signal: AbortSignal.timeout(1500) });
    if (psRes.ok) {
      const psJson = (await psRes.json()) as { models?: Array<{ name?: string; model?: string }> };
      runningModels = (psJson.models || [])
        .map((m) => (m.name || m.model || "").trim())
        .filter(Boolean);
    }
  } catch {
    // fallback to configured list
  }
  const modelsToUnload = Array.from(new Set(runningModels));
  const aiServiceUrl = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
    .replace("://localhost", "://127.0.0.1")
    .replace(/\/+$/, "");
  const aiHeaders: Record<string, string> = process.env.AI_SERVICE_SECRET
    ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
    : {};

  // Xoay vòng 3 chiều: xả đồng thời Ollama (cả V2 + V3) và ONNX Manga GPU (:8001) trước khi nạp Animagine XL 4.0 (:8002)!
  await Promise.all([
    ...modelsToUnload.map((m) =>
      fetch(`${ollamaBase}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: m, prompt: "", keep_alive: 0 }),
        signal: AbortSignal.timeout(4000),
      }).catch(() => {})
    ),
    fetch(`${aiServiceUrl}/api/v1/release-gpu`, {
      method: "POST",
      headers: aiHeaders,
      signal: AbortSignal.timeout(2500),
    }).catch(() => {}),
  ]);
  await new Promise((r) => setTimeout(r, 350));
}

export async function unloadLocalComicRenderer(strict = false): Promise<void> {
  const urls = getConfiguredWorkerUrls().filter((u) => u.includes("127.0.0.1"));
  (globalThis as { __luminaComicRendererWarm?: boolean }).__luminaComicRendererWarm = false;
  await Promise.all(
    urls.map((u) =>
      fetch(`${u}/api/v1/unload`, {
        method: "POST",
        signal: AbortSignal.timeout(strict ? 30000 : 2500),
      })
        .then((res) => {
          if (strict && !res.ok) throw new Error("Renderer chưa nhả GPU.");
        })
        .catch((error: unknown) => {
          const code =
            (error as { code?: string; cause?: { code?: string } })?.code ||
            (error as { cause?: { code?: string } })?.cause?.code;
          // If :8002 is offline (ECONNREFUSED), it holds 0 MB VRAM — safe to proceed with Ollama planning.
          if (code === "ECONNREFUSED") return;
          if (strict) throw error;
        })
    )
  );
}

async function probeWorker(url: string, force = false): Promise<WorkerHealth> {
  const now = Date.now();
  const cached = _workerHealthMap.get(url);
  const ttlMs = cached?.available ? 12_000 : 1_500;
  if (!force && cached && now - cached.checkedAt < ttlMs) {
    return cached;
  }
  try {
    const resp = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2500) });
    if (resp.ok) {
      const data = (await resp.json()) as {
        model_ready?: boolean;
        gpu_name?: string;
        model?: string;
        vram_total_mb?: number;
        hyper_sd_available?: boolean;
        ip_adapter_available?: boolean;
        face_detector_available?: boolean;
      };
      const entry: WorkerHealth = {
        url,
        available: data.model_ready !== false,
        gpuName: data.gpu_name,
        modelName: data.model,
        vramTotalMb: typeof data.vram_total_mb === "number" ? data.vram_total_mb : undefined,
        hyperSdReady: Boolean(data.hyper_sd_available),
        ipAdapterReady: Boolean(data.ip_adapter_available),
        faceDetectorReady: Boolean(data.face_detector_available),
        checkedAt: now,
      };
      _workerHealthMap.set(url, entry);
      return entry;
    }
  } catch {
    // Worker offline
  }
  const down: WorkerHealth = { url, available: false, checkedAt: now };
  _workerHealthMap.set(url, down);
  return down;
}

async function pickHealthyWorker(): Promise<WorkerHealth | null> {
  const urls = getConfiguredWorkerUrls();
  if (urls.length === 0) return null;
  // [V37-M33] Tận dụng TTL cache 12s thay vì ép HTTP /health lại ở mỗi khung tranh
  const statuses = await Promise.all(urls.map((u) => probeWorker(u, false)));
  const healthy = statuses.filter((s) => s.available);
  if (healthy.length === 0) return null;
  const chosen = healthy[_workerRoundRobin % healthy.length];
  _workerRoundRobin = (_workerRoundRobin + 1) % 1_000_000;
  return chosen;
}

/**
 * Tầng 1 (ƯU TIÊN #1): Multi-Worker Local/GPU Comic Renderer Pool
 * Hỗ trợ Hyper-SD 8-step (~5s) / Ultra 22-step (~14s) + IP-Adapter + Regional Mask + ONNX Anime Face Detection!
 */
const DEFAULT_NEGATIVE_PROMPT = "photorealistic, realistic, 3d render, photograph, western cartoon, text, speech bubble, watermark, weibo, username, lowres, bad anatomy, extra fingers, worst quality, low quality";

/** Best effort. Generation remains authoritative on older or unavailable workers. */
export async function preencodeComicBatchPrompts(
  items: Pick<ImageGenRequest, "prompt" | "negativePrompt" | "referenceImageUrl" | "referenceImageUrls">[]
) {
  if (!items.length || items.length > 12 || items.some(i => !checkPromptSafety(i.prompt).safe)) return;
  try {
    const worker = await pickHealthyWorker();
    if (!worker) return;
    if (
      worker.url.includes("127.0.0.1") &&
      !(globalThis as { __luminaComicRendererWarm?: boolean }).__luminaComicRendererWarm
    ) {
      await releaseOllamaVramIfNeeded();
    }
    const response = await fetch(`${worker.url}/api/v1/preencode-batch`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        need_ip_adapter: items.some(i => i.referenceImageUrl || i.referenceImageUrls?.length),
        items: items.map(i => ({
          prompt: i.prompt.trim(), negative_prompt: i.negativePrompt?.trim() || DEFAULT_NEGATIVE_PROMPT,
        })),
      }),
      signal: AbortSignal.timeout(45000),
    });
    await response.body?.cancel();
  } catch { /* A cache miss is safe. */ }
}

async function tryLocalComicRendererPool(
  prompt: string,
  negativePrompt: string,
  width: number,
  height: number,
  seed: number,
  quality: RenderQualityMode,
  refUrls: string[],
  ipAdapterScale = 0.38,
  unloadAfter = false,
  options?: { steps?: number; enableFaceDetailer?: boolean; sceneCategory?: string }
): Promise<{
  buffer: Buffer;
  model: string;
  faces: DetectedFaceBox[];
  facesRefined: number;
  gpuTempC?: number;
  usedRegionalMask: boolean;
} | { error: string; workerOnline: boolean }> {
  const worker = await pickHealthyWorker();
  if (!worker) return { error: "offline", workerOnline: false };
  const effectiveQuality = resolveEffectiveWorkerQuality(quality, worker);

  if (worker.url.includes("127.0.0.1") && !(globalThis as { __luminaComicRendererWarm?: boolean }).__luminaComicRendererWarm) {
    await releaseOllamaVramIfNeeded();
  }

  const refB64List = refUrls
    .map((u) => readLocalReferenceAsBase64(u))
    .filter((b): b is string => Boolean(b))
    .slice(0, 2);

  try {
    const resp = await fetch(`${worker.url}/api/v1/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        negative_prompt: negativePrompt,
        width,
        height,
        quality: effectiveQuality,
        seed,
        steps: options?.steps ?? null,
        scene_category: options?.sceneCategory || "character",
        enable_face_detailer: options?.enableFaceDetailer ?? true,
        reference_image_base64: refB64List.length === 1 ? refB64List[0] : null,
        reference_images_base64: refB64List.length >= 2 ? refB64List : null,
        ip_adapter_scale: ipAdapterScale,
        unload_after: unloadAfter,
      }),
      signal: AbortSignal.timeout(180_000),
    });
    if (worker.url.includes("127.0.0.1")) {
      (globalThis as { __luminaComicRendererWarm?: boolean }).__luminaComicRendererWarm = !unloadAfter;
    }
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => "");
      console.warn("[ImageGen WorkerPool] HTTP", resp.status, errBody);
      return {
        error: `Động cơ vẽ GPU (:8002) báo lỗi HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 120)}` : ""}`,
        workerOnline: true,
      };
    }
    const data = (await resp.json()) as {
      image_base64?: string;
      model?: string;
      used_ip_adapter?: boolean;
      used_regional_mask?: boolean;
      faces?: DetectedFaceBox[];
      gpu_temp_c?: number;
      faces_refined?: number;
    };
    if (data.image_base64) {
      const b64 = data.image_base64.includes(",")
        ? data.image_base64.split(",")[1]
        : data.image_base64;
      const suffix = data.used_regional_mask
        ? "+regional-ip"
        : data.used_ip_adapter
        ? "+ip-adapter"
        : "";
      const faceSuffix = (data.faces_refined || 0) > 0 ? "+facedetail" : "";
      return {
        buffer: Buffer.from(b64, "base64"),
        model: `${data.model || "animagine-xl-4.0"}${suffix}${faceSuffix}`,
        faces: Array.isArray(data.faces) ? data.faces : [],
        gpuTempC: data.gpu_temp_c,
        facesRefined: Number(data.faces_refined || 0),
        usedRegionalMask: Boolean(data.used_regional_mask),
      };
    }
    return { error: "Động cơ vẽ GPU trả về dữ liệu ảnh rỗng.", workerOnline: true };
  } catch (err) {
    const msg = (err as Error)?.message || String(err);
    console.warn("[ImageGen WorkerPool] failed:", msg);
    const isTimeout = /timeout|aborted/i.test(msg);
    return {
      error: isTimeout
        ? "GPU xử lý khung tranh quá thời gian chờ (hãy thử chế độ Nhanh ~7s hoặc bấm Vẽ lại riêng khung này)."
        : `Lỗi kết nối động cơ vẽ GPU (:8002): ${msg.slice(0, 120)}`,
      workerOnline: true,
    };
  }
}

/**
 * [V36-G3] Nâng Siêu Nét khung tranh giữ nguyên bố cục qua :8002/api/v1/refine (0 MB VRAM trọng số mới)
 */
async function tryLocalComicRendererRefine(
  sourceImageUrl: string,
  prompt: string,
  negativePrompt: string,
  width: number,
  height: number,
  seed: number,
  refUrls: string[],
  ipAdapterScale = 0.32,
  unloadAfter = false,
  options?: { strength?: number; steps?: number; enableFaceDetailer?: boolean; sceneCategory?: string }
): Promise<{
  buffer: Buffer;
  model: string;
  faces: DetectedFaceBox[];
  facesRefined: number;
  usedRegionalMask: boolean;
} | { error: string; workerOnline: boolean }> {
  const worker = await pickHealthyWorker();
  if (!worker) return { error: "offline", workerOnline: false };

  const sourceB64 = readLocalReferenceAsBase64(sourceImageUrl);
  if (!sourceB64) {
    return { error: "Không tìm thấy ảnh nguồn cần nâng nét trên máy chủ.", workerOnline: true };
  }

  if (worker.url.includes("127.0.0.1") && !(globalThis as { __luminaComicRendererWarm?: boolean }).__luminaComicRendererWarm) {
    await releaseOllamaVramIfNeeded();
  }

  const refB64List = refUrls
    .map((u) => readLocalReferenceAsBase64(u))
    .filter((b): b is string => Boolean(b))
    .slice(0, 2);

  try {
    const resp = await fetch(`${worker.url}/api/v1/refine`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source_image_base64: sourceB64,
        prompt,
        negative_prompt: negativePrompt,
        width,
        height,
        strength: options?.strength ?? 0.36,
        steps: options?.steps ?? 10,
        seed,
        scene_category: options?.sceneCategory || "character",
        enable_face_detailer: options?.enableFaceDetailer ?? true,
        reference_image_base64: refB64List.length === 1 ? refB64List[0] : null,
        reference_images_base64: refB64List.length >= 2 ? refB64List : null,
        ip_adapter_scale: ipAdapterScale,
        unload_after: unloadAfter,
      }),
      signal: AbortSignal.timeout(180_000),
    });
    if (worker.url.includes("127.0.0.1")) {
      (globalThis as { __luminaComicRendererWarm?: boolean }).__luminaComicRendererWarm = !unloadAfter;
    }
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => "");
      return {
        error: `Động cơ nâng nét GPU (:8002) báo lỗi HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 120)}` : ""}`,
        workerOnline: true,
      };
    }
    const data = (await resp.json()) as {
      image_base64?: string;
      model?: string;
      used_ip_adapter?: boolean;
      used_regional_mask?: boolean;
      faces?: DetectedFaceBox[];
      faces_refined?: number;
    };
    if (data.image_base64) {
      const b64 = data.image_base64.includes(",")
        ? data.image_base64.split(",")[1]
        : data.image_base64;
      const suffix = data.used_regional_mask
        ? "+regional-ip"
        : data.used_ip_adapter
        ? "+ip-adapter"
        : "";
      const faceSuffix = (data.faces_refined || 0) > 0 ? "+facedetail" : "";
      return {
        buffer: Buffer.from(b64, "base64"),
        model: `${data.model || "animagine-xl-4.0-refine"}${suffix}${faceSuffix}`,
        faces: Array.isArray(data.faces) ? data.faces : [],
        facesRefined: Number(data.faces_refined || 0),
        usedRegionalMask: Boolean(data.used_regional_mask),
      };
    }
    return { error: "Động cơ nâng nét GPU trả về dữ liệu ảnh rỗng.", workerOnline: true };
  } catch (err) {
    const msg = (err as Error)?.message || String(err);
    return {
      error: `Lỗi kết nối động cơ nâng nét GPU (:8002): ${msg.slice(0, 120)}`,
      workerOnline: true,
    };
  }
}

async function isComfyUiAvailable(): Promise<string | null> {
  const baseUrl = (process.env.COMFYUI_BASE_URL || "").trim().replace(/\/+$/, "");
  if (!baseUrl) return null;
  const now = Date.now();
  if (now - _comfyCheckCache.checkedAt < 15_000) {
    return _comfyCheckCache.available ? baseUrl : null;
  }
  try {
    const resp = await fetch(`${baseUrl}/system_stats`, { signal: AbortSignal.timeout(2000) });
    _comfyCheckCache = { available: resp.ok, checkedAt: now };
    return resp.ok ? baseUrl : null;
  } catch {
    _comfyCheckCache = { available: false, checkedAt: now };
    return null;
  }
}

async function tryCloudflareFlux(
  prompt: string,
  width: number,
  height: number,
  seed: number
): Promise<{ buffer: Buffer; model: string } | null> {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
  if (!accountId || !apiToken) return null;

  const model = "@cf/black-forest-labs/flux-1-schnell";
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: prompt.slice(0, 500), num_steps: 4, width, height, seed }),
        signal: AbortSignal.timeout(35_000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: { image?: string } };
    if (data?.result?.image) {
      return { buffer: Buffer.from(data.result.image, "base64"), model };
    }
  } catch {
    // Fallback
  }
  return null;
}

async function tryGeminiImage(
  prompt: string,
  refUrls: string[]
): Promise<{ buffer: Buffer; model: string } | null> {
  const rawKeys = [process.env.GEMINI_API_KEY || "", process.env.GEMINI_API_KEYS || ""]
    .join(",")
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k.startsWith("AIza"));

  if (rawKeys.length === 0) return null;

  const parts: any[] = [];
  for (const u of refUrls.slice(0, 2)) {
    const refB64 = readLocalReferenceAsBase64(u);
    if (refB64) parts.push({ inlineData: { mimeType: "image/jpeg", data: refB64 } });
  }
  parts.push({ text: prompt });

  for (const key of rawKeys) {
    for (const model of ["gemini-2.5-flash-image", "gemini-3.1-flash-image"]) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts }],
              generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
            }),
            signal: AbortSignal.timeout(35_000),
          }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as any;
        const imgPart = (data?.candidates?.[0]?.content?.parts || []).find((p: any) => p?.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          return { buffer: Buffer.from(imgPart.inlineData.data, "base64"), model };
        }
      } catch {
        // Fallback
      }
    }
  }
  return null;
}

export async function generateStudioImage(req: ImageGenRequest): Promise<ImageGenResult> {
  const startedAt = Date.now();
  const safety = checkPromptSafety(req.prompt);
  if (!safety.safe) {
    throw new Error(safety.reason || "Prompt không hợp lệ.");
  }

  const width = Math.max(512, Math.min(1152, Math.round((req.width || 768) / 64) * 64));
  const height = Math.max(512, Math.min(1152, Math.round((req.height || 1024) / 64) * 64));
  if (width * height < 520_000) throw new Error("SDXL cần tối thiểu 0,52 MP mỗi khung.");
  const quality: RenderQualityMode =
    req.quality === "ultra" ? "ultra" : req.quality === "draft" ? "draft" : "fast";
  const seed = req.seed ?? Math.floor(Math.random() * 2_000_000_000);
  const cleanPrompt = req.prompt.trim();
  const negPrompt =
    req.negativePrompt?.trim() ||
    DEFAULT_NEGATIVE_PROMPT;

  const refUrls = [
    ...(req.referenceImageUrls || []),
    ...(req.referenceImageUrl ? [req.referenceImageUrl] : []),
  ].filter(Boolean);

  // [V36-G3] Nhánh Nâng Siêu Nét giữ nguyên bố cục (/api/v1/refine)
  if (req.refineSourceImageUrl) {
    const refineRes = await tryLocalComicRendererRefine(
      req.refineSourceImageUrl,
      cleanPrompt,
      negPrompt,
      width,
      height,
      seed,
      refUrls,
      Math.min(0.42, req.ipAdapterScale ?? 0.32),
      Boolean(req.unloadAfter),
      {
        strength: req.refineStrength ?? 0.38,
        steps: req.steps ?? 20,
        enableFaceDetailer: req.enableFaceDetailer,
        sceneCategory: req.sceneCategory,
      }
    );
    if (refineRes && "buffer" in refineRes) {
      const saved = await persistImageBuffer(
        refineRes.buffer,
        req.userId,
        `${req.prefix || "img"}_refined`,
        width,
        height,
        req.stableKey
      );
      return {
        imageUrl: saved.imageUrl,
        localPath: saved.localPath,
        provider: "local-rtx4060-refine",
        model: refineRes.model,
        quality: "ultra",
        seed,
        width: saved.width,
        height: saved.height,
        latencyMs: Date.now() - startedAt,
        faces: refineRes.faces,
        facesRefined: refineRes.facesRefined,
        usedRegionalMask: refineRes.usedRegionalMask,
      };
    }
    throw new Error(
      refineRes && "error" in refineRes
        ? refineRes.error
        : "Động cơ nâng nét GPU (:8002) chưa sẵn sàng."
    );
  }

  // Kiểm tra Prompt Hash Cache khi có seed cố định (đưa đủ steps/ipScale/faceDetailer/sceneCategory vào khóa!)
  const cacheKey =
    req.seed !== undefined && !req.bypassCache
      ? crypto
          .createHash("sha256")
          .update(
            `${cleanPrompt}|${negPrompt}|${width}x${height}|${quality}|${seed}|${req.steps ?? ""}|${req.ipAdapterScale ?? ""}|${req.enableFaceDetailer ?? true}|${req.sceneCategory ?? ""}|${refUrls.join(",")}`
          )
          .digest("hex")
      : null;

  if (cacheKey) {
    const hit = _promptHashCache.get(cacheKey);
    if (hit && fs.existsSync(hit.localPath)) {
      return { ...hit, latencyMs: Date.now() - startedAt, cached: true };
    }
  }

  // Tier 1: Local / Multi-Worker GPU Comic Renderer Pool (RTX 4060 Animagine XL 4.0 + Hyper-SD + IP-Adapter + ONNX Face Detailer)
  const localRes = await tryLocalComicRendererPool(
    cleanPrompt,
    negPrompt,
    width,
    height,
    seed,
    quality,
    refUrls,
    req.ipAdapterScale ?? 0.38,
    Boolean(req.unloadAfter),
    {
      steps: req.steps,
      enableFaceDetailer: req.enableFaceDetailer,
      sceneCategory: req.sceneCategory,
    }
  );

  if (localRes && "buffer" in localRes) {
    const saved = await persistImageBuffer(
      localRes.buffer,
      req.userId,
      req.prefix || "img",
      width,
      height,
      req.stableKey
    );
    const out: ImageGenResult = {
      imageUrl: saved.imageUrl,
      localPath: saved.localPath,
      provider: "local-rtx4060",
      model: localRes.model,
      quality,
      seed,
      width: saved.width,
      height: saved.height,
      latencyMs: Date.now() - startedAt,
      gpuTempC: localRes.gpuTempC,
      faces: localRes.faces,
      facesRefined: localRes.facesRefined,
      usedRegionalMask: localRes.usedRegionalMask,
    };
    if (cacheKey) {
      if (_promptHashCache.size >= MAX_PROMPT_CACHE) {
        const oldest = _promptHashCache.keys().next().value;
        if (oldest) _promptHashCache.delete(oldest);
      }
      _promptHashCache.set(cacheKey, out);
    }
    return out;
  }

  if (req.localRendererOnly) throw new Error(localRes.error);
  // Tier 2 & 3 Cloud Fallbacks (Cloudflare Flux -> Gemini Image)
  const fallbacks: Array<{ name: string; run: () => Promise<{ buffer: Buffer; model: string } | null> }> = [
    { name: "cloudflare-flux", run: () => tryCloudflareFlux(cleanPrompt, width, height, seed) },
    { name: "gemini-image", run: () => tryGeminiImage(cleanPrompt, refUrls) },
  ];

  for (const fb of fallbacks) {
    const res = await fb.run();
    if (res) {
      const saved = await persistImageBuffer(res.buffer, req.userId, req.prefix || "img", width, height, req.stableKey);
      return {
        imageUrl: saved.imageUrl,
        localPath: saved.localPath,
        provider: fb.name,
        model: res.model,
        quality,
        seed,
        width: saved.width,
        height: saved.height,
        latencyMs: Date.now() - startedAt,
        faces: [],
      };
    }
  }

  if (localRes && "workerOnline" in localRes && localRes.workerOnline) {
    throw new Error(localRes.error);
  }

  throw new Error(
    "Động cơ vẽ Local RTX 4060 (:8002) chưa bật! Hãy chạy start_production.bat ở thư mục gốc để bật đủ cả Web, AI Service và Animagine XL 4.0."
  );
}

export async function getImageGenCapabilities(): Promise<{
  localComicRenderer: boolean;
  localGpuName?: string;
  localModelName?: string;
  hyperSdReady?: boolean;
  ipAdapterReady?: boolean;
  faceDetectorReady?: boolean;
  healthyWorkerCount: number;
  comfyuiLocal: boolean;
  cloudflareFlux: boolean;
  geminiConfigured: boolean;
  pollinationsReady: boolean;
}> {
  const urls = getConfiguredWorkerUrls();
  const [statuses, comfy] = await Promise.all([
    Promise.all(urls.map((u) => probeWorker(u, true))),
    isComfyUiAvailable(),
  ]);
  const healthy = statuses.filter((s) => s.available);
  const primary = healthy[0];

  return {
    localComicRenderer: healthy.length > 0,
    localGpuName: primary?.gpuName,
    localModelName: primary?.modelName,
    hyperSdReady: primary?.hyperSdReady,
    ipAdapterReady: primary?.ipAdapterReady,
    faceDetectorReady: primary?.faceDetectorReady,
    healthyWorkerCount: healthy.length,
    comfyuiLocal: Boolean(comfy),
    cloudflareFlux: Boolean(
      (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim() &&
        (process.env.CLOUDFLARE_API_TOKEN || "").trim()
    ),
    geminiConfigured: Boolean((process.env.GEMINI_API_KEY || "").trim()),
    pollinationsReady: false,
  };
}
