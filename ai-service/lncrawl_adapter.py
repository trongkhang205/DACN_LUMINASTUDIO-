"""
Lumina Studio — lightnovel-crawler (lncrawl 4.14) Open-Source Adapter (Option 3)
Tận dụng hơn 440 adapter tiểu thuyết cộng đồng có sẵn từ GitHub `lncrawl/lightnovel-crawler`:
- Tự nhận diện nhanh (<1ms) tên miền có nằm trong kho adapter lncrawl hay không
- Bóc sạch tên truyện, tác giả, bìa, tóm tắt & toàn bộ danh sách chương (hỗ trợ cả mục lục phân trang)
- Kéo nội dung chương sạch không quảng cáo theo lô đa luồng an toàn trong ThreadPool
"""

import asyncio
import re
import threading
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

from bs4 import BeautifulSoup

from crawler_engine import _clean_novel_paragraphs, is_safe_http_url

_INIT_LOCK = threading.Lock()
_SOURCES_LOADED = False
_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="lncrawl")


def _ensure_lncrawl_sources() -> bool:
    global _SOURCES_LOADED
    if _SOURCES_LOADED:
        return True
    with _INIT_LOCK:
        if _SOURCES_LOADED:
            return True
        try:
            from lncrawl.context import ctx

            ctx.sources.load(sync_remote=False)
            ctx.sources.ensure_load()
            _SOURCES_LOADED = len(ctx.sources.crawlers) > 0
            return _SOURCES_LOADED
        except Exception as e:
            print(f"[lncrawl_adapter] Init warning: {e}")
            return False


def get_lncrawl_crawler_count() -> int:
    if not _ensure_lncrawl_sources():
        return 0
    try:
        from lncrawl.context import ctx

        return len(ctx.sources.crawlers)
    except Exception:
        return 0


def _check_domain_supported_sync(url: str) -> Dict[str, Any]:
    ok, reason = is_safe_http_url(url)
    if not ok:
        return {"supported": False, "domain": "", "reason": reason}
    if not _ensure_lncrawl_sources():
        return {"supported": False, "domain": "", "reason": "lncrawl chưa sẵn sàng"}
    try:
        from lncrawl.context import ctx

        domain = ctx.sources.get_domain(url)
        try:
            source = ctx.sources.get_source(domain)
            return {
                "supported": True,
                "domain": domain,
                "sourceUrl": source.url,
                "language": getattr(source, "language", None) or "",
            }
        except Exception:
            return {"supported": False, "domain": domain, "reason": "Tên miền chưa có adapter lncrawl"}
    except Exception as e:
        return {"supported": False, "domain": "", "reason": str(e)}


def _html_body_to_text(body_html: str) -> str:
    if not body_html:
        return ""
    soup = BeautifulSoup(body_html, "lxml")
    for tag in soup.select("script, style, ins, iframe, .ads, .advertisement"):
        tag.decompose()
    for br in soup.find_all("br"):
        br.replace_with("\n")
    for p in soup.find_all(["p", "div", "h1", "h2", "h3", "h4"]):
        p.insert_before("\n")
    raw = soup.get_text("\n", strip=False)
    cleaned = _clean_novel_paragraphs(raw)
    if len(cleaned) >= 40:
        return cleaned
    return re.sub(r"\n{3,}", "\n\n", raw).strip()


def _inspect_novel_sync(url: str, max_chapters: int = 0, allow_generic: bool = False) -> Dict[str, Any]:
    ok, reason = is_safe_http_url(url)
    if not ok:
        return {"ok": False, "supported": False, "error": reason}
    if not _ensure_lncrawl_sources():
        return {"ok": False, "supported": False, "error": "Không thể nạp nguồn lncrawl."}

    support = _check_domain_supported_sync(url)
    if not support.get("supported") and not allow_generic:
        return {
            "ok": False,
            "supported": False,
            "domain": support.get("domain", ""),
            "error": support.get("reason") or "Tên miền chưa được lncrawl hỗ trợ trực tiếp.",
        }

    from lncrawl.context import ctx
    from lncrawl.core.models import Novel

    crawler = None
    try:
        crawler = ctx.sources.init_crawler(url, timeout=20.0)
        novel = Novel(url=url, volumes=[], chapters=[], tags=[])
        crawler.read_novel(novel)

        chapters_out: List[Dict[str, Any]] = []
        for idx, ch in enumerate(novel.chapters or []):
            ch_url = str(getattr(ch, "url", "") or "").strip()
            if not ch_url:
                continue
            ch_title = str(getattr(ch, "title", "") or f"Chương {idx + 1}").strip()
            chapters_out.append(
                {
                    "id": int(getattr(ch, "id", idx + 1) or (idx + 1)),
                    "url": ch_url,
                    "title": ch_title,
                }
            )
        if max_chapters and max_chapters > 0:
            chapters_out = chapters_out[:max_chapters]

        raw_cover = str(novel.cover_url or "").strip()
        if raw_cover.startswith("//"):
            raw_cover = "https:" + raw_cover
        elif raw_cover and not raw_cover.startswith(("http://", "https://")):
            raw_cover = urllib.parse.urljoin(url, raw_cover)

        return {
            "ok": len(chapters_out) > 0,
            "supported": True,
            "domain": support.get("domain", ""),
            "novel": {
                "title": str(novel.title or "").strip() or "Truyện chưa rõ tên",
                "author": str(novel.author or "").strip() or "Đang cập nhật",
                "description": str(novel.synopsis or "").strip()[:2000] or "Đang cập nhật...",
                "coverUrl": raw_cover,
                "tags": [str(t) for t in (novel.tags or []) if t][:10],
                "isManga": bool(novel.is_manga),
            },
            "chapters": chapters_out,
            "error": "" if chapters_out else "lncrawl không trích được danh sách chương từ URL này.",
        }
    except Exception as e:
        return {
            "ok": False,
            "supported": bool(support.get("supported")),
            "domain": support.get("domain", ""),
            "error": f"lncrawl error: {str(e)[:200]}",
        }
    finally:
        if crawler is not None:
            try:
                crawler.close()
            except Exception:
                pass


def _fetch_chapters_sync(
    novel_url: str,
    chapters: List[Dict[str, Any]],
) -> Dict[str, Any]:
    ok, reason = is_safe_http_url(novel_url)
    if not ok:
        return {"chapters": [], "error": reason}
    if not _ensure_lncrawl_sources():
        return {"chapters": [], "error": "lncrawl chưa sẵn sàng"}

    from lncrawl.context import ctx
    from lncrawl.core.models import Chapter

    crawler = None
    results: List[Dict[str, Any]] = []
    try:
        crawler = ctx.sources.init_crawler(novel_url, timeout=18.0)
        for idx, item in enumerate(chapters):
            ch_url = str(item.get("url") or "").strip()
            ch_title = str(item.get("title") or f"Chương {idx + 1}").strip()
            ok_u, _ = is_safe_http_url(ch_url)
            if not ok_u:
                results.append(
                    {"index": idx, "url": ch_url, "title": ch_title, "ok": False, "content": "", "images": []}
                )
                continue
            try:
                ch_obj = Chapter(id=idx + 1, url=ch_url, title=ch_title, images={})
                crawler.download_chapter(ch_obj)
                txt = _html_body_to_text(str(ch_obj.body or ""))
                results.append(
                    {
                        "index": idx,
                        "url": ch_url,
                        "title": ch_title,
                        "ok": len(txt) >= 40,
                        "content": txt,
                        "images": [],
                    }
                )
            except Exception as e:
                results.append(
                    {
                        "index": idx,
                        "url": ch_url,
                        "title": ch_title,
                        "ok": False,
                        "error": str(e)[:120],
                        "content": "",
                        "images": [],
                    }
                )
        return {"chapters": results, "removed_banners": 0}
    except Exception as e:
        return {"chapters": results, "error": str(e)[:200], "removed_banners": 0}
    finally:
        if crawler is not None:
            try:
                crawler.close()
            except Exception:
                pass


async def inspect_lncrawl_novel(
    url: str, max_chapters: int = 0, allow_generic: bool = False
) -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_EXECUTOR, _inspect_novel_sync, url, max_chapters, allow_generic)


async def fetch_lncrawl_chapters_batch(
    novel_url: str, chapters: List[Dict[str, Any]]
) -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_EXECUTOR, _fetch_chapters_sync, novel_url, chapters)
