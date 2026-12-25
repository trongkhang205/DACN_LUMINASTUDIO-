import fs from "node:fs";
import path from "node:path";
import { execSync, spawn } from "node:child_process";
import crypto from "node:crypto";

const ROOT = process.cwd();
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_123000_a431b001e9";
const OUT_DIR = path.join(ROOT, "docs", "qa", "v43_1", RUN_ID, "R06");
const CHECKPOINT_PATH = path.join(OUT_DIR, "checkpoint.json");
const OLLAMA_URL = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const MODEL = process.env.V43_1_OLLAMA_MODEL || "lumina-story:4b";

fs.mkdirSync(OUT_DIR, { recursive: true });

// Approved glossary for the 10-chapter consecutive QA novella (original QA fiction, 0 copyrighted text)
const GLOSSARY = [
  { sourceTerm: "林安", targetTerm: "Lâm An", pronounRule: "xưng chị với Trần Minh" },
  { sourceTerm: "陈明", targetTerm: "Trần Minh", pronounRule: "gọi Lâm An là chị An, xưng em" },
  { sourceTerm: "四号站台", targetTerm: "Sân ga số 4", pronounRule: null },
  { sourceTerm: "青铜车票", targetTerm: "chiếc vé đồng", pronounRule: null },
  { sourceTerm: "守夜局", targetTerm: "Cục Canh Đêm", pronounRule: null },
  { sourceTerm: "雾江", targetTerm: "Sông Sương", pronounRule: null },
];

const TEN_CHAPTERS = [
  {
    chapterNumber: 1,
    title: "第一章：00:17的四号站台",
    text: `午夜00:17，细雨落在四号站台的青石板上。林安紧握着手里的青铜车票，并没有退后半步。\n“姐，别靠近铁轨！”陈明举着对讲机大喊，“守夜局的封锁线还没解除，这趟车去年就停运了。”`,
    expectedTerms: ["Sân ga số 4", "Lâm An", "chiếc vé đồng", "Trần Minh", "Cục Canh Đêm", "00:17"],
    pronounCheck: { mustContainAny: ["chị", "Chị"], mustNotDropNegation: ["không", "chưa", "đừng"] },
  },
  {
    chapterNumber: 2,
    title: "第二章：停摆的铜钟",
    text: `四号站台的铜钟停在00:17，整整三年没有走动。林安抬头看着雾江方向，低声对陈明说：“我不是来逃跑的，我是来把青铜车票交还给守夜局的。”\n陈明喘了口气，摇摇头：“姐，那张车票一旦离手，你就再也回不来了。”`,
    expectedTerms: ["Sân ga số 4", "00:17", "Lâm An", "Sông Sương", "Trần Minh", "chiếc vé đồng", "Cục Canh Đêm"],
    pronounCheck: { mustContainAny: ["chị", "Chị"], mustNotDropNegation: ["không", "chưa"] },
  },
  {
    chapterNumber: 3,
    title: "第三章：手腕上的绷带",
    text: `雨越下越大，林安左手腕上的白色绷带已被雨水浸湿。她把青铜车票塞进黄色雨衣的口袋，对对讲机里的陈明说道：“不要再跟着我了，守夜局的人已经封住了雾江大桥。”`,
    expectedTerms: ["Lâm An", "chiếc vé đồng", "Trần Minh", "Cục Canh Đêm", "Sông Sương"],
    pronounCheck: { mustContainAny: ["đừng", "không"], mustNotDropNegation: ["đừng", "không"] },
  },
  {
    chapterNumber: 4,
    title: "第四章：空车厢里的回声",
    text: `列车在00:17准时停靠四号站台，三节车厢里没有一名乘客。陈明顺着铁梯爬上车门，喊道：“姐，守夜局的档案写得很清楚，这列火车绝不会在雾江北岸停下！”`,
    expectedTerms: ["00:17", "Sân ga số 4", "Trần Minh", "Cục Canh Đêm", "Sông Sương"],
    pronounCheck: { mustContainAny: ["chị", "Chị"], mustNotDropNegation: ["không", "tuyệt đối không", "chẳng"] },
  },
  {
    chapterNumber: 5,
    title: "第五章：检票员的影子",
    text: `车灯闪了两次，走廊尽头站着一名没有影子的检票员。林安亮出青铜车票，冷静地问：“守夜局派你守着四号站台，是为了拦住我们，还是为了保护雾江？”`,
    expectedTerms: ["Lâm An", "chiếc vé đồng", "Cục Canh Đêm", "Sân ga số 4", "Sông Sương"],
    pronounCheck: { mustContainAny: ["chúng tôi", "chúng ta", "ta"], mustNotDropNegation: ["không"] },
  },
  {
    chapterNumber: 6,
    title: "第六章：雨夜交接",
    text: `车厢突然剧烈晃动，林安把青铜车票按进陈明掌心：“弟弟，拿着它去四号站台值班室，绝不能让守夜局毁掉这十二年的记录。”\n陈明咬紧牙关：“姐，我不会丢下你一个人。”`,
    expectedTerms: ["Lâm An", "chiếc vé đồng", "Trần Minh", "Sân ga số 4", "Cục Canh Đêm"],
    pronounCheck: { mustContainAny: ["chị", "Chị"], mustNotDropNegation: ["không", "đừng"] },
  },
  {
    chapterNumber: 7,
    title: "第七章：雾江铁桥",
    text: `火车冲上雾江铁桥时，江面上的浓雾几乎吞没了车灯。陈明看着手里发烫的青铜车票，对林安喊道：“姐，仪表盘显示还有七分钟就要穿过守夜局的边界了！”`,
    expectedTerms: ["Sông Sương", "Trần Minh", "chiếc vé đồng", "Lâm An", "Cục Canh Đêm"],
    pronounCheck: { mustContainAny: ["chị", "Chị"], mustNotDropNegation: [] },
  },
  {
    chapterNumber: 8,
    title: "第八章：停电三秒",
    text: `全车骤然停电三秒，只有四号站台方向的信号塔闪着红光。林安护住陈明的肩膀，低声说：“别慌，守夜局还没切断雾江的备用线路。”`,
    expectedTerms: ["Sân ga số 4", "Lâm An", "Trần Minh", "Cục Canh Đêm", "Sông Sương"],
    pronounCheck: { mustContainAny: ["đừng", "Đừng", "chưa"], mustNotDropNegation: ["đừng", "chưa"] },
  },
  {
    chapterNumber: 9,
    title: "第九章：母亲的字条",
    text: `青铜车票背面浮现出一行细字：“00:17并非终点，而是四号站台留给迷路者的归途。”林安眼眶微红，陈明轻声道：“姐，原来守夜局一直瞒着我们。”`,
    expectedTerms: ["chiếc vé đồng", "00:17", "Sân ga số 4", "Lâm An", "Trần Minh", "Cục Canh Đêm"],
    pronounCheck: { mustContainAny: ["chị", "Chị"], mustNotDropNegation: ["không phải", "chẳng phải", "không"] },
  },
  {
    chapterNumber: 10,
    title: "第十章：破晓前的回程",
    text: `天边泛起微白，列车终于稳稳停回四号站台。林安与陈明并肩走出雾江的寒雨，将青铜车票轻轻放在守夜局的石阶上，再也没有回头。`,
    expectedTerms: ["Sân ga số 4", "Lâm An", "Trần Minh", "Sông Sương", "chiếc vé đồng", "Cục Canh Đêm"],
    pronounCheck: { mustContainAny: ["không", "chẳng"], mustNotDropNegation: ["không", "chẳng"] },
  },
];

const MULTILINGUAL_SAMPLES = [
  {
    id: "zh_vi",
    lang: "zh",
    title: "ZH→VI: 四号站台与青铜车票",
    text: `凌晨00:17，林安在四号站台等了整整两小时，仍没有见到守夜局的列车。“陈明，千万别把青铜车票弄丢了。”她低声叮嘱。`,
    expectedTerms: ["00:17", "Lâm An", "Sân ga số 4", "Cục Canh Đêm", "Trần Minh", "chiếc vé đồng"],
  },
  {
    id: "ja_vi",
    lang: "ja",
    title: "JA→VI: 零時十七分の四番ホーム",
    text: `午前0時17分、林安は四号站台で青銅の切符を握りしめた。「陳明、守夜局の警備が来る前に霧江の橋を渡ろう。決して後ろを振り返るな。」`,
    expectedTerms: ["0:17", "Lâm An", "Trần Minh", "Cục Canh Đêm"],
  },
  {
    id: "ko_vi",
    lang: "ko",
    title: "KO→VI: 새벽 00:17의 4번 승강장",
    text: `새벽 00:17, 린안은 4번 승강장에서 청동 승차권을 꼭 쥐었다. "천밍, 수야국 순찰대가 오기 전에 안개강 다리를 건너야 해. 절대 멈추지 마."`,
    expectedTerms: ["00:17", "Sân ga số 4", "chiếc vé đồng"],
  },
  {
    id: "en_vi",
    lang: "en",
    title: "EN→VI: Platform 4 at 00:17",
    text: `At 00:17, Lin An gripped the bronze ticket on Platform 4 without stepping back. "Minh, the Nightwatch Bureau did not shut down the Fog River bridge yet—do not drop the radio."`,
    expectedTerms: ["00:17", "Sân ga số 4", "chiếc vé đồng", "Cục Canh Đêm"],
  },
];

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

async function checkOllamaAlive() {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j.models) ? j.models.map((m) => m.name) : [];
  } catch {
    return null;
  }
}

async function ensureOllama() {
  let models = await checkOllamaAlive();
  let startedPid = null;
  if (!models) {
    const child = spawn("ollama", ["serve"], {
      env: { ...process.env, OLLAMA_MODELS: process.env.OLLAMA_MODELS || "D:\\MyLocalAIGateway\\models\\ollama" },
      stdio: "ignore",
      detached: true,
    });
    startedPid = child.pid;
    child.unref();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 750));
      models = await checkOllamaAlive();
      if (models) break;
    }
  }
  return { models, startedPid };
}

async function callOllamaStream(systemPrompt, userPrompt) {
  const t0 = performance.now();
  let ttftMs = null;
  let output = "";
  let evalCount = 0;
  let loadDurationMs = 0;
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      stream: true,
      think: false,
      options: { temperature: 0.2, seed: 4301, num_predict: 512 },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const obj = JSON.parse(line);
      const token = obj?.message?.content || "";
      if (token && ttftMs === null) ttftMs = Math.round(performance.now() - t0);
      output += token;
      if (obj.done) {
        evalCount = Number(obj.eval_count || 0);
        loadDurationMs = Math.round(Number(obj.load_duration || 0) / 1e6);
      }
    }
  }
  const totalMs = Math.round(performance.now() - t0);
  return {
    text: output.trim(),
    ttftMs: ttftMs ?? totalMs,
    totalMs,
    loadDurationMs,
    evalCount,
    charsPerSec: totalMs > 0 ? Number(((output.trim().length / totalMs) * 1000).toFixed(1)) : 0,
  };
}

function evaluateOutput(sourceText, outputText, expectedTerms, pronounCheck) {
  const normOut = outputText.toLowerCase();
  const matchedTerms = expectedTerms.filter((t) => normOut.includes(t.toLowerCase()));
  const termHitRate = expectedTerms.length ? matchedTerms.length / expectedTerms.length : 1;
  const srcParas = sourceText.split(/\n+/).filter((p) => p.trim()).length;
  const outParas = outputText.split(/\n+/).filter((p) => p.trim()).length;
  const missingParagraph = outParas < Math.max(1, srcParas - 1) || outputText.length < sourceText.length * 0.4;
  const lines = outputText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const dupParagraph = lines.length > 1 && new Set(lines).size < lines.length;
  const cjkLeak = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]{2,}/.test(outputText);
  const pronounOk = !pronounCheck?.mustContainAny?.length
    ? true
    : pronounCheck.mustContainAny.some((w) => outputText.includes(w));
  const negationOk = !pronounCheck?.mustNotDropNegation?.length
    ? true
    : pronounCheck.mustNotDropNegation.some((w) => normOut.includes(w.toLowerCase()));
  return {
    matchedTerms,
    expectedTermCount: expectedTerms.length,
    termHitRate: Number(termHitRate.toFixed(3)),
    missingParagraph,
    dupParagraph,
    cjkLeak,
    pronounOk,
    negationOk,
  };
}

function buildContextPrompt(priorOutputs) {
  const priorBlock = priorOutputs.length
    ? "NGỮ CẢNH CÁC CHƯƠNG TRƯỚC (CHỈ ĐỂ ĐỒNG NHẤT MẠCH & XƯNG HÔ, KHÔNG DỊCH LẠI):\n" +
      priorOutputs
        .slice(-3)
        .map((p) => `Ch.${p.chapterNumber}: ${p.title}: ${p.text.slice(0, 180).replace(/\s+/g, " ")}`)
        .join("\n") +
      "\n"
    : "";
  const glossaryBlock =
    "BẢNG GLOSSARY & XƯNG HÔ BẮT BUỘC:\n" +
    GLOSSARY.map((g) => `  - ${g.sourceTerm} => ${g.targetTerm}${g.pronounRule ? ` (${g.pronounRule})` : ""}`).join("\n") +
    "\n";
  return (
    "Bạn là dịch giả tiểu thuyết chuyên nghiệp sang Tiếng Việt.\n" +
    "- Dịch đầy đủ, không bỏ sót đoạn, không tự thêm tình tiết, giữ nguyên số liệu & phủ định.\n" +
    "- TUYỆT ĐỐI KHÔNG để sót chữ Hán/Nhật/Hàn.\n" +
    priorBlock +
    glossaryBlock +
    "Chỉ trả về duy nhất bản dịch Tiếng Việt hoàn chỉnh, không thêm bình luận."
  );
}

const BASELINE_SYS =
  "Bạn là dịch giả tiểu thuyết sang Tiếng Việt. Chỉ trả về duy nhất bản dịch Tiếng Việt hoàn chỉnh, không thêm bình luận.";

function loadCheckpoint() {
  if (fs.existsSync(CHECKPOINT_PATH)) {
    return JSON.parse(fs.readFileSync(CHECKPOINT_PATH, "utf8"));
  }
  return {
    runId: RUN_ID,
    model: MODEL,
    startedAt: new Date().toISOString(),
    chapters: {},
    multilingual: {},
    gpuSamples: [],
  };
}

function saveCheckpoint(cp) {
  cp.updatedAt = new Date().toISOString();
  const tmp = `${CHECKPOINT_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cp, null, 2), "utf8");
  fs.renameSync(tmp, CHECKPOINT_PATH);
}

async function main() {
  const gpuBefore = sampleGpu();
  const { models, startedPid } = await ensureOllama();
  if (!models || !models.some((m) => m.startsWith(MODEL.split(":")[0]))) {
    throw new Error(`Ollama or model ${MODEL} unavailable. Found: ${JSON.stringify(models)}`);
  }

  const cp = loadCheckpoint();
  if (gpuBefore) cp.gpuSamples.push({ stage: "before", ...gpuBefore });
  saveCheckpoint(cp);

  const priorB = [];
  try {
    // 1. 10 consecutive chapters A vs B
    for (const ch of TEN_CHAPTERS) {
      const key = `ch_${ch.chapterNumber}`;
      if (cp.chapters[key]?.A && cp.chapters[key]?.B) {
        priorB.push({ chapterNumber: ch.chapterNumber, title: ch.title, text: cp.chapters[key].B.text });
        continue;
      }
      const userPrompt = `${ch.title}\n\n${ch.text}`;
      const resA = await callOllamaStream(BASELINE_SYS, userPrompt);
      const evalA = evaluateOutput(ch.text, resA.text, ch.expectedTerms, ch.pronounCheck);

      const sysB = buildContextPrompt(priorB);
      const resB = await callOllamaStream(sysB, userPrompt);
      const evalB = evaluateOutput(ch.text, resB.text, ch.expectedTerms, ch.pronounCheck);

      cp.chapters[key] = {
        chapterNumber: ch.chapterNumber,
        title: ch.title,
        source: ch.text,
        A: { ...resA, eval: evalA },
        B: { ...resB, eval: evalB },
      };
      priorB.push({ chapterNumber: ch.chapterNumber, title: ch.title, text: resB.text });
      const g = sampleGpu();
      if (g) cp.gpuSamples.push({ stage: key, ...g });
      saveCheckpoint(cp);
      console.log(
        `[R06] Ch.${ch.chapterNumber}/10 | A: ${resA.totalMs}ms term=${evalA.termHitRate} | B: ${resB.totalMs}ms term=${evalB.termHitRate}`
      );
    }

    // 2. 4 languages ZH/JA/KO/EN -> VI (A vs B with glossary)
    for (const sample of MULTILINGUAL_SAMPLES) {
      if (cp.multilingual[sample.id]?.A && cp.multilingual[sample.id]?.B) continue;
      const resA = await callOllamaStream(BASELINE_SYS, sample.text);
      const evalA = evaluateOutput(sample.text, resA.text, sample.expectedTerms, null);

      const sysB = buildContextPrompt(priorB.slice(0, 2));
      const resB = await callOllamaStream(sysB, sample.text);
      const evalB = evaluateOutput(sample.text, resB.text, sample.expectedTerms, null);

      cp.multilingual[sample.id] = {
        ...sample,
        A: { ...resA, eval: evalA },
        B: { ...resB, eval: evalB },
      };
      saveCheckpoint(cp);
      console.log(
        `[R06] ${sample.id} | A: ${resA.totalMs}ms term=${evalA.termHitRate} | B: ${resB.totalMs}ms term=${evalB.termHitRate}`
      );
    }

    // Aggregate metrics
    const chList = Object.values(cp.chapters);
    const mlList = Object.values(cp.multilingual);
    const allItems = [...chList, ...mlList];
    const avg = (arr) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(3)) : 0);

    const summary = {
      runId: RUN_ID,
      model: MODEL,
      completedAt: new Date().toISOString(),
      sampleCounts: { chapters: chList.length, multilingual: mlList.length, total: allItems.length },
      A_baseline: {
        avgTotalMs: avg(allItems.map((x) => x.A.totalMs)),
        avgTtftMs: avg(allItems.map((x) => x.A.ttftMs)),
        avgCharsPerSec: avg(allItems.map((x) => x.A.charsPerSec)),
        avgTermHitRate: avg(allItems.map((x) => x.A.eval.termHitRate)),
        missingParagraphCount: allItems.filter((x) => x.A.eval.missingParagraph).length,
        dupParagraphCount: allItems.filter((x) => x.A.eval.dupParagraph).length,
        cjkLeakCount: allItems.filter((x) => x.A.eval.cjkLeak).length,
        pronounPassCount: chList.filter((x) => x.A.eval.pronounOk).length,
      },
      B_withStoryContext: {
        avgTotalMs: avg(allItems.map((x) => x.B.totalMs)),
        avgTtftMs: avg(allItems.map((x) => x.B.ttftMs)),
        avgCharsPerSec: avg(allItems.map((x) => x.B.charsPerSec)),
        avgTermHitRate: avg(allItems.map((x) => x.B.eval.termHitRate)),
        missingParagraphCount: allItems.filter((x) => x.B.eval.missingParagraph).length,
        dupParagraphCount: allItems.filter((x) => x.B.eval.dupParagraph).length,
        cjkLeakCount: allItems.filter((x) => x.B.eval.cjkLeak).length,
        pronounPassCount: chList.filter((x) => x.B.eval.pronounOk).length,
      },
      gpuPeakMemMiB: Math.max(0, ...cp.gpuSamples.map((g) => g.memUsed || 0)),
      gpuPeakTempC: Math.max(0, ...cp.gpuSamples.map((g) => g.temp || 0)),
      humanGraded: false,
      humanGradingSheet: "blind-human-grading-sheet.md",
    };

    fs.writeFileSync(path.join(OUT_DIR, "ab-results.json"), JSON.stringify({ summary, chapters: cp.chapters, multilingual: cp.multilingual }, null, 2), "utf8");

    // Generate blind bilingual human grading sheet (randomized X/Y labels!)
    const blindKey = {};
    const md = [
      "# PHIẾU CHẤM MÙ SONG NGỮ — V43.1 R06 (Dịch Tiểu Thuyết A/B Thật)",
      "",
      `- **Run ID:** \`${RUN_ID}\``,
      `- **Model chạy thật:** \`${MODEL}\` (Ollama local, \`temperature=0.2\`, \`seed=4301\`)`,
      `- **Trạng thái chấm người thật:** \`CHƯA CHẤM (humanGraded=false)\` — Phiếu này giấu nhãn A/B dưới mã X/Y để người thật chấm mù.`,
      `- **Quy ước chấm (1–5 điểm):** Độ đủ ý, Nhất quán tên riêng/thuật ngữ, Đại từ xưng hô, Văn phong tiếng Việt tự nhiên.`,
      "",
    ];
    for (const item of allItems) {
      const id = item.id || `ch_${item.chapterNumber}`;
      const flip = crypto.createHash("sha256").update(`${RUN_ID}:${id}`).digest()[0] % 2 === 1;
      const X = flip ? item.B.text : item.A.text;
      const Y = flip ? item.A.text : item.B.text;
      blindKey[id] = flip ? { X: "B_withStoryContext", Y: "A_baseline" } : { X: "A_baseline", Y: "B_withStoryContext" };
      md.push(`## ${item.title}`);
      md.push(`**Nguyên tác:**\n> ${String(item.source || item.text).replace(/\n/g, "\n> ")}`);
      md.push("");
      md.push(`**Bản X:**\n${X}`);
      md.push("");
      md.push(`**Bản Y:**\n${Y}`);
      md.push("");
      md.push(`- Điểm X (1-5): ___ | Điểm Y (1-5): ___ | Chọn tốt hơn (X/Y/Hòa): ___`);
      md.push("");
    }
    fs.writeFileSync(path.join(OUT_DIR, "blind-human-grading-sheet.md"), md.join("\n"), "utf8");
    fs.writeFileSync(path.join(OUT_DIR, "blind-key.json"), JSON.stringify(blindKey, null, 2), "utf8");
    console.log("[R06] SUMMARY:", JSON.stringify(summary, null, 2));
  } finally {
    // Unload model from VRAM cleanly
    await fetch(`${OLLAMA_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, keep_alive: 0 }),
    }).catch(() => {});
    if (startedPid) {
      try {
        process.kill(startedPid);
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 1500));
    const gpuAfter = sampleGpu();
    if (gpuAfter) {
      cp.gpuSamples.push({ stage: "after_cleanup", ...gpuAfter });
      saveCheckpoint(cp);
      console.log("[R06] GPU AFTER CLEANUP:", JSON.stringify(gpuAfter));
    }
  }
}

main().catch((err) => {
  console.error("[R06] FATAL:", err);
  process.exit(1);
});
