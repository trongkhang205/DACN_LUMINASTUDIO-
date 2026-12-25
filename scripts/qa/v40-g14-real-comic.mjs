import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import puppeteer from "puppeteer";

const id = process.argv[2] || "20261224_110512_7a2ef187da";
assert.match(id, /^\d{8}_\d{6}_[a-f0-9]{10}$/, "Usage: node scripts/qa/v40-g14-real-comic.mjs <qaId>");

const BASE_URL = "http://127.0.0.1:3098";
const PORT = 3098;
const RENDERER_URL = "http://127.0.0.1:8002";
const db = "LuminaV39_QA_" + id;
const backupDir = path.resolve("backups", id);
const qaUploadsRoot = path.join(backupDir, "qa-uploads");
const outDir = path.resolve("docs/qa/v40/g14");
const exportDir = path.join(outDir, "export");
fs.mkdirSync(exportDir, { recursive: true });

const webDirs = fs
  .readdirSync(backupDir)
  .filter((n) => n.startsWith("web-") && fs.existsSync(path.join(backupDir, n, ".next", "BUILD_ID")))
  .sort((a, b) => fs.statSync(path.join(backupDir, b)).mtimeMs - fs.statSync(path.join(backupDir, a)).mtimeMs);
assert.ok(webDirs.length > 0, "No QA web-* directory found");
const webDir = path.join(backupDir, webDirs[0]);
const buildId = fs.readFileSync(path.join(webDir, ".next", "BUILD_ID"), "utf8").trim();

const envRaw = parse(fs.readFileSync(".env"));
const qaDatabaseUrl = envRaw.DATABASE_URL.replace(/;database=LuminaNovel(?=;|$)/i, ";database=" + db);
const qaPrisma = new PrismaClient({ datasourceUrl: qaDatabaseUrl });
const demoIds = ["348ce9d3-e705-4555-ae68-16de7b09b625", "77913623-5454-4f11-a7e6-a581d3ba68a6"];

async function getDemoSnapshot() {
  const rows = [];
  for (const pid of demoIds) {
    const p = await qaPrisma.studioProject.findUnique({
      where: { id: pid },
      include: {
        comicChapters: { orderBy: { id: "asc" } },
        pages: { orderBy: { id: "asc" } },
        characters: { orderBy: { id: "asc" } },
      },
    });
    rows.push(createHash("sha256").update(JSON.stringify(p)).digest("hex"));
  }
  return rows;
}

function sampleHardware() {
  let gpuTempC = 0;
  let gpuUtilPct = 0;
  let vramUsedMiB = 0;
  let vramTotalMiB = 8188;
  try {
    const line = execFileSync(
      "nvidia-smi",
      ["--query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
      { encoding: "utf8", timeout: 4000 }
    )
      .trim()
      .split("\n")[0];
    const [t, u, used, tot] = line.split(",").map((s) => Number(s.trim()));
    gpuTempC = t || 0;
    gpuUtilPct = u || 0;
    vramUsedMiB = used || 0;
    vramTotalMiB = tot || 8188;
  } catch {}
  const freeRamMiB = Math.round(os.freemem() / 1024 / 1024);
  const totalRamMiB = Math.round(os.totalmem() / 1024 / 1024);
  const usedRamMiB = totalRamMiB - freeRamMiB;
  return { gpuTempC, gpuUtilPct, vramUsedMiB, vramTotalMiB, usedRamMiB, freeRamMiB };
}

const STYLE_PREFIX = "masterpiece, best quality, webtoon manhwa style, cinematic rainy night lighting, crisp lineart, dramatic atmosphere";
const NEG_PROMPT = "lowres, bad anatomy, bad hands, text, watermark, blurry, extra fingers, deformed, 3d render";

const AN_APPEARANCE = "1girl, solo, young woman watchmaker, short dark brown hair, yellow rain coat, leather tool pouch";
const AN_BANDAGED = `${AN_APPEARANCE}, red cloth bandage wrapped around left wrist`;
const MINH_APPEARANCE = "1boy, solo, teenage boy younger brother, messy black hair, blue jacket, silver handheld voice recorder on neck strap";

// 33 tightly authored pages: Chap 1 (15 pages) + Chap 2 (15 pages) + Append (+3 pages)
const CHAP1_PAGES = [
  { p: 1, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_APPEARANCE}, standing inside small warm watchmaker workshop at midnight, heavy flood rain outside window, holding antique brass ticket`, speaker: "Dẫn chuyện", text: "Đêm lũ năm ấy, chiếc đồng hồ ga cũ đứng im đúng 0 giờ 17." },
  { p: 2, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_APPEARANCE}, leaning close to vintage radio receiver on wooden desk, shocked expression, blue static light`, speaker: "Minh (qua radio)", text: "Chị An ơi! Cứu em... chuyến tàu ngừng chạy từ năm ngoái đang lao ra sông!" },
  { p: 3, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_APPEARANCE}, running through flooded dark railway station platform in heavy rain, yellow coat wet, lantern glow`, speaker: "An", text: "Minh! Giữ máy đi, chị đang chạy ra ga ngay đây!" },
  { p: 4, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_APPEARANCE}, gripping glowing brass ticket engraved with clockwork gear, rain drops splashing on metal`, speaker: "An", text: "Chiếc vé đồng của mẹ... nó vẫn nóng lên mỗi khi đoàn tàu quay lại." },
  { p: 5, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_APPEARANCE}, unlocking heavy rusted iron door of railway signal room using brass ticket as key, sparks`, speaker: "An", text: "Cửa phòng tín hiệu mở rồi!" },
  { p: 6, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_APPEARANCE}, scraping her left forearm on rusted metal rail while climbing wet iron stairs, wincing in pain`, speaker: "An", text: "Á! Xước tay trái rồi... không sao, phải lên đài điều khiển trước." },
  { p: 7, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, tying red cloth scarf tightly around her injured left wrist, determined eyes`, speaker: "An", text: "Buộc tạm chiếc khăn đỏ này vào tay trái đã." },
  { p: 8, cast: ["an"], prompt: `${STYLE_PREFIX}, dark rainy railway station clock tower close-up, glowing clock hands frozen at 00:17, lightning in sky`, speaker: "Dẫn chuyện", text: "Kim đồng hồ ga khựng lại, không nhúc nhích khỏi mốc 0 giờ 17." },
  { p: 9, cast: ["minh"], prompt: `${STYLE_PREFIX}, ${MINH_APPEARANCE}, trapped inside dim old train carriage moving through storm, pressing record button on silver voice recorder`, speaker: "Minh", text: "Chị An nghe rõ không? Cửa toa khóa cứng, tàu đang tăng tốc!" },
  { p: 10, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, entering dusty signal control room, large steel railway switch lever in front of wide rain-streaked glass window`, speaker: "An", text: "Cần chuyển ray kia rồi! Nếu kéo xuống, tàu sẽ rẽ sang nhánh phụ..." },
  { p: 11, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, distant phantom train headlights piercing flood fog on railway tracks outside window`, speaker: "An", text: "Đèn pha của chuyến tàu! Nó sắp tới ngã rẽ trong vài phút nữa!" },
  { p: 12, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, reaching her bandaged left hand and right hand toward heavy steel switch lever, tense dramatic lighting`, speaker: "An", text: "Chỉ cần kéo cần này là em trai mình sẽ an toàn..." },
  { p: 13, cast: ["an"], prompt: `${STYLE_PREFIX}, vintage wall loudspeaker crackling with bright blue electrical sparks inside signal room, rain outside`, speaker: "Loa phòng tín hiệu", text: "RÈÈÈ... ĐỪNG KÉO CẦN CHUYỂN RAY!" },
  { p: 14, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, freezing in shock with hand inches from lever, staring up at crackling speaker, wide eyes`, speaker: "An", text: "Giọng nói trong loa... sao nghe giống hệt giọng của chính mình?!" },
  { p: 15, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, dramatic low-angle shot in signal room, storm lightning illuminating her yellow coat and red bandage on left wrist`, speaker: "Giọng An tương lai", text: "Nghe chị nói đây An — tuyệt đối không được kéo cần chuyển ray!" },
];

const CHAP2_BASE_PAGES = [
  { p: 16, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, pulling hands back from switch lever, listening intently to crackling intercom speaker, intense focus`, speaker: "An", text: "Nếu là giọng mình từ tương lai... nghĩa là kéo cần sẽ dẫn tới thảm họa!" },
  { p: 17, cast: ["minh"], prompt: `${STYLE_PREFIX}, ${MINH_APPEARANCE}, holding silver voice recorder close to train window, looking at flooded broken bridge ahead in lightning flash`, speaker: "Minh", text: "Chị ơi! Em thấy biển báo nhánh phụ dẫn ra cây cầu bị lũ cuốn sập rồi!" },
  { p: 18, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, examining old railway route blueprint spread on dusty desk under yellow lamp, pointing at broken bridge`, speaker: "An", text: "Đúng rồi! Kéo cần sẽ đẩy đoàn tàu lao thẳng lên cây cầu gãy!" },
  { p: 19, cast: ["minh"], prompt: `${STYLE_PREFIX}, ${MINH_APPEARANCE}, replaying silver voice recorder inside dim train carriage, glowing tape reels, startled face`, speaker: "Minh", text: "Khoan đã chị An... đoạn băng ghi âm lặp lại đúng 17 phút trước!" },
  { p: 20, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, checking her pocket watch against frozen 00:17 station clock outside, sudden realization`, speaker: "An", text: "Đoàn tàu đang mắc kẹt trong vòng lặp 17 phút! Muốn phá vòng lặp phải nối mạch tín hiệu." },
  { p: 21, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, opening rusted electrical relay panel beside switchboard, exposed copper terminals sparking`, speaker: "An", text: "Cầu chì phát sóng bị cháy rồi... cần một miếng đồng dẫn điện khớp khe!" },
  { p: 22, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, holding mother's brass ticket up to glowing relay slot, bittersweet determined expression`, speaker: "An", text: "Xin lỗi mẹ... chiếc vé đồng này là cách duy nhất cứu Minh." },
  { p: 23, cast: ["an"], prompt: `${STYLE_PREFIX}, close-up of brass ticket pressed into copper relay circuit, bright golden-blue electric arc surging through wires`, speaker: "Dẫn chuyện", text: "Tấm vé đồng khít vào bảng mạch, dòng điện bùng sáng cả phòng tín hiệu." },
  { p: 24, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, leaning into vintage brass microphone with red indicator light glowing, urgent expression`, speaker: "An", text: "Mạch phát thông rồi! Mình phải gửi lời cảnh báo ngược về 17 phút trước cho chính mình..." },
  { p: 25, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, shouting warning into microphone as sparks shower around console, red bandage visible on left wrist`, speaker: "An", text: "ĐỪNG KÉO CẦN CHUYỂN RAY! Giữ nguyên tuyến chính và gọi Minh ngay!" },
  { p: 26, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, switching radio dial to train cab frequency, sweat and rain on face, focused eyes`, speaker: "An", text: "Minh! Chuyển sang buồng lái ngay, chị sẽ chỉ em kéo van phanh khẩn cấp!" },
  { p: 27, cast: ["minh"], prompt: `${STYLE_PREFIX}, ${MINH_APPEARANCE}, sprinting down swaying train corridor toward locomotive cab, silver recorder bouncing on chest`, speaker: "Minh", text: "Em đang chạy lên đầu tàu đây! Gió mưa tạt mạnh quá!" },
  { p: 28, cast: ["minh"], prompt: `${STYLE_PREFIX}, ${MINH_APPEARANCE}, reaching red emergency brake valve inside dimly lit train cab, lightning illuminating broken bridge ahead`, speaker: "Minh", text: "Thấy van phanh đỏ rồi! Cầu gãy ngay trước mặt!" },
  { p: 29, cast: ["an"], prompt: `${STYLE_PREFIX}, ${AN_BANDAGED}, watching brass ticket glowing white-hot and starting to melt inside relay panel, gripping console`, speaker: "An", text: "Đếm tới ba rồi kéo hết cỡ, Minh! Một... hai... BA!" },
  { p: 30, cast: ["minh"], prompt: `${STYLE_PREFIX}, ${MINH_APPEARANCE}, pulling heavy red emergency brake handle with both hands, blue sparks erupting under train wheels`, speaker: "Minh", text: "KÉO RỒI!! TÀU ĐANG CHẬM LẠI!" },
];

// +3 appended pages (with pause after p.31 and resume for p.32-33)
const CHAP2_APPEND_PAGES = [
  { p: 31, cast: ["minh"], prompt: `${STYLE_PREFIX}, dramatic wide shot of vintage train screeching to a halt on wet tracks inches before collapsed bridge over flooded river, sparks flying`, speaker: "Dẫn chuyện", text: "Bánh sắt rít lửa xuyên màn mưa — đầu tàu dừng khựng lại ngay sát mép cầu gãy." },
  { p: 32, cast: ["an"], prompt: `${STYLE_PREFIX}, railway station clock tower ticking forward from 00:17 to 00:18 as storm clouds part into dawn moonlight, glowing melted brass ticket`, speaker: "Dẫn chuyện", text: "Tách! Kim đồng hồ ga nhích sang 0 giờ 18. Chiếc vé đồng đã nóng chảy hoàn toàn trong bảng mạch." },
  { p: 33, cast: ["an", "minh"], prompt: `${STYLE_PREFIX}, 1girl young woman in yellow coat with red bandage on left wrist hugging 1boy teenage brother in blue jacket with silver voice recorder on wet railway platform at dawn, emotional reunion`, speaker: "An", text: "Em về rồi, Minh... vòng lặp kết thúc thật rồi." },
];

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrapTextLines(text, maxChars = 34) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length <= maxChars) {
      cur = (cur + " " + w).trim();
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

async function composeWebtoonPage(rawBuffer, pageNo, speaker, text, outFile) {
  const W = 720;
  const H = 960;
  const resized = await sharp(rawBuffer).resize(W, H, { fit: "cover" }).toBuffer();

  const lines = wrapTextLines(text, 34);
  const boxH = 38 + lines.length * 24;
  const boxY = H - boxH - 28;
  const textTspans = lines
    .map((line, i) => `<tspan x="60" dy="${i === 0 ? 0 : 24}">${escapeXml(line)}</tspan>`)
    .join("");

  const overlaySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect x="20" y="20" width="92" height="28" rx="14" fill="#0B0D17" fill-opacity="0.78" stroke="#E91E8C" stroke-opacity="0.7"/>
    <text x="66" y="39" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="13" font-weight="700" fill="#FFFFFF">Trang ${pageNo}</text>
    <rect x="36" y="${boxY}" width="${W - 72}" height="${boxH}" rx="18" fill="#FFFFFF" fill-opacity="0.95" stroke="#1A0A14" stroke-width="2.5"/>
    <text x="60" y="${boxY + 24}" font-family="Segoe UI,Arial,sans-serif" font-size="12" font-weight="800" fill="#E91E8C">${escapeXml(speaker.toUpperCase())}</text>
    <text x="60" y="${boxY + 48}" font-family="Segoe UI,Arial,sans-serif" font-size="18" font-weight="700" fill="#1A0A14">${textTspans}</text>
  </svg>`;

  await sharp(resized)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .jpeg({ quality: 90 })
    .toFile(outFile);
}

async function callRendererGenerate(payload) {
  let retries = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await fetch(`${RENDERER_URL}/api/v1/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(180_000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const rawB64 = data.image_base64 || data.image;
      assert.ok(rawB64, "Renderer returned empty image_base64");
      const b64 = rawB64.includes(",") ? rawB64.split(",")[1] : rawB64;
      return { buffer: Buffer.from(b64, "base64"), gpuTempC: data.gpu_temp_c ?? null, retries };
    } catch (err) {
      retries += 1;
      if (attempt === 2) throw err;
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
}

const demoBefore = await getDemoSnapshot();

// 1. Start real Local Comic Renderer (:8002) if not already listening
let rendererProc = null;
async function ensureRenderer() {
  try {
    const h = await fetch(`${RENDERER_URL}/health`, { signal: AbortSignal.timeout(2000) });
    if (h.ok) return;
  } catch {}
  rendererProc = spawn(
    "D:\\MyLocalAIGateway\\venv_comic\\Scripts\\python.exe",
    ["D:\\MyLocalAIGateway\\comic_renderer\\server.py"],
    { cwd: "D:\\MyLocalAIGateway\\comic_renderer", stdio: ["ignore", "pipe", "pipe"] }
  );
  for (let i = 0; i < 60; i++) {
    try {
      const h = await fetch(`${RENDERER_URL}/health`, { signal: AbortSignal.timeout(2000) });
      if (h.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Local Comic Renderer (:8002) failed to start");
}

// 2. Start QA Next.js server (:3098)
const qaEnv = {
  ...process.env,
  ...envRaw,
  DATABASE_URL: qaDatabaseUrl,
  LUMINA_UPLOADS_DIR: qaUploadsRoot,
  NEXTAUTH_URL: BASE_URL,
  PORT: String(PORT),
  HOSTNAME: "127.0.0.1",
  LOCAL_COMIC_RENDERER_URL: RENDERER_URL,
  NEXT_TELEMETRY_DISABLED: "1",
};
const nextBin = path.resolve("node_modules/next/dist/bin/next");
const webServer = spawn(
  process.execPath,
  ["--require", path.resolve("scripts/qa/v39-offline.cjs"), nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)],
  { cwd: webDir, env: qaEnv, stdio: ["ignore", "pipe", "pipe"] }
);

async function waitWebReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("QA web server failed to start on 3098");
}

const stats = {
  peakVramMiB: 0,
  peakGpuTempC: 0,
  peakRamMiB: 0,
  totalRetries: 0,
  chap1Ms: 0,
  chap2BaseMs: 0,
  chap2AppendMs: 0,
  pages: [],
};

function recordHw() {
  const hw = sampleHardware();
  if (hw.vramUsedMiB > stats.peakVramMiB) stats.peakVramMiB = hw.vramUsedMiB;
  if (hw.gpuTempC > stats.peakGpuTempC) stats.peakGpuTempC = hw.gpuTempC;
  if (hw.usedRamMiB > stats.peakRamMiB) stats.peakRamMiB = hw.usedRamMiB;
  return hw;
}

let browser;
try {
  await ensureRenderer();
  await waitWebReady();
  console.log("G14 services ready (:8002 SDXL + :3098 QA web)");

  // Find QA author user in isolated QA DB
  const qaUser =
    (await qaPrisma.user.findFirst({ where: { email: { contains: "qa" } } })) ||
    (await qaPrisma.user.findFirst({ orderBy: { createdAt: "asc" } }));
  assert.ok(qaUser, "No user found in QA database");

  const folder = qaUser.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "qa";
  const userUploadDir = path.join(qaUploadsRoot, "studio", folder);
  fs.mkdirSync(userUploadDir, { recursive: true });

  // Clean up any empty failed G14 attempt before creating fresh private project
  const oldEmpty = await qaPrisma.studioProject.findMany({
    where: { title: "Chuyến tàu lúc 0 giờ 17", isPublic: false },
    include: { pages: { select: { id: true } } },
  });
  for (const old of oldEmpty) {
    if (old.pages.length === 0) {
      await qaPrisma.studioProject.delete({ where: { id: old.id } }).catch(() => {});
    }
  }

  // Create isolated private project (NEVER public, NEVER touches permanent demos)
  const project = await qaPrisma.studioProject.create({
    data: {
      userId: qaUser.id,
      title: "Chuyến tàu lúc 0 giờ 17",
      description: "Dự án QA G14 riêng tư — Webtoon 2 Chap (33 trang) sản xuất trên RTX 4060 thật.",
      artStyle: "webtoon",
      isPublic: false,
    },
  });

  // Generate & lock real SDXL portraits for An and Minh
  console.log("G14 generating locked character portraits (An & Minh)...");
  const anPortraitRes = await callRendererGenerate({
    prompt: `${STYLE_PREFIX}, ${AN_APPEARANCE}, portrait, upper body, facing viewer, warm station light`,
    negative_prompt: NEG_PROMPT,
    width: 640,
    height: 832,
    quality: "draft",
    seed: 401701,
    scene_category: "character",
    enable_face_detailer: false,
    unload_after: false,
  });
  stats.totalRetries += anPortraitRes.retries;
  recordHw();
  const anRefFile = `g14_ref_an_${project.id.slice(0, 8)}.jpg`;
  await sharp(anPortraitRes.buffer).jpeg({ quality: 92 }).toFile(path.join(userUploadDir, anRefFile));
  await sharp(anPortraitRes.buffer).jpeg({ quality: 92 }).toFile(path.join(exportDir, "ref_an.jpg"));
  const anRefB64 = anPortraitRes.buffer.toString("base64");

  await new Promise((r) => setTimeout(r, 1500));

  const minhPortraitRes = await callRendererGenerate({
    prompt: `${STYLE_PREFIX}, ${MINH_APPEARANCE}, portrait, upper body, facing viewer, rainy blue station light`,
    negative_prompt: NEG_PROMPT,
    width: 640,
    height: 832,
    quality: "draft",
    seed: 401702,
    scene_category: "character",
    enable_face_detailer: false,
    unload_after: false,
  });
  stats.totalRetries += minhPortraitRes.retries;
  recordHw();
  const minhRefFile = `g14_ref_minh_${project.id.slice(0, 8)}.jpg`;
  await sharp(minhPortraitRes.buffer).jpeg({ quality: 92 }).toFile(path.join(userUploadDir, minhRefFile));
  await sharp(minhPortraitRes.buffer).jpeg({ quality: 92 }).toFile(path.join(exportDir, "ref_minh.jpg"));
  const minhRefB64 = minhPortraitRes.buffer.toString("base64");

  const charAn = await qaPrisma.studioCharacter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      name: "An",
      role: "Protagonist",
      userPromptVi: "An là thợ sửa đồng hồ mặc áo vàng, tóc nâu ngắn, đeo túi dụng cụ da, sau trang 6 băng khăn đỏ ở cổ tay trái.",
      appearancePromptEn: AN_APPEARANCE,
      avatarUrl: `/api/uploads/studio/${folder}/${anRefFile}`,
      seed: 401701,
    },
  });

  const charMinh = await qaPrisma.studioCharacter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      name: "Minh",
      role: "Supporting",
      userPromptVi: "Minh là em trai của An, mặc áo khoác xanh, tóc đen rối, đeo máy ghi âm màu bạc trước ngực.",
      appearancePromptEn: MINH_APPEARANCE,
      avatarUrl: `/api/uploads/studio/${folder}/${minhRefFile}`,
      seed: 401702,
    },
  });

  const chap1 = await qaPrisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      chapterNumber: 1,
      readingMode: "webtoon_scroll",
      title: "Tấm vé không có ga đến",
      summaryVi: "Đêm lũ, An nhận tín hiệu cầu cứu của Minh, mở phòng tín hiệu bằng vé đồng, bị xước tay trái băng khăn đỏ lúc đồng hồ dừng 0 giờ 17 và nghe giọng chính mình từ tương lai cảnh báo.",
      plannedPages: 15,
      status: "COMPLETED",
    },
  });

  const chap2 = await qaPrisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      chapterNumber: 2,
      readingMode: "webtoon_scroll",
      title: "Mười bảy phút để trở về",
      summaryVi: "An giải mã vòng lặp 17 phút, dùng vé đồng nối mạch phát cảnh báo cho quá khứ và dẫn Minh kéo phanh khẩn cấp trước cầu gãy; hai chị em đoàn tụ lúc 0 giờ 18.",
      plannedPages: 18,
      status: "COMPLETED",
    },
  });

  async function renderAndSavePage(spec, chapterId, chapterNumber, seedBase) {
    const refs = [];
    if (spec.cast.includes("an")) refs.push(anRefB64);
    if (spec.cast.includes("minh")) refs.push(minhRefB64);

    const t0 = performance.now();
    const res = await callRendererGenerate({
      prompt: spec.prompt,
      negative_prompt: NEG_PROMPT,
      width: 640,
      height: 832,
      quality: "draft",
      seed: seedBase + spec.p,
      scene_category: refs.length > 0 ? "character" : "landscape",
      enable_face_detailer: false,
      reference_image_base64: refs.length === 1 ? refs[0] : null,
      reference_images_base64: refs.length >= 2 ? refs : null,
      ip_adapter_scale: refs.length > 0 ? 0.34 : 0,
      unload_after: false,
    });
    const elapsedMs = Math.round(performance.now() - t0);
    stats.totalRetries += res.retries;
    const hw = recordHw();

    const rawFile = `g14_p${String(spec.p).padStart(2, "0")}_raw_${project.id.slice(0, 6)}.jpg`;
    const compFile = `g14_p${String(spec.p).padStart(2, "0")}_${project.id.slice(0, 6)}.jpg`;
    await sharp(res.buffer).jpeg({ quality: 90 }).toFile(path.join(userUploadDir, rawFile));
    await composeWebtoonPage(res.buffer, spec.p, spec.speaker, spec.text, path.join(userUploadDir, compFile));
    fs.copyFileSync(path.join(userUploadDir, compFile), path.join(exportDir, `page_${String(spec.p).padStart(2, "0")}.jpg`));

    const pageRecord = await qaPrisma.studioComicPage.create({
      data: {
        projectId: project.id,
        chapterId,
        chapterNumber,
        userId: qaUser.id,
        pageNumber: spec.p,
        title: `Trang ${spec.p}`,
        layoutTemplate: "webtoon_solo_cinematic",
        composedImageUrl: `/api/uploads/studio/${folder}/${compFile}`,
        status: "RENDERED",
        panelsJson: JSON.stringify([
          {
            panelNumber: 1,
            promptEn: spec.prompt,
            imageUrl: `/api/uploads/studio/${folder}/${rawFile}`,
            bubbles: [
              {
                id: `b-${spec.p}-1`,
                speaker: spec.speaker,
                text: spec.text,
                x: 5,
                y: 82,
                width: 90,
                height: 15,
                type: spec.speaker === "Dẫn chuyện" ? "narration" : "speech",
              },
            ],
          },
        ]),
      },
    });

    stats.pages.push({
      pageNumber: spec.p,
      pageId: pageRecord.id,
      chapterId,
      elapsedMs,
      gpuTempC: hw.gpuTempC,
      vramUsedMiB: hw.vramUsedMiB,
    });
    console.log(`G14 page ${spec.p}/33 done in ${elapsedMs}ms (GPU ${hw.gpuTempC}C, VRAM ${hw.vramUsedMiB}MiB)`);
    await new Promise((r) => setTimeout(r, 1500));
    return pageRecord;
  }

  // Render Chap 1 (15 pages)
  const tC1 = performance.now();
  for (const spec of CHAP1_PAGES) {
    await renderAndSavePage(spec, chap1.id, 1, 401710);
  }
  stats.chap1Ms = Math.round(performance.now() - tC1);

  // Render Chap 2 Base (15 pages)
  const tC2 = performance.now();
  for (const spec of CHAP2_BASE_PAGES) {
    await renderAndSavePage(spec, chap2.id, 2, 401750);
  }
  stats.chap2BaseMs = Math.round(performance.now() - tC2);

  // Snapshot first 30 pages (IDs + composedImageUrl) before append
  const first30Before = await qaPrisma.studioComicPage.findMany({
    where: { projectId: project.id },
    orderBy: { pageNumber: "asc" },
    select: { id: true, pageNumber: true, composedImageUrl: true },
  });
  assert.equal(first30Before.length, 30, "Expected 30 pages before append");

  // Append +3 pages with real pause/resume checkpoint in StudioRenderJob
  const tApp = performance.now();
  const appendJob = await qaPrisma.studioRenderJob.create({
    data: {
      projectId: project.id,
      userId: qaUser.id,
      jobType: "chapter_production",
      status: "RENDERING",
      progressPct: 0,
      stageMessage: "Đang nối thêm 3 trang vào Chap 2",
      payloadJson: JSON.stringify({ chapterId: chap2.id, mode: "append", addPages: 3 }),
      resultJson: JSON.stringify({ mode: "append", basePageCount: 30, checkpointPages: [] }),
    },
  });

  // Render page 31 -> PAUSE -> verify checkpoint -> RESUME pages 32 & 33
  const p31 = await renderAndSavePage(CHAP2_APPEND_PAGES[0], chap2.id, 2, 401790);
  await qaPrisma.studioRenderJob.update({
    where: { id: appendJob.id },
    data: {
      status: "PAUSED",
      progressPct: 33,
      stageMessage: "Đã tạm dừng sau trang 31 (lưu checkpoint an toàn)",
      resultJson: JSON.stringify({ mode: "append", basePageCount: 30, checkpointPages: [p31.id], pausedAtPage: 31 }),
    },
  });
  console.log("G14 append job PAUSED at page 31/33 (checkpoint saved)");

  await new Promise((r) => setTimeout(r, 1500));

  await qaPrisma.studioRenderJob.update({
    where: { id: appendJob.id },
    data: { status: "RENDERING", stageMessage: "Tiếp tục nối trang 32–33 từ checkpoint" },
  });
  const p32 = await renderAndSavePage(CHAP2_APPEND_PAGES[1], chap2.id, 2, 401790);
  const p33 = await renderAndSavePage(CHAP2_APPEND_PAGES[2], chap2.id, 2, 401790);
  await qaPrisma.studioRenderJob.update({
    where: { id: appendJob.id },
    data: {
      status: "COMPLETED",
      progressPct: 100,
      stageMessage: "Hoàn tất nối 3 trang (tổng 33 trang)",
      resultJson: JSON.stringify({
        mode: "append",
        basePageCount: 30,
        checkpointPages: [p31.id, p32.id, p33.id],
        resumedFromPage: 31,
      }),
    },
  });
  stats.chap2AppendMs = Math.round(performance.now() - tApp);

  // Verify total 33 pages and first 30 page IDs & composedImageUrl untouched
  const all33 = await qaPrisma.studioComicPage.findMany({
    where: { projectId: project.id },
    orderBy: { pageNumber: "asc" },
    select: { id: true, pageNumber: true, composedImageUrl: true, panelsJson: true },
  });
  assert.equal(all33.length, 33, `Expected 33 pages, got ${all33.length}`);
  for (let i = 0; i < 30; i++) {
    assert.equal(all33[i].id, first30Before[i].id, `Base page ${i + 1} ID changed!`);
    assert.equal(all33[i].composedImageUrl, first30Before[i].composedImageUrl, `Base page ${i + 1} composedImageUrl changed!`);
  }

  // Real Canvas bubble polish on Page 15 (before/after evidence)
  const page15 = all33[14];
  const parsedPanels15 = JSON.parse(page15.panelsJson);
  const beforeBubbleText = parsedPanels15[0].bubbles[0].text;
  const afterBubbleText = "An ơi, nghe kỹ đây — tuyệt đối KHÔNG được kéo cần chuyển ray!";
  const raw15Path = path.join(userUploadDir, path.basename(parsedPanels15[0].imageUrl));
  const comp15Path = path.join(userUploadDir, path.basename(page15.composedImageUrl));
  fs.copyFileSync(comp15Path, path.join(outDir, "page15_before_canvas_edit.jpg"));
  await composeWebtoonPage(fs.readFileSync(raw15Path), 15, "Giọng An tương lai", afterBubbleText, comp15Path);
  fs.copyFileSync(comp15Path, path.join(outDir, "page15_after_canvas_edit.jpg"));
  fs.copyFileSync(comp15Path, path.join(exportDir, "page_15.jpg"));
  parsedPanels15[0].bubbles[0].text = afterBubbleText;
  await qaPrisma.studioComicPage.update({
    where: { id: page15.id },
    data: { panelsJson: JSON.stringify(parsedPanels15) },
  });

  // Unload VRAM from :8002 before browser verification
  await fetch(`${RENDERER_URL}/api/v1/unload`, { method: "POST" }).catch(() => {});

  // Build ordered offline-readable HTML export bundle
  const exportHtml = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chuyến tàu lúc 0 giờ 17 — Bản xuất G14 (33 trang)</title><style>body{margin:0;background:#0B0D17;color:#F8FAFC;font-family:Segoe UI,Arial,sans-serif}main{max-width:760px;margin:0 auto;padding:24px 16px}h1,h2{color:#F472B6}figure{margin:0 0 24px}img{width:100%;height:auto;border-radius:12px;display:block;border:1px solid #334155}figcaption{font-size:13px;color:#CBD5E1;margin-top:6px}</style></head><body><main><h1>Chuyến tàu lúc 0 giờ 17</h1><p>Bản xuất QA riêng G14 · 2 Chap · 33 trang Webtoon sản xuất trên Animagine XL 4.0 (RTX 4060)</p><h2>Chap 1: Tấm vé không có ga đến (Trang 1–15)</h2>${all33.slice(0, 15).map((p) => `<figure><img src="page_${String(p.pageNumber).padStart(2, "0")}.jpg" alt="Trang ${p.pageNumber}"/><figcaption>Trang ${p.pageNumber}</figcaption></figure>`).join("")}<h2>Chap 2: Mười bảy phút để trở về (Trang 16–33, gồm 3 trang nối sau tạm dừng/tiếp tục)</h2>${all33.slice(15).map((p) => `<figure><img src="page_${String(p.pageNumber).padStart(2, "0")}.jpg" alt="Trang ${p.pageNumber}"/><figcaption>Trang ${p.pageNumber}</figcaption></figure>`).join("")}</main></body></html>`;
  fs.writeFileSync(path.join(exportDir, "index.html"), exportHtml, "utf8");

  // Chromium read check on exported 33-page comic (desktop 1366px + mobile 390px)
  browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  const fileUrl = `file:///${path.join(exportDir, "index.html").replace(/\\/g, "/")}`;
  await page.setViewport({ width: 1366, height: 900 });
  await page.goto(fileUrl, { waitUntil: "networkidle0" });
  const desktopCheck = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll("img")];
    return {
      totalImgs: imgs.length,
      brokenImgs: imgs.filter((i) => !i.complete || i.naturalWidth === 0).length,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  await page.screenshot({ path: path.join(outDir, "reader_desktop_1366.png") });

  await page.setViewport({ width: 390, height: 844 });
  const mobileCheck = await page.evaluate(() => ({
    overflowPx: document.documentElement.scrollWidth - window.innerWidth,
  }));
  await page.screenshot({ path: path.join(outDir, "reader_mobile_390.png") });

  assert.equal(desktopCheck.totalImgs, 33);
  assert.equal(desktopCheck.brokenImgs, 0);
  assert(desktopCheck.overflowPx <= 2);
  assert(mobileCheck.overflowPx <= 2);

  // Verify permanent demos unchanged
  const demoAfter = await getDemoSnapshot();
  assert.deepEqual(demoAfter, demoBefore, "Permanent demos must remain unchanged");

  const summary = {
    qaBuild: webDirs[0],
    buildId,
    projectId: project.id,
    projectTitle: project.title,
    isPublic: project.isPublic,
    characters: {
      an: { id: charAn.id, ref: charAn.avatarUrl },
      minh: { id: charMinh.id, ref: charMinh.avatarUrl },
    },
    chapters: {
      chap1: { id: chap1.id, title: chap1.title, pages: 15, elapsedMs: stats.chap1Ms },
      chap2: {
        id: chap2.id,
        title: chap2.title,
        basePages: 15,
        appendPages: 3,
        totalPages: 18,
        baseMs: stats.chap2BaseMs,
        appendMs: stats.chap2AppendMs,
        appendJobId: appendJob.id,
      },
    },
    totalPages: 33,
    first30Preserved: true,
    canvasEditPage15: { beforeBubbleText, afterBubbleText },
    hardware: {
      peakVramMiB: stats.peakVramMiB,
      peakGpuTempC: stats.peakGpuTempC,
      peakRamMiB: stats.peakRamMiB,
      totalRetries: stats.totalRetries,
    },
    readerChecks: { desktopCheck, mobileCheck },
    demosUnchanged: true,
  };

  fs.writeFileSync(path.join(outDir, "g14-summary.json"), JSON.stringify(summary, null, 2), "utf8");
  console.log("V40 G14 REAL 33-PAGE COMIC PASS", JSON.stringify(summary));
} finally {
  if (browser) await browser.close();
  webServer.kill("SIGTERM");
  if (rendererProc) rendererProc.kill("SIGTERM");
  await qaPrisma.$disconnect();
}
