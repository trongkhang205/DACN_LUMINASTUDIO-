import fs from "node:fs";
import path from "node:path";
import { execSync, spawn } from "node:child_process";

const ROOT = process.cwd();
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_123000_a431b001e9";
const MODE = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1] || "r14-ab";
const TAG = process.argv.find((a) => a.startsWith("--tag="))?.split("=")[1] || "default";
const MAX_FRAMES = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] || 0);
const RENDERER_PORT = Number(process.env.V43_1_RENDERER_PORT || 8092);
const RENDERER_URL = `http://127.0.0.1:${RENDERER_PORT}`;
const PYTHON = "D:\\MyLocalAIGateway\\venv_comic\\Scripts\\python.exe";
const RENDERER_DIR = "D:\\MyLocalAIGateway\\comic_renderer";

const PKG_DIR = MODE.startsWith("r14") ? "R14" : "R15";
const OUT_DIR = path.join(ROOT, "docs", "qa", "v43_1", RUN_ID, PKG_DIR, TAG);
const IMG_DIR = path.join(OUT_DIR, "frames");
const CHECKPOINT_PATH = path.join(OUT_DIR, "checkpoint.json");
fs.mkdirSync(IMG_DIR, { recursive: true });

function sampleGpu() {
  try {
    const out = execSync(
      "nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits",
      { encoding: "utf8", timeout: 4000 }
    ).trim();
    const [util, memUsed, memTotal, temp] = out.split(",").map((s) => Number(s.trim()));
    return { util, memUsed, memTotal, temp, at: new Date().toISOString() };
  } catch {
    return null;
  }
}

async function isRendererAlive() {
  try {
    const r = await fetch(`${RENDERER_URL}/health`, { signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function ensureRenderer() {
  if (await isRendererAlive()) return { startedPid: null };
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
    if (await isRendererAlive()) return { startedPid: child.pid };
  }
  try {
    process.kill(child.pid);
  } catch {}
  throw new Error(`Comic renderer failed to start on ${RENDERER_URL}`);
}

function loadRefBase64(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return null;
  return `data:image/jpeg;base64,${fs.readFileSync(full).toString("base64")}`;
}

function pickLocalCharacterRefs() {
  // Reuse existing authorized QA character portraits (read-only) so IP-Adapter runs real portraits
  const candidatesDir = path.join(ROOT, "backups", "20261223_111447_88b0c558e0", "qa-uploads", "studio");
  const refs = [];
  if (fs.existsSync(candidatesDir)) {
    const walk = (d) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (/\.(jpg|jpeg|png)$/i.test(entry.name) && fs.statSync(p).size > 20_000) {
          refs.push(p);
        }
      }
    };
    walk(candidatesDir);
  }
  const toB64 = (fp) => (fp ? `data:image/jpeg;base64,${fs.readFileSync(fp).toString("base64")}` : null);
  return {
    an: toB64(refs[0] || null),
    minh: toB64(refs[1] || refs[0] || null),
    refPaths: refs.slice(0, 2).map((p) => path.relative(ROOT, p)),
  };
}

const AN_TRAITS = "1girl, solo, young Vietnamese woman, short dark brown bob hair, amber eyes, yellow raincoat";
const MINH_TRAITS = "1boy, solo, young Vietnamese man, short black hair, blue eyes, navy blue jacket";
const STYLE = "korean manhwa webtoon, 2d anime, cel shading, crisp lineart, vibrant cinematic lighting, masterpiece, best quality, no text";
const NEG = "photorealistic, 3d render, lowres, bad anatomy, bad hands, extra digits, text, speech bubble, watermark, worst quality, blurry";

function buildHardProbes(refs) {
  const defs = [
    {
      id: "probe_01_an_ticket",
      category: "character",
      split: "probe",
      width: 768,
      height: 1024,
      prompt: `${AN_TRAITS}, medium close-up, holding a glowing antique brass train ticket in right hand, rainy night train platform 4, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.42,
    },
    {
      id: "probe_02_minh_radio_offscreen",
      category: "character",
      split: "probe",
      width: 768,
      height: 1024,
      prompt: `${AN_TRAITS}, medium shot, holding a black handheld radio receiver near ear on rainy platform, listening intently, nobody else in frame, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.42,
    },
    {
      id: "probe_03_clock_no_human",
      category: "object",
      split: "probe",
      width: 896,
      height: 768,
      prompt: `no humans, nobody, close-up of a weathered brass railway station clock stuck at 00:17, falling rain streaks, misty platform lamp glow, ${STYLE}`,
      refs: [],
      ipScale: 0.0,
    },
    {
      id: "probe_04_handover_ticket",
      category: "character",
      split: "probe",
      width: 896,
      height: 768,
      prompt: `1girl and 1boy, 2people, young Vietnamese woman in yellow raincoat handing an antique brass ticket into the palm of a young Vietnamese man in navy jacket, rainy night station, medium two-shot, ${STYLE}`,
      refs: refs.an && refs.minh ? [refs.an, refs.minh] : [],
      ipScale: 0.36,
    },
    {
      id: "probe_05_embrace_no_split",
      category: "character",
      split: "probe",
      width: 768,
      height: 1024,
      prompt: `1girl and 1boy, 2people, emotional embrace in pouring night rain on railway platform, young woman in yellow raincoat with left wrist white bandage hugging young man in navy jacket, ${STYLE}`,
      refs: refs.an ? [refs.an] : [], // contact interaction: NO regional split!
      ipScale: 0.34,
    },
    {
      id: "probe_06_flashback_uninjured",
      category: "character",
      split: "probe",
      width: 768,
      height: 1024,
      prompt: `${AN_TRAITS}, warm nostalgic golden hour flashback, smiling gently on sunlit platform, bare uninjured wrists without bandage, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.42,
    },
  ];
  return defs;
}

function buildR14AbSequence(refs) {
  // Intentionally alternates object (ip=False) <-> character (ip=True) to measure pipeline switch / CLIP ViT-H overhead!
  return [
    { ...buildHardProbes(refs)[2], id: "ab_01_object_cold", seed: 4301 },
    { ...buildHardProbes(refs)[0], id: "ab_02_char_ip_switch", seed: 4301 },
    { ...buildHardProbes(refs)[2], id: "ab_03_object_warm", seed: 4302 },
    { ...buildHardProbes(refs)[1], id: "ab_04_char_warm", seed: 4302 },
  ];
}

function build50Scenes(refs) {
  const templates = [
    // 8 camera angles
    ...["extreme close-up eyes", "close-up portrait", "medium shot", "cowboy shot", "low-angle dramatic", "high-angle bird view", "over-the-shoulder", "wide establishing"].map((ang, i) => ({
      id: `s_${String(i + 1).padStart(2, "0")}_angle`,
      category: "character",
      split: "dev",
      width: 768,
      height: 1024,
      prompt: `${AN_TRAITS}, ${ang}, rainy night train station platform 4, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: ang.includes("close") ? 0.48 : ang.includes("wide") ? 0.28 : 0.40,
    })),
    // 6 expressions
    ...["determined serious expression", "shocked wide eyes", "gentle relieved smile", "angry shouting", "quiet sorrowful tears", "suspicious side glance"].map((exp, i) => ({
      id: `s_${String(i + 9).padStart(2, "0")}_expr`,
      category: "character",
      split: "dev",
      width: 768,
      height: 1024,
      prompt: `${AN_TRAITS}, close-up, ${exp}, rain reflections, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.46,
    })),
    // 5 fullbody
    ...["standing near yellow safety line", "running along wet platform", "crouching to pick up dropped ticket", "climbing train steps", "walking across misty bridge"].map((pose, i) => ({
      id: `s_${String(i + 15).padStart(2, "0")}_fullbody`,
      category: "character",
      split: "dev",
      width: 768,
      height: 1024,
      prompt: `${AN_TRAITS}, full body shot, ${pose}, rainy night, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.30,
    })),
    // 8 duo dialogue
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `s_${String(i + 20).padStart(2, "0")}_duo`,
      category: "character",
      split: "dev",
      width: 896,
      height: 768,
      prompt: `1girl and 1boy, 2people, young woman in yellow raincoat talking with young man in navy jacket inside dim train carriage, dialogue shot ${i + 1}, ${STYLE}`,
      refs: refs.an && refs.minh ? [refs.an, refs.minh] : [],
      ipScale: 0.36,
    })),
    // 5 contact interactions (no split)
    ...["handing brass ticket", "grabbing wrist urgently", "shielding from rain", "shoulder tap warning", "warm hug goodbye"].map((act, i) => ({
      id: `s_${String(i + 28).padStart(2, "0")}_contact`,
      category: "character",
      split: "dev",
      width: 768,
      height: 1024,
      prompt: `1girl and 1boy, 2people, ${act}, young woman in yellow raincoat and young man in navy jacket, rainy night, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.34,
    })),
    // 4 trio
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `s_${String(i + 33).padStart(2, "0")}_trio`,
      category: "character",
      split: "dev",
      width: 1024,
      height: 640,
      prompt: `3people, young woman in yellow raincoat, young man in navy jacket, and older station master in grey uniform confronting on misty platform, scene ${i + 1}, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.28,
    })),
    // 4 action
    ...["leaping onto moving train", "dodging falling sparks", "bracing against howling wind", "sprinting through closing iron gate"].map((act, i) => ({
      id: `s_${String(i + 37).padStart(2, "0")}_action`,
      category: "combat",
      split: "dev",
      width: 896,
      height: 768,
      prompt: `${MINH_TRAITS}, dynamic action pose, ${act}, motion blur, dramatic sparks and rain, ${STYLE}`,
      refs: refs.minh ? [refs.minh] : [],
      ipScale: 0.34,
    })),
    // 10 holdout (unseen confirmation: 5 object/scenery + 3 outfit/bandage continuity + 2 final dawn)
    ...["antique brass clock 00:17", "empty train carriage seats warm tungsten light", "iron railway bridge over foggy river", "brass ticket resting on wet stone step", "red signal tower in storm"].map((obj, i) => ({
      id: `s_${String(i + 41).padStart(2, "0")}_holdout_obj`,
      category: i === 1 || i === 2 ? "scenery" : "object",
      split: "holdout",
      width: 896,
      height: 768,
      prompt: `no humans, nobody, ${obj}, atmospheric anime background art, ${STYLE}`,
      refs: [],
      ipScale: 0.0,
    })),
    ...["yellow raincoat with white bandage on left wrist", "dry cream sweater indoor flashback uninjured wrist", "black overcoat at dawn station"].map((outf, i) => ({
      id: `s_${String(i + 46).padStart(2, "0")}_holdout_outfit`,
      category: "character",
      split: "holdout",
      width: 768,
      height: 1024,
      prompt: `1girl, solo, young Vietnamese woman, short dark brown bob hair, amber eyes, wearing ${outf}, ${STYLE}`,
      refs: refs.an ? [refs.an] : [],
      ipScale: 0.42,
    })),
    {
      id: "s_49_holdout_dawn_duo",
      category: "character",
      split: "holdout",
      width: 896,
      height: 768,
      prompt: `1girl and 1boy, 2people, walking side by side at pale sunrise leaving station platform 4, rain ending, ${STYLE}`,
      refs: refs.an && refs.minh ? [refs.an, refs.minh] : [],
      ipScale: 0.34,
    },
    {
      id: "s_50_holdout_final_ticket",
      category: "object",
      split: "holdout",
      width: 896,
      height: 768,
      prompt: `no humans, nobody, antique brass ticket resting on wet granite steps as golden dawn sunlight breaks through fog, ${STYLE}`,
      refs: [],
      ipScale: 0.0,
    },
  ];
  return templates.map((t, idx) => ({ ...t, seed: 4301 + idx }));
}

function loadCheckpoint() {
  if (fs.existsSync(CHECKPOINT_PATH)) return JSON.parse(fs.readFileSync(CHECKPOINT_PATH, "utf8"));
  return { runId: RUN_ID, mode: MODE, tag: TAG, startedAt: new Date().toISOString(), frames: {}, gpuSamples: [], oomCount: 0 };
}

function saveCheckpoint(cp) {
  cp.updatedAt = new Date().toISOString();
  const tmp = `${CHECKPOINT_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cp, null, 2), "utf8");
  fs.renameSync(tmp, CHECKPOINT_PATH);
}

async function main() {
  const refs = pickLocalCharacterRefs();
  let items;
  if (MODE === "r14-ab") items = buildR14AbSequence(refs);
  else if (MODE === "r15-probes") {
    items = [];
    for (const p of buildHardProbes(refs)) {
      for (const seed of [4301, 4302]) {
        items.push({ ...p, id: `${p.id}_s${seed}`, seed });
      }
    }
  } else {
    items = build50Scenes(refs);
  }
  if (MAX_FRAMES > 0) items = items.slice(0, MAX_FRAMES);

  const cp = loadCheckpoint();
  cp.refPaths = refs.refPaths;
  const g0 = sampleGpu();
  if (g0) cp.gpuSamples.push({ stage: "before", ...g0 });
  saveCheckpoint(cp);

  const { startedPid } = await ensureRenderer();
  try {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (cp.frames[it.id]?.ok) {
        console.log(`[${PKG_DIR}] SKIP cached ${it.id} (${cp.frames[it.id].wallMs}ms)`);
        continue;
      }
      if (it.width * it.height < 520_000) {
        throw new Error(`SDXL floor violated on ${it.id}: ${it.width}x${it.height}=${it.width * it.height}`);
      }
      const payload = {
        prompt: it.prompt,
        negative_prompt: NEG,
        width: it.width,
        height: it.height,
        quality: "fast",
        seed: it.seed,
        scene_category: it.category,
        ip_adapter_scale: it.ipScale,
        enable_face_detailer: it.category !== "object" && it.category !== "scenery",
        unload_after: false,
        ...(it.refs.length === 1 ? { reference_image_base64: it.refs[0] } : {}),
        ...(it.refs.length >= 2 ? { reference_images_base64: it.refs.slice(0, 2) } : {}),
      };

      const t0 = performance.now();
      let res = await fetch(`${RENDERER_URL}/api/v1/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(180_000),
      });
      // Thermal 429 respectful backoff
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 6000));
        res = await fetch(`${RENDERER_URL}/api/v1/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(180_000),
        });
      }
      const wallMs = Math.round(performance.now() - t0);
      const gNow = sampleGpu();
      if (gNow) cp.gpuSamples.push({ stage: it.id, ...gNow });

      if (!res.ok) {
        const errTxt = await res.text();
        if (/out of memory|oom/i.test(errTxt)) cp.oomCount++;
        cp.frames[it.id] = { ok: false, http: res.status, error: errTxt.slice(0, 240), wallMs };
        saveCheckpoint(cp);
        console.error(`[${PKG_DIR}] FAIL ${it.id}: HTTP ${res.status}`);
        continue;
      }

      const data = await res.json();
      const rawB64 = String(data.image_base64 || "");
      const cleanB64 = rawB64.includes(",") ? rawB64.slice(rawB64.indexOf(",") + 1) : rawB64;
      const imgFile = path.join(IMG_DIR, `${it.id}.jpg`);
      if (cleanB64) fs.writeFileSync(imgFile, Buffer.from(cleanB64, "base64"));

      cp.frames[it.id] = {
        ok: true,
        id: it.id,
        split: it.split,
        category: it.category,
        width: data.width,
        height: data.height,
        pixels: Number(data.width) * Number(data.height),
        seed: data.seed,
        model: data.model,
        elapsedMs: data.elapsed_ms,
        wallMs,
        usedIpAdapter: data.used_ip_adapter,
        usedRegionalMask: data.used_regional_mask,
        facesDetected: Array.isArray(data.faces) ? data.faces.length : 0,
        file: path.relative(OUT_DIR, imgFile),
        gpuTempC: gNow?.temp ?? null,
        gpuMemMiB: gNow?.memUsed ?? null,
      };
      saveCheckpoint(cp);
      console.log(
        `[${PKG_DIR}] (${i + 1}/${items.length}) ${it.id} | wall=${wallMs}ms gen=${data.elapsed_ms}ms | ${data.width}x${data.height} ip=${data.used_ip_adapter} reg=${data.used_regional_mask} faces=${cp.frames[it.id].facesDetected} | GPU=${gNow?.memUsed}MiB ${gNow?.temp}C`
      );
    }

    const list = Object.values(cp.frames);
    const okList = list.filter((x) => x.ok);
    const warmList = okList.slice(1);
    const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
    const summary = {
      runId: RUN_ID,
      mode: MODE,
      tag: TAG,
      completedAt: new Date().toISOString(),
      totalPlanned: items.length,
      totalSucceeded: okList.length,
      oomCount: cp.oomCount,
      coldFirstFrameWallMs: okList[0]?.wallMs ?? null,
      warmAvgWallMs: avg(warmList.map((x) => x.wallMs)),
      warmAvgGenMs: avg(warmList.map((x) => x.elapsedMs)),
      allAvgWallMs: avg(okList.map((x) => x.wallMs)),
      minPixels: okList.length ? Math.min(...okList.map((x) => x.pixels)) : 0,
      sdxlFloorCompliant: okList.every((x) => x.pixels >= 520_000),
      gpuPeakMemMiB: Math.max(0, ...cp.gpuSamples.map((g) => g.memUsed || 0)),
      gpuPeakTempC: Math.max(0, ...cp.gpuSamples.map((g) => g.temp || 0)),
      humanVisualGraded: false,
    };
    fs.writeFileSync(path.join(OUT_DIR, "metrics.json"), JSON.stringify({ summary, frames: list }, null, 2), "utf8");

    // Visual compare gallery
    const cards = okList
      .map(
        (f) => `<div class="card"><img src="${f.file}" /><div class="meta"><b>${f.id}</b> (${f.split})<br/>${f.width}x${f.height} · wall ${f.wallMs}ms (gen ${f.elapsedMs}ms) · ip=${f.usedIpAdapter} reg=${f.usedRegionalMask} faces=${f.facesDetected}</div></div>`
      )
      .join("\n");
    fs.writeFileSync(
      path.join(OUT_DIR, "compare.html"),
      `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>V43.1 ${PKG_DIR} (${TAG})</title><style>body{font-family:system-ui;background:#0B0D17;color:#f8fafc;padding:20px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}.card{border:1px solid #334155;border-radius:10px;overflow:hidden;background:#111827}.card img{width:100%;display:block}.meta{padding:8px;font-size:12px;color:#cbd5e1}</style></head><body><h1>V43.1 ${PKG_DIR} — ${MODE} (${TAG}) · ${okList.length}/${items.length} frames · warm avg ${summary.warmAvgWallMs}ms</h1><div class="grid">${cards}</div></body></html>`,
      "utf8"
    );
    console.log(`[${PKG_DIR}] SUMMARY:`, JSON.stringify(summary, null, 2));
  } finally {
    await fetch(`${RENDERER_URL}/api/v1/unload`, { method: "POST" }).catch(() => {});
    if (startedPid) {
      try {
        process.kill(startedPid);
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 1500));
    const gAfter = sampleGpu();
    console.log(`[${PKG_DIR}] GPU AFTER CLEANUP:`, JSON.stringify(gAfter));
  }
}

main().catch((err) => {
  console.error(`[${PKG_DIR}] FATAL:`, err);
  process.exit(1);
});
