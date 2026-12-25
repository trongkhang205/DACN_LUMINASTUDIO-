/**
 * V43.1 D1-D3 Real Interruptible Chapter Worker Child Process
 * - Runs as an independent OS process (separate PID) driven by persisted checkpoint.json.
 * - Uses authenticated NextAuth session cookies passed via QA env to call REAL Studio APIs:
 *     POST /api/studio/novel-to-comic/render-panel (for each panel, with real projectId/chapterId/eventId/timelineVersion)
 *     POST /api/studio/pages (composeNow=true -> Sharp composes final comic page + speech bubbles!)
 * - Logs every GPU call to gpu-events.jsonl and writes atomic checkpoint after EVERY page.
 * - Supports optional --stopAfterPage N so the parent orchestrator can confirm real mid-chapter PID death & resume.
 */
import fs from "node:fs";
import path from "node:path";
import { appendGpuEvent } from "./v43-gpu-telemetry.mjs";

const args = process.argv.slice(2);
const argVal = (flag, fb = null) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fb;
};

const MANIFEST_PATH = argVal("--manifest");
const CP_PATH = argVal("--checkpoint");
const GPU_LOG = argVal("--gpuLog");
const WEB_BASE = argVal("--webBase", "http://127.0.0.1:3098");
const COOKIE_FILE = argVal("--cookieFile");
const STOP_AFTER_PAGE = Number(argVal("--stopAfterPage", "0"));

function saveCp(cp) {
  const tmp = `${CP_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...cp, updatedAtUtc: new Date().toISOString() }, null, 2), "utf8");
  fs.renameSync(tmp, CP_PATH);
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const cookieHeader = fs.readFileSync(COOKIE_FILE, "utf8").trim();
  const cp = fs.existsSync(CP_PATH)
    ? JSON.parse(fs.readFileSync(CP_PATH, "utf8"))
    : {
        runId: manifest.runId,
        projectId: manifest.projectId,
        chapterId: manifest.chapterId,
        workerPids: [],
        completedPages: [],
        provenanceChain: [],
      };

  if (!cp.workerPids.includes(process.pid)) cp.workerPids.push(process.pid);
  saveCp(cp);
  console.log(`[D1-WORKER pid=${process.pid}] Started. Already completed pages: [${cp.completedPages.map((p) => p.pageNumber).join(",")}]`);

  for (const pageSpec of manifest.pages) {
    if (cp.completedPages.some((p) => p.pageNumber === pageSpec.pageNumber)) {
      console.log(`[D1-WORKER pid=${process.pid}] Skipping already committed Page ${pageSpec.pageNumber}`);
      continue;
    }

    const renderedPanels = [];
    const panelProvenance = [];
    for (let idx = 0; idx < pageSpec.panels.length; idx++) {
      const pn = pageSpec.panels[idx];
      const traceId = `d1_pid${process.pid}_p${pageSpec.pageNumber}_k${pn.panelNumber}`;
      const jobId = `${manifest.runId}:ch1_p${pageSpec.pageNumber}_k${pn.panelNumber}`;

      const reqPayload = {
        projectId: manifest.projectId,
        chapterId: manifest.chapterId,
        traceId,
        eventId: pn.eventId,
        timelineVersion: manifest.timelineVersion,
        panelNumber: pn.panelNumber,
        visibleCharacterIds: pn.visibleCharacterIds,
        offscreenCharacterIds: pn.offscreenCharacterIds || [],
        isContactInteraction: Boolean(pn.isContactInteraction),
        imagePromptEn: pn.imagePromptEn,
        sceneDescriptionVi: pn.sceneDescriptionVi,
        sceneType: pn.sceneType || "character",
        cameraShot: pn.cameraShot || "medium shot",
        artStyle: "manhwa_color",
        quality: "fast",
        panelCount: pageSpec.panels.length,
        panelIndex: idx,
        layoutTemplate: "webtoon_duo_breath",
        adaptiveResolution: true,
        aspectRatio: pn.aspectRatio || "4:3",
        seed: pn.seed,
        unloadAfter: false,
        bubbles: pn.bubbles,
      };

      appendGpuEvent(GPU_LOG, { runId: manifest.runId, jobId, kind: "renderer", pid: process.pid, event: "enter" });
      const t0 = performance.now();
      const res = await fetch(`${WEB_BASE}/api/studio/novel-to-comic/render-panel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieHeader },
        body: JSON.stringify(reqPayload),
        signal: AbortSignal.timeout(180_000),
      });
      const wallMs = Math.round(performance.now() - t0);
      const data = await res.json().catch(() => ({}));
      appendGpuEvent(GPU_LOG, {
        runId: manifest.runId,
        jobId,
        kind: "renderer",
        pid: process.pid,
        event: res.ok ? "exit" : "error",
        ...(res.ok ? {} : { error: String(data?.message || res.status).slice(0, 180) }),
      });
      if (!res.ok || !data.success || !data.panelImage?.imageUrl) {
        throw new Error(`Render panel failed on P${pageSpec.pageNumber}#${pn.panelNumber}: HTTP ${res.status} ${JSON.stringify(data)}`);
      }
      console.log(
        `[D1-WORKER pid=${process.pid}] Rendered P${pageSpec.pageNumber}#${pn.panelNumber} (${pn.eventId}) | wall=${wallMs}ms | url=${data.panelImage.imageUrl} | resolved=${JSON.stringify(data.directionTrace?.resolvedStateIds || [])}`
      );

      renderedPanels.push({
        panelNumber: pn.panelNumber,
        cameraShot: pn.cameraShot,
        imagePromptEn: pn.imagePromptEn,
        sceneDescriptionVi: pn.sceneDescriptionVi,
        imageUrl: data.panelImage.imageUrl,
        seed: data.panelImage.seed,
        eventId: pn.eventId,
        timelineVersion: manifest.timelineVersion,
        charactersInPanel: pn.charactersInPanel || [],
        referenceImageUrls: data.directionTrace?.referenceImageUrlsUsed || [],
        resolvedStateSummary: data.directionTrace?.resolvedStates || null,
        bubbles: Array.isArray(data.placedBubbles) ? data.placedBubbles : pn.bubbles,
      });

      panelProvenance.push({
        panelNumber: pn.panelNumber,
        sourceExcerpt: pn.sourceExcerpt,
        eventId: pn.eventId,
        traceId,
        workerPid: process.pid,
        renderWallMs: wallMs,
        resolvedPromptEn: data.directionTrace?.resolvedPromptEn || "",
        referenceImageUrlsUsed: data.directionTrace?.referenceImageUrlsUsed || [],
        outputImageUrl: data.panelImage.imageUrl,
        panelReview: data.panelReview || [],
      });
    }

    // Compose & Save Page via REAL POST /api/studio/pages (composeNow=true -> Sharp composes page + speech bubbles!)
    const tCompose = performance.now();
    const saveRes = await fetch(`${WEB_BASE}/api/studio/pages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({
        projectId: manifest.projectId,
        chapterId: manifest.chapterId,
        chapterNumber: 1,
        title: pageSpec.title,
        sourceExcerpt: pageSpec.sourceExcerpt,
        layoutTemplate: "webtoon_duo_breath",
        panels: renderedPanels,
        composeNow: true,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const composeMs = Math.round(performance.now() - tCompose);
    const saveData = await saveRes.json().catch(() => ({}));
    if (!saveRes.ok || !saveData.success || !saveData.page?.id) {
      throw new Error(`Save page P${pageSpec.pageNumber} failed: HTTP ${saveRes.status} ${JSON.stringify(saveData)}`);
    }

    cp.completedPages.push({
      pageNumber: pageSpec.pageNumber,
      pageId: saveData.page.id,
      title: pageSpec.title,
      composedImageUrl: saveData.composedImageUrl,
      rawComposedUrl: saveData.rawComposedUrl,
      composeMs,
      workerPid: process.pid,
    });
    cp.provenanceChain.push({
      pageNumber: pageSpec.pageNumber,
      pageId: saveData.page.id,
      sourceExcerpt: pageSpec.sourceExcerpt,
      composedImageUrl: saveData.composedImageUrl,
      panels: panelProvenance,
    });
    saveCp(cp);
    console.log(`[D1-WORKER pid=${process.pid}] Committed Page ${pageSpec.pageNumber} -> pageId=${saveData.page.id} composed=${saveData.composedImageUrl}`);

    if (STOP_AFTER_PAGE > 0 && pageSpec.pageNumber >= STOP_AFTER_PAGE) {
      console.log(`[D1-WORKER pid=${process.pid}] Reached --stopAfterPage=${STOP_AFTER_PAGE}, parking for parent kill test...`);
      // Stay alive cleanly so parent can issue real OS process kill and verify PID death!
      await new Promise((r) => setTimeout(r, 120_000));
    }
  }
  console.log(`[D1-WORKER pid=${process.pid}] Finished all pages cleanly.`);
}

main().catch((err) => {
  console.error(`[D1-WORKER pid=${process.pid}] FATAL:`, err);
  process.exit(1);
});
