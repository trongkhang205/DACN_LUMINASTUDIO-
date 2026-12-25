/**
 * V43.1 Section B1 — Live Reproduction of R11-R13 eventId / timelineVersion HTTP 500 Bug BEFORE Fix
 * - Runs strictly against isolated QA DB (`LuminaV43_QA_20261225_112054_0b2133e58e`) and QA Web `:3098`.
 * - Does NOT start or call GPU renderer (points LOCAL_COMIC_RENDERER_URL to dead port so invalid input cannot touch GPU).
 * - Captures exact request, HTTP 500 response, traceId, and server stderr log before any code edit.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { stripTypeScriptTypes } from "node:module";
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
const OUT_DIR = path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R11_R13");
const WEB_PORT = 3098;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.copyFileSync(
  path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R18", "demo-snapshot-before.json"),
  path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "demo-snapshot-before.json")
);

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {}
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

async function loadStateAt() {
  const tsSrc = fs.readFileSync(path.join(APP_ROOT, "src", "lib", "studio", "character-state.ts"), "utf8");
  const jsSrc = stripTypeScriptTypes(tsSrc);
  const url = `data:text/javascript;base64,${Buffer.from(jsSrc, "utf8").toString("base64")}`;
  return import(url);
}

async function main() {
  // 1. Direct stateAt reproduction matching REVIEW-20261225-2215.md
  const { stateAt } = await loadStateAt();
  const sampleLedger = {
    timelineVersion: 1,
    characters: {
      an: {
        id: "an",
        canonicalName: "An",
        fixedTraitsEn: "amber eyes, yellow raincoat",
        appearanceVersion: 1,
        defaultOutfitId: "yellow_raincoat",
        referenceIds: [],
      },
    },
    events: [{ id: "ch1_ev1", chapterNumber: 1, narrativeOrder: 1, storyTime: 10, mutations: [] }],
  };

  let directPanel1Error = null;
  try {
    stateAt("an", "panel_1", 1, sampleLedger);
  } catch (e) {
    directPanel1Error = e instanceof Error ? e.message : String(e);
  }
  const directCh1Ev1 = stateAt("an", "ch1_ev1", 1, sampleLedger);

  // 2. Live HTTP/Chromium reproduction against unpatched QA :3098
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
  const qaUser = await qaPrisma.user.upsert({
    where: { email: qaEmail },
    update: { passwordHash: hashed, role: 2, provider: 0 },
    create: { username: "qa_v43_1_admin", email: qaEmail, passwordHash: hashed, provider: 0, role: 2 },
  });

  // Create 2-chapter QA story where Ch1 and Ch2 BOTH have panel 1 with different states!
  const project = await qaPrisma.studioProject.create({
    data: {
      userId: qaUser.id,
      title: `QA B1 Repro 2-Chapter Panel 1 (${RUN_ID})`,
      description: "Reproduce Unknown eventId panel_1 vs ch1_ev1/ch2_ev1 BEFORE fixing code.",
      workType: "COMIC_ADAPTATION",
      sourceType: "NOVEL",
      artStyle: "manhwa_color",
    },
  });
  const charAn = await qaPrisma.studioCharacter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      name: "An",
      role: "Protagonist",
      userPromptVi: "Hai mắt hổ phách, áo mưa vàng",
      appearancePromptEn: "young Vietnamese woman, two amber eyes, short brown hair, yellow raincoat",
      seed: 4301,
    },
  });
  const charMinh = await qaPrisma.studioCharacter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      name: "Minh",
      role: "Support",
      userPromptVi: "Mắt xanh, áo khoác xanh navy",
      appearancePromptEn: "young Vietnamese man, blue eyes, short black hair, navy blue jacket",
      seed: 4302,
    },
  });
  const ch1 = await qaPrisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      chapterNumber: 1,
      title: "Chương 1: Vé đồng trên sân ga",
      continuityLedgerJson: JSON.stringify({
        timelineVersion: 2,
        events: [
          {
            id: "ch1_ev1",
            chapterNumber: 1,
            narrativeOrder: 1,
            storyTime: 10,
            mutations: [{ kind: "acquire_prop", characterId: charAn.id, propId: "brass_ticket", unique: true }],
          },
        ],
      }),
    },
  });
  const ch2 = await qaPrisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      chapterNumber: 2,
      title: "Chương 2: Trao vé & băng tay trái",
      continuityLedgerJson: JSON.stringify({
        timelineVersion: 2,
        events: [
          {
            id: "ch2_ev1",
            chapterNumber: 2,
            narrativeOrder: 2,
            storyTime: 20,
            mutations: [
              { kind: "transfer_prop", fromCharacterId: charAn.id, toCharacterId: charMinh.id, propId: "brass_ticket", unique: true },
              { kind: "add_injury", characterId: charAn.id, injury: "left_wrist_bandage" },
            ],
          },
        ],
      }),
    },
  });

  // Also create a legacy project with NO continuityLedgerJson to reproduce legacy HTTP 500
  const legacyProject = await qaPrisma.studioProject.create({
    data: {
      userId: qaUser.id,
      title: `QA B1 Legacy No Ledger (${RUN_ID})`,
      workType: "COMIC_ORIGINAL",
      sourceType: "PROMPT",
      artStyle: "manhwa_color",
    },
  });
  const legacyChar = await qaPrisma.studioCharacter.create({
    data: {
      projectId: legacyProject.id,
      userId: qaUser.id,
      name: "Kael",
      role: "Protagonist",
      userPromptVi: "Kiếm sĩ áo đen",
      appearancePromptEn: "young swordsman in black coat",
      seed: 4309,
    },
  });

  const serverLogPath = path.join(OUT_DIR, "b1-server.log");
  const serverLogFd = fs.openSync(serverLogPath, "w");
  let webSrv = null;
  let browser = null;

  try {
    const nextCli = path.resolve(APP_ROOT, "node_modules", "next", "dist", "bin", "next");
    webSrv = spawn(process.execPath, [nextCli, "start", "-H", "127.0.0.1", "-p", String(WEB_PORT)], {
      cwd: QA_WEB,
      env: {
        ...process.env,
        ...qaEnvMap,
        PORT: String(WEB_PORT),
        NODE_ENV: "production",
        NEXTAUTH_URL: WEB_BASE,
        LOCAL_COMIC_RENDERER_URL: "http://127.0.0.1:59999",
      },
      stdio: ["ignore", serverLogFd, serverLogFd],
      windowsHide: true,
    });
    await waitForUrl(`${WEB_BASE}/api/health`, 60000);

    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    // Sign in via real /login form
    await page.goto(`${WEB_BASE}/login`, { waitUntil: "networkidle2", timeout: 30000 });
    for (const inp of await page.$$("input")) {
      const t = await inp.evaluate((el) => el.getAttribute("type") || "text");
      if (t === "text" || t === "email") await inp.type(qaEmail);
      else if (t === "password") await inp.type(qaPass);
    }
    const submitBtn = await page.$('button[type="submit"]');
    if (submitBtn) await submitBtn.click();
    await delay(2000);

    // Navigate to /create and capture exact UI-shaped POST /api/studio/novel-to-comic/render-panel calls
    await page.goto(`${WEB_BASE}/create`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await delay(1000);

    const callRender = async (label, payload) => {
      return page.evaluate(
        async ({ label, payload }) => {
          const r = await fetch("/api/studio/novel-to-comic/render-panel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const body = await r.json().catch(() => ({}));
          return { label, status: r.status, request: payload, response: body };
        },
        { label, payload }
      );
    };

    const reproCh1Panel1 = await callRender("ch1_ui_sends_panel_1", {
      projectId: project.id,
      chapterId: ch1.id,
      traceId: `b1_repro_ch1_p1_${Date.now()}`,
      eventId: "panel_1",
      timelineVersion: 1,
      visibleCharacterIds: [charAn.id],
      imagePromptEn: "An holding a brass ticket on rainy platform 4 at 00:17",
      sceneType: "character",
      aspectRatio: "3:4",
      quality: "draft",
      panelIndex: 0,
    });

    const reproCh2Panel1 = await callRender("ch2_ui_sends_panel_1", {
      projectId: project.id,
      chapterId: ch2.id,
      traceId: `b1_repro_ch2_p1_${Date.now()}`,
      eventId: "panel_1",
      timelineVersion: 1,
      visibleCharacterIds: [charAn.id],
      imagePromptEn: "An with bandaged left wrist standing in train car 2",
      sceneType: "character",
      aspectRatio: "3:4",
      quality: "draft",
      panelIndex: 0,
    });

    const reproLegacyPanel1 = await callRender("legacy_project_empty_ledger_panel_1", {
      projectId: legacyProject.id,
      traceId: `b1_repro_legacy_p1_${Date.now()}`,
      eventId: "panel_1",
      timelineVersion: 1,
      visibleCharacterIds: [legacyChar.id],
      imagePromptEn: "Kael holding a glowing sword in a misty valley",
      sceneType: "character",
      aspectRatio: "3:4",
      quality: "draft",
      panelIndex: 0,
    });

    const report = {
      runId: RUN_ID,
      capturedAt: new Date().toISOString(),
      phase: "BEFORE_FIX_REPRODUCTION",
      directStateAtCheck: {
        panel1Error: directPanel1Error,
        ch1Ev1Resolved: directCh1Ev1,
      },
      qaFixtures: {
        projectId: project.id,
        ch1Id: ch1.id,
        ch2Id: ch2.id,
        charAnId: charAn.id,
        charMinhId: charMinh.id,
        legacyProjectId: legacyProject.id,
        legacyCharId: legacyChar.id,
      },
      httpRepros: [reproCh1Panel1, reproCh2Panel1, reproLegacyPanel1],
      serverLogPath: path.relative(APP_ROOT, serverLogPath),
    };
    fs.writeFileSync(path.join(OUT_DIR, "b1-repro.json"), JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (webSrv?.pid) killTree(webSrv.pid);
    fs.closeSync(serverLogFd);
    await qaPrisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[B1-REPRO] FATAL:", err);
  process.exit(1);
});
