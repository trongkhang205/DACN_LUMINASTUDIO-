import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import puppeteer from "puppeteer";

const id = process.argv[2];
assert.match(id ?? "", /^\d{8}_\d{6}_[a-f0-9]{10}$/, "Usage: node scripts/qa/v40-g11.mjs <qaId>");

const BASE_URL = "http://127.0.0.1:3098";
const PORT = 3098;
const db = "LuminaV39_QA_" + id;
const dir = path.resolve("backups", id);
const qaUploadsRoot = path.join(dir, "qa-uploads");

const webDirs = fs
  .readdirSync(dir)
  .filter((n) => n.startsWith("web-") && fs.existsSync(path.join(dir, n, ".next", "BUILD_ID")))
  .sort((a, b) => fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs);
assert.ok(webDirs.length > 0, "No QA web-* directory found");
const webDir = path.join(dir, webDirs[0]);
const buildId = fs.readFileSync(path.join(webDir, ".next", "BUILD_ID"), "utf8").trim();

const envRaw = parse(fs.readFileSync(".env"));
const qaDatabaseUrl = envRaw.DATABASE_URL.replace(/;database=LuminaNovel(?=;|$)/i, ";database=" + db);
const qaPrisma = new PrismaClient({ datasourceUrl: qaDatabaseUrl });
const demoIds = ["348ce9d3-e705-4555-ae68-16de7b09b625", "77913623-5454-4f11-a7e6-a581d3ba68a6"];

async function getDemoSnapshot() {
  const rows = [];
  for (const pid of demoIds) {
    const p = await qaPrisma.studioProject.findUnique({
      where: { id: pid },
      include: {
        comicChapters: { orderBy: { id: "asc" } },
        pages: { orderBy: { id: "asc" } },
        characters: { orderBy: { id: "asc" } },
      },
    });
    rows.push(createHash("sha256").update(JSON.stringify(p)).digest("hex"));
  }
  return rows;
}

const demoBefore = await getDemoSnapshot();

const env = {
  ...process.env,
  ...envRaw,
  DATABASE_URL: qaDatabaseUrl,
  LUMINA_UPLOADS_DIR: qaUploadsRoot,
  NEXTAUTH_URL: BASE_URL,
  PORT: String(PORT),
  HOSTNAME: "127.0.0.1",
  AI_LOCAL_ONLY: "true",
  AI_SERVICE_URL: "http://127.0.0.1:1",
  OLLAMA_BASE_URL: "http://127.0.0.1:1",
  LOCAL_COMIC_RENDERER_URL: "http://127.0.0.1:1",
  NEXT_TELEMETRY_DISABLED: "1",
};

const nextBin = path.resolve("node_modules/next/dist/bin/next");
const server = spawn(
  process.execPath,
  ["--require", path.resolve("scripts/qa/v39-offline.cjs"), nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)],
  { cwd: webDir, env, stdio: ["ignore", "pipe", "pipe"] }
);

async function waitForReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("QA server failed to start on 3098");
}

let browser;
try {
  await waitForReady();
  browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  const pageErrors = [];
  const http5xx = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("response", (res) => {
    if (res.status() >= 500) http5xx.push(`${res.status()} ${res.url()}`);
  });

  // 1. Desktop 1366px on /create?tab=prompt-comic
  await page.setViewport({ width: 1366, height: 860 });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  const res = await page.goto(`${BASE_URL}/create?tab=prompt-comic`, { waitUntil: "networkidle2" });
  assert.equal(res.status(), 200);

  await page.waitForSelector("[data-testid='guide-tour-trigger']");
  await page.click("[data-testid='guide-tour-trigger']");
  await page.waitForSelector("[data-testid='guide-tour-dialog']");

  // Step forward and back
  await page.click("[data-testid='guide-tour-next']");
  await page.click("[data-testid='guide-tour-prev']");

  // Press Escape -> closes dialog and restores focus to trigger
  await page.keyboard.press("Escape");
  const closed = await page.$("[data-testid='guide-tour-dialog']");
  assert.equal(closed, null, "Escape must close GuideTour dialog");
  const activeTestId = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  assert.equal(activeTestId, "guide-tour-trigger", "Closing tour must restore focus to trigger");

  // Reload and verify localStorage persisted dismissed state
  await page.reload({ waitUntil: "networkidle2" });
  const hasPersisted = await page.evaluate(() =>
    Object.keys(localStorage).some((k) => k.startsWith("lumina_guide_tour:") && localStorage.getItem(k)?.includes('"dismissed":true'))
  );
  assert.equal(hasPersisted, true, "Dismissed tour state must persist in localStorage");

  // 2. Narrow viewport 360px -> opens in text_fallback mode with 0 horizontal overflow
  await page.setViewport({ width: 360, height: 780 });
  await page.click("[data-testid='guide-tour-trigger']");
  await page.waitForSelector("[data-testid='guide-tour-text-fallback']");
  const mode = await page.$eval("[data-testid='guide-tour-dialog']", (el) => el.getAttribute("data-presentation-mode"));
  assert.equal(mode, "text_fallback", "Narrow viewport must use text_fallback mode");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(overflow <= 2, `Horizontal overflow at 360px with GuideTour: ${overflow}px`);

  assert.equal(pageErrors.length, 0, `PageErrors: ${pageErrors.join("; ")}`);
  assert.equal(http5xx.length, 0, `HTTP 5xx: ${http5xx.join("; ")}`);

  const demoAfter = await getDemoSnapshot();
  assert.deepEqual(demoAfter, demoBefore, "Permanent demos must remain unchanged");

  console.log("V40 G11 E2E PASS", JSON.stringify({ qaBuild: webDirs[0], buildId, demosUnchanged: true }));
} finally {
  if (browser) await browser.close();
  server.kill("SIGTERM");
  await qaPrisma.$disconnect();
}
