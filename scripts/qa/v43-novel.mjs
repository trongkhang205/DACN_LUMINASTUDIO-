/**
 * V43 G03 Novel & Text Translation Quality & Coverage Scorer
 * - scoreTranslation(sourceSegments, results, glossary)
 * - Returns missingIds, repeatedIds, termHits, termTotal, glossaryHitRate, and needsReview.
 */

const NEGATIVE_SRC_RE =
  /\b(?:no|never|not|cannot|without|don't|doesn't|didn't|won't|wouldn't|can't)\b|[不没無别勿]|ない|なかった|ません|ずに|지\s*마|아니|않|없|못\s/iu;
const NEGATIVE_VI_RE =
  /(?:^|[^\p{L}])(?:không|đừng|chưa|chẳng|chớ|cấm|chả|nào có)(?!\p{L})/iu;
const FOREIGN_SCRIPT_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function extractNumbers(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .match(/\d+(?:[.,]\d+)*/g)
    ?.map((x) => x.replace(/[.,]/g, ""))
    .join("|") ?? "";
}

/**
 * Scores translated segments against source segments and locked glossary entries.
 * sourceSegments: Array<{ id: string, text: string, lang?: string }>
 * results: Array<{ id: string, text?: string, status?: string, provider?: string }>
 * glossary: Array<{ sourceTerm: string, targetTerm: string, pronounRule?: string }>
 */
export function scoreTranslation(sourceSegments, results, glossary = [], opts = {}) {
  if (!Array.isArray(sourceSegments) || !Array.isArray(results)) {
    throw new Error("scoreTranslation requires arrays for sourceSegments and results");
  }
  const targetLang = String(opts.targetLang ?? "vi").toLowerCase();

  const seenCount = new Map();
  const resultById = new Map();
  const repeatedIds = [];

  for (const r of results) {
    const id = String(r.id);
    const prev = seenCount.get(id) ?? 0;
    seenCount.set(id, prev + 1);
    if (prev === 1) repeatedIds.push(id);
    if (!resultById.has(id)) resultById.set(id, r);
  }

  const missingIds = [];
  const needsReview = [];
  let termTotal = 0;
  let termHits = 0;

  for (const seg of sourceSegments) {
    const id = String(seg.id);
    const srcText = String(seg.text ?? "").trim();
    const res = resultById.get(id);
    const outText = String(res?.text ?? "").trim();

    if (!res || !outText || res.status === "FAILED" || res.status === "STALE") {
      missingIds.push(id);
      needsReview.push({ id, reasons: ["MISSING_OR_FAILED_SEGMENT"] });
      continue;
    }

    const reasons = [];
    // 1. Number & currency preservation check (strip matched glossary pairs so e.g. 四号站台 -> Sân ga số 4 doesn't false-positive)
    let srcForNums = srcText;
    let outForNums = outText;
    for (const g of glossary) {
      const sTerm = String(g.sourceTerm ?? "").trim();
      const tTerm = String(g.targetTerm ?? "").trim();
      if (sTerm && tTerm && srcForNums.toLowerCase().includes(sTerm.toLowerCase()) && outForNums.toLowerCase().includes(tTerm.toLowerCase())) {
        srcForNums = srcForNums.replaceAll(sTerm, " ");
        outForNums = outForNums.replaceAll(tTerm, " ");
      }
    }
    const srcNums = extractNumbers(srcForNums);
    const outNums = extractNumbers(outForNums);
    if (srcNums && srcNums !== outNums) {
      reasons.push(`NUMBER_MISMATCH(${srcNums}->${outNums || "none"})`);
    }

    // 2. Foreign script leakage when target is Vietnamese
    if (targetLang === "vi" && FOREIGN_SCRIPT_RE.test(outText)) {
      reasons.push("FOREIGN_SCRIPT_LEAK");
    }

    // 3. Negation polarity inversion check
    if (targetLang === "vi" && NEGATIVE_SRC_RE.test(srcText) && !NEGATIVE_VI_RE.test(outText)) {
      reasons.push("POSSIBLE_NEGATION_INVERSION");
    }

    // 4. Unchanged copy check when source is non-Vietnamese
    if (targetLang === "vi" && seg.lang && seg.lang !== "vi" && srcText === outText && /\p{L}/u.test(srcText)) {
      reasons.push("UNTRANSLATED_COPY");
    }

    // 5. Locked glossary occurrence-level scoring (count every occurrence per segment)
    const srcLow = srcText.toLowerCase();
    const outLow = outText.toLowerCase();
    for (const g of glossary) {
      const sTerm = String(g.sourceTerm ?? "").trim();
      const tTerm = String(g.targetTerm ?? "").trim();
      if (!sTerm || !tTerm) continue;
      if (srcLow.includes(sTerm.toLowerCase())) {
        termTotal += 1;
        if (outLow.includes(tTerm.toLowerCase())) {
          termHits += 1;
        } else {
          reasons.push(`GLOSSARY_MISS(${sTerm}=>${tTerm})`);
        }
      }
    }

    if (reasons.length > 0) {
      needsReview.push({ id, reasons });
    }
  }

  const glossaryHitRate = termTotal > 0 ? termHits / termTotal : 1;

  return {
    expectedCount: sourceSegments.length,
    receivedCount: results.length,
    missingIds,
    repeatedIds,
    termHits,
    termTotal,
    glossaryHitRate,
    needsReview,
    passedThreshold:
      missingIds.length === 0 &&
      repeatedIds.length === 0 &&
      glossaryHitRate >= 0.98 &&
      !needsReview.some((n) => n.reasons.includes("POSSIBLE_NEGATION_INVERSION") || n.reasons.includes("FOREIGN_SCRIPT_LEAK")),
  };
}

/**
 * Deterministic 20-term glossary + 10-chapter + 4-language (ZH/JA/KO/EN -> VI) G03 corpus.
 */
export function buildG03Corpus() {
  const glossary = [
    { sourceTerm: "An", targetTerm: "An", pronounRule: "chị/em với Minh" },
    { sourceTerm: "Minh", targetTerm: "Minh", pronounRule: "em/chị với An" },
    { sourceTerm: "brass ticket", targetTerm: "vé đồng" },
    { sourceTerm: "铜票", targetTerm: "vé đồng" },
    { sourceTerm: "真鍮の切符", targetTerm: "vé đồng" },
    { sourceTerm: "황동 표", targetTerm: "vé đồng" },
    { sourceTerm: "Platform 4", targetTerm: "Sân ga số 4" },
    { sourceTerm: "四号站台", targetTerm: "Sân ga số 4" },
    { sourceTerm: "4番ホーム", targetTerm: "Sân ga số 4" },
    { sourceTerm: "4번 승강장", targetTerm: "Sân ga số 4" },
    { sourceTerm: "Carriage 2", targetTerm: "Toa số 2" },
    { sourceTerm: "Iron Bridge", targetTerm: "Cầu Sắt" },
    { sourceTerm: "Station Master Hai", targetTerm: "Trực ga Hải" },
    { sourceTerm: "00:17", targetTerm: "00:17" },
    { sourceTerm: "Amber Watch", targetTerm: "Đồng hồ Hổ phách" },
    { sourceTerm: "Red Scarf", targetTerm: "Khăn đỏ cổ tay" },
    { sourceTerm: "Signal Box", targetTerm: "Trạm tín hiệu" },
    { sourceTerm: "Flood River", targetTerm: "Sông Lũ" },
    { sourceTerm: "Night Express", targetTerm: "Chuyến tàu Đêm" },
    { sourceTerm: "Old Radio", targetTerm: "Bộ đàm cũ" },
  ];

  const multilingualSamples = [
    { id: "ml-zh-01", lang: "zh-CN", text: "不要把铜票交给四号站台的陌生人，费用是500元。", refVi: "Đừng giao vé đồng cho người lạ ở Sân ga số 4, chi phí là 500 tệ." },
    { id: "ml-ja-01", lang: "ja", text: "4番ホームで真鍮の切符を落とさないで。時刻は00:17だ。", refVi: "Đừng làm rơi vé đồng ở Sân ga số 4. Lúc đó là 00:17." },
    { id: "ml-ko-01", lang: "ko", text: "4번 승강장에서 황동 표를 절대 잃어버리지 마. 3200원 남았어.", refVi: "Tuyệt đối đừng làm mất vé đồng ở Sân ga số 4. Còn lại 3200 won." },
    { id: "ml-en-01", lang: "en", text: "An must not drop the brass ticket at Platform 4 before 00:17; Station Master Hai locked Carriage 2.", refVi: "An không được làm rơi vé đồng tại Sân ga số 4 trước 00:17; Trực ga Hải đã khóa Toa số 2." },
  ];

  const chapters = Array.from({ length: 10 }, (_, idx) => {
    const num = idx + 1;
    const split = num >= 9 ? "holdout" : "dev";
    const relationshipNote = num >= 5 ? "Minh chuyển từ gọi xa cách sang tin cậy hoàn toàn (chị/em)" : "Cảnh giác ban đầu";
    return {
      chapterNumber: num,
      id: `v43-g03-ch-${String(num).padStart(2, "0")}`,
      split,
      relationshipNote,
      segments: [
        {
          id: `ch${num}-s1`,
          lang: "en",
          text: `Chapter ${num}: An checked the brass ticket at Platform 4 at 00:17 near the Iron Bridge.`,
        },
        {
          id: `ch${num}-s2`,
          lang: "en",
          text: `Minh spoke through the Old Radio from Carriage 2: "Do not open the Signal Box without ${num * 100} coins."`,
        },
      ],
    };
  });

  return { glossary, multilingualSamples, chapters };
}
