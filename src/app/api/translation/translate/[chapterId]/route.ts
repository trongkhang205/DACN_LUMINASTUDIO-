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
  postprocessAfterTranslation
} from '@/lib/text-preprocessor';
import {
  getCachedChapterTranslation,
  saveCachedChapterTranslation,
} from '@/lib/chapter-translation-cache';

function detectContentLanguage(text: string): string {
  if (!text) return 'auto';
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(text)) {
    return /[書籤節點錄關燈傳說們記億層層還實際體術師鍵]/.test(text) ? 'zh-TW' : 'zh-CN';
  }
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ]/i.test(text)) {
    return 'vi';
  }
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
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

  try {
    const body = await request.json().catch(() => ({}));
    if (body.targetLang) targetLang = body.targetLang;
    if (body.sourceLang) sourceLang = body.sourceLang;
    if (body.force) forceRefresh = true;
    if (body.mode === 'ai') translateMode = 'ai';
    if (body.previewOnly === true) previewOnly = true;
  } catch (_) {}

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
      const chapter = await prisma.chapter.findUnique({ where: { id: chapterId } });
      if (!chapter) {
        return NextResponse.json({ error: 'Không tìm thấy chương truyện.' }, { status: 404 });
      }
      const sourceText =
        chapter.contentOriginal || (chapter as any).content || chapter.contentTranslated || '';
      if (!sourceText.trim()) {
        return NextResponse.json({ success: false }, { status: 400 });
      }
      // [V19-DB] Kiểm tra cache đa ngôn ngữ trong DB trước khi gọi NMT (trả về 0ms!)
      if (!forceRefresh) {
        const cachedMulti = await getCachedChapterTranslation(chapterId, targetLang);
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
        return NextResponse.json({
          success: true,
          title: (trTitle || chapter.title || '').trim(),
          previewContent: postprocessAfterTranslation(trBody || previewSlice),
        });
      } catch {
        // [V18-Fix3] Fallback Gemini khi mọi kênh NMT miễn phí tạm bị rate-limit
        const fallbackBody = await askGemini(
          `Dịch đoạn tiểu thuyết sau sang '${targetLang}', chỉ trả về bản dịch thuần túy:\n\n${previewSlice}`
        );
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

          const chapter = await prisma.chapter.findUnique({ where: { id: chapterId } });
          if (!chapter) throw new Error("Không tìm thấy chương truyện này.");

          // Xác định nội dung văn bản nguồn
          let sourceText = "";
          if (sourceLang === 'vi') {
            sourceText = chapter.contentTranslated || (chapter as any).content || chapter.contentOriginal || "";
          } else if (targetLang === 'vi') {
            sourceText = chapter.contentOriginal || (chapter as any).content || chapter.contentTranslated || "";
          } else {
            // Khi dịch sang ngôn ngữ khác (Anh, Nhật, Hàn, ...):
            // Ưu tiên bản gốc contentOriginal nếu có; nếu không thì dùng content hoặc contentTranslated
            sourceText = chapter.contentOriginal || (chapter as any).content || chapter.contentTranslated || "";
          }

          if (!sourceText || sourceText.trim().length === 0) {
            throw new Error("Nội dung chương trống, không thể dịch.");
          }

          // Nhận diện tự động nếu là 'auto'
          const detectedLang = detectContentLanguage(sourceText.slice(0, 1500));
          const effectiveSourceLang = sourceLang === 'auto' ? detectedLang : sourceLang;

          console.log(`[Translate] Chapter: ${chapter.title}, Detected: ${detectedLang}, Mode: ${effectiveSourceLang} -> ${targetLang}`);

          // Nếu ngôn ngữ đích trùng với ngôn ngữ nguồn
          if (effectiveSourceLang === targetLang && effectiveSourceLang !== 'auto') {
            send({ status: "title_translated", title: chapter.title });
            send({ chunk: sourceText, progress: 100 });
            controller.close();
            return;
          }

          // [V19-DB] Cache đa ngôn ngữ trên SQL Server: kiểm tra ChapterTranslation cho MỌI ngôn ngữ trước!
          const originalLength = (chapter.contentOriginal || (chapter as any).content || "").length;
          if (!forceRefresh) {
            const cachedMulti = await getCachedChapterTranslation(chapterId, targetLang);
            if (cachedMulti && (originalLength === 0 || cachedMulti.content.length > originalLength * 0.2)) {
              const cleanedMulti = postprocessAfterTranslation(cachedMulti.content);
              send({ status: "title_translated", title: cachedMulti.title || chapter.title, cached: true });
              send({ chunk: cleanedMulti, progress: 100, done: true, cached: true });
              safeClose();
              return;
            }
          }

          // Cache fallback: Nếu dịch sang Tiếng Việt và đã có bản dịch hợp lệ trong cột cũ Chapter.contentTranslated
          const translatedLength = chapter.contentTranslated?.length || 0;
          const hasValidViTranslation = translatedLength > 100 && (originalLength === 0 || translatedLength > originalLength * 0.3);

          if (targetLang === 'vi' && hasValidViTranslation && !forceRefresh) {
            const cachedContent = chapter.contentTranslated!;
            const cleanedCache = postprocessAfterTranslation(cachedContent);
            send({ status: "title_translated", title: chapter.title, cached: true });
            send({ chunk: cleanedCache, progress: 100, done: true, cached: true });
            safeClose();
            return;
          }

          // ═══ TIỀN XỬ LÝ VĂN BẢN (PREPROCESS) ═══
          const cleanedText = preprocessBeforeTranslation(sourceText, chapter.title);
          if (cleanedText.length < 5) throw new Error("Nội dung chương quá ngắn hoặc không hợp lệ.");

          // ═══ CHẾ ĐỘ DỊCH NGỮ CẢNH NHÂN VẬT AI + TỪ ĐIỂN TRUYỆN (mode === 'ai') ═══
          if (translateMode === 'ai') {
            try {
              const glossaryItems = await prisma.storyGlossary
                .findMany({ where: { storyId: chapter.storyId } })
                .catch(() => []);
              const glossaryText =
                glossaryItems.length > 0
                  ? `TỪ ĐIỂN NHÂN VẬT & XƯNG HÔ BẮT BUỘC:\n${glossaryItems
                      .map((g) => `- ${g.sourceTerm} => ${g.targetTerm}${g.pronounRule ? ` (${g.pronounRule})` : ''}`)
                      .join('\n')}\n\n`
                  : '';

              send({ status: "title_translated", title: chapter.title });
              const chunks = cleanedText.match(/[\s\S]{1,3200}(?:\n|$)/g) || [cleanedText];
              const translatedParts: string[] = [];
              let prevTail = '';

              for (let idx = 0; idx < chunks.length; idx++) {
                if (closed || request.signal?.aborted) break;
                const prompt = `Bạn là dịch giả tiểu thuyết chuyên nghiệp sang '${targetLang}'.
${glossaryText}${prevTail ? `NGỮ CẢNH ĐOẠN TRƯỚC (giữ đồng nhất xưng hô):\n${prevTail}\n\n` : ''}QUY TẮC:
1. Dịch mượt mà, văn phong văn học, giữ nhất quán đại từ xưng hô nhân vật.
2. Không thêm bình luận, chỉ trả về bản dịch thuần túy.

ĐOẠN CẦN DỊCH:
${chunks[idx]}`;
                const translatedPart = await askGemini(prompt);
                if (closed || request.signal?.aborted) break;
                const cleanPart = postprocessAfterTranslation(translatedPart);
                translatedParts.push(cleanPart);
                prevTail = cleanPart.slice(-300);
                send({
                  chunk: cleanPart + (idx < chunks.length - 1 ? "\n\n" : ""),
                  progress: Math.round(((idx + 1) / chunks.length) * 100),
                });
              }

              if (closed || request.signal?.aborted) {
                safeClose();
                return;
              }
              if (translatedParts.length > 0) {
                const aiFullContent = translatedParts.join("\n\n");
                // [V19-DB] Lưu cache bản dịch AI cho MỌI ngôn ngữ
                await saveCachedChapterTranslation(chapterId, targetLang, chapter.title, aiFullContent);
                if (targetLang === 'vi') {
                  await prisma.chapter
                    .update({
                      where: { id: chapterId },
                      data: { contentTranslated: aiFullContent, translatedAt: new Date() },
                    })
                    .catch(() => {});
                }
              }
              safeClose();
              return;
            } catch (aiErr) {
              if (closed || request.signal?.aborted) {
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
          let succeededBatches = 0;

          for (let i = 0; i < rawParagraphs.length; i += BATCH_SIZE) {
            if (closed || request.signal?.aborted) break;
            const batch = rawParagraphs.slice(i, i + BATCH_SIZE);
            const progress = Math.min(99, Math.round(((i + batch.length) / rawParagraphs.length) * 100));

            try {
              const batchResult = await SmartFreeTranslator.translateTexts(
                batch,
                effectiveSourceLang,
                targetLang
              );
              if (closed || request.signal?.aborted) break;

              succeededBatches++;
              allTranslatedParagraphs.push(...batchResult);
              send({
                chunk: batchResult.join("\n\n") + "\n\n",
                progress,
              });
            } catch (batchErr: any) {
              if (closed || request.signal?.aborted) break;
              // [V18-Fix3] Thử cứu hộ batch qua Gemini trước khi đành giữ nguyên text gốc
              try {
                const aiBatchText = await askGemini(
                  `Dịch đoạn tiểu thuyết sau sang '${targetLang}'. Giữ nguyên xuống dòng giữa các đoạn. Chỉ trả về bản dịch thuần túy:\n\n${batch.join("\n\n")}`
                );
                if (closed || request.signal?.aborted) break;
                if (aiBatchText && aiBatchText.trim()) {
                  succeededBatches++;
                  allTranslatedParagraphs.push(aiBatchText.trim());
                  send({
                    chunk: aiBatchText.trim() + "\n\n",
                    progress,
                  });
                } else {
                  throw batchErr;
                }
              } catch {
                if (closed || request.signal?.aborted) break;
                console.warn(`[Translate] Lỗi batch ${i}, giữ nguyên text gốc:`, batchErr.message);
                allTranslatedParagraphs.push(...batch);
                send({
                  chunk: batch.join("\n\n") + "\n\n",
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

          send({ chunk: "", progress: 100, done: true });

          // [V19-DB] Lưu cache vào bảng ChapterTranslation cho MỌI ngôn ngữ khi có batch thành công
          if (succeededBatches > 0 && finalContent.length > cleanedText.length * 0.2) {
            await saveCachedChapterTranslation(chapterId, targetLang, translatedTitle, finalContent);
          }

          // [V18-Fix3] Giữ tương thích ngược cập nhật Chapter.contentTranslated cho Tiếng Việt
          if (targetLang === 'vi' && succeededBatches > 0 && finalContent.length > cleanedText.length * 0.2) {
            try {
              await prisma.chapter.update({
                where: { id: chapterId },
                data: {
                  title: translatedTitle,
                  contentTranslated: finalContent,
                  translatedAt: new Date(),
                },
              });
            } catch (dbErr: any) {
              console.warn("[Translate] Không thể cập nhật CSDL:", dbErr.message);
            }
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
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
