import { prisma } from "@/lib/prisma";
import { isSafeExternalUrl, resolveSafePublicUploadPath } from "@/lib/url-security";
import { getInFlightPage, registerInFlightPage, type InFlightPageResult } from "@/lib/manga-inflight";
import { recordChapterCachePages } from "@/lib/manga-chapter-cache";
import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";

export interface BatchPageInput {
  pageIdx: number;
  imageUrl: string;
}

export interface BatchPageOutput {
  pageIdx: number;
  finalUrl: string | null;
  inpaintedUrl: string | null;
  bubbles: any[];
  skippedReason?: string | null;
  cacheHit?: string;
}

export interface PreloadedImageBuffer {
  buffer: Buffer;
  mime: string;
}

export interface MangaScanBatchParams {
  pages: BatchPageInput[];
  sourceLang?: string;
  targetLang?: string;
  storyId?: string;
  chapterId?: string;
  qualityMode?: string;
  forceRefresh?: boolean;
  prevContext?: string;
  textStyle?: any;
  signal?: AbortSignal;
  // [V21-PreTranslateTurbo] Cache buffer ảnh trong RAM theo chương để 9 ngôn ngữ sau tái dùng 0ms, 0 tải lại CDN
  preloadedBuffers?: Map<string, PreloadedImageBuffer>;
}

// Ghi nhớ Referer đã tải thành công theo từng domain CDN để 31 ảnh không mất công thử lặp Referer 403!
const domainRefererCache = new Map<string, string>();

async function loadImageBufferFast(
  imageUrl: string,
  storySourceUrl?: string | null
): Promise<{ buffer: Buffer; mime: string } | null> {
  try {
    if (imageUrl.startsWith("/uploads/") || imageUrl.startsWith("/api/uploads/")) {
      const localPath = resolveSafePublicUploadPath(imageUrl);
      if (localPath && fs.existsSync(localPath)) {
        const buffer = fs.readFileSync(localPath);
        const ext = path.extname(localPath).toLowerCase();
        const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
        return { buffer, mime };
      }
      return null;
    }
    if (imageUrl.startsWith("/demo/")) {
      const demoRoot = path.resolve(process.cwd(), "public", "demo");
      const rel = imageUrl.slice("/demo/".length).replace(/^\/+/, "");
      const localPath = path.resolve(demoRoot, rel);
      if (localPath.startsWith(demoRoot + path.sep) && fs.existsSync(localPath)) {
        const buffer = fs.readFileSync(localPath);
        const ext = path.extname(localPath).toLowerCase();
        const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
        return { buffer, mime };
      }
      return null;
    }
    if (imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) {
      const check = await isSafeExternalUrl(imageUrl);
      if (!check.safe) return null;
      let imgHost = "";
      try {
        imgHost = new URL(imageUrl).host;
      } catch {}
      const referers: string[] = [];
      const cachedRef = imgHost ? domainRefererCache.get(imgHost) : undefined;
      if (cachedRef) referers.push(cachedRef);
      if (storySourceUrl) {
        try {
          referers.push(new URL(storySourceUrl).origin + "/");
        } catch {}
      }
      try {
        referers.push(new URL(imageUrl).origin + "/");
      } catch {}
      referers.push("https://truyenqq.com.vn/", "https://truyenqqviet.com/", "https://www.nettruyen.com/");
      const uniqueReferers = Array.from(new Set(referers));

      for (const ref of uniqueReferers) {
        try {
          const res = await axios.get(imageUrl, {
            responseType: "arraybuffer",
            timeout: 8000,
            maxContentLength: 15 * 1024 * 1024,
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
              Referer: ref,
              Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            },
          });
          if (res.status === 200 && res.data) {
            if (imgHost) domainRefererCache.set(imgHost, ref);
            return {
              buffer: Buffer.from(res.data),
              mime: (res.headers["content-type"] as string) || "image/jpeg",
            };
          }
        } catch {}
      }
    }
  } catch {}
  return null;
}

async function saveBase64ToFileAsync(dataUrl: string | undefined, absPath: string): Promise<boolean> {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return false;
  const base64 = dataUrl.split(",")[1];
  if (!base64) return false;
  await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
  await fs.promises.writeFile(absPath, Buffer.from(base64, "base64"));
  return true;
}

function saveBase64ToFile(dataUrl: string | undefined, absPath: string): boolean {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return false;
  const base64 = dataUrl.split(",")[1];
  if (!base64) return false;
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, Buffer.from(base64, "base64"));
  return true;
}

async function fetchAiWithRetry(
  url: string,
  makeInit: () => RequestInit,
  maxRetries = 2,
  delayMs = 2000
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await fetch(url, makeInit());
      if ((resp.status === 502 || resp.status === 503) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return resp;
    } catch (err: any) {
      lastErr = err;
      const code = err?.cause?.code || err?.code || "";
      const isTransient =
        code === "ECONNREFUSED" ||
        code === "ECONNRESET" ||
        String(err?.message || "").toLowerCase().includes("fetch failed");
      if (!isTransient || attempt >= maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

// ═══ [V18-GĐ4] Hỗ trợ chuẩn PNG + JPEG + WebP (VP8 / VP8L / VP8X) để tính tọa độ % bóng thoại chuẩn xác 100% ═══
function getImageDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
      }
      const len = buf.readUInt16BE(offset + 2);
      if (len < 2) break;
      offset += 2 + len;
    }
  }
  // WebP RIFF....WEBP
  if (
    buf.length >= 30 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8X" && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      if (w > 0 && h > 0) return { width: w, height: h };
    } else if (chunk === "VP8 " && buf.length >= 30) {
      const w = buf.readUInt16LE(26) & 0x3fff;
      const h = buf.readUInt16LE(28) & 0x3fff;
      if (w > 0 && h > 0) return { width: w, height: h };
    } else if (chunk === "VP8L" && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      if (w > 0 && h > 0) return { width: w, height: h };
    }
  }
  return { width: 800, height: 1200 };
}

function withFileVersion(publicUrl: string, absPath: string): string {
  // [V18-Fix2] Gắn ?v=<mtimeMs> để trình duyệt không bao giờ giữ nhầm ảnh cũ từ cache immutable
  try {
    const st = fs.statSync(absPath);
    return `${publicUrl.split("?")[0]}?v=${Math.floor(st.mtimeMs)}`;
  } catch {
    return `${publicUrl.split("?")[0]}?v=${Date.now()}`;
  }
}

function isPoisonedEllipsisBubbles(bubbles: any[], field: "translatedText" | "originalText" = "translatedText"): boolean {
  // [V18-Fix] Tự động phát hiện & loại bỏ cache bị nhiễm toàn dấu "..." của bản cũ (ảnh cuộn dài) để ép dịch lại sạch!
  if (!Array.isArray(bubbles) || bubbles.length < 4) return false;
  let nonEmpty = 0;
  let ellipsis = 0;
  for (const b of bubbles) {
    const val = String(b?.[field] || "").trim();
    if (!val) continue;
    nonEmpty++;
    if (/^[\.\u2026\u30fb\-\s]+$/.test(val)) ellipsis++;
  }
  return ellipsis >= 4 && ellipsis / Math.max(1, nonEmpty) >= 0.45;
}

function toPercentBubbles(rawBubbles: any[], imgW: number, imgH: number) {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  return (rawBubbles || []).map((b: any, idx: number) => {
    const px = Number(b.x) || 0;
    const py = Number(b.y) || 0;
    const pw = Number(b.width) || 0;
    const ph = Number(b.height) || 0;
    return {
      id: b.id || `bubble_${idx + 1}`,
      readingOrder: b.readingOrder || idx + 1,
      x: Number(((px / safeW) * 100).toFixed(2)),
      y: Number(((py / safeH) * 100).toFixed(2)),
      width: Number(((pw / safeW) * 100).toFixed(2)),
      height: Number(((ph / safeH) * 100).toFixed(2)),
      originalText: b.originalText || "",
      translatedText: b.translatedText || b.originalText || "",
      confidence: b.confidence || 0.9,
      bgColor: b.bgColor || [255, 255, 255],
      inBubble: b.inBubble !== false,
      fontSize: b.fontSize || 16,
      provider: b.provider || "v12-batch",
    };
  });
}

export async function executeMangaScanBatch(params: MangaScanBatchParams): Promise<{
  elapsedMs: number;
  results: BatchPageOutput[];
  cdnCacheReused: number;
}> {
  const tStart = Date.now();
  const {
    pages,
    sourceLang = "auto",
    targetLang = "vi",
    storyId,
    chapterId,
    qualityMode = "fast",
    forceRefresh = false,
    prevContext = "",
    textStyle = null,
    signal,
    preloadedBuffers,
  } = params;

  if (!Array.isArray(pages) || pages.length === 0 || pages.length > 6) {
    throw new Error("Batch hợp lệ từ 1 đến 6 trang");
  }

  const normalizedTextStyle =
    textStyle && typeof textStyle === "object"
        ? {
            textColor:
              typeof textStyle.textColor === "string" && /^#[0-9a-fA-F]{3,6}$/.test(textStyle.textColor.trim())
                ? textStyle.textColor.trim()
                : undefined,
            fontScale:
              typeof textStyle.fontScale === "number" && Number.isFinite(textStyle.fontScale)
                ? Math.max(0.75, Math.min(1.35, Number(textStyle.fontScale.toFixed(2))))
                : 1,
            strokeEnabled: textStyle.strokeEnabled !== false,
          }
        : null;
    const isCustomStyle = Boolean(
      normalizedTextStyle &&
        (normalizedTextStyle.textColor ||
          normalizedTextStyle.fontScale !== 1 ||
          normalizedTextStyle.strokeEnabled === false)
    );
    const styleSuffix = isCustomStyle
      ? "_" +
        crypto
          .createHash("sha256")
          .update(JSON.stringify(normalizedTextStyle))
          .digest("hex")
          .slice(0, 8)
      : "";

    const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8001";
    const aiHeaders: Record<string, string> = process.env.AI_SERVICE_SECRET
      ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
      : {};

    let glossary: any[] = [];
    let storySourceUrl: string | null = null;
    if (storyId) {
      try {
        const [g, st] = await Promise.all([
          prisma.storyGlossary.findMany({ where: { storyId } }),
          prisma.story.findUnique({ where: { id: storyId }, select: { sourceUrl: true } }),
        ]);
        glossary = g;
        storySourceUrl = st?.sourceUrl || null;
      } catch {}
    }

    // 1. Tải song song toàn bộ ảnh CDN trong lô cùng lúc (hoặc tái dùng từ preloadedBuffers trong 0ms!)
    let cdnCacheReused = 0;
    const loaded = await Promise.all(
      (pages as BatchPageInput[]).map(async (p) => {
        const cachedBuf = preloadedBuffers?.get(p.imageUrl);
        if (cachedBuf) {
          cdnCacheReused++;
          return { ...p, imgData: cachedBuf };
        }
        const imgData = await loadImageBufferFast(p.imageUrl, storySourceUrl);
        if (imgData && preloadedBuffers) {
          preloadedBuffers.set(p.imageUrl, imgData);
        }
        return { ...p, imgData };
      })
    );

    const safeLang = String(targetLang).replace(/[^a-zA-Z0-9_-]/g, "");
    const resultsMap = new Map<number, BatchPageOutput>();
    const needTier1Translate: Array<{
      pageIdx: number;
      imgW: number;
      imgH: number;
      rawBubbles: any[];
      pageCacheDir: string;
      inpaintedAbsPath: string;
      inpaintedPublicUrl: string;
      langJsonPath: string;
      finalAbsPath: string;
      finalPublicUrl: string;
    }> = [];
    const needFullAi: Array<{
      pageIdx: number;
      lockKey: string;
      buffer: Buffer;
      mime: string;
      imgW: number;
      imgH: number;
      pageCacheDir: string;
      analysisJsonPath: string;
      inpaintedAbsPath: string;
      inpaintedPublicUrl: string;
      langJsonPath: string;
      finalAbsPath: string;
      finalPublicUrl: string;
    }> = [];

    // 2. Phân loại Cache Tầng 2 (tức thì <15ms) / Tầng 1 (đổi ngôn ngữ gộp text) / Cần AI Contact-Sheet
    for (const item of loaded) {
      if (!item.imgData) {
        resultsMap.set(item.pageIdx, {
          pageIdx: item.pageIdx,
          finalUrl: null,
          inpaintedUrl: null,
          bubbles: [],
        });
        continue;
      }

      const imgHash = "v16_" + crypto.createHash("sha256").update(item.imgData.buffer).digest("hex").slice(0, 20);
      const pageCacheDir = path.join(process.cwd(), "public", "uploads", "manga", "cache", imgHash);
      const analysisJsonPath = path.join(pageCacheDir, "analysis.json");
      const inpaintedAbsPath = path.join(pageCacheDir, "inpainted.jpg");
      const inpaintedPublicUrl = `/api/uploads/manga/cache/${imgHash}/inpainted.jpg`;
      const langJsonPath = path.join(pageCacheDir, `lang_${safeLang}${styleSuffix}.json`);
      const finalAbsPath = path.join(pageCacheDir, `final_${safeLang}${styleSuffix}.jpg`);
      const finalPublicUrl = `/api/uploads/manga/cache/${imgHash}/final_${safeLang}${styleSuffix}.jpg`;

      // Tầng Cache 2: Đã có đúng ngôn ngữ + style (hoặc trang Credit/Promo đã xác minh) -> trả tức thì!
      if (!forceRefresh && fs.existsSync(langJsonPath) && fs.existsSync(finalAbsPath)) {
        try {
          const cached = JSON.parse(fs.readFileSync(langJsonPath, "utf-8"));
          const poisoned = Array.isArray(cached.bubbles) && isPoisonedEllipsisBubbles(cached.bubbles, "translatedText");
          if (!poisoned && ((Array.isArray(cached.bubbles) && cached.bubbles.length > 0) || cached.skippedReason)) {
            resultsMap.set(item.pageIdx, {
              pageIdx: item.pageIdx,
              finalUrl: withFileVersion(finalPublicUrl, finalAbsPath),
              inpaintedUrl: fs.existsSync(inpaintedAbsPath) ? withFileVersion(inpaintedPublicUrl, inpaintedAbsPath) : null,
              bubbles: cached.bubbles || [],
              skippedReason: cached.skippedReason || null,
              cacheHit: "FULL",
            });
            continue;
          }
        } catch {}
      }

      // Tầng Cache 1: Đã có ảnh xóa chữ + text gốc -> gom vào 1 lượt dịch text (đổi ngôn ngữ siêu tốc!)
      if (!forceRefresh && fs.existsSync(analysisJsonPath) && fs.existsSync(inpaintedAbsPath)) {
        try {
          const analysis = JSON.parse(fs.readFileSync(analysisJsonPath, "utf-8"));
          if (
            Array.isArray(analysis.rawBubbles) &&
            analysis.rawBubbles.length > 0 &&
            !isPoisonedEllipsisBubbles(analysis.rawBubbles, "originalText") &&
            analysis.rawBubbles.every((b: any) => Boolean((b.originalText || "").trim()))
          ) {
            needTier1Translate.push({
              pageIdx: item.pageIdx,
              imgW: analysis.imgW || 800,
              imgH: analysis.imgH || 1200,
              rawBubbles: analysis.rawBubbles,
              pageCacheDir,
              inpaintedAbsPath,
              inpaintedPublicUrl,
              langJsonPath,
              finalAbsPath,
              finalPublicUrl,
            });
            continue;
          }
        } catch {}
      }

      const dims = getImageDimensions(item.imgData.buffer);
      needFullAi.push({
        pageIdx: item.pageIdx,
        lockKey: `${imgHash}:${safeLang}${styleSuffix}`,
        buffer: item.imgData.buffer,
        mime: item.imgData.mime,
        imgW: dims.width,
        imgH: dims.height,
        pageCacheDir,
        analysisJsonPath,
        inpaintedAbsPath,
        inpaintedPublicUrl,
        langJsonPath,
        finalAbsPath,
        finalPublicUrl,
      });
    }

    // 3A. Xử lý các trang Tầng Cache 1 bằng 1 lượt /api/v1/translate-batch + typeset song song!
    if (needTier1Translate.length > 0) {
      try {
        const tbResp = await fetchAiWithRetry(
          `${aiServiceUrl}/api/v1/translate-batch`,
          () => ({
            method: "POST",
            headers: { "Content-Type": "application/json", ...aiHeaders },
            body: JSON.stringify({
              pages_bubbles: needTier1Translate.map((p) => p.rawBubbles),
              source_lang: sourceLang,
              target_lang: targetLang,
              glossary: glossary.length > 0 ? glossary : undefined,
            }),
            signal: AbortSignal.timeout(45000),
          }),
          2,
          2000
        );
        if (tbResp.ok) {
          const tbData = await tbResp.json();
          const translatedPages: any[][] = tbData.pages_bubbles || [];
          await Promise.all(
            needTier1Translate.map(async (p, idx) => {
              const trBubbles = translatedPages[idx] || p.rawBubbles;
              const inpaintedBuf = fs.readFileSync(p.inpaintedAbsPath);
              const tsForm = new FormData();
              tsForm.append("file", new Blob([new Uint8Array(inpaintedBuf)], { type: "image/jpeg" }), "inpainted.jpg");
              tsForm.append("bubbles_json", JSON.stringify(trBubbles));
              tsForm.append("target_lang", targetLang);
              if (isCustomStyle && normalizedTextStyle) {
                tsForm.append("text_style_json", JSON.stringify(normalizedTextStyle));
              }
              const tsResp = await fetch(`${aiServiceUrl}/api/v1/typeset`, {
                method: "POST",
                headers: aiHeaders,
                body: tsForm,
                signal: AbortSignal.timeout(25000),
              });
              if (tsResp.ok) {
                const tsData = await tsResp.json();
                saveBase64ToFile(tsData.final_image_base64, p.finalAbsPath);
                const rendered = Array.isArray(tsData.bubbles) ? tsData.bubbles : trBubbles;
                const normalized = toPercentBubbles(rendered, p.imgW, p.imgH);
                try {
                  fs.writeFileSync(
                    p.langJsonPath,
                    JSON.stringify({ bubbles: normalized, rawTranslated: rendered, targetLang }),
                    "utf-8"
                  );
                } catch {}
                resultsMap.set(p.pageIdx, {
                  pageIdx: p.pageIdx,
                  finalUrl: p.finalPublicUrl,
                  inpaintedUrl: p.inpaintedPublicUrl,
                  bubbles: normalized,
                  cacheHit: "BATCH_TEXT_REUSE",
                });
              }
            })
          );
        }
      } catch (e) {
        console.warn("[scan-batch] Tier-1 batch translate failed:", e);
      }
    }

    // 3B. Xử lý các trang mới tinh bằng 1 lượt Contact-Sheet Batch (/api/v1/pipeline/process-batch)
    //     + In-Flight Deduplication: nhiều người dùng cùng bấm dịch 1 chap mới -> chỉ chạy AI đúng 1 lần!
    if (needFullAi.length > 0) {
      type FullAiItem = (typeof needFullAi)[number];
      const waitingInFlight: Array<{ page: FullAiItem; promise: Promise<InFlightPageResult | null> }> = [];
      const ownedFullAi: Array<{ page: FullAiItem; handle: { finish: (res: InFlightPageResult | null) => void } | null }> = [];

      for (const p of needFullAi) {
        if (!forceRefresh) {
          const existing = getInFlightPage(p.lockKey);
          if (existing) {
            waitingInFlight.push({ page: p, promise: existing });
            continue;
          }
          ownedFullAi.push({ page: p, handle: registerInFlightPage(p.lockKey) });
        } else {
          ownedFullAi.push({ page: p, handle: null });
        }
      }

      const waitPromise = Promise.all(
        waitingInFlight.map(async ({ page, promise }) => {
          const shared = await promise;
          if (shared && shared.finalUrl) {
            resultsMap.set(page.pageIdx, {
              pageIdx: page.pageIdx,
              finalUrl: shared.finalUrl,
              inpaintedUrl: shared.inpaintedUrl,
              bubbles: shared.bubbles || [],
              skippedReason: shared.skippedReason || null,
              cacheHit: "INFLIGHT_SHARED",
            });
          }
        })
      );

      const ownedPromise = (async () => {
        if (ownedFullAi.length === 0 || signal?.aborted) return;
        try {
          const buildBatchForm = () => {
            const form = new FormData();
            ownedFullAi.forEach(({ page: p }, idx) => {
              const ext = p.mime.includes("png") ? "png" : p.mime.includes("webp") ? "webp" : "jpg";
              form.append("files", new Blob([new Uint8Array(p.buffer)], { type: p.mime }), `page_${idx}.${ext}`);
            });
            form.append("source_lang", sourceLang);
            form.append("target_lang", targetLang);
            form.append("mode", sourceLang === "ko" ? "webtoon" : "manga");
            form.append("quality_mode", qualityMode);
            if (glossary.length > 0) {
              form.append("glossary_json", JSON.stringify(glossary));
            }
            if (prevContext && typeof prevContext === "string" && prevContext.trim()) {
              form.append("prev_context", prevContext.trim().slice(0, 600));
            }
            if (isCustomStyle && normalizedTextStyle) {
              form.append("text_style_json", JSON.stringify(normalizedTextStyle));
            }
            return form;
          };

          const aiResp = await fetchAiWithRetry(
            `${aiServiceUrl}/api/v1/pipeline/process-batch`,
            () => ({
              method: "POST",
              headers: aiHeaders,
              body: buildBatchForm(),
              signal: signal
                ? AbortSignal.any([signal, AbortSignal.timeout(95000)])
                : AbortSignal.timeout(95000),
            }),
            2,
            2000
          );

          if (aiResp.ok) {
            const aiData = await aiResp.json();
            const aiPages: any[] = aiData.pages || [];

            await Promise.all(
              ownedFullAi.map(async ({ page: p, handle }, idx) => {
                const resPage = aiPages[idx];
                if (!resPage || resPage.status !== "SUCCESS") {
                  resultsMap.set(p.pageIdx, {
                    pageIdx: p.pageIdx,
                    finalUrl: null,
                    inpaintedUrl: null,
                    bubbles: [],
                  });
                  handle?.finish(null);
                  return;
                }

                const [hasInpainted, hasFinal] = await Promise.all([
                  saveBase64ToFileAsync(resPage.inpainted_image_base64, p.inpaintedAbsPath),
                  saveBase64ToFileAsync(resPage.final_image_base64, p.finalAbsPath),
                ]);
                const rawBubbles = resPage.bubbles || [];
                const normalizedBubbles = toPercentBubbles(rawBubbles, p.imgW, p.imgH);
                const skippedReason: string | null = resPage.skipped_reason || null;

                if (normalizedBubbles.length > 0 || (skippedReason && hasFinal)) {
                  try {
                    await fs.promises.mkdir(p.pageCacheDir, { recursive: true });
                    const jsonWrites: Promise<void>[] = [];
                    if (normalizedBubbles.length > 0) {
                      jsonWrites.push(
                        fs.promises.writeFile(
                          p.analysisJsonPath,
                          JSON.stringify({ rawBubbles, imgW: p.imgW, imgH: p.imgH, sourceLang }),
                          "utf-8"
                        )
                      );
                    }
                    jsonWrites.push(
                      fs.promises.writeFile(
                        p.langJsonPath,
                        JSON.stringify({
                          bubbles: normalizedBubbles,
                          rawTranslated: rawBubbles,
                          targetLang,
                          ...(skippedReason ? { skippedReason } : {}),
                        }),
                        "utf-8"
                      )
                    );
                    await Promise.all(jsonWrites);
                  } catch {}
                }

                const finalUrlOut = hasFinal ? withFileVersion(p.finalPublicUrl, p.finalAbsPath) : null;
                const inpaintedUrlOut = hasInpainted ? withFileVersion(p.inpaintedPublicUrl, p.inpaintedAbsPath) : null;
                resultsMap.set(p.pageIdx, {
                  pageIdx: p.pageIdx,
                  finalUrl: finalUrlOut,
                  inpaintedUrl: inpaintedUrlOut,
                  bubbles: normalizedBubbles,
                  skippedReason,
                  cacheHit: "BATCH_AI",
                });
                handle?.finish(
                  finalUrlOut
                    ? {
                        finalUrl: finalUrlOut,
                        inpaintedUrl: inpaintedUrlOut,
                        bubbles: normalizedBubbles,
                        skippedReason,
                      }
                    : null
                );
              })
            );
          }
        } finally {
          for (const { handle } of ownedFullAi) {
            handle?.finish(null);
          }
        }
      })();

      await Promise.all([waitPromise, ownedPromise]);
    }

    const orderedResults: BatchPageOutput[] = (pages as BatchPageInput[]).map(
      (p) =>
        resultsMap.get(p.pageIdx) || {
          pageIdx: p.pageIdx,
          finalUrl: null,
          inpaintedUrl: null,
          bubbles: [],
        }
    );

    // Ghi chỉ mục cache theo chương (_chapters/<chapterId>.json) cho cả kiểu chữ mặc định lẫn tùy chỉnh -> F5 / mở lại hiện tức thì <0.1s!
    if (chapterId) {
      const indexMap: Record<number, string> = {};
      for (const r of orderedResults) {
        if (r.finalUrl && Number.isInteger(r.pageIdx) && r.pageIdx >= 0) {
          indexMap[r.pageIdx] = r.finalUrl;
        }
      }
      if (Object.keys(indexMap).length > 0) {
        await recordChapterCachePages(chapterId, safeLang, indexMap).catch(() => {});
      }
    }

    return {
      elapsedMs: Date.now() - tStart,
      results: orderedResults,
      cdnCacheReused,
    };
}
