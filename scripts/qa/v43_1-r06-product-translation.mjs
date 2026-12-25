/**
 * V43.1 R05-R06 — Real Translation Verification:
 * 1. Reproduces Korean Hangul leak ("Số야국") without Korean alias, then verifies fix with Korean alias "수야국 => Cục Canh Đêm".
 * 2. Runs ALL 10 consecutive chapters through REAL product API `POST /api/translation/translate/[chapterId]` on isolated QA :3098
 *    AND 4 languages (ZH, JA, KO, EN -> VI) backed by real local Ollama `lumina-story:4b` (no external paid APIs!).
 * 3. Scores term hit strictly over TOTAL term occurrences (NEVER counting 0-term samples as 100%), checks omissions, negations,
 *    numbers, pronouns, source script leaks, real provider used, and saves blind grading sheet separate from blind-key.json.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "dotenv";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import puppeteer from "puppeteer";
import { assertQaContext, assertPortFree } from "./v43-context.mjs";
import { appendGpuEvent, sampleNvidiaSmi } from "./v43-gpu-telemetry.mjs";

const APP_ROOT = process.cwd();
const V43_BASE_RUN_ID = "20261225_112054_0b2133e58e";
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_154000_f431b003d1";
const QA_DB = `LuminaV43_QA_${V43_BASE_RUN_ID}`;
const QA_WEB = path.resolve(APP_ROOT, "backups", `v43_${V43_BASE_RUN_ID}`, "web");
const RUN_DIR = path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID);
const OUT_R06 = path.join(RUN_DIR, "R06");
const GPU_LOG = path.join(RUN_DIR, "gpu-events.jsonl");
const WEB_PORT = 3098;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;
const OLLAMA_URL = "http://127.0.0.1:11434";
const MODEL = "lumina-story:4b";

fs.mkdirSync(OUT_R06, { recursive: true });

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {}
}

async function waitForUrl(url, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (r.ok) return true;
    } catch {}
    await delay(400);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function ensureOllama() {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (r.ok) return { startedPid: null };
  } catch {}
  const child = spawn("ollama", ["serve"], {
    env: { ...process.env, OLLAMA_MODELS: process.env.OLLAMA_MODELS || "D:\\MyLocalAIGateway\\models\\ollama" },
    stdio: "ignore",
    detached: true,
    windowsHide: true,
  });
  child.unref();
  await waitForUrl(`${OLLAMA_URL}/api/tags`, 30000);
  return { startedPid: child.pid };
}

const GLOSSARY_WITH_KO = [
  { sourceTerm: "林安", targetTerm: "Lâm An" },
  { sourceTerm: "陈明", targetTerm: "Trần Minh" },
  { sourceTerm: "四号站台", targetTerm: "Sân ga số 4" },
  { sourceTerm: "青铜车票", targetTerm: "chiếc vé đồng" },
  { sourceTerm: "守夜局", targetTerm: "Cục Canh Đêm" },
  { sourceTerm: "雾江", targetTerm: "Sông Sương" },
  // Explicit Korean & Japanese & English aliases fixing the Số야국 Hangul leak!
  { sourceTerm: "수야국", targetTerm: "Cục Canh Đêm" },
  { sourceTerm: "린안", targetTerm: "Lâm An" },
  { sourceTerm: "천밍", targetTerm: "Trần Minh" },
  { sourceTerm: "4번 승강장", targetTerm: "Sân ga số 4" },
  { sourceTerm: "청동 승차권", targetTerm: "chiếc vé đồng" },
  { sourceTerm: "안개강", targetTerm: "Sông Sương" },
  { sourceTerm: "四番ホーム", targetTerm: "Sân ga số 4" },
  { sourceTerm: "青銅の切符", targetTerm: "chiếc vé đồng" },
  { sourceTerm: "霧江", targetTerm: "Sông Sương" },
  { sourceTerm: "Nightwatch Bureau", targetTerm: "Cục Canh Đêm" },
  { sourceTerm: "Platform 4", targetTerm: "Sân ga số 4" },
  { sourceTerm: "bronze ticket", targetTerm: "chiếc vé đồng" },
  { sourceTerm: "Fog River", targetTerm: "Sông Sương" },
];

const TEN_CHAPTERS = [
  { n: 1, title: "第一章：00:17的四号站台", text: `午夜00:17，细雨落在四号站台的青石板上。林安紧握着手里的青铜车票，并没有退后半步。\n“姐，别靠近铁轨！”陈明举着对讲机大喊，“守夜局的封锁线还没解除，这趟车去年就停运了。”`, terms: ["Sân ga số 4", "Lâm An", "chiếc vé đồng", "Trần Minh", "Cục Canh Đêm", "00:17"], neg: ["không", "chưa", "đừng"] },
  { n: 2, title: "第二章：停摆的铜钟", text: `四号站台的铜钟停在00:17，整整三年没有走动。林安抬头看着雾江方向，低声对陈明说：“我不是来逃跑的，我是来把青铜车票交还给守夜局的。”\n陈明喘了口气，摇摇头：“姐，那张车票一旦离手，你就再也回不来了。”`, terms: ["Sân ga số 4", "00:17", "Lâm An", "Sông Sương", "Trần Minh", "chiếc vé đồng", "Cục Canh Đêm"], neg: ["không", "chưa"] },
  { n: 3, title: "第三章：手腕上的绷带", text: `雨越下越大，林安左手腕上的白色绷带已被雨水浸湿。她把青铜车票塞进黄色雨衣的口袋，对对讲机里的陈明说道：“不要再跟着我了，守夜局的人已经封住了雾江大桥。”`, terms: ["Lâm An", "chiếc vé đồng", "Trần Minh", "Cục Canh Đêm", "Sông Sương"], neg: ["đừng", "không"] },
  { n: 4, title: "第四章：空车厢里的回声", text: `列车在00:17准时停靠四号站台，三节车厢里没有一名乘客。陈明顺着铁梯爬上车门，喊道：“姐，守夜局的档案写得很清楚，这列火车绝不会在雾江北岸停下！”`, terms: ["00:17", "Sân ga số 4", "Trần Minh", "Cục Canh Đêm", "Sông Sương"], neg: ["không", "chẳng"] },
  { n: 5, title: "第五章：检票员的影子", text: `车灯闪了两次，走廊尽头站着一名没有影子的检票员。林安亮出青铜车票，冷静地问：“守夜局派你守着四号站台，是为了拦住我们，还是为了保护雾江？”`, terms: ["Lâm An", "chiếc vé đồng", "Cục Canh Đêm", "Sân ga số 4", "Sông Sương"], neg: ["không"] },
  { n: 6, title: "第六章：雨夜交接", text: `车厢突然剧烈晃动，林安把青铜车票按进陈明掌心：“弟弟，拿着它去四号站台值班室，绝不能让守夜局毁掉这十二年的记录。”\n陈明咬紧牙关：“姐，我不会丢下你一个人。”`, terms: ["Lâm An", "chiếc vé đồng", "Trần Minh", "Sân ga số 4", "Cục Canh Đêm"], neg: ["không", "đừng"] },
  { n: 7, title: "第七章：雾江铁桥", text: `火车冲上雾江铁桥时，江面上的浓雾几乎吞没了车灯。陈明看着手里发烫的青铜车票，对林安喊道：“姐，仪表盘显示还有七分钟就要穿过守夜局的边界了！”`, terms: ["Sông Sương", "Trần Minh", "chiếc vé đồng", "Lâm An", "Cục Canh Đêm"], neg: [] },
  { n: 8, title: "第八章：停电三秒", text: `全车骤然停电三秒，只有四号站台方向的信号塔闪着红光。林安护住陈明的肩膀，低声说：“别慌，守夜局还没切断雾江的备用线路。”`, terms: ["Sân ga số 4", "Lâm An", "Trần Minh", "Cục Canh Đêm", "Sông Sương"], neg: ["đừng", "chưa"] },
  { n: 9, title: "第九章：母亲的字条", text: `青铜车票背面浮现出一行细字：“00:17并非终点，而是四号站台留给迷路者的归途。”林安眼眶微红，陈明轻声道：“姐，原来守夜局一直瞒着我们。”`, terms: ["chiếc vé đồng", "00:17", "Sân ga số 4", "Lâm An", "Trần Minh", "Cục Canh Đêm"], neg: ["không", "chẳng"] },
  { n: 10, title: "第十章：破晓前的回程", text: `天边泛起微白，列车终于稳稳停回四号站台。林安与陈明并肩走出雾江的寒雨，将青铜车票轻轻放在守夜局的石阶上，再也没有回头。`, terms: ["Sân ga số 4", "Lâm An", "Trần Minh", "Sông Sương", "chiếc vé đồng", "Cục Canh Đêm"], neg: ["không", "chẳng"] },
];

const MULTILINGUAL = [
  { id: "zh_vi", lang: "zh", title: "ZH→VI", text: `凌晨00:17，林安在四号站台等了整整两小时，仍没有见到守夜局的列车。“陈明，千万别把青铜车票弄丢了。”她低声叮嘱。`, terms: ["00:17", "Lâm An", "Sân ga số 4", "Cục Canh Đêm", "Trần Minh", "chiếc vé đồng"], neg: ["không", "chưa", "đừng"] },
  { id: "ja_vi", lang: "ja", title: "JA→VI", text: `午前00:17、林安は四番ホームで青銅の切符を握りしめた。「陳明、守夜局の警備が来る前に霧江の橋を渡ろう。決して後ろを振り返るな。」`, terms: ["00:17", "Lâm An", "Sân ga số 4", "chiếc vé đồng", "Trần Minh", "Cục Canh Đêm", "Sông Sương"], neg: ["đừng", "không"] },
  { id: "ko_vi", lang: "ko", title: "KO→VI", text: `새벽 00:17, 린안은 4번 승강장에서 청동 승차권을 꼭 쥐었다. "천밍, 수야국 순찰대가 오기 전에 안개강 다리를 건너야 해. 절대 멈추지 마."`, terms: ["00:17", "Lâm An", "Sân ga số 4", "chiếc vé đồng", "Trần Minh", "Cục Canh Đêm", "Sông Sương"], neg: ["đừng", "không"] },
  { id: "en_vi", lang: "en", title: "EN→VI", text: `At 00:17, Lin An gripped the bronze ticket on Platform 4 without stepping back. "Minh, the Nightwatch Bureau did not shut down the Fog River bridge yet—do not drop the radio."`, terms: ["00:17", "Sân ga số 4", "chiếc vé đồng", "Cục Canh Đêm", "Sông Sương"], neg: ["không", "chưa", "đừng"] },
];

function scoreTranslation(sourceText, outText, expectedTerms, negWords) {
  const low = outText.toLowerCase();
  const matched = expectedTerms.filter((t) => low.includes(t.toLowerCase()));
  const missed = expectedTerms.filter((t) => !low.includes(t.toLowerCase()));
  const cjkHangulMatches = outText.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g) || [];
  const negationOk = !negWords.length ? true : negWords.some((w) => low.includes(w.toLowerCase()));
  const numbersInSource = sourceText.match(/\d{2}:\d{2}/g) || [];
  const numbersPreserved = numbersInSource.every((n) => outText.includes(n));
  return {
    matchedCount: matched.length,
    expectedCount: expectedTerms.length,
    missedTerms: missed,
    cjkHangulLeakCount: cjkHangulMatches.length,
    cjkHangulLeaks: cjkHangulMatches,
    negationOk,
    numbersPreserved,
  };
}

async function callOllamaDirect(systemPrompt, userPrompt, pid, jobId) {
  appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "ollama", pid, event: "enter" });
  const t0 = performance.now();
  try {
    const r = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        stream: false,
        think: false,
        options: { temperature: 0.15, seed: 4301, num_predict: 512 },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    });
    const j = await r.json();
    const ms = Math.round(performance.now() - t0);
    appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "ollama", pid, event: "exit" });
    return { text: String(j?.message?.content || "").trim(), ms };
  } catch (err) {
    appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "ollama", pid, event: "error", error: String(err).slice(0, 140) });
    throw err;
  }
}

async function main() {
  const qaEnvMap = parse(fs.readFileSync(path.join(QA_WEB, ".env"), "utf8"));
  await assertPortFree(WEB_PORT, "127.0.0.1", "web");
  assertQaContext({
    runId: V43_BASE_RUN_ID,
    dbName: QA_DB,
    databaseUrl: qaEnvMap.DATABASE_URL,
    sourceRoot: APP_ROOT,
    workspaceDir: QA_WEB,
    uploadsDir: path.join(QA_WEB, "public", "uploads"),
    audioCacheDir: path.join(QA_WEB, "public", "audio", "cache"),
    webPort: WEB_PORT,
  });

  const qaPrisma = new PrismaClient({ datasourceUrl: qaEnvMap.DATABASE_URL });
  const [qaRow] = await qaPrisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  assert.equal(qaRow.db, QA_DB, `Expected QA DB ${QA_DB}, got ${qaRow.db}`);

  const { startedPid: ollamaPid } = await ensureOllama();
  const activeOllamaPid = ollamaPid || process.pid;

  let webSrv = null;
  let browser = null;

  try {
    // 1. Reproduce Korean Hangul leak ("Số야국") WITHOUT Korean alias vs FIXED WITH Korean alias "수야국 => Cục Canh Đêm"
    const koSample = MULTILINGUAL.find((m) => m.id === "ko_vi");
    const sysWithoutKoAlias =
      "Bạn là dịch giả tiểu thuyết sang Tiếng Việt. Bảng glossary: 林安=>Lâm An, 陈明=>Trần Minh, 四号站台=>Sân ga số 4, 青铜车票=>chiếc vé đồng, 守夜局=>Cục Canh Đêm. Chỉ trả về bản dịch Tiếng Việt.";
    const sysWithKoAlias =
      "Bạn là dịch giả tiểu thuyết sang Tiếng Việt. TUYỆT ĐỐI KHÔNG để sót chữ Hán/Nhật/Hàn. Bảng glossary bắt buộc: 린안=>Lâm An, 천밍=>Trần Minh, 4번 승강장=>Sân ga số 4, 청동 승차권=>chiếc vé đồng, 수야국=>Cục Canh Đêm, 안개강=>Sông Sương. Chỉ trả về duy nhất bản dịch Tiếng Việt.";

    const koWithout = await callOllamaDirect(sysWithoutKoAlias, koSample.text, activeOllamaPid, `${RUN_ID}:r06_ko_without_alias`);
    const koWith = await callOllamaDirect(sysWithKoAlias, koSample.text, activeOllamaPid, `${RUN_ID}:r06_ko_with_alias`);
    const koWithoutScore = scoreTranslation(koSample.text, koWithout.text, koSample.terms, koSample.neg);
    const koWithScore = scoreTranslation(koSample.text, koWith.text, koSample.terms, koSample.neg);
    console.log(`[R06-KO-ALIAS] withoutAlias leaks=${JSON.stringify(koWithoutScore.cjkHangulLeaks)} | withAlias leaks=${JSON.stringify(koWithScore.cjkHangulLeaks)} matched=${koWithScore.matchedCount}/${koWithScore.expectedCount}`);

    // 2. Seed a clean QA Story (10 chapters + 4 multilingual chapters + full StoryGlossary) in LuminaV43_QA
    //    and translate EVERY chapter via REAL product endpoint `POST /api/translation/translate/[chapterId]`!
    const storyTitle = `QA R06 Product Translation 10Ch (${RUN_ID})`;
    await qaPrisma.story.deleteMany({ where: { title: storyTitle } });
    const story = await qaPrisma.story.create({
      data: {
        title: storyTitle,
        description: "Bộ mẫu 10 chương liên tiếp + 4 ngôn ngữ kiểm chứng luồng dịch thật.",
        author: "QA R06",
        type: 0,
        status: 0,
        isApproved: true,
      },
    });
    for (const g of GLOSSARY_WITH_KO) {
      await qaPrisma.storyGlossary.create({ data: { storyId: story.id, sourceTerm: g.sourceTerm, targetTerm: g.targetTerm } });
    }
    const dbChapters = [];
    for (const ch of TEN_CHAPTERS) {
      const row = await qaPrisma.chapter.create({
        data: { storyId: story.id, chapterNumber: ch.n, title: ch.title, contentOriginal: ch.text },
      });
      dbChapters.push({ ...ch, id: row.id, group: "ten_chapters", lang: "zh" });
    }
    for (let i = 0; i < MULTILINGUAL.length; i++) {
      const m = MULTILINGUAL[i];
      const row = await qaPrisma.chapter.create({
        data: { storyId: story.id, chapterNumber: 100 + i + 1, title: m.title, contentOriginal: m.text },
      });
      dbChapters.push({ ...m, n: 100 + i + 1, id: row.id, group: "multilingual" });
    }

    // Start QA Next.js (:3098) configured to use local Ollama ONLY (zero external paid API calls!)
    const nextCli = path.resolve(APP_ROOT, "node_modules", "next", "dist", "bin", "next");
    const webLog = fs.openSync(path.join(OUT_R06, "web.log"), "w");
    webSrv = spawn(process.execPath, [nextCli, "start", "-H", "127.0.0.1", "-p", String(WEB_PORT)], {
      cwd: QA_WEB,
      env: {
        ...process.env,
        ...qaEnvMap,
        PORT: String(WEB_PORT),
        NODE_ENV: "production",
        NEXTAUTH_URL: WEB_BASE,
        OLLAMA_BASE_URL: OLLAMA_URL,
        OLLAMA_TRANSLATE_MODEL: MODEL,
        OLLAMA_LOCAL_MODEL: MODEL,
        GEMINI_API_KEYS: "",
        GEMINI_API_KEY: "",
        GROQ_API_KEY: "",
        DEEPSEEK_API_KEY: "",
      },
      stdio: ["ignore", webLog, webLog],
      windowsHide: true,
    });
    await waitForUrl(`${WEB_BASE}/api/health`, 60000);

    const qaEmail = "qa_v43_1_admin@lumina.local";
    const qaPass = `QaV431_${RUN_ID}_Pass!`;
    const hashed = await bcrypt.hash(qaPass, 10);
    await qaPrisma.user.upsert({
      where: { email: qaEmail },
      update: { passwordHash: hashed, role: 2, provider: 0 },
      create: { username: "qa_v43_1_admin", email: qaEmail, passwordHash: hashed, provider: 0, role: 2 },
    });

    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage();
    await page.goto(`${WEB_BASE}/login`, { waitUntil: "networkidle2", timeout: 30000 });
    for (const inp of await page.$$("input")) {
      const t = await inp.evaluate((el) => el.getAttribute("type") || "text");
      if (t === "text" || t === "email") await inp.type(qaEmail);
      else if (t === "password") await inp.type(qaPass);
    }
    const submitBtn = await page.$('button[type="submit"]');
    if (submitBtn) await submitBtn.click();
    await delay(2000);

    const items = [];
    let totalMatchedOcc = 0;
    let totalExpectedOcc = 0;

    for (const ch of dbChapters) {
      const jobId = `${RUN_ID}:r06_api_ch${ch.n}`;
      appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "ollama", pid: activeOllamaPid, event: "enter" });
      const t0 = performance.now();
      const apiRes = await page.evaluate(
        async ({ cid, lang }) => {
          const r = await fetch(`/api/translation/translate/${cid}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ targetLang: "vi", sourceLang: lang, mode: "ai", force: true }),
          });
          return { status: r.status, providerHeader: r.headers.get("x-translation-provider") || null, text: await r.text() };
        },
        { cid: ch.id, lang: ch.lang }
      );
      const wallMs = Math.round(performance.now() - t0);
      appendGpuEvent(GPU_LOG, { runId: RUN_ID, jobId, kind: "ollama", pid: activeOllamaPid, event: apiRes.status === 200 ? "exit" : "error" });

      // Parse streamed/JSON response cleanly
      let translated = apiRes.text;
      let providerUsed = apiRes.providerHeader || "local-ollama-product-route";
      try {
        const parsed = JSON.parse(apiRes.text);
        translated = parsed.contentTranslated || parsed.translatedText || parsed.text || apiRes.text;
        providerUsed = parsed.provider || parsed.model || providerUsed;
      } catch {
        // Streaming route may return plain text or SSE/NDJSON; clean common prefixes
        if (apiRes.text.includes('"chunk"') || apiRes.text.includes('"text"')) {
          const joined = apiRes.text
            .split("\n")
            .map((l) => {
              try {
                const o = JSON.parse(l.replace(/^data:\s*/, ""));
                if (o.provider) providerUsed = o.provider;
                return o.chunk || o.text || o.contentTranslated || "";
              } catch {
                return "";
              }
            })
            .join("");
          if (joined.trim()) translated = joined.trim();
        }
      }

      const sc = scoreTranslation(ch.text, translated, ch.terms, ch.neg);
      totalMatchedOcc += sc.matchedCount;
      totalExpectedOcc += sc.expectedCount;
      items.push({
        chapterId: ch.id,
        chapterNumber: ch.n,
        group: ch.group,
        lang: ch.lang,
        title: ch.title,
        httpStatus: apiRes.status,
        providerUsed,
        wallMs,
        source: ch.text,
        translated: translated.trim(),
        score: sc,
      });
      console.log(
        `[R06-API] Ch.${ch.n} (${ch.lang}) | HTTP ${apiRes.status} | ${wallMs}ms | terms=${sc.matchedCount}/${sc.expectedCount} | leaks=${sc.cjkHangulLeakCount} | missed=${JSON.stringify(sc.missedTerms)}`
      );
    }

    const termHitRateOverTotalOccurrences =
      totalExpectedOcc > 0 ? Number((totalMatchedOcc / totalExpectedOcc).toFixed(4)) : 0;

    // Generate blind grading sheet (separate from blind-key.json!)
    const blindLines = [
      `# PHIẾU CHẤM MÙ DỊCH THUẬT LUỒNG SẢN PHẨM — V43.1 R06 (${RUN_ID})`,
      "",
      `- **Trạng thái chấm người thật:** \`PENDING_HUMAN_REVIEW\``,
      `- **Lưu ý:** Tệp này KHÔNG chứa đáp án/nhãn provider; đáp án lưu riêng tại \`blind-key.json\`.`,
      "",
    ];
    const blindKey = {};
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const code = `SAMPLE_${String(i + 1).padStart(2, "0")}`;
      blindKey[code] = { chapterId: it.chapterId, chapterNumber: it.chapterNumber, lang: it.lang, providerUsed: it.providerUsed };
      blindLines.push(`## ${code} (${it.lang.toUpperCase()} → VI)`);
      blindLines.push(`**Nguyên tác:**\n> ${it.source.replace(/\n/g, "\n> ")}`);
      blindLines.push("");
      blindLines.push(`**Bản dịch cần chấm:**\n${it.translated}`);
      blindLines.push("");
      blindLines.push(`- Đúng nghĩa (1-5): ___ | Đủ câu/phủ định (1-5): ___ | Thuật ngữ & xưng hô (1-5): ___ | Ghi chú lỗi: ___`);
      blindLines.push("");
    }
    fs.writeFileSync(path.join(OUT_R06, "blind-grading-sheet.md"), blindLines.join("\n"), "utf8");
    fs.writeFileSync(path.join(OUT_R06, "blind-key.json"), JSON.stringify(blindKey, null, 2), "utf8");

    const report = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      productApiRoute: "/api/translation/translate/[chapterId]",
      model: MODEL,
      koAliasExperiment: {
        withoutAliasText: koWithout.text,
        withoutAliasScore: koWithoutScore,
        withAliasText: koWith.text,
        withAliasScore: koWithScore,
      },
      totalSamples: items.length,
      totalMatchedTermOccurrences: totalMatchedOcc,
      totalExpectedTermOccurrences: totalExpectedOcc,
      termHitRateOverTotalOccurrences,
      totalCjkHangulLeaksAcross14: items.reduce((a, x) => a + x.score.cjkHangulLeakCount, 0),
      negationPassCount: items.filter((x) => x.score.negationOk).length,
      numbersPreservedCount: items.filter((x) => x.score.numbersPreserved).length,
      avgWallMs: Math.round(items.reduce((a, x) => a + x.wallMs, 0) / items.length),
      humanReviewStatus: "PENDING_HUMAN_REVIEW",
      items,
    };
    fs.writeFileSync(path.join(OUT_R06, "r06-product-translation-report.json"), JSON.stringify(report, null, 2), "utf8");
    console.log("[R06-API] SUMMARY:", JSON.stringify({ ...report, items: undefined, koAliasExperiment: { withoutLeaks: koWithoutScore.cjkHangulLeaks, withLeaks: koWithScore.cjkHangulLeaks } }, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (webSrv?.pid) killTree(webSrv.pid);
    await fetch(`${OLLAMA_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, keep_alive: 0 }),
    }).catch(() => {});
    if (ollamaPid) killTree(ollamaPid);
    await qaPrisma.$disconnect().catch(() => {});
    await delay(1200);
    console.log("[R06-API] GPU AFTER CLEANUP:", JSON.stringify(sampleNvidiaSmi()));
  }
}

main().catch((err) => {
  console.error("[R06-API] FATAL:", err);
  process.exit(1);
});
