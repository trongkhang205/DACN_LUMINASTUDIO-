/**
 * V43.1 Section C4/C5 (Hypothesis Pivot #2):
 * - C1 Handover Ticket: Action-first prompt in first 20 CLIP tokens + 44/56 mask + lower IP scale (0.25) so pose isn't frozen into standing portraits.
 * - C3 Trio (Seeds 4333..4336): Layout-First Deterministic 3-Character Compositing (Sharp feathered placement of locked An/Minh/Hai portraits on rainy Platform 4 bg)
 *   followed by ONE cohesive Img2Img Harmonization pass (/api/v1/refine, strength=0.55, 18 steps, 1024x704 >= 520k px).
 *   Zero new weights, 8GB VRAM safe, real GPU telemetry logged to gpu-events.jsonl.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import sharp from "sharp";
import { appendGpuEvent, sampleNvidiaSmi } from "./v43-gpu-telemetry.mjs";

const ROOT = process.cwd();
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_154000_f431b003d1";
const PREV_RUN_ID = "20261225_143000_f431b002c8";
const RUN_DIR = path.join(ROOT, "docs", "qa", "v43_1", RUN_ID);
const OUT_DIR = path.join(RUN_DIR, "R14_R15");
const IMG_DIR = path.join(OUT_DIR, "frames");
const GPU_LOG = path.join(RUN_DIR, "gpu-events.jsonl");
const CP_PATH = path.join(OUT_DIR, "checkpoint.json");
const RENDERER_PORT = Number(process.env.V43_1_RENDERER_PORT || 8092);
const RENDERER_URL = `http://127.0.0.1:${RENDERER_PORT}`;
const PYTHON = "D:\\MyLocalAIGateway\\venv_comic\\Scripts\\python.exe";
const RENDERER_DIR = "D:\\MyLocalAIGateway\\comic_renderer";

fs.mkdirSync(IMG_DIR, { recursive: true });

const STYLE =
  "korean manhwa webtoon, 2d anime illustration, cel shading, crisp lineart, detailed expressive anime faces, cinematic night rain lighting, masterpiece, best quality, no text";
const NEG =
  "chibi, blank face, faceless, photorealistic, 3d render, lowres, bad anatomy, bad hands, extra digits, extra arms, text, speech bubble, watermark, worst quality, blurry, heterochromia, split screen, comic panels, panel border, vertical strips, multiple views, 4koma, grid, collage";

async function isAlive() {
  try {
    const r = await fetch(`${RENDERER_URL}/health`, { signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function ensureRenderer() {
  if (await isAlive()) return { startedPid: null };
  const logOut = fs.openSync(path.join(OUT_DIR, "renderer.log"), "a");
  const child = spawn(
    PYTHON,
    ["-u", "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(RENDERER_PORT)],
    {
      cwd: RENDERER_DIR,
      env: { ...process.env, PYTHONUTF8: "1", PYTHONUNBUFFERED: "1", COMIC_IDLE_UNLOAD_SEC: "180" },
      stdio: ["ignore", logOut, logOut],
      detached: true,
      windowsHide: true,
    }
  );
  child.unref();
  for (let i = 0; i < 95; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await isAlive()) return { startedPid: child.pid };
  }
  try {
    process.kill(child.pid);
  } catch {}
  throw new Error(`Comic renderer failed to start on ${RENDERER_URL}`);
}

async function callEndpoint(endpoint, id, payload, pid) {
  const jobId = `${RUN_ID}:${id}`;
  appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "enter" });
  const t0 = performance.now();
  try {
    const res = await fetch(`${RENDERER_URL}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180_000),
    });
    const wallMs = Math.round(performance.now() - t0);
    if (!res.ok) {
      const errTxt = await res.text();
      appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: /oom|out of memory/i.test(errTxt) ? "oom" : "error", error: errTxt.slice(0, 200) });
      throw new Error(`HTTP ${res.status}: ${errTxt.slice(0, 160)}`);
    }
    const data = await res.json();
    const rawB64 = String(data.image_base64 || "");
    const cleanB64 = rawB64.includes(",") ? rawB64.slice(rawB64.indexOf(",") + 1) : rawB64;
    const imgPath = path.join(IMG_DIR, `${id}.jpg`);
    fs.writeFileSync(imgPath, Buffer.from(cleanB64, "base64"));
    appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "exit" });
    const smi = sampleNvidiaSmi();
    console.log(
      `[C5-V2] ${id} | wall=${wallMs}ms | ${data.width}x${data.height} faces=${(data.faces || []).length} | GPU=${smi?.memUsedMiB}MiB ${smi?.tempC}C`
    );
    return {
      id,
      wallMs,
      width: data.width,
      height: data.height,
      pixels: data.width * data.height,
      facesDetected: (data.faces || []).length,
      file: path.relative(OUT_DIR, imgPath),
      absPath: imgPath,
      cleanB64: `data:image/jpeg;base64,${cleanB64}`,
    };
  } catch (err) {
    appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "exit" });
    throw err;
  }
}

/**
 * Removes near-white portrait background into soft alpha and creates a clean feathered character sprite
 * for deterministic 3-character layout-first staging (0 MB VRAM, pure CPU Sharp!).
 */
async function makeCharacterSprite(imgPath, targetW, targetH) {
  const { data, info } = await sharp(imgPath)
    .resize(targetW, targetH, { fit: "cover", position: "top" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const out = Buffer.from(data);
  const w = info.width;
  const h = info.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = out[idx];
      const g = out[idx + 1];
      const b = out[idx + 2];
      // Softly fade pure white studio background pixels to transparent
      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);
      const sat = maxC - minC;
      let a = 255;
      if (minC > 228 && sat < 24) {
        a = Math.max(0, Math.round((245 - minC) * 10));
      }
      // Feather left/right/top/bottom edges smoothly so seams vanish during Img2Img harmonization
      const edgeX = Math.min(x, w - 1 - x) / (w * 0.14);
      const edgeTop = y / (h * 0.08);
      const edgeBot = (h - 1 - y) / (h * 0.12);
      const edgeFactor = Math.max(0, Math.min(1, Math.min(edgeX, edgeTop, edgeBot)));
      out[idx + 3] = Math.round(a * edgeFactor);
    }
  }
  return sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

async function composeThreePersonGuide({ bgPath, leftPath, centerPath, rightPath, variantIdx, outPath }) {
  const W = 1024;
  const H = 704;
  // Slightly vary framing & heights across the 4 trio scenarios for natural cinematic variety
  const layouts = [
    { left: { x: 24, y: 80, w: 320, h: 560 }, center: { x: 352, y: 65, w: 320, h: 575 }, right: { x: 676, y: 55, w: 324, h: 590 } },
    { left: { x: 40, y: 95, w: 310, h: 545 }, center: { x: 365, y: 75, w: 310, h: 565 }, right: { x: 680, y: 50, w: 320, h: 590 } },
    { left: { x: 18, y: 70, w: 330, h: 575 }, center: { x: 348, y: 85, w: 320, h: 560 }, right: { x: 668, y: 60, w: 330, h: 585 } },
    { left: { x: 30, y: 85, w: 318, h: 555 }, center: { x: 355, y: 70, w: 318, h: 570 }, right: { x: 675, y: 55, w: 325, h: 585 } },
  ];
  const cfg = layouts[variantIdx % layouts.length];
  const [sL, sC, sR] = await Promise.all([
    makeCharacterSprite(leftPath, cfg.left.w, cfg.left.h),
    makeCharacterSprite(centerPath, cfg.center.w, cfg.center.h),
    makeCharacterSprite(rightPath, cfg.right.w, cfg.right.h),
  ]);

  const buf = await sharp(bgPath)
    .resize(W, H, { fit: "cover" })
    .composite([
      { input: sL, left: cfg.left.x, top: cfg.left.y },
      { input: sC, left: cfg.center.x, top: cfg.center.y },
      { input: sR, left: cfg.right.x, top: cfg.right.y },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();
  fs.writeFileSync(outPath, buf);
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

async function main() {
  const anPath = path.join(ROOT, `docs/qa/v43_1/${PREV_RUN_ID}/R15_trio_and_probes/frames/forge_01_an_portrait.jpg`);
  const minhPath = path.join(ROOT, `docs/qa/v43_1/${PREV_RUN_ID}/R15_trio_and_probes/frames/forge_02_minh_portrait.jpg`);
  const anRef = `data:image/jpeg;base64,${fs.readFileSync(anPath).toString("base64")}`;
  const minhRef = `data:image/jpeg;base64,${fs.readFileSync(minhPath).toString("base64")}`;

  const { startedPid } = await ensureRenderer();
  const activePid = startedPid || process.pid;
  const results = [];

  try {
    // 1. Forge Station Master Hai clean portrait (one-time character lock asset, white background)
    const haiPortrait = await callEndpoint(
      "/api/v1/generate",
      "forge_03_hai_portrait",
      {
        prompt: `1boy, solo, older Vietnamese station master man in his 50s, character reference portrait, upper body, front view, simple white background, weathered stern face, short grey-streaked beard, wearing dark charcoal grey railway station uniform coat and dark grey peaked conductor cap, ${STYLE}`,
        negative_prompt: `${NEG}, girl, woman, yellow coat, young teenager`,
        width: 768,
        height: 1024,
        quality: "fast",
        seed: 4303,
        scene_category: "character",
        ip_adapter_scale: 0.0,
        enable_face_detailer: true,
        unload_after: false,
      },
      activePid
    );
    results.push({ ...haiPortrait, cleanB64: undefined });

    // 2. Generate 1 reusable Rainy Night Platform 4 background (no humans, 0 IP-Adapter)
    const platformBg = await callEndpoint(
      "/api/v1/generate",
      "bg_platform4_rain_night",
      {
        prompt: `no humans, nobody, wide shot empty rainy night vintage railway train station platform 4, wet stone floor reflections, warm glowing overhead lamps, misty train tracks, atmospheric rain streaks, ${STYLE}`,
        negative_prompt: `${NEG}, 1girl, 1boy, person, people, human, face`,
        width: 1024,
        height: 704,
        quality: "fast",
        seed: 4310,
        scene_category: "scenery",
        ip_adapter_scale: 0.0,
        enable_face_detailer: false,
        unload_after: false,
      },
      activePid
    );
    results.push({ ...platformBg, cleanB64: undefined });

    // 3. C1 Handover Ticket (Action-First in first 20 CLIP tokens + 44/56 regional mask + lower IP scale 0.24)
    const handover = await callEndpoint(
      "/api/v1/generate",
      "c5_v2_probe_04_handover_ticket",
      {
        prompt: `2people, 1girl, 1boy, passing a golden train ticket hand to hand, girl on left handing small rectangular glowing golden brass ticket to boy on right, two hands meeting in center holding golden ticket, side profile medium two-shot facing each other, left girl with short brown bob hair two amber eyes wearing yellow raincoat, right boy with short black hair blue eyes wearing navy blue jacket, rainy night train platform, ${STYLE}`,
        negative_prompt: `${NEG}, facing camera, standing idle, hands in pockets, close-up portrait, heterochromia, blue eye on girl, empty hands`,
        width: 1024,
        height: 640,
        quality: "fast",
        seed: 4301,
        scene_category: "character",
        ip_adapter_scale: 0.24,
        reference_images_base64: [anRef, minhRef],
        enable_face_detailer: true,
        unload_after: false,
      },
      activePid
    );
    results.push({ ...handover, cleanB64: undefined });

    // Also test a 2nd seed (4302) for handover ticket within our <=2 attempts budget in C5
    const handoverRetry = await callEndpoint(
      "/api/v1/generate",
      "c5_v2_probe_04_handover_ticket_s4302",
      {
        prompt: `2people, 1girl, 1boy, passing a golden train ticket hand to hand, girl on left handing small rectangular glowing golden brass ticket to boy on right, two hands meeting in center holding golden ticket, side profile medium two-shot facing each other, left girl with short brown bob hair two amber eyes wearing yellow raincoat, right boy with short black hair blue eyes wearing navy blue jacket, rainy night train platform, ${STYLE}`,
        negative_prompt: `${NEG}, facing camera, standing idle, hands in pockets, close-up portrait, heterochromia, blue eye on girl, empty hands`,
        width: 1024,
        height: 640,
        quality: "fast",
        seed: 4302,
        scene_category: "character",
        ip_adapter_scale: 0.22,
        reference_images_base64: [anRef, minhRef],
        enable_face_detailer: true,
        unload_after: false,
      },
      activePid
    );
    results.push({ ...handoverRetry, cleanB64: undefined });

    // 4. C3 Trio (ALL 4 seeds 4333..4336) via Layout-First Composite -> Cohesive Img2Img Harmonization!
    const trioScenarioDescs = [
      "standing together alertly on rainy night railway platform 4, rain drops falling, wet reflections",
      "tense midnight confrontation on rainy train platform 4, glowing station lamps and drifting mist",
      "talking urgently together under railway station canopy during pouring rainstorm",
      "watching the dark misty train tracks together on platform 4 at 00:17, cinematic blue and amber night glow",
    ];

    for (let i = 0; i < 4; i++) {
      const seed = 4333 + i;
      const guidePath = path.join(IMG_DIR, `c5_v2_trio_guide_s${seed}.jpg`);
      const guideB64 = await composeThreePersonGuide({
        bgPath: platformBg.absPath,
        leftPath: anPath,
        centerPath: minhPath,
        rightPath: haiPortrait.absPath,
        variantIdx: i,
        outPath: guidePath,
      });

      const harmonized = await callEndpoint(
        "/api/v1/refine",
        `c5_v2_trio_harmonized_s${seed}`,
        {
          source_image_base64: guideB64,
          prompt: `3people, 1girl, 2boys, cohesive anime manhwa scene, three distinct people ${trioScenarioDescs[i]}, left young woman with brown bob hair two amber eyes in yellow raincoat, center young man with black hair blue eyes in navy blue jacket, right older bearded station master man in charcoal grey uniform and grey peaked cap, unified rain lighting and soft shadows, natural posture, ${STYLE}`,
          negative_prompt: `${NEG}, pasted cutout, white halo, duplicate faces, identical coats, yellow uniform on man`,
          width: 1024,
          height: 704,
          strength: 0.46,
          steps: 18,
          cfg_scale: 5.5,
          seed,
          scene_category: "character",
          ip_adapter_scale: 0.0,
          enable_face_detailer: true,
          unload_after: false,
        },
        activePid
      );
      results.push({ ...harmonized, cleanB64: undefined, guideFile: path.relative(OUT_DIR, guidePath) });
    }

    const report = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      hypothesis: "Action-first early-token prompt for handover ticket + Deterministic Layout-First Composite + Single-Pass Img2Img Harmonization (strength=0.46, 18 steps) for 3-person group scenes",
      trioAvgHarmonizeMs: Math.round(
        results.filter((r) => r.id.startsWith("c5_v2_trio_harmonized_")).reduce((a, r) => a + r.wallMs, 0) / 4
      ),
      minPixels: Math.min(...results.map((r) => r.pixels)),
      sdxlFloorCompliant: results.every((r) => r.pixels >= 520_000),
      results,
    };
    fs.writeFileSync(path.join(OUT_DIR, "c5-v2-layout-first-report.json"), JSON.stringify(report, null, 2), "utf8");
    console.log("[C5-V2] SUMMARY:", JSON.stringify({ ...report, results: undefined }, null, 2));
  } finally {
    await fetch(`${RENDERER_URL}/api/v1/unload`, { method: "POST" }).catch(() => {});
    if (startedPid) {
      try {
        process.kill(startedPid);
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 1500));
    console.log("[C5-V2] GPU AFTER CLEANUP:", JSON.stringify(sampleNvidiaSmi()));
  }
}

main().catch((err) => {
  console.error("[C5-V2] FATAL:", err);
  process.exit(1);
});
