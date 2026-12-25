import asyncio
import io
import ipaddress
import random
import re
import socket
import threading
import time
from collections import Counter, OrderedDict
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse

import httpx
import imagehash
import trafilatura
from bs4 import BeautifulSoup
from PIL import Image

try:
    from curl_cffi.requests import AsyncSession as CurlAsyncSession
    HAS_CURL_CFFI = True
except Exception:
    CurlAsyncSession = None  # type: ignore
    HAS_CURL_CFFI = False

# Danh sách từ khóa & tên miền quảng cáo / banner / credit phổ biến
BAD_IMAGE_KEYWORDS = (
    "logo",
    "avatar",
    "banner",
    "icon",
    "ads",
    "advert",
    "doubleclick",
    "googlesyndication",
    "thumb",
    "emoji",
    "emote",
    "sticker",
    "quang-cao",
    "quangcao",
    "shopee",
    "lazada",
    "tiki",
    "sponsor",
    "promo",
    "donate",
    "momo",
    "discord",
    "fanpage",
    "tuyen-dung",
    "tuyendung",
    "recruit",
    "credit",
    "btn",
    "loading",
    "placeholder",
    "spacer",
    "1x1",
    ".gif",
    ".svg",
)

BAD_AD_DOMAINS = (
    "doubleclick.net",
    "googlesyndication.com",
    "google-analytics.com",
    "facebook.com/tr",
    "mgid.com",
    "taboola.com",
    "outbrain.com",
    "propellerads.com",
    "exoclick.com",
    "adsterra.com",
)

DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


# ═══ [V18-GĐ4] DNS Safety LRU Cache (5 phút, tối đa 1.024 host — tránh chặn event-loop bởi socket.getaddrinfo lặp lại) ═══
_DNS_SAFE_CACHE: "OrderedDict[str, Tuple[bool, str, float]]" = OrderedDict()
_DNS_CACHE_LOCK = threading.Lock()
_DNS_CACHE_TTL = 300.0
_DNS_CACHE_MAX = 1024


def is_safe_http_url(raw_url: str) -> Tuple[bool, str]:
    try:
        parsed = urlparse(raw_url.strip())
        if parsed.scheme not in ("http", "https"):
            return False, "Chỉ hỗ trợ http/https"
        host = (parsed.hostname or "").lower()
        if not host or host in ("localhost", "127.0.0.1", "0.0.0.0", "::1") or host.endswith(".local"):
            return False, "Chặn địa chỉ nội bộ"
        now = time.monotonic()
        with _DNS_CACHE_LOCK:
            cached = _DNS_SAFE_CACHE.get(host)
            if cached and cached[2] > now:
                _DNS_SAFE_CACHE.move_to_end(host)
                return cached[0], cached[1]
        try:
            ip_obj = ipaddress.ip_address(host)
            if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved or ip_obj.is_multicast:
                return False, "Chặn IP riêng tư"
        except ValueError:
            try:
                infos = socket.getaddrinfo(host, None)
                for info in infos:
                    ip_str = info[4][0]
                    ip_obj = ipaddress.ip_address(ip_str)
                    if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved or ip_obj.is_multicast:
                        res = (False, "Tên miền trỏ vào IP nội bộ")
                        with _DNS_CACHE_LOCK:
                            _DNS_SAFE_CACHE[host] = (res[0], res[1], now + _DNS_CACHE_TTL)
                        return res
            except Exception:
                return False, "Không thể phân giải tên miền"
        with _DNS_CACHE_LOCK:
            if len(_DNS_SAFE_CACHE) >= _DNS_CACHE_MAX:
                _DNS_SAFE_CACHE.popitem(last=False)
            _DNS_SAFE_CACHE[host] = (True, "", now + _DNS_CACHE_TTL)
        return True, ""
    except Exception:
        return False, "URL không hợp lệ"


def _build_headers(referer: str = "", cookie: str = "", user_agent: str = "") -> Dict[str, str]:
    headers = {
        "User-Agent": user_agent or DEFAULT_UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
    }
    if referer:
        headers["Referer"] = referer
    if cookie:
        headers["Cookie"] = cookie
    return headers


def _is_bad_image_url(url: str) -> bool:
    if not url:
        return True
    low = url.strip().lower()
    if low.startswith("data:") or low.startswith("javascript:"):
        return True
    if any(dom in low for dom in BAD_AD_DOMAINS):
        return True
    if any(kw in low for kw in BAD_IMAGE_KEYWORDS):
        return True
    return False


def extract_clean_novel_text(html: str, custom_selector: str = "") -> str:
    """
    Trích xuất nội dung tiểu thuyết sạch rác HTML/menu/quảng cáo:
    - Nếu Admin chỉ định CSS selector riêng -> ưu tiên BeautifulSoup selector đó.
    - Mặc định dùng Trafilatura (thư viện hàng đầu về bóc nội dung sạch), fallback sang heuristic container.
    """
    if not html:
        return ""

    if custom_selector and custom_selector.strip():
        soup = BeautifulSoup(html, "lxml")
        for tag in soup.select("script, style, ins, iframe, .ads, .advertisement"):
            tag.decompose()
        node = soup.select_one(custom_selector.strip())
        if node:
            text = node.get_text("\n", strip=True)
            if len(text) >= 80:
                return _clean_novel_paragraphs(text)

    # Tầng 1: Trafilatura (loại sạch menu, sidebar, footer, box quảng cáo)
    try:
        extracted = trafilatura.extract(
            html,
            include_comments=False,
            include_tables=False,
            no_fallback=False,
            favor_recall=True,
        )
        if extracted and len(extracted.strip()) >= 180:
            return _clean_novel_paragraphs(extracted)
    except Exception:
        pass

    # Tầng 2: BeautifulSoup heuristic cho các site truyện Việt/Trung/Anh quen thuộc
    soup = BeautifulSoup(html, "lxml")
    for tag in soup.select("script, style, nav, header, footer, aside, ins, iframe, .ads, .advertisement, .comment"):
        tag.decompose()

    selectors = (
        "#chapter-c",
        ".chapter-c",
        ".chapter-content",
        "#chapter-content",
        ".reading-content",
        "#content",
        ".content",
        ".entry-content",
        "article",
    )
    for sel in selectors:
        node = soup.select_one(sel)
        if node:
            txt = node.get_text("\n", strip=True)
            if len(txt) >= 150:
                return _clean_novel_paragraphs(txt)

    return _clean_novel_paragraphs(soup.get_text("\n", strip=True))


def _clean_novel_paragraphs(raw: str) -> str:
    ad_line_patterns = (
        re.compile(r"(?i)(đọc truyện tại|nguồn truyện|theo dõi fanpage|ủng hộ nhóm dịch|truyenfull|truyenqq|nettruyen|wattpad\.com)"),
        re.compile(r"(?i)^(quảng cáo|advertisement|sponsored|chương trước|chương sau|mục lục)\s*$"),
    )
    lines = []
    for line in raw.replace("\r\n", "\n").split("\n"):
        s = re.sub(r"\s+", " ", line).strip()
        if not s:
            continue
        if any(p.search(s) for p in ad_line_patterns) and len(s) < 120:
            continue
        lines.append(s)
    return "\n\n".join(lines)


def extract_manga_image_urls(html: str, page_url: str, custom_selector: str = "") -> List[str]:
    if not html:
        return []
    soup = BeautifulSoup(html, "lxml")
    for tag in soup.select("script, style, nav, header, footer, aside, .comment, .comments, .ads, .advertisement"):
        tag.decompose()

    root = None
    if custom_selector and custom_selector.strip():
        root = soup.select_one(custom_selector.strip())
    if root is None:
        for sel in (
            ".reading-detail",
            ".chapter-content",
            ".page-chapter",
            ".container-chapter-reader",
            ".reading-content",
            "#chapter-content",
            "article",
        ):
            found = soup.select_one(sel)
            if found and len(found.find_all("img")) >= 2:
                root = found
                break
    if root is None:
        root = soup

    urls: List[str] = []
    seen = set()
    for img in root.find_all("img"):
        cand = (
            img.get("data-original")
            or img.get("data-src")
            or img.get("data-lazy-src")
            or img.get("data-cdn")
            or img.get("src")
            or ""
        ).strip()
        if not cand:
            continue
        if cand.startswith("//"):
            cand = "https:" + cand
        abs_url = urljoin(page_url, cand)
        if _is_bad_image_url(abs_url):
            continue
        if abs_url not in seen:
            seen.add(abs_url)
            urls.append(abs_url)
    return urls


async def _fetch_with_playwright(url: str, cookie: str = "", user_agent: str = "") -> Optional[str]:
    """
    Fallback nhẹ bằng Playwright Chromium cho các trang render JS động.
    Chặn sẵn font/video/analytics để tăng tốc và tiết kiệm băng thông.
    """
    try:
        from playwright.async_api import async_playwright
    except Exception:
        return None

    browser = None
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            try:
                context = await browser.new_context(
                    user_agent=user_agent or DEFAULT_UA,
                    viewport={"width": 1280, "height": 900},
                )
                page = await context.new_page()

                async def _route_handler(route):
                    r_type = route.request.resource_type
                    raw_url = route.request.url
                    r_url = raw_url.lower()
                    if not is_safe_http_url(raw_url)[0]:
                        await route.abort()
                        return
                    if r_type in ("font", "media", "stylesheet") or any(d in r_url for d in BAD_AD_DOMAINS):
                        await route.abort()
                    else:
                        await route.continue_()

                await page.route("**/*", _route_handler)
                if cookie:
                    await page.set_extra_http_headers({"Cookie": cookie})

                await page.goto(url, wait_until="domcontentloaded", timeout=20000)
                await page.wait_for_timeout(1200)
                return await page.content()
            finally:
                # [V18-GĐ4] Luôn đóng Chromium kể cả khi page.goto timeout -> 0 rò rỉ tiến trình trình duyệt
                await browser.close()
    except Exception:
        return None


def _decode_html_bytes(raw: bytes, content_type: str = "") -> str:
    """[V18-GĐ4] Giải mã chuẩn xác HTML đa bảng mã (UTF-8, GBK/GB18030, Big5, Shift-JIS, EUC-KR)."""
    if not raw:
        return ""
    ct = (content_type or "").lower()
    head_ascii = raw[:2500].decode("latin-1", errors="ignore").lower()
    if any(k in ct or k in head_ascii for k in ("gbk", "gb2312", "gb18030")):
        try:
            return raw.decode("gb18030", errors="replace")
        except Exception:
            pass
    if "big5" in ct or "big5" in head_ascii:
        try:
            return raw.decode("big5", errors="replace")
        except Exception:
            pass
    if any(k in ct or k in head_ascii for k in ("shift_jis", "shift-jis", "sjis", "cp932")):
        try:
            return raw.decode("cp932", errors="replace")
        except Exception:
            pass
    if any(k in ct or k in head_ascii for k in ("euc-kr", "ks_c_5601", "cp949")):
        try:
            return raw.decode("cp949", errors="replace")
        except Exception:
            pass
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        try:
            return raw.decode("gb18030", errors="replace")
        except Exception:
            return raw.decode("utf-8", errors="replace")


async def _safe_follow_curl_get(
    session: Any,
    url: str,
    headers: Dict[str, str],
    timeout: float = 15.0,
    max_hops: int = 5,
):
    cur_url = url
    for _ in range(max_hops + 1):
        ok, reason = is_safe_http_url(cur_url)
        if not ok:
            raise ValueError(f"Blocked unsafe redirect target: {reason}")
        resp = await session.get(cur_url, headers=headers, timeout=timeout, allow_redirects=False)
        status = int(resp.status_code)
        if status in (301, 302, 303, 307, 308):
            loc = resp.headers.get("location") if hasattr(resp, "headers") else None
            if not loc:
                return resp
            cur_url = urljoin(cur_url, str(loc).strip())
            continue
        return resp
    raise ValueError("Too many redirects")


async def _safe_follow_httpx_get(
    client: httpx.AsyncClient,
    url: str,
    headers: Dict[str, str],
    timeout: float = 14.0,
    max_hops: int = 5,
) -> httpx.Response:
    cur_url = url
    for _ in range(max_hops + 1):
        ok, reason = is_safe_http_url(cur_url)
        if not ok:
            raise ValueError(f"Blocked unsafe redirect target: {reason}")
        resp = await client.get(cur_url, headers=headers, timeout=timeout, follow_redirects=False)
        if resp.status_code in (301, 302, 303, 307, 308):
            loc = resp.headers.get("location")
            if not loc:
                return resp
            cur_url = urljoin(cur_url, str(loc).strip())
            continue
        return resp
    raise ValueError("Too many redirects")


async def _fetch_single_curl_cffi(
    session: Any,
    url: str,
    referer: str = "",
    cookie: str = "",
    user_agent: str = "",
    timeout: float = 15.0,
) -> Tuple[str, int]:
    headers = _build_headers(referer=referer, cookie=cookie, user_agent=user_agent)
    resp = await _safe_follow_curl_get(session, url, headers=headers, timeout=timeout)
    raw = resp.content or b""
    ct = resp.headers.get("content-type", "") if hasattr(resp, "headers") else ""
    return _decode_html_bytes(raw, ct), int(resp.status_code)


async def fetch_html_fast(
    client: httpx.AsyncClient,
    url: str,
    referer: str = "",
    cookie: str = "",
    user_agent: str = "",
    allow_playwright: bool = False,
    curl_session: Any = None,
    max_retries: int = 3,
) -> Tuple[str, int]:
    """
    Tải HTML tốc độ cao kết hợp:
    1) curl_cffi (giả lập chuẩn TLS/HTTP2 trình duyệt Chrome thật) -> giảm 403/reset kết nối
    2) Adaptive Backoff + Jitter khi gặp 429 / 502 / 503 / 504 hoặc rớt kết nối
    3) Fallback httpx HTTP/2 -> Playwright (nếu allow_playwright=True)
    """
    ok, reason = is_safe_http_url(url)
    if not ok:
        raise ValueError(reason)

    last_html = ""
    last_status = 0

    for attempt in range(max(1, max_retries)):
        try:
            if curl_session is not None:
                html, status = await _fetch_single_curl_cffi(
                    curl_session,
                    url,
                    referer=referer,
                    cookie=cookie,
                    user_agent=user_agent,
                )
            elif HAS_CURL_CFFI and CurlAsyncSession is not None:
                async with CurlAsyncSession(impersonate="chrome", verify=True) as tmp_curl:
                    html, status = await _fetch_single_curl_cffi(
                        tmp_curl,
                        url,
                        referer=referer,
                        cookie=cookie,
                        user_agent=user_agent,
                    )
            else:
                resp = await _safe_follow_httpx_get(
                    client,
                    url,
                    headers=_build_headers(referer=referer, cookie=cookie, user_agent=user_agent),
                    timeout=14.0,
                )
                html = _decode_html_bytes(resp.content or b"", resp.headers.get("content-type", ""))
                status = int(resp.status_code)

            last_html, last_status = html, status
            if status == 200 and len(html) > 400:
                return html, 200

            # Gặp 429 / 502 / 503 / 504 -> giãn nhịp Adaptive Backoff có jitter rồi thử lại!
            if status in (429, 502, 503, 504) and attempt + 1 < max_retries:
                backoff = (0.8 * (2.1 ** attempt)) + random.uniform(0.15, 0.55)
                await asyncio.sleep(min(6.0, backoff))
                continue

            # [V18-GĐ4] Không gọi fallback thừa trên 404/410 & dùng _decode_html_bytes cho httpx fallback
            if status not in (200, 404, 410) and attempt == 0:
                try:
                    resp2 = await _safe_follow_httpx_get(
                        client,
                        url,
                        headers=_build_headers(referer=referer, cookie=cookie, user_agent=user_agent),
                        timeout=14.0,
                    )
                    decoded2 = _decode_html_bytes(resp2.content or b"", resp2.headers.get("content-type", ""))
                    if resp2.status_code == 200 and len(decoded2) > 400:
                        return decoded2, 200
                except Exception:
                    pass
            break
        except Exception:
            if attempt + 1 < max_retries:
                backoff = (0.7 * (2.0 ** attempt)) + random.uniform(0.1, 0.45)
                await asyncio.sleep(min(5.0, backoff))
                continue

    if allow_playwright:
        pw_html = await _fetch_with_playwright(url, cookie=cookie, user_agent=user_agent)
        if pw_html and len(pw_html) > 400:
            return pw_html, 200

    return last_html, last_status


def _discover_next_toc_page_url(html: str, current_url: str) -> Optional[str]:
    """Phát hiện trang mục lục kế tiếp (?page=2, /trang-2/, rel='next', .pagination a)."""
    if not html:
        return None
    soup = BeautifulSoup(html, "lxml")

    rel_next = soup.select_one('a[rel="next"], link[rel="next"]')
    if rel_next and rel_next.get("href"):
        nxt = urljoin(current_url, str(rel_next.get("href")).strip())
        if nxt != current_url and is_safe_http_url(nxt)[0]:
            return nxt

    for sel in (
        ".pagination li.active + li a[href]",
        ".pagination .current + a[href]",
        ".paging .active + a[href]",
        ".page-numbers.current + a[href]",
    ):
        el = soup.select_one(sel)
        if el and el.get("href"):
            nxt = urljoin(current_url, str(el.get("href")).strip())
            if nxt != current_url and is_safe_http_url(nxt)[0]:
                return nxt

    for a in soup.select(".pagination a[href], .paging a[href], nav a[href]"):
        txt = a.get_text(" ", strip=True).lower()
        if txt in ("»", "›", "next", "trang sau", "tiếp", ">"):
            nxt = urljoin(current_url, str(a.get("href")).strip())
            if nxt != current_url and is_safe_http_url(nxt)[0]:
                return nxt
    return None


async def fetch_paginated_toc_html(
    start_url: str,
    referer: str = "",
    cookie: str = "",
    user_agent: str = "",
    max_pages: int = 12,
    allow_playwright: bool = True,
) -> Dict[str, Any]:
    """
    Tải trang mục lục chính + tự động đi theo các trang phân trang (?page=2, /trang-2/...)
    để gom đủ danh sách chương cho truyện chữ dài nhiều trang.
    """
    ok, reason = is_safe_http_url(start_url)
    if not ok:
        raise ValueError(reason)

    pages: List[Dict[str, Any]] = []
    visited = set()
    cur_url: Optional[str] = start_url
    max_pages = max(1, min(25, int(max_pages)))

    limits = httpx.Limits(max_connections=12, max_keepalive_connections=8)
    async with httpx.AsyncClient(http2=True, follow_redirects=False, verify=True, limits=limits) as client:
        curl_ctx = CurlAsyncSession(impersonate="chrome", verify=True) if (HAS_CURL_CFFI and CurlAsyncSession) else None
        if curl_ctx is not None:
            await curl_ctx.__aenter__()
        try:
            while cur_url and len(pages) < max_pages and cur_url not in visited:
                visited.add(cur_url)
                html, status = await fetch_html_fast(
                    client,
                    cur_url,
                    referer=referer or start_url,
                    cookie=cookie,
                    user_agent=user_agent,
                    allow_playwright=(allow_playwright and len(pages) == 0),
                    curl_session=curl_ctx,
                )
                if status != 200 or len(html) < 200:
                    if len(pages) == 0:
                        return {"ok": False, "status": status, "pages": [], "engine": "curl_cffi" if curl_ctx else "httpx"}
                    break
                pages.append({"url": cur_url, "html": html})
                # Tự phát hiện link trang Mục lục đầy đủ trên các web truyện Trung (vd piaotia.com /bookinfo/4/4970.html -> /html/4/4970/index.html)
                if len(pages) == 1:
                    soup_first = BeautifulSoup(html, "lxml")
                    full_toc_url: Optional[str] = None
                    for a in soup_first.select("a[href]"):
                        ahref = str(a.get("href") or "").strip()
                        atxt = a.get_text(" ", strip=True)
                        if (
                            re.search(r"/html/\d+/\d+/(?:index\.html)?$", ahref, re.I)
                            or any(kw in atxt for kw in ("查看全部章节", "全部章节", "章节目录", "完整目录"))
                        ):
                            cand = urljoin(cur_url, ahref)
                            if cand != cur_url and cand not in visited and is_safe_http_url(cand)[0]:
                                full_toc_url = cand
                                break
                    if full_toc_url:
                        visited.add(full_toc_url)
                        toc_html, toc_st = await fetch_html_fast(
                            client,
                            full_toc_url,
                            referer=cur_url,
                            cookie=cookie,
                            user_agent=user_agent,
                            allow_playwright=False,
                            curl_session=curl_ctx,
                        )
                        if toc_st == 200 and len(toc_html) > 400:
                            pages.append({"url": full_toc_url, "html": toc_html})
                            cur_url = full_toc_url
                            html = toc_html
                nxt = _discover_next_toc_page_url(html, cur_url)
                if not nxt or nxt in visited:
                    break
                cur_url = nxt
                await asyncio.sleep(0.18)
        finally:
            if curl_ctx is not None:
                await curl_ctx.__aexit__(None, None, None)

    return {
        "ok": len(pages) > 0,
        "status": 200 if pages else 0,
        "pages": pages,
        "engine": "curl_cffi" if HAS_CURL_CFFI else "httpx",
    }


async def fetch_chapters_batch(
    chapters: List[Dict[str, Any]],
    story_type: int = 0,
    referer: str = "",
    cookie: str = "",
    user_agent: str = "",
    custom_content_selector: str = "",
    concurrency: int = 8,
    filter_banners: bool = True,
) -> Dict[str, Any]:
    """
    Cào song song nhiều chương cùng lúc bằng curl_cffi (Browser TLS HTTP/2) + Adaptive Backoff:
    - Tự động giảm tốc khi gặp HTTP 429/503 và thử lại các chương rớt (tối đa 3 lần).
    - Tiểu thuyết (0): bóc sạch văn bản bằng Trafilatura.
    - Truyện tranh (1): trích ảnh + chạy Bộ lọc Banner 4 lớp (gồm pHash đa chương có RAM-cache).
    """
    sem = asyncio.Semaphore(max(1, min(12, concurrency)))
    limits = httpx.Limits(max_connections=24, max_keepalive_connections=16)
    results: List[Dict[str, Any]] = [None] * len(chapters)  # type: ignore
    throttle_state = {"delay": 0.0, "rate_limited": 0}

    async with httpx.AsyncClient(http2=True, follow_redirects=False, verify=True, limits=limits) as client:
        curl_ctx = CurlAsyncSession(impersonate="chrome", verify=True) if (HAS_CURL_CFFI and CurlAsyncSession) else None
        if curl_ctx is not None:
            await curl_ctx.__aenter__()
        try:
            async def _worker(idx: int, item: Dict[str, Any]):
                ch_url = str(item.get("url") or "").strip()
                ch_title = str(item.get("title") or f"Chương {idx + 1}").strip()
                async with sem:
                    if throttle_state["delay"] > 0:
                        await asyncio.sleep(throttle_state["delay"] + random.uniform(0.05, 0.2))
                    try:
                        html, status = await fetch_html_fast(
                            client,
                            ch_url,
                            referer=referer or ch_url,
                            cookie=cookie,
                            user_agent=user_agent,
                            allow_playwright=False,
                            curl_session=curl_ctx,
                            max_retries=3,
                        )
                        if status in (429, 503):
                            throttle_state["rate_limited"] += 1
                            throttle_state["delay"] = min(1.5, throttle_state["delay"] + 0.35)
                        if status != 200 or not html:
                            results[idx] = {
                                "index": idx,
                                "url": ch_url,
                                "title": ch_title,
                                "ok": False,
                                "status": status,
                                "content": "",
                                "images": [],
                            }
                            return

                        # [V18-GĐ4] Offload BeautifulSoup & Trafilatura sang thread pool (không chặn FastAPI event-loop!)
                        if story_type == 1:
                            imgs = await asyncio.to_thread(
                                extract_manga_image_urls, html, ch_url, custom_content_selector
                            )
                            results[idx] = {
                                "index": idx,
                                "url": ch_url,
                                "title": ch_title,
                                "ok": len(imgs) > 0,
                                "status": status,
                                "content": "",
                                "images": imgs,
                            }
                        else:
                            text = await asyncio.to_thread(
                                extract_clean_novel_text, html, custom_content_selector
                            )
                            results[idx] = {
                                "index": idx,
                                "url": ch_url,
                                "title": ch_title,
                                "ok": len(text) >= 60,
                                "status": status,
                                "content": text,
                                "images": [],
                            }
                    except Exception as e:
                        results[idx] = {
                            "index": idx,
                            "url": ch_url,
                            "title": ch_title,
                            "ok": False,
                            "status": 0,
                            "error": str(e),
                            "content": "",
                            "images": [],
                        }

            await asyncio.gather(*[_worker(i, ch) for i, ch in enumerate(chapters)])

            removed_banners = 0
            if story_type == 1 and filter_banners:
                removed_banners = await _apply_4layer_banner_filter(client, results, referer=referer, cookie=cookie)
        finally:
            if curl_ctx is not None:
                await curl_ctx.__aexit__(None, None, None)

    return {
        "chapters": results,
        "removed_banners": removed_banners,
        "engine": "curl_cffi" if HAS_CURL_CFFI else "httpx",
        "rate_limited": throttle_state["rate_limited"],
    }


# [V18-GĐ4] OrderedDict LRU (không bao giờ xóa sạch cache giữa chừng) + decode ảnh trên thread pool
_IMAGE_META_CACHE: "OrderedDict[str, Tuple[int, int, str]]" = OrderedDict()
_IMAGE_META_CACHE_MAX = 3000


def _decode_image_meta_sync(raw_bytes: bytes) -> Optional[Tuple[int, int, str]]:
    with Image.open(io.BytesIO(raw_bytes)) as im:
        w, h = im.size
        phash = str(imagehash.phash(im.convert("RGB")))
        return (w, h, phash)


async def _probe_image_meta(
    client: httpx.AsyncClient,
    url: str,
    referer: str,
    cookie: str,
) -> Optional[Tuple[int, int, str]]:
    """Tải ảnh nhẹ để đo đúng (width, height) và tính pHash (64-bit) phát hiện banner lặp giữa các chương."""
    cached = _IMAGE_META_CACHE.get(url)
    if cached is not None:
        _IMAGE_META_CACHE.move_to_end(url)
        return cached
    ok, _ = is_safe_http_url(url)
    if not ok:
        return None
    try:
        resp = await _safe_follow_httpx_get(
            client,
            url,
            headers={
                "User-Agent": DEFAULT_UA,
                "Referer": referer or url,
                "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
                **({"Cookie": cookie} if cookie else {}),
            },
            timeout=3.5,
        )
        if resp.status_code != 200 or not resp.content or len(resp.content) > 8 * 1024 * 1024:
            return None
        meta = await asyncio.to_thread(_decode_image_meta_sync, resp.content)
        if meta is None:
            return None
        if len(_IMAGE_META_CACHE) >= _IMAGE_META_CACHE_MAX:
            _IMAGE_META_CACHE.popitem(last=False)
        _IMAGE_META_CACHE[url] = meta
        return meta
    except Exception:
        return None


async def _apply_4layer_banner_filter(
    client: httpx.AsyncClient,
    chapter_results: List[Dict[str, Any]],
    referer: str = "",
    cookie: str = "",
) -> int:
    """
    [V18-GĐ4] Bộ lọc Banner Quảng cáo 4 lớp tối ưu tốc độ:
    - Lấy mẫu tối đa 8 chương trong đợt (<= 32 ảnh biên thay vì 96) để học mẫu pHash & tên file banner,
      rồi áp dụng quy tắc lọc chung cho toàn bộ chương trong đợt -> nhanh gấp 2-3 lần trên bộ 500+ chương!
    """
    edge_urls: List[Tuple[int, int, str]] = []
    sampled_chapters = 0
    for ci, ch in enumerate(chapter_results):
        imgs = ch.get("images") or []
        if not imgs:
            continue
        # Chỉ tải probe tối đa 8 chương mẫu/đợt (mỗi chương lấy ảnh đầu & ảnh cuối) để giảm 70% băng thông thừa
        if sampled_chapters < 8:
            sampled_chapters += 1
            probe_indices = sorted(set([0, max(0, len(imgs) - 1), 1 if len(imgs) > 2 else 0, max(0, len(imgs) - 2)]))
            for pi in probe_indices:
                if 0 <= pi < len(imgs):
                    edge_urls.append((ci, pi, imgs[pi]))

    if not edge_urls:
        return 0

    sem = asyncio.Semaphore(16)
    meta_map: Dict[str, Tuple[int, int, str]] = {}
    unique_urls = list({u for _, _, u in edge_urls})

    async def _probe(u: str):
        async with sem:
            m = await _probe_image_meta(client, u, referer=referer, cookie=cookie)
            if m is not None:
                meta_map[u] = m

    await asyncio.gather(*[_probe(u) for u in unique_urls])

    # Tầng 3: Đếm tần suất xuất hiện pHash trên các chương khác nhau (chỉ cần >=2 chương có ảnh biên giống hệt -> banner!)
    phash_chapters: Dict[str, set] = {}
    for ci, _pi, u in edge_urls:
        meta = meta_map.get(u)
        if not meta:
            continue
        _, _, ph = meta
        phash_chapters.setdefault(ph, set()).add(ci)

    repeated_phashes = {ph for ph, ch_set in phash_chapters.items() if len(ch_set) >= 2}

    # Tính chiều rộng trung vị từ các ảnh đạt chuẩn
    valid_widths = sorted(
        w for (w, h, _ph) in meta_map.values() if w >= 350 and h >= 350 and (w / max(1, h)) <= 2.5
    )
    median_w = valid_widths[len(valid_widths) // 2] if valid_widths else 0

    removed = 0
    for ch in chapter_results:
        imgs = ch.get("images") or []
        if not imgs:
            continue
        kept: List[str] = []
        n = len(imgs)
        for idx, u in enumerate(imgs):
            is_edge = idx < 2 or idx >= n - 2
            meta = meta_map.get(u)
            drop = False
            if meta is not None:
                w, h, ph = meta
                ratio = float(w) / max(1, h)
                # Tầng 2: Quá nhỏ hoặc banner ngang dẹt
                if w < 220 or h < 220 or ratio > 3.2:
                    drop = True
                # Tầng 3: Lặp pHash ở đầu/cuối >= 2 chương (chỉ loại khi chương còn đủ ảnh truyện)
                elif is_edge and n >= 4 and ph in repeated_phashes:
                    drop = True
                # Tầng 4: Ảnh biên quá hẹp so với chiều rộng chuẩn trang truyện
                elif is_edge and n >= 5 and median_w >= 600 and w < int(median_w * 0.45):
                    drop = True
            if drop:
                removed += 1
            else:
                kept.append(u)
        # An toàn: không bao giờ xóa sạch 100% ảnh nếu toàn bộ chương có kích thước đặc biệt
        if kept:
            ch["images"] = kept
        ch["ok"] = len(ch["images"]) > 0

    return removed
