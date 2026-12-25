import type { BubbleShape, BubbleTail, TextBubble } from "@/models/mangaStudio";
import type {
  BreathEmotionCue,
  CombatBreathingPhase,
  FacingDirection,
  StoredMangakaMeta,
} from "@/lib/studio/mangaka-director";
import { computePanelLayout } from "@/lib/studio/layout-geometry";

export interface StoredPanelBounds {
  panelNumber: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface StoredPanelBubble {
  speaker?: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  shape?: BubbleShape;
  tail?: BubbleTail;
  breathCue?: BreathEmotionCue;
  speakerSide?: "left" | "right" | "center";
}

export interface StoredPanelDraft {
  faces?: import("./bubble-placer").DetectedFaceBox[];
  panelNumber?: number;
  sceneDescriptionVi?: string;
  imagePromptEn?: string;
  cameraShot?: string;
  charactersInPanel?: string[];
  bubbles?: StoredPanelBubble[];
  imageUrl?: string | null;
  providerUsed?: string | null;
  seed?: number | null;
  isSilentPanel?: boolean;
  combatPhase?: CombatBreathingPhase | null;
  facingDirection?: FacingDirection;
  physicalStateVi?: string;
}

export interface StoredPageSnapshot {
  title?: string;
  layoutTemplate?: string;
  composedImageUrl: string | null;
  rawComposedUrl: string | null;
  panels: StoredPanelDraft[];
  canvasBubbles: TextBubble[] | null;
  panelBounds: StoredPanelBounds[] | null;
  savedAt: string;
}

export interface ParsedStudioPagePayload {
  panels: StoredPanelDraft[];
  rawComposedUrl: string | null;
  canvasBubbles: TextBubble[] | null;
  panelBounds: StoredPanelBounds[] | null;
  previousSnapshot: StoredPageSnapshot | null;
  mangakaMeta?: StoredMangakaMeta | null;
}

export function computeFallbackPanelBounds(count: number, tpl: string): StoredPanelBounds[] {
  return computePanelLayout(count, tpl).panelBounds;
}

export function mapPanelsToCanvasBubbles(
  panels: StoredPanelDraft[],
  bounds: StoredPanelBounds[]
): TextBubble[] {
  const rendered = panels.filter((p) => Boolean(p?.imageUrl));
  const source = rendered.length > 0 ? rendered : panels;
  const result: TextBubble[] = [];
  let order = 1;

  source.forEach((panel, idx) => {
    const rect = bounds[idx];
    if (!rect) return;
    (panel.bubbles || []).forEach((b) => {
      const text = (b?.text || "").trim();
      if (!text) return;
      const absX = rect.xPct + (b.x / 100) * rect.wPct;
      const absY = rect.yPct + (b.y / 100) * rect.hPct;
      const absW = Math.max(14, Math.min(rect.wPct * 0.88, (b.width / 100) * rect.wPct));
      const absH = Math.max(5.5, Math.min(rect.hPct * 0.42, (b.height / 100) * rect.hPct));

      result.push({
        id: `comic_b_${idx}_${order}`,
        x: Math.round(absX * 10) / 10,
        y: Math.round(absY * 10) / 10,
        width: Math.round(absW * 10) / 10,
        height: Math.round(absH * 10) / 10,
        readingOrder: order++,
        originalText: panel.sceneDescriptionVi || "",
        translatedText: text,
        fontSize: 14,
        alignment: "center",
        textColor: "#0f172a",
        backgroundColor: b.shape === "caption" ? "#fef9c3" : "#ffffff",
        bgOpacity: b.shape === "sfx" ? 0 : 0.96,
        strokeColor: b.shape === "sfx" ? "#ffffff" : "#0f172a",
        shape: b.shape || "oval",
        tail: b.tail || (b.shape === "caption" || b.shape === "sfx" ? "none" : "bottom-left"),
        speaker: b.speaker,
      });
    });
  });

  return result;
}

/**
 * Tương thích ngược 100%: đọc được cả định dạng cũ (mảng PanelDraft[]) lẫn định dạng v2
 * (lưu kèm ảnh nền sạch rawComposedUrl + mảng bóng thoại canvasBubbles đã sửa trên Canvas).
 */
export function parseStudioPagePayload(panelsJson?: string | null): ParsedStudioPagePayload {
  if (!panelsJson) {
    return {
      panels: [],
      rawComposedUrl: null,
      canvasBubbles: null,
      panelBounds: null,
      previousSnapshot: null,
    };
  }
  try {
    const parsed = JSON.parse(panelsJson);
    if (Array.isArray(parsed)) {
      return {
        panels: parsed as StoredPanelDraft[],
        rawComposedUrl: null,
        canvasBubbles: null,
        panelBounds: null,
        previousSnapshot: null,
      };
    }
    if (parsed && typeof parsed === "object") {
      const rawPrev = parsed.previousSnapshot;
      const previousSnapshot: StoredPageSnapshot | null =
        rawPrev && typeof rawPrev === "object"
          ? {
              title: typeof rawPrev.title === "string" ? rawPrev.title : undefined,
              layoutTemplate:
                typeof rawPrev.layoutTemplate === "string" ? rawPrev.layoutTemplate : undefined,
              composedImageUrl:
                typeof rawPrev.composedImageUrl === "string" ? rawPrev.composedImageUrl : null,
              rawComposedUrl:
                typeof rawPrev.rawComposedUrl === "string" ? rawPrev.rawComposedUrl : null,
              panels: Array.isArray(rawPrev.panels) ? (rawPrev.panels as StoredPanelDraft[]) : [],
              canvasBubbles: Array.isArray(rawPrev.canvasBubbles)
                ? (rawPrev.canvasBubbles as TextBubble[])
                : null,
              panelBounds: Array.isArray(rawPrev.panelBounds)
                ? (rawPrev.panelBounds as StoredPanelBounds[])
                : null,
              savedAt:
                typeof rawPrev.savedAt === "string" ? rawPrev.savedAt : new Date().toISOString(),
            }
          : null;

      return {
        panels: Array.isArray(parsed.panels) ? (parsed.panels as StoredPanelDraft[]) : [],
        rawComposedUrl: typeof parsed.rawComposedUrl === "string" ? parsed.rawComposedUrl : null,
        canvasBubbles: Array.isArray(parsed.canvasBubbles) ? (parsed.canvasBubbles as TextBubble[]) : null,
        panelBounds: Array.isArray(parsed.panelBounds) ? (parsed.panelBounds as StoredPanelBounds[]) : null,
        previousSnapshot,
        mangakaMeta:
          parsed.mangakaMeta && typeof parsed.mangakaMeta === "object"
            ? (parsed.mangakaMeta as StoredMangakaMeta)
            : null,
      };
    }
  } catch {
    // ignore malformed json
  }
  return {
    panels: [],
    rawComposedUrl: null,
    canvasBubbles: null,
    panelBounds: null,
    previousSnapshot: null,
  };
}

export function serializeStudioPagePayload(payload: {
  panels: StoredPanelDraft[];
  rawComposedUrl?: string | null;
  canvasBubbles?: TextBubble[] | null;
  panelBounds?: StoredPanelBounds[] | null;
  previousSnapshot?: StoredPageSnapshot | null;
  mangakaMeta?: StoredMangakaMeta | null;
}): string {
  return JSON.stringify({
    version: payload.mangakaMeta ? 4 : payload.previousSnapshot ? 3 : 2,
    panels: payload.panels || [],
    rawComposedUrl: payload.rawComposedUrl || null,
    canvasBubbles: payload.canvasBubbles || null,
    panelBounds: payload.panelBounds || null,
    ...(payload.previousSnapshot ? { previousSnapshot: payload.previousSnapshot } : {}),
    ...(payload.mangakaMeta ? { mangakaMeta: payload.mangakaMeta } : {}),
  });
}

/**
 * Gom toàn bộ URL ảnh vật lý gắn với 1 trang (kể cả ảnh nền sạch, từng khung panel và bản dự phòng previousSnapshot)
 * phục vụ dọn dẹp đĩa an toàn khi xóa trang hoặc xóa cả bộ truyện.
 */
export function collectPageAssetUrls(
  composedImageUrl?: string | null,
  panelsJson?: string | null
): string[] {
  const urls = new Set<string>();
  if (composedImageUrl) urls.add(composedImageUrl);
  const parsed = parseStudioPagePayload(panelsJson);
  if (parsed.rawComposedUrl) urls.add(parsed.rawComposedUrl);
  for (const p of parsed.panels) {
    if (p?.imageUrl) urls.add(p.imageUrl);
  }
  if (parsed.previousSnapshot) {
    if (parsed.previousSnapshot.composedImageUrl) urls.add(parsed.previousSnapshot.composedImageUrl);
    if (parsed.previousSnapshot.rawComposedUrl) urls.add(parsed.previousSnapshot.rawComposedUrl);
    for (const p of parsed.previousSnapshot.panels || []) {
      if (p?.imageUrl) urls.add(p.imageUrl);
    }
  }
  return Array.from(urls);
}

/**
 * [V30 — Đồng bộ 2 chiều /studio ↔ Storyboard /create ↔ Lồng tiếng]
 * Ánh xạ ngược toàn bộ bóng thoại đã chỉnh sửa trong Canvas (/studio) về đúng panels[i].bubbles
 * dựa trên tọa độ tâm bóng thoại nằm trong từng panelBounds (tọa độ tương đối 0..100%).
 */
export function syncCanvasBubblesBackToPanels(
  panels: StoredPanelDraft[],
  canvasBubbles: TextBubble[],
  panelBounds?: StoredPanelBounds[] | null,
  layoutTemplate = "grid_2x2"
): StoredPanelDraft[] {
  if (!Array.isArray(panels) || panels.length === 0) return panels || [];

  // [V37-M25] Nếu chỉ có một phần khung đã render ảnh -> panelBounds khớp theo thứ tự các khung đã render!
  const renderedIndices = panels
    .map((p, idx) => (p?.imageUrl ? idx : -1))
    .filter((idx) => idx >= 0);
  const targetIndices =
    renderedIndices.length > 0 &&
    (!panelBounds || panelBounds.length === renderedIndices.length)
      ? renderedIndices
      : panels.map((_, idx) => idx);

  const bounds =
    panelBounds && panelBounds.length > 0
      ? panelBounds
      : computeFallbackPanelBounds(targetIndices.length, layoutTemplate);

  const buckets: StoredPanelBubble[][] = panels.map(() => []);

  for (const cb of canvasBubbles || []) {
    const text = (cb.translatedText || "").trim();
    if (!text) continue;
    const cx = cb.x + cb.width / 2;
    const cy = cb.y + cb.height / 2;

    let bestBoundIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < bounds.length && i < targetIndices.length; i++) {
      const r = bounds[i];
      const inside =
        cx >= r.xPct && cx <= r.xPct + r.wPct && cy >= r.yPct && cy <= r.yPct + r.hPct;
      if (inside) {
        bestBoundIdx = i;
        bestDist = -1;
        break;
      }
      const rx = r.xPct + r.wPct / 2;
      const ry = r.yPct + r.hPct / 2;
      const d = (cx - rx) * (cx - rx) + (cy - ry) * (cy - ry);
      if (d < bestDist) {
        bestDist = d;
        bestBoundIdx = i;
      }
    }

    const panelIdx = targetIndices[bestBoundIdx] ?? 0;
    const rect = bounds[bestBoundIdx] || bounds[0];
    const relX = rect && rect.wPct > 0 ? Math.max(2, Math.min(82, ((cb.x - rect.xPct) / rect.wPct) * 100)) : 8;
    const relY = rect && rect.hPct > 0 ? Math.max(2, Math.min(82, ((cb.y - rect.yPct) / rect.hPct) * 100)) : 6;
    const relW = rect && rect.wPct > 0 ? Math.max(15, Math.min(85, (cb.width / rect.wPct) * 100)) : 44;
    const relH = rect && rect.hPct > 0 ? Math.max(8, Math.min(50, (cb.height / rect.hPct) * 100)) : 16;

    buckets[panelIdx].push({
      speaker: cb.speaker || (cb.shape === "caption" ? "Dẫn chuyện" : ""),
      text,
      x: Math.round(relX * 10) / 10,
      y: Math.round(relY * 10) / 10,
      width: Math.round(relW * 10) / 10,
      height: Math.round(relH * 10) / 10,
      shape: cb.shape || "oval",
      tail: cb.tail,
    });
  }

  return panels.map((p, idx) => ({
    ...p,
    bubbles: targetIndices.includes(idx) ? buckets[idx] : (p.bubbles || []),
  }));
}
