import { NextResponse } from "next/server";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10MB
const CLEANUP_TTL_MS = 24 * 60 * 60 * 1000; // 24 giờ

function cleanupOldTranslateFiles(dir: string) {
  try {
    if (!fs.existsSync(dir)) return;
    const now = Date.now();
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      try {
        const stat = fs.statSync(full);
        if (stat.isFile() && now - stat.mtimeMs > CLEANUP_TTL_MS) {
          fs.unlinkSync(full);
        }
      } catch {}
    }
  } catch {}
}

function saveBase64DataUrl(dataUrl: string | undefined, absPath: string): boolean {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return false;
  const idx = dataUrl.indexOf("base64,");
  if (idx === -1) return false;
  const buf = Buffer.from(dataUrl.slice(idx + 7), "base64");
  fs.writeFileSync(absPath, buf);
  return true;
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(`tr-img:${getClientIp(req)}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Bạn tải dịch ảnh quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    const sourceLang = String(formData.get("sourceLang") || "auto");
    const targetLang = String(formData.get("targetLang") || "vi");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Vui lòng chọn hoặc dán một tệp hình ảnh." }, { status: 400 });
    }

    if (!ALLOWED_MIMES.has(file.type)) {
      return NextResponse.json(
        { error: "Chỉ hỗ trợ định dạng ảnh PNG, JPG hoặc WEBP." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "Dung lượng ảnh vượt quá 10MB. Vui lòng chọn ảnh nhỏ hơn." },
        { status: 400 }
      );
    }

    const arrayBuf = await file.arrayBuffer();
    const imgBuf = Buffer.from(arrayBuf);
    const outDir = path.join(process.cwd(), "public", "uploads", "translate");
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
    cleanupOldTranslateFiles(outDir);

    const ext = file.type === "image/png" ? ".png" : file.type === "image/webp" ? ".webp" : ".jpg";
    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const origName = `orig_${stamp}${ext}`;
    const origAbs = path.join(outDir, origName);
    fs.writeFileSync(origAbs, imgBuf);

    const aiServiceUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:8001";
    const aiHeaders: Record<string, string> = {};
    if (process.env.AI_SERVICE_SECRET) {
      aiHeaders["X-Internal-API-Key"] = process.env.AI_SERVICE_SECRET;
    }

    const aiForm = new FormData();
    aiForm.append("file", new Blob([new Uint8Array(imgBuf)], { type: file.type }), `input${ext}`);
    aiForm.append("source_lang", sourceLang);
    aiForm.append("target_lang", targetLang);
    aiForm.append("mode", sourceLang === "ko" ? "webtoon" : "manga");
    aiForm.append("quality_mode", "hd");

    let aiResp: Response;
    try {
      aiResp = await fetch(`${aiServiceUrl}/api/v1/pipeline/process-page`, {
        method: "POST",
        headers: aiHeaders,
        body: aiForm,
        signal: AbortSignal.timeout(90000),
      });
    } catch {
      return NextResponse.json(
        {
          error:
            "Dịch vụ AI xử lý ảnh (Python :8001) hiện chưa khởi động. Vui lòng chạy start_production.bat để bật dịch vụ AI.",
        },
        { status: 503 }
      );
    }

    if (!aiResp.ok) {
      const detail = await aiResp.text().catch(() => "");
      console.error("[translate/image] AI error:", aiResp.status, detail.slice(0, 200));
      return NextResponse.json(
        { error: "Không thể xử lý dịch hình ảnh này. Vui lòng thử ảnh rõ nét hơn." },
        { status: 502 }
      );
    }

    const aiData = await aiResp.json();
    const outName = `tr_${stamp}.png`;
    const outAbs = path.join(outDir, outName);
    const saved = saveBase64DataUrl(
      aiData.final_image_base64 || aiData.inpainted_image_base64,
      outAbs
    );

    const rawBubbles: any[] = Array.isArray(aiData.bubbles) ? aiData.bubbles : [];
    const bubbles = rawBubbles
      .map((b, idx) => ({
        id: String(b.id ?? `b_${idx}`),
        original: String(b.original_text ?? b.originalText ?? b.text ?? "").trim(),
        translated: String(b.translated_text ?? b.translatedText ?? "").trim(),
      }))
      .filter((b) => b.original || b.translated);

    return NextResponse.json({
      success: true,
      originalUrl: `/api/uploads/translate/${origName}`,
      translatedUrl: saved
        ? `/api/uploads/translate/${outName}`
        : `/api/uploads/translate/${origName}`,
      bubbles,
      sourceLang,
      targetLang,
    });
  } catch (error) {
    console.error("[translate/image] Error:", error);
    return NextResponse.json(
      { error: "Lỗi hệ thống khi dịch hình ảnh." },
      { status: 500 }
    );
  }
}
