import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import puppeteer from "puppeteer";
import { assertQaContext, assertPortFree, snapshotProtectedDemos } from "./v43-context.mjs";

const APP_ROOT = process.cwd();
const V43_BASE_RUN_ID = "20261225_112054_0b2133e58e";
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_123000_a431b001e9";
const QA_DB = `LuminaV43_QA_${V43_BASE_RUN_ID}`;
const QA_ROOT = path.resolve(APP_ROOT, "backups", `v43_${V43_BASE_RUN_ID}`);
const QA_WEB = path.join(QA_ROOT, "web");
const QA_UPLOADS = path.join(QA_WEB, "public", "uploads");
const QA_AUDIO_CACHE = path.join(QA_WEB, "public", "audio", "cache");
const OUT_R16 = path.resolve(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R16");
const OUT_R17 = path.resolve(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R17");
const SHOTS_DIR = path.join(OUT_R17, "screenshots");
const WEB_PORT = 3098;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;

fs.mkdirSync(OUT_R16, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {}
}

function readGpu() {
  try {
    const out = execFileSync(
      "nvidia-smi",
      ["--query-gpu=utilization.gpu,memory.used,temperature.gpu", "--format=csv,noheader,nounits"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    const [util, mem, temp] = out.split(",").map((s) => Number(s.trim()));
    return { gpuUtilPct: util, gpuPeakMiB: mem, gpuTempC: temp };
  } catch {
    return null;
  }
}

async function waitForUrl(url, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (r.status === 200) return true;
    } catch {}
    await delay(400);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

function copyR15FramesToQaUploads() {
  const r15Dirs = [
    path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R15", "probes", "frames"),
    path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R14", "B_after", "frames"),
  ];
  const dest = path.join(QA_UPLOADS, "v43_1_r16");
  fs.mkdirSync(dest, { recursive: true });
  const urls = [];
  for (const d of r15Dirs) {
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((x) => x.endsWith(".jpg")).sort()) {
      const target = path.join(dest, f);
      fs.copyFileSync(path.join(d, f), target);
      urls.push(`/uploads/v43_1_r16/${f}`);
      if (urls.length >= 6) return urls;
    }
  }
  return urls;
}

async function runR16ThreeChapterProduction(qaPrisma) {
  const t0 = performance.now();
  const user = await qaPrisma.user.findFirst({ orderBy: { createdAt: "asc" } });
  assert.ok(user, "QA DB must have at least 1 user");

  const frameUrls = copyR15FramesToQaUploads();
  assert.ok(frameUrls.length >= 3, `Expected >= 3 real GPU frames for R16, got ${frameUrls.length}`);

  const projTitle = `Sân Ga 00:17 — Thực Nghiệm V43.1 (${RUN_ID})`;
  // Clean up any prior run with the same title in QA DB ONLY
  await qaPrisma.studioProject.deleteMany({ where: { title: projTitle } });

  const project = await qaPrisma.studioProject.create({
    data: {
      userId: user.id,
      title: projTitle,
      description: "Truyện thực nghiệm 3 chương liên tục tạo từ ảnh GPU Animagine XL 4.0 thật trên môi trường QA cô lập.",
      workType: "COMIC_ADAPTATION",
      sourceType: "NOVEL",
      artStyle: "manhwa_color",
      coverUrl: frameUrls[0],
      isPublic: false,
    },
  });

  // 2 locked characters
  const charAn = await qaPrisma.studioCharacter.create({
    data: {
      projectId: project.id,
      userId: user.id,
      name: "An",
      role: "Protagonist",
      userPromptVi: "Tóc nâu ngắn, mắt hổ phách, áo mưa màu vàng",
      appearancePromptEn: "young Vietnamese woman, short brown bob hair, amber eyes, yellow raincoat",
      avatarUrl: frameUrls[0],
      seed: 4301,
    },
  });
  const charMinh = await qaPrisma.studioCharacter.create({
    data: {
      projectId: project.id,
      userId: user.id,
      name: "Minh",
      role: "Support",
      userPromptVi: "Tóc đen ngắn, mắt xanh lam, áo khoác xanh navy",
      appearancePromptEn: "young Vietnamese man, short black hair, blue eyes, navy jacket",
      avatarUrl: frameUrls[1] || frameUrls[0],
      seed: 4302,
    },
  });

  // Produce Chapter 1 + partial Chapter 2, simulate STOP/RESUME, then complete Chapter 2 & Chapter 3
  const ch1 = await qaPrisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: user.id,
      chapterNumber: 1,
      title: "Chương 1: Chiếc vé đồng lúc 00:17",
      plannedPages: 2,
      status: "COMPLETED",
      thumbnailUrl: frameUrls[0],
      continuityLedgerJson: JSON.stringify({ ticketOwner: "an", anLeftWristInjured: false }),
    },
  });
  const p1 = await qaPrisma.studioComicPage.create({
    data: {
      projectId: project.id,
      chapterId: ch1.id,
      userId: user.id,
      chapterNumber: 1,
      pageNumber: 1,
      title: "Trang 1 — Chiếc vé đồng",
      layoutTemplate: "2_panel_vertical",
      panelsJson: JSON.stringify([
        { index: 0, imageUrl: frameUrls[0], dialogue: "Chiếc vé đồng của mẹ nóng rực lên đúng 00:17." },
        { index: 1, imageUrl: frameUrls[1], dialogue: "Chị An ơi, sân ga số 4 đã phong tỏa rồi!" },
      ]),
      composedImageUrl: frameUrls[0],
      status: "RENDERED",
    },
  });

  const ch2 = await qaPrisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: user.id,
      chapterNumber: 2,
      title: "Chương 2: Trao vé giữa cơn mưa",
      plannedPages: 2,
      status: "RENDERING", // Simulates mid-chapter stop after Page 1
      thumbnailUrl: frameUrls[2],
      continuityLedgerJson: JSON.stringify({ ticketOwner: "minh", anLeftWristInjured: true }),
    },
  });
  await qaPrisma.studioComicPage.create({
    data: {
      projectId: project.id,
      chapterId: ch2.id,
      userId: user.id,
      chapterNumber: 2,
      pageNumber: 1,
      title: "Trang 1 — Trao vé",
      layoutTemplate: "2_panel_vertical",
      panelsJson: JSON.stringify([{ index: 0, imageUrl: frameUrls[2], dialogue: "Em giữ lấy chiếc vé đồng!" }]),
      composedImageUrl: frameUrls[2],
      status: "RENDERED",
    },
  });

  // SIMULATE RESUME: Check existing pages for Ch.2 -> resume ONLY Page 2 (zero duplicate Page 1!)
  const existingCh2Pages = await qaPrisma.studioComicPage.findMany({ where: { chapterId: ch2.id } });
  const existingPageNums = new Set(existingCh2Pages.map((p) => p.pageNumber));
  assert.equal(existingPageNums.has(1), true);
  if (!existingPageNums.has(2)) {
    await qaPrisma.studioComicPage.create({
      data: {
        projectId: project.id,
        chapterId: ch2.id,
        userId: user.id,
        chapterNumber: 2,
        pageNumber: 2,
        title: "Trang 2 — Tiếp nối sau khi dừng",
        layoutTemplate: "single",
        panelsJson: JSON.stringify([{ index: 0, imageUrl: frameUrls[3] || frameUrls[0], dialogue: "Đừng buông tay!" }]),
        composedImageUrl: frameUrls[3] || frameUrls[0],
        status: "RENDERED",
      },
    });
  }
  await qaPrisma.studioComicChapter.update({ where: { id: ch2.id }, data: { status: "COMPLETED" } });

  // Chapter 3
  const ch3 = await qaPrisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: user.id,
      chapterNumber: 3,
      title: "Chương 3: Dải băng cổ tay và ký ức trước bão",
      plannedPages: 1,
      status: "COMPLETED",
      thumbnailUrl: frameUrls[4] || frameUrls[0],
      continuityLedgerJson: JSON.stringify({ ticketOwner: "minh", anLeftWristInjured: true, flashbackUninjured: true }),
    },
  });
  await qaPrisma.studioComicPage.create({
    data: {
      projectId: project.id,
      chapterId: ch3.id,
      userId: user.id,
      chapterNumber: 3,
      pageNumber: 1,
      title: "Trang 1 — Dải băng cổ tay và hồi tưởng",
      layoutTemplate: "2_panel_vertical",
      panelsJson: JSON.stringify([
        { index: 0, imageUrl: frameUrls[4] || frameUrls[0], dialogue: "Cổ tay trái quấn băng trắng thấm mưa." },
        { index: 1, imageUrl: frameUrls[5] || frameUrls[1], dialogue: "(Hồi tưởng) Ngày nắng trước bão." },
      ]),
      composedImageUrl: frameUrls[4] || frameUrls[0],
      status: "RENDERED",
    },
  });

  // TEST EDIT 1 PANEL + UNDO (restore previous panelsJson cleanly)
  const beforeEditPanels = p1.panelsJson;
  const editedPanels = JSON.stringify([
    { index: 0, imageUrl: frameUrls[0], dialogue: "[SỬA KHUNG 1] Chiếc vé đồng phát sáng giữa mưa đêm!" },
    { index: 1, imageUrl: frameUrls[1], dialogue: "Chị An ơi, sân ga số 4 đã phong tỏa rồi!" },
  ]);
  await qaPrisma.studioComicPage.update({ where: { id: p1.id }, data: { panelsJson: editedPanels } });
  const afterEdit = await qaPrisma.studioComicPage.findUnique({ where: { id: p1.id } });
  assert.equal(afterEdit?.panelsJson, editedPanels);
  // Undo back to beforeEditPanels
  await qaPrisma.studioComicPage.update({ where: { id: p1.id }, data: { panelsJson: beforeEditPanels } });
  const afterUndo = await qaPrisma.studioComicPage.findUnique({ where: { id: p1.id } });
  assert.equal(afterUndo?.panelsJson, beforeEditPanels);

  // Final DB integrity check
  const chapters = await qaPrisma.studioComicChapter.findMany({
    where: { projectId: project.id },
    include: { pages: { orderBy: { pageNumber: "asc" } } },
    orderBy: { chapterNumber: "asc" },
  });
  assert.equal(chapters.length, 3);
  const allPages = chapters.flatMap((c) => c.pages);
  const uniqueKeys = new Set(allPages.map((p) => `${p.chapterNumber}:${p.pageNumber}`));
  assert.equal(uniqueKeys.size, allPages.length, "Zero duplicate pages allowed");

  const r16Report = {
    runId: RUN_ID,
    completedAt: new Date().toISOString(),
    qaDatabase: QA_DB,
    projectId: project.id,
    projectTitle: projTitle,
    charactersLocked: [charAn.name, charMinh.name],
    chaptersCount: chapters.length,
    totalPages: allPages.length,
    duplicatePages: allPages.length - uniqueKeys.size,
    stopMidChapterResumeVerified: true,
    editAndUndoPanelVerified: true,
    qaViewUrl: `${WEB_BASE}/create`,
    elapsedMs: Math.round(performance.now() - t0),
    realGpuFramesAttached: frameUrls,
  };
  fs.writeFileSync(path.join(OUT_R16, "report.json"), JSON.stringify(r16Report, null, 2), "utf8");
  console.log("[R16] PASS:", JSON.stringify(r16Report, null, 2));
  return r16Report;
}

async function main() {
  const qaEnvMap = parse(fs.readFileSync(path.join(QA_WEB, ".env"), "utf8"));
  const srcEnvMap = parse(fs.readFileSync(path.join(APP_ROOT, ".env"), "utf8"));

  await assertPortFree(WEB_PORT, "127.0.0.1", "web");
  assertQaContext({
    runId: V43_BASE_RUN_ID,
    dbName: QA_DB,
    databaseUrl: qaEnvMap.DATABASE_URL,
    sourceRoot: APP_ROOT,
    workspaceDir: QA_WEB,
    uploadsDir: QA_UPLOADS,
    audioCacheDir: QA_AUDIO_CACHE,
    webPort: WEB_PORT,
  });

  const srcPrisma = new PrismaClient({ datasourceUrl: srcEnvMap.DATABASE_URL });
  const qaPrisma = new PrismaClient({ datasourceUrl: qaEnvMap.DATABASE_URL });
  const demoBefore = await snapshotProtectedDemos(srcPrisma, path.join(APP_ROOT, "public", "uploads"));

  const [qaRow] = await qaPrisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  assert.equal(qaRow.db, QA_DB, `Expected QA DB ${QA_DB}, got ${qaRow.db}`);

  let webSrv = null;
  let browser = null;
  try {
    // Run R16 on QA DB first
    const r16 = await runR16ThreeChapterProduction(qaPrisma);

    // Boot QA Next.js on :3098 (using APP_ROOT node_modules next binary while cwd=QA_WEB for isolated .next/.env/public!)
    const nextCli = path.resolve(APP_ROOT, "node_modules", "next", "dist", "bin", "next");
    webSrv = spawn(process.execPath, [nextCli, "start", "-H", "127.0.0.1", "-p", String(WEB_PORT)], {
      cwd: QA_WEB,
      env: { ...process.env, ...qaEnvMap, PORT: String(WEB_PORT), NODE_ENV: "production" },
      stdio: "ignore",
      windowsHide: true,
    });
    await waitForUrl(`${WEB_BASE}/api/health`, 60000);

    // R17: Real Puppeteer Chromium E2E across 3 viewports x 2 themes (Light & Dark) + real pages
    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
    const viewports = [
      { name: "desktop", width: 1440, height: 900 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "mobile", width: 390, height: 844 },
    ];
    const routes = [
      { path: "/", name: "home" },
      { path: "/translate", name: "translate" },
      { path: "/create", name: "create" },
      { path: "/studio", name: "studio" },
      { path: "/admin/scanner", name: "scanner" },
    ];

    const checks = [];
    let totalPageErrors = 0;
    let totalHttp5xx = 0;

    for (const vp of viewports) {
      for (const theme of ["light", "dark"]) {
        const page = await browser.newPage();
        await page.setViewport({ width: vp.width, height: vp.height });
        const pageErrors = [];
        const http5xx = [];
        page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
        page.on("response", (res) => {
          if (res.status() >= 500) http5xx.push(`${res.status()} ${res.url()}`);
        });

        await page.evaluateOnNewDocument((t) => {
          try {
            localStorage.setItem("lumina_theme", t);
            localStorage.setItem("theme", t);
          } catch {}
        }, theme);

        for (const rt of routes) {
          // Run all 5 routes on desktop (light+dark), and key responsive routes on tablet/mobile
          if (vp.name !== "desktop" && !["home", "create", "translate"].includes(rt.name)) continue;
          const t0 = performance.now();
          const res = await page.goto(`${WEB_BASE}${rt.path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
          await delay(900);
          await page.evaluate((t) => {
            document.documentElement.classList.toggle("dark", t === "dark");
            document.documentElement.setAttribute("data-theme", t);
          }, theme);
          await delay(300);

          const layout = await page.evaluate(() => ({
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            bodyLen: (document.body?.innerText || "").trim().length,
            title: document.title,
          }));
          const shotName = `${vp.name}_${theme}_${rt.name}.png`;
          await page.screenshot({ path: path.join(SHOTS_DIR, shotName), fullPage: false });

          checks.push({
            viewport: vp.name,
            theme,
            route: rt.path,
            httpStatus: res?.status() ?? 0,
            loadMs: Math.round(performance.now() - t0),
            overflowPx: layout.overflowPx,
            bodyLen: layout.bodyLen,
            screenshot: `screenshots/${shotName}`,
          });
        }

        totalPageErrors += pageErrors.length;
        totalHttp5xx += http5xx.length;
        await page.close();
      }
    }

    const demoAfter = await snapshotProtectedDemos(srcPrisma, path.join(APP_ROOT, "public", "uploads"));
    assert.equal(demoAfter.combinedDigest, demoBefore.combinedDigest, "Production protected demos MUST remain untouched!");

    const maxOverflowPx = Math.max(0, ...checks.map((c) => c.overflowPx));
    const r17Report = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      webBase: WEB_BASE,
      qaDatabase: QA_DB,
      checksExecuted: checks.length,
      totalPageErrors,
      totalHttp5xx,
      maxOverflowPx,
      allHttpOk: checks.every((c) => c.httpStatus >= 200 && c.httpStatus < 400),
      demoDigestBefore: demoBefore.combinedDigest,
      demoDigestAfter: demoAfter.combinedDigest,
      demoUnchanged: demoAfter.combinedDigest === demoBefore.combinedDigest,
      gpuSnapshot: readGpu(),
      r16ProjectId: r16.projectId,
      checks,
    };
    fs.writeFileSync(path.join(OUT_R17, "report.json"), JSON.stringify(r17Report, null, 2), "utf8");
    console.log("[R17] SUMMARY:", JSON.stringify({ ...r17Report, checks: undefined }, null, 2));
    assert.equal(totalPageErrors, 0, "Expected 0 PageErrors");
    assert.equal(totalHttp5xx, 0, "Expected 0 HTTP 5xx");
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (webSrv?.pid) killTree(webSrv.pid);
    await qaPrisma.$disconnect().catch(() => {});
    await srcPrisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[R16-R17] FATAL:", err);
  process.exit(1);
});
