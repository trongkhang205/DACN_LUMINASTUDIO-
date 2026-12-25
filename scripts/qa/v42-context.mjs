import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export const PROTECTED_DEMO_IDS = [
  "348ce9d3-e705-4555-ae68-16de7b09b625", // Phá Vây Hủy Diệt
  "77913623-5454-4f11-a7e6-a581d3ba68a6", // Thanh Vân Tử Lôi Kiếm
  "817374c0-1f13-4e81-a0aa-8a0b5030c7c0", // Chuyến tàu lúc 0 giờ 17
];

export const LEGACY_QA_IDS = ["20261224_110512_7a2ef187da"];

export function assertV42Context(ctx) {
  assert.ok(ctx && typeof ctx === "object", "V42 context must be an object");
  assert.match(String(ctx.qaId ?? ""), /^\d{8}_\d{6}_[a-f0-9]{10}$/, "Invalid V42 qaId format");
  if (LEGACY_QA_IDS.includes(ctx.qaId)) {
    throw new Error(`Refusing legacy QA id alias: ${ctx.qaId}`);
  }

  const dbName = String(ctx.dbName ?? "").trim();
  if (!dbName || /^LuminaNovel$/i.test(dbName) || !/QA/i.test(dbName)) {
    throw new Error(`Refusing source DB or non-QA DB: ${dbName}`);
  }

  const port = Number(ctx.port);
  if (!Number.isInteger(port) || port === 3000 || port === 8001 || port === 8002 || port < 3050 || port > 3999) {
    throw new Error(`Refusing production or unsafe port: ${ctx.port}`);
  }

  const uploadsDir = path.resolve(String(ctx.uploadsDir ?? ""));
  const sourceUploads = path.resolve("public", "uploads");
  if (uploadsDir.toLowerCase() === sourceUploads.toLowerCase() || uploadsDir.toLowerCase().startsWith((sourceUploads + path.sep).toLowerCase())) {
    throw new Error(`Refusing source uploads directory: ${uploadsDir}`);
  }
  if (fs.existsSync(uploadsDir)) {
    const real = fs.realpathSync.native(uploadsDir);
    if (real.toLowerCase().startsWith(sourceUploads.toLowerCase())) {
      throw new Error(`Refusing junction pointing to source uploads: ${real}`);
    }
  }

  if (ctx.projectId && PROTECTED_DEMO_IDS.includes(String(ctx.projectId).trim())) {
    throw new Error(`Refusing protected demo ID: ${ctx.projectId}`);
  }

  if (ctx.buildDir) {
    const bd = path.resolve(String(ctx.buildDir));
    if (fs.existsSync(bd) && fs.readdirSync(bd).length > 0) {
      throw new Error(`Refusing non-empty buildDir: ${bd}`);
    }
  }
}

export async function snapshotDemos(prismaClient, uploadsRoot) {
  const ordered = { orderBy: { id: "asc" } };
  const rows = await prismaClient.studioProject.findMany({
    where: { id: { in: PROTECTED_DEMO_IDS } },
    ...ordered,
    include: {
      pages: ordered,
      comicChapters: ordered,
      characters: ordered,
      novelChapters: ordered,
    },
  });

  const manifest = [];
  for (const row of rows) {
    const { views, likesCount, updatedAt, ...stableMeta } = row;
    const digest = createHash("sha256").update(JSON.stringify(stableMeta)).digest("hex");
    let verifiedFiles = 0;
    const fileHashes = {};
    if (uploadsRoot) {
      for (const p of row.pages) {
        const u = (p.composedImageUrl || "").split("?")[0];
        const rel = u.startsWith("/api/uploads/")
          ? u.slice("/api/uploads/".length)
          : u.startsWith("/uploads/")
          ? u.slice("/uploads/".length)
          : "";
        if (rel) {
          const abs = path.resolve(uploadsRoot, rel);
          if (fs.existsSync(abs)) {
            fileHashes[p.id] = createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
            verifiedFiles += 1;
          }
        }
      }
    }
    manifest.push({
      id: row.id,
      title: row.title,
      isPublic: row.isPublic,
      chapters: row.comicChapters.length,
      pages: row.pages.length,
      characters: row.characters.length,
      digest,
      verifiedFiles,
      counters: { views, likesCount, updatedAt },
      fileHashesDigest: createHash("sha256").update(JSON.stringify(fileHashes)).digest("hex"),
    });
  }
  return manifest;
}
