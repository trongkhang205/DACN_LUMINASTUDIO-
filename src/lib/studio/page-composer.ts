import crypto from "crypto";
import fs from "fs";
import path from "path";
import sharp, { type OverlayOptions, type Sharp } from "sharp";
import type { TextBubble } from "@/models/mangaStudio";
import {
  computePanelLayout,
  type ComposedPanelBounds,
  type PageLayoutTemplate,
} from "@/lib/studio/layout-geometry";

export type { ComposedPanelBounds, PageLayoutTemplate };

export interface ComposePageResult {
  imageUrl: string;
  rawImageUrl: string;
  width: number;
  height: number;
  panelBounds: ComposedPanelBounds[];
}

async function writeVerified(image: Sharp, file: string) {
  const temp=file+".tmp.jpg";
  try {
    await image.toFile(temp);
    await sharp(temp,{failOn:"warning"}).resize(1,1).toBuffer();
    await fs.promises.rename(temp,file);
  } finally { await fs.promises.unlink(temp).catch(()=>undefined); }
}
export async function validateStudioImage(url:string,userId:string) {
  const file=resolveLocalUpload(url);
  if (!file || !isStudioUploadOwnedByUser(url,userId)) throw new Error("Tệp trang không hợp lệ.");
  await sharp(file,{failOn:"warning"}).resize(1,1).toBuffer();
}

function resolveLocalUpload(imageUrl: string): string | null {
  const clean = (imageUrl || "").split("?")[0].trim();
  let rel = "";
  if (clean.startsWith("/api/uploads/")) rel = clean.slice("/api/uploads/".length);
  else if (clean.startsWith("/uploads/")) rel = clean.slice("/uploads/".length);
  else return null;

  const root = path.resolve(process.cwd(), "public", "uploads");
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep) || !fs.existsSync(abs)) return null;
  return abs;
}

/**
 * Kiểm tra 1 URL ảnh trong /uploads/studio/<folder>/ có thuộc đúng thư mục của userId hay không
 * (chống xóa nhầm tệp ảnh gốc của tác giả khác khi người dùng xóa bản Remix!).
 */
export function isStudioUploadOwnedByUser(imageUrl: string | null | undefined, userId: string): boolean {
  if (!imageUrl || !userId) return false;
  const clean = imageUrl.split("?")[0].trim();
  if (clean.includes("..") || clean.includes("\\") || clean.includes("\0")) return false;
  const folder = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "guest";
  let rel = "";
  if (clean.startsWith(`/api/uploads/studio/${folder}/`)) rel = clean.slice("/api/uploads/".length);
  else if (clean.startsWith(`/uploads/studio/${folder}/`)) rel = clean.slice("/uploads/".length);
  else return false;

  const userRoot = path.resolve(process.cwd(), "public", "uploads", "studio", folder);
  const abs = path.resolve(process.cwd(), "public", "uploads", rel);
  return abs.startsWith(userRoot + path.sep);
}

/**
 * Xóa an toàn 1 file ảnh cũ nằm trong public/uploads/studio/ (chống path traversal & cross-user delete).
 */
export function deleteStudioUploadSafely(imageUrl?: string | null, ownerUserId?: string): boolean {
  if (!imageUrl || typeof imageUrl !== "string") return false;
  if (ownerUserId && !isStudioUploadOwnedByUser(imageUrl, ownerUserId)) {
    return false;
  }
  const clean = imageUrl.split("?")[0].trim();
  if (clean.includes("..") || clean.includes("\\") || clean.includes("\0")) return false;
  let rel = "";
  if (clean.startsWith("/api/uploads/studio/")) rel = clean.slice("/api/uploads/".length);
  else if (clean.startsWith("/uploads/studio/")) rel = clean.slice("/uploads/".length);
  else return false;

  const studioRoot = path.resolve(process.cwd(), "public", "uploads", "studio");
  const uploadsRoot = path.resolve(process.cwd(), "public", "uploads");
  const abs = path.resolve(uploadsRoot, rel);
  const allowedRoot = ownerUserId
    ? path.resolve(studioRoot, ownerUserId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "guest")
    : studioRoot;
  if (!abs.startsWith(allowedRoot + path.sep)) return false;

  try {
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const realAbs = fs.realpathSync(abs);
      const realAllowed = fs.existsSync(allowedRoot) ? fs.realpathSync(allowedRoot) : allowedRoot;
      if (!realAbs.startsWith(realAllowed + path.sep)) return false;
      fs.unlinkSync(realAbs);
      return true;
    }
  } catch {
    // ignore cleanup errors
  }
  return false;
}

function escapeXml(text: string): string {
  return (text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  const limit = Math.max(8, maxCharsPerLine);

  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= limit) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 6);
}

/**
 * Vẽ lớp SVG bong bóng thoại chuẩn truyện tranh (hỗ trợ đầy đủ dấu tiếng Việt)
 * để dán trực tiếp lên ảnh thành phẩm composedImageUrl bằng Sharp.
 */
function buildSpeechBubblesSvg(pageW: number, pageH: number, bubbles: TextBubble[]): Buffer {
  const svgItems: string[] = [];

  for (const b of bubbles) {
    const rawText = (b.translatedText || b.originalText || "").trim();
    if (!rawText) continue;

    const bx = Math.max(8, Math.round((b.x / 100) * pageW));
    const by = Math.max(8, Math.round((b.y / 100) * pageH));
    const bw = Math.max(110, Math.min(pageW - bx - 8, Math.round((b.width / 100) * pageW)));
    const bh = Math.max(54, Math.min(pageH - by - 8, Math.round((b.height / 100) * pageH)));

    const shape = b.shape || "oval";
    const tail = b.tail || "none";
    const bgColor = b.backgroundColor || (shape === "caption" ? "#FEF9C3" : "#FFFFFF");
    const textColor = b.textColor || "#0F172A";
    const strokeColor = b.strokeColor || "#0F172A";
    const isSfx = shape === "sfx" || (b.bgOpacity !== undefined && b.bgOpacity <= 0.05);

    // Tính cỡ chữ vừa khít & tự co chiều cao bong bóng cho cân đối giống hệt Canvas renderer
    const baseFontSize = Math.max(15, Math.min(24, Math.round(bw / 11.5)));
    const approxChars = Math.max(9, Math.floor((bw - 36) / (baseFontSize * 0.58)));
    let lines = wrapTextLines(rawText, approxChars);
    let fontSize = baseFontSize;
    while (lines.length * (fontSize * 1.28) > bh - 22 && fontSize > 12) {
      fontSize -= 1;
      lines = wrapTextLines(rawText, Math.max(9, Math.floor((bw - 32) / (fontSize * 0.56))));
    }

    const lineHeight = Math.round(fontSize * 1.28);
    const totalTextH = lines.length * lineHeight;
    // [V37-M24] Giữ chiều cao tối thiểu khớp Canvas StudioBubbleOverlay (không bị co quá dẹt gây lệch preview/export)
    const snugBh = isSfx
      ? bh
      : Math.max(Math.round(bh * 0.72), Math.min(bh, totalTextH + (shape === "caption" ? 30 : 46)));
    const cx = bx + bw / 2;
    const cy = by + snugBh / 2;
    const rx = bw / 2;
    const ry = snugBh / 2;
    const startY = Math.round(cy - totalTextH / 2 + fontSize * 0.82);

    if (!isSfx) {
      const isWhisper = shape === "whisper";
      const strokeW = shape === "shout" ? 3.2 : isWhisper ? 1.8 : 2.6;
      const dash = isWhisper ? ` stroke-dasharray="5,4"` : "";
      const bubbleOpacity = isWhisper ? "0.90" : "0.97";

      // Đuôi thoại sắc nét (vẽ trước để thân bong bóng đè mối nối)
      if (tail !== "none" && shape !== "caption") {
        let pts = "";
        if (tail === "bottom-left") {
          pts = `${bx + bw * 0.25},${by + snugBh * 0.84} ${bx + bw * 0.12},${by + snugBh + 20} ${bx + bw * 0.42},${by + snugBh * 0.9}`;
        } else if (tail === "bottom-right") {
          pts = `${bx + bw * 0.58},${by + snugBh * 0.9} ${bx + bw * 0.88},${by + snugBh + 20} ${bx + bw * 0.75},${by + snugBh * 0.84}`;
        } else if (tail === "top-left") {
          pts = `${bx + bw * 0.25},${by + snugBh * 0.16} ${bx + bw * 0.12},${by - 20} ${bx + bw * 0.42},${by + snugBh * 0.1}`;
        } else if (tail === "top-right") {
          pts = `${bx + bw * 0.58},${by + snugBh * 0.1} ${bx + bw * 0.88},${by - 20} ${bx + bw * 0.75},${by + snugBh * 0.16}`;
        }
        if (pts) {
          svgItems.push(
            `<polygon points="${pts}" fill="${escapeXml(bgColor)}" stroke="${escapeXml(strokeColor)}" stroke-width="${strokeW}" stroke-linejoin="round"${dash} />`
          );
        }
      }

      if (shape === "caption") {
        svgItems.push(
          `<rect x="${bx}" y="${by}" width="${bw}" height="${snugBh}" rx="8" ry="8" fill="${escapeXml(bgColor)}" fill-opacity="0.96" stroke="${escapeXml(strokeColor)}" stroke-width="${strokeW}" />`
        );
      } else if (shape === "shout") {
        const spikes = 14;
        const polyPts: string[] = [];
        for (let s = 0; s < spikes * 2; s++) {
          const angle = (s * Math.PI) / spikes;
          const factor = s % 2 === 0 ? 1.06 : 0.84;
          polyPts.push(`${(cx + Math.cos(angle) * rx * factor).toFixed(1)},${(cy + Math.sin(angle) * ry * factor).toFixed(1)}`);
        }
        svgItems.push(
          `<polygon points="${polyPts.join(" ")}" fill="${escapeXml(bgColor)}" fill-opacity="0.97" stroke="${escapeXml(strokeColor)}" stroke-width="${strokeW}" stroke-linejoin="round" />`
        );
      } else if (shape === "cloud") {
        // [V37-M24] Đám mây suy nghĩ có múi cong giống hệt Canvas & StudioBubbleOverlay
        const bumps = 10;
        const cmds: string[] = [];
        for (let bIdx = 0; bIdx < bumps; bIdx++) {
          const a1 = (bIdx * Math.PI * 2) / bumps;
          const a2 = ((bIdx + 1) * Math.PI * 2) / bumps;
          const am = (a1 + a2) / 2;
          const x1 = cx + Math.cos(a1) * rx * 0.86;
          const y1 = cy + Math.sin(a1) * ry * 0.86;
          const xm = cx + Math.cos(am) * rx * 1.08;
          const ym = cy + Math.sin(am) * ry * 1.08;
          const x2 = cx + Math.cos(a2) * rx * 0.86;
          const y2 = cy + Math.sin(a2) * ry * 0.86;
          if (bIdx === 0) cmds.push(`M ${x1.toFixed(1)},${y1.toFixed(1)}`);
          cmds.push(`Q ${xm.toFixed(1)},${ym.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`);
        }
        cmds.push("Z");
        svgItems.push(
          `<path d="${cmds.join(" ")}" fill="${escapeXml(bgColor)}" fill-opacity="0.96" stroke="${escapeXml(strokeColor)}" stroke-width="${strokeW}" stroke-linejoin="round" />`
        );
      } else {
        // Bầu dục chuẩn truyện tranh (oval / whisper)
        svgItems.push(
          `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${escapeXml(bgColor)}" fill-opacity="${bubbleOpacity}" stroke="${escapeXml(strokeColor)}" stroke-width="${strokeW}"${dash} />`
        );
      }
    }

    const tspans = lines
      .map(
        (line, i) =>
          `<tspan x="${cx}" y="${startY + i * lineHeight}">${escapeXml(line)}</tspan>`
      )
      .join("");

    if (isSfx) {
      svgItems.push(
        `<text text-anchor="middle" font-family="Segoe UI, Arial, DejaVu Sans, sans-serif" font-size="${fontSize + 4}" font-weight="900" font-style="italic" fill="#E91E8C" stroke="#FFFFFF" stroke-width="4" paint-order="stroke">${tspans}</text>`
      );
    } else if (shape === "whisper") {
      svgItems.push(
        `<text text-anchor="middle" font-family="Segoe UI, Arial, DejaVu Sans, sans-serif" font-size="${Math.max(12, fontSize - 2)}" font-weight="600" font-style="italic" fill="${escapeXml(textColor)}">${tspans}</text>`
      );
    } else {
      svgItems.push(
        `<text text-anchor="middle" font-family="Segoe UI, Arial, DejaVu Sans, sans-serif" font-size="${fontSize}" font-weight="700" fill="${escapeXml(textColor)}">${tspans}</text>`
      );
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pageW}" height="${pageH}" viewBox="0 0 ${pageW} ${pageH}">${svgItems.join("")}</svg>`;
  return Buffer.from(svg, "utf-8");
}

/**
 * Lưu ảnh thành phẩm đã gắn trọn vẹn bong bóng thoại từ Canvas Editor (/studio) xuống ổ đĩa
 * dạng JPEG tối ưu (mozjpeg quality 90 -> nhẹ hơn PNG 5-7x nhưng giữ nét chữ hoàn hảo).
 */
export async function saveRenderedCanvasImage(dataUrl: string, userId: string): Promise<string> {
  const match = (dataUrl || "").match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) {
    throw new Error("Định dạng ảnh kết xuất từ Canvas không hợp lệ.");
  }
  const rawBuffer = Buffer.from(match[2], "base64");
  if (rawBuffer.length < 256 || rawBuffer.length > 25 * 1024 * 1024) {
    throw new Error("Kích thước ảnh kết xuất không hợp lệ (tối đa 25MB).");
  }

  const folder = (userId || "guest").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "guest";
  const outDir = path.join(process.cwd(), "public", "uploads", "studio", folder);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const fileName = `comic_final_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.jpg`;
  const absOut = path.join(outDir, fileName);

  await sharp(rawBuffer)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(absOut);

  return `/api/uploads/studio/${folder}/${fileName}`;
}

/**
 * Ghép các khung tranh (Panels) bằng Sharp C++ thành:
 * 1. rawImageUrl: Ảnh ghép khung tranh sạch chưa có chữ (làm nền mở lại Canvas biên tập không bị in đè 2 lớp).
 * 2. imageUrl: Ảnh thành phẩm ĐÃ IN SẴN BONG BÓNG THOẠI (nếu có bubbles) để đọc ngay tại Kho & Cộng đồng!
 */
export async function composeComicPageImage(input: {
  panelImageUrls: string[];
  layout: PageLayoutTemplate;
  direction?: "ltr" | "rtl";
  userId: string;
  bubbles?: TextBubble[];
  stableKey?: string;
}): Promise<ComposePageResult> {
  const localFiles = input.panelImageUrls
    .map((u) => resolveLocalUpload(u))
    .filter((p): p is string => Boolean(p));

  if (localFiles.length !== input.panelImageUrls.length) {
    throw new Error("Có khung ảnh chưa tải được. Hãy kiểm tra lại trước khi ghép trang.");
  }
  if (localFiles.length === 0) {
    throw new Error("Cần ít nhất 1 khung tranh đã vẽ để ghép thành trang truyện.");
  }

  const count = localFiles.length;
  const border = 4;
  const { pageW, pageH, rects, panelBounds } = computePanelLayout(count, input.layout, input.direction);

  const composites: OverlayOptions[] = [];


  for (let i = 0; i < Math.min(localFiles.length, rects.length); i++) {
    const rect = rects[i];
    const innerW = Math.max(64, rect.width - border * 2);
    const innerH = Math.max(64, rect.height - border * 2);

    const resizedPanel = await sharp(localFiles[i])
      .resize(innerW, innerH, { fit: "cover", position: "attention" })
      .extend({
        top: border,
        bottom: border,
        left: border,
        right: border,
        background: { r: 15, g: 23, b: 42, alpha: 1 },
      })
      .jpeg({ quality: 90 })
      .toBuffer();

    composites.push({
      input: resizedPanel,
      left: rect.left,
      top: rect.top,
    });

  }

  const folder = (input.userId || "guest").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "guest";
  const outDir = path.join(process.cwd(), "public", "uploads", "studio", folder);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const safeStable =
    input.stableKey && /^[a-zA-Z0-9_-]{4,120}$/.test(input.stableKey) ? input.stableKey : null;
  const stamp = safeStable ?? `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const rawFileName = `comic_raw_${stamp}.jpg`;
  const absRawOut = path.join(outDir, rawFileName);

  // 1. Lưu ảnh nền sạch (chưa in bóng thoại) để mở lại biên tập không bị in đè 2 lớp
  await writeVerified(sharp({
    create: {
      width: pageW,
      height: pageH,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite(composites)
    .jpeg({ quality: 90, mozjpeg: true })
    ,absRawOut);

  const rawImageUrl = `/api/uploads/studio/${folder}/${rawFileName}`;

  // 2. Nếu có bóng thoại -> dán lớp SVG bóng thoại sắc nét lên ảnh thành phẩm ngay lập tức!
  const validBubbles = (input.bubbles || []).filter((b) =>
    Boolean((b.translatedText || b.originalText || "").trim())
  );
  if (validBubbles.length > 0) {
    try {
      const finalFileName = `comic_page_${stamp}.jpg`;
      const absFinalOut = path.join(outDir, finalFileName);
      const svgOverlay = buildSpeechBubblesSvg(pageW, pageH, validBubbles);

      await writeVerified(sharp(absRawOut)
        .composite([{ input: svgOverlay, left: 0, top: 0 }])
        .jpeg({ quality: 90, mozjpeg: true })
        ,absFinalOut);

      return {
        imageUrl: `/api/uploads/studio/${folder}/${finalFileName}`,
        rawImageUrl,
        width: pageW,
        height: pageH,
        panelBounds,
      };
    } catch (svgErr) {
      throw svgErr;
    }
  }

  return {
    imageUrl: rawImageUrl,
    rawImageUrl,
    width: pageW,
    height: pageH,
    panelBounds,
  };
}
