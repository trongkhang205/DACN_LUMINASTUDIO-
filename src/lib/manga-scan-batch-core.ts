import { prisma } from "@/lib/prisma";
import { checkTranslation } from "@/lib/translation-quality";
import { isSafeExternalUrl, resolveSafePublicUploadPath } from "@/lib/url-security";
import { getInFlightPage, registerInFlightPage, type InFlightPageResult } from "@/lib/manga-inflight";
import sharp from "sharp";
import { computeBgLuminance } from "@/lib/studio/bubble-contrast";
import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";

export interface BatchPageInput {
  pageIdx: number;
  imageUrl: string;
}

export interface BatchPageOutput extends InFlightPageResult {
  pageIdx:number;
  cacheHit?:string;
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
  requesterId?: string;
  // Used only for validated source bytes, never as a revision identifier.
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
      const isMangaDexHost = /https?:\/\/([^/]+\.)?mangadex\.(org|network)\//i.test(imageUrl);
      if (isMangaDexHost) {
        try {
          const res = await axios.get(imageUrl, {
            responseType: "arraybuffer",
            timeout: 8000,
            maxRedirects: 0,
            maxContentLength: 15 * 1024 * 1024,
            headers: {
              "User-Agent": "LuminaStudio/17.0 (https://luminatruyen.click)",
              Referer: "https://mangadex.org/",
              Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            },
          });
          if (res.status === 200 && res.data) {
            return {
              buffer: Buffer.from(res.data),
              mime: (res.headers["content-type"] as string) || "image/jpeg",
            };
          }
        } catch {}
      }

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
            maxRedirects: 0,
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


type RawBubble = {
  id: string;
  originalText: string;
  translatedText: string;
  [key: string]: unknown;
};

function validSource(rows: RawBubble[]): boolean {
  return Array.isArray(rows) && rows.length > 0 &&
    rows.every(b => typeof b?.id === "string" && b.id.trim() &&
      typeof b.originalText === "string" && b.originalText.trim()) &&
    new Set(rows.map(b => b.id)).size === rows.length;
}

function damagedOcr(original: string, source: string) {
  if (/[�■□]/u.test(original)) return true;
  if (/^ko(-|$)/i.test(source) && !/\p{Script=Hangul}/u.test(original)) return true;
  if (/^en(-|$)/i.test(source) && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(original)) return true;
  const tokens=original.match(/[\p{L}\d]+/gu) || [];
  const han=/\p{Script=Han}/u.test(original);
  // Fragmented ideographs mixed with isolated digits are unreliable at small sizes.
  if(han && tokens.length>=4 && tokens.filter(t=>t.length===1).length>=2) return true;
  if(han && /^ja(-|$)/i.test(source) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(original)
      && tokens.join("").length<=2) return true;
  return tokens.length >= 2 && tokens.every(t=>t.length===1) && tokens.some(t=>/\p{L}/u.test(t));
}

function invalidTranslations(rows: RawBubble[], source: string, target: string): string[] {
  return rows.filter(b => {
    const text = typeof b.translatedText === "string" ? b.translatedText.trim() : "";
    const original = b.originalText.trim();
    if (!text || (/^[.…\s]+$/u.test(text) && /\p{L}/u.test(original))) return true;
    if (/\p{Script=Han}/u.test(original) && text.length>Math.max(18,original.length*8)) return true;
    if (damagedOcr(original,source) || (source !== target && checkTranslation([original],[text],target).length)) return true;
    if (/^(vi|en|fr|de|es|pt|id)(-|$)/i.test(target) && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)) return true;
    return false;
  }).map(b => b.id);
}

function sameRegions(before: RawBubble[], after: RawBubble[]) {
  return validSource(after) && before.length === after.length &&
    before.every((b,i) => b.id === after[i].id && b.originalText === after[i].originalText);
}

function digest(data: string | Buffer) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function readJson(filename: string) {
  try { return JSON.parse(fs.readFileSync(filename, "utf-8")); }
  catch { return null; }
}

async function writeAtomic(filename: string, data: Buffer | string) {
  await fs.promises.mkdir(path.dirname(filename), { recursive: true });
  const tmp = filename + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.promises.writeFile(tmp, data);
    await fs.promises.rename(tmp, filename);
  } finally {
    await fs.promises.unlink(tmp).catch(() => {});
  }
}

async function decodeImage(data: unknown): Promise<Buffer | null> {
  if (typeof data !== "string" || !/^data:image\/(jpeg|png|webp);base64,/i.test(data)) return null;
  const bytes = Buffer.from(data.split(",")[1], "base64");
  try {
    await sharp(bytes, {failOn:"warning"}).resize(1,1).toBuffer();
    return bytes;
  } catch { return null; }
}

function failure(status: "STALE" | "PARTIAL" | "FAILED" = "FAILED", failedBubbleIds: string[] = []): InFlightPageResult {
  const message = status === "STALE" ? "Nguồn đã thay đổi. Đang giữ bản gốc, hãy tải lại."
    : status === "PARTIAL" ? "Dịch thiếu lời thoại. Đang giữ bản gốc, thử lại các vùng lỗi."
    : "Chưa quét hoặc dịch được trang. Đang giữ bản gốc, hãy thử lại.";
  return {status, finalUrl:null, inpaintedUrl:null, bubbles:[], failedBubbleIds, message};
}
function toPercentBubbles(rawBubbles: any[], imgW: number, imgH: number) {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  return (rawBubbles || []).map((b: any, idx: number) => {
    const px = Number(b.x) || 0;
    const py = Number(b.y) || 0;
    const pw = Number(b.width) || 0;
    const ph = Number(b.height) || 0;
    const bgColor: [number, number, number] =
      Array.isArray(b.bgColor) && b.bgColor.length >= 3
        ? [Number(b.bgColor[0]) || 0, Number(b.bgColor[1]) || 0, Number(b.bgColor[2]) || 0]
        : [255, 255, 255];
    const inBubble = b.inBubble !== false;
    const isDarkBg = computeBgLuminance(bgColor) < 125;
    return {
      id: b.id || `bubble_${idx + 1}`,
      readingOrder: b.readingOrder || idx + 1,
      x: Number(((px / safeW) * 100).toFixed(2)),
      y: Number(((py / safeH) * 100).toFixed(2)),
      width: Number(((pw / safeW) * 100).toFixed(2)),
      height: Number(((ph / safeH) * 100).toFixed(2)),
      originalText: b.originalText || "",
      translatedText: b.translatedText || "",
      confidence: b.confidence || 0.9,
      bgColor,
      inBubble,
      textColor: isDarkBg ? "#fcfcff" : "#14141A",
      backgroundColor: "transparent",
      strokeColor: isDarkBg ? "#0f172a" : "#ffffff",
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

    const aiServiceUrl = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
      .replace("://localhost:", "://127.0.0.1:")
      .replace(/\/+$/, "");
    const aiHeaders: Record<string, string> = process.env.AI_SERVICE_SECRET
      ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
      : {};


    if (pages.some(p => !p || !Number.isSafeInteger(p.pageIdx) || p.pageIdx < 0 || typeof p.imageUrl !== "string")
        || new Set(pages.map(p => p.pageIdx)).size !== pages.length) {
      throw new Error("Chỉ số trang không hợp lệ hoặc bị trùng.");
    }

    const readGlossary = () => storyId
      ? prisma.storyGlossary.findMany({where:{storyId},orderBy:{id:"asc"}})
      : Promise.resolve([]);
    const [glossary, story] = await Promise.all([
      readGlossary(),
      storyId ? prisma.story.findUnique({where:{id:storyId},select:{sourceUrl:true,isApproved:true}}) : null,
    ]);
    const context = typeof prevContext === "string" ? prevContext.trim().slice(0,600) : "";
    const config = () => JSON.stringify([
      process.env.AI_LOCAL_ONLY, process.env.AI_SERVICE_URL, process.env.OLLAMA_MODEL,
      process.env.OLLAMA_VISION_MODEL, process.env.GROQ_VISION_MODEL, process.env.MANGA_MODEL_REVISION,
    ]);
    const model = config();
    const scope = story?.isApproved && chapterId && !context ? "public" : params.requesterId ?? "worker";
    const settings = JSON.stringify([sourceLang,qualityMode,storyId,chapterId,glossary,context,model,scope]);
    const style = !isCustomStyle ? null : normalizedTextStyle;
    const language = digest(JSON.stringify([targetLang])).slice(0,24);
    const layout = digest(JSON.stringify(style)).slice(0,16);
    // Revalidation reads the source again, so it does not count as a saved download.
    const cdnCacheReused = 0;
    // A URL is not a revision. A buffer held across language passes needs fresh verification.
    const loaded = await Promise.all(pages.map(async p => {
      const data = await loadImageBufferFast(p.imageUrl,story?.sourceUrl);
      if (!data) return null;
      const previous = preloadedBuffers?.get(p.imageUrl);
      if (previous?.buffer.equals(data.buffer)) {
        data.buffer = previous.buffer;
      } else preloadedBuffers?.set(p.imageUrl,data);
      const hash = "v40_" + digest(settings + ":" + digest(data.buffer));
      const dir = path.join(process.cwd(),"public","uploads","manga","cache",hash);
      const base = "/api/uploads/manga/cache/" + hash + "/";
      const key = [hash,language,layout].join(":");
      return {...p, data, dir, base, key, ...getImageDimensions(data.buffer),
        analysis:path.join(dir,"analysis.json"),
        text:path.join(dir,"text_" + language + ".json"),
        manifest:path.join(dir,"result_" + language + "_" + layout + ".json")};
    }));
    type Page = NonNullable<(typeof loaded)[number]>;
    type Owned = Page & { finish: (r: InFlightPageResult | null) => void };
    const output = new Map<number,BatchPageOutput>();
    const waiting: Promise<void>[] = [];
    const fresh: Owned[] = [];
    const reuse: Array<{page:Owned; rows:RawBubble[]; missing:RawBubble[]; background:string}> = [];
    const owned: Owned[] = [];
    const reply = (p: Owned, value: InFlightPageResult, cacheHit?:string) => {
      output.set(p.pageIdx,{...value,pageIdx:p.pageIdx,cacheHit});
      p.finish(value);
    };
    const backgroundPath = (p:Page, name:unknown) => {
      if(typeof name !== "string" || !/^background_[a-f0-9]{64}\.jpg$/.test(name)) return null;
      const filename = path.join(p.dir,name);
      return fs.existsSync(filename) ? filename : null;
    };

    signal?.throwIfAborted();
    for(const item of loaded) {
      if (!item) continue;
      const active = getInFlightPage(item.key);
      if (active) {
        waiting.push(active.then(value => {
          output.set(item.pageIdx,{...(value || failure()),pageIdx:item.pageIdx,cacheHit:"INFLIGHT_SHARED"});
        }));
        continue;
      }
      const p = {...item,...registerInFlightPage(item.key)};
      owned.push(p);
      if (!forceRefresh) {
        const cached = readJson(p.manifest);
        if (cached?.key === p.key && /^final_[a-f0-9]{64}\.jpg$/.test(cached.filename)
            && fs.existsSync(path.join(p.dir,cached.filename))
            && (cached.status === "NO_DIALOGUE" || (cached.status === "COMPLETE" &&
              validSource(cached.rows) && !invalidTranslations(cached.rows,sourceLang,targetLang).length))) {
          reply(p,{status:cached.status, finalUrl:p.base+cached.filename,
            inpaintedUrl:backgroundPath(p,cached.background) ? p.base+cached.background : null,
            bubbles:toPercentBubbles(cached.rows,p.width,p.height),skippedReason:cached.skippedReason},"FULL");
          continue;
        }
        const source = readJson(p.analysis);
        if (validSource(source?.rows) && backgroundPath(p,source.background)) {
          const text = readJson(p.text);
          const rows:RawBubble[] = text?.background === source.background && sameRegions(source.rows,text.rows)
            ? text.rows : source.rows;
          const ids = new Set(invalidTranslations(rows,sourceLang,targetLang));
          reuse.push({page:p,rows,missing:rows.filter(b=>ids.has(b.id)),background:source.background});
          continue;
        }
      }
      fresh.push(p);
    }

    async function publish(p:Owned, rows:RawBubble[], background:string | null,
      encoded:unknown, skippedReason:string | null, cacheHit:string) {
      const failed = skippedReason ? [] : invalidTranslations(rows,sourceLang,targetLang);
      if (failed.length) {
        reply(p,{...failure("PARTIAL",failed),bubbles:toPercentBubbles(rows,p.width,p.height)});
        return;
      }
      const bytes = await decodeImage(encoded);
      if (!bytes) { reply(p,failure()); return; }
      const filename = "final_" + digest(p.key+":"+digest(bytes)) + ".jpg";
      const status = skippedReason ? "NO_DIALOGUE" : "COMPLETE";
      await writeAtomic(path.join(p.dir,filename),bytes);
      await writeAtomic(p.manifest,JSON.stringify({key:p.key,status,rows,filename,background,skippedReason}));
      reply(p,{status,finalUrl:p.base+filename,inpaintedUrl:background ? p.base+background : null,
        bubbles:toPercentBubbles(rows,p.width,p.height),skippedReason},cacheHit);
    }

    // Each caller owns only its subscription. Upstream work has a separate bounded lifetime.
    async function processNew() {
      if (!fresh.length) return;
      const form = new FormData();
      fresh.forEach((p,i) => {
        form.append("files",new Blob([new Uint8Array(p.data.buffer)],{type:p.data.mime}),"page_"+i+".jpg");
      });
      form.append("source_lang",sourceLang);
      form.append("target_lang",targetLang);
      form.append("mode",sourceLang === "ko" ? "webtoon" : "manga");
      form.append("quality_mode",qualityMode);
      if (glossary.length) form.append("glossary_json",JSON.stringify(glossary));
      if (context) form.append("prev_context",context);
      if (style) form.append("text_style_json",JSON.stringify(style));
      const response = await fetchAiWithRetry(aiServiceUrl+"/api/v1/pipeline/process-batch",()=>({
        method:"POST",headers:aiHeaders,body:form,signal:AbortSignal.timeout(95000)
      }));
      if (!response.ok) return;
      const results = (await response.json()).pages;
      if (!Array.isArray(results) || results.length !== fresh.length) return;
      await Promise.allSettled(fresh.map(async(p,i)=>{
        const result = results[i];
        if (result?.status !== "SUCCESS") { reply(p,failure()); return; }
        const rows:RawBubble[] = result.bubbles;
        const skip = result.skipped_reason;
        if (Array.isArray(rows) && !rows.length && typeof skip === "string" &&
            /^(no_dialogue$|qr_code_detected\(|promo_page_text\()/.test(skip)) {
          await publish(p,[],null,result.final_image_base64,skip,"BATCH_AI");
          return;
        }
        if (!validSource(rows)) { reply(p,failure()); return; }
        const damaged=rows.filter(b=>damagedOcr(b.originalText,sourceLang));
        if (damaged.length) {
          // Do not feed damaged recognition back into a text-only retry.
          reply(p,{...failure("PARTIAL",damaged.map(b=>b.id)),
            message:"Không đọc rõ chữ trong ảnh. Giữ bản gốc, hãy kiểm tra và quét lại."});
          return;
        }
        const inpainted = await decodeImage(result.inpainted_image_base64);
        let background = null;
        if (inpainted) {
          background = "background_" + digest(inpainted) + ".jpg";
          await writeAtomic(path.join(p.dir,background),inpainted);
          const original = rows.map(b=>({...b,translatedText:""}));
          await writeAtomic(p.analysis,JSON.stringify({rows:original,background}));
          await writeAtomic(p.text,JSON.stringify({rows,background}));
        }
        await publish(p,rows,background,result.final_image_base64,null,"BATCH_AI");
      }));
    }

    async function processReuse() {
      if (!reuse.length) return;
      const incomplete = reuse.filter(r=>r.missing.length);
      let translated:RawBubble[][] = [];
      if (incomplete.length) {
        const response = await fetchAiWithRetry(aiServiceUrl+"/api/v1/translate-batch",()=>({
          method:"POST",headers:{"Content-Type":"application/json",...aiHeaders},
          body:JSON.stringify({pages_bubbles:incomplete.map(r=>r.missing.map(b=>({...b,translatedText:""}))),
            source_lang:sourceLang,target_lang:targetLang,glossary}),
          signal:AbortSignal.timeout(45000),
        })).catch(()=>null);
        if (response?.ok) {
          const value = (await response.json().catch(()=>null))?.pages_bubbles;
          if(Array.isArray(value) && value.length===incomplete.length) translated=value;
        }
      }
      await Promise.allSettled(reuse.map(async item=>{
        const {page:p,missing,background}=item;
        let rows=item.rows;
        if (missing.length) {
          const updates=translated[incomplete.indexOf(item)];
          if (!sameRegions(missing,updates)) {
            reply(p,failure("PARTIAL",missing.map(b=>b.id)));
            return;
          }
          const byId=new Map(updates.map(b=>[b.id,b.translatedText]));
          rows=rows.map(b=>byId.has(b.id) ? {...b,translatedText:byId.get(b.id)!} : b);
          await writeAtomic(p.text,JSON.stringify({rows,background}));
          const failed=invalidTranslations(rows,sourceLang,targetLang);
          if (failed.length) {reply(p,failure("PARTIAL",failed));return;}
        }
        const form=new FormData();
        const buffer=await fs.promises.readFile(path.join(p.dir,background));
        if (background!=="background_"+digest(buffer)+".jpg") return;
        form.append("file",new Blob([new Uint8Array(buffer)],{type:"image/jpeg"}),"inpainted.jpg");
        form.append("bubbles_json",JSON.stringify(rows));
        form.append("target_lang",targetLang);
        if (style) form.append("text_style_json",JSON.stringify(style));
        const response=await fetch(aiServiceUrl+"/api/v1/typeset",{
          method:"POST",headers:aiHeaders,body:form,signal:AbortSignal.timeout(25000)
        });
        if (!response.ok) return;
        const data=await response.json();
        const rendered=data.bubbles ?? rows;
        if (!sameRegions(rows,rendered) || rows.some((b,i)=>b.translatedText!==rendered[i].translatedText)) return;
        await publish(p,rendered,background,data.final_image_base64,null,
          missing.length ? "BATCH_TEXT_REUSE" : "TYPESET_ONLY");
      }));
    }

    try {
      await Promise.allSettled([processNew(),processReuse()]);
    } finally {
      owned.forEach(p=>p.finish(null));
    }
    await Promise.all(waiting);
    signal?.throwIfAborted();
    const current = model === config() && JSON.stringify(glossary) === JSON.stringify(await readGlossary());
    const results = await Promise.all(pages.map(async (p,i)=>{
      const original=loaded[i];
      const ready=output.get(p.pageIdx);
      if (!original || !ready) return {...failure(),pageIdx:p.pageIdx};
      const latest=await loadImageBufferFast(p.imageUrl,story?.sourceUrl);
      if (!current || !latest?.buffer.equals(original.data.buffer)) return {...failure("STALE"),pageIdx:p.pageIdx};
      return ready;
    }));
    return {elapsedMs:Date.now()-tStart,results,cdnCacheReused};
}
