import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";

const envRaw = parse(fs.readFileSync(".env"));
const prisma = new PrismaClient({ datasourceUrl: envRaw.DATABASE_URL });
const projectId = "069c6237-49fe-4ffc-9f78-62f8489b195e";
const uploadsRoot = path.resolve("public/uploads");

try {
  const pages = await prisma.studioComicPage.findMany({
    where: { projectId },
    orderBy: { pageNumber: "asc" },
  });

  for (const pg of pages) {
    const rawArr = JSON.parse(pg.panelsJson);
    const panels = Array.isArray(rawArr) ? rawArr : rawArr.panels || [];
    if (panels.length === 0) continue;

    const pageW = 1120;
    const padX = 28;
    const gapY = 34;
    const innerW = pageW - padX * 2;
    const panelHeight = panels.length === 1 ? 1480 : panels.length === 2 ? 980 : 760;
    const totalH = padX + panels.length * panelHeight + (panels.length - 1) * gapY + padX;

    const composites = [];
    const panelBounds = [];
    const canvasBubbles = [];
    let y = padX;
    let order = 1;

    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      const rel = String(p.imageUrl || "").replace(/^\/api\/uploads\//, "").replace(/^\/uploads\//, "");
      const abs = path.resolve(uploadsRoot, rel);
      const resized = await sharp(abs)
        .resize(innerW, panelHeight, { fit: "cover", position: "attention" })
        .toBuffer();
      composites.push({ input: resized, top: y, left: padX });

      // Subtle frame border ONLY — ZERO burned-in speech bubbles!
      const frameSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${innerW}" height="${panelHeight}">
        <rect x="1.5" y="1.5" width="${innerW - 3}" height="${panelHeight - 3}" rx="12" fill="none" stroke="#1E293B" stroke-width="3"/>
      </svg>`;
      composites.push({ input: Buffer.from(frameSvg), top: y, left: padX });

      const xPct = Math.round((padX / pageW) * 1000) / 10;
      const yPct = Math.round((y / totalH) * 1000) / 10;
      const wPct = Math.round((innerW / pageW) * 1000) / 10;
      const hPct = Math.round((panelHeight / totalH) * 1000) / 10;
      panelBounds.push({ panelNumber: i + 1, xPct, yPct, wPct, hPct });

      for (const b of p.bubbles || []) {
        const txt = String(b.text || "").trim();
        if (!txt) continue;
        const isNarration = b.speaker === "Dẫn chuyện";
        const bx = Math.round((xPct + wPct * 0.03) * 10) / 10;
        const bw = Math.round(wPct * 0.94 * 10) / 10;
        const bh = Math.round(hPct * 0.16 * 10) / 10;
        const by = Math.round((yPct + hPct - bh - hPct * 0.03) * 10) / 10;

        canvasBubbles.push({
          id: b.id || `v42_b_${pg.pageNumber}_${order}`,
          x: bx,
          y: by,
          width: bw,
          height: bh,
          readingOrder: order++,
          originalText: txt,
          translatedText: txt,
          fontSize: 16,
          alignment: "left",
          textColor: isNarration ? "#f8fafc" : "#1a0a14",
          backgroundColor: isNarration ? "#0f172a" : "#ffffff",
          bgOpacity: 0.95,
          strokeColor: isNarration ? "#e91e8c" : "#1a0a14",
          shape: isNarration ? "caption" : "rounded",
          tail: "none",
          speaker: b.speaker,
        });
      }

      y += panelHeight + gapY;
    }

    const compRel = String(pg.composedImageUrl || "").replace(/^\/api\/uploads\//, "").replace(/^\/uploads\//, "");
    const rawRel = compRel.replace(/\.jpg$/i, "_raw_clean.jpg");
    const rawAbs = path.resolve(uploadsRoot, rawRel);
    await sharp({
      create: { width: pageW, height: totalH, channels: 3, background: "#0B0D17" },
    })
      .composite(composites)
      .jpeg({ quality: 92 })
      .toFile(rawAbs);

    const rawComposedUrl = `/api/uploads/${rawRel.replace(/\\/g, "/")}`;
    const payloadV2 = {
      version: 2,
      rawComposedUrl,
      panelBounds,
      panels,
      canvasBubbles,
    };

    await prisma.studioComicPage.update({
      where: { id: pg.id },
      data: { panelsJson: JSON.stringify(payloadV2) },
    });
    console.log(`Updated page ${pg.pageNumber} -> ${rawComposedUrl} (${canvasBubbles.length} editable bubbles)`);
  }
  console.log("V42 CLEAN RAW BACKGROUND + V2 BUBBLES DONE");
} finally {
  await prisma.$disconnect();
}
