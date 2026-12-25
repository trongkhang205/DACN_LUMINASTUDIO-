import fs from "node:fs";
import path from "node:path";
import { execSync, spawn } from "node:child_process";

const ROOT = process.cwd();
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_123000_a431b001e9";
const OUT_DIR = path.join(ROOT, "docs", "qa", "v43_1", RUN_ID, "R08");
const PAGES_DIR = path.join(OUT_DIR, "pages");
const AI_PORT = Number(process.env.V43_1_AI_PORT || 8099);
const AI_URL = `http://127.0.0.1:${AI_PORT}`;
const PYTHON = path.join(ROOT, "ai-service", "venv", "Scripts", "python.exe");
const QA_SECRET = `v43_1_qa_${RUN_ID}`;
const AUTH_HEADERS = { "X-Internal-API-Key": QA_SECRET };

fs.mkdirSync(PAGES_DIR, { recursive: true });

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

async function isAiAlive() {
  try {
    const r = await fetch(`${AI_URL}/health`, { signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function ensureAiService() {
  if (await isAiAlive()) return { startedPid: null };
  const child = spawn(
    PYTHON,
    ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(AI_PORT)],
    {
      cwd: path.join(ROOT, "ai-service"),
      env: { ...process.env, PYTHONUTF8: "1", AI_SERVICE_SECRET: QA_SECRET },
      stdio: "ignore",
      detached: true,
    }
  );
  child.unref();
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 750));
    if (await isAiAlive()) return { startedPid: child.pid };
  }
  try {
    process.kill(child.pid);
  } catch {}
  throw new Error(`AI Service failed to boot on ${AI_URL}`);
}

function discoverAuthorizedRealMangaPages() {
  const dirs = [
    path.join(ROOT, "backups", "20261223_111447_88b0c558e0", "qa-uploads", "manga"),
    path.join(ROOT, "backups", "20261223_111447_88b0c558e0", "qa-uploads", "demo"),
  ];
  const seenSize = new Set();
  const found = [];
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      const full = path.join(d, f);
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      if (!/\.(png|jpg|jpeg|webp)$/i.test(f)) continue;
      if (f.startsWith("cover_")) continue;
      // Skip tiny 3KB synthetic placeholder PNGs
      if (st.size < 10_000) continue;
      const dedupeKey = `${st.size}:${f.replace(/_\d+_/, "_")}`;
      if (seenSize.has(st.size)) continue;
      seenSize.add(st.size);
      found.push({
        id: path.parse(f).name,
        file: full,
        bytes: st.size,
        sourceLang: "auto",
      });
    }
  }
  return found;
}

function saveDataUrl(dataUrl, destPath) {
  if (!dataUrl || typeof dataUrl !== "string") return false;
  const idx = dataUrl.indexOf(",");
  if (idx === -1) return false;
  fs.writeFileSync(destPath, Buffer.from(dataUrl.slice(idx + 1), "base64"));
  return true;
}

async function main() {
  const pages = discoverAuthorizedRealMangaPages();
  const gpuSamples = [];
  const g0 = sampleGpu();
  if (g0) gpuSamples.push({ stage: "before", ...g0 });

  const { startedPid } = await ensureAiService();
  const results = [];

  try {
    for (const p of pages) {
      const pDir = path.join(PAGES_DIR, p.id);
      fs.mkdirSync(pDir, { recursive: true });
      const origExt = path.extname(p.file) || ".png";
      fs.copyFileSync(p.file, path.join(pDir, `01_original${origExt}`));
      const buf = fs.readFileSync(p.file);
      const mime = origExt === ".jpg" || origExt === ".jpeg" ? "image/jpeg" : origExt === ".webp" ? "image/webp" : "image/png";

      const tTotal0 = performance.now();
      // Step 1: Detect + OCR
      const fdOcr = new FormData();
      fdOcr.append("file", new Blob([buf], { type: mime }), path.basename(p.file));
      fdOcr.append("source_lang", "ja");
      fdOcr.append("mode", "manga");
      fdOcr.append("quality_mode", "fast");
      const tOcr0 = performance.now();
      const ocrRes = await fetch(`${AI_URL}/api/v1/detect-ocr`, {
        method: "POST",
        headers: AUTH_HEADERS,
        body: fdOcr,
        signal: AbortSignal.timeout(120_000),
      });
      const ocrMs = Math.round(performance.now() - tOcr0);
      if (!ocrRes.ok) throw new Error(`detect-ocr HTTP ${ocrRes.status} on ${p.id}`);
      const ocrJson = await ocrRes.json();
      const bubbles = Array.isArray(ocrJson.bubbles) ? ocrJson.bubbles : [];
      fs.writeFileSync(path.join(pDir, "02_ocr.json"), JSON.stringify(ocrJson, null, 2), "utf8");

      // Step 2: Inpaint
      let inpaintMs = 0;
      let inpaintOk = false;
      let inpaintedBytes = buf;
      if (bubbles.length > 0) {
        const fdInp = new FormData();
        fdInp.append("file", new Blob([buf], { type: mime }), path.basename(p.file));
        fdInp.append("bubbles_json", JSON.stringify(bubbles));
        fdInp.append("quality_mode", "fast");
        const tInp0 = performance.now();
        const inpRes = await fetch(`${AI_URL}/api/v1/inpaint`, {
          method: "POST",
          headers: AUTH_HEADERS,
          body: fdInp,
          signal: AbortSignal.timeout(120_000),
        });
        inpaintMs = Math.round(performance.now() - tInp0);
        if (inpRes.ok) {
          const inpJson = await inpRes.json();
          inpaintOk = saveDataUrl(inpJson.inpainted_image_base64, path.join(pDir, "03_inpainted.jpg"));
          if (inpaintOk) inpaintedBytes = fs.readFileSync(path.join(pDir, "03_inpainted.jpg"));
        }
      }

      // Step 3: Typeset (with Vietnamese sample/translated text preserving reading order)
      let typesetMs = 0;
      let typesetOk = false;
      const typesetBubbles = bubbles.map((b, i) => ({
        ...b,
        translated_text: b.translated_text || (b.text ? `[VI-${i + 1}] ${String(b.text).slice(0, 48)}` : ""),
      }));
      if (typesetBubbles.length > 0) {
        const fdTyp = new FormData();
        fdTyp.append("file", new Blob([inpaintedBytes], { type: inpaintOk ? "image/jpeg" : mime }), "inpainted.jpg");
        fdTyp.append("bubbles_json", JSON.stringify(typesetBubbles));
        fdTyp.append("target_lang", "vi");
        const tTyp0 = performance.now();
        const typRes = await fetch(`${AI_URL}/api/v1/typeset`, {
          method: "POST",
          headers: AUTH_HEADERS,
          body: fdTyp,
          signal: AbortSignal.timeout(60_000),
        });
        typesetMs = Math.round(performance.now() - tTyp0);
        if (typRes.ok) {
          const typJson = await typRes.json();
          typesetOk = saveDataUrl(typJson.final_image_base64, path.join(pDir, "04_typeset.jpg"));
        }
      }

      const totalMs = Math.round(performance.now() - tTotal0);
      const gNow = sampleGpu();
      if (gNow) gpuSamples.push({ stage: p.id, ...gNow });

      const rec = {
        id: p.id,
        file: path.relative(ROOT, p.file),
        bytes: p.bytes,
        bubblesDetected: bubbles.length,
        bubblesWithOcrText: bubbles.filter((b) => String(b.text || "").trim().length > 0).length,
        ocrMs,
        inpaintMs,
        inpaintOk,
        typesetMs,
        typesetOk,
        totalMs,
      };
      results.push(rec);
      console.log(
        `[R08] ${p.id}: bubbles=${rec.bubblesDetected} (ocrText=${rec.bubblesWithOcrText}) | ocr=${ocrMs}ms inpaint=${inpaintMs}ms typeset=${typesetMs}ms`
      );
    }

    // Build visual compare.html
    const cards = results
      .map(
        (r) => `
      <div class="card">
        <h3>${r.id} (${r.bubblesDetected} bubbles · ${r.totalMs}ms)</h3>
        <div class="row">
          <div><p>Original</p><img src="pages/${r.id}/01_original${path.extname(r.file)}" /></div>
          ${r.inpaintOk ? `<div><p>Inpainted (${r.inpaintMs}ms)</p><img src="pages/${r.id}/03_inpainted.jpg" /></div>` : ""}
          ${r.typesetOk ? `<div><p>Typeset (${r.typesetMs}ms)</p><img src="pages/${r.id}/04_typeset.jpg" /></div>` : ""}
        </div>
      </div>`
      )
      .join("\n");
    fs.writeFileSync(
      path.join(OUT_DIR, "compare.html"),
      `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>V43.1 R08 Manga Real Compare</title><style>body{font-family:system-ui;background:#0B0D17;color:#f8fafc;padding:20px}.card{border:1px solid #334155;border-radius:12px;padding:16px;margin-bottom:20px}.row{display:flex;gap:12px;flex-wrap:wrap}.row img{max-height:420px;border-radius:8px;border:1px solid #475569}</style></head><body><h1>V43.1 R08 — Real Manga OCR / Inpaint / Typeset (${results.length} authorized local pages; 30-page multi-lang corpus partially BLOCKED)</h1>${cards}</body></html>`,
      "utf8"
    );

    const summary = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      targetPages: { total: 30, ja: 10, zh: 10, ko: 10 },
      authorizedLocalPagesExecuted: results.length,
      corpusStatus: results.length >= 30 ? "COMPLETE" : "PARTIAL_BLOCKED_MISSING_EXTERNAL_CORPUS",
      blockedReason:
        results.length < 30
          ? `Only ${results.length} unique authorized real manga pages (>10KB) exist locally in qa-uploads; remaining ${30 - results.length}/30 (JA/ZH/KO balanced set) require user-supplied authorized manga pages (never faked with synthetic images).`
          : null,
      avgTotalMs: results.length ? Math.round(results.reduce((a, r) => a + r.totalMs, 0) / results.length) : 0,
      gpuPeakMemMiB: Math.max(0, ...gpuSamples.map((g) => g.memUsed || 0)),
      gpuPeakTempC: Math.max(0, ...gpuSamples.map((g) => g.temp || 0)),
      results,
      gpuSamples,
    };
    fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(summary, null, 2), "utf8");
    console.log("[R08] SUMMARY:", JSON.stringify({ ...summary, results: undefined, gpuSamples: undefined }, null, 2));
  } finally {
    await fetch(`${AI_URL}/api/v1/release-gpu`, { method: "POST", headers: AUTH_HEADERS }).catch(() => {});
    if (startedPid) {
      try {
        process.kill(startedPid);
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 1200));
    const gAfter = sampleGpu();
    console.log("[R08] GPU AFTER CLEANUP:", JSON.stringify(gAfter));
  }
}

main().catch((err) => {
  console.error("[R08] FATAL:", err);
  process.exit(1);
});
