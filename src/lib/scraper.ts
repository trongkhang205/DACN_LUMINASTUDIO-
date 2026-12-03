import axios from 'axios';
import * as cheerio from 'cheerio';
import { askGemini } from './gemini';

export interface ScrapedStory {
  title: string;
  author: string;
  description: string;
  coverImage: string;
  sourceUrl: string;
  chapters?: { title: string; content: string }[];
}

export async function scrapeStory(url: string): Promise<ScrapedStory> {
  try {
    const { data: html } = await axios.get(url, {
      timeout: 20000,
      maxContentLength: 5 * 1024 * 1024,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });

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
      return {
        ...story,
        title: data.optimizedTitle || story.title,
        description: data.optimizedDescription || story.description,
        // We might need to extend ScrapedStory type for these extra fields
      } as any;
    }
    return story;
  } catch (error) {
    console.error('AI Optimization error:', error);
    return story;
  }
}
