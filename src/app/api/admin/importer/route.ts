import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import * as cheerio from "cheerio";
import { askGemini } from "@/lib/gemini";
import { adminGuard } from "@/lib/auth-utils";
import { isSafeExternalUrl, safeFetchExternal } from "@/lib/url-security";
import { classifyFetchBlockReason } from "@/lib/scraper";
import { revalidateCatalogCaches } from "@/lib/story-delete";
import { filterChapterBanners, replaceChapterImages, validatedImages } from "@/lib/chapter-content";

const CONTENT_SELECTORS = [
  ".content-text",
  ".chapter-content",
  ".watch-content",
  ".reading-content",
  ".novel-content",
  ".chapter-text",
  "#chapter-content",
  "#content",
  ".text-content",
  "article.content",
  ".entry-content",
  ".post-content",
  ".story-content",
  ".chapter_content",
  '[class*="chapter-content"]',
  '[class*="content-text"]',
  '[id*="chapter-content"]',
];

const MANGA_IMG_SELECTORS = [
  ".page-chapter img",
  ".chapter_content img",
  ".reading-detail img",
  ".chapter-content img",
  "#chapter-content img",
  ".vung_doc img",
  ".vung-doc img",
  ".container-chapter-reader img",
  ".box-chap img",
  ".read-content img",
];

const BAD_IMG_KEYWORDS = [
  "logo",
  "avatar",
  "banner",
  "icon",
  "ads",
  "thumb",
  "emoji",
  "emote",
  "sticker",
  "quang-cao",
  "quangcao",
  "shopee",
  "lazada",
  "sponsor",
  "promo",
];

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

const MIN_CONTENT_LENGTH = 100;

function extractContent($: ReturnType<typeof cheerio.load>): string {
  $('script, style, nav, header, footer, aside, .ads, [class*="comment"], .recommend').remove();
  for (const sel of CONTENT_SELECTORS) {
    try {
      const text = $(sel).first().text().trim();
      if (text.length >= MIN_CONTENT_LENGTH) return text;
    } catch {}
  }
  const paras: string[] = [];
  $("p").each((_, el) => {
    const t = $(el).text().trim();
    if (t.length > 30) paras.push(t);
  });
  if (paras.length >= 3) {
    const combined = paras.join("\n\n");
    if (combined.length >= MIN_CONTENT_LENGTH) return combined;
  }
  return $("main, article").first().text().trim();
}

function extractMangaImages($c: ReturnType<typeof cheerio.load>, origin: string): string[] {
  $c("script, style, iframe, .ads, .adv, .banner, .social-share, nav, header, footer, .comments, #comments").remove();
  let imgEls: any[] = [];
  for (const sel of MANGA_IMG_SELECTORS) {
    const found = $c(sel).toArray();
    if (found.length > 1) {
      imgEls = found;
      break;
    }
  }
  if (imgEls.length === 0) {
    imgEls = $c("main img, article img, .content img").toArray();
  }

  let urls = imgEls
    .map(
      (el) =>
        $c(el).attr("data-cdn") ||
        $c(el).attr("data-original") ||
        $c(el).attr("data-src") ||
        $c(el).attr("data-lazy-src") ||
        $c(el).attr("src") ||
        ""
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith("data:"))
    .map((s) => {
      if (s.startsWith("//")) return "https:" + s;
      if (s.startsWith("/")) {
        try {
          return new URL(s, origin).href;
        } catch {
          return "";
        }
      }
      return s;
    })
    .filter((s) => s.startsWith("http"))
    .filter((s) => !BAD_IMG_KEYWORDS.some((kw) => s.toLowerCase().includes(kw)));

  // Lọc banner quảng cáo /media/images/ chèn lẫn khi trang truyện thật nằm trên CDN riêng
  const hostCounts = new Map<string, number>();
  for (const u of urls) {
    try {
      const h = new URL(u).hostname;
      hostCounts.set(h, (hostCounts.get(h) || 0) + 1);
    } catch {}
  }
  if (hostCounts.size > 1) {
    let dominantHost = "";
    let maxCnt = 0;
    for (const [h, cnt] of hostCounts.entries()) {
      if (cnt > maxCnt) {
        maxCnt = cnt;
        dominantHost = h;
      }
    }
    if (maxCnt >= 4) {
      urls = urls.filter((u) => {
        try {
          const parsed = new URL(u);
          if (parsed.hostname === dominantHost) return true;
          if (parsed.pathname.includes("/media/images/")) return false;
          return true;
        } catch {
          return true;
        }
      });
    }
  }

  const seen = new Set<string>();
  return urls.filter((u) => {
    const fname = u.split("/").pop()?.split("?")[0] || u;
    if (seen.has(fname)) return false;
    seen.add(fname);
    return true;
  });
}

export async function POST(req: Request) {
  const authError = await adminGuard();
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => null);
    const { url, maxChapters = 20, offset = 0, requireApproval = false } = body || {};
    if (!url || typeof url !== "string") {
      return NextResponse.json({ message: "Thiếu liên kết" }, { status: 400 });
    }

    const urlCheck = await isSafeExternalUrl(url.trim());
    if (!urlCheck.safe) {
      return NextResponse.json(
        { message: `URL không hợp lệ hoặc bị chặn bảo mật: ${urlCheck.reason}` },
        { status: 403 }
      );
    }

    const cleanUrl = url.trim();
    const hostPrecheck = classifyFetchBlockReason({ url: cleanUrl });
    if (hostPrecheck.blocked) {
      return NextResponse.json(
        {
          message: `${hostPrecheck.message} ${hostPrecheck.suggestion}`,
          code: hostPrecheck.code,
          suggestion: hostPrecheck.suggestion,
        },
        { status: 422 }
      );
    }
    const urlObj = new URL(cleanUrl);
    const origin = urlObj.origin;
    const fetchHeaders = {
      "User-Agent": BROWSER_UA,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
      Referer: origin + "/",
    };

    console.log(`[UltimateImporter] Starting crawl for: ${cleanUrl}`);

    const mainRes = await safeFetchExternal(cleanUrl, {
      headers: fetchHeaders,
      signal: AbortSignal.timeout(20000),
    });
    const html = await mainRes.text();
    const blockCheck = classifyFetchBlockReason({
      url: cleanUrl,
      httpStatus: mainRes.status,
      htmlBody: html,
    });
    if (blockCheck.blocked) {
      return NextResponse.json(
        {
          message: `${blockCheck.message} ${blockCheck.suggestion}`,
          code: blockCheck.code,
          suggestion: blockCheck.suggestion,
        },
        { status: 422 }
      );
    }
    if (!mainRes.ok) {
      return NextResponse.json({ message: `Lỗi tải trang chính: ${mainRes.status}` }, { status: 400 });
    }
    const $ = cheerio.load(html);

    // 1. Scraping Metadata
    let title = (
      $("h1.title-detail").text() ||
      $("h1").first().text() ||
      $('meta[property="og:title"]').attr("content") ||
      $("title").text().split("-")[0] ||
      "Truyện không tên"
    ).trim();
    title = title
      .replace(/\s*\[Tới (Chương|Chap)\s*\d+\]\s*-\s*(NetTruyen|TruyenQQ)/gi, "")
      .replace(/\s*-\s*(NetTruyen|TruyenQQ)\s*$/i, "")
      .trim();

    const author = (
      $('.author .col-xs-8, .author a, [itemprop="author"], .author-name').first().text() || "Đang cập nhật"
    ).trim();
    const rawDescription = (
      $('.detail-content p, .story-detail-info, .description, .summary, meta[name="description"]').attr("content") ||
      $(".detail-content, .story-detail-info, .description").first().text() ||
      "Đang cập nhật..."
    ).trim();
    const coverImage =
      $('meta[property="og:image"]').attr("content") ||
      $(".detail-info img, .book_avatar img, img.cover").first().attr("src") ||
      $("img").first().attr("src") ||
      "";
    const absoluteCover = coverImage
      ? coverImage.startsWith("http")
        ? coverImage
        : new URL(coverImage, cleanUrl).href
      : "https://images.unsplash.com/photo-1543002588-bfa74002ed7e?w=300";

    // 2. Discover Chapter Links
    const chapterLinks: { title: string; url: string }[] = [];
    const baseUrl = `${urlObj.protocol}//${urlObj.host}`;
    const storyIdMatch = cleanUrl.match(/\/watch\/(\d+)/);
    const ntStoryId = storyIdMatch ? storyIdMatch[1] : "";

    const listSelectors = [
      "#nt_listchapter ul li a",
      ".list-chapter ul li a",
      ".works-chapter-list a",
      ".list_chapter a",
      ".chapter-list a",
      "#chapter-list a",
    ];
    for (const sel of listSelectors) {
      const els = $(sel).toArray();
      if (els.length > 0) {
        for (const el of els) {
          const href = $(el).attr("href") || "";
          const text = $(el).text().trim().replace(/\s+/g, " ");
          if (!href || href.includes("javascript:")) continue;
          const full = href.startsWith("http") ? href : `${baseUrl}${href.startsWith("/") ? "" : "/"}${href}`;
          chapterLinks.push({ title: text || full, url: full });
        }
        if (chapterLinks.length > 1) break;
      }
    }

    if (chapterLinks.length === 0) {
      $("a").each((_, el) => {
        const href = $(el).attr("href") || "";
        const text = $(el).text().trim().replace(/\s+/g, " ");
        const isChapter =
          (ntStoryId && href.includes(`/watch/${ntStoryId}/`) && href !== cleanUrl) ||
          /\/(chapter|chuong|chap|c)[\/-]?\d+/i.test(href) ||
          /chapter[-_]?\d+/i.test(href);

        if (isChapter && !chapterLinks.some((l) => l.url.endsWith(href))) {
          const full = href.startsWith("http") ? href : `${baseUrl}${href.startsWith("/") ? "" : "/"}${href}`;
          chapterLinks.push({ title: text, url: full });
        }
      });
    }

    const seen = new Set<string>();
    const uniqueLinks = chapterLinks.filter((v) => {
      if (seen.has(v.url)) return false;
      seen.add(v.url);
      return true;
    });

    uniqueLinks.sort((a, b) => {
      const n = (u: string) => parseFloat(u.match(/(\d+(?:\.\d+)?)(?:[\/-][^\/\d]*)?$/)?.[1] || "0");
      return n(a.url) - n(b.url);
    });

    console.log(`[UltimateImporter] Found ${uniqueLinks.length} unique chapters`);
    if (uniqueLinks.length === 0) {
      return NextResponse.json({ message: "Không tìm thấy chương nào. Vui lòng thử Scanner AI." }, { status: 400 });
    }

    // 3. Pre-fetch first few chapters for AI Analysis + auto manga detection
    const sampleSize = Math.min(uniqueLinks.length, 3);
    const chapterContents: string[] = [];
    let detectedMangaByProbe = false;

    for (let i = 0; i < sampleSize; i++) {
      try {
        const cRes = await safeFetchExternal(uniqueLinks[i].url, { headers: fetchHeaders, signal: AbortSignal.timeout(10000) });
        if (cRes.ok) {
          const cHtml = await cRes.text();
          const $c = cheerio.load(cHtml);
          const imgs = extractMangaImages($c, origin);
          if (imgs.length > 3) {
            detectedMangaByProbe = true;
            break;
          }
          const content = extractContent($c);
          if (content.length > 200) chapterContents.push(content);
        }
      } catch {}
    }

    const lowerUrl = cleanUrl.toLowerCase();
    let isMangaSource =
      detectedMangaByProbe ||
      /(truyenqq|nettruyen|truyen-tranh|manhwa|manga|cmanga|toptruyen|blogtruyen|nhattruyen)/i.test(lowerUrl);

    // 4. AI Transformation
    let aiData: any = {};
    try {
      const aiPrompt = `
Bạn là chuyên gia biên tập nội dung truyện của LuminaNovel.
Tôi vừa cào được một bộ ${isMangaSource ? "truyện tranh (Manga/Manhwa)" : "tiểu thuyết"}:
Tiêu đề gốc: ${title}
Tác giả: ${author}
Mô tả gốc: ${rawDescription.slice(0, 600)}
${chapterContents.length > 0 ? `Nội dung chương đầu:\n${chapterContents.map((c, i) => `Chương ${i + 1}: ${c.slice(0, 800)}`).join("\n\n")}` : ""}

Trả về DUY NHẤT JSON:
{ "seoTitle": string, "summary": string, "mainCharacter": string, "tags": string[], "genre": string }
      `;
      const aiRes = await askGemini(aiPrompt);
      const jsonMatch = aiRes.match(/\{[\s\S]*\}/);
      if (jsonMatch) aiData = JSON.parse(jsonMatch[0]);
    } catch (e) {
      console.warn("[UltimateImporter] AI Analysis skipped:", (e as any)?.message);
    }

    // 5. Create / Update Story in Database
    let story = await prisma.story.findFirst({
      where: { OR: [{ sourceUrl: cleanUrl }, { title }] },
    });

    if (story) {
      story = await prisma.story.update({
        where: { id: story.id },
        data: {
          title,
          author,
          coverImage: absoluteCover,
          description: aiData.summary || rawDescription,
          category: aiData.genre || story.category || "Huyền Huyễn",
          mainCharacter: aiData.mainCharacter || story.mainCharacter || "Đang cập nhật",
          tags: Array.isArray(aiData.tags) ? aiData.tags.join(", ") : story.tags || "",
          sourceUrl: cleanUrl,
          type: isMangaSource ? 1 : story.type,
          ...(requireApproval ? { isApproved: false } : {}),
        },
      });
    } else {
      story = await prisma.story.create({
        data: {
          title: aiData.seoTitle || title,
          author,
          description: aiData.summary || rawDescription,
          coverImage: absoluteCover,
          type: isMangaSource ? 1 : 0,
          category: aiData.genre || "Huyền Huyễn",
          mainCharacter: aiData.mainCharacter || "Đang cập nhật",
          tags: Array.isArray(aiData.tags) ? aiData.tags.join(", ") : "",
          status: 0,
          sourceUrl: cleanUrl,
          isApproved: !requireApproval,
        },
      });
    }

    // 6. Import Chapters (đồng bộ tối đa 20 chương/lần đúng với giao diện UI)
    const safeLimit = Math.min(Math.max(1, Number(maxChapters) || 20), 20);
    const startIdx = Math.max(0, Number(offset) || 0);
    const endIdx = Math.min(uniqueLinks.length, startIdx + safeLimit);

    let importedCount = 0;
    const imgUrlFreq = new Map<string, number>();
    const importedImages: string[] = [];

    for (let i = startIdx; i < endIdx; i++) {
      const chap = uniqueLinks[i];
      try {
        const chapRes = await safeFetchExternal(chap.url, {
          headers: fetchHeaders,
          signal: AbortSignal.timeout(12000),
        });
        if (!chapRes.ok) continue;

        const chapHtml = await chapRes.text();
        const $c = cheerio.load(chapHtml);
        const images = extractMangaImages($c, origin);

        if (images.length > 3) {
          const pages = validatedImages(images);
          const targetStoryId = story.id;
          const savedId = await prisma.$transaction(async (tx) => {
            const createdChapter = await tx.chapter.upsert({
              where: { storyId_chapterNumber: { storyId: targetStoryId, chapterNumber: i + 1 } },
              update: { title: chap.title || `Chương ${i + 1}`, contentOriginal: "" },
              create: {
                storyId: targetStoryId,
                chapterNumber: i + 1,
                title: chap.title || `Chương ${i + 1}`,
                contentOriginal: "",
              },
            });
            await replaceChapterImages(tx, createdChapter.id, pages);
            return createdChapter.id;
          });
          isMangaSource = true;
          importedImages.push(savedId);
          for (const u of pages) {
            imgUrlFreq.set(u, (imgUrlFreq.get(u) || 0) + 1);
          }
          importedCount++;
        } else if (!isMangaSource) {
          const content = extractContent($c);
          if (content.length > MIN_CONTENT_LENGTH) {
            await prisma.chapter.upsert({
              where: { storyId_chapterNumber: { storyId: story.id, chapterNumber: i + 1 } },
              update: { contentOriginal: content, title: chap.title || `Chương ${i + 1}` },
              create: {
                storyId: story.id,
                chapterNumber: i + 1,
                title: chap.title || `Chương ${i + 1}`,
                contentOriginal: content,
              },
            });
            importedCount++;
          }
        }
      } catch {}
    }

    // Đồng bộ story.type = 1 nếu phát hiện manga trong quá trình nạp + dọn ảnh banner lặp
    if (isMangaSource && story.type !== 1) {
      story = await prisma.story.update({
        where: { id: story.id },
        data: { type: 1 },
      });
    }
    if (isMangaSource && importedCount >= 4) {
      const adUrls = Array.from(imgUrlFreq.entries())
        .filter(([, freq]) => freq >= 3)
        .map(([u]) => u);
      if (adUrls.length > 0) {
        await filterChapterBanners(prisma, importedImages, new Set(adUrls));
      }
    }

    // [V37-H27] Không để truyện 0 chương ở trạng thái đã duyệt công khai
    const totalChaptersInDb = await prisma.chapter.count({ where: { storyId: story.id } });
    if (totalChaptersInDb === 0 && story.isApproved) {
      story = await prisma.story.update({
        where: { id: story.id },
        data: { isApproved: false },
      });
    }

    revalidateCatalogCaches(story.id);

    return NextResponse.json({
      success: true,
      storyId: story.id,
      title: story.title,
      author: story.author,
      coverImage: story.coverImage,
      category: story.category,
      description: story.description,
      storyType: story.type,
      totalFound: uniqueLinks.length,
      chapterCount: importedCount,
      offset: startIdx,
      nextOffset: endIdx < uniqueLinks.length ? endIdx : null,
      hasMore: endIdx < uniqueLinks.length,
      aiSummary: aiData.summary ? "Đã tạo AI" : "Dùng mô tả gốc",
    });
  } catch (error) {
    console.error("Ultimate Importer Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống khi nhập truyện" }, { status: 500 });
  }
}
