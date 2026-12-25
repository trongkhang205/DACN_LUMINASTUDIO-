export type PageLayoutTemplate =
  | "webtoon_solo_cinematic"
  | "webtoon_duo_breath"
  | "webtoon_trio_flow"
  | "webtoon_vertical"
  | "grid_2x2"
  | "grid_3x2"
  | "manga_dynamic"
  | "manga_establishing"
  | "manga_impact_splash"
  | "manga_dialogue_rhythm"
  | "single";

export interface PanelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ComposedPanelBounds {
  panelNumber: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface ComputedPageLayout {
  pageW: number;
  pageH: number;
  pad: number;
  gutter: number;
  rects: PanelRect[];
  panelBounds: ComposedPanelBounds[];
}

/**
 * [V37-H31] Nguồn chân lý duy nhất (Single Source of Truth) cho hình học bố cục các mẫu trang truyện.
 * Pure TypeScript (0 phụ thuộc Node/Sharp/DOM) → chạy khớp 100% giữa Server Sharp Composer,
 * Client Canvas Composer và Bubble Mapping Payload!
 */
export function computePanelLayout(
  panelCount: number,
  layout: PageLayoutTemplate | string,
  direction: "ltr" | "rtl" = "ltr"
): ComputedPageLayout {
  const count = Math.max(1, Math.floor(panelCount || 1));
  const pad = 28;
  let gutter = 20;

  let pageW = 1080;
  let pageH = 1520;
  const rects: PanelRect[] = [];

  if ((count === 1 && layout === "webtoon_solo_cinematic") ||
      (count === 2 && layout === "webtoon_duo_breath") ||
      (count === 3 && layout === "webtoon_trio_flow")) {
    pageW = 860;
    pageH = [0, 1360, 1680, 2280][count];
    gutter = count === 3 ? 100 : 140;
    const heights = count === 1 ? [1160] : count === 2 ? [742, 742] : [660, 864, 500];
    let top = count === 1 ? 100 : pad;
    for (const height of heights) {
      rects.push({ left: pad, top, width: pageW - pad * 2, height });
      top += height + gutter;
    }
  } else if (layout === "single" || count === 1) {
    pageW = 900;
    pageH = 1200;
    rects.push({ left: pad, top: pad, width: pageW - pad * 2, height: pageH - pad * 2 });
  } else if (layout === "webtoon_vertical") {
    pageW = 860;
    const panelW = pageW - pad * 2;
    const panelH = 680;
    pageH = pad * 2 + count * panelH + (count - 1) * gutter;
    for (let i = 0; i < count; i++) {
      rects.push({
        left: pad,
        top: pad + i * (panelH + gutter),
        width: panelW,
        height: panelH,
      });
    }
  } else if (layout === "manga_establishing" && count >= 3) {
    pageW = 1120;
    pageH = 1600;
    const innerW = pageW - pad * 2;
    const innerH = pageH - pad * 2;
    const topH = Math.round(innerH * 0.31);
    const botH = count >= 4 ? Math.round(innerH * 0.31) : 0;
    const midH = innerH - topH - (botH > 0 ? botH + gutter * 2 : gutter);
    rects.push({ left: pad, top: pad, width: innerW, height: topH });
    const midCount = count >= 4 ? count - 2 : count - 1;
    const midW = Math.round((innerW - gutter * (midCount - 1)) / midCount);
    for (let i = 0; i < midCount; i++) {
      rects.push({
        left: pad + i * (midW + gutter),
        top: pad + topH + gutter,
        width: midW,
        height: midH,
      });
    }
    if (count >= 4) {
      rects.push({
        left: pad,
        top: pad + topH + gutter + midH + gutter,
        width: innerW,
        height: botH,
      });
    }
  } else if (layout === "manga_impact_splash" && count >= 3) {
    pageW = 1120;
    pageH = 1620;
    const innerW = pageW - pad * 2;
    const innerH = pageH - pad * 2;
    const topCount = count - 1;
    const topRows = topCount <= 3 ? 1 : 2;
    const splashH = Math.round(innerH * (topRows === 1 ? 0.52 : 0.44));
    const topAreaH = innerH - splashH - gutter;
    const rowH = Math.round((topAreaH - gutter * (topRows - 1)) / topRows);

    let placed = 0;
    for (let r = 0; r < topRows && placed < topCount; r++) {
      const colsInRow = r === topRows - 1 ? topCount - placed : Math.ceil(topCount / topRows);
      const colW = Math.round((innerW - gutter * (colsInRow - 1)) / colsInRow);
      for (let c = 0; c < colsInRow && placed < topCount; c++) {
        rects.push({
          left: pad + c * (colW + gutter),
          top: pad + r * (rowH + gutter),
          width: colW,
          height: rowH,
        });
        placed++;
      }
    }
    rects.push({
      left: pad,
      top: pad + topAreaH + gutter,
      width: innerW,
      height: splashH,
    });
  } else if (layout === "manga_dialogue_rhythm" && count >= 3) {
    pageW = 1120;
    pageH = count > 4 ? 1760 : 1580;
    const innerW = pageW - pad * 2;
    const innerH = pageH - pad * 2;
    const topH = Math.round(innerH * 0.27);
    const botH = count >= 4 ? Math.round(innerH * 0.29) : 0;
    const midAreaH = innerH - topH - (botH > 0 ? botH + gutter * 2 : gutter);
    rects.push({ left: pad, top: pad, width: innerW, height: topH });
    const midCount = count >= 4 ? count - 2 : count - 1;
    const midRows = midCount <= 2 ? 1 : 2;
    const midRowH = Math.round((midAreaH - gutter * (midRows - 1)) / midRows);
    let placed = 0;
    for (let r = 0; r < midRows && placed < midCount; r++) {
      const colsInRow = r === midRows - 1 ? midCount - placed : Math.ceil(midCount / midRows);
      const colW = Math.round((innerW - gutter * (colsInRow - 1)) / colsInRow);
      for (let c = 0; c < colsInRow && placed < midCount; c++) {
        rects.push({
          left: pad + c * (colW + gutter),
          top: pad + topH + gutter + r * (midRowH + gutter),
          width: colW,
          height: midRowH,
        });
        placed++;
      }
    }
    if (count >= 4) {
      rects.push({
        left: pad,
        top: pad + topH + gutter + midAreaH + gutter,
        width: innerW,
        height: botH,
      });
    }
  } else if (layout === "manga_dynamic" && count >= 3) {
    pageW = 1120;
    pageH = 1560;
    const innerW = pageW - pad * 2;
    const innerH = pageH - pad * 2;
    const topH = Math.round(innerH * 0.38);
    rects.push({ left: pad, top: pad, width: innerW, height: topH });

    const remaining = count - 1;
    const rows = remaining <= 2 ? 1 : 2;
    const rowH = Math.round((innerH - topH - gutter * rows) / rows);

    let placed = 1;
    for (let r = 0; r < rows && placed < count; r++) {
      const colsInRow = r === rows - 1 ? count - placed : Math.ceil(remaining / rows);
      const colW = Math.round((innerW - gutter * (colsInRow - 1)) / colsInRow);
      for (let c = 0; c < colsInRow && placed < count; c++) {
        rects.push({
          left: pad + c * (colW + gutter),
          top: pad + topH + gutter + r * (rowH + gutter),
          width: colW,
          height: rowH,
        });
        placed++;
      }
    }
  } else {
    const cols = 2;
    const rows = Math.ceil(count / cols);
    pageW = 1120;
    pageH = rows <= 2 ? 1480 : 1860;
    const innerW = pageW - pad * 2;
    const innerH = pageH - pad * 2;
    const cellW = Math.round((innerW - gutter * (cols - 1)) / cols);
    const cellH = Math.round((innerH - gutter * (rows - 1)) / rows);

    for (let i = 0; i < count; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const isLastAlone = i === count - 1 && count % 2 === 1;
      rects.push({
        left: pad + (isLastAlone ? 0 : c * (cellW + gutter)),
        top: pad + r * (cellH + gutter),
        width: isLastAlone ? innerW : cellW,
        height: cellH,
      });
    }
  }

  if (direction === "rtl") {
    for (const rect of rects) rect.left = pageW - rect.left - rect.width;
  }
  const panelBounds: ComposedPanelBounds[] = rects.map((rect, i) => ({
    panelNumber: i + 1,
    xPct: Math.round(((rect.left / pageW) * 100) * 100) / 100,
    yPct: Math.round(((rect.top / pageH) * 100) * 100) / 100,
    wPct: Math.round(((rect.width / pageW) * 100) * 100) / 100,
    hPct: Math.round(((rect.height / pageH) * 100) * 100) / 100,
  }));

  return { pageW, pageH, pad, gutter, rects, panelBounds };
}

export function chapterStripHeights(total: number): number[] {
  if (total <= 13500) return [total];
  return Array.from({ length: Math.ceil(total / 12000) }, (_, i) => Math.min(12000, total - i * 12000));
}

/** SDXL buckets, all multiples of 64. Use actual display area before cropping. */
export function getRecommendedRenderSizeForPanel(
  rect: Pick<PanelRect, "width" | "height">, pageW: number, pageH: number,
  quality: "draft" | "fast" | "ultra", adaptiveEnabled = true, cameraAngle = ""
) {
  const area = (rect.width * rect.height) / (pageW * pageH);
  const full = !adaptiveEnabled || quality === "ultra" || area > 0.55 ||
    /splash|full[ _-]?bleed|impact[ _-]?frame/i.test(cameraAngle);
  const ratio = Math.max(rect.width / rect.height, rect.height / rect.width);
  const [long, short] = full
    ? ratio < 1.12 ? [1024, 1024] : [1152, 832]
    : area > 0.28
      ? ratio < 1.12 ? [896, 896] : ratio < 1.55 ? [1024, 768] : [1152, 704]
      : ratio < 1.12 ? [768, 768] : ratio < 1.55 ? [832, 704] : [1024, 576];
  return rect.width >= rect.height ? { width: long, height: short } : { width: short, height: long };
}
