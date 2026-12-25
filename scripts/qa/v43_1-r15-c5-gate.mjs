/**
 * V43.1 Section C4/C5 — Controlled A/B for 6 Hard Probes & 4 Trio Scenes (Seeds 4333..4336)
 * - Tests tightened 44/56 regional mask + wider medium two-shot on handover ticket (C1)
 * - Tests clean-cheek / single-wrist-bandage embrace (C2)
 * - Tests Trio Variable 1 (anti-strip 1024x704 continuous 3-person layout) vs Variable 2 (layout-first + /api/v1/refine-region per character) on exact same seeds 4333..4336 (C3-C5)
 * - Logs REAL GPU enter/exit/error/oom events into docs/qa/v43_1/<runId>/gpu-events.jsonl
 * - Writes incremental checkpoint.json after EVERY rendered frame.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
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

function saveCheckpoint(data) {
  const tmp = `${CP_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...data, updatedAtUtc: new Date().toISOString() }, null, 2), "utf8");
  fs.renameSync(tmp, CP_PATH);
}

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

const STYLE =
  "korean manhwa webtoon, 2d anime illustration, cel shading, crisp clean lineart, detailed expressive anime faces, cinematic moody lighting, masterpiece, best quality, no text";
const BASE_NEG =
  "chibi, blank face, faceless, photorealistic, 3d render, lowres, bad anatomy, bad hands, extra digits, extra arms, tangled limbs, text, speech bubble, watermark, worst quality, blurry, heterochromia, split screen, comic panels, panel border, vertical strips, multiple views, 4koma, grid, collage";

async function callGenerate(item, pid) {
  if (item.width * item.height < 520_000) throw new Error(`SDXL floor violated on ${item.id}`);
  const jobId = `${RUN_ID}:${item.id}`;
  appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "enter" });
  const t0 = performance.now();
  try {
    const payload = {
      prompt: item.prompt,
      negative_prompt: item.neg || BASE_NEG,
      width: item.width,
      height: item.height,
      quality: item.quality || "fast",
      seed: item.seed,
      scene_category: item.category,
      ip_adapter_scale: item.ipScale,
      enable_face_detailer: item.category !== "object" && item.category !== "scenery",
      unload_after: false,
      ...(item.refs?.length === 1 ? { reference_image_base64: item.refs[0] } : {}),
      ...(item.refs?.length >= 2 ? { reference_images_base64: item.refs.slice(0, 2) } : {}),
    };
    const res = await fetch(`${RENDERER_URL}/api/v1/generate`, {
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
    const imgPath = path.join(IMG_DIR, `${item.id}.jpg`);
    fs.writeFileSync(imgPath, Buffer.from(cleanB64, "base64"));
    appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "exit" });
    const smi = sampleNvidiaSmi();
    console.log(
      `[C5-GEN] ${item.id} | wall=${wallMs}ms | ${data.width}x${data.height} ip=${data.used_ip_adapter} reg=${data.used_regional_mask} faces=${(data.faces || []).length} | GPU=${smi?.memUsedMiB}MiB ${smi?.tempC}C`
    );
    return {
      id: item.id,
      group: item.group,
      seed: item.seed,
      width: data.width,
      height: data.height,
      pixels: data.width * data.height,
      wallMs,
      usedIpAdapter: data.used_ip_adapter,
      usedRegionalMask: data.used_regional_mask,
      facesDetected: (data.faces || []).length,
      file: path.relative(OUT_DIR, imgPath),
      cleanB64: `data:image/jpeg;base64,${cleanB64}`,
    };
  } catch (err) {
    appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "exit" });
    throw err;
  }
}

async function callRegionRefine(id, group, seed, baseResult, regions, pid) {
  const jobId = `${RUN_ID}:${id}`;
  appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "enter" });
  const t0 = performance.now();
  try {
    const res = await fetch(`${RENDERER_URL}/api/v1/refine-region`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source_image_base64: baseResult.cleanB64,
        regions,
        unload_after: false,
      }),
      signal: AbortSignal.timeout(240_000),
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
      `[C5-REG] ${id} | refineWall=${wallMs}ms (total=${baseResult.wallMs + wallMs}ms) | regions=${data.refined_regions} faces=${(data.faces || []).length} | GPU=${smi?.memUsedMiB}MiB ${smi?.tempC}C`
    );
    return {
      id,
      group,
      seed,
      width: data.width,
      height: data.height,
      pixels: data.width * data.height,
      baseWallMs: baseResult.wallMs,
      refineWallMs: wallMs,
      wallMs: baseResult.wallMs + wallMs,
      refinedRegions: data.refined_regions,
      facesDetected: (data.faces || []).length,
      file: path.relative(OUT_DIR, imgPath),
    };
  } catch (err) {
    appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "exit" });
    throw err;
  }
}

function loadRefB64(relPath) {
  const abs = path.join(ROOT, relPath);
  const buf = fs.readFileSync(abs);
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

async function main() {
  const anRef = loadRefB64(`docs/qa/v43_1/${PREV_RUN_ID}/R15_trio_and_probes/frames/forge_01_an_portrait.jpg`);
  const minhRef = loadRefB64(`docs/qa/v43_1/${PREV_RUN_ID}/R15_trio_and_probes/frames/forge_02_minh_portrait.jpg`);

  const { startedPid } = await ensureRenderer();
  const activePid = startedPid || process.pid;
  const results = [];
  saveCheckpoint({ runId: RUN_ID, package: "R14_R15", step: "C4_C5_START", status: "in_progress", qaPids: startedPid ? [startedPid] : [], completedItems: [] });

  try {
    // --- PART 1: 6 Hard Probes (fixing C1 handover ticket + C2 embrace, verifying all 6) ---
    const AN = "1girl, solo, young Vietnamese woman, short dark brown bob hair, two warm amber eyes, yellow raincoat";
    const probes = [
      {
        id: "c5_probe_01_an_ticket",
        group: "probes_c5",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.40,
        refs: [anRef],
        prompt: `${AN}, medium shot, holding a gleaming small antique golden brass train ticket clearly visible in right hand, rainy night railway platform 4, ${STYLE}`,
      },
      {
        id: "c5_probe_02_minh_radio_offscreen",
        group: "probes_c5",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.40,
        refs: [anRef],
        prompt: `${AN}, medium shot, holding a black handheld walkie-talkie radio near ear on rainy platform 4, listening intently, alone, nobody else in frame, ${STYLE}`,
        neg: `${BASE_NEG}, 2people, 1boy, multiple people`,
      },
      {
        id: "c5_probe_03_clock_no_human",
        group: "probes_c5",
        category: "object",
        width: 896,
        height: 768,
        seed: 4301,
        ipScale: 0.0,
        refs: [],
        prompt: `no humans, nobody, still life close-up of a weathered antique brass railway station wall clock with hands pointing to 00:17, falling rain streaks, warm station lamp mist, ${STYLE}`,
        neg: `${BASE_NEG}, 1girl, 1boy, person, face, eyes, human`,
      },
      {
        id: "c5_probe_04_handover_ticket",
        group: "probes_c5",
        category: "character",
        width: 1024,
        height: 640,
        seed: 4301,
        ipScale: 0.28,
        refs: [anRef, minhRef],
        prompt: `2people, 1girl, 1boy, medium two-shot upper body, standing facing each other on rainy night train platform, on the left young woman with brown bob hair and two matching amber eyes in yellow raincoat extending hand forward, on the right young man with short black hair and blue eyes in navy blue jacket reaching out to take a small rectangular gleaming golden brass train ticket held between their two hands in center frame, ${STYLE}`,
        neg: `${BASE_NEG}, close-up portrait, cropped hands, heterochromia, mismatched eyes, blue eye on girl, offscreen`,
      },
      {
        id: "c5_probe_05_embrace_clean",
        group: "probes_c5",
        category: "character",
        width: 832,
        height: 960,
        seed: 4301,
        ipScale: 0.30,
        refs: [anRef],
        prompt: `2people, 1girl, 1boy, medium shot side-angle emotional hug in rainy night train station, girl with brown bob hair and two amber eyes wearing yellow raincoat with clean unblemished cheeks and white gauze bandage wrapped around one left wrist embracing boy with short black hair wearing navy blue jacket, both faces partially visible in tender side profile, natural arms and hands, ${STYLE}`,
        neg: `${BASE_NEG}, bandaid on face, cheek bandage, face plaster, bandage on cheek, extra hands, extra arms, tangled arms, duplicate wrists`,
      },
      {
        id: "c5_probe_06_flashback_uninjured",
        group: "probes_c5",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.40,
        refs: [anRef],
        prompt: `${AN}, warm golden sunlit daytime flashback on quiet train platform, gentle happy smile, bare uninjured hands and wrists without any bandage, ${STYLE}`,
        neg: `${BASE_NEG}, bandage, gauze, wound, injury, blood, rain, night`,
      },
    ];

    for (const p of probes) {
      const r = await callGenerate(p, activePid);
      results.push({ ...r, cleanB64: undefined });
      saveCheckpoint({ runId: RUN_ID, package: "R14_R15", step: "C5_PROBES", status: "in_progress", qaPids: startedPid ? [startedPid] : [], completedItems: results.map((x) => x.id) });
    }

    // --- PART 2: 4 Trio Scenes (Seeds 4333..4336) — Variable 1 (Anti-strip 1024x704 layout) -> Variable 2 (Selective Regional Refine per person) ---
    const trioBases = [
      "3people, 1girl, 2boys, one continuous wide scene, medium wide shot facing camera, three distinct characters standing side by side spaced evenly on rainy night railway platform 4: far left young woman with brown bob hair, center young man with black hair, far right older bearded station master wearing peaked cap, all three full upper bodies and faces clearly visible",
      "3people, 1girl, 2boys, one continuous wide scene, medium wide confrontation on wet train platform at night: left young woman with brown bob hair, center young man with short black hair, right older bearded station master in uniform cap holding lantern, all three facing forward clearly visible",
      "3people, 1girl, 2boys, one continuous wide scene, three people standing side by side under railway canopy in pouring rain: left young woman with brown bob hair, center young man with short black hair, right older man station master with beard and uniform cap, all three faces visible",
      "3people, 1girl, 2boys, one continuous wide scene, urgent conversation of three people standing together on misty train platform 4: left young woman with brown bob hair, center young man with short black hair, right older bearded station master in peaked uniform cap, wide framing, all three faces facing forward",
    ];
    const trioNeg = `${BASE_NEG}, back view, from behind, turning away, silhouette, dark faceless head, duplicate character, identical outfits, only two people, 2people`;

    for (let i = 0; i < 4; i++) {
      const seed = 4333 + i;
      // Pass 1: Neutral wardrobe continuous 3-person layout (avoids global yellow coat color bleed across all 3 people!)
      const base = await callGenerate(
        {
          id: `c5_trio_pass1_s${seed}`,
          group: "trio_pass1_layout",
          category: "character",
          width: 1024,
          height: 704,
          seed,
          ipScale: 0.0,
          refs: [],
          prompt: `${trioBases[i]}, ${STYLE}`,
          neg: trioNeg,
        },
        activePid
      );
      results.push({ ...base, cleanB64: undefined });

      // Pass 2: Selective Regional Refinement per character column (Left=An yellow raincoat, Center=Minh navy jacket, Right=Older Station Master grey uniform)
      const refined = await callRegionRefine(
        `c5_trio_pass2_s${seed}`,
        "trio_pass2_regional",
        seed,
        base,
        [
          {
            x_pct: 0,
            y_pct: 4,
            w_pct: 36,
            h_pct: 92,
            prompt: `1girl, solo, young Vietnamese woman, short dark brown bob hair, two warm amber eyes, wearing bright yellow raincoat, standing on rainy night train platform, ${STYLE}`,
            negative_prompt: `${BASE_NEG}, boy, man, beard, cap, grey uniform, navy jacket`,
            reference_image_base64: anRef,
            ip_adapter_scale: 0.34,
            strength: 0.56,
            steps: 12,
            seed: seed + 101,
          },
          {
            x_pct: 32,
            y_pct: 4,
            w_pct: 36,
            h_pct: 92,
            prompt: `1boy, solo, young Vietnamese man, short messy black hair, blue eyes, wearing dark navy blue zip jacket, standing on rainy night train platform, ${STYLE}`,
            negative_prompt: `${BASE_NEG}, girl, woman, yellow raincoat, beard, peaked cap`,
            reference_image_base64: minhRef,
            ip_adapter_scale: 0.34,
            strength: 0.56,
            steps: 12,
            seed: seed + 202,
          },
          {
            x_pct: 64,
            y_pct: 4,
            w_pct: 36,
            h_pct: 92,
            prompt: `1boy, solo, older Vietnamese station master man in his 50s, weathered detailed face, short grey-streaked beard, wearing dark charcoal grey railway station uniform coat and grey peaked conductor cap, standing on rainy night train platform, ${STYLE}`,
            negative_prompt: `${BASE_NEG}, girl, woman, young teenager, yellow raincoat, yellow coat, faceless, blank face`,
            reference_image_base64: null,
            ip_adapter_scale: 0.0,
            strength: 0.56,
            steps: 12,
            seed: seed + 303,
          },
        ],
        activePid
      );
      results.push(refined);
      saveCheckpoint({ runId: RUN_ID, package: "R14_R15", step: `C5_TRIO_${seed}`, status: "in_progress", qaPids: startedPid ? [startedPid] : [], completedItems: results.map((x) => x.id) });
    }

    const report = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      totalFrames: results.length,
      probesCount: results.filter((r) => r.group === "probes_c5").length,
      trioPass1Count: results.filter((r) => r.group === "trio_pass1_layout").length,
      trioPass2Count: results.filter((r) => r.group === "trio_pass2_regional").length,
      avgProbeWallMs: Math.round(
        results.filter((r) => r.group === "probes_c5").reduce((a, r) => a + r.wallMs, 0) / 6
      ),
      avgTrioPass1WallMs: Math.round(
        results.filter((r) => r.group === "trio_pass1_layout").reduce((a, r) => a + r.wallMs, 0) / 4
      ),
      avgTrioPass2TotalWallMs: Math.round(
        results.filter((r) => r.group === "trio_pass2_regional").reduce((a, r) => a + r.wallMs, 0) / 4
      ),
      minPixels: Math.min(...results.map((r) => r.pixels)),
      sdxlFloorCompliant: results.every((r) => r.pixels >= 520_000),
      results,
    };
    fs.writeFileSync(path.join(OUT_DIR, "c5-gate-report.json"), JSON.stringify(report, null, 2), "utf8");
    saveCheckpoint({ runId: RUN_ID, package: "R14_R15", step: "C5_RENDERED_AWAITING_VISUAL_AUDIT", status: "in_progress", qaPids: [], completedItems: results.map((x) => x.id) });
    console.log("[C5-GATE] SUMMARY:", JSON.stringify({ ...report, results: undefined }, null, 2));
  } finally {
    await fetch(`${RENDERER_URL}/api/v1/unload`, { method: "POST" }).catch(() => {});
    if (startedPid) {
      try {
        process.kill(startedPid);
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 1500));
    console.log("[C5-GATE] GPU AFTER CLEANUP:", JSON.stringify(sampleNvidiaSmi()));
  }
}

main().catch((err) => {
  console.error("[C5-GATE] FATAL:", err);
  process.exit(1);
});
