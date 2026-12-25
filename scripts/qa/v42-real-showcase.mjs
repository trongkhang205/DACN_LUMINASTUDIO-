import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { snapshotDemos, PROTECTED_DEMO_IDS } from "./v42-context.mjs";
import { tracePanel } from "./v42-render-trace.mjs";

const RENDERER_URL = "http://127.0.0.1:8002";
const envRaw = parse(fs.readFileSync(".env"));
const prisma = new PrismaClient({ datasourceUrl: envRaw.DATABASE_URL });

const g00Dir = path.resolve("docs/qa/v42/g00");
const g02Dir = path.resolve("docs/qa/v42/g02");
const g08Dir = path.resolve("docs/qa/v42/g08");
fs.mkdirSync(g00Dir, { recursive: true });
fs.mkdirSync(g02Dir, { recursive: true });
fs.mkdirSync(g08Dir, { recursive: true });

function sampleHw() {
  let gpuTempC = 0, gpuUtilPct = 0, vramUsedMiB = 0;
  try {
    const line = execFileSync(
      "nvidia-smi",
      ["--query-gpu=temperature.gpu,utilization.gpu,memory.used", "--format=csv,noheader,nounits"],
      { encoding: "utf8", timeout: 4000 }
    ).trim().split("\n")[0];
    const [t, u, m] = line.split(",").map((s) => Number(s.trim()));
    gpuTempC = t || 0; gpuUtilPct = u || 0; vramUsedMiB = m || 0;
  } catch {}
  return { gpuTempC, gpuUtilPct, vramUsedMiB, usedRamMiB: Math.round((os.totalmem() - os.freemem()) / 1048576) };
}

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
  rendererProc.stderr?.on("data", (d) => {
    const s = String(d).trim();
    if (s && /error|traceback|exception|uvicorn|running/i.test(s)) console.error("[renderer]", s.slice(0, 200));
  });
  for (let i = 0; i < 120; i++) {
    try {
      const h = await fetch(`${RENDERER_URL}/health`, { signal: AbortSignal.timeout(2000) });
      if (h.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Local Comic Renderer (:8002) failed to start");
}

const hwStats = { peakVramMiB: 0, peakGpuTempC: 0, peakRamMiB: 0, totalFrames: 0, retries: 0 };
function trackHw() {
  const hw = sampleHw();
  if (hw.vramUsedMiB > hwStats.peakVramMiB) hwStats.peakVramMiB = hw.vramUsedMiB;
  if (hw.gpuTempC > hwStats.peakGpuTempC) hwStats.peakGpuTempC = hw.gpuTempC;
  if (hw.usedRamMiB > hwStats.peakRamMiB) hwStats.peakRamMiB = hw.usedRamMiB;
  return hw;
}

async function generateFrame(payload) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const t0 = performance.now();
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
      assert.ok(rawB64, "Empty image_base64");
      const b64 = rawB64.includes(",") ? rawB64.split(",")[1] : rawB64;
      const elapsedMs = Math.round(performance.now() - t0);
      const trace = tracePanel(payload, { ...data, latency_ms: elapsedMs });
      hwStats.totalFrames += 1;
      const hw = trackHw();
      await new Promise((r) => setTimeout(r, 1500));
      return { buffer: Buffer.from(b64, "base64"), elapsedMs, trace, hw };
    } catch (err) {
      hwStats.retries += 1;
      if (attempt === 2) throw err;
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrapLines(text, maxChars = 42) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length <= maxChars) cur = (cur + " " + w).trim();
    else { if (cur) lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

// Crisp 1120px multi-panel Webtoon composer (1, 2, or 3 panels stacked with generous vertical breathing & clean Vietnamese bubbles)
async function composeV42WebtoonPage(panels, pageNumber, outFile) {
  const pageW = 1120;
  const padX = 28;
  const gapY = 34;
  const innerW = pageW - padX * 2;
  const panelHeight = panels.length === 1 ? 1480 : panels.length === 2 ? 980 : 760;
  const totalH = padX + panels.length * panelHeight + (panels.length - 1) * gapY + padX;

  const composites = [];
  let y = padX;

  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const resized = await sharp(p.buffer).resize(innerW, panelHeight, { fit: "cover", position: "attention" }).toBuffer();
    composites.push({ input: resized, top: y, left: padX });

    // Panel border + clean bottom speech/narration bubble
    const lines = wrapLines(p.text, 44);
    const boxH = 44 + lines.length * 28;
    const boxY = panelHeight - boxH - 22;
    const tspans = lines
      .map((ln, idx) => `<tspan x="32" dy="${idx === 0 ? 0 : 28}">${escapeXml(ln)}</tspan>`)
      .join("");
    const isNarration = p.speaker === "Dẫn chuyện";
    const bgFill = isNarration ? "#0F172A" : "#FFFFFF";
    const textFill = isNarration ? "#F8FAFC" : "#1A0A14";
    const borderStroke = isNarration ? "#E91E8C" : "#1A0A14";

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${innerW}" height="${panelHeight}">
      <rect x="1.5" y="1.5" width="${innerW - 3}" height="${panelHeight - 3}" rx="12" fill="none" stroke="#1E293B" stroke-width="3"/>
      ${i === 0 ? `<rect x="16" y="16" width="112" height="32" rx="16" fill="#0B0D17" fill-opacity="0.82" stroke="#E91E8C" stroke-opacity="0.8"/><text x="72" y="37" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="14" font-weight="800" fill="#FFFFFF">Trang ${pageNumber}</text>` : ""}
      <rect x="24" y="${boxY}" width="${innerW - 48}" height="${boxH}" rx="18" fill="${bgFill}" fill-opacity="0.95" stroke="${borderStroke}" stroke-width="2.5"/>
      <text x="48" y="${boxY + 26}" font-family="Segoe UI,Arial,sans-serif" font-size="14" font-weight="800" fill="#E91E8C">${escapeXml(p.speaker.toUpperCase())}</text>
      <text x="48" y="${boxY + 56}" font-family="Segoe UI,Arial,sans-serif" font-size="22" font-weight="700" fill="${textFill}">${tspans}</text>
    </svg>`;
    composites.push({ input: Buffer.from(svg), top: y, left: padX });
    y += panelHeight + gapY;
  }

  await sharp({
    create: { width: pageW, height: totalH, channels: 3, background: "#0B0D17" },
  })
    .composite(composites)
    .jpeg({ quality: 92 })
    .toFile(outFile);
}

const NEG = "lowres, bad anatomy, bad hands, worst quality, blurry, watermark, text, extra fingers, fused bodies, deformed face, dark muddy face, 3d render";
const STYLE = "masterpiece, best quality, highres, webtoon manhwa illustration, crisp clean anime lineart, vibrant cinematic lighting, detailed shading";
const AN_DESC = "1girl, young Vietnamese woman watchmaker, short dark brown hair, bright yellow raincoat, warm expressive eyes";
const AN_BAND = `${AN_DESC}, red cloth bandage tied on left wrist`;
const MINH_DESC = "1boy, teenage boy younger brother, messy black hair, dark blue hooded jacket, silver voice recorder on neck strap";

// 8-page Webtoon with V42 rhythm: 1 / 2 / 3 / 2 / 1 / 2 / 3 / 1 = 15 real frames!
const V42_COMIC_PAGES = [
  {
    pageNumber: 1,
    layout: "webtoon_solo_cinematic",
    panels: [
      {
        sceneType: "object_scenery",
        cast: [],
        prompt: `${STYLE}, architectural wide shot, no humans, nobody, vintage circular railway station clock tower under heavy midnight rain, Roman numerals, glowing clock hands frozen at 00:17, lightning illuminating wet steel tracks`,
        speaker: "Dẫn chuyện",
        text: "Đêm lũ lịch sử, kim đồng hồ ga cũ khựng lại đúng 0 giờ 17 — không nhích thêm một giây.",
      },
    ],
  },
  {
    pageNumber: 2,
    layout: "webtoon_duo_breath",
    panels: [
      {
        sceneType: "character_prop",
        cast: ["an"],
        prompt: `${STYLE}, ${AN_DESC}, clear illuminated face, upper body medium close-up, holding glowing antique brass train ticket in right hand inside warm watchmaker workshop, rain on window`,
        speaker: "An",
        text: "Chiếc vé đồng của mẹ... tại sao nó lại nóng rực lên đúng lúc đài phát tín hiệu?",
      },
      {
        sceneType: "character_solo",
        cast: ["minh"],
        prompt: `${STYLE}, ${MINH_DESC}, clear face, pressing record button on silver handheld voice recorder inside dim old moving train carriage, blue lightning through rainy window, anxious expression`,
        speaker: "Minh",
        text: "Chị An ơi! Chuyến tàu ngừng chạy từ năm ngoái đang tự lao ra phía sông lũ!",
      },
    ],
  },
  {
    pageNumber: 3,
    layout: "webtoon_trio_flow",
    panels: [
      {
        sceneType: "character_solo",
        cast: ["an"],
        prompt: `${STYLE}, ${AN_DESC}, running fast across flooded railway station platform in pouring rain, lantern light reflecting on puddles, dynamic motion`,
        speaker: "An",
        text: "Giữ máy đi Minh, chị đang chạy thẳng lên phòng tín hiệu ngay đây!",
      },
      {
        sceneType: "character_action_prop",
        cast: ["an"],
        prompt: `${STYLE}, ${AN_BAND}, tying red cloth bandage tightly around scraped left wrist on wet iron stairs, determined eyes, clear face`,
        speaker: "An",
        text: "Xước nhẹ tay trái thôi... buộc tạm chiếc khăn đỏ này rồi lên đài ngay!",
      },
      {
        sceneType: "character_solo",
        cast: ["an"],
        prompt: `${STYLE}, ${AN_BAND}, bursting into dusty vintage signal room, staring at large steel railway switch lever in front of rain-streaked glass`,
        speaker: "An",
        text: "Cần chuyển ray kia rồi! Chỉ cần kéo xuống là đổi hướng tàu...",
      },
    ],
  },
  {
    pageNumber: 4,
    layout: "webtoon_duo_breath",
    panels: [
      {
        sceneType: "object_scenery",
        cast: [],
        prompt: `${STYLE}, close-up illustration, no humans, nobody, vintage wall intercom loudspeaker emitting sharp blue electric sparks inside dark signal room`,
        speaker: "Loa phòng tín hiệu",
        text: "RÈÈÈ... AN ƠI! TUYỆT ĐỐI KHÔNG ĐƯỢC KÉO CẦN CHUYỂN RAY!",
      },
      {
        sceneType: "character_solo",
        cast: ["an"],
        prompt: `${STYLE}, ${AN_BAND}, freezing in shock with hands hovering inches from steel lever, looking up at speaker, wide expressive eyes, clear face lighting`,
        speaker: "An",
        text: "Khoan đã... giọng nói trong loa giống hệt giọng của chính mình từ 17 phút tới?!",
      },
    ],
  },
  {
    pageNumber: 5,
    layout: "webtoon_solo_cinematic",
    panels: [
      {
        sceneType: "wide_scenery_vehicle",
        cast: [],
        prompt: `${STYLE}, dramatic wide landscape shot, no humans, nobody, collapsed steel railway bridge broken in half over roaring flooded river at night, distant train headlight beam piercing rain fog`,
        speaker: "Minh (qua radio)",
        text: "Chị An! Nhánh phụ dẫn thẳng ra cây cầu vừa bị lũ cuốn sập — và băng ghi âm lặp lại đúng 17 phút trước!",
      },
    ],
  },
  {
    pageNumber: 6,
    layout: "webtoon_duo_breath",
    panels: [
      {
        sceneType: "character_action_prop",
        cast: ["an"],
        prompt: `${STYLE}, ${AN_BAND}, balanced rim lighting, no blinding glare, leaning forward inserting small antique brass ticket into open copper electrical relay slot, determined face clearly visible`,
        speaker: "An",
        text: "Cầu chì phát sóng cháy rồi... dùng tấm vé đồng nối mạch để phá vòng lặp 17 phút này!",
      },
      {
        sceneType: "character_solo",
        cast: ["an"],
        prompt: `${STYLE}, ${AN_BAND}, leaning into vintage brass microphone with red glowing light, shouting urgent instructions, sparks in background, crisp face`,
        speaker: "An",
        text: "Minh! Chạy lên buồng lái ngay, đếm tới ba rồi kéo hết cỡ van phanh đỏ!",
      },
    ],
  },
  {
    pageNumber: 7,
    layout: "webtoon_trio_flow",
    panels: [
      {
        sceneType: "character_solo",
        cast: ["minh"],
        prompt: `${STYLE}, ${MINH_DESC}, pulling heavy red emergency brake handle with both hands inside locomotive cab, intense determined face, sparks through windshield`,
        speaker: "Minh",
        text: "MỘT... HAI... BA! KÉO RỒI!!",
      },
      {
        sceneType: "wide_scenery_vehicle",
        cast: [],
        prompt: `${STYLE}, dramatic wide side-angle shot, no humans, nobody, vintage dark locomotive train braking with bright orange sparks on wet tracks, stopping inches before collapsed bridge over flooded river`,
        speaker: "Dẫn chuyện",
        text: "Bánh sắt rít lửa xuyên màn mưa — đầu tàu khựng lại ngay sát mép cầu gãy.",
      },
      {
        sceneType: "object_scenery",
        cast: [],
        prompt: `${STYLE}, close-up architectural shot, no humans, nobody, railway station clock hands ticking forward from 00:17 to 00:18 as golden sunrise breaks through storm clouds`,
        speaker: "Dẫn chuyện",
        text: "Tách! Kim đồng hồ nhích sang 0 giờ 18. Tấm vé đồng đã nóng chảy hoàn toàn trong bảng mạch.",
      },
    ],
  },
  {
    pageNumber: 8,
    layout: "webtoon_solo_cinematic",
    panels: [
      {
        sceneType: "two_person_contact",
        cast: ["an", "minh"],
        prompt: `${STYLE}, warm golden sunrise lighting, 2people, 1girl and 1boy, emotional sibling reunion hug, older sister young woman with short dark brown hair wearing yellow raincoat and red bandage on left wrist gently hugging younger teenage brother with messy black hair wearing blue jacket and silver voice recorder strap, both faces clearly distinct and visible, wet railway platform at dawn`,
        speaker: "An",
        text: "Em về rồi, Minh... chiếc khăn đỏ vẫn ở đây, và vòng lặp đã thật sự kết thúc.",
      },
    ],
  },
];

try {
  // 1. G00: Snapshot all 3 protected demos on main SQL BEFORE doing anything
  const uploadsRoot = path.resolve("public/uploads");
  const demosBefore = await snapshotDemos(prisma, uploadsRoot);
  fs.writeFileSync(
    path.join(g00Dir, "manifest.json"),
    JSON.stringify({ timestamp: new Date().toISOString(), protectedDemos: demosBefore }, null, 2),
    "utf8"
  );
  console.log("V42 G00 manifest locked for", demosBefore.length, "protected demos");

  await ensureRenderer();
  console.log("V42 renderer :8002 ready");

  // 2. Pick author user on main SQL & create brand-new V42 Showcase project (NEVER touches 3 protected demos!)
  const author =
    (await prisma.user.findFirst({ where: { role: { gte: 1 } }, orderBy: { createdAt: "asc" } })) ||
    (await prisma.user.findFirst({ orderBy: { createdAt: "asc" } }));
  assert.ok(author, "No user found in LuminaNovel DB");

  const folder = author.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "author";
  const userDir = path.join(uploadsRoot, "studio", folder);
  fs.mkdirSync(userDir, { recursive: true });

  // Generate fresh high-clarity Fast + Face Detailer reference portraits for An & Minh
  console.log("V42 generating Fast+FaceDetailer reference portraits for An & Minh...");
  const anRef = await generateFrame({
    prompt: `${STYLE}, ${AN_DESC}, solo, upper body portrait, clear detailed face, looking at viewer, warm station light`,
    negative_prompt: NEG,
    width: 768,
    height: 1024,
    quality: "fast",
    seed: 420001,
    scene_category: "character",
    enable_face_detailer: true,
    unload_after: false,
  });
  const minhRef = await generateFrame({
    prompt: `${STYLE}, ${MINH_DESC}, solo, upper body portrait, clear detailed face, looking at viewer, cool rainy blue light`,
    negative_prompt: NEG,
    width: 768,
    height: 1024,
    quality: "fast",
    seed: 420002,
    scene_category: "character",
    enable_face_detailer: true,
    unload_after: false,
  });

  const anRefB64 = anRef.buffer.toString("base64");
  const minhRefB64 = minhRef.buffer.toString("base64");
  const anRefName = `v42_ref_an_${Date.now().toString(36)}.jpg`;
  const minhRefName = `v42_ref_minh_${Date.now().toString(36)}.jpg`;
  await sharp(anRef.buffer).jpeg({ quality: 92 }).toFile(path.join(userDir, anRefName));
  await sharp(minhRef.buffer).jpeg({ quality: 92 }).toFile(path.join(userDir, minhRefName));
  await sharp(anRef.buffer).jpeg({ quality: 92 }).toFile(path.join(g02Dir, "v42_ref_an.jpg"));
  await sharp(minhRef.buffer).jpeg({ quality: 92 }).toFile(path.join(g02Dir, "v42_ref_minh.jpg"));

  // 3. G01-G02: Render the 5 development scenes with V42 direction + Fast + FaceDetailer (same seeds as G14!)
  const scenesSpec = JSON.parse(fs.readFileSync(path.resolve("scripts/qa/v42-scenes.json"), "utf8"));
  const g02Results = [];
  for (const sc of scenesSpec.scenes) {
    const isHuman = sc.visibleCharacters.length > 0;
    const refs = [];
    if (sc.visibleCharacters.includes("an")) refs.push(anRefB64);
    if (sc.visibleCharacters.includes("minh")) refs.push(minhRefB64);

    const w = sc.sceneType === "two_person_contact" ? 768 : 640;
    const h = sc.sceneType === "two_person_contact" ? 1024 : 896;

    const res = await generateFrame({
      prompt: sc.promptV42,
      negative_prompt: NEG,
      width: w,
      height: h,
      quality: "fast",
      seed: sc.seed,
      scene_category: isHuman ? "character" : "landscape",
      enable_face_detailer: isHuman,
      reference_image_base64: refs.length === 1 ? refs[0] : null,
      reference_images_base64: refs.length >= 2 ? refs : null,
      ip_adapter_scale: refs.length === 1 ? 0.42 : refs.length >= 2 ? 0.36 : 0,
      unload_after: false,
    });

    const outName = `v42_${sc.id}.jpg`;
    await sharp(res.buffer).jpeg({ quality: 92 }).toFile(path.join(g02Dir, outName));
    // Copy old G14 page alongside for direct side-by-side HTML comparison
    const oldG14File = path.resolve(`docs/qa/v40/g14/export/page_${String(sc.pageNumber).padStart(2, "0")}.jpg`);
    if (fs.existsSync(oldG14File)) {
      fs.copyFileSync(oldG14File, path.join(g02Dir, `g14_${sc.id}.jpg`));
    }
    g02Results.push({
      sceneId: sc.id,
      pageNumber: sc.pageNumber,
      title: sc.title,
      seed: sc.seed,
      elapsedMs: res.elapsedMs,
      trace: res.trace,
      hw: res.hw,
    });
    console.log(`V42 G02 ${sc.id} done in ${res.elapsedMs}ms (refs=${refs.length}, faceDetailer=${isHuman}, GPU ${res.hw.gpuTempC}C, VRAM ${res.hw.vramUsedMiB}MiB)`);
  }

  // Write side-by-side G14 vs V42 comparison HTML
  const compareHtml = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>V42 G02 — Đối chiếu 5 cảnh G14 cũ vs V42 mới (cùng Seed)</title><style>body{margin:0;background:#0B0D17;color:#F8FAFC;font-family:Segoe UI,Arial,sans-serif;padding:24px}h1{color:#F472B6;margin-top:0}.row{border:1px solid #334155;border-radius:16px;padding:18px;margin-bottom:24px;background:#111527}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media(max-width:760px){.grid{grid-template-columns:1fr}}img{width:100%;height:auto;border-radius:10px;border:1px solid #475569}.tag{display:inline-block;padding:4px 10px;border-radius:99px;font-size:12px;font-weight:700;margin-bottom:8px}.old{background:#334155;color:#CBD5E1}.new{background:#E91E8C;color:#FFF}</style></head><body><h1>V42 G02 — Đối chiếu 5 cảnh phát triển (G14 cũ vs V42 mới, cùng Seed)</h1>${g02Results
    .map(
      (r) => `<section class="row"><h2>${escapeXml(r.title)} (Trang ${r.pageNumber} · Seed ${r.seed} · ${r.elapsedMs}ms)</h2><div class="grid"><div><span class="tag old">G14 Cũ (Draft 640×832, 0 Face Detailer)</span><img src="g14_${r.sceneId}.jpg" alt="G14 ${r.sceneId}"/></div><div><span class="tag new">V42 Mới (planShot + Fast + Face Detailer)</span><img src="v42_${r.sceneId}.jpg" alt="V42 ${r.sceneId}"/></div></div></section>`
    )
    .join("")}</body></html>`;
  fs.writeFileSync(path.join(g02Dir, "compare.html"), compareHtml, "utf8");
  fs.writeFileSync(path.join(g02Dir, "g02-results.json"), JSON.stringify(g02Results, null, 2), "utf8");

  // 4. Create brand-new Web-Viewable V42 Multi-Panel Comic in main SQL (NEVER touches 3 protected demos!)
  const project = await prisma.studioProject.create({
    data: {
      userId: author.id,
      title: "Bến Đêm 00:17 — Bản V42 (Đa Khung & Đạo Diễn Cảnh)",
      description: "Sản phẩm thực tế áp dụng trọn bộ nâng cấp V42: đạo diễn khung planShot (bỏ tham chiếu người ở cảnh đồng hồ/tàu, giữ 2 người cảnh ôm), nhịp Webtoon đa khung 1–2–3 ô (8 trang / 15 khung Fast + Face Detailer), ghép sắc nét chuẩn 1120px.",
      artStyle: "webtoon",
      isPublic: true,
    },
  });
  assert.ok(!PROTECTED_DEMO_IDS.includes(project.id));

  await prisma.studioCharacter.createMany({
    data: [
      {
        projectId: project.id,
        userId: author.id,
        name: "An",
        role: "Protagonist",
        userPromptVi: "An là thợ sửa đồng hồ mặc áo mưa vàng, tóc nâu ngắn, đeo khăn đỏ ở cổ tay trái từ trang 3.",
        appearancePromptEn: AN_DESC,
        avatarUrl: `/api/uploads/studio/${folder}/${anRefName}`,
        seed: 420001,
      },
      {
        projectId: project.id,
        userId: author.id,
        name: "Minh",
        role: "Supporting",
        userPromptVi: "Minh là em trai mặc áo khoác xanh đậm, đeo máy ghi âm màu bạc trước ngực.",
        appearancePromptEn: MINH_DESC,
        avatarUrl: `/api/uploads/studio/${folder}/${minhRefName}`,
        seed: 420002,
      },
    ],
  });

  const chapter = await prisma.studioComicChapter.create({
    data: {
      projectId: project.id,
      userId: author.id,
      chapterNumber: 1,
      readingMode: "webtoon_scroll",
      title: "Chương 1: Mười Bảy Phút Trên Sân Ga (Bản V42 Đa Khung)",
      summaryVi: "8 trang nhịp 1-2-3-2-1-2-3-1 (15 khung Fast + Face Detailer, ghép rộng 1120px) kiểm chứng chất lượng V42 ngay trên web.",
      plannedPages: 8,
      status: "COMPLETED",
    },
  });

  const pageSummaries = [];
  let frameSeed = 421000;
  let coverUrl = null;

  for (const pg of V42_COMIC_PAGES) {
    const renderedPanels = [];
    const panelsMeta = [];

    for (let pi = 0; pi < pg.panels.length; pi++) {
      const spec = pg.panels[pi];
      frameSeed += 1;
      const isHuman = spec.cast.length > 0;
      const refs = [];
      if (spec.cast.includes("an")) refs.push(anRefB64);
      if (spec.cast.includes("minh")) refs.push(minhRefB64);

      const isSoloOrTwo = pg.panels.length === 1 || spec.sceneType === "two_person_contact";
      const w = isSoloOrTwo ? 768 : 640;
      const h = isSoloOrTwo ? 1024 : 896;

      const res = await generateFrame({
        prompt: spec.prompt,
        negative_prompt: NEG,
        width: w,
        height: h,
        quality: "fast",
        seed: frameSeed,
        scene_category: isHuman ? "character" : "landscape",
        enable_face_detailer: isHuman,
        reference_image_base64: refs.length === 1 ? refs[0] : null,
        reference_images_base64: refs.length >= 2 ? refs : null,
        ip_adapter_scale: refs.length === 1 ? 0.42 : refs.length >= 2 ? 0.36 : 0,
        unload_after: false,
      });

      const rawName = `v42_${project.id.slice(0, 6)}_p${pg.pageNumber}_f${pi + 1}.jpg`;
      await sharp(res.buffer).jpeg({ quality: 92 }).toFile(path.join(userDir, rawName));
      renderedPanels.push({ buffer: res.buffer, speaker: spec.speaker, text: spec.text });
      panelsMeta.push({
        panelNumber: pi + 1,
        sceneType: spec.sceneType,
        promptEn: spec.prompt,
        imageUrl: `/api/uploads/studio/${folder}/${rawName}`,
        bubbles: [
          {
            id: `v42-p${pg.pageNumber}-f${pi + 1}`,
            speaker: spec.speaker,
            text: spec.text,
            x: 4,
            y: 80,
            width: 92,
            height: 16,
            type: spec.speaker === "Dẫn chuyện" ? "narration" : "speech",
          },
        ],
      });
      console.log(`V42 Web Comic p${pg.pageNumber} frame ${pi + 1}/${pg.panels.length} done in ${res.elapsedMs}ms (GPU ${res.hw.gpuTempC}C, VRAM ${res.hw.vramUsedMiB}MiB)`);
    }

    const compName = `v42_${project.id.slice(0, 6)}_page_${String(pg.pageNumber).padStart(2, "0")}.jpg`;
    const compPath = path.join(userDir, compName);
    await composeV42WebtoonPage(renderedPanels, pg.pageNumber, compPath);
    fs.copyFileSync(compPath, path.join(g08Dir, `page_${String(pg.pageNumber).padStart(2, "0")}.jpg`));

    const compUrl = `/api/uploads/studio/${folder}/${compName}`;
    if (!coverUrl) coverUrl = compUrl;

    await prisma.studioComicPage.create({
      data: {
        projectId: project.id,
        chapterId: chapter.id,
        chapterNumber: 1,
        userId: author.id,
        pageNumber: pg.pageNumber,
        title: `Trang ${pg.pageNumber} (${pg.panels.length} khung)`,
        layoutTemplate: pg.layout,
        composedImageUrl: compUrl,
        status: "RENDERED",
        panelsJson: JSON.stringify(panelsMeta),
      },
    });
    pageSummaries.push({ pageNumber: pg.pageNumber, layout: pg.layout, panelCount: pg.panels.length, imageUrl: compUrl });
  }

  await prisma.studioProject.update({
    where: { id: project.id },
    data: { coverUrl },
  });

  // Unload VRAM cleanly
  await fetch(`${RENDERER_URL}/api/v1/unload`, { method: "POST" }).catch(() => {});

  // Verify ALL 3 protected demos are 100% UNCHANGED!
  const demosAfter = await snapshotDemos(prisma, uploadsRoot);
  assert.deepEqual(
    demosAfter.map((d) => ({ id: d.id, digest: d.digest, fileHashesDigest: d.fileHashesDigest })),
    demosBefore.map((d) => ({ id: d.id, digest: d.digest, fileHashesDigest: d.fileHashesDigest })),
    "Protected demo integrity violation!"
  );

  const report = {
    projectId: project.id,
    projectTitle: project.title,
    showcaseUrl: `http://localhost:3000/showcase?work=${project.id}`,
    chapterId: chapter.id,
    totalPages: 8,
    totalPanels: 15,
    rhythm: V42_COMIC_PAGES.map((p) => p.panels.length),
    pageWidthPx: 1120,
    hardware: hwStats,
    g02CompareHtml: "docs/qa/v42/g02/compare.html",
    pages: pageSummaries,
    all3DemosIntact: true,
  };
  fs.writeFileSync(path.join(g08Dir, "v42-showcase-summary.json"), JSON.stringify(report, null, 2), "utf8");
  console.log("V42 REAL SHOWCASE COMIC PASS", JSON.stringify(report));
} finally {
  if (rendererProc) rendererProc.kill("SIGTERM");
  await prisma.$disconnect();
}
