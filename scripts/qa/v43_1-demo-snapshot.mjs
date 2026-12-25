import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";

const APP_ROOT = process.cwd();
const args = process.argv.slice(2);
const argVal = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const RUN_ID = argVal("--runId", process.env.V43_1_RUN_ID || "20261225_154000_f431b003d1");
const PHASE = argVal("--phase", "before");
const QA_BASE = "20261225_112054_0b2133e58e";

const PROTECTED_IDS = [
  "348ce9d3-e705-4555-ae68-16de7b09b625",
  "77913623-5454-4f11-a7e6-a581d3ba68a6",
  "817374c0-1f13-4e81-a0aa-8a0b5030c7c0",
  "069c6237-49fe-4ffc-9f78-62f8489b195e",
];

async function main() {
  const prodEnv = parse(fs.readFileSync(path.join(APP_ROOT, ".env"), "utf8"));
  const qaEnv = parse(
    fs.readFileSync(path.join(APP_ROOT, "backups", `v43_${QA_BASE}`, "web", ".env"), "utf8")
  );
  const prod = new PrismaClient({ datasourceUrl: prodEnv.DATABASE_URL });
  const qa = new PrismaClient({ datasourceUrl: qaEnv.DATABASE_URL });

  try {
    const [pDb] = await prod.$queryRawUnsafe("SELECT DB_NAME() AS db");
    const [qDb] = await qa.$queryRawUnsafe("SELECT DB_NAME() AS db");

    const projects = await prod.studioProject.findMany({
      where: { id: { in: PROTECTED_IDS } },
      include: {
        characters: { select: { id: true, name: true, avatarUrl: true }, orderBy: { id: "asc" } },
        comicChapters: { select: { id: true, chapterNumber: true, title: true }, orderBy: { chapterNumber: "asc" } },
        pages: { select: { id: true, pageNumber: true, composedImageUrl: true }, orderBy: { pageNumber: "asc" } },
      },
      orderBy: { id: "asc" },
    });

    const summary = projects.map((p) => ({
      id: p.id,
      title: p.title,
      chars: p.characters.length,
      chapters: p.comicChapters.length,
      pages: p.pages.length,
      digest: crypto.createHash("sha256").update(JSON.stringify(p)).digest("hex"),
    }));
    const combinedDigest = crypto.createHash("sha256").update(JSON.stringify(summary)).digest("hex");

    let v39Check = [];
    try {
      v39Check = await prod.$queryRawUnsafe(
        "SELECT id, title FROM LuminaV39_QA_20261224_110512_7a2ef187da.dbo.StudioProject WHERE id = '817374c0-1f13-4e81-a0aa-8a0b5030c7c0'"
      );
    } catch (err) {
      v39Check = [{ error: err instanceof Error ? err.message : String(err) }];
    }

    const outDir = path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R18");
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, `demo-snapshot-${PHASE}.json`);
    const snap = {
      runId: RUN_ID,
      phase: PHASE,
      capturedAt: new Date().toISOString(),
      prodDb: pDb.db,
      qaDb: qDb.db,
      scope: "LuminaNovel production StudioProject read-only snapshot + LuminaV39_QA read-only check",
      demoCount: summary.length,
      expectedIds: PROTECTED_IDS.length,
      missingInProdIds: PROTECTED_IDS.filter((id) => !summary.some((s) => s.id === id)),
      v39LegacyQaCheck: v39Check,
      combinedDigest,
      projects: summary,
    };
    fs.writeFileSync(outPath, JSON.stringify(snap, null, 2), "utf8");
    console.log(JSON.stringify({ outPath, prodDb: pDb.db, qaDb: qDb.db, demoCount: summary.length, combinedDigest, v39Check }, null, 2));
  } finally {
    await prod.$disconnect().catch(() => {});
    await qa.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[demo-snapshot] FATAL:", err);
  process.exit(1);
});
