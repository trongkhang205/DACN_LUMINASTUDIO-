import { askGemini, getLastAIProviderUsed } from "@/lib/gemini";
import {
  extractVoicePronounBible,
  formatContinuityLedgerForPrompt,
  formatVoiceBibleForPrompt,
  type LivingContinuityLedger,
  updateContinuityLedgerFromPage,
  type VoicePronounBible,
} from "@/lib/studio/mangaka-director";

export type PromptInputKind = "short_idea" | "explicit_pages" | "multi_chapter_brief";

export interface ArcCharacterSpec {
  name: string;
  group: "canon" | "oc" | "unknown";
  descriptionVi: string;
}

export interface ArcChapterSpec {
  chapterNumber: number;
  title: string;
  summaryVi: string;
  colorToneVi: string;
  targetPages: number;
}

export interface ParsedMetaArcPlan {
  seriesTitle: string;
  totalChapters: number;
  pagesPerChapter: number;
  panelsPerPage: number;
  pacingNoteVi: string;
  characters: ArcCharacterSpec[];
  chapters: ArcChapterSpec[];
  seriesBibleVi: string;
  voiceBible?: VoicePronounBible;
}

/**
 * [V32-1] Phân loại chính xác 3 dạng đầu vào của ô Prompt:
 * - "explicit_pages": Đã có sẵn các mốc `TRANG 1:` / `TRANG 2:` -> giữ nguyên cơ chế cắt trang cũ.
 * - "multi_chapter_brief": Đề cương / chỉ thị biên kịch nhiều chương (như mẫu Avatar 4 Chương) -> kích hoạt Arc Planner.
 * - "short_idea": 1 câu ý tưởng bình thường -> giữ nguyên cơ chế 1-Prompt cũ 100%.
 */
export function detectMetaArcPrompt(rawPrompt: string): {
  kind: PromptInputKind;
  detectedChapters: number;
  detectedExplicitPages: number;
  confidence: "high" | "medium" | "low";
} {
  const clean = (rawPrompt || "").replace(/\r\n/g, "\n").trim();
  if (!clean) {
    return { kind: "short_idea", detectedChapters: 0, detectedExplicitPages: 0, confidence: "low" };
  }

  // 1) Kiểm tra kịch bản đã chia sẵn TRANG 1, TRANG 2... (bỏ qua đề cương tổng hợp có nhiều CHƯƠNG 1..N!)
  const chapterNums = new Set<number>();
  const chapRegex = /(?:^|\n)\s*(?:#{1,4}\s*)?[-+*•]?\s*(?:\*\*)?(?:CHƯƠNG|CHAPTER)\s+(\d+)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = chapRegex.exec(clean)) !== null) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 30) {
      chapterNums.add(n);
    }
  }

  const lower = clean.toLowerCase();
  const hasBriefSections =
    /(thông số tổng quan|đề cương cốt truyện|mạch cốt truyện|hồ sơ nhân vật cố định|quy tắc nhân vật|yêu cầu định dạng|yêu cầu đầu ra|storyboard artist|biên kịch truyện tranh|ràng buộc chất lượng)/i.test(
      lower
    );

  // Nếu có >= 2 Chương (CHƯƠNG 1..N) -> ưu tiên phân loại multi_chapter_brief kể cả khi đề cương có liệt kê `- **Trang 1 (Khung 1-4)**`!
  if (chapterNums.size >= 2 && clean.length >= 300) {
    return {
      kind: "multi_chapter_brief",
      detectedChapters: chapterNums.size,
      detectedExplicitPages: 0,
      confidence: "high",
    };
  }

  const explicitPageMatches = clean.match(/(?:^|\n)\s*(?:#{1,4}\s*)?(?:TRANG|PAGE)\s+\d+\b/gi) || [];
  if (explicitPageMatches.length >= 2) {
    return {
      kind: "explicit_pages",
      detectedChapters: 1,
      detectedExplicitPages: explicitPageMatches.length,
      confidence: "high",
    };
  }

  if (hasBriefSections && clean.length >= 450) {
    return {
      kind: "multi_chapter_brief",
      detectedChapters: Math.max(1, chapterNums.size),
      detectedExplicitPages: 0,
      confidence: "medium",
    };
  }

  return {
    kind: "short_idea",
    detectedChapters: chapterNums.size,
    detectedExplicitPages: explicitPageMatches.length,
    confidence: "low",
  };
}

/**
 * [V32-1] Bóc tách thuần cấu trúc (deterministic < 5ms, 0% ảo giác) các thông số cốt lõi
 * từ 1 bản Prompt Đề cương Dài tập (Tên truyện, Số trang/chương, Tông màu từng chương,
 * Nhân vật Canon/OC và Đề cương từng Chương 1..N).
 */
export function parseMetaArcBrief(rawPrompt: string): ParsedMetaArcPlan {
  const clean = (rawPrompt || "").replace(/\r\n/g, "\n").trim();

  // 1) Tên tập truyện (hỗ trợ cả `Tên tập truyện: ...` lẫn `mang tên: "..."`)
  const titleMatch =
    clean.match(/(?:^|\n)\s*[-+*•]?\s*(?:Tên tập truyện|Tên bộ truyện|Tên truyện|Title)\s*[:：]\s*(.+)/i) ||
    clean.match(/mang\s+tên\s*[:：]\s*[“"]([^”"\n]{3,120})[”"]\s*(?:\(([^)\n]{2,60})\))?/i);
  const seriesTitle = (
    titleMatch?.[2]
      ? `${titleMatch[1].trim()} (${titleMatch[2].trim()})`
      : titleMatch?.[1] || "Ngoại Truyện Dài Tập AI"
  )
    .replace(/\*\*/g, "")
    .trim()
    .slice(0, 140);

  // 2) Độ dài mỗi chương (số trang) & số khung/trang
  const totalPagesMatch = clean.match(/TỔNG\s*CỘNG\s*(\d+)\s*TRANG/i);
  const totalChapsHintMatch = clean.match(/(\d+)\s*CHƯƠNG/i);
  const pagesMatch =
    clean.match(/Độ dài mỗi chương\s*[:：]\s*(\d+)\s*trang/i) ||
    clean.match(/(\d+)\s*trang\s*(?:mỗi|\/)\s*chương/i);
  const inferredPagesPerChap =
    pagesMatch?.[1]
      ? Number(pagesMatch[1])
      : totalPagesMatch?.[1] && totalChapsHintMatch?.[1] && Number(totalChapsHintMatch[1]) > 0
      ? Math.round(Number(totalPagesMatch[1]) / Number(totalChapsHintMatch[1]))
      : 4;
  const pagesPerChapter = Math.max(1, Math.min(6, inferredPagesPerChap || 4));

  const panelsMatch = clean.match(/Mỗi trang\s*(?:từ\s*)?(\d+)\s*(?:đến|-|–)\s*(\d+)\s*khung/i);
  const totalPanelsHint = clean.match(/(\d+)\s*KHUNG\s*TRANH/i);
  const inferredPanelsPerPage =
    panelsMatch?.[1]
      ? Number(panelsMatch[1])
      : totalPanelsHint?.[1] && totalPagesMatch?.[1] && Number(totalPagesMatch[1]) > 0
      ? Math.round(Number(totalPanelsHint[1]) / Number(totalPagesMatch[1]))
      : 4;
  const panelsPerPage = Math.max(3, Math.min(6, inferredPanelsPerPage || 4));

  // 3) Nhịp điệu
  const pacingMatch = clean.match(/(?:^|\n)\s*[-+*•]?\s*Nhịp điệu\s*[:：]\s*(.+)/i);
  const pacingNoteVi = (pacingMatch?.[1] || "").trim().slice(0, 320);

  // 4) Tông màu riêng từng chương (dòng `+ Chương X: ...`)
  const toneByChapter = new Map<number, string>();
  const toneRegex = /(?:^|\n)\s*[+\-•*]\s*Chương\s+(\d+)\s*[:：]\s*(.+)/gi;
  let tm: RegExpExecArray | null;
  while ((tm = toneRegex.exec(clean)) !== null) {
    const chNum = Number(tm[1]);
    const val = (tm[2] || "").trim();
    if (chNum >= 1 && chNum <= 30 && val && !toneByChapter.has(chNum)) {
      toneByChapter.set(chNum, val.slice(0, 260));
    }
  }

  // 5) Trích xuất Dàn Nhân Vật (hỗ trợ cả mẫu `QUY TẮC NHÂN VẬT` gạch đầu dòng lẫn `### 1. HỒ SƠ NHÂN VẬT CỐ ĐỊNH` đánh số nhiều dòng con!)
  const characters: ArcCharacterSpec[] = [];
  const charBlockMatch = clean.match(
    /(?:HỒ SƠ NHÂN VẬT(?:\s+CỐ ĐỊNH)?|QUY TẮC NHÂN VẬT|NHÂN VẬT CHÍNH|DÀN NHÂN VẬT)[^\n]*(?:\n={3,})?([\s\S]*?)(?=\n={3,}\s*\n\s*\d+\.|\n---\s*\n\s*#{2,3}\s*\d+\.|\n\s*#{2,3}\s*2\.|\n\s*3\.\s*ĐỀ CƯƠNG|$)/i
  );
  if (charBlockMatch) {
    const charBlockText = charBlockMatch[1] || charBlockMatch[0];
    // 5a) Mẫu đánh số Markdown nhiều dòng con: `1. **Kael (Nam, 19 tuổi – ...):**\n   - ...\n   - ...`
    const numberedRe =
      /(?:^|\n)\s*\d+\.\s*\*\*([^*(\n]{2,48})(?:\s*\(([^)\n]{2,100})\))?\s*[:：]?\*\*\s*[:：]?([\s\S]*?)(?=\n\s*\d+\.\s*\*\*|$)/g;
    let nm: RegExpExecArray | null;
    while ((nm = numberedRe.exec(charBlockText)) !== null) {
      const name = nm[1].replace(/[:：]\s*$/, "").trim();
      const roleNote = (nm[2] || "").trim();
      const body = (nm[3] || "").replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
      if (name && body.length >= 12) {
        characters.push({
          name,
          group: "oc",
          descriptionVi: `${roleNote ? `(${roleNote}) ` : ""}${body}`.slice(0, 620),
        });
      }
    }

    // 5b) Mẫu gạch đầu dòng chuẩn (`- Aang: ...` / `- Ông lão Hàn (68 tuổi): ...`)
    if (characters.length === 0) {
      let currentGroup: "canon" | "oc" | "unknown" = "unknown";
      const lines = charBlockText.split("\n");
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (/canon|nhân vật chính/i.test(line) && !line.startsWith("-")) {
          currentGroup = "canon";
          continue;
        }
        if (/\boc\b|nhân vật mới|original character/i.test(line) && !line.startsWith("-")) {
          currentGroup = "oc";
          continue;
        }
        const cm = line.match(/^[-*•]\s*([^:：]{2,48})\s*[:：]\s*(.+)$/);
        if (cm) {
          const name = cm[1].replace(/\*\*/g, "").trim();
          const desc = cm[2].trim();
          if (
            name &&
            desc.length >= 12 &&
            !/^(tên tập truyện|cấu trúc|độ dài|tông màu|nhịp điệu|chương\s+\d+)/i.test(name)
          ) {
            characters.push({
              name,
              group: currentGroup,
              descriptionVi: desc.slice(0, 480),
            });
          }
        }
      }
    }
  }

  // 6) Trích xuất Đề cương từng Chương (hỗ trợ cả `ĐỀ CƯƠNG CỐT TRUYỆN` lẫn `### 3. MẠCH CỐT TRUYỆN` với `#### CHƯƠNG 1: ...`)
  const outlineBlockMatch = clean.match(
    /(?:ĐỀ CƯƠNG CỐT TRUYỆN|MẠCH CỐT TRUYỆN)[^\n]*(?:\n={3,})?([\s\S]*?)(?=\n={3,}\s*\n\s*\d+\.|\n\s*4\.\s*YÊU CẦU|$)/i
  );
  const outlineText = outlineBlockMatch ? (outlineBlockMatch[1] || outlineBlockMatch[0]) : clean;

  const chapterHeaderRegex =
    /(?:^|\n)\s*(?:#{1,4}\s*)?[-*•]?\s*(?:\*\*)?Chương\s+(\d+)\s*(?:\(([^)]+)\)|[:：]\s*([^\n]+))?\s*[:：]?\s*/gi;
  const chapterAnchors: Array<{ num: number; title: string; colorTone: string; start: number; bodyStart: number }> = [];
  let cm2: RegExpExecArray | null;
  while ((cm2 = chapterHeaderRegex.exec(outlineText)) !== null) {
    const num = Number(cm2[1]);
    let rawTitle = (cm2[2] || cm2[3] || `Chương ${num}`).replace(/\*\*/g, "").replace(/[:：]\s*$/, "").trim();
    let inlineTone = "";
    const toneInTitle = rawTitle.match(/\((?:Bối cảnh|Tông màu)\s*[:：]\s*([^)]+)\)/i);
    if (toneInTitle) {
      inlineTone = toneInTitle[1].trim();
      rawTitle = rawTitle.replace(toneInTitle[0], "").trim();
    }
    if (num >= 1 && num <= 30 && !chapterAnchors.some((a) => a.num === num)) {
      chapterAnchors.push({
        num,
        title: rawTitle || `Chương ${num}`,
        colorTone: inlineTone,
        start: cm2.index,
        bodyStart: cm2.index + cm2[0].length,
      });
    }
  }

  const chapters: ArcChapterSpec[] = [];
  for (let i = 0; i < chapterAnchors.length; i++) {
    const cur = chapterAnchors[i];
    const nextStart = i + 1 < chapterAnchors.length ? chapterAnchors[i + 1].start : outlineText.length;
    const rawBody = outlineText.slice(cur.bodyStart, nextStart);
    // Đếm đúng số mốc Trang con nằm trong chương này (vd `- **Trang 1 (Khung 1–4)**`)
    const subPages = rawBody.match(/(?:^|\n)\s*[-*•]\s*(?:\*\*)?Trang\s+\d+/gi) || [];
    const body = rawBody
      .replace(/\s*\n\s*/g, " ")
      .replace(/^[:：\-\s]+/, "")
      .trim();
    chapters.push({
      chapterNumber: cur.num,
      title: cur.title || `Chương ${cur.num}`,
      summaryVi: body.slice(0, 1600) || `Diễn biến chính của Chương ${cur.num}: ${cur.title}`,
      colorToneVi: toneByChapter.get(cur.num) || cur.colorTone || "",
      targetPages: subPages.length >= 1 && subPages.length <= 6 ? subPages.length : pagesPerChapter,
    });
  }

  if (chapters.length === 0) {
    chapters.push({
      chapterNumber: 1,
      title: "Chương 1: Mở Đầu",
      summaryVi: clean.slice(0, 1000),
      colorToneVi: toneByChapter.get(1) || "",
      targetPages: pagesPerChapter,
    });
  }

  chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);

  // 7) Lập Series Bible cô đọng giữ mạch nhất quán xuyên suốt các chương
  const charLines = characters
    .slice(0, 8)
    .map((c) => `- ${c.name}: ${c.descriptionVi.slice(0, 160)}`)
    .join("\n");
  const seriesBibleVi = [
    `Tập truyện: ${seriesTitle}`,
    pacingNoteVi ? `Nhịp điệu: ${pacingNoteVi}` : "",
    charLines ? `Nhân vật:\n${charLines}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 2200);

  const voiceBible = extractVoicePronounBible(
    clean,
    characters.map((c) => ({ name: c.name, personality: c.descriptionVi }))
  );

  return {
    seriesTitle,
    totalChapters: chapters.length,
    pagesPerChapter,
    panelsPerPage,
    pacingNoteVi,
    characters,
    chapters,
    seriesBibleVi,
    voiceBible,
  };
}

function buildFallbackChapterScript(
  arcPlan: ParsedMetaArcPlan,
  chapter: ArcChapterSpec,
  pagesCount: number,
  panelsPerPage: number
): string {
  const sentences = chapter.summaryVi
    .split(/(?<=[.!?;])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 6);
  const perPage = Math.max(1, Math.ceil(sentences.length / pagesCount));
  const leadChar = arcPlan.characters[0]?.name || "Nhân vật chính";
  const secondChar = arcPlan.characters[1]?.name || "Đồng đội";

  const pagesOut: string[] = [];
  for (let p = 0; p < pagesCount; p++) {
    const chunk = sentences.slice(p * perPage, (p + 1) * perPage).join(" ") || chapter.summaryVi;
    const shots = ["Toàn cảnh – Góc cao", "Trung cảnh – Ngang tầm mắt", "Cận cảnh – Góc nghiêng", "Khung lớn – Góc thấp kịch tính"];
    const pageLines = [`### TRANG ${p + 1}: ${chapter.title} (Phần ${p + 1}/${pagesCount})`];
    for (let k = 0; k < panelsPerPage; k++) {
      const shot = shots[k % shots.length];
      pageLines.push(
        `* **Khung ${k + 1} (${shot}):**`,
        `  - **Hình ảnh & Hành động:** ${chunk} Tông màu chủ đạo: ${chapter.colorToneVi || "tương phản điện ảnh sắc nét"}.`,
        k === 0
          ? `  - **Lời dẫn (Hộp thoại vuông):** "${chunk.slice(0, 95)}"`
          : `  - **${k % 2 === 1 ? leadChar : secondChar} (dứt khoát):** "${chunk.slice(0, 80)}"`,
        `  - **SFX:** **${k === panelsPerPage - 1 ? "ẦM!!" : "VÙ..."}**`
      );
    }
    pagesOut.push(pageLines.join("\n"));
  }
  return [
    `TÊN TRUYỆN: ${arcPlan.seriesTitle}`,
    `CHƯƠNG ${chapter.chapterNumber}: ${chapter.title}`,
    chapter.colorToneVi ? `Tông màu chủ đạo: ${chapter.colorToneVi}` : "",
    "",
    ...pagesOut,
  ]
    .filter((line) => line !== undefined)
    .join("\n\n");
}

/**
 * [V32-1] Sinh kịch bản điện ảnh chi tiết cho 1 Chương (TRANG 1 -> TRANG N)
 * dựa đúng trên ArcPlan đã bóc tách + Tóm tắt Chương trước để giữ mạch liền lạc 100%.
 * Chia lô 2-3 trang/lượt nếu chương >= 4 trang để KHÔNG BAO GIỜ bị cắt cụt token!
 */
/**
 * [V32-1b] Chuẩn hóa đầu ra từ model Local 4B:
 * - Nếu model lỡ trả JSON kiểu `{"TRANG 1": {...}}` trên 1 dòng -> tự động chuyển thành Markdown `### TRANG 1:` chuẩn để cắt trang chính xác 100%!
 * - Làm sạch placeholder literal `**ÂM THANH IN ĐẬM**` nếu model chép nguyên mẫu.
 */
export function normalizeArcScriptChunk(raw: string): string {
  let text = (raw || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  // Bóc các block JSON bị model nhả ra thay vì Markdown (`{"TRANG 1": {...}}`)
  if (/"TRANG\s+\d+"/i.test(text)) {
    const outBlocks: string[] = [];
    const pageObjRegex = /\{\s*"TRANG\s+(\d+)"\s*:\s*\{([\s\S]*?)\}\s*\}/gi;
    let matchedAny = false;
    let m: RegExpExecArray | null;
    while ((m = pageObjRegex.exec(text)) !== null) {
      matchedAny = true;
      const pNum = m[1];
      const inner = m[2];
      const extractField = (keyPat: RegExp): string => {
        const fm = inner.match(keyPat);
        return fm ? fm[1].replace(/\\"/g, '"').replace(/\\n/g, "\n").trim() : "";
      };
      const action = extractField(/"Hình ảnh[^"]*"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
      const dialogue = extractField(/"Lời thoại[^"]*"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
      const sfx = extractField(/"SFX[^"]*"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
      outBlocks.push(
        [
          `### TRANG ${pNum}: Diễn biến Trang ${pNum}`,
          action ? `* **Khung 1–4 (Cảnh & Hành động):** ${action}` : "",
          dialogue ? `  - **Lời thoại / Lời dẫn:** ${dialogue}` : "",
          sfx ? `  - **SFX:** ${sfx}` : "",
        ]
          .filter(Boolean)
          .join("\n")
      );
    }
    if (matchedAny) {
      text = outBlocks.join("\n\n");
    }
  }

  // Đảm bảo mọi mốc `TRANG N` đều xuống dòng chuẩn `### TRANG N:`
  text = text
    .replace(/\*\*ÂM THANH IN ĐẬM\*\*\s*[–\-:]?\s*/gi, "")
    .replace(/([^\n#])\s*(#{1,4}\s*TRANG\s+\d+)/gi, "$1\n\n$2")
    .trim();

  return text;
}

export async function generateArcChapterScript(input: {
  arcPlan: ParsedMetaArcPlan;
  chapterNumber: number;
  previousChapterSummary?: string;
  previousLedger?: LivingContinuityLedger | null;
  scriptQualityMode?: "mangaka_hybrid" | "local_offline";
  pagesCount?: number;
  panelsPerPage?: number;
}): Promise<{
  chapterNumber: number;
  title: string;
  scriptText: string;
  detectedPages: number;
  summaryVi: string;
  nextLedger: LivingContinuityLedger;
  scriptModelUsed: string;
}> {
  const { arcPlan } = input;
  const chapter =
    arcPlan.chapters.find((c) => c.chapterNumber === input.chapterNumber) || arcPlan.chapters[0];
  const pagesCount = Math.max(1, Math.min(6, input.pagesCount || chapter.targetPages || arcPlan.pagesPerChapter || 4));
  const panelsPerPage = Math.max(3, Math.min(5, input.panelsPerPage || arcPlan.panelsPerPage || 4));

  const castSummary = arcPlan.characters
    .slice(0, 8)
    .map((c) => `- ${c.name}: ${c.descriptionVi.slice(0, 260)}`)
    .join("\n");

  const voiceBible =
    arcPlan.voiceBible ||
    extractVoicePronounBible(
      arcPlan.seriesBibleVi,
      arcPlan.characters.map((c) => ({ name: c.name, personality: c.descriptionVi }))
    );
  const voiceBlock = formatVoiceBibleForPrompt(voiceBible);
  const ledgerBlock = formatContinuityLedgerForPrompt(input.previousLedger);
  const prevBlock = ledgerBlock
    ? ledgerBlock
    : input.previousChapterSummary
    ? `TÓM TẮT DIỄN BIẾN CHƯƠNG TRƯỚC (bắt buộc nối mạch tự nhiên):\n"${input.previousChapterSummary.slice(0, 600)}"`
    : "";

  // Sinh theo 2 lô gọn (khi >= 3 trang: Trang 1..ceil(N/2) và phần còn lại) để KHÔNG BAO GIỜ bị cắt chữ ở Trang 3-5!
  const splitAt = pagesCount >= 3 ? Math.ceil(pagesCount / 2) : pagesCount;
  const ranges: Array<{ from: number; to: number }> =
    splitAt < pagesCount
      ? [
          { from: 1, to: splitAt },
          { from: splitAt + 1, to: pagesCount },
        ]
      : [{ from: 1, to: pagesCount }];

  const generatedChunks: string[] = [];
  let rollingContext = prevBlock;
  const useCloudFirst = input.scriptQualityMode !== "local_offline";

  for (const range of ranges) {
    const pageListText = Array.from({ length: range.to - range.from + 1 })
      .map((_, i) => `TRANG ${range.from + i}`)
      .join(", ");

    const prompt = [
      `Bạn là Đạo diễn hành động (Storyboard Artist) và Biên kịch Manga/Webtoon chuyên nghiệp bậc thầy.`,
      `Hãy viết kịch bản truyện tranh chi tiết, giàu nhịp thở điện ảnh bằng Tiếng Việt cho:`,
      `- Tập truyện: ${arcPlan.seriesTitle}`,
      `- CHƯƠNG ${chapter.chapterNumber}: ${chapter.title} (Tổng ${pagesCount} trang, mỗi trang ĐÚNG ${panelsPerPage} khung).`,
      chapter.colorToneVi ? `- Tông màu & ánh sáng bắt buộc của Chương ${chapter.chapterNumber}: ${chapter.colorToneVi}` : "",
      castSummary ? `- Hồ sơ nhân vật cố định (giữ đúng ngoại hình, vết thương/áo rách, vũ khí & tính cách):\n${castSummary}` : "",
      voiceBlock,
      `- Đề cương nội dung Chương ${chapter.chapterNumber}:\n${chapter.summaryVi}`,
      rollingContext,
      ``,
      `NHIỆM VỤ LƯỢT NÀY: Viết đầy đủ từ ${pageListText} (KHÔNG viết sang chương khác, KHÔNG bỏ qua trang nào).`,
      `QUY TẮC MANGAKA BẮT BUỘC:`,
      `1. CHỈ VIẾT MARKDOWN THUẦN (TUYỆT ĐỐI KHÔNG TRẢ VỀ JSON, KHÔNG DÙNG DẤU { }).`,
      `2. 4 NHỊP THỞ CHIẾN ĐẤU: Khi đánh nhau, luân phiên [Hít sâu/Cận mắt/Tụ lực] -> [Xuất chiêu/Đường quyền góc nghiêng] -> [Va chạm Splash tràn khung] -> [Thở dốc/Dư chấn/Hơi nước]. GIỮ NGUYÊN dấu vết áo rách, bùn, máu, nứt giáp sang khung sau!`,
      `3. KHOẢNG LẶNG & THOẠI TUNG-HỨNG: Mỗi trang hãy có 1 khung im lặng (chỉ hành động + SFX, không nhét thoại thừa). Khung có đối thoại phải trả lời trực tiếp câu trước, bám chặt BẢNG XƯNG HÔ, CẤM thoại sáo rỗng hay tả lại cảnh hình đã vẽ.`,
      `4. QUY TẮC TRỤC 180°: Ghi rõ nhân vật nào ở bên TRÁI nhìn sang PHẢI và nhân vật nào ở bên PHẢI nhìn sang TRÁI.`,
      `ĐỊNH DẠNG BẮT BUỘC CHO MỖI TRANG:`,
      `### TRANG [Số]: [Tên trang ngắn gọn]`,
      `* **Khung [Số] ([Cỡ khung] – [Góc máy]):**`,
      `  - **Hình ảnh & Hành động:** Mô tả rõ tư thế, nhịp thở, hướng nhìn Trái/Phải, vũ khí/dị tượng, vết thương/áo rách, ánh sáng.`,
      `  - **Lời thoại / Lời dẫn:** Ghi rõ tên nhân vật (giọng điệu/thì thầm/hét/thở dốc) hoặc *(Khung im lặng)* nếu để hình tự nói.`,
      `  - **SFX:** **RÀO... RÀO...** / **KENG—!** / **RẦM!!**`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const part = await askGemini(prompt, [], {
        temperature: 0.52,
        maxOutputTokens: 2800,
        targetLang: "vi",
        preferredLocalModel: process.env.OLLAMA_MODEL || "lumina-story:4b",
        priorityOverride: useCloudFirst ? "cloud_first" : "local_first",
        forceLocalOnly: !useCloudFirst,
        cloudBudgetMs: useCloudFirst ? 8_000 : undefined,
      });
      const trimmed = normalizeArcScriptChunk(part || "");
      if (trimmed.length >= 160 && /TRANG\s+\d+/i.test(trimmed)) {
        generatedChunks.push(trimmed);
        rollingContext = `PHẦN VỪA VIẾT CỦA CHƯƠNG ${chapter.chapterNumber} (hãy viết nối tiếp trực tiếp từ câu thoại & dấu vết cuối đây sang các trang còn lại, KHÔNG lặp lại cảnh trước):\n${trimmed.slice(-900)}`;
      }
    } catch {
      // Fallback sẽ bù ngay bên dưới nếu LLM lỗi
    }
  }

  let finalScript = "";
  if (generatedChunks.length > 0) {
    const header = [
      `TÊN TRUYỆN: ${arcPlan.seriesTitle}`,
      `CHƯƠNG ${chapter.chapterNumber}: ${chapter.title}`,
      chapter.colorToneVi ? `Tông màu chủ đạo: ${chapter.colorToneVi}` : "",
      "",
    ]
      .filter((l) => l !== undefined)
      .join("\n");
    finalScript = normalizeArcScriptChunk(`${header}\n${generatedChunks.join("\n\n")}`);
  } else {
    finalScript = buildFallbackChapterScript(arcPlan, chapter, pagesCount, panelsPerPage);
  }

  const foundPages = (finalScript.match(/(?:^|\n)\s*(?:#{1,4}\s*)?TRANG\s+\d+/gi) || []).length;
  if (foundPages < pagesCount && generatedChunks.length > 0) {
    // [V37-M33] Bảo toàn toàn bộ trang Batch 1 đã sinh đẹp bằng LLM — chỉ bù đúng các trang còn thiếu từ fallback!
    const presentPageNums = new Set<number>(
      Array.from(finalScript.matchAll(/(?:^|\n)\s*(?:#{1,4}\s*)?TRANG\s+(\d+)/gi)).map((m) => Number(m[1]))
    );
    const fallbackFull = buildFallbackChapterScript(arcPlan, chapter, pagesCount, panelsPerPage);
    const fbSections = fallbackFull.split(/(?=(?:^|\n)###\s*TRANG\s+\d+)/gi).filter((s) => /###\s*TRANG\s+\d+/i.test(s));
    const supplements: string[] = [];
    for (const sec of fbSections) {
      const m = sec.match(/###\s*TRANG\s+(\d+)/i);
      const pNum = m ? Number(m[1]) : 0;
      if (pNum >= 1 && pNum <= pagesCount && !presentPageNums.has(pNum)) {
        supplements.push(sec.trim());
      }
    }
    if (supplements.length > 0) {
      finalScript = normalizeArcScriptChunk(`${finalScript}\n\n${supplements.join("\n\n")}`);
    }
  } else if (foundPages === 0) {
    finalScript = buildFallbackChapterScript(arcPlan, chapter, pagesCount, panelsPerPage);
  }

  const finalDetectedPages = Math.max(
    1,
    (finalScript.match(/(?:^|\n)\s*(?:#{1,4}\s*)?TRANG\s+\d+/gi) || []).length
  );

  // [V35-G2] Rút ra Sổ Trí Nhớ Sống THẬT từ chính phần cuối kịch bản vừa viết (2 câu thoại cuối + tình huống cuối)!
  const tailText = finalScript.slice(-1400);
  const extractedQuotes = Array.from(tailText.matchAll(/\*\*([^*\n:]{1,36})(?:\s*\([^)]*\))?\s*[:：]?\*\*\s*[:：]?\s*[“"]([^”"\n]{4,160})[”"]/g))
    .map((qm) => ({ speaker: qm[1].trim(), text: qm[2].trim() }))
    .slice(-2);
  const lastActionMatches = Array.from(tailText.matchAll(/Hình ảnh & Hành động\*\*\s*[:：]?\s*([^\n]{10,220})/gi));
  const lastActionLine = lastActionMatches.length > 0 ? lastActionMatches[lastActionMatches.length - 1][1].trim() : "";

  const nextLedger = updateContinuityLedgerFromPage(input.previousLedger, {
    title: `Chương ${chapter.chapterNumber}: ${chapter.title}`,
    episodeSummaryVi: `Chương ${chapter.chapterNumber} (${chapter.title}): ${lastActionLine || chapter.summaryVi.slice(0, 240)}`,
    environmentAnchorEn: chapter.colorToneVi,
    panels: [
      {
        sceneDescriptionVi: lastActionLine || chapter.summaryVi.slice(0, 240),
        bubbles: extractedQuotes.map((q) => ({ speaker: q.speaker, text: q.text, shape: "oval" })),
      },
    ],
  });

  const realSummaryVi = [
    `Chương ${chapter.chapterNumber} (${chapter.title}):`,
    lastActionLine ? `Kết thúc tại: ${lastActionLine.slice(0, 200)}.` : chapter.summaryVi.slice(0, 220),
    extractedQuotes.length > 0
      ? `Thoại cuối: ${extractedQuotes.map((q) => `${q.speaker}: "${q.text}"`).join(" / ")}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    chapterNumber: chapter.chapterNumber,
    title: chapter.title,
    scriptText: finalScript,
    detectedPages: finalDetectedPages,
    summaryVi: realSummaryVi.slice(0, 480),
    nextLedger,
    scriptModelUsed: getLastAIProviderUsed(),
  };
}
