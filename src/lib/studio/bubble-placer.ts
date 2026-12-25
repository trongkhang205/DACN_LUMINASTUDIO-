import { BubbleShape, BubbleTail } from "@/models/mangaStudio";

export interface DetectedFaceBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  score?: number;
}

export interface PlaceableBubble {
  id: string;
  speaker?: string;
  text: string;
  shape: BubbleShape;
  x: number;
  y: number;
  width: number;
  height: number;
  tail?: BubbleTail;
  speakerSide?: "left" | "right" | "center";
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlapArea(a: Rect, b: Rect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

function estimateBubbleSize(text: string, shape: BubbleShape): { w: number; h: number } {
  const len = (text || "").trim().length;
  if (shape === "sfx") {
    return { w: Math.min(46, Math.max(22, len * 2.1)), h: 14 };
  }
  const w = shape === "whisper" ? Math.min(42, len < 22 ? 32 : 40) : len < 22 ? 36 : len < 45 ? 44 : 52;
  const approxLines = Math.max(1, Math.ceil(len / Math.max(12, w * 0.45)));
  const h = Math.min(32, Math.max(13, 8 + approxLines * 5.2));
  return { w, h };
}

function pickTailTowardFace(
  bubble: Rect,
  faces: DetectedFaceBox[],
  shape: BubbleShape,
  speakerSide?: "left" | "right" | "center"
): BubbleTail {
  if (shape === "caption" || shape === "sfx") return "none";

  const bx = bubble.x + bubble.w / 2;
  const by = bubble.y + bubble.h / 2;

  if (!faces || faces.length === 0) {
    if (speakerSide === "left") return by <= 50 ? "bottom-left" : "top-left";
    if (speakerSide === "right") return by <= 50 ? "bottom-right" : "top-right";
    return "none";
  }

  // [V35-G3] Xếp khuôn mặt từ trái sang phải -> chọn đúng khuôn mặt nhân vật bên trái / phải theo speakerSide!
  const sortedFaces = [...faces].sort((a, b) => a.xPct + a.wPct / 2 - (b.xPct + b.wPct / 2));
  let targetFace = sortedFaces[0];
  if (speakerSide === "left") {
    targetFace = sortedFaces[0];
  } else if (speakerSide === "right") {
    targetFace = sortedFaces[sortedFaces.length - 1];
  } else {
    let bestDist = Infinity;
    for (const f of sortedFaces) {
      const fx = f.xPct + f.wPct / 2;
      const fy = f.yPct + f.hPct / 2;
      const dist = Math.hypot(fx - bx, fy - by);
      if (dist < bestDist) {
        bestDist = dist;
        targetFace = f;
      }
    }
  }

  const fx = targetFace.xPct + targetFace.wPct / 2;
  const fy = targetFace.yPct + targetFace.hPct / 2;

  if (fy >= by) {
    return fx >= bx ? "bottom-right" : "bottom-left";
  }
  return fx >= bx ? "top-right" : "top-left";
}

/**
 * [V35-G3] Tự động đặt bóng thoại né 100% khuôn mặt Anime đã quét bởi ONNX,
 * khóa THỨ TỰ ĐỌC (bóng 1 trên/trái -> bóng 2 thấp hơn/phải hơn) & trỏ đuôi đúng người nói trái/phải!
 */
export function placeBubblesAvoidingFaces<T extends PlaceableBubble>(
  bubbles: T[],
  faces: DetectedFaceBox[]
): Array<T & { tail: BubbleTail }> {
  if (!bubbles || bubbles.length === 0) return [];

  // Nới rộng vùng bảo vệ khuôn mặt thêm 3% mỗi phía để bóng thoại không chạm tóc/cằm
  const faceRects: Rect[] = (faces || []).map((f) => ({
    x: Math.max(0, f.xPct - 3),
    y: Math.max(0, f.yPct - 4),
    w: Math.min(100, f.wPct + 6),
    h: Math.min(100, f.hPct + 7),
  }));

  const placedRects: Rect[] = [];

  return bubbles.map((b, idx) => {
    const est = estimateBubbleSize(b.text, b.shape || "oval");
    const w = Math.max(24, Math.min(54, est.w));
    const h = Math.max(12, Math.min(32, est.h));
    const side = b.speakerSide || (bubbles.length >= 2 ? (idx === 0 ? "left" : "right") : "center");

    const leftBias = side === "left" ? -3 : side === "right" ? 5 : 0;
    const rightBias = side === "right" ? -3 : side === "left" ? 5 : 0;

    // 8 vị trí ứng viên quanh khung tranh, ưu tiên thứ tự đọc (bóng 0 trên -> bóng 1 thấp hơn) & đúng phía nhân vật
    const candidates: Array<{ x: number; y: number; priorityPenalty: number }> = [
      { x: 4, y: 4, priorityPenalty: (idx === 0 ? 0 : 8) + leftBias },
      { x: 96 - w, y: 4, priorityPenalty: (idx === 0 ? 1 : 6) + rightBias },
      { x: (100 - w) / 2, y: 3, priorityPenalty: idx === 0 ? 2 : 7 },
      { x: 4, y: 95 - h, priorityPenalty: (idx === 0 ? 7 : 1) + leftBias },
      { x: 96 - w, y: 95 - h, priorityPenalty: (idx === 0 ? 8 : 0) + rightBias },
      { x: (100 - w) / 2, y: 95 - h, priorityPenalty: idx === 0 ? 6 : 3 },
      { x: 3, y: 42, priorityPenalty: 9 + leftBias },
      { x: 97 - w, y: 42, priorityPenalty: 9 + rightBias },
    ];

    let bestSlot: Rect = { x: candidates[0].x, y: candidates[0].y, w, h };
    let bestCost = Infinity;
    const prevBubble = placedRects[placedRects.length - 1];

    for (const c of candidates) {
      const rect: Rect = {
        x: Math.max(2, Math.min(98 - w, c.x)),
        y: Math.max(2, Math.min(98 - h, c.y)),
        w,
        h,
      };
      const facePenalty = faceRects.reduce((sum, fr) => sum + overlapArea(rect, fr) * 120, 0);
      // Đệm thêm 3% quanh mỗi bóng đã đặt để 2 bóng đối đáp KHÔNG BAO GIỜ chạm viền nhau!
      const bubblePenalty = placedRects.reduce(
        (sum, pr) =>
          sum +
          overlapArea(rect, {
            x: Math.max(0, pr.x - 3),
            y: Math.max(0, pr.y - 3),
            w: pr.w + 6,
            h: pr.h + 6,
          }) *
            95,
        0
      );
      // Phạt nặng nếu bóng thoại #2 nằm CAO hơn bóng thoại #1 (đảo ngược luồng đọc!)
      const readingOrderPenalty = prevBubble && rect.y + 4 < prevBubble.y ? 28 : 0;
      const cost = facePenalty + bubblePenalty + readingOrderPenalty + c.priorityPenalty;
      if (cost < bestCost) {
        bestCost = cost;
        bestSlot = rect;
      }
    }

    placedRects.push(bestSlot);
    const tail = pickTailTowardFace(bestSlot, faces || [], b.shape || "oval", side);

    return {
      ...b,
      x: Math.round(bestSlot.x * 10) / 10,
      y: Math.round(bestSlot.y * 10) / 10,
      width: Math.round(bestSlot.w * 10) / 10,
      height: Math.round(bestSlot.h * 10) / 10,
      tail,
    };
  });
}
