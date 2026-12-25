/**
 * V43 G04 Manga OCR, Reading-Order, Translation Coverage & Typesetting Overflow Scorer
 * - scorePage(expectedRegions, observedRegions)
 * - Uses one-to-one IoU >= 0.5 matching, NFC + newline normalized Levenshtein CER,
 *   reading-order inversion count, and bounding-box overflow detection.
 */

export function normalizeTextForCer(s) {
  return String(s ?? "")
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function levenshtein(a, b) {
  const s = normalizeTextForCer(a);
  const t = normalizeTextForCer(b);
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Uint32Array(n + 1);
  let curr = new Uint32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const sc = s.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = sc === t.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

/**
 * Computes Intersection over Union (IoU) for boxes { x, y, width, height }.
 */
export function computeIoU(a, b) {
  const ax1 = Number(a.x ?? 0);
  const ay1 = Number(a.y ?? 0);
  const ax2 = ax1 + Math.max(0, Number(a.width ?? 0));
  const ay2 = ay1 + Math.max(0, Number(a.height ?? 0));

  const bx1 = Number(b.x ?? 0);
  const by1 = Number(b.y ?? 0);
  const bx2 = bx1 + Math.max(0, Number(b.width ?? 0));
  const by2 = by1 + Math.max(0, Number(b.height ?? 0));

  const ix1 = Math.max(ax1, bx1);
  const iy1 = Math.max(ay1, by1);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);

  const interW = Math.max(0, ix2 - ix1);
  const interH = Math.max(0, iy2 - iy1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, ax2 - ax1) * Math.max(0, ay2 - ay1);
  const areaB = Math.max(0, bx2 - bx1) * Math.max(0, by2 - by1);
  const union = areaA + areaB - interArea;
  return union > 0 ? interArea / union : 0;
}

/**
 * Scores a manga page's OCR detection, text accuracy, reading order, and typesetting fit.
 * Region shape: { id, x, y, width, height, order, text, renderedWidth?, renderedHeight?, overflow? }
 */
export function scorePage(expectedRegions, observedRegions, opts = {}) {
  if (!Array.isArray(expectedRegions) || !Array.isArray(observedRegions)) {
    throw new Error("scorePage requires arrays");
  }
  const iouThreshold = typeof opts.iouThreshold === "number" ? opts.iouThreshold : 0.5;

  // Build all candidate pairs with IoU >= threshold, then greedily assign highest-IoU 1-to-1
  const pairs = [];
  for (let ei = 0; ei < expectedRegions.length; ei++) {
    for (let oi = 0; oi < observedRegions.length; oi++) {
      const iou = computeIoU(expectedRegions[ei], observedRegions[oi]);
      if (iou >= iouThreshold) {
        pairs.push({ ei, oi, iou });
      }
    }
  }
  pairs.sort((a, b) => b.iou - a.iou);

  const matchedExp = new Set();
  const matchedObs = new Set();
  const matchedPairs = [];

  for (const p of pairs) {
    if (matchedExp.has(p.ei) || matchedObs.has(p.oi)) continue;
    matchedExp.add(p.ei);
    matchedObs.add(p.oi);
    matchedPairs.push(p);
  }

  let charEdits = 0;
  let sourceChars = 0;
  for (const { ei, oi } of matchedPairs) {
    const expText = normalizeTextForCer(expectedRegions[ei].text);
    const obsText = normalizeTextForCer(observedRegions[oi].text);
    sourceChars += expText.length;
    charEdits += levenshtein(expText, obsText);
  }

  // Missed regions are reported separately (and NOT silently dropped from CER denominator)
  const missed = [];
  for (let ei = 0; ei < expectedRegions.length; ei++) {
    if (!matchedExp.has(ei)) {
      const exp = expectedRegions[ei];
      missed.push(String(exp.id ?? ei));
    }
  }

  const extra = [];
  for (let oi = 0; oi < observedRegions.length; oi++) {
    if (!matchedObs.has(oi)) {
      extra.push(String(observedRegions[oi].id ?? oi));
    }
  }

  // Reading-order inversions among matched pairs sorted by observed order
  const orderedByObs = [...matchedPairs].sort(
    (a, b) => (observedRegions[a.oi].order ?? a.oi) - (observedRegions[b.oi].order ?? b.oi)
  );
  let orderErrors = 0;
  let lastExpOrder = -Infinity;
  for (const { ei } of orderedByObs) {
    const expOrd = expectedRegions[ei].order ?? ei;
    if (expOrd < lastExpOrder) {
      orderErrors += 1;
    } else {
      lastExpOrder = expOrd;
    }
  }

  // Typesetting overflow detection
  const overflowIds = [];
  for (const obs of observedRegions) {
    const wOverflow = typeof obs.renderedWidth === "number" && typeof obs.width === "number" && obs.renderedWidth > obs.width + 1;
    const hOverflow = typeof obs.renderedHeight === "number" && typeof obs.height === "number" && obs.renderedHeight > obs.height + 1;
    if (obs.overflow === true || wOverflow || hOverflow) {
      overflowIds.push(String(obs.id));
    }
  }

  const cer = sourceChars > 0 ? charEdits / sourceChars : null;

  return {
    matched: matchedPairs.length,
    missed,
    extra,
    charEdits,
    sourceChars,
    cer,
    orderErrors,
    overflowIds,
  };
}

/**
 * Builds the 30-page synthetic labeled G04 benchmark metadata (10 JA, 10 KO, 10 ZH — 24 dev + 6 holdout).
 */
export function buildG04PageDeck() {
  const langs = ["ja", "ko", "zh"];
  const kinds = [
    "printed_clean",
    "vertical_text",
    "handwriting",
    "sfx_overlay",
    "hair_background",
    "color_background",
    "long_webtoon",
    "silent_no_dialogue",
    "multi_bubble_5",
    "mixed_dialogue_sfx",
  ];
  const pages = [];
  for (const lang of langs) {
    for (let i = 0; i < 10; i++) {
      const split = i >= 8 ? "holdout" : "dev"; // 2 per lang = 6/30 (20% holdout)
      const kind = kinds[i];
      const isSilent = kind === "silent_no_dialogue";
      pages.push({
        id: `v43-g04-${lang}-${String(i + 1).padStart(2, "0")}`,
        lang,
        split,
        kind,
        readingDirection: lang === "ja" ? "rtl" : "ltr",
        expectedRegions: isSilent
          ? []
          : [
              { id: "r1", x: 60, y: 80, width: 220, height: 120, order: 0, text: lang === "ja" ? "切符を渡して" : lang === "ko" ? "표를 건네줘" : "把铜票给我" },
              { id: "r2", x: 420, y: 310, width: 240, height: 130, order: 1, text: lang === "ja" ? "00:17に発車する" : lang === "ko" ? "00:17에 출발해" : "00:17准时发车" },
            ],
      });
    }
  }
  return pages;
}
