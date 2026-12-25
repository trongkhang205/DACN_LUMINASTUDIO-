import { graphemes,layoutDialogue } from "./canvas-quality";
import { TextBubble } from "@/models/mangaStudio";
import { resolveBubbleVisualStyle } from "@/lib/studio/bubble-contrast";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(255, 255, 255, ${alpha})`;
}

function drawBubbleShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bubble: TextBubble,
  hasInpaintedBg: boolean
) {
  const shape = bubble.shape || "oval";
  const defaultOpacity =
    shape === "sfx"
      ? 0
      : hasInpaintedBg && bubble.bgOpacity === undefined && !bubble.shape
      ? 0
      : bubble.bgOpacity ?? (shape === "caption" ? 0.96 : shape === "whisper" ? 0.90 : 0.95);

  if (shape === "sfx" || defaultOpacity <= 0.01) return;

  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const fill = hexToRgba(bubble.backgroundColor || "#ffffff", defaultOpacity);
  const stroke = bubble.strokeColor || "#0f172a";
  const borderWidth = shape === "whisper"
    ? Math.max(1.5, Math.round(Math.min(w, h) * 0.018))
    : Math.max(2, Math.round(Math.min(w, h) * 0.025));

  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = borderWidth;
  ctx.lineJoin = "round";
  if (shape === "whisper") {
    ctx.setLineDash([Math.max(5, Math.round(borderWidth * 3)), Math.max(4, Math.round(borderWidth * 2.5))]);
  }

  // Draw optional speech tail first so body covers seam cleanly
  const tail = bubble.tail || "none";
  if (tail !== "none" && shape !== "caption") {
    const tailSize = Math.max(12, Math.min(w, h) * 0.24);
    ctx.beginPath();
    if (tail === "bottom-left") {
      ctx.moveTo(x + w * 0.25, y + h * 0.82);
      ctx.lineTo(x + w * 0.1, y + h + tailSize * 0.8);
      ctx.lineTo(x + w * 0.42, y + h * 0.88);
    } else if (tail === "bottom-right") {
      ctx.moveTo(x + w * 0.58, y + h * 0.88);
      ctx.lineTo(x + w * 0.9, y + h + tailSize * 0.8);
      ctx.lineTo(x + w * 0.75, y + h * 0.82);
    } else if (tail === "top-left") {
      ctx.moveTo(x + w * 0.25, y + h * 0.18);
      ctx.lineTo(x + w * 0.1, y - tailSize * 0.8);
      ctx.lineTo(x + w * 0.42, y + h * 0.12);
    } else if (tail === "top-right") {
      ctx.moveTo(x + w * 0.58, y + h * 0.12);
      ctx.lineTo(x + w * 0.9, y - tailSize * 0.8);
      ctx.lineTo(x + w * 0.75, y + h * 0.18);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.beginPath();
  if (shape === "oval" || shape === "whisper") {
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  } else if (shape === "caption") {
    const r = Math.min(10, w * 0.08, h * 0.08);
    ctx.roundRect(x, y, w, h, r);
  } else if (shape === "shout") {
    const spikes = 14;
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i * Math.PI) / spikes;
      const factor = i % 2 === 0 ? 1.06 : 0.84;
      const px = cx + Math.cos(angle) * rx * factor;
      const py = cy + Math.sin(angle) * ry * factor;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === "cloud") {
    const bumps = 10;
    for (let i = 0; i < bumps; i++) {
      const a1 = (i * Math.PI * 2) / bumps;
      const a2 = ((i + 1) * Math.PI * 2) / bumps;
      const am = (a1 + a2) / 2;
      const x1 = cx + Math.cos(a1) * rx * 0.86;
      const y1 = cy + Math.sin(a1) * ry * 0.86;
      const xm = cx + Math.cos(am) * rx * 1.08;
      const ym = cy + Math.sin(am) * ry * 1.08;
      const x2 = cx + Math.cos(a2) * rx * 0.86;
      const y2 = cy + Math.sin(a2) * ry * 0.86;
      if (i === 0) ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(xm, ym, x2, y2);
    }
    ctx.closePath();
  }

  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export interface RenderCanvasOptions {
  hasInpaintedBg?: boolean;
  outputMime?: "image/png" | "image/jpeg";
  quality?: number;
  onOverflow?: (id:string)=>void;
}

/**
 * Kết xuất toàn bộ bóng thoại (chữ tiếng Việt, 5 kiểu khung, đuôi trỏ, viền SFX)
 * trực tiếp lên ảnh nền ở độ phân giải gốc (WYSIWYG 100%).
 */
export async function renderBubblesToDataUrl(
  baseImageUrl: string,
  bubbles: TextBubble[],
  options: RenderCanvasOptions = {}
): Promise<string> {
  const img = await loadImage(baseImageUrl);
  await document.fonts?.ready;
  const w = img.naturalWidth || img.width || 1000;
  const h = img.naturalHeight || img.height || 1400;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.drawImage(img, 0, 0, w, h);

  // Scale reference: displayed canvas is ~800px tall on desktop, scale font proportionally to natural resolution
  const fontScale = Math.max(1, h / 780);

  for (const bubble of bubbles) {
    const bx = (bubble.x / 100) * w;
    const by = (bubble.y / 100) * h;
    const bw = Math.max(24, (bubble.width / 100) * w);
    const bh = Math.max(20, (bubble.height / 100) * h);

    drawBubbleShape(ctx, bx, by, bw, bh, bubble, Boolean(options.hasInpaintedBg));

    const text = (bubble.translatedText || "").trim();
    if (!text) continue;

    const visual = resolveBubbleVisualStyle(bubble, Boolean(options.hasInpaintedBg));
    const isTightBox = !visual.hasOpaqueBackdrop || visual.isFloating;
    const padX = isTightBox ? bw * 0.06 : bubble.shape === "caption" ? bw * 0.08 : bw * 0.14;
    const padY = isTightBox ? bh * 0.06 : bubble.shape === "caption" ? bh * 0.08 : bh * 0.14;
    const innerW = Math.max(16, bw - padX * 2);
    const innerH = Math.max(16, bh - padY * 2);

    const family =
      bubble.fontFamily ||
      "'Be Vietnam Pro', 'Segoe UI', 'Noto Sans', Arial, sans-serif";
    const scaledPref = Math.round((bubble.fontSize || 14) * fontScale);
    const preferred=Math.min(scaledPref,Math.max(12,Math.round(innerH*0.65)));
    const fontStylePrefix = bubble.shape === "whisper" ? "italic 600" : "700";
    const font=(size:number)=>fontStylePrefix+" "+size+"px "+family;
    await document.fonts?.load(font(preferred),text).catch(()=>undefined);
    const {lines,size:fontSize,pitch:lineHeight,overflow}=layoutDialogue(text,innerW,innerH,preferred,
      Math.max(9,Math.round(8*fontScale)),(s,size)=>{
        if(ctx.font!==font(size)) ctx.font=font(size);
        return ctx.measureText(s).width;
      },bubble.vertical);
    if(overflow) options.onOverflow?.(bubble.id);

    ctx.save();
    ctx.font = `${fontStylePrefix} ${fontSize}px ${family}`;
    ctx.textBaseline = "middle";
    const align = bubble.alignment || "center";
    ctx.textAlign = align;

    const totalTextH = lines.length * lineHeight;
    let startY = by + (bh - totalTextH) / 2 + lineHeight / 2;
    const anchorX =
      align === "left"
        ? bx + padX
        : align === "right"
        ? bx + bw - padX
        : bx + bw / 2;

    const strokeW =
      bubble.strokeWidth ??
      (visual.needsTextStroke ? Math.max(3, Math.round(fontSize * 0.16)) : 0);
    const strokeCol = visual.strokeColor;
    const fillCol = visual.textColor;

    const paint=(line:string,x:number,y:number)=>{
      if(strokeW>0){
        ctx.strokeStyle=strokeCol;
        ctx.lineWidth=strokeW;
        ctx.lineJoin="round";
        ctx.strokeText(line,x,y);
      }
      ctx.fillStyle=fillCol;
      ctx.fillText(line,x,y);
    };
    if(bubble.vertical){
      ctx.textAlign="center";
      lines.forEach((column,i)=>{
        const x=bx+bw/2+((lines.length-1)/2-i)*lineHeight;
        graphemes(column).forEach((glyph,j)=>paint(glyph,x,by+padY+(j+0.5)*lineHeight));
      });
    }else for(const line of lines){
      paint(line,anchorX,startY);
      startY+=lineHeight;
    }
    ctx.restore();
  }

  return canvas.toDataURL(options.outputMime || "image/png", options.quality ?? 0.94);
}
