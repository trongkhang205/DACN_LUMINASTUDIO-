import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { isSafeExternalUrl } from '@/lib/url-security';

puppeteer.use(StealthPlugin());

export class PuppeteerService {
  private static _browser: any = null;
  private static _browserPromise: Promise<any> | null = null;
  private static _idleTimer: ReturnType<typeof setTimeout> | null = null;
  private static _activePages = 0;
  private static readonly IDLE_CLOSE_MS = 45_000;

  /**
   * Shared Browser Pool (Idle-timed 45s):
   * Tái sử dụng 1 instance Chromium duy nhất khi cào nhiều chương liên tiếp
   * thay vì mở/đóng 50 tiến trình Chrome gây tràn RAM/CPU.
   */
  private static async acquireBrowser(): Promise<any> {
    if (this._idleTimer) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
    this._activePages++;

    try {
      if (this._browser && typeof this._browser.isConnected === 'function' && this._browser.isConnected()) {
        return this._browser;
      }

      if (!this._browserPromise) {
        this._browserPromise = puppeteer.launch({
          headless: true,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
          ],
        }).then((b: any) => {
          this._browser = b;
          b.on('disconnected', () => {
            if (this._browser === b) this._browser = null;
          });
          return b;
        }).finally(() => {
          this._browserPromise = null;
        });
      }

      return await this._browserPromise;
    } catch (err) {
      this._activePages = Math.max(0, this._activePages - 1);
      throw err;
    }
  }

  private static releaseBrowser(): void {
    this._activePages = Math.max(0, this._activePages - 1);
    if (this._activePages === 0 && this._browser) {
      if (this._idleTimer) clearTimeout(this._idleTimer);
      this._idleTimer = setTimeout(async () => {
        if (this._activePages === 0 && this._browser) {
          const b = this._browser;
          this._browser = null;
          this._idleTimer = null;
          await b.close().catch(() => {});
        }
      }, this.IDLE_CLOSE_MS);
    }
  }

  /**
   * Lấy mã nguồn HTML của một URL bằng trình duyệt ẩn danh (Headless Browser).
   * Giúp vượt rào Cloudflare và lấy dữ liệu DOM do AJAX render.
   */
  static async getHtml(url: string, waitForSelector?: string, cookie?: string, userAgent?: string): Promise<string> {
    const safeCheck = await isSafeExternalUrl(url);
    if (!safeCheck.safe) {
      throw new Error(`SSRF blocked in PuppeteerService.getHtml: ${safeCheck.reason}`);
    }
    const browser = await this.acquireBrowser();
    let page: any = null;

    try {
      page = await browser.newPage();
      
      // Giả lập User-Agent trùng khớp với trình duyệt của người dùng (tránh lệch fingerprint)
      await page.setUserAgent(
        userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      );

      // Cài đặt Cookies thủ công (chứa cf_clearance) trước khi di chuyển vào trang
      if (cookie) {
        try {
          const domain = new URL(url).hostname;
          const cookiePairs = cookie.split(';').map(p => p.trim()).filter(Boolean);
          const puppeteerCookies = cookiePairs.map(pair => {
            const index = pair.indexOf('=');
            if (index === -1) return null;
            const name = pair.substring(0, index).trim();
            const value = pair.substring(index + 1).trim();
            return {
              name,
              value,
              domain: domain.startsWith('.') ? domain : `.${domain}`,
              path: '/'
            };
          }).filter(Boolean) as any[];

          if (puppeteerCookies.length > 0) {
            await page.setCookie(...puppeteerCookies);
          }
        } catch (cookieErr) {
          console.warn("Failed to set cookies in Puppeteer:", cookieErr);
        }
      }
      
      try {
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
      } catch (e) {
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        } catch (e2) {}
      }
      
      // Vượt Cloudflare "Just a moment..." (Chờ tối đa 15s)
      const checkCloudflare = async () => {
        return await page.evaluate(() => {
           const t = document.title.toLowerCase();
           const bodyText = document.body ? document.body.innerText.toLowerCase() : '';
           return t.includes('just a moment') || t.includes('cloudflare') || t.includes('attention required') || bodyText.includes('cf-challenge') || bodyText.includes('ray id:');
        });
      };
      
      let isCloudflare = await checkCloudflare();
      if (isCloudflare) {
         for (let i = 0; i < 15; i++) {
            await new Promise(resolve => setTimeout(resolve, 1000));
            isCloudflare = await checkCloudflare();
            if (!isCloudflare) {
               await new Promise(resolve => setTimeout(resolve, 1500)); // Chờ thêm chút để redirect hoàn tất
               break;
            }
         }
      }
      
      if (waitForSelector) {
        await page.waitForSelector(waitForSelector, { timeout: 10000 }).catch(() => {});
      } else {
        // Chờ 2s để AJAX render danh sách (nếu có)
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
      
      const html = await page.content();
      return html;
    } finally {
      if (page) await page.close().catch(() => {});
      this.releaseBrowser();
    }
  }

  /**
   * Cào trực tiếp danh sách ảnh truyện tranh bằng trình duyệt Puppeteer.
   * Tự động cuộn trang (auto-scroll) để kích hoạt lazy loading và trích xuất URL ảnh chính xác.
   */
  static async scrapeImages(
    url: string,
    customSelector?: string,
    cookie?: string,
    userAgent?: string
  ): Promise<string[]> {
    const safeCheck = await isSafeExternalUrl(url);
    if (!safeCheck.safe) {
      throw new Error(`SSRF blocked in PuppeteerService.scrapeImages: ${safeCheck.reason}`);
    }
    const browser = await this.acquireBrowser();
    let page: any = null;

    try {
      page = await browser.newPage();
      await page.setUserAgent(
        userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
      );

      if (cookie) {
        try {
          const domain = new URL(url).hostname;
          const cookiePairs = cookie.split(';').map(p => p.trim()).filter(Boolean);
          const puppeteerCookies = cookiePairs.map(pair => {
            const index = pair.indexOf('=');
            if (index === -1) return null;
            const name = pair.substring(0, index).trim();
            const value = pair.substring(index + 1).trim();
            return {
              name,
              value,
              domain: domain.startsWith('.') ? domain : `.${domain}`,
              path: '/'
            };
          }).filter(Boolean) as any[];

          if (puppeteerCookies.length > 0) {
            await page.setCookie(...puppeteerCookies);
          }
        } catch (e) {}
      }

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
      } catch (e) {}

      // Wait a moment for Cloudflare/Initial scripts
      const checkCloudflare = async () => {
        return await page.evaluate(() => {
          const t = document.title.toLowerCase();
          const bodyText = document.body ? document.body.innerText.toLowerCase() : '';
          return t.includes('just a moment') || t.includes('cloudflare') || t.includes('attention required') || bodyText.includes('cf-challenge');
        });
      };
      
      let isCloudflare = await checkCloudflare();
      if (isCloudflare) {
        for (let i = 0; i < 15; i++) {
          await new Promise(r => setTimeout(r, 1000));
          isCloudflare = await checkCloudflare();
          if (!isCloudflare) {
            await new Promise(r => setTimeout(r, 1500));
            break;
          }
        }
      }

      // Wait for content selector or common reader container if available
      const commonWait = customSelector || '.reading-detail, .page-chapter, .chapter-content, #chapter-content, .container-chapter-reader, .box-chap, .read-content';
      await page.waitForSelector(commonWait, { timeout: 8000 }).catch(() => {});

      // Auto-scroll down to trigger lazy loading of all images
      await page.evaluate(async () => {
        await new Promise<void>((resolve) => {
          let currentPos = 0;
          const step = 800;
          const maxScroll = Math.min(document.body.scrollHeight || 35000, 35000);
          const timer = setInterval(() => {
            window.scrollBy(0, step);
            currentPos += step;
            if (currentPos >= maxScroll || currentPos >= (document.body.scrollHeight || 0)) {
              clearInterval(timer);
              window.scrollTo(0, 0);
              resolve();
            }
          }, 100);
        });
      });

      // Wait 1.5s after scrolling so triggered images load
      await new Promise(r => setTimeout(r, 1500));

      // Extract all image URLs from DOM
      const extractedUrls: string[] = await page.evaluate((customSel?: string) => {
        const badKeywords = ['logo', 'avatar', 'banner', 'ads', 'quang-cao', 'quangcao', 'facebook', 'icon'];
        let imgs: HTMLImageElement[] = [];

        if (customSel) {
          const customNodes = Array.from(document.querySelectorAll(customSel));
          if (customNodes.length > 0) {
            if (customNodes[0].tagName.toLowerCase() === 'img') {
              imgs = customNodes as HTMLImageElement[];
            } else {
              imgs = Array.from(document.querySelectorAll(`${customSel} img`)) as HTMLImageElement[];
            }
          }
        }

        if (imgs.length === 0) {
          const selectors = [
            '.page-chapter img', '.reading-detail img', '.chapter-content img',
            '.vung_doc img', '.vung-doc img', '#chapter-content img',
            '.container-chapter-reader img', '.box-chap img', '.read-content img',
            '.chapter_content img', '.reading-content img', '.viewer img', '#viewer img',
            '.reader-area img', '.entry-content img', '.wp-manga-chapter-img',
            '.chapter-img img', '.comic-content img', '.chapter-images img'
          ];
          for (const s of selectors) {
            const found = Array.from(document.querySelectorAll(s)) as HTMLImageElement[];
            if (found.length > 0) {
              imgs = found;
              break;
            }
          }
        }

        if (imgs.length === 0) {
          imgs = Array.from(document.querySelectorAll('img'));
        }

        const urls: string[] = [];
        for (const img of imgs) {
          const candidates = [
            img.getAttribute('data-cdn'),
            img.getAttribute('data-original'),
            img.getAttribute('data-src'),
            img.getAttribute('data-lazy-src'),
            img.getAttribute('data-full-url'),
            img.getAttribute('data-url'),
            img.getAttribute('data-image'),
            img.getAttribute('data-img'),
            img.getAttribute('data-actualsrc'),
            img.currentSrc,
            img.src
          ];

          for (const raw of candidates) {
            if (!raw || typeof raw !== 'string') continue;
            const src = raw.trim();
            if (!src || src.startsWith('data:image') || src.includes('loading.gif') || src.includes('placeholder') || src.includes('blank.gif')) continue;
            
            const lower = src.toLowerCase();
            if (badKeywords.some(kw => lower.includes(kw))) continue;

            let finalUrl = src;
            if (finalUrl.startsWith('//')) finalUrl = 'https:' + finalUrl;
            if (finalUrl.startsWith('/')) finalUrl = window.location.origin + finalUrl;

            if (finalUrl.startsWith('http')) {
              urls.push(finalUrl);
              break;
            }
          }
        }

        return urls;
      }, customSelector);

      return extractedUrls;
    } finally {
      if (page) await page.close().catch(() => {});
      this.releaseBrowser();
    }
  }
}
