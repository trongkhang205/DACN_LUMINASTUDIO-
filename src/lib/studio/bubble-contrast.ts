import type { TextBubble } from "@/models/mangaStudio";

export function computeBgLuminance(bgColor?: [number, number, number] | null): number {
  if (!Array.isArray(bgColor) || bgColor.length < 3) return 255;
  const r = Number(bgColor[0]);
  const g = Number(bgColor[1]);
  const b = Number(bgColor[2]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function isHexDark(hex?: string | null): boolean {
  if (!hex || typeof hex !== "string") return false;
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length !== 3 && clean.length !== 6) return false;
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return 0.299 * r + 0.587 * g + 0.114 * b < 95;
}

export interface ResolvedBubbleVisual {
  isDarkBg: boolean;
  isFloating: boolean;
  hasOpaqueBackdrop: boolean;
  textColor: string;
  strokeColor: string;
  needsTextStroke: boolean;
}

/**
 * Chuẩn hóa màu chữ + viền chữ (stroke) đồng bộ 100% giữa:
 * - Python typesetter.py
 * - StudioBubbleOverlay (chế độ chỉnh sửa Canvas)
 * - canvas-renderer.ts (khi bấm "Áp dụng vào ảnh" & "Lưu trang")
 * Đảm bảo chữ trên nền Manga màu tối / chữ nổi ngoài bóng thoại LUÔN sắc nét, không bao giờ bị chìm màu đen!
 */
export function resolveBubbleVisualStyle(
  bubble: Partial<TextBubble>,
  hasInpaintedBg: boolean
): ResolvedBubbleVisual {
  const shape = bubble.shape;
  const isSfx = shape === "sfx";
  const isFloating = bubble.inBubble === false;
  const bgLum = computeBgLuminance(bubble.bgColor);
  const isDarkBg = bgLum < 125;

  const opacity = isSfx
    ? 0
    : hasInpaintedBg && bubble.bgOpacity === undefined && !shape
      ? 0
      : bubble.bgOpacity ?? (shape === "caption" ? 0.96 : shape ? 0.95 : 0);

  const hasOpaqueBackdrop =
    !isSfx &&
    opacity > 0.15 &&
    Boolean(bubble.backgroundColor) &&
    bubble.backgroundColor !== "transparent";

  let textColor = bubble.textColor || (isDarkBg && !hasOpaqueBackdrop ? "#fcfcff" : "#14141a");

  // Bảo vệ chống chữ đen chìm trên nền tối trong suốt (vd từ dữ liệu cache cũ gán cứng #14141A / #0f172a)
  if (!hasOpaqueBackdrop && isDarkBg && isHexDark(textColor)) {
    textColor = "#fcfcff";
  }

  const textIsDark = isHexDark(textColor);
  const defaultStroke = textIsDark ? "#ffffff" : "#0f172a";
  const strokeColor =
    bubble.strokeColor && bubble.strokeColor !== "transparent"
      ? bubble.strokeColor
      : defaultStroke;

  const needsTextStroke =
    isSfx ||
    (!hasOpaqueBackdrop && (isFloating || isDarkBg)) ||
    (typeof bubble.strokeWidth === "number" && bubble.strokeWidth > 0);

  return {
    isDarkBg,
    isFloating,
    hasOpaqueBackdrop,
    textColor,
    strokeColor,
    needsTextStroke,
  };
}

/**
 * Tính cỡ chữ tối ưu để toàn bộ câu dịch lọt gọn 100% bên trong hộp (boxW x boxH px trên màn hình)
 * mà KHÔNG bị cắt dòng đầu / dòng cuối trên Canvas!
 */
export function computeAutoFitDomFontSize(
  text: string,
  boxW: number,
  boxH: number,
  preferredMaxPx: number,
  isTightBox: boolean
): number {
  const clean = (text || "").trim();
  if (!clean || boxW <= 12 || boxH <= 12) return Math.max(8, Math.min(14, preferredMaxPx));

  const padX = isTightBox ? Math.max(6, boxW * 0.08) : Math.max(12, boxW * 0.16);
  const padY = isTightBox ? Math.max(4, boxH * 0.08) : Math.max(10, boxH * 0.16);
  const availW = Math.max(16, boxW - padX * 2);
  const availH = Math.max(14, boxH - padY * 2);

  const words = clean.split(/\s+/).filter(Boolean);
  const maxPx = Math.max(9, Math.min(preferredMaxPx, Math.floor(availH * 0.65), 26));
  const minPx = 7.5;

  // Chiều rộng trung bình 1 ký tự chữ in đậm tiếng Anh/Việt (~0.58em)
  const charWidthFactor = 0.59;
  const lineHeightFactor = 1.18;

  for (let fs = maxPx; fs >= minPx; fs -= 0.5) {
    const charsPerLine = Math.max(2, Math.floor(availW / (fs * charWidthFactor)));
    let lines = 1;
    let curLen = 0;

    for (const w of words) {
      const wLen = w.length;
      if (wLen > charsPerLine) {
        if (curLen > 0) lines += 1;
        lines += Math.ceil(wLen / charsPerLine) - 1;
        curLen = wLen % charsPerLine || charsPerLine;
      } else if (curLen === 0) {
        curLen = wLen;
      } else if (curLen + 1 + wLen <= charsPerLine) {
        curLen += 1 + wLen;
      } else {
        lines += 1;
        curLen = wLen;
      }
    }

    const estH = lines * fs * lineHeightFactor;
    if (estH <= availH) {
      return Math.round(fs * 2) / 2;
    }
  }

  return minPx;
}
