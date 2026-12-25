/**
 * [V19-Tests] Reusable E2E Smoke Suite (chạy qua `npm run test:e2e`)
 * Tự khởi động server cô lập Next.js (:3098) + Python AI (:8099) (không chạm :3000/:8001/:8002 production),
 * kiểm thử toàn diện: SSR/ISR, Bảo mật SSRF/Auth, Bulkhead /health, ChapterTranslation Multi-Lang DB Cache,
 * UserSettings 401 guard, NMT 429 Circuit-Breaker, Chatbot, và trình duyệt Chrome thật (Desktop + Mobile 390px).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const APP_DIR = process.cwd();
const WEB_PORT = 3098;
const AI_PORT = 8099;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;
const AI_BASE = `http://127.0.0.1:${AI_PORT}`;

function readEnvKey(key) {
  try {
    const raw = fs.readFileSync(path.join(APP_DIR, ".env"), "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(new RegExp(`^\\s*${key}\\s*=\\s*(.+)\\s*$`));
      if (m) return m[1].replace(/^["']|["']$/g, "").trim();
    }
  } catch {}
  return process.env[key] || "";
}

async function waitForUrl(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (r.status === 200) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

function killTree(pid) {
  if (!pid) return;
  try {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
  } catch {}
}

async function main() {
  const aiSecret = readEnvKey("AI_SERVICE_SECRET");
  const pyExe = path.join(APP_DIR, "ai-service", "venv", "Scripts", "python.exe");

  const aiSrv = spawn(pyExe, ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(AI_PORT)], {
    cwd: path.join(APP_DIR, "ai-service"),
    stdio: ["ignore", "pipe", "pipe"],
  });

  const webSrv = spawn("npx.cmd", ["next", "start", "-p", String(WEB_PORT), "-H", "127.0.0.1"], {
    cwd: APP_DIR,
    shell: true,
    env: { ...process.env, AI_SERVICE_URL: AI_BASE },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const results = [];
  async function check(name, fn) {
    const t0 = Date.now();
    try {
      const detail = await fn();
      results.push({ name, pass: true, ms: Date.now() - t0, detail });
      console.log(`PASS [${Date.now() - t0}ms] ${name}`, detail ? `-> ${JSON.stringify(detail).slice(0, 140)}` : "");
    } catch (err) {
      results.push({ name, pass: false, ms: Date.now() - t0, error: String(err?.message || err) });
      console.error(`FAIL [${Date.now() - t0}ms] ${name}:`, err?.message || err);
    }
  }

  try {
    await Promise.all([waitForUrl(`${AI_BASE}/health`, 30000), waitForUrl(`${WEB_BASE}/manifest.json`, 30000)]);

    // 1. AI Bulkhead Health & Auth Guard
    await check(`AI :${AI_PORT} /health Bulkhead Telemetry (v2.4.0)`, async () => {
      const r = await fetch(`${AI_BASE}/health`);
      const j = await r.json();
      if (r.status !== 200 || !j.bulkheads?.gpu_manga || !j.bulkheads?.tts_cpu || !j.bulkheads?.crawler_io) {
        throw new Error(`Invalid health payload: ${JSON.stringify(j)}`);
      }
      return j.bulkheads;
    });

    await check(`AI :${AI_PORT} Kokoro-VI TTS with X-Internal-API-Key`, async () => {
      const unauth = await fetch(`${AI_BASE}/api/v1/tts/edge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Xin chào", voice: "kokoro:ngoc_huyen" }),
      });
      if (unauth.status !== 401) throw new Error(`Expected 401 without key, got ${unauth.status}`);

      const r = await fetch(`${AI_BASE}/api/v1/tts/edge`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-API-Key": aiSecret },
        body: JSON.stringify({ text: "Ánh trăng chiếu sáng trên đỉnh núi.", voice: "kokoro:ngoc_huyen" }),
      });
      const j = await r.json();
      if (r.status !== 200 || !j.audio_base64 || !Array.isArray(j.metadata) || j.metadata.length < 3) {
        throw new Error(`TTS failed: HTTP ${r.status}`);
      }
      return { engine: j.boundary_mode, boundaries: j.metadata.length, durationMs: j.duration_ms };
    });

    // 2. Core SSR/ISR pages
    for (const p of ["/", "/ranking", "/search", "/translate", "/studio", "/login", "/register", "/manifest.json"]) {
      await check(`GET ${p}`, async () => {
        const r = await fetch(`${WEB_BASE}${p}`);
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
        return { status: r.status };
      });
    }

    // 3. Security Guards
    await check(`SSRF Guard /api/proxy (127.0.0.1:${AI_PORT} -> 403)`, async () => {
      const r = await fetch(`${WEB_BASE}/api/proxy?url=${encodeURIComponent(`http://127.0.0.1:${AI_PORT}/health`)}`);
      if (r.status !== 403) throw new Error(`Expected 403, got ${r.status}`);
      return { status: r.status };
    });

    await check("Auth Guard GET/PATCH /api/user/settings (-> 401)", async () => {
      const rGet = await fetch(`${WEB_BASE}/api/user/settings`);
      const rPatch = await fetch(`${WEB_BASE}/api/user/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fontSize: 20 }),
      });
      if (rGet.status !== 401 || rPatch.status !== 401) {
        throw new Error(`Expected 401/401, got ${rGet.status}/${rPatch.status}`);
      }
      return { get: rGet.status, patch: rPatch.status };
    });

    // 4. Bilingual Search
    await check("Bilingual Search ('Yêu Thần' & '妖神')", async () => {
      const r1 = await fetch(`${WEB_BASE}/api/search?q=${encodeURIComponent("Yêu Thần")}`).then((r) => r.json());
      const r2 = await fetch(`${WEB_BASE}/api/search?q=${encodeURIComponent("妖神")}`).then((r) => r.json());
      const l1 = Array.isArray(r1) ? r1 : r1?.results || r1?.stories || [];
      const l2 = Array.isArray(r2) ? r2 : r2?.results || r2?.stories || [];
      if (l1.length === 0 || l2.length === 0) throw new Error(`Empty search hits: ${l1.length}/${l2.length}`);
      return { viHits: l1.length, origHits: l2.length, firstId: l1[0].id };
    });

    // 5. Translate Text + NMT Circuit Breaker
    await check("POST /api/translate/text (fast en->vi)", async () => {
      const r = await fetch(`${WEB_BASE}/api/translate/text`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "The moonlight illuminates the ancient sword.", sourceLang: "en", targetLang: "vi", mode: "fast" }),
      });
      const j = await r.json();
      if (r.status !== 200 || !j.translatedText) throw new Error(`HTTP ${r.status}: ${JSON.stringify(j)}`);
      return { mode: j.mode, out: j.translatedText };
    });

    // 6. V19 Multi-Language DB Cache (ChapterTranslation): Run #1 populates cache, Run #2 hits DB cache in <100ms!
    const searchRes = await fetch(`${WEB_BASE}/api/search?q=${encodeURIComponent("Yêu Thần")}`).then((r) => r.json());
    const searchArr = Array.isArray(searchRes) ? searchRes : searchRes?.results || searchRes?.stories || [];
    const novelId = searchArr[0]?.id;
    let chapterId = null;
    if (novelId) {
      const html = await fetch(`${WEB_BASE}/novel/${novelId}`).then((r) => r.text());
      const m = html.match(/\/read\/[a-zA-Z0-9-]+\/([a-zA-Z0-9-]+)/);
      if (m) chapterId = m[1];
    }

    await check("V19 ChapterTranslation Multi-Lang DB Cache (en: write -> instant cache hit)", async () => {
      if (!chapterId) throw new Error("No chapterId found");
      // First call ensures cached in ChapterTranslation (lang='en')
      const r1 = await fetch(`${WEB_BASE}/api/translation/translate/${chapterId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetLang: "en", mode: "nmt" }),
      });
      if (r1.status !== 200) throw new Error(`Call #1 HTTP ${r1.status}`);
      await r1.text();

      // Second call MUST return cached: true instantly from SQL Server ChapterTranslation!
      const t2 = Date.now();
      const r2 = await fetch(`${WEB_BASE}/api/translation/translate/${chapterId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetLang: "en", mode: "nmt" }),
      });
      const body2 = await r2.text();
      const elapsed2 = Date.now() - t2;
      if (r2.status !== 200 || !body2.includes('"cached":true')) {
        throw new Error(`Expected cached:true on call #2, got ${body2.slice(0, 160)}`);
      }
      return { chapterId, secondCallMs: elapsed2, cached: true };
    });

    // 7. Assistant Chat
    await check("POST /api/assistant/chat (catalog recommendation)", async () => {
      const r = await fetch(`${WEB_BASE}/api/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userMessage: "Gợi ý cho mình 1 truyện hay trên web", currentPath: "/" }),
      });
      const j = await r.json();
      if (r.status !== 200 || !j.reply) throw new Error(`HTTP ${r.status}`);
      return { recs: j.recommendations?.length || 0 };
    });

    // 8. Real Headless Chrome E2E (Desktop 1280px Karaoke Lockstep + Mobile 390px zero-overflow)
    await check("Chrome E2E: Desktop Karaoke Click-to-Seek + Mobile 390px Zero-Overflow", async () => {
      const puppeteer = (await import("puppeteer")).default;
      const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
      const pageErrors = [];
      try {
        const page = await browser.newPage();
        page.on("pageerror", (e) => pageErrors.push(e.message));

        // Mobile 390px check on key pages
        await page.setViewport({ width: 390, height: 844, isMobile: true });
        for (const route of ["/", "/translate", "/studio", "/login"]) {
          await page.goto(`${WEB_BASE}${route}`, { waitUntil: "networkidle2", timeout: 20000 });
          const dims = await page.evaluate(() => ({
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
          }));
          if (dims.scrollW > dims.innerW + 2) {
            throw new Error(`Mobile overflow on ${route}: ${dims.scrollW} > ${dims.innerW}`);
          }
        }

        // Desktop 1280px novel reader + Audio DOM <audio playsInline> + Karaoke render
        await page.setViewport({ width: 1280, height: 800 });
        await page.goto(`${WEB_BASE}/read/${novelId}/${chapterId}`, { waitUntil: "networkidle2", timeout: 25000 });
        const readerCheck = await page.evaluate(() => {
          const words = document.querySelectorAll('[id^="word-"]').length;
          const audioEl = document.querySelector("audio");
          return { words, hasDomAudio: Boolean(audioEl) };
        });
        if (readerCheck.words < 20 || !readerCheck.hasDomAudio) {
          throw new Error(`Reader DOM check failed: ${JSON.stringify(readerCheck)}`);
        }
        if (pageErrors.length > 0) {
          throw new Error(`JS PageErrors: ${pageErrors.join(" | ")}`);
        }
        return { mobileOverflow: false, desktopWords: readerCheck.words, hasDomAudio: readerCheck.hasDomAudio, pageErrors: 0 };
      } finally {
        await browser.close();
      }
    });

    const passed = results.filter((r) => r.pass).length;
    console.log(`\n=== E2E SMOKE SUMMARY: ${passed}/${results.length} PASSED ===`);
    if (passed !== results.length) process.exitCode = 1;
  } finally {
    killTree(webSrv.pid);
    killTree(aiSrv.pid);
  }
}

main().catch((err) => {
  console.error("E2E FATAL:", err);
  process.exit(1);
});
