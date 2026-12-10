import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { scanAndTranslateMangaPage } from "@/lib/manga-translator";
import { MangaTranslationService } from "@/services/MangaTranslationService";
import { prisma } from "@/lib/prisma";
import { isSafeExternalUrl, resolveSafePublicUploadPath } from "@/lib/url-security";
import { checkRateLimit } from "@/lib/rate-limit";
import { getInFlightPage, registerInFlightPage } from "@/lib/manga-inflight";
import { recordChapterCachePages } from "@/lib/manga-chapter-cache";
import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";

async function loadImageBuffer(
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
      if (!check.safe) {
        console.warn("[scan-page] Blocked unsafe URL:", imageUrl, check.reason);
        return null;
      }
      const referers: string[] = [];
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

      for (let attempt = 0; attempt < 2; attempt++) {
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
              return {
                buffer: Buffer.from(res.data),
                mime: (res.headers["content-type"] as string) || "image/jpeg",
              };
            }
          } catch {}
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 700));
        }
      }
    }
  } catch (err) {
    console.warn("[scan-page] loadImageBuffer failed:", err);
  }
  return null;
}

function saveBase64ToFile(dataUrl: string | undefined, absPath: string): boolean {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return false;
  const base64 = dataUrl.split(",")[1];
  if (!base64) return false;
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, Buffer.from(base64, "base64"));
  return true;
}

// ═══ [V18-GĐ4] Hỗ trợ chuẩn PNG + JPEG + WebP (VP8 / VP8L / VP8X) để tính tọa độ % bóng thoại chuẩn xác 100% ═══
function getImageDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }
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
  return { width: 1000, height: 1400 };
}

function withFileVersion(publicUrl: string, absPath: string): string {
  // [V18-Fix2] Gắn ?v=<mtimeMs> để phá triệt để cache immutable cũ của trình duyệt
  try {
    const st = fs.statSync(absPath);
    return `${publicUrl.split("?")[0]}?v=${Math.floor(st.mtimeMs)}`;
  } catch {
    return `${publicUrl.split("?")[0]}?v=${Date.now()}`;
  }
}

function isPoisonedEllipsisBubbles(bubbles: any[], field: "translatedText" | "originalText" = "translatedText"): boolean {
  // [V18-Fix] Tự động phát hiện & loại bỏ cache bị nhiễm toàn dấu "..." của bản cũ (ảnh cuộn dài)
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
  return (rawBubbles || []).map((b: any, idx: number) => ({
    id: b.id || `bubble_${idx + 1}`,
    x: Math.round(((b.x || 0) / imgW) * 1000) / 10,
    y: Math.round(((b.y || 0) / imgH) * 1000) / 10,
    width: Math.max(5, Math.round(((b.width || 100) / imgW) * 1000) / 10),
    height: Math.max(4, Math.round(((b.height || 60) / imgH) * 1000) / 10),
    originalText: b.originalText || "",
    translatedText: b.translatedText || "",
    fontSize: b.fontSize || 15,
    textColor: "#14141A",
    backgroundColor: "transparent",
    readingOrder: b.readingOrder || idx + 1,
    confidence: b.confidence || 0.92,
  }));
}

export async function POST(req: NextRequest) {
  const tStart = Date.now();
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const rl = checkRateLimit(`scan:${(session.user as any).id}`, 120, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Bạn thao tác quá nhanh, vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429 }
      );
    }

    const body = await req.json();
    const {
      imageUrl,
      sourceLang = "ja",
      targetLang = "vi",
      jobId,
      pageId,
      storyId,
      chapterId,
      pageIdx,
      qualityMode = "fast",
      forceRefresh = false,
      prevContext = "",
      textStyle = null,
    } = body;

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

    if (!imageUrl) {
      return NextResponse.json(
        { success: false, message: "Thiếu đường dẫn hình ảnh (imageUrl)" },
        { status: 400 }
      );
    }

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

    const imgData = await loadImageBuffer(imageUrl, storySourceUrl);

    if (imgData) {
      const imgHash = "v16_" + crypto.createHash("sha256").update(imgData.buffer).digest("hex").slice(0, 20);
      const safeLang = String(targetLang).replace(/[^a-zA-Z0-9_-]/g, "");
      const pageCacheDir = path.join(process.cwd(), "public", "uploads", "manga", "cache", imgHash);
      const analysisJsonPath = path.join(pageCacheDir, "analysis.json");
      const inpaintedAbsPath = path.join(pageCacheDir, "inpainted.jpg");
      const inpaintedPublicUrl = `/api/uploads/manga/cache/${imgHash}/inpainted.jpg`;
      const baseLangJsonPath = path.join(pageCacheDir, `lang_${safeLang}.json`);
      const langJsonPath = path.join(pageCacheDir, `lang_${safeLang}${styleSuffix}.json`);
      const finalAbsPath = path.join(pageCacheDir, `final_${safeLang}${styleSuffix}.jpg`);
      const finalPublicUrl = `/api/uploads/manga/cache/${imgHash}/final_${safeLang}${styleSuffix}.jpg`;
      const maybeRecordChapterIndex = async (url: string | null) => {
        if (
          chapterId &&
          typeof pageIdx === "number" &&
          Number.isInteger(pageIdx) &&
          pageIdx >= 0 &&
          url
        ) {
          await recordChapterCachePages(chapterId, safeLang, { [pageIdx]: url }).catch(() => {});
        }
      };

      // ═══ TẦNG CACHE 2 (<30ms — TỨC THÌ khi chuyển qua lại ngôn ngữ + style đã dịch hoặc trang Credit/QR đã xác minh) ═══
      if (!forceRefresh && fs.existsSync(langJsonPath) && fs.existsSync(finalAbsPath)) {
        try {
          const cached = JSON.parse(fs.readFileSync(langJsonPath, "utf-8"));
          const poisoned = Array.isArray(cached.bubbles) && isPoisonedEllipsisBubbles(cached.bubbles, "translatedText");
          if (!poisoned && ((Array.isArray(cached.bubbles) && cached.bubbles.length > 0) || cached.skippedReason)) {
            const verFinal = withFileVersion(finalPublicUrl, finalAbsPath);
            await maybeRecordChapterIndex(verFinal);
            return NextResponse.json({
              success: true,
              engine: "cache-instant",
              cacheHit: "FULL",
              elapsedMs: Date.now() - tStart,
              message: cached.skippedReason
                ? `Giữ nguyên trang Credit/QR gốc (${cached.skippedReason})`
                : `Đã tải bản dịch ${targetLang.toUpperCase()} tức thì từ bộ nhớ đệm (${cached.bubbles.length} bóng thoại)`,
              bubbles: cached.bubbles || [],
              skippedReason: cached.skippedReason || null,
              inpaintedUrl: fs.existsSync(inpaintedAbsPath) ? withFileVersion(inpaintedPublicUrl, inpaintedAbsPath) : null,
              finalUrl: verFinal,
              sourceLang,
              targetLang,
            });
          }
        } catch {}
      }

      // ═══ TẦNG CACHE 1.5 (~40ms — Chỉ đổi màu/cỡ/viền chữ trên trang ĐÃ dịch sang ngôn ngữ này -> chỉ gọi lại typeset!) ═══
      if (
        !forceRefresh &&
        isCustomStyle &&
        fs.existsSync(baseLangJsonPath) &&
        fs.existsSync(inpaintedAbsPath) &&
        fs.existsSync(analysisJsonPath)
      ) {
        try {
          const baseLang = JSON.parse(fs.readFileSync(baseLangJsonPath, "utf-8"));
          const analysis = JSON.parse(fs.readFileSync(analysisJsonPath, "utf-8"));
          if (
            Array.isArray(baseLang.rawTranslated) &&
            baseLang.rawTranslated.length > 0 &&
            !isPoisonedEllipsisBubbles(baseLang.rawTranslated, "translatedText")
          ) {
            const inpaintedBuf = fs.readFileSync(inpaintedAbsPath);
            const typesetForm = new FormData();
            typesetForm.append("file", new Blob([new Uint8Array(inpaintedBuf)], { type: "image/jpeg" }), "inpainted.jpg");
            typesetForm.append("bubbles_json", JSON.stringify(baseLang.rawTranslated));
            typesetForm.append("target_lang", targetLang);
            typesetForm.append("text_style_json", JSON.stringify(normalizedTextStyle));

            const tsResp = await fetch(`${aiServiceUrl}/api/v1/typeset`, {
              method: "POST",
              headers: aiHeaders,
              body: typesetForm,
              signal: AbortSignal.timeout(25000),
            });
            if (tsResp.ok) {
              const tsData = await tsResp.json();
              saveBase64ToFile(tsData.final_image_base64, finalAbsPath);
              const renderedBubbles = Array.isArray(tsData.bubbles) ? tsData.bubbles : baseLang.rawTranslated;
              const normalizedBubbles = toPercentBubbles(renderedBubbles, analysis.imgW, analysis.imgH);
              fs.writeFileSync(
                langJsonPath,
                JSON.stringify({ bubbles: normalizedBubbles, rawTranslated: renderedBubbles, targetLang }),
                "utf-8"
              );
              return NextResponse.json({
                success: true,
                engine: "fast-restyle",
                cacheHit: "STYLE_RETYPE",
                elapsedMs: Date.now() - tStart,
                message: `Đã áp dụng kiểu chữ mới cho ${targetLang.toUpperCase()} (${Date.now() - tStart}ms)`,
                bubbles: normalizedBubbles,
                inpaintedUrl: inpaintedPublicUrl,
                finalUrl: finalPublicUrl,
                sourceLang,
                targetLang,
              });
            }
          }
        } catch {}
      }

      // ═══ TẦNG CACHE 1 (~0.6–0.9s — Đổi sang ngôn ngữ MỚI bỏ qua hoàn toàn Detect/OCR/Inpaint!) ═══
      if (!forceRefresh && fs.existsSync(analysisJsonPath) && fs.existsSync(inpaintedAbsPath)) {
        try {
          const analysis = JSON.parse(fs.readFileSync(analysisJsonPath, "utf-8"));
          if (
            !Array.isArray(analysis.rawBubbles) ||
            analysis.rawBubbles.length === 0 ||
            isPoisonedEllipsisBubbles(analysis.rawBubbles, "originalText")
          ) {
            throw new Error("Empty or poisoned cached analysis, re-running full detection");
          }
          const transResp = await fetch(`${aiServiceUrl}/api/v1/translate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...aiHeaders },
            body: JSON.stringify({
              bubbles: analysis.rawBubbles,
              source_lang: sourceLang === "auto" ? analysis.sourceLang || "ja" : sourceLang,
              target_lang: targetLang,
              glossary: glossary.length > 0 ? glossary : undefined,
              quality_mode: qualityMode,
            }),
            signal: AbortSignal.timeout(45000),
          });

          if (transResp.ok) {
            const transData = await transResp.json();
            const translatedRaw = transData.bubbles || [];

            // Chèn thẳng ngôn ngữ mới vào ảnh `inpainted.jpg` đã xóa sạch chữ gốc
            const inpaintedBuf = fs.readFileSync(inpaintedAbsPath);
            const typesetForm = new FormData();
            typesetForm.append("file", new Blob([new Uint8Array(inpaintedBuf)], { type: "image/jpeg" }), "inpainted.jpg");
            typesetForm.append("bubbles_json", JSON.stringify(translatedRaw));
            typesetForm.append("target_lang", targetLang);
            if (isCustomStyle && normalizedTextStyle) {
              typesetForm.append("text_style_json", JSON.stringify(normalizedTextStyle));
            }

            const tsResp = await fetch(`${aiServiceUrl}/api/v1/typeset`, {
              method: "POST",
              headers: aiHeaders,
              body: typesetForm,
              signal: AbortSignal.timeout(25000),
            });

            let renderedBubbles = translatedRaw;
            if (tsResp.ok) {
              const tsData = await tsResp.json();
              saveBase64ToFile(tsData.final_image_base64, finalAbsPath);
              if (Array.isArray(tsData.bubbles)) renderedBubbles = tsData.bubbles;
            }

            const normalizedBubbles = toPercentBubbles(renderedBubbles, analysis.imgW, analysis.imgH);
            fs.writeFileSync(
              langJsonPath,
              JSON.stringify({ bubbles: normalizedBubbles, rawTranslated: renderedBubbles, targetLang }),
              "utf-8"
            );
            const fastFinalUrl = fs.existsSync(finalAbsPath) ? finalPublicUrl : inpaintedPublicUrl;
            await maybeRecordChapterIndex(fastFinalUrl);

            return NextResponse.json({
              success: true,
              engine: "fast-lang-switch",
              cacheHit: "ANALYSIS",
              elapsedMs: Date.now() - tStart,
              message: `Đã chuyển sang ${targetLang.toUpperCase()} siêu tốc (${((Date.now() - tStart) / 1000).toFixed(2)}s)`,
              bubbles: normalizedBubbles,
              inpaintedUrl: inpaintedPublicUrl,
              finalUrl: fs.existsSync(finalAbsPath) ? finalPublicUrl : inpaintedPublicUrl,
              sourceLang,
              targetLang,
            });
          }
        } catch (fastErr) {
          console.warn("[scan-page] Fast lang switch error, running full pipeline:", (fastErr as any)?.message);
        }
      }

      // ═══ IN-FLIGHT DEDUP: Nếu trang này đang được người dùng khác (hoặc /scan-batch) dịch dở -> chờ & dùng chung kết quả ═══
      const pageLockKey = `${imgHash}:${safeLang}${styleSuffix}`;
      if (!forceRefresh) {
        const existingInFlight = getInFlightPage(pageLockKey);
        if (existingInFlight) {
          const shared = await existingInFlight;
          if (shared && shared.finalUrl) {
            await maybeRecordChapterIndex(shared.finalUrl);
            return NextResponse.json({
              success: true,
              engine: "inflight-dedup",
              cacheHit: "INFLIGHT_SHARED",
              elapsedMs: Date.now() - tStart,
              message: shared.skippedReason
                ? `Giữ nguyên trang Credit/QR gốc (${shared.skippedReason})`
                : `Đã dùng chung bản dịch ${targetLang.toUpperCase()} đang xử lý (${(shared.bubbles || []).length} bóng thoại)`,
              bubbles: shared.bubbles || [],
              skippedReason: shared.skippedReason || null,
              inpaintedUrl: shared.inpaintedUrl,
              finalUrl: shared.finalUrl,
              sourceLang,
              targetLang,
            });
          }
        }
      }

      // ═══ LẦN ĐẦU QUÉT TRANG: Chạy trọn bộ 6 bước Python AI v2.1 (+ tự retry 2s nếu :8001 đang khởi động) & lưu cả 2 tầng Cache ═══
      const inFlightHandle = !forceRefresh ? registerInFlightPage(pageLockKey) : null;
      try {
        const buildSingleForm = () => {
          const form = new FormData();
          form.append(
            "file",
            new Blob([new Uint8Array(imgData.buffer)], { type: imgData.mime }),
            "page.jpg"
          );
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

        let aiResp: Response | null = null;
        let lastAiErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            aiResp = await fetch(`${aiServiceUrl}/api/v1/pipeline/process-page`, {
              method: "POST",
              headers: aiHeaders,
              body: buildSingleForm(),
              signal: AbortSignal.timeout(90000),
            });
            if ((aiResp.status === 502 || aiResp.status === 503) && attempt < 2) {
              await new Promise((r) => setTimeout(r, 2000));
              continue;
            }
            break;
          } catch (err: any) {
            lastAiErr = err;
            const code = err?.cause?.code || err?.code || "";
            const isTransient =
              code === "ECONNREFUSED" ||
              code === "ECONNRESET" ||
              String(err?.message || "").toLowerCase().includes("fetch failed");
            if (!isTransient || attempt >= 2) throw err;
            await new Promise((r) => setTimeout(r, 2000));
          }
        }
        if (!aiResp) throw lastAiErr || new Error("AI Service unavailable");

        if (aiResp.ok) {
          const aiData = await aiResp.json();
          const { width: imgW, height: imgH } = getImageDimensions(imgData.buffer);

          const hasInpainted = saveBase64ToFile(aiData.inpainted_image_base64, inpaintedAbsPath);
          const hasFinal = saveBase64ToFile(aiData.final_image_base64, finalAbsPath);
          const rawBubbles = aiData.bubbles || [];
          const normalizedBubbles = toPercentBubbles(rawBubbles, imgW, imgH);

          // Lưu Cache Tầng 1 & Tầng 2 khi có bóng thoại hợp lệ HOẶC đã xác minh là trang Credit/QR
          const skippedReason: string | null = aiData.skipped_reason || null;
          if (normalizedBubbles.length > 0 || (skippedReason && hasFinal)) {
            try {
              fs.mkdirSync(pageCacheDir, { recursive: true });
              if (normalizedBubbles.length > 0) {
                fs.writeFileSync(
                  analysisJsonPath,
                  JSON.stringify({ rawBubbles, imgW, imgH, sourceLang }),
                  "utf-8"
                );
              }
              fs.writeFileSync(
                langJsonPath,
                JSON.stringify({
                  bubbles: normalizedBubbles,
                  rawTranslated: rawBubbles,
                  targetLang,
                  ...(skippedReason ? { skippedReason } : {}),
                }),
                "utf-8"
              );
            } catch {}
          }

          if (jobId && pageId && normalizedBubbles.length > 0) {
            try {
              await MangaTranslationService.updatePageBubbles(jobId, pageId, normalizedBubbles);
              await prisma.mangaPageResult
                .update({
                  where: { id: pageId },
                  data: {
                    inpaintedUrl: hasInpainted ? inpaintedPublicUrl : undefined,
                    finalUrl: hasFinal ? finalPublicUrl : undefined,
                    status: "COMPLETED",
                  },
                })
                .catch(() => {});
            } catch {}
          }

          const finalUrlOut = hasFinal ? withFileVersion(finalPublicUrl, finalAbsPath) : null;
          const inpaintedUrlOut = hasInpainted ? withFileVersion(inpaintedPublicUrl, inpaintedAbsPath) : null;
          await maybeRecordChapterIndex(finalUrlOut);
          inFlightHandle?.finish(
            finalUrlOut
              ? {
                  finalUrl: finalUrlOut,
                  inpaintedUrl: inpaintedUrlOut,
                  bubbles: normalizedBubbles,
                  skippedReason,
                }
              : null
          );

          return NextResponse.json({
            success: true,
            engine: "python-ai-v2.1",
            cacheHit: "MISS",
            elapsedMs: Date.now() - tStart,
            message: `Đã xóa chữ cũ & thay thế trực tiếp ${normalizedBubbles.length} bóng thoại (${((Date.now() - tStart) / 1000).toFixed(1)}s)`,
            bubbles: normalizedBubbles,
            inpaintedUrl: inpaintedUrlOut,
            finalUrl: finalUrlOut,
            skippedReason,
            timings: aiData.timings || null,
            sourceLang,
            targetLang,
          });
        }
      } catch (pyErr) {
        console.warn("[scan-page] Python AI Service unavailable, falling back to Gemini Vision:", (pyErr as any)?.message);
      } finally {
        inFlightHandle?.finish(null);
      }
    }

    // Fallback nếu ai-service chưa bật
    const result = await scanAndTranslateMangaPage({ imageUrl, sourceLang, targetLang });
    if (!result.success) {
      return NextResponse.json(
        { success: false, message: result.error || "Không thể nhận diện nội dung trang" },
        { status: 500 }
      );
    }

    if (jobId && pageId && result.bubbles.length > 0) {
      try {
        await MangaTranslationService.updatePageBubbles(jobId, pageId, result.bubbles);
      } catch {}
    }

    return NextResponse.json({
      success: true,
      engine: "nextjs-vision-fallback",
      elapsedMs: Date.now() - tStart,
      message: `Đã quét và dịch ${result.bubbles.length} bóng thoại`,
      bubbles: result.bubbles,
      inpaintedUrl: null,
      finalUrl: null,
      sourceLang: result.sourceLang,
      targetLang: result.targetLang,
    });
  } catch (error: any) {
    console.error("[API Scan Page Error]:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Lỗi máy chủ khi quét và dịch ảnh" },
      { status: 500 }
    );
  }
}
