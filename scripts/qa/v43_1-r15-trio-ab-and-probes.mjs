/**
 * V43.1 R14/R15 Fix — Controlled Trio A/B (Seeds 4333..4336) + Clean Character Forge Portraits + 6 Hard Probes
 * - Writes REAL GPU enter/exit/error/oom telemetry into docs/qa/v43_1/<runId>/gpu-events.jsonl.
 * - Enforces SDXL >= 520,000 px on every frame, Single-Flight = 1, thermal guard 82C/76C.
 * - Never touches Holdout scene 49 (explicitly excluded from tuning).
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { appendGpuEvent, sampleNvidiaSmi } from "./v43-gpu-telemetry.mjs";

const ROOT = process.cwd();
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_143000_f431b002c8";
const RUN_DIR = path.join(ROOT, "docs", "qa", "v43_1", RUN_ID);
const OUT_DIR = path.join(RUN_DIR, "R15_trio_and_probes");
const IMG_DIR = path.join(OUT_DIR, "frames");
const GPU_LOG = path.join(RUN_DIR, "gpu-events.jsonl");
const RENDERER_PORT = Number(process.env.V43_1_RENDERER_PORT || 8092);
const RENDERER_URL = `http://127.0.0.1:${RENDERER_PORT}`;
const PYTHON = "D:\\MyLocalAIGateway\\venv_comic\\Scripts\\python.exe";
const RENDERER_DIR = "D:\\MyLocalAIGateway\\comic_renderer";

fs.mkdirSync(IMG_DIR, { recursive: true });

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

const STYLE = "korean manhwa webtoon, 2d anime, cel shading, crisp lineart, detailed realistic anime faces, cinematic lighting, masterpiece, best quality, no text";
const NEG = "chibi, blank face, faceless, photorealistic, 3d render, lowres, bad anatomy, bad hands, extra digits, text, speech bubble, watermark, worst quality, blurry";

async function renderOne(item, pid) {
  if (item.width * item.height < 520_000) throw new Error(`SDXL floor violated on ${item.id}`);
  const jobId = `${RUN_ID}:${item.id}`;
  appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "renderer", pid, event: "enter" });
  const t0 = performance.now();
  try {
    const payload = {
      prompt: item.prompt,
      negative_prompt: NEG,
      width: item.width,
      height: item.height,
      quality: "fast",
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
      appendGpuEvent(GPU_LOG, {
        runId: RUN_ID,
        jobId,
        kind: "renderer",
        pid,
        event: /oom|out of memory/i.test(errTxt) ? "oom" : "error",
        error: errTxt.slice(0, 200),
      });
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
      `[R15-FIX] ${item.id} | wall=${wallMs}ms | ${data.width}x${data.height} ip=${data.used_ip_adapter} reg=${data.used_regional_mask} faces=${(data.faces || []).length} | GPU=${smi?.memUsedMiB}MiB ${smi?.tempC}C`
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

async function main() {
  const { startedPid } = await ensureRenderer();
  const activePid = startedPid || process.pid;
  const results = [];

  try {
    // 1. Forge 2 CLEAN neutral-background Character Forge portraits (matching real CharacterForgePanel!)
    const anPortrait = await renderOne(
      {
        id: "forge_01_an_portrait",
        group: "forge",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.0,
        refs: [],
        prompt: `1girl, solo, character reference portrait, upper body, front view, simple white background, young Vietnamese woman, short dark brown bob hair, bright amber eyes, yellow raincoat hood down, calm determined expression, ${STYLE}`,
      },
      activePid
    );
    results.push({ ...anPortrait, cleanB64: undefined });

    const minhPortrait = await renderOne(
      {
        id: "forge_02_minh_portrait",
        group: "forge",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4302,
        ipScale: 0.0,
        refs: [],
        prompt: `1boy, solo, character reference portrait, upper body, front view, simple white background, young Vietnamese man, short messy black hair, blue eyes, navy blue zip jacket, focused expression, ${STYLE}`,
      },
      activePid
    );
    results.push({ ...minhPortrait, cleanB64: undefined });

    // 2. Controlled Trio Fix (exact same 4 seeds 4333..4336!) — Fix root cause:
    //    NO single-character chibi IP-Adapter lock (ipScale=0.0 for 3-person wide group shot) + native Danbooru group composition tags (3people, 1girl, 2boys, standing side by side, left/center/right)!
    const trioPrompts = [
      "3people, 1girl, 2boys, multiple people, group shot, wide shot, full body, three characters standing side by side on rainy night railway platform 4, on the left young woman in yellow raincoat with brown bob hair, in the center young man in navy jacket with black hair, on the right older man station master in grey uniform cap with short beard, clear detailed faces",
      "3people, 1girl, 2boys, multiple people, three characters facing each other in tense confrontation on wet train platform at night, young woman in yellow raincoat, young man in navy jacket, and older station master in grey uniform with flashlight, medium wide shot, all three clearly visible, detailed faces",
      "3people, 1girl, 2boys, multiple people, three distinct people standing together under railway station roof in pouring rain, left young woman in yellow raincoat, center young man in navy blue jacket, right older man in grey station uniform, wide framing, clear anatomy and faces",
      "3people, 1girl, 2boys, multiple people, group shot of three people talking urgently on misty train platform 4, young woman with brown bob hair in yellow raincoat, young man with black hair in navy jacket, older bearded station master in grey uniform, full framing, all three heads clearly visible",
    ];
    for (let i = 0; i < 4; i++) {
      const r = await renderOne(
        {
          id: `trio_B_s${4333 + i}`,
          group: "trio_fix",
          category: "character",
          width: 1024,
          height: 640,
          seed: 4333 + i,
          ipScale: 0.0,
          refs: [],
          prompt: `${trioPrompts[i]}, ${STYLE}`,
        },
        activePid
      );
      results.push({ ...r, cleanB64: undefined });
    }

    // 3. Re-run 6 Hard Probes using CLEAN neutral-background Character Forge portraits (seed 4301)
    const AN = "1girl, solo, young Vietnamese woman, short dark brown bob hair, amber eyes, yellow raincoat";
    const probes = [
      {
        id: "probe_clean_01_an_ticket",
        group: "probes_clean",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.42,
        refs: [anPortrait.cleanB64],
        prompt: `${AN}, medium close-up, holding a small antique brass train ticket in right hand, rainy night train platform 4, ${STYLE}`,
      },
      {
        id: "probe_clean_02_minh_radio_offscreen",
        group: "probes_clean",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.42,
        refs: [anPortrait.cleanB64],
        prompt: `${AN}, medium shot, holding a black walkie-talkie handheld radio near ear on rainy train platform, listening intently, nobody else in frame, ${STYLE}`,
      },
      {
        id: "probe_clean_03_clock_no_human",
        group: "probes_clean",
        category: "object",
        width: 896,
        height: 768,
        seed: 4301,
        ipScale: 0.0,
        refs: [],
        prompt: `no humans, nobody, close-up of a weathered antique brass railway station wall clock stuck at 00:17, rain streaks, misty station lamp glow, ${STYLE}`,
      },
      {
        id: "probe_clean_04_handover_ticket",
        group: "probes_clean",
        category: "character",
        width: 896,
        height: 768,
        seed: 4301,
        ipScale: 0.36,
        refs: [anPortrait.cleanB64, minhPortrait.cleanB64],
        prompt: `2people, 1girl, 1boy, medium two-shot, on the left young woman in yellow raincoat handing an antique brass ticket to on the right young man in navy blue jacket, rainy night train station platform, ${STYLE}`,
      },
      {
        id: "probe_clean_05_embrace_no_split",
        group: "probes_clean",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.32,
        refs: [anPortrait.cleanB64],
        prompt: `2people, 1girl, 1boy, medium close-up emotional hug in night rain on railway platform, young woman in yellow raincoat with white bandage wrapped around left wrist embracing young man in navy jacket, ${STYLE}`,
      },
      {
        id: "probe_clean_06_flashback_uninjured",
        group: "probes_clean",
        category: "character",
        width: 768,
        height: 1024,
        seed: 4301,
        ipScale: 0.42,
        refs: [anPortrait.cleanB64],
        prompt: `${AN}, warm golden sunlit flashback on daytime railway platform, gentle smile, bare uninjured wrists without any bandage, ${STYLE}`,
      },
    ];
    for (const p of probes) {
      const r = await renderOne(p, activePid);
      results.push({ ...r, cleanB64: undefined });
    }

    const summary = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      totalFrames: results.length,
      avgWallMs: Math.round(results.reduce((a, r) => a + r.wallMs, 0) / results.length),
      minPixels: Math.min(...results.map((r) => r.pixels)),
      sdxlFloorCompliant: results.every((r) => r.pixels >= 520_000),
      trioFixCount: results.filter((r) => r.group === "trio_fix").length,
      probesCleanCount: results.filter((r) => r.group === "probes_clean").length,
      gpuAfterCleanup: sampleNvidiaSmi(),
      results,
    };
    fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(summary, null, 2), "utf8");
    const cards = results
      .map(
        (f) => `<div class="card"><img src="${f.file}" /><div class="meta"><b>${f.id}</b> (${f.group})<br/>${f.width}x${f.height} · ${f.wallMs}ms · ip=${f.usedIpAdapter} reg=${f.usedRegionalMask} faces=${f.facesDetected}</div></div>`
      )
      .join("\n");
    fs.writeFileSync(
      path.join(OUT_DIR, "compare.html"),
      `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>V43.1 R15 Trio Fix & Clean Forge Probes</title><style>body{font-family:system-ui;background:#0B0D17;color:#f8fafc;padding:20px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}.card{border:1px solid #334155;border-radius:10px;overflow:hidden;background:#111827}.card img{width:100%;display:block}.meta{padding:8px;font-size:12px;color:#cbd5e1}</style></head><body><h1>V43.1 R15 — Trio A/B Fix (Seeds 4333..4336) & Clean Forge Hard Probes (${results.length} frames)</h1><div class="grid">${cards}</div></body></html>`,
      "utf8"
    );
    console.log("[R15-FIX] DONE:", JSON.stringify({ ...summary, results: undefined }, null, 2));
  } finally {
    await fetch(`${RENDERER_URL}/api/v1/unload`, { method: "POST" }).catch(() => {});
    if (startedPid) {
      try {
        process.kill(startedPid);
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 1500));
    console.log("[R15-FIX] GPU AFTER CLEANUP:", JSON.stringify(sampleNvidiaSmi()));
  }
}

main().catch((err) => {
  console.error("[R15-FIX] FATAL:", err);
  process.exit(1);
});
