import { checkTranslation, paragraphs } from "@/lib/translation-quality";
import { buildContext } from "@/lib/story-context";
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { verifyChapterAccess } from '@/lib/auth-utils';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { askGemini } from '@/lib/gemini';
import { SmartFreeTranslator } from '@/lib/manga-translator/nmt-translator';
import {
  preprocessBeforeTranslation,
  postprocessAfterTranslation,
  splitTextIntoSafeChunks,
} from '@/lib/text-preprocessor';
import { detectLanguageQuick } from '@/lib/translate-utils';
import {
  getCachedChapterTranslation, getChapterText,
  saveCachedChapterTranslation,
} from '@/lib/chapter-translation-cache';

const staleMessage = {success:false,code:"STALE_TRANSLATION",error:"Nguồn hoặc từ điển đã thay đổi. Hãy dịch lại.",message:"Nguồn hoặc từ điển đã thay đổi. Hãy dịch lại."};

const TARGET_LANG_LABELS: Record<string, string> = {
  vi: "Tiếng Việt (Vietnamese)",
  en: "English",
  ja: "日本語 (Japanese)",
  ko: "한국어 (Korean)",
  zh: "简体中文 (Simplified Chinese)",
  "zh-CN": "简体中文 (Simplified Chinese)",
  "zh-TW": "繁體中文 (Traditional Chinese)",
  fr: "Français (French)",
  de: "Deutsch (German)",
  es: "Español (Spanish)",
  ru: "Русский (Russian)",
  th: "ภาษาไทย (Thai)",
  id: "Bahasa Indonesia",
};

function detectContentLanguage(text: string): string {
  if (!text) return 'auto';
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(text)) {
    return /[書籤節點錄關燈傳說們記億層層還實際體術師鍵]/.test(text) ? 'zh-TW' : 'zh-CN';
  }
  // [V37-H15] Dùng bộ dấu ĐẶC TRƯNG Tiếng Việt (tránh nhận nhầm Pháp/Tây Ban Nha/Anh có dấu thành vi)
  const detected = detectLanguageQuick(text);
  if (detected === 'vi' || detected === 'th' || detected === 'ru' || detected === 'de' || detected === 'es' || detected === 'fr') {
    return detected;
  }
  return 'auto';
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ chapterId: string }> }
) {
  const { chapterId } = await params;

  const access = await verifyChapterAccess(chapterId);
  if (!access.allowed) {
    return NextResponse.json(
      { error: access.message },
      { status: access.reason === 'NOT_FOUND' ? 404 : access.reason === 'UNAUTHORIZED' ? 401 : 403 }
    );
  }

  const encoder = new TextEncoder();

  // Đọc body gửi từ client (targetLang, sourceLang, force, mode: 'nmt' | 'ai', previewOnly)
  let targetLang = 'vi';
  let sourceLang = 'auto';
  let forceRefresh = false;
  let translateMode: 'nmt' | 'ai' = 'nmt';
  let previewOnly = false;

  const ALLOWED_LANGS = new Set(["vi", "en", "ja", "ko", "zh", "zh-cn", "zh-tw", "fr", "de", "es", "ru", "th", "id"]);
  try {
    const body = await request.json().catch(() => ({}));
    if (body.targetLang && typeof body.targetLang === "string") {
      const cand = body.targetLang.trim().toLowerCase();
      if (ALLOWED_LANGS.has(cand)) {
        targetLang = cand === "zh-cn" ? "zh-CN" : cand === "zh-tw" ? "zh-TW" : cand;
      }
    }
    if (body.sourceLang && typeof body.sourceLang === "string") sourceLang = body.sourceLang.slice(0, 12);
    if (body.force) forceRefresh = true;
    if (body.mode === 'ai') translateMode = 'ai';
    if (body.previewOnly === true) previewOnly = true;
  } catch {}

  // Bảo vệ quota AI & chống spam dịch lặp
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id as string | undefined;
  const userRole = Number((session?.user as any)?.role || 0);

  if (translateMode === 'ai' && !session?.user) {
    return NextResponse.json(
      { error: 'Vui lòng đăng nhập để sử dụng chế độ dịch AI ngữ cảnh.' },
      { status: 401 }
    );
  }

  // Chỉ Admin/Manager mới được ép bỏ qua cache DB (force: true)
  if (forceRefresh && userRole < 1) {
    forceRefresh = false;
  }

  const rlKey = `translate:${userId || getClientIp(request)}`;
  const rl = checkRateLimit(rlKey, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Bạn thao tác dịch quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  // Nhánh Pre-Translate ngầm đoạn mở đầu (~1,200 ký tự, 0 tốn quota Gemini, 0 ghi DB) để đổi ngôn ngữ & Audio có sẵn tức thì!
  if (previewOnly) {
    try {
      const chapter = await getChapterText(chapterId);
      if (!chapter) {
        return NextResponse.json({ error: 'Không tìm thấy chương truyện.' }, { status: 404 });
      }
      const sourceText =
        chapter.contentOriginal;
      if (!sourceText.trim()) {
        return NextResponse.json({ success: false }, { status: 400 });
      }
      if (chapter.authored && targetLang === "vi") return NextResponse.json({success:true,title:chapter.title,previewContent:sourceText.slice(0,1400)});
      // [V19-DB] Kiểm tra cache đa ngôn ngữ trong DB trước khi gọi NMT (trả về 0ms!)
      if (!forceRefresh && sourceLang === 'auto') {
        const cachedMulti = await getCachedChapterTranslation(chapter, targetLang, translateMode);
        if (cachedMulti) {
          return NextResponse.json({
            success: true,
            cached: true,
            title: (cachedMulti.title || chapter.title || '').trim(),
            previewContent: postprocessAfterTranslation(cachedMulti.content).slice(0, 1800),
          });
        }
      }
      const detectedLang = detectContentLanguage(sourceText.slice(0, 1200));
      const effectiveSource = sourceLang === 'auto' ? detectedLang : sourceLang;
      if (effectiveSource === targetLang && effectiveSource !== 'auto') {
        return NextResponse.json({ success: true, title: chapter.title, previewContent: sourceText.slice(0, 1400) });
      }
      const cleaned = preprocessBeforeTranslation(sourceText, chapter.title);
      const previewSlice = cleaned.slice(0, 1250);
      try {
        const [trTitle, trBody] = await SmartFreeTranslator.translateTexts(
          [chapter.title || '', previewSlice],
          effectiveSource,
          targetLang
        );
        if(checkTranslation([previewSlice],[trBody],targetLang).length) throw Error("Thiếu bản dịch thử.");
        return NextResponse.json({
          success: true,
          title: (trTitle || chapter.title || '').trim(),
          previewContent: postprocessAfterTranslation(trBody || ''),
        });
      } catch {
        // [V18-Fix3] Fallback AI khi mọi kênh NMT miễn phí tạm bị rate-limit (kèm targetLang cho QualityGate)
        const fallbackBody = await askGemini(
          `Dịch đoạn tiểu thuyết sau sang '${targetLang}', chỉ trả về bản dịch thuần túy:\n\n${previewSlice}`,
          [],
          { targetLang }
        ).catch(() => null);
        // A speculative preview can be unavailable. Keep the original readable
        // and leave the cache empty so an explicit translation can retry.
        if (!fallbackBody || checkTranslation([previewSlice], [fallbackBody], targetLang).length) {
          return NextResponse.json({ success: false, reason: 'preview_unavailable' });
        }
        return NextResponse.json({
          success: true,
          title: (chapter.title || '').trim(),
          previewContent: postprocessAfterTranslation(fallbackBody || previewSlice),
        });
      }
    } catch {
      return NextResponse.json({ success: false }, { status: 500 });
    }
  }

  // ═══ [V18-GĐ4] Bắt request.signal + ReadableStream.cancel() để dừng ngay Gemini/NMT khi client ngắt/đổi ngôn ngữ ═══
  try {
    let closed = false;
    const onAbort = () => {
      closed = true;
    };
    request.signal?.addEventListener?.("abort", onAbort, { once: true });

    const stream = new ReadableStream({
      cancel() {
        closed = true;
      },
      async start(controller) {
        const send = (obj: object) => {
          if (closed || request.signal?.aborted) return;
          try {
            controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
          } catch {
            closed = true;
          }
        };
        const safeClose = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {}
        };

        try {
          send({ status: "connected", msg: `NMT Batch Translator Active (${sourceLang} -> ${targetLang})` });

          const chapter = await getChapterText(chapterId);
          if (!chapter) throw new Error("Không tìm thấy chương truyện này.");

          const sourceText = sourceLang === "vi" && chapter.contentTranslated
            ? chapter.contentTranslated : chapter.contentOriginal;
          if (!sourceText || sourceText.trim().length === 0) {
            throw new Error("Nội dung chương trống, không thể dịch.");
          }

          // Nhận diện tự động nếu là 'auto'
          const detectedLang = detectContentLanguage(sourceText.slice(0, 1500));
          const effectiveSourceLang = sourceLang === 'auto' ? detectedLang : sourceLang;

          const segmentId = (idx:number) => [chapter.id,chapter.contentRevision,chapter.glossaryRevision,idx].join(":");
          const invalid = (source:string[], output:string[]) => checkTranslation(source,output,targetLang).length>0;

          // Nếu ngôn ngữ đích trùng với ngôn ngữ nguồn
          if ((chapter.authored && targetLang === 'vi') || (effectiveSourceLang === targetLang && effectiveSourceLang !== 'auto')) {
            send({ status: "title_translated", title: chapter.title });
            send({ chunk: sourceText, progress: 100, done:true });
            safeClose();
            return;
          }

          // [V19-DB] Cache đa ngôn ngữ trên SQL Server: phân tách rõ NMT vs AI để user thường nâng cấp lên AI được ngay!
          const originalLength = chapter.contentOriginal.length;
          if (!forceRefresh && sourceLang === 'auto') {
            const cachedMulti = await getCachedChapterTranslation(chapter, targetLang, translateMode);
            if (cachedMulti && (originalLength === 0 || cachedMulti.content.length > originalLength * 0.2)) {
              const cleanedMulti = postprocessAfterTranslation(cachedMulti.content);
              send({ status: "title_translated", title: cachedMulti.title || chapter.title, cached: true, mode: translateMode });
              send({ chunk: cleanedMulti, progress: 100, done: true, cached: true });
              safeClose();
              return;
            }
          }

          // ═══ TIỀN XỬ LÝ VĂN BẢN (PREPROCESS) ═══
          const cleanedText = preprocessBeforeTranslation(sourceText, chapter.title);
          if (cleanedText.length < 5) throw new Error("Nội dung chương quá ngắn hoặc không hợp lệ.");

          // ═══ CHẾ ĐỘ DỊCH NGỮ CẢNH NHÂN VẬT AI + TỪ ĐIỂN TRUYỆN (mode === 'ai') ═══
          if (translateMode === 'ai') {
            let streamedAiChunks = 0;
            try {
              const glossaryItems = await prisma.storyGlossary.findMany({ where: { storyId: chapter.storyId } });
              // [V43.1-R05] Tích hợp thực tế buildContext(): lấy tóm tắt các chương trước (< chapterNumber, cấm spoil chương tương lai!)
              const priorChaptersRaw = await prisma.chapter.findMany({
                where: { storyId: chapter.storyId, chapterNumber: { lt: chapter.chapterNumber } },
                orderBy: { chapterNumber: 'desc' },
                take: 4,
                select: { id: true, chapterNumber: true, title: true, contentTranslated: true, contentOriginal: true },
              });
              const storyCtx = buildContext(
                chapter.storyId,
                chapter.id,
                [],
                `${effectiveSourceLang}->${targetLang}`,
                {
                  currentChapterNumber: chapter.chapterNumber,
                  revision: {
                    contentRevision: chapter.contentRevision,
                    glossaryRevision: chapter.glossaryRevision,
                    editRevision: 1,
                  },
                  glossary: glossaryItems.map((g) => ({
                    storyId: chapter.storyId,
                    sourceTerm: g.sourceTerm,
                    targetTerm: g.targetTerm,
                    pronounRule: g.pronounRule,
                    approved: true,
                  })),
                  chapterSummaries: priorChaptersRaw.map((pc) => ({
                    storyId: chapter.storyId,
                    chapterId: pc.id,
                    chapterNumber: pc.chapterNumber,
                    summary: `${pc.title}: ${(pc.contentTranslated || pc.contentOriginal || "").slice(0, 220).replace(/\s+/g, " ")}`,
                  })),
                  maxContextChars: 1100,
                }
              );
              const glossaryPairs = storyCtx.terms.map((t) => ({ sourceTerm: t.sourceTerm, targetTerm: t.targetTerm }));
              let rescuedByNmt = false;
              const isViTarget = targetLang === 'vi';
              const targetLabel = TARGET_LANG_LABELS[targetLang] || targetLang;
              const priorContextBlock = storyCtx.priorSummary
                ? `NGỮ CẢNH CÁC CHƯƠNG TRƯỚC (CHỈ ĐỂ ĐỒNG NHẤT MẠCH & XƯNG HÔ, KHÔNG DỊCH LẠI):\n${storyCtx.priorSummary}\n`
                : '';
              const glossaryText =
                storyCtx.terms.length > 0
                  ? isViTarget
                    ? `BẢNG GLOSSARY & XƯNG HÔ BẮT BUỘC:\n${storyCtx.terms
                        .map((g) => `  - ${g.sourceTerm} => ${g.targetTerm}${g.pronounRule ? ` (${g.pronounRule})` : ''}`)
                        .join('\n')}\n`
                    : `SERIES PROPER NOUNS LORE (transliterate naturally into ${targetLabel}, do NOT output Vietnamese diacritics):\n${storyCtx.terms
                        .map((g) => `  - ${g.sourceTerm}`)
                        .join('\n')}\n`
                  : '';

              let aiTranslatedTitle = chapter.title || "";
              if (chapter.title && chapter.title.trim()) {
                const tLang = detectContentLanguage(chapter.title);
                if (tLang !== targetLang) {
                  try {
                    const [resTitle] = await SmartFreeTranslator.translateTexts(
                      [chapter.title],
                      tLang === 'auto' ? effectiveSourceLang : tLang,
                      targetLang
                    );
                    if (resTitle && resTitle.trim()) aiTranslatedTitle = resTitle.trim();
                  } catch {}
                }
              }
              send({ status: "title_translated", title: aiTranslatedTitle, contextChapters: priorChaptersRaw.length });

              const aiSystemPrompt = isViTarget
                ? `Bạn là dịch giả tiểu thuyết chuyên nghiệp sang Tiếng Việt.\n- Dùng văn phong văn học mượt mà, giữ đồng nhất đại từ xưng hô nhân vật theo ngữ cảnh.\n- TUYỆT ĐỐI KHÔNG để sót bất kỳ chữ Hán hay chữ ngoại ngữ gốc nào chưa dịch.\n${priorContextBlock}${glossaryText}Chỉ trả về duy nhất bản dịch Tiếng Việt hoàn chỉnh, không thêm bình luận.`
                : `You are a professional literary novel translator into ${targetLabel}.\n- Translate naturally with consistent character voice and pronouns.\n- NEVER leave untranslated source script characters.\n${priorContextBlock}${glossaryText}Return ONLY the pure translated text in ${targetLabel}, without commentary.`;

              const chunks = splitTextIntoSafeChunks(cleanedText, 1400);
              const translatedParts: string[] = [];
              let prevTail = '';
              let paragraphIndex=0;

              const hb = setInterval(() => {
                if (!closed) {
                  send({ keepalive: true });
                }
              }, 15_000);
              try {
                for (let idx = 0; idx < chunks.length; idx++) {
                  if (closed || request.signal?.aborted) break;
                  const userChunkPrompt = prevTail
                    ? `[NGỮ CẢNH ĐOẠN TRƯỚC — CHỈ THAM KHẢO XƯNG HÔ, KHÔNG DỊCH LẠI]:\n${prevTail}\n\n[ĐOẠN CẦN DỊCH]:\n${chunks[idx]}`
                    : chunks[idx];
                  let translatedPart = "";
                  let chunkProvider = "";
                  try {
                    translatedPart = await askGemini(userChunkPrompt, [], {
                      systemPrompt: aiSystemPrompt,
                      targetLang,
                      maxOutputTokens: 2400,
                      onProvider: (p) => { chunkProvider = p; },
                    });
                  } catch (chunkAiErr) {
                    if (streamedAiChunks === 0) throw chunkAiErr;
                    const rescueParas = chunks[idx].split(/\r?\n+/).filter(Boolean);
                    const rescued = await SmartFreeTranslator.translateTexts(rescueParas, effectiveSourceLang, targetLang);
                    rescuedByNmt = true;
                    chunkProvider = "nmt_fallback";
                    translatedPart = rescued.join("\n\n");
                  }
                  if (closed || request.signal?.aborted) break;
                  const inputs=paragraphs(chunks[idx]);
                  if(checkTranslation(inputs,paragraphs(translatedPart),targetLang,glossaryPairs).length>0) {
                    send({error:"Đoạn dịch AI chưa đủ hoặc cần kiểm tra nghĩa.",failedIds:inputs.map((_,i)=>segmentId(paragraphIndex+i)),provider:chunkProvider || null});
                    safeClose();
                    return;
                  }
                  const segmentIds=inputs.map(()=>segmentId(paragraphIndex++));
                  const cleanPart = postprocessAfterTranslation(translatedPart);
                  translatedParts.push(cleanPart);
                  streamedAiChunks++;
                  prevTail = cleanPart.slice(-300);
                  send({
                    chunk: cleanPart + (idx < chunks.length - 1 ? "\n\n" : ""),
                    segmentIds,
                    provider: chunkProvider || null,
                    progress: Math.min(99,Math.round(((idx + 1) / chunks.length) * 100)),
                  });
                }
              } finally {
                clearInterval(hb);
              }

              if (closed || request.signal?.aborted) {
                safeClose();
                return;
              }
              if (translatedParts.length === chunks.length && translatedParts.length > 0) {
                const aiFullContent = translatedParts.join("\n\n");
                const result = await saveCachedChapterTranslation(chapter, targetLang, aiTranslatedTitle, rescuedByNmt || sourceLang!=='auto' ? "" : aiFullContent, "ai");
                send(result === "stale" ? staleMessage : {chunk:"",progress:100,done:true,mode:rescuedByNmt ? "ai + nmt" : "ai"});
              }
              safeClose();
              return;
            } catch (aiErr) {
              if (closed || request.signal?.aborted || streamedAiChunks > 0) {
                send({error:"Chưa hoàn tất bản dịch AI. Hãy thử lại."});
                safeClose();
                return;
              }
              console.warn("[Translate AI Mode fallback to NMT]:", (aiErr as any)?.message);
            }
          }

          // ═══ DỊCH TIÊU ĐỀ CHƯƠNG ═══
          let translatedTitle = chapter.title || "";
          if (chapter.title && chapter.title.trim().length > 0) {
            const titleLang = detectContentLanguage(chapter.title);
            if (titleLang !== targetLang) {
              try {
                const [resTitle] = await SmartFreeTranslator.translateTexts(
                  [chapter.title],
                  titleLang === 'auto' ? effectiveSourceLang : titleLang,
                  targetLang
                );
                if (resTitle && resTitle.trim()) {
                  translatedTitle = resTitle.trim();
                }
              } catch (err: any) {
                console.warn("[Translate] Lỗi dịch tiêu đề, giữ nguyên gốc:", err.message);
              }
            }
          }
          send({ status: "title_translated", title: translatedTitle });

          // ═══ DỊCH NỘI DUNG THEO LÔ (NMT BATCHING) ═══
          const rawParagraphs = cleanedText
            .split(/\r?\n+/)
            .map((p) => p.trim())
            .filter((p) => p.length > 0);

          if (rawParagraphs.length === 0) {
            throw new Error("Không tìm thấy đoạn văn nào để dịch.");
          }

          const BATCH_SIZE = 15; // 15 đoạn mỗi lượt để dịch mượt mà và nhanh chóng
          const allTranslatedParagraphs: string[] = [];
          const totalBatches = Math.ceil(rawParagraphs.length / BATCH_SIZE);
          let succeededBatches = 0;
          let failedBatches = 0;
          let rescuedByAI = false;

          for (let i = 0; i < rawParagraphs.length; i += BATCH_SIZE) {
            if (closed || request.signal?.aborted) break;
            const batch = rawParagraphs.slice(i, i + BATCH_SIZE);
            const segmentIds=batch.map((_,offset)=>segmentId(i+offset));
            const progress = Math.min(99, Math.round(((i + batch.length) / rawParagraphs.length) * 100));

            try {
              const batchResult = await SmartFreeTranslator.translateTexts(
                batch,
                effectiveSourceLang,
                targetLang
              );
              if (closed || request.signal?.aborted) break;

              const badIdxs = checkTranslation(batch, batchResult, targetLang);
              if (badIdxs.length === 0) {
                succeededBatches++;
                allTranslatedParagraphs.push(...batchResult);
                send({
                  segmentIds, chunk: batchResult.join("\n\n") + "\n\n",
                  progress,
                });
              } else if (batchResult.length === batch.length && badIdxs.length <= 5) {
                // Giữ nguyên các đoạn NMT đã dịch đúng, CHỈ gửi đúng 1–5 đoạn lỗi sang AI cứu hộ (prompt gọn, không dính 413!)
                const merged = [...batchResult];
                const badSource = badIdxs.map((idx) => batch[idx]);
                try {
                  const aiFixText = await askGemini(
                    `Dịch chính xác từng đoạn sau sang '${targetLang}' (giữ đúng ${badSource.length} dòng tương ứng, giữ đủ số liệu và phủ định, không sót chữ gốc, chỉ trả về bản dịch thuần túy):\n\n${badSource.join("\n\n")}`,
                    [],
                    { targetLang }
                  );
                  if (closed || request.signal?.aborted) break;
                  const fixedLines = aiFixText ? paragraphs(aiFixText) : [];
                  if (fixedLines.length === badIdxs.length) {
                    badIdxs.forEach((origIdx, k) => {
                      const cand = fixedLines[k]?.trim();
                      if (cand) merged[origIdx] = cand;
                    });
                    rescuedByAI = true;
                  }
                } catch {
                  // Nếu AI cứu hộ tạm lỗi, kiểm tra tiếp xem bản NMT có bị sót ký tự ngoại ngữ nặng hay không
                }
                if (closed || request.signal?.aborted) break;
                const stillHardBroken = merged.some((line, idx) => {
                  const t = (line || "").trim();
                  if (!t || (/\p{L}/u.test(batch[idx]) && t === batch[idx].trim())) return true;
                  if (targetLang === "vi" && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(t)) return true;
                  return false;
                });
                if (!stillHardBroken) {
                  succeededBatches++;
                  allTranslatedParagraphs.push(...merged);
                  send({
                    segmentIds, chunk: merged.join("\n\n") + "\n\n",
                    progress,
                  });
                } else {
                  throw Error("Lô dịch thiếu hoặc sai nghĩa.");
                }
              } else {
                throw Error("Lô dịch thiếu hoặc sai nghĩa.");
              }
            } catch (batchErr: any) {
              if (closed || request.signal?.aborted) break;
              // [V18-Fix3] Thử cứu hộ batch qua AI (kèm targetLang cho QualityGate) trước khi đành giữ nguyên text gốc
              try {
                const aiBatchText = await askGemini(
                  `Dịch đoạn tiểu thuyết sau sang '${targetLang}'. Giữ nguyên xuống dòng giữa các đoạn. Chỉ trả về bản dịch thuần túy:\n\n${batch.join("\n\n")}`,
                  [],
                  { targetLang }
                );
                if (closed || request.signal?.aborted) break;
                if (aiBatchText && !invalid(batch,paragraphs(aiBatchText))) {
                  rescuedByAI = true;
                  succeededBatches++;
                  allTranslatedParagraphs.push(aiBatchText.trim());
                  send({
                    segmentIds, chunk: aiBatchText.trim() + "\n\n",
                    progress,
                  });
                } else {
                  throw batchErr;
                }
              } catch {
                if (closed || request.signal?.aborted) break;
                failedBatches++;
                console.warn(`[Translate] Lỗi batch ${i}, giữ nguyên text gốc:`, batchErr.message);
                allTranslatedParagraphs.push(...batch);
                send({
                  failedIds:segmentIds, original:true, chunk: batch.join("\n\n") + "\n\n",
                  progress,
                });
              }
            }

            // [V18-GĐ4] Rút ngắn nghỉ cố định 300ms -> 40ms cho tốc độ stream mượt hơn gấp 5 lần
            if (i + BATCH_SIZE < rawParagraphs.length && !closed) {
              await new Promise((r) => setTimeout(r, 40));
            }
          }

          if (closed || request.signal?.aborted) {
            safeClose();
            return;
          }

          const fullResult = allTranslatedParagraphs.join("\n\n");
          const finalContent = postprocessAfterTranslation(fullResult);

          // [V34-B26] Chỉ lưu cache DB khi 100% batch dịch thành công — tránh đầu độc cache bằng chương lỗi lẫn chữ ngoại ngữ!
          const isCompleteTranslation =
            totalBatches > 0 && failedBatches === 0 && succeededBatches === totalBatches;

          if (isCompleteTranslation && finalContent.length > cleanedText.length * 0.2) {
            const result = await saveCachedChapterTranslation(chapter, targetLang, translatedTitle, rescuedByAI || sourceLang!=='auto' || translateMode!=='nmt' ? "" : finalContent);
            send(result === "stale" ? staleMessage : {chunk:"",progress:100,done:true,mode:rescuedByAI ? "nmt + ai" : "nmt"});
          } else {
            send({error:"Bản dịch chưa đầy đủ. Hãy thử lại."});
          }
          safeClose();
        } catch (e: any) {
          console.error("[Translate] Translation Error:", e.message);
          send({ error: e.message });
          safeClose();
        } finally {
          request.signal?.removeEventListener?.("abort", onAbort);
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
      },
    });
  } catch (error: any) {
    console.error("[Translate Route Error]:", error);
    return NextResponse.json({ error: "Không thể dịch chương truyện lúc này. Vui lòng thử lại." }, { status: 500 });
  }
}
