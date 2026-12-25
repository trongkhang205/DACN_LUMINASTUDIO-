import {
  mapPanelsToCanvasBubbles,
  StoredPanelDraft,
} from "@/lib/studio/page-payload";
import { computePanelLayout, type PageLayoutTemplate } from "@/lib/studio/layout-geometry";
import { renderBubblesToDataUrl } from "@/lib/studio/canvas-renderer";

function loadClientImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * [V37-H31] Ghép nhanh 1–8 khung truyện + in bóng thoại trực tiếp trên Canvas trình duyệt
 * dùng chung computePanelLayout với Sharp Server (hỗ trợ đồng bộ 100% các mẫu bố cục!).
 */
export async function composeComicPageClientSide(params: {
  panels: StoredPanelDraft[];
  layoutTemplate: PageLayoutTemplate;
}): Promise<{ dataUrl: string; width: number; height: number }> {
  const rendered = (params.panels || []).filter((p) => Boolean(p?.imageUrl));
  if (rendered.length === 0) {
    throw new Error("Chưa có khung ảnh nào để ghép trên trình duyệt.");
  }

  const loadedImgs = await Promise.all(
    rendered.map((p) => {
      const raw = p.imageUrl!;
      const safeSrc = raw.startsWith("/uploads/") ? `/api${raw}` : raw;
      return loadClientImage(safeSrc);
    })
  );

  const layout = computePanelLayout(loadedImgs.length, params.layoutTemplate);
  const scale = Math.min(1, 1280 / layout.pageW);
  const totalW = Math.round(layout.pageW * scale);
  const totalH = Math.round(layout.pageH * scale);

  const canvas = document.createElement("canvas");
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ Canvas 2D.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, totalW, totalH);

  for (let i = 0; i < Math.min(loadedImgs.length, layout.rects.length); i++) {
    const rect = layout.rects[i];
    const dx = Math.round(rect.left * scale);
    const dy = Math.round(rect.top * scale);
    const dw = Math.round(rect.width * scale);
    const dh = Math.round(rect.height * scale);

    const img = loadedImgs[i];
    const imgRatio = (img.naturalWidth || 1) / (img.naturalHeight || 1);
    const boxRatio = dw / dh;
    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (imgRatio > boxRatio) {
      sw = Math.round(img.naturalHeight * boxRatio);
      sx = Math.round((img.naturalWidth - sw) / 2);
    } else {
      sh = Math.round(img.naturalWidth / boxRatio);
      sy = Math.round((img.naturalHeight - sh) / 2);
    }

    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = Math.max(2, Math.round(4 * scale));
    ctx.strokeRect(dx, dy, dw, dh);
  }

  const baseDataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const bubbles = mapPanelsToCanvasBubbles(rendered, layout.panelBounds);

  if (bubbles.length === 0) {
    return { dataUrl: baseDataUrl, width: totalW, height: totalH };
  }

  const withBubbles = await renderBubblesToDataUrl(baseDataUrl, bubbles, { hasInpaintedBg: false });
  return { dataUrl: withBubbles, width: totalW, height: totalH };
}
