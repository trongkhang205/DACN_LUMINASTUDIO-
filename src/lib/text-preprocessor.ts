/**
 * TEXT PREPROCESSOR MODULE — LuminaNovel Nebula
 * ═══════════════════════════════════════════════
 * Xử lý tiền/hậu dịch thuật để đảm bảo:
 * 1. Khử trùng lặp tiêu đề chương
 * 2. Bảo toàn cấu trúc ngắt dòng qua Google Translate
 * 3. Tách hội thoại ra dòng riêng
 * 4. Chia đoạn dài thành đoạn ngắn dễ đọc
 * 5. Lọc rác từ các nguồn crawl
 */

// ── Placeholder dùng để bảo toàn line break qua Google Translate ──────────
// Dùng ký tự Unicode hiếm gặp mà Google Translate sẽ giữ nguyên
const SINGLE_BREAK = "⌊BR⌋";
const DOUBLE_BREAK = "⌊DBR⌋";

/**
 * 1. Khử trùng lặp tiêu đề chương ở đầu nội dung
 * 
 * Crawl data thường chứa tiêu đề nhúng trong body content, 
 * ví dụ: "第一章 龙王归来\n第一章 龙王归来\n正文内容..."
 * Hàm này so khớp N dòng đầu với tiêu đề chương và loại bỏ tất cả bản trùng.
 * 
 * @param content - Nội dung chương gốc (contentOriginal)
 * @param chapterTitle - Tiêu đề chương từ DB
 * @returns Nội dung đã khử trùng tiêu đề
 */
export function removeDuplicateTitle(content: string, chapterTitle: string): string {
  if (!content || !chapterTitle) return content;

  const lines = content.split('\n');
  const titleClean = chapterTitle.trim().toLowerCase()
    .replace(/\s+/g, '')               // Bỏ khoảng trắng
    .replace(/[.,!?:;，。！？：；]/g, ''); // Bỏ dấu câu

  // Tạo các biến thể phổ biến của tiêu đề để so khớp:
  // - Tiêu đề gốc
  // - Tiêu đề chỉ có phần số chương (e.g. "第一章", "Chapter 1")
  // - Tiêu đề không có số chương
  const chapterNumPatterns = [
    /^第[一二三四五六七八九十百千万\d]+章/,      // Trung giản thể: 第一章, 第123章
    /^第[一二三四五六七八九十百千萬\d]+章/,      // Trung phồn thể: 第一章
    /^chapter\s*\d+/i,                           // Tiếng Anh: Chapter 1
    /^chương\s*\d+/i,                            // Tiếng Việt: Chương 1
    /^\d+[.、)\]]/,                               // Dạng số: 1. hoặc 1)
  ];

  let cleanedLineCount = 0;
  const maxLinesToCheck = Math.min(lines.length, 8); // Chỉ kiểm tra 8 dòng đầu

  for (let i = 0; i < maxLinesToCheck; i++) {
    const line = lines[i].trim();
    if (!line) continue; // Bỏ qua dòng trống

    const lineClean = line.toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[.,!?:;，。！？：；\-—_]/g, '');

    // So khớp 1: Trùng chính xác với tiêu đề (bỏ qua khoảng trắng/dấu câu)
    if (lineClean === titleClean) {
      cleanedLineCount = i + 1;
      continue;
    }

    // So khớp 2: Tiêu đề chứa trong dòng hoặc ngược lại (cho trường hợp tiêu đề bị cắt/nối)
    if (titleClean.length > 5 && (lineClean.includes(titleClean) || titleClean.includes(lineClean))) {
      cleanedLineCount = i + 1;
      continue;
    }

    // So khớp 3: Dòng chỉ chứa mã số chương (e.g. "第123章" mà không có nội dung thực)
    if (chapterNumPatterns.some(p => p.test(line)) && line.length < 30) {
      cleanedLineCount = i + 1;
      continue;
    }

    // Nếu gặp dòng nội dung thật, dừng kiểm tra
    if (line.length > 20) break;
  }

  if (cleanedLineCount > 0) {
    return lines.slice(cleanedLineCount).join('\n').trim();
  }
  return content;
}

/**
 * 2a. Bảo toàn cấu trúc ngắt dòng TRƯỚC khi gửi Google Translate
 * 
 * Thay thế \n bằng placeholder Unicode để Google Translate không xóa mất.
 * Kỹ thuật: Placeholder Injection
 * 
 * @param text - Văn bản gốc có line breaks
 * @returns Văn bản với placeholder thay thế line breaks
 */
export function preserveLineBreaks(text: string): string {
  return text
    .replace(/\n\s*\n/g, ` ${DOUBLE_BREAK} `)    // Double newline → DOUBLE placeholder
    .replace(/\n/g, ` ${SINGLE_BREAK} `);          // Single newline → SINGLE placeholder
}

/**
 * 2b. Khôi phục ngắt dòng SAU khi nhận bản dịch từ Google Translate
 * 
 * @param text - Văn bản đã dịch chứa placeholder
 * @returns Văn bản với line breaks được khôi phục
 */
export function restoreLineBreaks(text: string): string {
  return text
    .replace(new RegExp(`\\s*${escapeRegex(DOUBLE_BREAK)}\\s*`, 'g'), '\n\n')
    .replace(new RegExp(`\\s*${escapeRegex(SINGLE_BREAK)}\\s*`, 'g'), '\n');
}

/**
 * 3. Tách hội thoại ra dòng riêng (Post-process sau dịch)
 * 
 * Bất kỳ câu nào bắt đầu bằng dấu ngoặc kép hoặc gạch đầu dòng 
 * mà chưa đứng ở đầu dòng sẽ được xuống dòng mới.
 * 
 * @param text - Văn bản đã dịch
 * @returns Văn bản với hội thoại được tách riêng
 */
export function splitDialogues(text: string): string {
  let result = text;

  // Pattern 1: Tách câu bắt đầu bằng dấu ngoặc kép (Unicode + ASCII)
  // Nhìn trước (lookbehind): ký tự không phải đầu dòng/newline
  // Các loại dấu ngoặc kép: " " 「 『 « ‹ "
  result = result.replace(
    /([^\n])(\s*)([""\u201C\u201D\u300C\u300E\u00AB\u2039])/g,
    '$1\n\n$3'
  );

  // Pattern 2: Tách câu bắt đầu bằng gạch đầu dòng / em-dash
  // Chỉ tách khi trước đó là ký tự chữ/dấu câu (không phải đầu dòng)
  result = result.replace(
    /([^\n])\s*([-—–]\s+\S)/g,
    '$1\n\n$2'
  );

  // Pattern 3: Tách khi đóng ngoặc kép rồi tiếp tục bằng ngoặc kép mới trên cùng dòng
  // "Anh đi đi!" "Không, tôi ở lại." → mỗi câu 1 dòng
  result = result.replace(
    /([""\u201D\u300D\u300F])\s*([""\u201C\u300C\u300E])/g,
    '$1\n\n$2'
  );

  return result;
}

/**
 * 4. Chia đoạn văn dài thành các đoạn ngắn (3-4 câu)
 * 
 * Nếu một đoạn có quá nhiều câu, tự động tách tại dấu chấm câu
 * để tăng trải nghiệm đọc.
 * 
 * @param text - Văn bản cần chia
 * @param maxSentences - Số câu tối đa mỗi đoạn (mặc định: 4)
 * @returns Văn bản đã được chia đoạn
 */
export function splitLongParagraphs(text: string, maxSentences: number = 4): string {
  const paragraphs = text.split(/\n\s*\n/);

  const processed = paragraphs.map(paragraph => {
    const trimmed = paragraph.trim();
    if (!trimmed) return '';

    // Không tách đoạn ngắn (< 200 ký tự) hoặc đoạn hội thoại
    if (trimmed.length < 200) return trimmed;
    if (/^[""\u201C\u300C\u300E—\-]/.test(trimmed)) return trimmed;

    // Tách câu bằng lookbehind tại dấu chấm câu tiếng Việt/Trung/Anh
    const sentences = trimmed.split(/(?<=[.!?。！？…]+)\s+/);

    if (sentences.length <= maxSentences) return trimmed;

    // Gom nhóm mỗi maxSentences câu thành 1 đoạn
    const groups: string[] = [];
    for (let i = 0; i < sentences.length; i += maxSentences) {
      const group = sentences.slice(i, i + maxSentences).join(' ');
      if (group.trim()) groups.push(group.trim());
    }

    return groups.join('\n\n');
  });

  return processed.filter(p => p.length > 0).join('\n\n');
}

/**
 * 5. Lọc rác crawl: Loại bỏ quảng cáo, UI elements, watermark từ các nguồn
 * 
 * Hợp nhất tất cả pattern lọc rác vào một hàm duy nhất.
 * 
 * @param text - Nội dung gốc chưa dịch
 * @returns Nội dung đã được làm sạch
 */
export function cleanTranslationDebris(text: string): string {
  let result = text;

  // ── Rác giao diện từ các site tiểu thuyết Trung Quốc ──
  const debrisPatterns: RegExp[] = [
    // Navigation/UI elements
    /投票推荐/g, /投票推薦/g, /加入书签/g, /加入書籤/g, /小说报错/g, /小說報錯/g,
    /上一章/g, /下一章/g, /推荐投票/g, /推薦投票/g, /目录/g, /目錄/g,
    /关灯/g, /關燈/g, /字体/g, /字體/g, /温馨提示/g, /溫馨提示/g,
    /返回书页/g, /返回書頁/g, /加入书架/g, /加入書架/g, /手机阅读/g, /手機閱讀/g,
    // Watermarks từ các site cụ thể
    /蓝雨/g, /藍雨/g, /麻豆/g, /小玲/g, /安宁/g, /安寧/g,
    /零八/g, /小妖/g, /考拉/g, /小军/g, /小軍/g, /秋木/g,
    // Quảng cáo/Donate phổ biến
    /本章未完.*?点击下一页/g, /本章未完.*?點擊下一頁/g,
    /请记住本站域名/g, /請記住本站域名/g,
    /最新章节.*?请访问/g, /最新章節.*?請訪問/g,
    /欢迎.*?阅读/g, /歡迎.*?閱讀/g,
    // Link/URL rác nhúng trong text
    /https?:\/\/[^\s\n]+/g,
    /www\.[^\s\n]+/g,
    // Ký hiệu lạ từ encoding lỗi
    /[\ufffd]+/g,
  ];

  debrisPatterns.forEach(p => { result = result.replace(p, ''); });

  // Xóa dòng quá ngắn (< 5 ký tự) mà không phải là dấu câu kết thúc
  const lines = result.split('\n').filter(line => {
    const trimmed = line.trim();
    return trimmed.length > 5 || /[。！？，、：；.!?,;:\-—]$/.test(trimmed) || trimmed === '';
  });

  // Chuẩn hóa khoảng trắng thừa: tối đa 2 newline liên tiếp
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * PIPELINE CHÍNH: Tiền xử lý nội dung TRƯỚC khi dịch
 * 
 * Gọi hàm này trước khi gửi text vào Google Translate.
 * 
 * @param content - contentOriginal từ DB
 * @param chapterTitle - Tiêu đề chương
 * @returns Text đã sạch, sẵn sàng để dịch
 */
export function preprocessBeforeTranslation(content: string, chapterTitle: string): string {
  let text = content;

  // Bước 1: Lọc rác crawl
  text = cleanTranslationDebris(text);

  // Bước 2: Khử trùng tiêu đề
  text = removeDuplicateTitle(text, chapterTitle);

  // Bước 3: Chuẩn hóa khoảng trắng cuối cùng
  text = text.replace(/\n{3,}/g, '\n\n').trim();

  return text;
}

/**
 * PIPELINE CHÍNH: Hậu xử lý bản dịch SAU khi nhận từ Google Translate
 * 
 * Gọi hàm này sau khi nhận kết quả dịch.
 * 
 * @param translatedText - Bản dịch thô từ Google Translate
 * @returns Bản dịch đã được định dạng đẹp
 */
export function postprocessAfterTranslation(translatedText: string): string {
  let text = translatedText;

  // Bước 1: Khôi phục line breaks từ placeholder
  text = restoreLineBreaks(text);

  // Bước 2: Tách hội thoại ra dòng riêng
  text = splitDialogues(text);

  // Bước 3: Chia đoạn dài
  text = splitLongParagraphs(text, 4);

  // Bước 4: Chuẩn hóa cuối cùng
  text = text.replace(/\n{3,}/g, '\n\n').trim();

  return text;
}

// ── Helper ───────────────────────────────────────────────────────────────
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function cleanNovelContent(text: string): string {
  if (!text) return '';
  return cleanTranslationDebris(text);
}

