import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import * as cheerio from 'cheerio';
import axios from 'axios';
import { adminGuard } from "@/lib/auth-utils";
import { isSafeExternalUrl } from "@/lib/url-security";
import { classifyFetchBlockReason } from "@/lib/scraper";
import { revalidateCatalogCaches } from "@/lib/story-delete";
import { replaceChapterImages, validatedImages } from "@/lib/chapter-content";
import { PuppeteerService } from "@/services/PuppeteerService";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const authError = await adminGuard();
  if (authError) return authError;

  try {
    const reqUserAgent = req.headers.get("user-agent") || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    const body = await req.json().catch(() => null);
    const { url: rawUrl, rebuild, customCookie, storyType = 0, customChapterSelector, customContentSelector } = body || {};
    let url = rawUrl;
    if (!url) return NextResponse.json({ message: "URL không được trống" }, { status: 400 });
    const urlCheck = await isSafeExternalUrl(url);
    if (!urlCheck.safe) {
      return NextResponse.json({ message: `URL không được phép: ${urlCheck.reason}` }, { status: 403 });
    }
    const hostPrecheck = classifyFetchBlockReason({ url });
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

    const encoder = new TextEncoder();
    let clientDisconnected = false;
    req.signal?.addEventListener("abort", () => {
      clientDisconnected = true;
    });
    const stream = new ReadableStream({
      cancel() {
        clientDisconnected = true;
      },
      async start(controller) {
        const send = (msg: string, type: string = 'info') => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ message: msg, type })}\n\n`));
          } catch (e) {}
        };

        try {
          send("🚀 Khởi động Giao thức nạp dữ liệu Nebula Phantom...", "ai");

          // ── AUTO-RESOLVE CHAPTER URL ──
          const isChapterUrl = url.match(/\d+\.html$/) || url.match(/\/chuong-\d+/) || url.match(/chapter|chap/i);
          if (isChapterUrl && !url.includes('ajax_index')) {
             send("🔍 Phát hiện URL đầu vào có thể là link một Chương. Đang thử tự động tìm về Trang Gốc Truyện...", "info");
             try {
                const headRes = await axios.get(url, {
                  headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0' },
                  timeout: 10000,
                  responseType: 'arraybuffer',
                  maxRedirects: 3,
                });
                const tempHtml = new TextDecoder('utf-8').decode(headRes.data);
                const $c = cheerio.load(tempHtml);
                let indexHref = '';
                $c('a').each((_, el) => {
                  const txt = $c(el).text().toLowerCase();
                  if (txt.includes('mục lục') || txt.includes('index') || txt.includes('danh sách chương') || txt.includes('章節目錄') || txt.includes('目錄') || txt.includes('返回书页')) {
                     const href = $c(el).attr('href');
                     if (href && !href.includes('javascript') && href.length > 2) {
                        indexHref = href;
                        return false; 
                     }
                  }
                });
                if (indexHref) {
                   const candidateUrl = new URL(indexHref, url).href;
                   const safeCheck = await isSafeExternalUrl(candidateUrl);
                   if (safeCheck.safe) {
                      url = candidateUrl;
                      send(`🔄 Đã tìm thấy trang gốc! Chuyển hướng quét sang: ${url}`, "success");
                   } else {
                      send(`⚠️ Chặn liên kết trang gốc không an toàn (${safeCheck.reason}), giữ URL ban đầu.`, "warn");
                   }
                } else if (url.includes('uukan.net/book/')) {
                   const m = url.match(/uukan\.net\/book\/(\d+)\//);
                   if (m) {
                      url = `https://uukan.net/book/${m[1]}/`;
                      send(`🔄 Chuyển hướng thủ công UUKan về: ${url}`, "success");
                   }
                }
             } catch (e) {
                send("⚠️ Tự động tìm trang gốc thất bại, tiếp tục với URL gốc.", "warn");
             }
          }

          let successDomain = new URL(url).origin;
          let html = "";
          let encoding = 'utf-8';

          // ── SHARED UTILITIES (accessible in all branches + chapter loop) ──
          const buildHeaders = (referer: string) => {
            const headers: Record<string, string> = {
              'User-Agent': reqUserAgent,
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
              'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
              'sec-ch-ua': '"Google Chrome";v="125", "Chromium";v="125", "Not.A/Brand";v="24"',
              'sec-ch-ua-mobile': '?0',
              'sec-ch-ua-platform': '"Windows"',
              'Sec-Fetch-Dest': 'document',
              'Sec-Fetch-Mode': 'navigate',
              'Sec-Fetch-Site': 'same-origin',
              'Upgrade-Insecure-Requests': '1',
              'Priority': 'u=0, i',
              'Referer': referer,
            };
            if (customCookie) {
              headers['Cookie'] = customCookie;
            }
            return headers;
          };

          const isCloudflareBlocked = (htmlContent: string): boolean => {
            if (!htmlContent) return false;
            const lowerHtml = htmlContent.toLowerCase();
            
            // ── Dấu hiệu CHẮC CHẮN là Cloudflare Challenge (không thể đọc nội dung) ──
            const definiteBlock = 
              lowerHtml.includes('just a moment...') || 
              lowerHtml.includes('attention required! | cloudflare') ||
              lowerHtml.includes('cf-browser-verification') ||
              lowerHtml.includes('cf-please-wait') ||
              lowerHtml.includes('cf_challenge') ||
              lowerHtml.includes('ddos guard') ||
              htmlContent.includes('_cf_chl_opt');
            
            if (definiteBlock) return true;
            
            // ── 'challenge-platform' — CẨN THẬN: UUKan và nhiều site nhúng script này
            // /cdn-cgi/challenge-platform/scripts/jsd/main.js như một analytics script bình thường.
            // Chỉ coi là block nếu ĐỒNG THỜI không có nội dung thực (body rất ngắn < 2000 chars)
            if (lowerHtml.includes('challenge-platform')) {
              const bodyMatch = htmlContent.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
              const bodyContent = bodyMatch ? bodyMatch[1] : htmlContent;
              // Nếu body ngắn (<2000 chars) → thực sự là trang challenge
              // Nếu body dài → chỉ là analytics script, không bị block
              if (bodyContent.length < 2000) return true;
            }
            
            // ── 'security check' và 'turnstile' — chỉ block nếu là title của trang ──
            if (lowerHtml.includes('turnstile')) {
              const titleMatch = lowerHtml.match(/<title>(.*?)<\/title>/);
              if (titleMatch && (titleMatch[1].includes('security') || titleMatch[1].includes('verify') || titleMatch[1].includes('just a moment'))) {
                return true;
              }
            }
            
            return false;
          };


          if (url.includes('69shuba')) {
            send("🚀 Phát hiện mục tiêu 69shuba. Kích hoạt Giao thức Phantom...", "info");
            const domains = [
              new URL(url).origin,
              'https://www.69shuba.cx',
              'https://www.69shuba.me',
              'https://www.69shuba.pro',
              'https://www.69shuba.top'
            ];
            const bookIdMatch = url.match(/book\/(\d+)/);
            const bookId = bookIdMatch ? bookIdMatch[1] : "";
            for (const domain of domains) {
              try {
                const targetUrl = bookId ? `${domain}/book/${bookId}/` : domain;
                send(`📡 Thử nghiệm tọa độ: ${targetUrl}...`, "info");
                const response = await axios.get(targetUrl, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1',
                    'Referer': domain,
                    'Cookie': customCookie || '',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
                  },
                  timeout: 10000,
                  responseType: 'arraybuffer',
                  maxRedirects: 3,
                });
                if (response.status === 200) {
                  successDomain = domain;
                  encoding = 'gbk';
                  html = new TextDecoder('gbk').decode(response.data);
                  
                  if (html.includes('<title>Just a moment...</title>') || html.includes('<title>Redirecting...</title>') || html.includes('cloudflare')) {
                     send(`⚠️ Tọa độ ${domain} bị Cloudflare chặn. Kích hoạt Puppeteer Stealth Bypass...`, "warn");
                     html = await PuppeteerService.getHtml(targetUrl, undefined, customCookie, reqUserAgent);
                     if (html.includes('<title>Just a moment...</title>') || html.includes('cloudflare')) {
                       send(`❌ Tọa độ ${domain} bị chặn bởi Cloudflare Anti-Bot. Bạn CẦN nhập Cookie (Neural Matrix Key)!`, "error");
                       throw new Error("Cloudflare Block");
                     }
                  }

                  send(`🔓 Truy cập thành công via ${domain}.`, "success");
                  break;
                }
              } catch (e: any) {
                send(`⚠️ Tọa độ ${new URL(domain).hostname} bị chặn (Status: ${e.response?.status || 'Timeout'}).`, "warn");
              }
            }
          } else {
            // ── NETTRUYEN MULTI-DOMAIN FALLBACK ──────────────────────────
            const isNetTruyen = url.match(/net\s*truyen|nettruyen|nhattruyen|nhattruyenvn/i);

            if (isNetTruyen) {
              // NetTruyen changes domains frequently - try multiple mirrors
              const parsedUrl = new URL(url);
              const pathAndQuery = parsedUrl.pathname + parsedUrl.search;
              
              const nettruyenDomains = [
                parsedUrl.origin, // Original domain first
                'https://nettruyenviet.com',
                'https://nettruyenmax.com',
                'https://www.nettruyenplus.com',
                'https://nettruyenco.vn',
                'https://nettruyenww.com',
                'https://www.nettruyento.com',
                'https://nettruyenhay.com',
              ];

              let found = false;
              for (const domain of nettruyenDomains) {
                try {
                  const targetUrl = domain + pathAndQuery;
                  send(`📡 Thử kết nối tọa độ NetTruyen: ${domain}...`, "info");
                  
                  const res = await axios.get(targetUrl, {
                    headers: buildHeaders(domain),
                    responseType: 'arraybuffer',
                    timeout: 12000,
                    maxRedirects: 3,
                  });

                  html = new TextDecoder('utf-8').decode(res.data);
                  
                  if (isCloudflareBlocked(html)) {
                    send(`⚠️ ${domain} bị Cloudflare chặn. Kích hoạt Puppeteer Stealth Bypass...`, "warn");
                    html = await PuppeteerService.getHtml(
                      targetUrl,
                      '.detail-info, .title-detail, .works-chapter-list, .works-chapter-list-wrap',
                      customCookie,
                      reqUserAgent
                    );
                    if (isCloudflareBlocked(html)) {
                      send(`⚠️ ${domain} vẫn bị chặn sau khi dùng Puppeteer.`, "warn");
                      continue;
                    }
                  }
                  
                  // Verify it's actually a valid manga page (not an error page)
                  if (html.length > 5000 && (html.includes('truyen-tranh') || html.includes('chapter') || html.includes('comic'))) {
                    successDomain = domain;
                    send(`🔓 Truy cập thành công via ${domain}!`, "success");
                    found = true;
                    break;
                  }
                } catch (e: any) {
                  send(`⚠️ ${domain}: ${e.response?.status || 'Timeout/Error'}`, "warn");
                }
              }
              
              if (!found) {
                throw new Error("Tất cả tọa độ NetTruyen đều bị chặn. Hãy thử: (1) Mở trang web trên trình duyệt, vượt Captcha, rồi copy Cookie chứa 'cf_clearance'. (2) Hoặc thử lại sau 5 phút.");
              }
            } else if (url.includes('uukan.net')) {
              // ── UUKAN.NET SPECIAL HANDLER ──────────────────────────────────
              // Vấn đề: buildHeaders() gửi sec-ch-ua Client Hint headers.
              // Khi gửi từ Node.js server, Cloudflare phát hiện fingerprint không
              // khớp browser thật → kích hoạt challenge.
              // Giải pháp: Dùng headers TỐI GIẢN (chỉ UA + Accept + Language),
              // giống như curl/wget — ít metadata hơn = ít bị detect hơn.
              send("🚀 Phát hiện UUKan. Kích hoạt Giao thức Phantom Tối giản...", "info");
              
              const uukanHeaders = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'zh-TW,zh;q=0.9,zh-CN;q=0.8,en;q=0.7',
                'Cache-Control': 'no-cache',
                'Cookie': customCookie || '',
              };
              
              // Tầng 1: Axios minimal headers (không có sec-ch-ua fingerprint)
              let uukanBlocked = false;
              try {
                send("📡 Tầng 1: Thử Axios tối giản (không có Client Hint headers)...", "info");
                const res = await axios.get(url, {
                  headers: uukanHeaders,
                  responseType: 'arraybuffer',
                  timeout: 60000, // UUKan phản hồi chậm 50-90s
                  maxRedirects: 3,
                });
                html = new TextDecoder('utf-8').decode(res.data);
                if (isCloudflareBlocked(html)) {
                  uukanBlocked = true;
                  send("⚠️ Tầng 1 thất bại (Cloudflare). Chuyển sang Tầng 2...", "warn");
                } else {
                  send("✅ Tầng 1 thành công!", "success");
                }
              } catch (e: any) {
                uukanBlocked = true;
                send(`⚠️ Tầng 1 lỗi (${e.message?.substring(0, 50)}). Chuyển sang Tầng 2...`, "warn");
              }
              
              // Tầng 2: Puppeteer Stealth
              if (uukanBlocked) {
                try {
                  send("🤖 Tầng 2: Puppeteer Stealth Bypass...", "info");
                  html = await PuppeteerService.getHtml(
                    url, 
                    '.book.read, #txtcontent, dl, ul',
                    customCookie,
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                  );
                  if (isCloudflareBlocked(html)) {
                    send("⚠️ Tầng 2 thất bại (Cloudflare). Chuyển sang Tầng 3 (AJAX Direct)...", "warn");
                    // Tầng 3: Dùng HTML rỗng stub → AJAX fallback sẽ lấy đủ chương
                    html = `<html><head><title>UUKan</title></head><body></body></html>`;
                    send("🔄 Tầng 3: Dùng AJAX endpoint trực tiếp để lấy danh sách chương (bỏ qua trang chính)...", "info");
                  } else {
                    send("✅ Tầng 2 thành công!", "success");
                  }
                } catch (e: any) {
                  send(`⚠️ Puppeteer lỗi (${e.message?.substring(0, 60)}). Chuyển sang AJAX direct...`, "warn");
                  html = `<html><head><title>UUKan</title></head><body></body></html>`;
                }
              }
            } else {

              const res = await axios.get(url, {
                headers: buildHeaders(new URL(url).origin),
                responseType: 'arraybuffer',
                timeout: 15000,
                maxRedirects: 3,
              });
              
              // Auto-detect encoding
              const contentType = String(res.headers['content-type'] || '').toLowerCase();
              const isGbkHeader = contentType.includes('gbk') || contentType.includes('gb2312');
              const tempHtml = new TextDecoder('utf-8').decode(res.data);
              const isGbkMeta = tempHtml.includes('charset="gbk"') || tempHtml.includes('charset=gbk') || tempHtml.includes('charset="gb2312"') || tempHtml.includes('charset=gb2312');
              encoding = (isGbkHeader || isGbkMeta) ? 'gbk' : 'utf-8';
              html = new TextDecoder(encoding).decode(res.data);
              
              if (isCloudflareBlocked(html)) {
                send(`⚠️ Web bị Cloudflare chặn. Kích hoạt Puppeteer Stealth Bypass...`, "warn");
                const waitSels = ['.book_info', '.works-chapter-list', '.detail-info', '.title-detail', '.mybox', '.booknav2', '.works-chapter-list-wrap'];
                if (customChapterSelector) waitSels.push(customChapterSelector);
                html = await PuppeteerService.getHtml(url, waitSels.join(', '), customCookie, reqUserAgent);
                if (isCloudflareBlocked(html)) {
                  throw new Error("Hệ thống bị chặn bởi Cloudflare Anti-Bot. Hãy mở trang web trên trình duyệt, vượt Captcha, sau đó copy Cookie (phải chứa 'cf_clearance') rồi dán vào ô Neural Matrix Key.");
                }
              }
            }
          }

          if (!html) throw new Error("Không thể trích xuất dữ liệu từ bất kỳ tọa độ nào (Hoặc bị chặn IP)");

          const $ = cheerio.load(html);

          let title = $('meta[property="og:title"]').attr('content') || $('h1').first().text().trim();
          let author = $('meta[name="author"]').attr('content') || $('.author, .author-name, .info-item:contains("作者")').first().text().replace(/作者\s*[:：]\s*/i, '').trim();
          let description = ($('meta[property="og:description"]').attr('content') || $('.description, .summary, .intro').text().trim()).replace(/<[^>]*>/g, '').trim();

          if (url.includes('69shuba')) {
            title = $('.booknav2 h1 a').text().trim() || title;
            author = $('.booknav2 p a').first().text().trim() || author;
            description = $('.navtxt').text().trim() || description;
          }
          
          // UUKan specific: trang chính có thể đã bị block (dùng HTML stub rỗng)
          // Thử lấy title từ selector riêng của UUKan; nếu không có thì tìm truyện cũ theo sourceUrl
          if (url.includes('uukan.net')) {
            title = $('.mian h1 a, .mian h1, h1').first().text().trim() || title;
            author = $('.booknav2 p a, .info-list .author a').first().text().trim() || author;
            // Nếu title vẫn rỗng (trang chính bị block) → tìm truyện cũ theo URL
            if (!title || title === 'UUKan') {
              const existingByUrl = await prisma.story.findFirst({ where: { sourceUrl: url } });
              if (existingByUrl) {
                title = existingByUrl.title;
                send(`📊 Tìm thấy truyện cũ theo URL: "${title}". Tiếp tục quét chương...`, "info");
              } else {
                // Tạo tên tạm từ URL (ví dụ: /book/102/ → Book-102)
                const bookMatch = url.match(/book\/(\d+)/);
                title = bookMatch ? `UUKan-Book-${bookMatch[1]}` : 'UUKan-Unknown';
                send(`⚠️ Không lấy được metadata, dùng tên tạm: "${title}"`, "warn");
              }
            }
          }

          title = title || 'Thực thể không xác định';
          // Clean NetTruyen specific title clutter
          title = title.replace(/\s*\[Tới Chương\s*\d+\]\s*-\s*NetTruyen/i, '').trim();
          title = title.replace(/\s*-\s*NetTruyen\s*$/i, '').trim();

          let story = await prisma.story.findFirst({ where: { OR: [{ title }, { sourceUrl: url }] } });

          if (story) {
            send(`📊 Thực thể đã tồn tại: ${title}`, "info");
            await prisma.story.update({
              where: { id: story.id },
              data: {
                author: author || story.author,
                description: description || story.description,
                tags: story.tags,
                status: story.status,
                type: storyType,
              }
            });
          } else {
            const coverImage = $('meta[property="og:image"]').attr('content') || $('.thumbnail img, .book-img img, .cover img').attr('src') || 'https://images.unsplash.com/photo-1543002588-bfa74002ed7e?w=300';
            story = await prisma.story.create({
              data: {
                title, author, sourceUrl: url, status: 0, isApproved: true, type: storyType,
                description,
                coverImage: coverImage.startsWith('http') ? coverImage : new URL(coverImage, successDomain).href,
              }
            });
            send("✨ Khởi tạo thực thể thành công.", "success");
          }

          // ── CHAPTER COLLECTION ──────────────────────────────────────────────
          // Extract the story's own URL path to avoid picking up links from
          // sidebar/trending/related sections that belong to OTHER stories.
          let storyPath = '';
          try { storyPath = new URL(url).pathname.replace(/\/$/, ''); } catch {}

          const extractChapterLinks = ($page: ReturnType<typeof cheerio.load>, base: string): {title: string, href: string}[] => {
            const links: {title: string, href: string}[] = [];

            // ── CUSTOM SELECTOR OVERRIDE ──
            if (customChapterSelector) {
               const els = $page(customChapterSelector).toArray();
               if (els.length > 0) {
                 for (const el of els) {
                   const href = $page(el).attr('href');
                   const text = $page(el).text().trim();
                   if (href && !href.includes('javascript')) {
                     try {
                       const absUrl = new URL(href, base).href;
                       links.push({ title: text || href, href: absUrl });
                     } catch {}
                   }
                 }
                 if (links.length > 0) return links;
               }
            }

            // ── STRUCTURED CONTAINER EXTRACTION ──
            // If the site uses a known chapter list container, trust it completely.
            // This bypasses strict regex filters that might miss weirdly formatted URLs.
            const listSelectors = [
              '#nt_listchapter ul li a', 
              '.list-chapter ul li a', 
              '#nt_listchapter a',
              '.list-chapter a',
              '.chapter-list a',
              '#chapter-list a',
              '.l-chapters a',
              '.works-chapter-list a',
              'ul.main.version-chap li a',
              // UUKan: chapter links are listed as direct <a> in the page body
              '.book.read a[href*=".html"]',
              'dl dd a[href*=".html"]',
              'ul li a[href*=".html"]',
            ];
            
            for (const sel of listSelectors) {
               const els = $page(sel).toArray();
               if (els.length > 0) {
                 for (const el of els) {
                   const href = $page(el).attr('href');
                   const text = $page(el).text().trim();
                   if (href && text && !href.includes('javascript')) {
                     try {
                       const absUrl = new URL(href, base).href;
                       const cleanTitle = text.replace(/^(Đọc từ đầu|Mới nhất|Xem thêm)\s*:?\s*/i, '').trim();
                       if (cleanTitle) links.push({ title: cleanTitle, href: absUrl });
                     } catch {}
                   }
                 }
                 // If we found a significant number of links in a dedicated container, return them immediately
                 if (links.length > 3) return links; 
               }
            }

            // 69shuba: use specific catalog selector
            if (url.includes('69shuba')) {
              $page('.catalog ul li a').each((_, el) => {
                const href = $page(el).attr('href');
                const text = $page(el).text().trim();
                if (href && text && !href.includes('javascript')) {
                  const absUrl = new URL(href, base).href;
                  if (absUrl.match(/\/txt\/\d+\/\d+/) || absUrl.match(/\d+\.html$/)) {
                    links.push({ title: text, href: absUrl });
                  }
                }
              });
            }

            // ── GENERIC FALLBACK ──
            if (links.length === 0) {
              $page('a').each((_, el) => {
                const href = $page(el).attr('href');
                const text = $page(el).text().trim();
                if (!href || !text || text.length > 120 || href.includes('javascript')) return;
                try {
                  const absUrl = new URL(href, base).href;
                  // STRICT FILTER: only accept links that are related to this story
                  if (storyPath) {
                    const absPath = new URL(absUrl).pathname;
                    const segments = storyPath.split('/').filter(Boolean);
                    const slug = segments.length > 0 ? segments[segments.length - 1].replace(/\.(html|php|jsp)$/, '') : '';
                    const isRelated = absPath.startsWith(storyPath + '/') || 
                                      absPath.startsWith(storyPath + '-') || 
                                      (slug.length > 3 && absPath.includes(slug));
                    if (!isRelated) return;
                  }
                  const isChapterLink =
                    absUrl.match(/\/(chapter|chuong|chap|c|ep)[\/-]?\d+/i) ||
                    absUrl.match(/(chapter|chuong|chap|ep)[-_]?\d+/i) ||
                    absUrl.match(/\/chuong-\d+/) ||
                    absUrl.match(/\/txt\/\d+\/\d+/) ||
                    (absUrl.match(/\d+\.html$/) && (text.match(/^(Chương|Chapter|Chap|Ch|C|第)\s*\d+/i) || text.length < 60));
                  if (isChapterLink) {
                    const cleanTitle = text.replace(/^(Đọc từ đầu|Mới nhất|Xem thêm)\s*:?\s*/i, '').trim();
                    if (cleanTitle && !['Đọc từ đầu', 'Mới nhất', 'Xem thêm', 'Đọc tiếp'].includes(cleanTitle)) {
                      links.push({ title: cleanTitle || text, href: absUrl });
                    }
                  }
                } catch {}
              });
            }
            return links;
          };

          let chapterLinks = extractChapterLinks($, successDomain);
          
          // ── SPECIAL FALLBACK FOR UUKAN.NET (AND SIMILAR) ──
          // Sites like uukan.net load the full chapter list via AJAX (/book/{id}/ajax_index.html)
          // UUKan does NOT embed the string 'ajax_index.html' in the page HTML,
          // so we must hardcode the trigger based on the URL.
          const isUUKan = url.includes('uukan.net');
          if (isUUKan || html.includes('ajax_index.html') || html.includes('LoadMore')) {
             send(`🔄 Phát hiện cào chương qua AJAX${isUUKan ? ' (UUKan)' : ''}. Đang tải toàn bộ danh sách...`, "info");
             try {
                const ajaxUrl = `${new URL(url).origin}${storyPath}/ajax_index.html`;
                send(`📡 Gọi AJAX endpoint: ${ajaxUrl}`, "info");
                const ajaxRes = await axios.get(ajaxUrl, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
                    'Referer': url,
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Cookie': customCookie || ''
                  },
                  timeout: 30000,
                  responseType: 'arraybuffer',
                  maxRedirects: 3,
                });
                const ajaxHtml = new TextDecoder(encoding).decode(ajaxRes.data);
                const $ajax = cheerio.load(ajaxHtml);
                const ajaxLinks = extractChapterLinks($ajax, successDomain);
                
                // Trộn link mới vào danh sách cũ
                const existingUrls = new Set(chapterLinks.map(l => l.href));
                let newCount = 0;
                for (const link of ajaxLinks) {
                   if (!existingUrls.has(link.href)) {
                      chapterLinks.push(link);
                      existingUrls.add(link.href);
                      newCount++;
                   }
                }
                send(`✅ AJAX thành công (+${newCount} chương mới), tổng cộng: ${chapterLinks.length} chương.`, "success");
             } catch (e: any) {
                send(`⚠️ Lỗi AJAX (${e.message?.substring(0, 60)}). Tiếp tục với danh sách hiện có...`, "warn");
             }
          }

          send(`📋 Trang 1: thu thập ${chapterLinks.length} chương...`, "info");

          // ── SEQUENTIAL FALLBACK for AJAX-paginated sites ─────────────────
          // When the chapter list is loaded via JavaScript (AJAX), static scraping
          // only captures the latest chapter. We detect this and generate all URLs.
          const tryExtractTotalChapters = (): number => {
            // 1. From page title: "Tới Chương 61", "[61 chương]", "Chapter 61"
            const titleText = $('title').text() + ' ' + $('h1').text() + ' ' + $('meta[property="og:title"]').attr('content');
            let maxNum = 0;
            const titleMatch = titleText.match(/(?:Tới|tới|đến|Chap|Chapter|chương|Chương)\s+(\d+)/i)
                        || titleText.match(/\[(\d+)\s*(?:chương|chapter|chap)\]/i)
                        || titleText.match(/(\d+)\s*(?:chương|chapter)/i);
            if (titleMatch) maxNum = parseInt(titleMatch[1]);

            // 2. Scan scraped links for the highest chapter number (crucial for sites that only render the latest 20 chapters in HTML)
            for (const link of chapterLinks) {
                const numMatch = link.title.match(/(?:Chương|Chapter|Chap|C|Bài|Hồi|Phần)\s*(\d+)/i) || link.href.match(/(?:chuong|chapter|chap)-(\d+)/i);
                if (numMatch) {
                    const num = parseInt(numMatch[1]);
                    if (num > maxNum) maxNum = num;
                }
            }
            return maxNum;
          };

          const detectChapterUrlPattern = (): string | null => {
            // Look at existing chapter links to detect the URL pattern
            const sample = chapterLinks[0]?.href || '';
            if (sample.match(/\/chuong-\d+/)) return 'chuong';
            if (sample.match(/\/chapter-\d+/)) return 'chapter';
            if (sample.match(/\/chap-\d+/)) return 'chap';
            // Also check the current URL pattern from page links
            const allLinks = $('a[href]').map((_, el) => $(el).attr('href') || '').get();
            for (const href of allLinks) {
              if (href.includes(storyPath + '/chuong-') || href.includes(storyPath + '-chuong-')) return 'chuong';
              if (href.includes(storyPath + '/chapter-') || href.includes(storyPath + '-chapter-')) return 'chapter';
              if (href.includes(storyPath + '/chap-') || href.includes(storyPath + '-chap-')) return 'chap';
            }
            return null;
          };

          const totalFromPage = tryExtractTotalChapters();
          const pattern = detectChapterUrlPattern();

          if (totalFromPage > 0 && chapterLinks.length < totalFromPage * 0.8 && pattern) {
            send(`🔄 Phát hiện trang dùng AJAX (Bị ẩn chương cũ). Tạo ${totalFromPage} URL tuần tự theo pattern /${pattern}-N...`, "info");
            const baseStoryUrl = `${new URL(url).origin}${storyPath}`;
            const separator = chapterLinks[0]?.href.includes(storyPath + '/') ? '/' : '-';
            const generatedLinks: {title: string, href: string}[] = [];
            for (let n = 1; n <= totalFromPage; n++) {
              generatedLinks.push({
                title: `Chapter ${n}`,
                href: `${baseStoryUrl}${separator}${pattern}-${n}`
              });
            }
            
            // Detect current order of the scraped list to ensure seamless merging
            let isCurrentDesc = false;
            if (chapterLinks.length > 1) {
                const first = parseInt(chapterLinks[0].title.match(/\d+/)?.[0] || '0');
                const last = parseInt(chapterLinks[chapterLinks.length - 1].title.match(/\d+/)?.[0] || '0');
                if (first > last && last > 0) isCurrentDesc = true;
            }
            if (isCurrentDesc) {
                generatedLinks.reverse();
            }

            // Merge: keep any real links (they have correct titles), fill gaps with generated
            const realHrefs = new Set(chapterLinks.map(l => l.href));
            for (const gen of generatedLinks) {
              if (!realHrefs.has(gen.href)) chapterLinks.push(gen);
            }
            send(`✅ Đã tạo đủ ${chapterLinks.length} URL chương.`, "success");
          }

          // Multi-page pagination
          const fetchPage = async (pageUrl: string): Promise<string | null> => {
            try {
              const safe = await isSafeExternalUrl(pageUrl);
              if (!safe.safe) return null;
              const res = await axios.get(pageUrl, {
                headers: buildHeaders(successDomain || new URL(url).origin),
                timeout: 15000,
                responseType: 'arraybuffer',
                maxRedirects: 3,
              });
              return new TextDecoder(encoding).decode(res.data);
            } catch { return null; }
          };

          const paginationPatterns = [
            (base: string, p: number) => `${base}?page=${p}`,
            (base: string, p: number) => `${base}/trang-${p}`,
            (base: string, p: number) => `${base}/page/${p}`,
            (base: string, p: number) => `${base}?p=${p}`,
          ];

          let usedPattern = -1;
          for (let pi = 0; pi < paginationPatterns.length; pi++) {
            const testUrl = paginationPatterns[pi](url, 2);
            const testHtml = await fetchPage(testUrl);
            if (testHtml) {
              const $test = cheerio.load(testHtml);
              const testLinks = extractChapterLinks($test, successDomain);
              const newOnes = testLinks.filter(l => !chapterLinks.some(cl => cl.href === l.href));
              if (newOnes.length > 0) {
                usedPattern = pi;
                chapterLinks.push(...newOnes);
                send(`📋 Trang 2: +${newOnes.length} chương mới...`, "info");
                break;
              }
            }
          }

          if (usedPattern >= 0) {
            for (let page = 3; page <= 500; page++) {
              const pageUrl = paginationPatterns[usedPattern](url, page);
              const pageHtml = await fetchPage(pageUrl);
              if (!pageHtml) break;
              const $p = cheerio.load(pageHtml);
              const newLinks = extractChapterLinks($p, successDomain).filter(l => !chapterLinks.some(cl => cl.href === l.href));
              if (newLinks.length === 0) break;
              chapterLinks.push(...newLinks);
              if (page % 5 === 0) send(`📋 Trang ${page}: tổng ${chapterLinks.length} chương...`, "info");
            }
          }

          // Sort & deduplicate: Preserve natural DOM order instead of destructive regex sorting
          chapterLinks = chapterLinks.filter((v, i, a) => a.findIndex(t => t.href === v.href) === i);
          
          // Detect if the site lists chapters from newest to oldest (descending)
          let isDescending = false;
          let firstNum = -1, lastNum = -1;
          
          // Find the first recognizable number in the first few chapters
          for (let i = 0; i < Math.min(15, chapterLinks.length); i++) {
             const m = chapterLinks[i].title.match(/\d+/);
             if (m) { firstNum = parseInt(m[0]); break; }
          }
          // Find the last recognizable number in the last few chapters
          for (let i = chapterLinks.length - 1; i >= Math.max(0, chapterLinks.length - 15); i--) {
             const m = chapterLinks[i].title.match(/\d+/);
             if (m) { lastNum = parseInt(m[0]); break; }
          }
          
          // If first chapter number > last chapter number, it's descending (e.g., Chap 100 -> Chap 1)
          if (firstNum > -1 && lastNum > -1 && firstNum > lastNum) {
             isDescending = true;
          }
          
          if (isDescending) {
             send("🔄 Phát hiện danh sách chương ngược (Mới -> Cũ), tiến hành đảo chiều...", "info");
             chapterLinks.reverse();
          }

          send(`✅ Thu thập xong: ${chapterLinks.length} chương (đã sắp xếp).`, "success");

          if (chapterLinks.length === 0) {
            send("🚨 CẢNH BÁO: Không tìm thấy chương nào.", "error");
            controller.close();
            return;
          }

          if (story && rebuild) {
            send("Ghi đè từng chương sau khi tải thành công. Giữ các chương còn lại.", "warn");
          }

          send(`📡 Tìm thấy ${chapterLinks.length} tọa độ chương. Bắt đầu truyền tải...`, "success");

          // ── CRITICAL: Rewrite chapter URLs to use the WORKING domain ──
          // When we found a working mirror but chapter links still point to the blocked domain
          const originalOrigin = new URL(url).origin;
          if (successDomain && successDomain !== originalOrigin) {
            send(`🔄 Chuyển đổi URL chương từ ${originalOrigin} → ${successDomain}`, "info");
            chapterLinks = chapterLinks.map(link => ({
              ...link,
              href: link.href.replace(originalOrigin, successDomain)
            }));
          }

          let totalSuccess = 0;
          let totalSkipped = 0;

          for (let i = 0; i < chapterLinks.length; i++) {
            if (clientDisconnected || req.signal?.aborted) {
              break;
            }
            const chap = chapterLinks[i];
            const chapUrlCheck = await isSafeExternalUrl(chap.href);
            if (!chapUrlCheck.safe) {
              send(`⚠️ Chặn URL chương không an toàn (${chapUrlCheck.reason}): ${chap.title}`, "warn");
              totalSkipped++;
              continue;
            }
            // ── ANTI-BOT JITTER ──
            // Thêm độ trễ ngẫu nhiên từ 1.5s đến 3.5s để đánh lừa WAF (Web Application Firewall)
            const jitterDelay = 1500 + Math.floor(Math.random() * 2000);
            await new Promise(resolve => setTimeout(resolve, jitterDelay));
            
            let success = false;
            let retryCount = 0;
            while (!success && retryCount < 3) {
              try {
                // UUKan: dùng minimal headers (không có sec-ch-ua) để tránh Cloudflare
                const headersObj: Record<string, string> = isUUKan ? {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                  'Accept-Language': 'zh-TW,zh;q=0.9,zh-CN;q=0.8,en;q=0.7',
                  'Referer': url,
                  'Cookie': customCookie || '',
                } : buildHeaders(successDomain || new URL(url).origin);
                if (!isUUKan && customCookie) headersObj['Cookie'] = customCookie;
                
                const resChap = await axios.get(chap.href, {
                  headers: headersObj,
                  responseType: 'arraybuffer',
                  // UUKan phản hồi rất chậm (50-90s), tăng timeout tương ứng
                  timeout: isUUKan ? 65000 : 20000,
                  maxRedirects: 3,
                });
                
                let chapHtml = new TextDecoder(encoding).decode(resChap.data);
                
                // ── Check if Cloudflare blocked this specific chapter ──
                if (isCloudflareBlocked(chapHtml)) {
                  send(`⚠️ Chương ${i+1} bị Cloudflare chặn. Kích hoạt Puppeteer Stealth Bypass...`, "warn");
                  const waitSels = ['.page-chapter', '.reading-detail', '.chapter-content', '.vung_doc', '.vung-doc', '#chapter-content', '.container-chapter-reader', '.box-chap', '.read-content', '.chapter_content'];
                  if (customContentSelector) waitSels.push(customContentSelector);
                  chapHtml = await PuppeteerService.getHtml(chap.href, waitSels.join(', '), customCookie, reqUserAgent);
                  if (isCloudflareBlocked(chapHtml)) {
                    throw new Error("Cloudflare chặn trang chương. Puppeteer bypass thất bại.");
                  }
                }
                
                if (storyType === 1) {
                  // ── MANGA MODE: DOM EXTRACTOR ──
                  const extractImages = (html: string) => {
                    const $c = cheerio.load(html);
                    $c('script, style, iframe, .ads, .social-share, nav, header, footer, .comments, .comment-area, #comments, .fb-comments').remove();
                    let imgEls: any[] = [];
                    if (customContentSelector) {
                      const found = $c(customContentSelector).toArray();
                      if (found.length > 0) imgEls = found;
                    }
                    
                    if (imgEls.length === 0) {
                      const imgSelectors = [
                        '.reading-detail img', '.chapter-content img', '.page-chapter img', 
                        '.vung_doc img', '.vung-doc img', '#chapter-content img', 
                        '.container-chapter-reader img', '.box-chap img', '.read-content img', '.chapter_content img'
                      ];
                      for (const sel of imgSelectors) {
                        const found = $c(sel).toArray();
                        if (found.length > 1) { imgEls = found; break; }
                      }
                    }
                    
                    // Generic fallback: if no structured selector matched, extract all images on the page
                    if (imgEls.length === 0) {
                      imgEls = $c('img').toArray();
                    }
                    
                    const badKeywords = ['logo', 'avatar', 'banner', 'icon', 'ads', 'thumb', 'emoji', 'emote', 'sticker', 'quang-cao', 'btn', 'bg'];
                    if (imgEls.length > 0) {
                      return imgEls
                        .map(el => $c(el).attr('data-cdn') || $c(el).attr('data-original') || $c(el).attr('data-src') || $c(el).attr('data-lazy-src') || $c(el).attr('src') || '')
                        .filter(src => src.trim().length > 0)
                        .map(src => {
                          const s = src.trim();
                          if (s.startsWith('//')) return 'https:' + s;
                          if (s.startsWith('/')) return new URL(s, successDomain || new URL(url).origin).href;
                          return s;
                        })
                        .filter(src => src.startsWith('http'))
                        .filter(src => !badKeywords.some(kw => src.toLowerCase().includes(kw)));
                    }
                    return [];
                  };

                  let imageUrls = extractImages(chapHtml);
                  
                  if (imageUrls.length === 0) {
                    send(`⚠️ Không tìm thấy ảnh bằng Axios cho Chương ${i+1}. Kích hoạt Puppeteer để render JS...`, "warn");
                    try {
                       const waitSels = ['.page-chapter', '.reading-detail', '.chapter-content', '.vung_doc', '.vung-doc', '#chapter-content', '.container-chapter-reader', '.box-chap', '.read-content', '.chapter_content'];
                       if (customContentSelector) waitSels.push(customContentSelector);
                       const pupHtml = await PuppeteerService.getHtml(chap.href, waitSels.join(', '), customCookie, reqUserAgent);
                       imageUrls = extractImages(pupHtml);
                    } catch (e) {
                       send(`❌ Puppeteer thất bại: ${e}`, "error");
                    }
                  }

                  if (imageUrls.length === 0) {
                    throw new Error("Không có ảnh hợp lệ hoặc bị chặn truy cập.");
                  }

                  // ── KHÔNG LỌC THEO ĐƯỜNG DẪN (maxPath) NỮA ──
                  // Rất nhiều trang truyện tranh (như NetTruyen) phân bổ ảnh của cùng 1 chương 
                  // lên nhiều server hoặc nhiều thư mục CDN khác nhau để cân bằng tải.
                  // Việc lọc theo maxPath sẽ làm mất 80% số ảnh hợp lệ của chương!
                  // Thay vào đó, chúng ta tin tưởng vào Content Selectors (vd: .page-chapter img)
                  // và bộ lọc badKeywords đã thực hiện ở trên là đủ.
                  
                  // Sort by page number for correct order
                  imageUrls.sort((a, b) => {
                    const getNum = (s: string) => {
                      // Remove query strings before matching
                      const cleanS = s.split('?')[0];
                      const m = cleanS.match(/page_(\d+)/i) || cleanS.match(/_(\d+)\.\w+$/) || cleanS.match(/\/(\d+)\.\w+$/);
                      return m ? parseInt(m[1]) : 0;
                    };
                    return getNum(a) - getNum(b);
                  });

                  // Deduplicate fallback CDNs by checking filename
                  const seenFiles = new Set<string>();
                  imageUrls = imageUrls.filter(url => {
                    const filename = url.split('/').pop()?.split('?')[0];
                    if (!filename) return true;
                    if (seenFiles.has(filename)) return false;
                    seenFiles.add(filename);
                    return true;
                  });

                  if (imageUrls.length > 0) {
                    const pages = validatedImages(imageUrls);
                    await prisma.$transaction(async (tx) => {
                      const savedChap = await tx.chapter.upsert({
                        where: { storyId_chapterNumber: { storyId: story!.id, chapterNumber: i + 1 } },
                        update: { title: chap.title },
                        create: { storyId: story!.id, chapterNumber: i + 1, title: chap.title, contentOriginal: '' }
                      });
                      await replaceChapterImages(tx, savedChap.id, pages);
                    });
                    send(`🖼️ Chương ${i+1}/${chapterLinks.length}: ${imageUrls.length} ảnh — ${chap.title}`, "info");
                    totalSuccess++;
                  } else {
                    // ── DIAGNOSTIC: why 0 images? ──
                    const htmlLen = chapHtml.length;
                    const imgTagCount = (chapHtml.match(/<img/gi) || []).length;
                    const hasLazyLoad = chapHtml.includes('data-src') || chapHtml.includes('data-original') || chapHtml.includes('data-lazy');
                    const hasJsRender = chapHtml.includes('__NEXT_DATA__') || chapHtml.includes('window.__DATA__');
                    send(`⚠️ Chương ${i+1}: 0 ảnh (HTML: ${(htmlLen/1024).toFixed(0)}KB, img tags: ${imgTagCount}, lazy: ${hasLazyLoad}, JS-render: ${hasJsRender})`, "warn");
                    totalSkipped++;
                  }
                } else {
                  // ── NOVEL MODE: extract text content ────────────────────────
                  const $chap = cheerio.load(chapHtml);
                  const contentSelectors = [
                    '#txtcontent', '.readcotent', '#chaptercontent', '#book_text', 
                    '.txtnav', '.read-content', '.chapter-content', '.chapter-body',
                    '#content', '.content', '.box-chap', '.reading-detail'
                  ];
                  
                  // Clean up potential noise before extraction
                  $chap('style, script, noscript, .overlay, .login-required, .breadcrumb, .bread-crumb, .navigation, .nav, .menu, .header, .footer, .ads, .social, .sharing, .author-note-top').remove();
                  
                  const contentNode = $chap(customContentSelector || contentSelectors.join(', ')).first();
                  let contentText = "";
                  if (contentNode.length > 0) {
                    // Pre-process line breaks
                    contentNode.find('br, p, div').each((_, el: any) => { 
                      $chap(el).prepend('\n'); 
                    });
                    
                    // Specific cleaning for noisy containers like .content or #content
                    // IMPORTANT: Do NOT remove <a> tags from specific, trustworthy selectors
                    // like #txtcontent (UUKan) or .readcotent, as they contain real content.
                    const selector = customContentSelector || contentSelectors.find(s => $chap(s).length > 0);
                    const isBroadSelector = selector && (
                      selector === '.content' || selector === '#content' || 
                      selector === '.chapter-body' || selector === '.reading-detail' ||
                      selector === '.box-chap'
                    );
                    if (isBroadSelector) {
                        // Only remove nav elements inside broad/noisy containers
                        contentNode.find('h1, h2, h3, .title, .breadcrumb, a').remove();
                    } else if (selector && !['#txtcontent', '.readcotent', '#book_text', '.txtnav', '#chaptercontent'].includes(selector)) {
                        // For medium-trust selectors: only remove obvious nav elements, keep <a>
                        contentNode.find('h1, h2, h3, .title, .breadcrumb').remove();
                    }
                    // For high-trust selectors (#txtcontent, .readcotent etc.): no removal

                    contentText = contentNode.text().trim();
                    
                    // Final Deep Clean for junk text
                    const scrapDebris = [
                      /投票推荐/g, /加入书签/g, /小说报错/g, /上一章/g, /下一章/g, /目录/g, 
                      /关灯/g, /字体/g, /推荐投票/g, /返回书页/g, /加入书架/g, /手机阅读/g,
                      /\(本章完\)/g, /\(未完待续\)/g, /求推荐/g, /\[本章完\]/g,
                      /\.overlay\s*\{[^}]*\}/gi,
                      /\.login-required[^{]*\{[^}]*\}/gi,
                      /(?:[.#][a-zA-Z0-9_\-\.:#]+)\s*\{[^}]*\}/g
                    ];
                    scrapDebris.forEach(pattern => {
                      contentText = contentText.replace(pattern, '');
                    });
                    contentText = contentText.trim();
                  }
                  if (contentText.length < 10) {
                    // Fallback: get text from <p> tags but ignore headers/footers/sidebars
                    const allP = $chap('body').find('p').not('header p, footer p, .sidebar p, .comments p, .menu p').map((_, el) => $chap(el).text().trim()).get().filter(t => t.length > 0).join('\n');
                    if (allP.length > 10) contentText = allP;
                  }
                  if (contentText.length > 10) {
                    await prisma.chapter.upsert({
                      where: { storyId_chapterNumber: { storyId: story!.id, chapterNumber: i + 1 } },
                      update: { title: chap.title, contentOriginal: contentText },
                      create: { storyId: story!.id, chapterNumber: i + 1, title: chap.title, contentOriginal: contentText }
                    });
                  } else {
                     throw new Error("Nội dung chương trống hoặc bị chặn mềm (Soft-block).");
                  }
                  totalSuccess++;
                }
                
                if (i % 5 === 0 || i === chapterLinks.length - 1) {
                  send(`📡 Tiến độ: ${i + 1}/${chapterLinks.length} (✅ ${totalSuccess} thành công | ⚠️ ${totalSkipped} bỏ qua)`, "info");
                }
                success = true;
                
              } catch (e: any) {
                retryCount++;
                if (retryCount >= 3) {
                  send(`⚠️ Bỏ qua chương ${i+1}: ${chap.title} — ${e.message?.substring(0, 80)}`, "warn");
                  totalSkipped++;
                  console.error(`Scanner error on ${chap.href}:`, e.message);
                } else {
                  send(`🔄 Thử lại chương ${i+1} lần ${retryCount + 1}/3...`, "info");
                  await new Promise(resolve => setTimeout(resolve, 8000));
                }
              }
            }
          }

          send(`📊 KẾT QUẢ TỔNG HỢP: ✅ ${totalSuccess} thành công / ⚠️ ${totalSkipped} bỏ qua / 📋 ${chapterLinks.length} tổng cộng`, totalSkipped > totalSuccess ? "warn" : "success");
          send(`💠 GIAO THỨC HOÀN TẤT. Hệ thống Nebula đã ổn định.`, "success");
          revalidateCatalogCaches(story!.id);
          controller.close();
        } catch (e: any) {
          send(`🚨 LỖI: ${e.message}`, "error");
          controller.close();
        }
      }
    });

    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
  } catch (error) {
    console.error("[Scanner API] Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống khi khởi chạy máy quét" }, { status: 500 });
  }
}
