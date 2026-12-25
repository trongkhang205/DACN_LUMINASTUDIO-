/**
 * V43.1 R04 — Real 2-PID Scanner Worker Stop/Restart + UI Verification on Isolated QA :3098
 * - Runs against REAL CrawlJobManager + REAL /api/admin/scanner/jobs + REAL AdminScannerView UI in Chromium!
 * - Process PID #1 ingests >=40/100 chapters from authorized local HTML fixture -> HARD KILLED mid-crawl.
 * - Confirms PID #1 dead, snapshots saved chapter IDs & SHA-256 hashes.
 * - Process PID #2 (brand-new OS PID) hydrates checkpoint as PARTIAL, resumes with controlled 503 on [55, 78],
 *   proves UI displays exact missing chapters [55, 78], fixes source -> retries ONLY 2 chapters -> 100/100 COMPLETED,
 *   re-imports 0 duplicates, edits Ch.10 -> only Ch.10 changes!
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "dotenv";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import puppeteer from "puppeteer";
import { assertQaContext, assertPortFree } from "./v43-context.mjs";

const APP_ROOT = process.cwd();
const V43_BASE_RUN_ID = "20261225_112054_0b2133e58e";
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_154000_f431b003d1";
const QA_DB = `LuminaV43_QA_${V43_BASE_RUN_ID}`;
const QA_WEB = path.resolve(APP_ROOT, "backups", `v43_${V43_BASE_RUN_ID}`, "web");
const OUT_R04 = path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R04");
const CP_DIR = path.join(OUT_R04, "scanner-checkpoints");
const WEB_PORT = 3098;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;

fs.mkdirSync(CP_DIR, { recursive: true });
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {}
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForUrl(url, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (r.ok) return true;
    } catch {}
    await delay(400);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

function startHtmlFixtureServer(chaptersMap, failSet) {
  const chapterFetches = [];
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/book/r04-100" || urlPath === "/book/r04-100/") {
      const links = Array.from({ length: 100 }, (_, i) => {
        const n = i + 1;
        return `<li><a href="/book/r04-100/chuong-${n}">Chương ${n}: Ký ức sân ga số 4</a></li>`;
      }).join("\n");
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>QA Scanner 100 Real 2PID ${RUN_ID}</title></head><body><h1>QA Scanner 100 Real 2PID ${RUN_ID}</h1><div class="author">QA Fixture</div><div class="description">Bộ mẫu HTML 100 chương kiểm chứng CrawlJobManager 2-PID.</div><div class="list-chapter"><ul>${links}</ul></div></body></html>`;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    const m = urlPath.match(/^\/book\/r04-100\/chuong-(\d+)$/);
    if (m) {
      const num = Number(m[1]);
      chapterFetches.push({ num, at: Date.now() });
      if (failSet.has(num)) {
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`Controlled QA 503 failure on chapter ${num}`);
        return;
      }
      const ch = chaptersMap.get(num);
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${ch.title}</title></head><body><h1>${ch.title}</h1><div id="chaptercontent"><p>${ch.content}</p><p>Đoạn phụ xác thực độ dài chuẩn cho chương ${num} thuộc bộ thử nghiệm ${RUN_ID}.</p></div></body></html>`;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        origin: `http://127.0.0.1:${addr.port}`,
        getChapterFetches: () => [...chapterFetches],
        resetChapterFetches: () => {
          chapterFetches.length = 0;
        },
      });
    });
  });
}

async function loginAndCookie(browser) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const qaEmail = "qa_v43_1_admin@lumina.local";
  const qaPass = `QaV431_${RUN_ID}_Pass!`;
  await page.goto(`${WEB_BASE}/login`, { waitUntil: "networkidle2", timeout: 30000 });
  for (const inp of await page.$$("input")) {
    const t = await inp.evaluate((el) => el.getAttribute("type") || "text");
    if (t === "text" || t === "email") await inp.type(qaEmail);
    else if (t === "password") await inp.type(qaPass);
  }
  const submitBtn = await page.$('button[type="submit"]');
  if (submitBtn) await submitBtn.click();
  await delay(2000);
  return page;
}

async function main() {
  const qaEnvMap = parse(fs.readFileSync(path.join(QA_WEB, ".env"), "utf8"));
  await assertPortFree(WEB_PORT, "127.0.0.1", "web");
  assertQaContext({
    runId: V43_BASE_RUN_ID,
    dbName: QA_DB,
    databaseUrl: qaEnvMap.DATABASE_URL,
    sourceRoot: APP_ROOT,
    workspaceDir: QA_WEB,
    uploadsDir: path.join(QA_WEB, "public", "uploads"),
    audioCacheDir: path.join(QA_WEB, "public", "audio", "cache"),
    webPort: WEB_PORT,
  });

  const qaPrisma = new PrismaClient({ datasourceUrl: qaEnvMap.DATABASE_URL });
  const [qaRow] = await qaPrisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  assert.equal(qaRow.db, QA_DB, `Expected QA DB ${QA_DB}, got ${qaRow.db}`);

  const qaEmail = "qa_v43_1_admin@lumina.local";
  const qaPass = `QaV431_${RUN_ID}_Pass!`;
  const hashed = await bcrypt.hash(qaPass, 10);
  await qaPrisma.user.upsert({
    where: { email: qaEmail },
    update: { passwordHash: hashed, role: 2, provider: 0 },
    create: { username: "qa_v43_1_admin", email: qaEmail, passwordHash: hashed, provider: 0, role: 2 },
  });

  // Clean old checkpoint & test story for this runId
  const cpFile = path.join(CP_DIR, "jobs.json");
  if (fs.existsSync(cpFile)) fs.unlinkSync(cpFile);
  const storyTitle = `QA Scanner 100 Real 2PID ${RUN_ID}`;
  await qaPrisma.story.deleteMany({ where: { title: storyTitle } });

  const chaptersMap = new Map();
  for (let i = 1; i <= 100; i++) {
    chaptersMap.set(i, {
      chapterNumber: i,
      title: `Chương ${i}: Ký ức sân ga số 4`,
      content: `Nội dung chuẩn chương ${i} kiểm chứng Scanner thật 2-PID (${RUN_ID}). An giữ chiếc vé đồng tại sân ga số 4 lúc 00:17.`,
    });
  }
  const failSet = new Set();
  const fx = await startHtmlFixtureServer(chaptersMap, failSet);
  const targetUrl = `${fx.origin}/book/r04-100`;

  const nextCli = path.resolve(APP_ROOT, "node_modules", "next", "dist", "bin", "next");
  const startWebServer = (logName) => {
    const fd = fs.openSync(path.join(OUT_R04, logName), "w");
    return spawn(process.execPath, [nextCli, "start", "-H", "127.0.0.1", "-p", String(WEB_PORT)], {
      cwd: QA_WEB,
      env: {
        ...process.env,
        ...qaEnvMap,
        PORT: String(WEB_PORT),
        NODE_ENV: "production",
        NEXTAUTH_URL: WEB_BASE,
        LUMINA_SCANNER_CHECKPOINT_DIR: CP_DIR,
        LUMINA_QA_ALLOW_LOOPBACK_ORIGIN: fx.origin,
        AI_SERVICE_URL: "http://127.0.0.1:59998",
      },
      stdio: ["ignore", fd, fd],
      windowsHide: true,
    });
  };

  let srv1 = null;
  let srv2 = null;
  let browser = null;
  const pidLifecycle = [];

  try {
    // --- PHASE 1: Start QA Next.js Server PID #1 -> Enqueue 100-chapter crawl via REAL POST /api/admin/scanner/jobs -> KILL AT >= 40 ---
    srv1 = startWebServer("web_pid1.log");
    const pid1 = srv1.pid;
    pidLifecycle.push({ phase: "start_pid1", pid: pid1, at: new Date().toISOString() });
    await waitForUrl(`${WEB_BASE}/api/health`, 60000);

    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
    const page1 = await loginAndCookie(browser);
    await page1.goto(`${WEB_BASE}/admin/scanner`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await delay(800);

    const enq1 = await page1.evaluate(async (u) => {
      const r = await fetch("/api/admin/scanner/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: u, storyType: 0, crawlEngine: "html_turbo", aiEnrich: false, rebuild: false }),
      });
      return { status: r.status, body: await r.json() };
    }, targetUrl);
    assert.equal(enq1.status, 200, `Enqueue PID #1 failed: ${JSON.stringify(enq1)}`);

    // Wait until REAL CrawlJobManager has committed >= 40 chapters in QA SQL Server, then HARD KILL PID #1!
    let savedAtKill = [];
    const deadline1 = Date.now() + 90_000;
    while (Date.now() < deadline1) {
      const st = await qaPrisma.story.findFirst({ where: { title: storyTitle } });
      if (st) {
        const chs = await qaPrisma.chapter.findMany({ where: { storyId: st.id }, orderBy: { chapterNumber: "asc" } });
        if (chs.length >= 40) {
          killTree(pid1);
          pidLifecycle.push({ phase: "killed_pid1_mid_crawl", pid: pid1, chaptersInDbAtKill: chs.length, at: new Date().toISOString() });
          await delay(1200);
          break;
        }
      }
      await delay(300);
    }

    const pid1Dead = !isPidAlive(pid1);
    assert.equal(pid1Dead, true, `QA Server PID #1 (${pid1}) must be DEAD after hard kill!`);
    const storyAfterKill = await qaPrisma.story.findFirst({ where: { title: storyTitle } });
    assert.ok(storyAfterKill, "Story must exist in QA DB after PID #1 kill");
    savedAtKill = await qaPrisma.chapter.findMany({
      where: { storyId: storyAfterKill.id },
      orderBy: { chapterNumber: "asc" },
    });
    assert.ok(savedAtKill.length >= 40 && savedAtKill.length < 100, `Expected 40..99 chapters saved before kill, got ${savedAtKill.length}`);
    const snapshotKilled = new Map(savedAtKill.map((r) => [r.chapterNumber, { id: r.id, hash: sha(r.contentOriginal) }]));
    // Pick 2 chapters NOT yet crawled (prefer 55 & 78 if uncrawled, else last 2 uncrawled)
    const uncrawledNums = Array.from({ length: 100 }, (_, i) => i + 1).filter((n) => !snapshotKilled.has(n));
    const failPair =
      uncrawledNums.includes(55) && uncrawledNums.includes(78)
        ? [55, 78]
        : [uncrawledNums[Math.floor(uncrawledNums.length / 3)], uncrawledNums[Math.floor((uncrawledNums.length * 2) / 3)]];
    failPair.forEach((n) => failSet.add(n));
    console.log(`[R04-2PID] Killed PID #1 (${pid1}) at ${savedAtKill.length}/100 chapters; injecting controlled 503 on ${JSON.stringify(failPair)}`);

    // --- PHASE 2: Start QA Next.js Server PID #2 (distinct PID!) -> Verify hydrated PARTIAL -> Resume -> Fails ONLY failPair -> UI shows them! ---
    await assertPortFree(WEB_PORT, "127.0.0.1", "web");
    srv2 = startWebServer("web_pid2.log");
    const pid2 = srv2.pid;
    assert.notEqual(pid2, pid1, "PID #2 must differ from PID #1");
    pidLifecycle.push({ phase: "start_pid2", pid: pid2, at: new Date().toISOString() });
    await waitForUrl(`${WEB_BASE}/api/health`, 60000);

    const page2 = await loginAndCookie(browser);
    await page2.goto(`${WEB_BASE}/admin/scanner`, { waitUntil: "networkidle2", timeout: 30000 });
    await delay(1000);

    // Check hydrated job list from REAL GET /api/admin/scanner/jobs
    const jobsAfterRestart = await page2.evaluate(async () => {
      const r = await fetch("/api/admin/scanner/jobs", { cache: "no-store" });
      return r.json();
    });
    const hydratedJob = (jobsAfterRestart.jobs || []).find((j) => j.url === targetUrl);
    assert.ok(hydratedJob, "Hydrated job must exist after restart on PID #2");
    assert.equal(hydratedJob.status, "PARTIAL", `Expected hydrated status PARTIAL, got ${hydratedJob.status}`);
    const uiTextHydrated = await page2.evaluate(() => document.body.innerText);
    assert.ok(uiTextHydrated.includes("Thử lại mục thiếu"), "AdminScannerView must render 'Thử lại mục thiếu' button for hydrated PARTIAL job");

    // Resume via REAL POST /api/admin/scanner/jobs (triggered by clicking 'Thử lại mục thiếu'!)
    fx.resetChapterFetches();
    const retryBtnClicked = await page2.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").includes("Thử lại mục thiếu"));
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    });
    assert.equal(retryBtnClicked, true, "Must click real 'Thử lại mục thiếu' button in UI");

    // Wait for PID #2 job to settle at PARTIAL (98/100) with exact 2 failed chapters!
    let settledJob = null;
    const deadline2 = Date.now() + 90_000;
    while (Date.now() < deadline2) {
      await delay(800);
      const listRes = await page2.evaluate(async () => (await fetch("/api/admin/scanner/jobs", { cache: "no-store" })).json());
      const newest = (listRes.jobs || []).find((j) => j.url === targetUrl && j.id !== hydratedJob.id);
      if (newest && newest.status !== "RUNNING" && newest.status !== "QUEUED") {
        settledJob = newest;
        break;
      }
    }
    assert.ok(settledJob, "Resumed job must finish");
    assert.equal(settledJob.status, "PARTIAL", `Expected PARTIAL with 2 controlled failures, got ${settledJob.status}`);
    assert.deepEqual(settledJob.failedChapters, failPair, `Expected failedChapters=${JSON.stringify(failPair)}, got ${JSON.stringify(settledJob.failedChapters)}`);

    // Reload /admin/scanner UI and verify UI visibly shows exact 2 failed chapters + screenshot!
    await page2.reload({ waitUntil: "networkidle2", timeout: 30000 });
    await delay(1000);
    const uiPartialText = await page2.evaluate(() => document.body.innerText);
    assert.ok(uiPartialText.includes(`Thiếu/lỗi chương: ${failPair.join(", ")}`), `UI must display missing chapters ${failPair.join(", ")}`);
    await page2.screenshot({ path: path.join(OUT_R04, "scanner_ui_partial_missing2.png") });

    // Verify ALL original saved chapter IDs & SHA-256 hashes from PID #1 are 100% UNCHANGED!
    const rowsAfter98 = await qaPrisma.chapter.findMany({ where: { storyId: storyAfterKill.id }, orderBy: { chapterNumber: "asc" } });
    assert.equal(rowsAfter98.length, 98, `Expected 98 chapters in DB, got ${rowsAfter98.length}`);
    for (const [num, prev] of snapshotKilled.entries()) {
      const cur = rowsAfter98.find((r) => r.chapterNumber === num);
      assert.ok(cur && cur.id === prev.id && sha(cur.contentOriginal) === prev.hash, `Original chapter ${num} altered across restart!`);
    }

    // --- PHASE 3: Fix source for failPair -> click 'Thử lại mục thiếu' -> verify ONLY 2 chapter HTTP fetches -> 100/100 COMPLETED! ---
    failSet.clear();
    fx.resetChapterFetches();
    await page2.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").includes("Thử lại mục thiếu"));
      if (btn) btn.click();
    });
    let completedJob = null;
    const deadline3 = Date.now() + 60_000;
    while (Date.now() < deadline3) {
      await delay(600);
      const listRes = await page2.evaluate(async () => (await fetch("/api/admin/scanner/jobs", { cache: "no-store" })).json());
      const newest = (listRes.jobs || []).find((j) => j.url === targetUrl && j.id !== settledJob.id && j.id !== hydratedJob.id);
      if (newest && newest.status !== "RUNNING" && newest.status !== "QUEUED") {
        completedJob = newest;
        break;
      }
    }
    assert.ok(completedJob, "Retry-2 job must finish");
    assert.equal(completedJob.status, "COMPLETED", `Expected COMPLETED, got ${completedJob.status}`);
    const retryFetchedNums = fx.getChapterFetches().map((f) => f.num).sort((a, b) => a - b);
    assert.deepEqual(retryFetchedNums, failPair, `Retry must fetch ONLY the 2 missing chapters ${JSON.stringify(failPair)}, fetched ${JSON.stringify(retryFetchedNums)}`);

    const rowsAfter100 = await qaPrisma.chapter.findMany({ where: { storyId: storyAfterKill.id }, orderBy: { chapterNumber: "asc" } });
    assert.equal(rowsAfter100.length, 100);
    const snap100 = new Map(rowsAfter100.map((r) => [r.chapterNumber, { id: r.id, hash: sha(r.contentOriginal) }]));

    // --- PHASE 4: Re-import full 100 with rebuild=false -> 0 duplicates & 0 chapter fetches! ---
    fx.resetChapterFetches();
    const reimp = await page2.evaluate(async (u) => {
      const r = await fetch("/api/admin/scanner/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: u, storyType: 0, crawlEngine: "html_turbo", aiEnrich: false, rebuild: false }),
      });
      return r.json();
    }, targetUrl);
    const reimpId = reimp.job?.id;
    const deadline4 = Date.now() + 30_000;
    while (Date.now() < deadline4) {
      await delay(500);
      const listRes = await page2.evaluate(async () => (await fetch("/api/admin/scanner/jobs", { cache: "no-store" })).json());
      const cur = (listRes.jobs || []).find((j) => j.id === reimpId);
      if (cur && cur.status !== "RUNNING" && cur.status !== "QUEUED") break;
    }
    const reimpFetches = fx.getChapterFetches().length;
    const rowsAfterReimport = await qaPrisma.chapter.findMany({ where: { storyId: storyAfterKill.id } });
    assert.equal(rowsAfterReimport.length, 100, "Re-import must create 0 duplicates");
    assert.equal(reimpFetches, 0, "Re-import of 100 already-saved chapters must do 0 chapter HTTP fetches");

    // --- PHASE 5: Edit 1 source chapter (Ch.10) -> rebuild=true -> verify ONLY Ch.10 hash changes & 99 stay identical! ---
    chaptersMap.set(10, {
      chapterNumber: 10,
      title: "Chương 10 (ĐÃ SỬA NGUỒN): Ký ức sân ga số 4",
      content: `Nội dung ĐÃ CẬP NHẬT duy nhất cho chương 10 (${RUN_ID}) — kiểm chứng chỉ 1 chương đổi hash qua CrawlJobManager thật.`,
    });
    const upd = await page2.evaluate(async (u) => {
      const r = await fetch("/api/admin/scanner/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: u, storyType: 0, crawlEngine: "html_turbo", aiEnrich: false, rebuild: true }),
      });
      return r.json();
    }, targetUrl);
    const updId = upd.job?.id;
    const deadline5 = Date.now() + 90_000;
    while (Date.now() < deadline5) {
      await delay(600);
      const listRes = await page2.evaluate(async () => (await fetch("/api/admin/scanner/jobs", { cache: "no-store" })).json());
      const cur = (listRes.jobs || []).find((j) => j.id === updId);
      if (cur && cur.status !== "RUNNING" && cur.status !== "QUEUED") break;
    }
    const rowsFinal = await qaPrisma.chapter.findMany({ where: { storyId: storyAfterKill.id }, orderBy: { chapterNumber: "asc" } });
    assert.equal(rowsFinal.length, 100);
    const changedChapters = rowsFinal.filter((r) => sha(r.contentOriginal) !== snap100.get(r.chapterNumber)?.hash).map((r) => r.chapterNumber);
    assert.deepEqual(changedChapters, [10], `Only Ch.10 should change hash, got ${JSON.stringify(changedChapters)}`);

    const rawDiskCp = fs.readFileSync(cpFile, "utf8");
    assert.equal(rawDiskCp.includes("customCookie"), false, "Disk checkpoint must never leak customCookie");

    const report = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      realCrawlJobManagerAndUi: true,
      storyId: storyAfterKill.id,
      pidLifecycle,
      pid1,
      pid2,
      distinctPids: pid1 !== pid2,
      pid1DeadAfterKill: pid1Dead,
      chaptersSavedBeforeKill: savedAtKill.length,
      originalSavedIdsAndHashesPreserved: true,
      hydratedStatusOnPid2: hydratedJob.status,
      controlledFailChapters: failPair,
      uiDisplayedMissingChapters: true,
      uiScreenshotPath: path.relative(APP_ROOT, path.join(OUT_R04, "scanner_ui_partial_missing2.png")),
      retryOnlyMissingHttpFetches: retryFetchedNums,
      finalStatusAfterRetry: completedJob.status,
      reimportDuplicates: rowsAfterReimport.length - 100,
      reimportHttpFetches: reimpFetches,
      singleChapterEditChangedNumbers: changedChapters,
      checkpointZeroCookieLeaks: true,
    };
    fs.writeFileSync(path.join(OUT_R04, "r04-2pid-report.json"), JSON.stringify(report, null, 2), "utf8");
    console.log("[R04-2PID] PASS:", JSON.stringify(report, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (srv1?.pid) killTree(srv1.pid);
    if (srv2?.pid) killTree(srv2.pid);
    fx.server.close();
    await qaPrisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[R04-2PID] FATAL:", err);
  process.exit(1);
});
