/**
 * V43.1 Section B1 (Post-Fix) + B5 — Live QA Verification on Isolated QA :3098 via Chromium
 * - Verifies B1 before-GPU rejection: panel_1 -> 404 UNKNOWN_EVENT_ID (was 500), stale version -> 409 TIMELINE_VERSION_CONFLICT.
 * - Verifies B5: Create real page -> Save -> Reload -> Edit 1 panel -> Server Undo -> Reload.
 * - Deeply compares NORMALIZED active fields (image, prompt, order, dialogue, speaker, references, state) before & after undo,
 *   explicitly documenting excluded metadata (`previousSnapshot` two-way redo slot + `updatedAt`).
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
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
const OUT_DIR = path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID, "R11_R13");
const WEB_PORT = 3098;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;

fs.mkdirSync(OUT_DIR, { recursive: true });
const sha = (v) => crypto.createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex");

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

/**
 * Extracts normalized active content of a StudioComicPage for strict undo verification.
 * Explicitly excludes ONLY:
 *  - `updatedAt` (DB write timestamp updated on every SQL UPDATE)
 *  - `panelsJson.previousSnapshot` (two-way undo/redo history slot written by PUT /api/studio/pages)
 */
function normalizeStudioPage(pageRow) {
  const parsed = JSON.parse(pageRow.panelsJson || "{}");
  const panels = Array.isArray(parsed.panels) ? parsed.panels : [];
  return {
    title: pageRow.title,
    layoutTemplate: pageRow.layoutTemplate,
    composedImageUrl: pageRow.composedImageUrl ?? null,
    rawComposedUrl: parsed.rawComposedUrl ?? null,
    panelBounds: parsed.panelBounds ?? null,
    canvasBubbles: parsed.canvasBubbles ?? null,
    panels: panels.map((p) => ({
      panelNumber: p.panelNumber,
      imageUrl: p.imageUrl ?? null,
      imagePromptEn: p.imagePromptEn ?? "",
      cameraShot: p.cameraShot ?? "",
      sceneDescriptionVi: p.sceneDescriptionVi ?? "",
      eventId: p.eventId ?? null,
      timelineVersion: p.timelineVersion ?? null,
      charactersInPanel: p.charactersInPanel ?? [],
      referenceImageUrls: p.referenceImageUrls ?? [],
      resolvedStateSummary: p.resolvedStateSummary ?? null,
      bubbles: (p.bubbles || []).map((b) => ({
        id: b.id,
        speaker: b.speaker ?? "",
        text: b.text ?? "",
        shape: b.shape ?? "oval",
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
      })),
    })),
  };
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
  const qaUser = await qaPrisma.user.upsert({
    where: { email: qaEmail },
    update: { passwordHash: hashed, role: 2, provider: 0 },
    create: { username: "qa_v43_1_admin", email: qaEmail, passwordHash: hashed, provider: 0, role: 2 },
  });

  // Load the exact B1 fixtures created earlier
  const b1Repro = JSON.parse(fs.readFileSync(path.join(OUT_DIR, "b1-repro.json"), "utf8"));
  const { projectId, ch1Id, ch2Id, charAnId, legacyProjectId, legacyCharId } = b1Repro.qaFixtures;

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
      stdio: "ignore",
      windowsHide: true,
    });
    await waitForUrl(`${WEB_BASE}/api/health`, 60000);

    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    await page.goto(`${WEB_BASE}/login`, { waitUntil: "networkidle2", timeout: 30000 });
    for (const inp of await page.$$("input")) {
      const t = await inp.evaluate((el) => el.getAttribute("type") || "text");
      if (t === "text" || t === "email") await inp.type(qaEmail);
      else if (t === "password") await inp.type(qaPass);
    }
    const submitBtn = await page.$('button[type="submit"]');
    if (submitBtn) await submitBtn.click();
    await delay(2000);
    await page.goto(`${WEB_BASE}/create`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await delay(1000);

    const postJson = (url, payload) =>
      page.evaluate(
        async ({ url, payload }) => {
          const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          return { status: r.status, body: await r.json().catch(() => ({})) };
        },
        { url, payload }
      );

    // 1. Post-Fix B1 Checks (ALL must fail cleanly with 4xx BEFORE touching GPU!)
    const postUnknownEv = await postJson("/api/studio/novel-to-comic/render-panel", {
      projectId,
      chapterId: ch1Id,
      traceId: `b1_post_unknown_${Date.now()}`,
      eventId: "panel_1",
      timelineVersion: 2,
      visibleCharacterIds: [charAnId],
      imagePromptEn: "An holding brass ticket on platform 4",
      aspectRatio: "3:4",
    });
    assert.equal(postUnknownEv.status, 404, `Expected 404 UNKNOWN_EVENT_ID, got ${JSON.stringify(postUnknownEv)}`);
    assert.equal(postUnknownEv.body.code, "UNKNOWN_EVENT_ID");

    const postStaleVer = await postJson("/api/studio/novel-to-comic/render-panel", {
      projectId,
      chapterId: ch1Id,
      traceId: `b1_post_stale_${Date.now()}`,
      eventId: "ch1_ev1",
      timelineVersion: 1,
      visibleCharacterIds: [charAnId],
      imagePromptEn: "An holding brass ticket on platform 4",
      aspectRatio: "3:4",
    });
    assert.equal(postStaleVer.status, 409, `Expected 409 TIMELINE_VERSION_CONFLICT, got ${JSON.stringify(postStaleVer)}`);
    assert.equal(postStaleVer.body.code, "TIMELINE_VERSION_CONFLICT");
    assert.equal(postStaleVer.body.serverTimelineVersion, 2);

    const postFutureEv = await postJson("/api/studio/novel-to-comic/render-panel", {
      projectId,
      chapterId: ch1Id,
      traceId: `b1_post_future_${Date.now()}`,
      eventId: "ch2_ev1",
      timelineVersion: 2,
      visibleCharacterIds: [charAnId],
      imagePromptEn: "An in chapter 1",
      aspectRatio: "3:4",
    });
    assert.equal(postFutureEv.status, 409, `Expected 409 FUTURE_EVENT_FORBIDDEN, got ${JSON.stringify(postFutureEv)}`);
    assert.equal(postFutureEv.body.code, "FUTURE_EVENT_FORBIDDEN");

    const postLegacyBogusEv = await postJson("/api/studio/novel-to-comic/render-panel", {
      projectId: legacyProjectId,
      traceId: `b1_post_legacy_bad_${Date.now()}`,
      eventId: "panel_1",
      visibleCharacterIds: [legacyCharId],
      imagePromptEn: "Kael in misty valley",
      aspectRatio: "3:4",
    });
    assert.equal(postLegacyBogusEv.status, 404, `Expected 404 UNKNOWN_EVENT_ID on legacy bogus eventId, got ${JSON.stringify(postLegacyBogusEv)}`);

    // 2. B5 Real Page Create -> Save -> Reload -> Edit Panel 1 -> Undo -> Reload -> Normalized Deep Equality!
    const initialPanels = [
      {
        panelNumber: 1,
        cameraShot: "medium two-shot",
        imagePromptEn: "An in yellow raincoat holding antique brass ticket on rainy platform 4",
        sceneDescriptionVi: "An giữ chiếc vé đồng ở Chương 1",
        imageUrl: "/uploads/v43_1_b5_p1_v1.jpg",
        eventId: "ch1_ev1",
        timelineVersion: 2,
        charactersInPanel: ["An"],
        referenceImageUrls: ["/uploads/forge_an_v1.jpg"],
        resolvedStateSummary: { propIds: ["brass_ticket"], injuries: [] },
        bubbles: [
          { id: "b5_1", speaker: "An", text: "Chiếc vé đồng của mẹ lại nóng lên rồi.", shape: "oval", x: 6, y: 6, width: 42, height: 18 },
        ],
      },
      {
        panelNumber: 2,
        cameraShot: "close-up",
        imagePromptEn: "An holding handheld radio listening to Minh offscreen",
        sceneDescriptionVi: "Minh gọi qua bộ đàm ngoài khung",
        imageUrl: "/uploads/v43_1_b5_p2_v1.jpg",
        eventId: "ch1_ev1",
        timelineVersion: 2,
        charactersInPanel: ["An"],
        referenceImageUrls: ["/uploads/forge_an_v1.jpg"],
        resolvedStateSummary: { propIds: ["brass_ticket"], injuries: [], offscreenIds: ["Minh"] },
        bubbles: [
          { id: "b5_2", speaker: "Minh (Radio)", text: "Chị An ơi, sân ga số 4 sắp mất điện!", shape: "oval", x: 52, y: 8, width: 42, height: 18 },
        ],
      },
    ];

    const createPageRes = await postJson("/api/studio/pages", {
      projectId,
      chapterId: ch1Id,
      chapterNumber: 1,
      title: "B5 Kiểm Chứng Hoàn Tác — Trang 1",
      layoutTemplate: "webtoon_duo_breath",
      panels: initialPanels,
      composeNow: false,
    });
    assert.ok(createPageRes.status === 200 || createPageRes.status === 201, `Create page failed: ${JSON.stringify(createPageRes)}`);
    const pageId = createPageRes.body.page.id;

    // Reload from real GET /api/studio/projects/[id]
    const reloadFetchPage = () =>
      page.evaluate(
        async ({ pid, pgId }) => {
          const r = await fetch(`/api/studio/projects/${pid}`);
          const d = await r.json();
          const pg = (d.project?.pages || []).find((x) => x.id === pgId);
          return { status: r.status, page: pg || null };
        },
        { pid: projectId, pgId: pageId }
      );

    const beforeReload = await reloadFetchPage();
    assert.equal(beforeReload.status, 200);
    assert.ok(beforeReload.page, "Saved page must survive reload");
    const normalizedBefore = normalizeStudioPage(beforeReload.page);
    const hashBeforeNormalized = sha(normalizedBefore);
    const rawHashBefore = sha(beforeReload.page.panelsJson);

    // Edit Panel 1 (dialogue, speaker, prompt, imageUrl, state)
    const editedPanels = structuredClone(initialPanels);
    editedPanels[0].imageUrl = "/uploads/v43_1_b5_p1_EDITED.jpg";
    editedPanels[0].imagePromptEn = "EDITED PROMPT: An running across bridge";
    editedPanels[0].bubbles[0].speaker = "An (Sửa)";
    editedPanels[0].bubbles[0].text = "Thoại đã sửa để thử hoàn tác!";
    editedPanels[0].resolvedStateSummary = { propIds: [], injuries: ["left_wrist_bandage"] };

    const editPageRes = await postJson("/api/studio/pages", {
      projectId,
      pageId,
      chapterId: ch1Id,
      chapterNumber: 1,
      title: "B5 Đã Sửa Khung 1",
      layoutTemplate: "webtoon_duo_breath",
      panels: editedPanels,
      composeNow: false,
    });
    assert.equal(editPageRes.status, 200);

    const afterEditReload = await reloadFetchPage();
    const normalizedAfterEdit = normalizeStudioPage(afterEditReload.page);
    const hashAfterEditNormalized = sha(normalizedAfterEdit);
    assert.notEqual(hashAfterEditNormalized, hashBeforeNormalized, "Edit MUST change normalized page content!");

    // Server Undo via PUT /api/studio/pages { action: "restore_previous" }
    const undoRes = await page.evaluate(
      async (pgId) => {
        const r = await fetch("/api/studio/pages", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageId: pgId, action: "restore_previous" }),
        });
        return { status: r.status, body: await r.json().catch(() => ({})) };
      },
      pageId
    );
    assert.equal(undoRes.status, 200, `Undo failed: ${JSON.stringify(undoRes)}`);

    // Reload again from API after Undo
    const afterUndoReload = await reloadFetchPage();
    const normalizedAfterUndo = normalizeStudioPage(afterUndoReload.page);
    const hashAfterUndoNormalized = sha(normalizedAfterUndo);
    const rawHashAfterUndo = sha(afterUndoReload.page.panelsJson);

    // STRICT deep equality on ALL active content fields (image, prompt, order, dialogue, speaker, references, state)!
    assert.deepStrictEqual(normalizedAfterUndo, normalizedBefore);
    assert.equal(hashAfterUndoNormalized, hashBeforeNormalized);

    const report = {
      runId: RUN_ID,
      verifiedAt: new Date().toISOString(),
      b1PostFixChecks: {
        unknownEventIdPanel1: { status: postUnknownEv.status, code: postUnknownEv.body.code },
        staleTimelineVersion1Vs2: {
          status: postStaleVer.status,
          code: postStaleVer.body.code,
          serverTimelineVersion: postStaleVer.body.serverTimelineVersion,
        },
        futureEventInCh1: { status: postFutureEv.status, code: postFutureEv.body.code },
        legacyBogusEventId: { status: postLegacyBogusEv.status, code: postLegacyBogusEv.body.code },
      },
      b5NormalizedUndoVerification: {
        pageId,
        rawPanelsJsonHashBefore: rawHashBefore,
        rawPanelsJsonHashAfterUndo: rawHashAfterUndo,
        rawHashDiffersBecauseOfExcludedMetadata: rawHashBefore !== rawHashAfterUndo,
        excludedMetadataExplanation:
          "PUT /api/studio/pages (action=restore_previous) performs a two-way swap: active panels/title/bubbles are restored identically, while the undone edit is stored in panelsJson.previousSnapshot (with savedAt) to enable Redo, and SQL StudioComicPage.updatedAt advances. Excluding only previousSnapshot and updatedAt yields 100% identical normalized content.",
        normalizedHashBefore: hashBeforeNormalized,
        normalizedHashAfterEdit: hashAfterEditNormalized,
        normalizedHashAfterUndo: hashAfterUndoNormalized,
        editChangedNormalizedContent: hashAfterEditNormalized !== hashBeforeNormalized,
        undoDeepStrictEqualRestored: hashAfterUndoNormalized === hashBeforeNormalized,
        checkedFields: [
          "title",
          "layoutTemplate",
          "composedImageUrl",
          "rawComposedUrl",
          "panelBounds",
          "canvasBubbles",
          "panels[].panelNumber (order)",
          "panels[].imageUrl",
          "panels[].imagePromptEn",
          "panels[].cameraShot",
          "panels[].eventId",
          "panels[].timelineVersion",
          "panels[].charactersInPanel",
          "panels[].referenceImageUrls",
          "panels[].resolvedStateSummary",
          "panels[].bubbles[].speaker",
          "panels[].bubbles[].text",
        ],
      },
    };
    fs.writeFileSync(path.join(OUT_DIR, "b5-post-fix-verify.json"), JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (webSrv?.pid) killTree(webSrv.pid);
    await qaPrisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[B5-POST-FIX] FATAL:", err);
  process.exit(1);
});
