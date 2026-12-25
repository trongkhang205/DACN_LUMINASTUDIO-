import * as cheerio from 'cheerio';
import { askGemini } from './gemini';
import { isSafeExternalUrl, safeFetchExternal } from './url-security';

export interface ScrapedStory {
  title: string;
  author: string;
  description: string;
  coverImage: string;
  sourceUrl: string;
  mainCharacter?: string;
  tags?: string[];
  chapters?: { title: string; content: string }[];
}

export interface FetchBlockInfo {
  blocked: boolean;
  code: "LICENSED_PLATFORM" | "WAF_CHALLENGE" | "NONE";
  message: string;
  suggestion: string;
}

const LICENSED_OR_DRM_HOSTS = [
  "anime-planet.com",
  "mangaplus.shueisha.co.jp",
  "viz.com",
  "lezhinus.com",
  "lezhin.com",
  "tappytoon.com",
  "tapas.io",
  "kodansha.us",
];

/**
 * Phân loại rõ nguyên nhân khi nguồn web bên ngoài chặn truy cập tự động (WAF/Cloudflare/CAPTCHA)
 * hoặc là nền tảng nhúng bản quyền/DRM — KHÔNG vượt tường lửa, chỉ báo lỗi sạch & hướng dẫn nguồn hợp lệ.
 */
export function classifyFetchBlockReason(params: {
  url: string;
  httpStatus?: number;
  htmlBody?: string;
}): FetchBlockInfo {
  const suggestion =
    "Vui lòng tìm truyện qua nguồn API mở chính thức (MangaDex trong Máy quét Admin) hoặc tải trực tiếp bộ ảnh chương truyện vào Phòng Studio (/studio).";

  try {
    const host = new URL(params.url).hostname.toLowerCase().replace(/^www\./, "");
    if (LICENSED_OR_DRM_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
      return {
        blocked: true,
        code: "LICENSED_PLATFORM",
        message: `Trang ${host} sử dụng tường lửa chống bot và trình đọc nhúng có bản quyền (không cung cấp ảnh HTML mở cho bộ nhập tự động).`,
        suggestion,
      };
    }
  } catch {
    // ignore malformed url
  }

  const low = (params.htmlBody || "").toLowerCase();
  const hasChallengeMarker =
    low.includes("just a moment...") ||
    low.includes("attention required! | cloudflare") ||
    low.includes("cf-browser-verification") ||
    low.includes("cf-please-wait") ||
    low.includes("cf_challenge") ||
    low.includes("_cf_chl_opt") ||
    low.includes("ddos-guard") ||
    low.includes("ddos guard") ||
    low.includes("challenges.cloudflare.com/turnstile") ||
    low.includes("verify you are human");

  if (hasChallengeMarker || params.httpStatus === 403 || params.httpStatus === 503) {
    return {
      blocked: true,
      code: "WAF_CHALLENGE",
      message: `Trang nguồn đang bật tường lửa chống bot / xác minh Cloudflare (HTTP ${params.httpStatus || 403}) nên hệ thống dừng lại an toàn và không thu thập tự động.`,
      suggestion,
    };
  }

  return { blocked: false, code: "NONE", message: "", suggestion: "" };
}

export class ScraperBlockedError extends Error {
  code: FetchBlockInfo["code"];
  suggestion: string;
  constructor(info: FetchBlockInfo) {
    super(`${info.message} ${info.suggestion}`.trim());
    this.name = "ScraperBlockedError";
    this.code = info.code;
    this.suggestion = info.suggestion;
  }
}

export async function scrapeStory(url: string): Promise<ScrapedStory> {
  try {
    const check = await isSafeExternalUrl(url);
    if (!check.safe) {
      throw new Error(check.reason || 'URL không hợp lệ hoặc bị chặn bởi chính sách bảo mật');
    }
    const hostPrecheck = classifyFetchBlockReason({ url });
    if (hostPrecheck.blocked) {
      throw new ScraperBlockedError(hostPrecheck);
    }
    const resp = await safeFetchExternal(
      url,
      {
        signal: AbortSignal.timeout(20000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      },
      5
    );
    const status = resp.status;
    const html = (await resp.text()).slice(0, 5 * 1024 * 1024);

    const blockCheck = classifyFetchBlockReason({
      url,
      httpStatus: status,
      htmlBody: typeof html === 'string' ? html : '',
    });
    if (blockCheck.blocked) {
      throw new ScraperBlockedError(blockCheck);
    }
    if (status < 200 || status >= 400) {
      throw new Error(`Trang nguồn phản hồi mã lỗi HTTP ${status}.`);
    }

    const $ = cheerio.load(html);

    // Generic selectors (can be improved per site)
    const title = $('h1').first().text().trim() || $('title').text().trim().split('|')[0].trim();
    const author = $('.author, [itemprop="author"], .author-name').first().text().trim() || 'Ẩn danh';
    const description = $('.description, .summary, .content, #description').first().text().trim() || '';
    // Thông minh hơn trong việc tìm ảnh bìa thực tế (Tránh lấy Logo/Icon)
    let coverImage = $('meta[property="og:image"]').attr('content') || 
                     $('.book-info img, .info-holder img, .info img, .cover img').first().attr('src') ||
                     $('img').filter((_, el) => {
                        const src = $(el).attr('src') || '';
                        const width = parseInt($(el).attr('width') || '0');
                        // Bỏ qua các ảnh chứa từ logo hoặc quá nhỏ (dưới 100px)
                        return !src.toLowerCase().includes('logo') && !src.toLowerCase().includes('icon') && width > 100;
                     }).first().attr('src') || '';

    // Nếu vẫn không tìm thấy ảnh phù hợp, dùng ảnh mặc định Nebula
    if (!coverImage || coverImage.includes('metruyenhot') && coverImage.includes('logo')) {
       coverImage = 'https://images.unsplash.com/photo-1543002588-bfa74002ed7e?auto=format&fit=crop&q=80&w=300&h=450';
    }
    return {
      title,
      author,
      description,
      coverImage: coverImage.startsWith('http') ? coverImage : new URL(coverImage, url).href,
      sourceUrl: url
    };
  } catch (error) {
    if (error instanceof ScraperBlockedError) {
      throw error;
    }
    console.error('Error scraping story:', error);
    throw new Error('Không thể lấy dữ liệu từ liên kết này. Vui lòng kiểm tra lại.');
  }
}

export async function analyzeAndOptimizeStory(story: ScrapedStory): Promise<ScrapedStory> {
  const prompt = `
    Dưới đây là thông tin thô của một bộ truyện được quét từ web:
    Tiêu đề: ${story.title}
    Tác giả: ${story.author}
    Mô tả thô: ${story.description}

    Hành động:
    1. Làm sạch mô tả: Loại bỏ các quảng cáo, link rác, hoặc các ký tự thừa.
    2. Viết lại mô tả một cách chuyên nghiệp, hấp dẫn (khoảng 150-200 từ) để thu hút người đọc trên nền tảng LuminaNovel.
    3. Xác định nhân vật chính (nếu có đề cập).
    4. Trả về kết quả dưới dạng JSON với các trường: optimizedTitle, optimizedDescription, mainCharacter, tags (mảng các tag tiếng Việt phù hợp).

    Lưu ý: Chỉ trả về JSON, không nói gì thêm.
  `;

  try {
    const aiResponse = await askGemini(prompt);
    // Extract JSON from AI response
    const jsonStr = aiResponse.match(/\{[\s\S]*\}/)?.[0];
    if (jsonStr) {
      const data = JSON.parse(jsonStr);
      const parsedTags = Array.isArray(data.tags)
        ? data.tags.map((t: any) => String(t).trim()).filter(Boolean)
        : undefined;
      return {
        ...story,
        title: data.optimizedTitle || story.title,
        description: data.optimizedDescription || story.description,
        mainCharacter: typeof data.mainCharacter === 'string' && data.mainCharacter.trim() ? data.mainCharacter.trim() : story.mainCharacter,
        tags: parsedTags && parsedTags.length > 0 ? parsedTags : story.tags,
      };
    }
    return story;
  } catch (error) {
    console.error('AI Optimization error:', error);
    return story;
  }
}
