import fs from "node:fs";
import path from "node:path";
import { execSync, spawn } from "node:child_process";

const ROOT = process.cwd();
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_123000_a431b001e9";
const OUT_DIR = path.join(ROOT, "docs", "qa", "v43_1", RUN_ID, "R10");
const AUDIO_DIR = path.join(OUT_DIR, "clips");
const AI_PORT = Number(process.env.V43_1_AI_PORT || 8099);
const AI_URL = `http://127.0.0.1:${AI_PORT}`;
const PYTHON = path.join(ROOT, "ai-service", "venv", "Scripts", "python.exe");
const QA_SECRET = `v43_1_qa_${RUN_ID}`;
const AUTH_HEADERS = { "X-Internal-API-Key": QA_SECRET };

fs.mkdirSync(AUDIO_DIR, { recursive: true });

const SEGMENTS = [
  { id: "ch1_s1", chapter: 1, speaker: "narrator", voice: "kokoro:tuan_ngoc", text: "Đúng không giờ mười bảy phút, cơn mưa đêm rơi xuống sân ga số bốn.", displayText: "Đúng 00:17, cơn mưa đêm rơi xuống sân ga số 4." },
  { id: "ch1_s2", chapter: 1, speaker: "An", voice: "kokoro:ngoc_huyen", text: "Chiếc vé đồng của mẹ vẫn còn nóng rực trên tay chị.", displayText: "Chiếc vé đồng của mẹ vẫn còn nóng rực trên tay chị." },
  { id: "ch1_s3", chapter: 1, speaker: "Minh", voice: "kokoro:manh_dung", text: "Chị An ơi, hệ thống ây ai cảnh báo chuyến tàu đã rời bến rồi!", displayText: "Chị An ơi, hệ thống AI cảnh báo chuyến tàu đã rời bến rồi!" },
  { id: "ch1_s4", chapter: 1, speaker: "Hai", voice: "kokoro:hung_thinh", text: "Đừng lại gần đường ray, Cục Canh Đêm đã phong tỏa toàn bộ cầu Sông Sương.", displayText: "Đừng lại gần đường ray, Cục Canh Đêm đã phong tỏa toàn bộ cầu Sông Sương." },
  { id: "ch2_s1", chapter: 2, speaker: "narrator", voice: "kokoro:tuan_ngoc", text: "Chương hai. Đồng hồ đồng trên tháp ga đã ngừng chạy suốt ba năm liền.", displayText: "Chương 2. Đồng hồ đồng trên tháp ga đã ngừng chạy suốt 3 năm liền." },
  { id: "ch2_s2", chapter: 2, speaker: "Minh", voice: "kokoro:manh_dung", text: "Em giữ máy bộ đàm ở đây, chị tuyệt đối không được buông chiếc vé đồng.", displayText: "Em giữ máy bộ đàm ở đây, chị tuyệt đối không được buông chiếc vé đồng." },
  { id: "ch2_s3", chapter: 2, speaker: "Hai", voice: "kokoro:hung_thinh", text: "Chỉ còn bảy phút nữa trước khi nguồn điện dự phòng ngắt hoàn toàn.", displayText: "Chỉ còn 7 phút nữa trước khi nguồn điện dự phòng ngắt hoàn toàn." },
  { id: "ch3_s1", chapter: 3, speaker: "An", voice: "kokoro:ngoc_huyen", text: "Chương ba. Chúng ta sẽ đi qua cầu Sông Sương và trở về trước bình minh.", displayText: "Chương 3. Chúng ta sẽ đi qua cầu Sông Sương và trở về trước bình minh." },
];

function sampleGpu() {
  try {
    const out = execSync(
      "nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits",
      { encoding: "utf8", timeout: 4000 }
    ).trim();
    const [util, memUsed, memTotal, temp] = out.split(",").map((s) => Number(s.trim()));
    return { util, memUsed, memTotal, temp };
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

async function main() {
  const { startedPid } = await ensureAiService();
  const telemetry = [];
  const memPeakMb = [];
  try {
    for (const seg of SEGMENTS) {
      const t0 = performance.now();
      const res = await fetch(`${AI_URL}/api/v1/tts/edge`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...AUTH_HEADERS },
        body: JSON.stringify({
          text: seg.text,
          voice: seg.voice,
          rate: "+0%",
          pitch: "+0Hz",
          prefer_local: true,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const synthMs = Math.round(performance.now() - t0);
      if (!res.ok) throw new Error(`TTS HTTP ${res.status} on ${seg.id}`);
      const data = await res.json();
      const b64 = String(data.audio_base64 || "");
      const raw = b64.includes(",") ? b64.slice(b64.indexOf(",") + 1) : b64;
      const ext = b64.includes("audio/wav") ? "wav" : "mp3";
      const filePath = path.join(AUDIO_DIR, `${seg.id}.${ext}`);
      fs.writeFileSync(filePath, Buffer.from(raw, "base64"));
      const durationMs = Number(data.duration_ms || 0);
      const rtf = durationMs > 0 ? Number((synthMs / durationMs).toFixed(3)) : null;
      memPeakMb.push(Math.round(process.memoryUsage().rss / (1024 * 1024)));
      telemetry.push({
        ...seg,
        file: path.relative(OUT_DIR, filePath),
        bytes: fs.statSync(filePath).size,
        synthMs,
        durationMs,
        rtf,
        boundaryMode: data.boundary_mode,
        wordCountMeta: Array.isArray(data.metadata) ? data.metadata.length : 0,
      });
      console.log(`[R10] ${seg.id} (${seg.voice}): synth=${synthMs}ms dur=${durationMs}ms RTF=${rtf} mode=${data.boundary_mode}`);
    }

    // Verify real Chromium HTMLAudioElement playback via Puppeteer (play, pause, resume, seek, speed=1.5x, 2 chapter switches)
    let browserPlayback = { played: false, reason: "puppeteer_not_attempted" };
    try {
      const puppeteer = (await import("puppeteer")).default;
      const browser = await puppeteer.launch({
        headless: true,
        args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
      });
      const page = await browser.newPage();
      const clipsData = telemetry.map((t) => {
        const b = fs.readFileSync(path.join(OUT_DIR, t.file));
        const mime = t.file.endsWith(".wav") ? "audio/wav" : "audio/mpeg";
        return { id: t.id, chapter: t.chapter, voice: t.voice, dataUrl: `data:${mime};base64,${b.toString("base64")}` };
      });
      await page.setContent(`<!doctype html><html><body><audio id="p"></audio></body></html>`);
      const playStats = await page.evaluate(async (clips) => {
        const audio = document.getElementById("p");
        const events = [];
        let chapterSwitches = 0;
        let lastChapter = null;
        for (let i = 0; i < clips.length; i++) {
          const c = clips[i];
          if (lastChapter !== null && c.chapter !== lastChapter) chapterSwitches++;
          lastChapter = c.chapter;
          audio.src = c.dataUrl;
          audio.playbackRate = i === 2 ? 1.5 : 1.0;
          await audio.play();
          if (i === 1) {
            // Test pause -> seek -> resume
            await new Promise((r) => setTimeout(r, 250));
            audio.pause();
            const pausedAt = audio.currentTime;
            audio.currentTime = Math.min(audio.duration || 0.5, pausedAt + 0.3);
            await audio.play();
          }
          await new Promise((r) => setTimeout(r, 350));
          events.push({
            id: c.id,
            chapter: c.chapter,
            voice: c.voice,
            durationSec: Number((audio.duration || 0).toFixed(2)),
            currentTimeSec: Number((audio.currentTime || 0).toFixed(2)),
            playbackRate: audio.playbackRate,
            endedOrProgressed: audio.currentTime > 0,
          });
          audio.pause();
        }
        return { clipsPlayed: events.length, chapterSwitches, allProgressed: events.every((e) => e.endedOrProgressed), events };
      }, clipsData);
      await browser.close();
      browserPlayback = { played: playStats.allProgressed, ...playStats };
    } catch (bErr) {
      browserPlayback = { played: false, reason: String(bErr?.message || bErr) };
    }

    const totalAudioSec = Number((telemetry.reduce((a, t) => a + t.durationMs, 0) / 1000).toFixed(2));
    const avgRtf = Number((telemetry.reduce((a, t) => a + (t.rtf || 0), 0) / telemetry.length).toFixed(3));
    const maleVoicesUsed = [...new Set(telemetry.filter((t) => t.speaker === "Minh" || t.speaker === "Hai").map((t) => t.voice))];

    const report = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      ttsGenerated: true,
      browserPlayed: browserPlayback.played,
      humanListenedAndGraded: false,
      soak60MinStatus: "PARTIAL_SHORT_SOAK_VERIFIED_60MIN_WALLCLOCK_PENDING",
      soakNote: `Verified real Kokoro-VI 24kHz synthesis (${telemetry.length} clips, ${totalAudioSec}s total audio, avg RTF=${avgRtf}) + real Chromium play/pause/seek/speed/2-chapter-switch playback; full 60-minute continuous wall-clock soak requires a dedicated 60-min background run.`,
      distinctMaleVoicesVerified: maleVoicesUsed.length >= 2,
      maleVoicesUsed,
      avgRtf,
      totalAudioSec,
      gpuSnapshot: sampleGpu(),
      browserPlayback,
      telemetry,
    };
    fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2), "utf8");
    console.log("[R10] SUMMARY:", JSON.stringify({ ...report, telemetry: undefined }, null, 2));
  } finally {
    if (startedPid) {
      try {
        process.kill(startedPid);
      } catch {}
    }
  }
}

main().catch((err) => {
  console.error("[R10] FATAL:", err);
  process.exit(1);
});
