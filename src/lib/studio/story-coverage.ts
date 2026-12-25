export type LengthControlMode = "fixed" | "flexible" | "open";

export type CoverageBeatStatus = "pending" | "covered" | "omitted_by_author";

export interface SourceRange {
  start: number;
  end: number;
}

export interface ExtractedSourceBeat {
  beatId: string;
  order: number;
  labelVi: string;
  excerptVi: string;
  sourceRange: SourceRange;
  detectedTimeVi?: string;
  detectedQuantitiesVi: string[];
  hasNegation: boolean;
}

export interface CoverageEntry {
  beatId: string;
  order: number;
  labelVi: string;
  excerptVi: string;
  sourceRange: SourceRange | null;
  pageIds: string[];
  plannedPages: number[];
  status: CoverageBeatStatus;
}

export interface StoryCoverageLedger {
  version: 1;
  sourceVersion: string;
  hasSourceText: boolean;
  lengthMode: LengthControlMode;
  entries: CoverageEntry[];
  coveredCount: number;
  omittedCount: number;
  pendingCount: number;
  adaptedRatio: number;
  remainingBeatIds: string[];
  staleReason?: string | null;
}

export interface LengthAllocationPlan {
  mode: LengthControlMode;
  targetPages: number;
  beatCount: number;
  omissionCandidates: Array<{ beatId: string; order: number; excerptVi: string; reasonVi: string }>;
  recommendedRange: { minPages: number; recommendedPages: number; maxPages: number };
  suggestedBreakPoints: Array<{ afterBeatId: string; afterPage: number; reasonVi: string }>;
  unresolvedHooksVi: string[];
  needsAuthorExpansionPrompt: boolean;
  autoRunExtraGpu: false;
  forceStoryEnding: false;
}

export interface RosterCharacterInput {
  id: string;
  name: string;
  alias?: string | null;
  role?: string | null;
  relationVi?: string;
  pronounRuleVi?: string;
  outfitVi?: string;
  initialPropsVi?: string[];
  personality?: string | null;
  appearancePromptEn?: string | null;
}

export interface CharacterContinuityState {
  characterId: string;
  name: string;
  alias: string;
  relationVi: string;
  pronounRuleVi: string;
  outfitVi: string;
  heldPropsVi: string[];
  lostPropsVi: string[];
  injuriesVi: string[];
  source: "author_locked" | "approved_page" | "inferred";
}

export interface ContinuitySnapshot {
  projectId: string;
  upToChapterNumber: number;
  upToPageCount: number;
  locationVi: string;
  timestampVi: string;
  characters: CharacterContinuityState[];
  lastDialogueVi: { speakerId?: string; speakerName: string; text: string } | null;
  unresolvedHooksVi: string[];
}

export interface ApprovedChapterHistoryInput {
  projectId: string;
  chapterNumber: number;
  summaryVi?: string | null;
  locationVi?: string | null;
  timestampVi?: string | null;
  lastDialogueVi?: { speakerId?: string; speakerName: string; text: string } | null;
  unresolvedHooksVi?: string[];
  characterEvents?: Array<{
    characterId: string;
    outfitVi?: string;
    injuryAddedVi?: string;
    injuryHealedVi?: string;
    propAddedVi?: string;
    propLostVi?: string;
  }>;
}

export interface ContinuityAuthorLocks {
  locationVi?: string;
  timestampVi?: string;
  lastDialogueVi?: { speakerId?: string; speakerName: string; text: string } | null;
  unresolvedHooksVi?: string[];
  characterOverrides?: Record<
    string,
    Partial<
      Pick<
        CharacterContinuityState,
        "relationVi" | "pronounRuleVi" | "outfitVi" | "heldPropsVi" | "lostPropsVi" | "injuriesVi"
      >
    >
  >;
}

// Pure TypeScript FIPS 180-4 SHA-256 (client & server safe, zero node:crypto dependency)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 9 + 63) & ~63);
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

export function computeSourceVersion(sourceText: string): string {
  return sha256Hex("v40-src:" + sourceText);
}

export function computeContextFingerprint(input: {
  sourceText: string;
  lockedCharacterIds: string[];
  priorPagesRevision?: string;
}): string {
  return sha256Hex(
    JSON.stringify([
      computeSourceVersion(input.sourceText),
      [...input.lockedCharacterIds].sort(),
      input.priorPagesRevision || "",
    ])
  );
}

export function extractSourceBeats(sourceText: string): ExtractedSourceBeat[] {
  const raw = sourceText || "";
  if (!raw.trim()) return [];

  // Retain original UTF-16 offsets, including CRLF and text outside numbered lists.
  const spans: Array<{ start: number; end: number; body: string }> = [];
  let continuation = false;
  for (const line of raw.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    const text = line[0].trim();
    if (!text) { continuation = false; continue; }
    const start = line.index + line[0].indexOf(text);
    const end = start + text.length;
    const number = /^\d+[.)]\s+/.exec(text);
    const previous = spans.at(-1);
    if (previous && continuation && !number) {
      previous.end = end;
      previous.body += "\n" + text;
    } else {
      spans.push({ start, end, body: text.slice(number?.[0].length ?? 0) });
    }
    continuation = true;
  }

  return spans.map((sp, idx) => {
    const order = idx + 1;
    const beatId = `beat-${String(order).padStart(2, "0")}`;
    const timeMatch = sp.body.match(/\b\d{1,2}\s*giờ(?:\s*\d{1,2}(?:\s*phút)?)?|\b\d{1,2}h\d{2}\b/i);
    const qtyMatches = [...sp.body.matchAll(/\b\d+\s+(?:quả|bậc|nhánh|mét|viên|giây|phút|xăng-ti-mét|toa|người|thanh)(?!\p{L})/giu)].map(
      (q) => q[0]
    );
    const hasNegation = /(?:^|[^\p{L}])(không|chưa|đừng|chẳng)(?!\p{L})/iu.test(sp.body);
    return {
      beatId,
      order,
      labelVi: `Tình tiết ${order}`,
      excerptVi: sp.body.slice(0, 320),
      sourceRange: { start: sp.start, end: sp.end },
      ...(timeMatch ? { detectedTimeVi: timeMatch[0] } : {}),
      detectedQuantitiesVi: qtyMatches,
      hasNegation,
    };
  });
}

export function buildStoryCoverageLedger(input: {
  sourceText?: string | null;
  lengthMode: LengthControlMode;
  totalPages: number;
  omittedBeatIds?: string[];
  plannedSceneRanges?: Array<{ pageStart: number; pageEnd: number }>;
  committedPages?: Array<{ pageId: string; pageIndex: number; beatIds?: string[] }>;
}): StoryCoverageLedger {
  const cleanSource = input.sourceText ?? "";
  const beats = extractSourceBeats(cleanSource);
  const hasSourceText = beats.length > 0;
  const omittedSet = new Set(input.omittedBeatIds);
  const committed = new Map<string, Map<string,number>>();
  for (const page of input.committedPages ?? []) {
    for (const id of page.beatIds ?? []) {
      const pages = committed.get(id) ?? new Map<string,number>();
      pages.set(page.pageId,page.pageIndex);
      committed.set(id,pages);
    }
  }

  const activeBeats = beats.filter((b) => !omittedSet.has(b.beatId));
  const totalPages = Math.max(1, input.totalPages);

  const positions = new Map(activeBeats.map((beat,i)=>[beat.beatId,i]));
  const entries: CoverageEntry[] = beats.map((b) => {
    const pages = committed.get(b.beatId);
    const pageIds = Array.from(pages?.keys() ?? []);
    const isOmitted = !pages && omittedSet.has(b.beatId);
    let plannedPages: number[] = [];
    const pos = positions.get(b.beatId);
    if (pos !== undefined) {
      const startPage = Math.max(1, Math.min(totalPages, Math.floor((pos * totalPages) / activeBeats.length) + 1));
      const endPage = Math.max(
        startPage,
        Math.min(totalPages, Math.floor(((pos + 1) * totalPages) / activeBeats.length))
      );
      for (let p = startPage; p <= endPage; p++) plannedPages.push(p);
    }
    if (pages) plannedPages = [...new Set(pages.values())].sort((a,b)=>a-b);

    const status: CoverageBeatStatus = isOmitted
      ? "omitted_by_author"
      : pageIds.length > 0
      ? "covered"
      : "pending";

    return {
      beatId: b.beatId,
      order: b.order,
      labelVi: b.labelVi,
      excerptVi: b.excerptVi,
      sourceRange: b.sourceRange,
      pageIds,
      plannedPages,
      status,
    };
  });

  const coveredCount = entries.filter((e) => e.status === "covered").length;
  const omittedCount = entries.filter((e) => e.status === "omitted_by_author").length;
  const pendingCount = entries.filter((e) => e.status === "pending").length;
  const effectiveDenominator = Math.max(1, entries.length - omittedCount);
  const adaptedRatio = entries.length === 0 ? 0 : Number((coveredCount / effectiveDenominator).toFixed(3));

  return {
    version: 1,
    sourceVersion: computeSourceVersion(cleanSource),
    hasSourceText,
    lengthMode: input.lengthMode,
    entries,
    coveredCount,
    omittedCount,
    pendingCount,
    adaptedRatio,
    remainingBeatIds: entries.filter((e) => e.status === "pending").map((e) => e.beatId),
    staleReason: null,
  };
}

export function detectSourceEditImpact(
  previousSourceText: string,
  editedSourceText: string,
  ledger: StoryCoverageLedger
): {
  stale: boolean;
  sourceVersionChanged: boolean;
  firstChangedOffset: number | null;
  affectedBeatIds: string[];
  requiresReapproval: boolean;
  messageVi: string;
} {
  const oldVer = ledger.sourceVersion || computeSourceVersion(previousSourceText);
  const newVer = computeSourceVersion(editedSourceText);
  if (oldVer === newVer) {
    return {
      stale: false,
      sourceVersionChanged: false,
      firstChangedOffset: null,
      affectedBeatIds: [],
      requiresReapproval: false,
      messageVi: "",
    };
  }

  const a = previousSourceText || "";
  const b = editedSourceText || "";
  const minLen = Math.min(a.length, b.length);
  let firstDiff = 0;
  while (firstDiff < minLen && a[firstDiff] === b[firstDiff]) firstDiff++;

  // Every beat covering or following firstDiff in narrative order may have changed causal continuity
  const affectedBeatIds = ledger.entries
    .filter((entry) => !entry.sourceRange || entry.sourceRange.end >= firstDiff)
    .map((entry) => entry.beatId);

  return {
    stale: true,
    sourceVersionChanged: true,
    firstChangedOffset: firstDiff,
    affectedBeatIds,
    requiresReapproval: true,
    messageVi: `Văn bản nguồn đã sửa từ ký tự #${firstDiff + 1} (ảnh hưởng ${affectedBeatIds.length} tình tiết từ ${
      affectedBeatIds[0] || "đầu"
    }). Hãy duyệt lại phần bị ảnh hưởng; các trang cũ đã lưu được giữ nguyên.`,
  };
}

export function planLengthAllocation(input: {
  beats: ExtractedSourceBeat[];
  targetPages: number;
  mode: LengthControlMode;
  hasSourceText: boolean;
  openHooksVi?: string[];
}): LengthAllocationPlan {
  const { beats, targetPages, mode, hasSourceText } = input;
  const beatCount = beats.length;
  const comfortableBeatsCapacity = Math.max(1, Math.round(targetPages * 1.4));

  // Recommend ~1 page per 1.1–1.4 beats when source exists
  const recommendedPages = beatCount > 0 ? Math.max(4, Math.round(beatCount * 0.92)) : targetPages;
  const minPages = beatCount > 0 ? Math.max(4, Math.floor(beatCount * 0.65)) : Math.max(1, targetPages - 3);
  const maxPages = beatCount > 0 ? Math.max(recommendedPages + 2, Math.ceil(beatCount * 1.2)) : targetPages + 5;

  const omissionCandidates: LengthAllocationPlan["omissionCandidates"] = [];
  if (mode === "fixed" && beatCount > comfortableBeatsCapacity) {
    const excess = beatCount - comfortableBeatsCapacity;
    // Prefer transitional non-negation, non-dialogue beats in middle acts as candidates for author review (never auto-drop critical negations/numbers!)
    const transitional = beats.filter(
      (b) =>
        b.order > 1 &&
        b.order < beatCount &&
        !b.hasNegation &&
        b.detectedQuantitiesVi.length === 0 &&
        !b.detectedTimeVi
    );
    const pool = transitional;
    for (const cand of pool.slice(0, excess)) {
      omissionCandidates.push({
        beatId: cand.beatId,
        order: cand.order,
        excerptVi: cand.excerptVi,
        reasonVi: `Vượt mật độ ${targetPages} trang cố định — cần tác giả duyệt gộp hoặc chủ động lược bỏ.`,
      });
    }
  }

  const suggestedBreakPoints: LengthAllocationPlan["suggestedBreakPoints"] = [];
  if (mode === "flexible" && beatCount >= 6) {
    const midIdx = Math.floor(beatCount * 0.5) - 1;
    const climaxIdx = Math.floor(beatCount * 0.8) - 1;
    if (beats[midIdx]) {
      suggestedBreakPoints.push({
        afterBeatId: beats[midIdx].beatId,
        afterPage: Math.max(1, Math.round(recommendedPages * 0.5)),
        reasonVi: "Điểm ngắt chuyển hồi / chia đợt sản xuất an toàn giữa chương",
      });
    }
    if (beats[climaxIdx] && climaxIdx !== midIdx) {
      suggestedBreakPoints.push({
        afterBeatId: beats[climaxIdx].beatId,
        afterPage: Math.max(2, Math.round(recommendedPages * 0.8)),
        reasonVi: "Điểm ngắt cao trào trước đoạn kết mở",
      });
    }
  }

  const unresolvedHooksVi =
    mode === "open"
      ? input.openHooksVi && input.openHooksVi.length > 0
        ? [...input.openHooksVi]
        : beatCount > 0
        ? [`Tình tiết mở chờ duyệt tiếp sau ${beats.at(-1)!.beatId}: ${beats.at(-1)!.excerptVi.slice(0, 120)}`]
        : ["Mạch truyện mở đang dừng tại mốc tác giả duyệt — chưa khép kết cục."]
      : [];

  const needsAuthorExpansionPrompt =
    !hasSourceText || (mode === "open" && beatCount < Math.max(3, Math.floor(targetPages / 3)));

  return {
    mode,
    targetPages,
    beatCount,
    omissionCandidates,
    recommendedRange: { minPages, recommendedPages, maxPages },
    suggestedBreakPoints,
    unresolvedHooksVi,
    needsAuthorExpansionPrompt,
    autoRunExtraGpu: false,
    forceStoryEnding: false,
  };
}

const PROP_SYNONYMS_EN: Record<string, string[]> = {
  "đèn bão đồng": ["brass storm lantern", "storm lantern", "brass lantern"],
  "vé đồng cũ": ["old brass ticket", "brass ticket", "bronze ticket"],
  "vé đồng": ["brass ticket", "bronze ticket"],
  "máy ghi âm bạc": ["silver voice recorder", "silver recorder", "tape recorder"],
  "tuốc nơ vít bạc": ["silver screwdriver"],
  "khăn vải đỏ": ["red cloth bandage", "red bandage", "red scarf"],
};

function textMentionsLostProp(text: string, propVi: string): boolean {
  const lower = (text || "").toLowerCase();
  const cleanProp = propVi.trim().toLowerCase();
  if (!cleanProp) return false;
  // Allow explicit negation mentioning absence (e.g. "không còn đèn bão đồng", "without brass storm lantern")
  const checkTerm = (term: string) => {
    for (let idx = lower.indexOf(term); idx >= 0; idx = lower.indexOf(term, idx + term.length)) {
      const before = lower.slice(Math.max(0, idx - 60), idx);
      // "holding the lost lantern" asserts possession. A bare adjective is ambiguous.
      if (!/(?:^|\s)(?:không còn|đã mất|đánh mất|without|no longer (?:has|holds|holding)|(?:has|had) lost)\s+(?:(?:the|a|chiếc|cái|brass)\s+)*$/iu.test(before)) return true;
    }
    return false;
  };
  if (checkTerm(cleanProp)) return true;
  for (const en of PROP_SYNONYMS_EN[cleanProp] || []) {
    if (checkTerm(en.toLowerCase())) return true;
  }
  return false;
}

export function buildContinuitySnapshot(input: {
  projectId: string;
  targetChapterNumber: number;
  upToPageCount: number;
  roster: RosterCharacterInput[];
  approvedChapters?: ApprovedChapterHistoryInput[];
  currentChapterEvents?: ApprovedChapterHistoryInput["characterEvents"];
  currentLocationVi?: string;
  currentTimestampVi?: string;
  currentLastDialogueVi?: ContinuitySnapshot["lastDialogueVi"];
  authorLocks?: ContinuityAuthorLocks;
}): ContinuitySnapshot {
  // Strictly isolate to SAME projectId and strictly PRIOR chapterNumbers (< targetChapterNumber)
  const validHistory = (input.approvedChapters || [])
    .filter((ch) => ch.projectId === input.projectId && ch.chapterNumber < input.targetChapterNumber)
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  const charMap = new Map<string, CharacterContinuityState>();
  for (const r of input.roster) {
    charMap.set(r.id, {
      characterId: r.id,
      name: r.name,
      alias: r.alias || "",
      relationVi: r.relationVi || r.role || "Nhân vật trong tác phẩm",
      pronounRuleVi: r.pronounRuleVi || "Giữ xưng hô nhất quán theo vai vế",
      outfitVi: r.outfitVi || (r.appearancePromptEn || "").slice(0, 120) || "Trang phục gốc đã khóa",
      heldPropsVi: [...(r.initialPropsVi || [])],
      lostPropsVi: [],
      injuriesVi: [],
      source: "inferred",
    });
  }

  let locationVi = "";
  let timestampVi = "";
  let lastDialogueVi: ContinuitySnapshot["lastDialogueVi"] = null;
  let unresolvedHooksVi: string[] = [];

  const applyEvents = (events?: ApprovedChapterHistoryInput["characterEvents"]) => {
    for (const ev of events || []) {
      const state = charMap.get(ev.characterId);
      if (!state) continue; // Ignore unknown or foreign-project character IDs
      state.source = "approved_page";
      if (ev.outfitVi) state.outfitVi = ev.outfitVi;
      if (ev.injuryAddedVi && !state.injuriesVi.includes(ev.injuryAddedVi)) {
        state.injuriesVi.push(ev.injuryAddedVi);
      }
      if (ev.injuryHealedVi) {
        state.injuriesVi = state.injuriesVi.filter((inj) => inj !== ev.injuryHealedVi);
      }
      if (ev.propAddedVi && !state.heldPropsVi.includes(ev.propAddedVi)) {
        state.heldPropsVi.push(ev.propAddedVi);
        state.lostPropsVi = state.lostPropsVi.filter((p) => p !== ev.propAddedVi);
      }
      if (ev.propLostVi) {
        state.heldPropsVi = state.heldPropsVi.filter((p) => p.toLowerCase() !== ev.propLostVi!.toLowerCase());
        if (!state.lostPropsVi.includes(ev.propLostVi)) {
          state.lostPropsVi.push(ev.propLostVi);
        }
      }
    }
  };

  for (const ch of validHistory) {
    if (ch.locationVi) locationVi = ch.locationVi;
    if (ch.timestampVi) timestampVi = ch.timestampVi;
    if (ch.lastDialogueVi) lastDialogueVi = ch.lastDialogueVi;
    if (ch.unresolvedHooksVi?.length) unresolvedHooksVi = [...ch.unresolvedHooksVi];
    applyEvents(ch.characterEvents);
  }

  if (input.currentLocationVi) locationVi = input.currentLocationVi;
  if (input.currentTimestampVi) timestampVi = input.currentTimestampVi;
  if (input.currentLastDialogueVi) lastDialogueVi = input.currentLastDialogueVi;
  applyEvents(input.currentChapterEvents);

  // Author locks ALWAYS take highest precedence (author_locked > approved_page > inferred)
  const locks = input.authorLocks;
  if (locks) {
    if (locks.locationVi !== undefined && locks.locationVi.trim()) locationVi = locks.locationVi.trim();
    if (locks.timestampVi !== undefined && locks.timestampVi.trim()) timestampVi = locks.timestampVi.trim();
    if (locks.lastDialogueVi !== undefined) lastDialogueVi = locks.lastDialogueVi;
    if (locks.unresolvedHooksVi !== undefined) unresolvedHooksVi = [...locks.unresolvedHooksVi];
    for (const [charId, patch] of Object.entries(locks.characterOverrides || {})) {
      const state = charMap.get(charId);
      if (!state) continue;
      if (patch.relationVi !== undefined) state.relationVi = patch.relationVi;
      if (patch.pronounRuleVi !== undefined) state.pronounRuleVi = patch.pronounRuleVi;
      if (patch.outfitVi !== undefined) state.outfitVi = patch.outfitVi;
      if (patch.heldPropsVi !== undefined) state.heldPropsVi = [...patch.heldPropsVi];
      if (patch.lostPropsVi !== undefined) state.lostPropsVi = [...patch.lostPropsVi];
      if (patch.injuriesVi !== undefined) state.injuriesVi = [...patch.injuriesVi];
      state.source = "author_locked";
    }
  }

  return {
    projectId: input.projectId,
    upToChapterNumber: input.targetChapterNumber,
    upToPageCount: input.upToPageCount,
    locationVi: locationVi || "Theo bối cảnh trang đã duyệt gần nhất",
    timestampVi: timestampVi || "Ngay sau cảnh liền trước",
    characters: [...charMap.values()],
    lastDialogueVi,
    unresolvedHooksVi,
  };
}

export function formatContinuityForPrompt(snapshot: ContinuitySnapshot): string {
  const charLines = snapshot.characters.map((c) => {
    const parts = [
      `- [${c.characterId}] ${c.name}${c.alias ? ` (${c.alias})` : ""}`,
      `quan hệ: ${c.relationVi}`,
      `xưng hô: ${c.pronounRuleVi}`,
      `trang phục: ${c.outfitVi}`,
      c.heldPropsVi.length ? `đang giữ: ${c.heldPropsVi.join(", ")}` : "",
      c.lostPropsVi.length ? `ĐÃ MẤT (CẤM VẼ/CẦM LẠI): ${c.lostPropsVi.join(", ")}` : "",
      c.injuriesVi.length ? `thương tích hiện tại: ${c.injuriesVi.join(", ")}` : "",
    ].filter(Boolean);
    return parts.join(" | ");
  });

  return [
    `SỔ LIÊN TỤC ĐÃ DUYỆT (Vị trí: ${snapshot.locationVi} · Thời gian: ${snapshot.timestampVi}):`,
    ...charLines,
    snapshot.lastDialogueVi
      ? `Lời cuối cảnh trước (${snapshot.lastDialogueVi.speakerName}): "${snapshot.lastDialogueVi.text}"`
      : "",
    snapshot.unresolvedHooksVi.length
      ? `Nút thắt đang mở (giữ mạch, không tự khép sớm): ${snapshot.unresolvedHooksVi.join(" / ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface ScriptPanelCandidate {
  index?: number;
  prompt: string;
  dialogue?: string;
  speaker?: string;
  speakerId?: string;
  castIds?: Array<string | null>;
  action?: string;
}

export function validateScriptAgainstContinuity(input: {
  expectedPanelCount: number;
  sceneCastIds: string[];
  continuity: ContinuitySnapshot;
  mustFacts?: string[];
  panels: ScriptPanelCandidate[];
}): {
  valid: boolean;
  invalidItemIndices: number[];
  reasonsByIndex: Record<number, string[]>;
  missingGlobalFacts: string[];
} {
  const reasonsByIndex: Record<number, string[]> = {};
  const addReason = (idx: number, reason: string) => {
    if (!reasonsByIndex[idx]) reasonsByIndex[idx] = [];
    reasonsByIndex[idx].push(reason);
  };

  if (!Array.isArray(input.panels) || input.panels.length !== input.expectedPanelCount) {
    addReason(0, `Sai số khung: nhận ${input.panels?.length ?? 0}, cần đúng ${input.expectedPanelCount}.`);
  }

  const allowedCast = new Set(input.sceneCastIds);
  const charById = new Map(input.continuity.characters.map((c) => [c.characterId, c]));

  const panels = Array.isArray(input.panels) ? input.panels : [];
  const texts: string[] = [];
  panels.forEach((panel, idx) => {
    if (!panel || typeof panel.prompt !== "string" ||
        [panel.dialogue,panel.speaker,panel.speakerId,panel.action].some(v=>v!==undefined && typeof v!=="string") ||
        (panel.castIds !== undefined && (!Array.isArray(panel.castIds) || panel.castIds.some(id=>id!==null && typeof id!=="string")))) {
      addReason(idx,"JSON khung không hợp lệ.");
      return;
    }
    texts.push(panel.prompt, panel.dialogue ?? "", panel.action ?? "");
    if (panel.prompt.trim().length < 5) addReason(idx,"Thiếu mô tả hành động chính.");
    const speaker = panel.speaker?.trim().toLowerCase();
    if (panel.speakerId || (speaker && panel.dialogue?.trim())) {
      const matches = input.continuity.characters.filter(c =>
        allowedCast.has(c.characterId) && (!panel.speakerId || panel.speakerId === c.characterId) &&
        (!speaker || [c.name,c.alias,c.characterId].some(name=>name?.toLowerCase()===speaker)));
      if (matches.length !== 1) addReason(idx,"Người nói ngoài cảnh hoặc trùng tên, hãy chọn theo ID.");
    }
    const panelCharIds = (panel.castIds ?? []).filter((id): id is string => id !== null);
    if (panelCharIds.some(id=>!allowedCast.has(id) || !charById.has(id))) addReason(idx,"Nhân vật ngoài cảnh.");
    for (const cid of panelCharIds) {
      const cState = charById.get(cid);
      if (!cState) continue;
      for (const lost of cState.lostPropsVi) {
        if (
          textMentionsLostProp(panel.prompt, lost) ||
          textMentionsLostProp(panel.dialogue || "", lost)
        ) {
          addReason(idx, `Nhân vật ${cState.alias || cState.name} sử dụng lại đạo cụ đã mất: "${lost}".`);
        }
      }
    }
  });

  const combinedText = texts.join("\n").toLowerCase();
  const missingGlobalFacts = (input.mustFacts || []).filter(
    (fact) => fact.trim() && !combinedText.includes(fact.trim().toLowerCase())
  );

  const invalidItemIndices = Object.keys(reasonsByIndex)
    .map(Number)
    .sort((a, b) => a - b);

  return {
    valid: invalidItemIndices.length === 0 && missingGlobalFacts.length === 0,
    invalidItemIndices,
    reasonsByIndex,
    missingGlobalFacts,
  };
}

export async function repairInvalidItemsBounded<T>(input: {
  items: T[];
  invalidIndices: number[];
  maxRetries?: number;
  regenerateItem: (index: number, current: T, attempt: number) => Promise<T>;
  validateItem: (candidate: T, index: number) => boolean;
}): Promise<{
  items: T[];
  repairedIndices: number[];
  stillInvalidIndices: number[];
  needsAuthorReview: boolean;
}> {
  const maxRetries = Math.max(0, Math.min(1, input.maxRetries ?? 1));
  const out = [...input.items];
  const repairedIndices: number[] = [];
  let remaining = [...new Set(input.invalidIndices)].filter((i) => i >= 0 && i < out.length);

  for (let attempt = 1; attempt <= maxRetries && remaining.length > 0; attempt++) {
    const nextRemaining: number[] = [];
    for (const idx of remaining) {
      const candidate = await input.regenerateItem(idx, out[idx], attempt);
      out[idx] = candidate;
      if (input.validateItem(candidate, idx)) {
        repairedIndices.push(idx);
      } else {
        nextRemaining.push(idx);
      }
    }
    remaining = nextRemaining;
  }

  return {
    items: out,
    repairedIndices,
    stillInvalidIndices: remaining,
    needsAuthorReview: remaining.length > 0,
  };
}

export type FidelityAxis =
  | "meaning"
  | "continuity"
  | "character"
  | "action"
  | "props"
  | "dialogueRhythm";
export type FidelityScore = 0 | 1 | 2;

export function evaluateStoryFidelity(input: {
  continuity: ContinuitySnapshot;
  expectedNegations?: string[];
  expectedQuantities?: string[];
  expectedTime?: string;
  sceneCastIds: string[];
  scriptPanels: Array<{
    prompt: string;
    dialogue?: string;
    speakerId?: string;
    speakerName?: string;
    castIds?: Array<string | null>;
    actionVi?: string;
  }>;
  mappedImageRequests?: Array<{
    mappedCharacterIds: string[];
    referenceImageUrls: string[];
  }>;
  secondaryReviewerScores?: Partial<Record<FidelityAxis, FidelityScore>>;
}): {
  scores: Record<FidelityAxis, FidelityScore>;
  faultLayer: "none" | "ai_generation" | "image_mapping";
  disagreements: Array<{ axis: FidelityAxis; primary: FidelityScore; secondary: FidelityScore }>;
  needsReview: boolean;
  notesVi: string[];
} {
  const notesVi: string[] = [];
  const allText = input.scriptPanels
    .map((p) => `${p.prompt} ${p.dialogue || ""} ${p.actionVi || ""}`)
    .join(" ")
    .toLowerCase();

  // 1. Meaning (0 = inverted negation / contradicted number, 1 = missing required time/quantity, 2 = accurate)
  let meaning: FidelityScore = 2;
  for (const neg of input.expectedNegations || []) {
    const cleanNeg = neg.trim().toLowerCase();
    const coreAction = cleanNeg.replace(/^(tuyệt đối\s+)?(không|chưa|đừng)\s+/i, "").trim();
    if (allText.includes(cleanNeg)) continue;
    if (coreAction && allText.includes(coreAction)) {
      meaning = 0;
      notesVi.push(`Đảo phủ định nghiêm trọng: cần "${neg}" nhưng đầu ra chứa hành động khẳng định "${coreAction}".`);
      break;
    }
    meaning = Math.min(meaning, 1) as FidelityScore;
    notesVi.push(`Thiếu mệnh đề phủ định bắt buộc: "${neg}".`);
  }
  if (meaning > 0 && input.expectedTime && !allText.includes(input.expectedTime.toLowerCase())) {
    meaning = 1;
    notesVi.push(`Thiếu mốc thời gian "${input.expectedTime}".`);
  }
  for (const qty of input.expectedQuantities || []) {
    if (meaning > 0 && !allText.includes(qty.toLowerCase())) {
      meaning = 1;
      notesVi.push(`Thiếu số lượng/đơn vị "${qty}".`);
    }
  }

  // 2. Continuity (check injuries preserved / no foreign characters)
  let continuity: FidelityScore = 2;
  for (const c of input.continuity.characters) {
    const appears = input.scriptPanels.some((p) => p.castIds?.includes(c.characterId));
    if (appears && c.injuriesVi.length > 0) {
      const mentionsInjury =
        allText.includes("khăn đỏ") ||
        allText.includes("red bandage") ||
        c.injuriesVi.some((inj) => allText.includes(inj.split(",")[0].trim().toLowerCase()));
      if (!mentionsInjury) {
        continuity = Math.min(continuity, 1) as FidelityScore;
        notesVi.push(`Chưa nhắc dấu vết thương tích của ${c.alias || c.name}: ${c.injuriesVi.join(", ")}.`);
      }
    }
  }

  // 3. Character & image mapping check
  let character: FidelityScore = 2;
  let aiFault = meaning === 0;
  let mappingFault = false;
  const allowedSet = new Set(input.sceneCastIds);

  input.scriptPanels.forEach((p, idx) => {
    for (const cid of p.castIds || []) {
      if (cid && !allowedSet.has(cid)) {
        character = 0;
        aiFault = true;
        notesVi.push(`Khung ${idx + 1} đưa nhân vật ngoài cảnh (${cid}).`);
      }
    }
    if (p.speakerId && !allowedSet.has(p.speakerId)) {
      character = 0;
      aiFault = true;
      notesVi.push(`Khung ${idx + 1} gán người nói ngoài cảnh (${p.speakerId}).`);
    }
    const mapped = input.mappedImageRequests?.[idx];
    if (mapped) {
      const expectedIds = (p.castIds || []).filter((id): id is string => Boolean(id));
      if (JSON.stringify(expectedIds) !== JSON.stringify(mapped.mappedCharacterIds)) {
        mappingFault = true;
        character = Math.min(character, 0) as FidelityScore;
        notesVi.push(
          `Lỗi ánh xạ ảnh khung ${idx + 1}: kịch bản chọn [${expectedIds.join(",")}] nhưng bộ ghép tham chiếu gắn [${mapped.mappedCharacterIds.join(",")}].`
        );
      }
    }
  });

  // 4. Action
  const action: FidelityScore = !input.scriptPanels.length ? 0 : input.scriptPanels.every((p) => p.prompt.trim().length >= 12)
    ? 2
    : input.scriptPanels.some((p) => p.prompt.trim().length >= 5)
    ? 1
    : 0;
  if (action === 0) aiFault = true;

  // 5. Props (0 if lost prop resurfaces!)
  let props: FidelityScore = 2;
  for (const p of input.scriptPanels) {
    for (const cid of p.castIds || []) {
      const cState = input.continuity.characters.find((c) => c.characterId === cid);
      if (!cState) continue;
      for (const lost of cState.lostPropsVi) {
        if (textMentionsLostProp(p.prompt, lost) || textMentionsLostProp(p.dialogue || "", lost)) {
          props = 0;
          aiFault = true;
          notesVi.push(`Đạo cụ đã mất "${lost}" xuất hiện lại ở nhân vật ${cState.alias || cState.name}.`);
        }
      }
    }
  }

  // 6. Dialogue rhythm
  const dialogues = input.scriptPanels.map((p) => (p.dialogue || "").trim()).filter(Boolean);
  let dialogueRhythm: FidelityScore = 2;
  if (new Set(dialogues.map((d) => d.toLowerCase())).size !== dialogues.length) {
    dialogueRhythm = 0;
    aiFault = true;
    notesVi.push("Lặp nguyên văn câu thoại giữa các khung.");
  } else if (dialogues.some((d) => d.split(/\s+/).length > 28 || /^#{1,3}\s*trang/i.test(d))) {
    dialogueRhythm = 1;
    notesVi.push("Câu thoại quá dài hoặc còn tiền tố markdown.");
  }

  const scores: Record<FidelityAxis, FidelityScore> = {
    meaning,
    continuity,
    character,
    action,
    props,
    dialogueRhythm,
  };

  const disagreements: Array<{ axis: FidelityAxis; primary: FidelityScore; secondary: FidelityScore }> = [];
  if (input.secondaryReviewerScores) {
    for (const axis of Object.keys(scores) as FidelityAxis[]) {
      const sec = input.secondaryReviewerScores[axis];
      if (sec !== undefined && sec !== scores[axis]) {
        disagreements.push({ axis, primary: scores[axis], secondary: sec });
      }
    }
  }

  const faultLayer: "none" | "ai_generation" | "image_mapping" = aiFault
    ? "ai_generation"
    : mappingFault
    ? "image_mapping"
    : "none";

  const needsReview =
    Object.values(scores).some((s) => s < 2) ||
    disagreements.length > 0 ||
    faultLayer !== "none";

  return {
    scores,
    faultLayer,
    disagreements,
    needsReview,
    notesVi,
  };
}
