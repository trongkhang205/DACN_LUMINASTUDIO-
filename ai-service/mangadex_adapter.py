"""
Lumina Studio — MangaDex Official API v5 Adapter (Option 2)
Sử dụng hoàn toàn REST API chính thống của MangaDex (https://api.mangadex.org):
- Tìm kiếm truyện theo tên + lọc ngôn ngữ (vi, en, ja, ko)
- Lấy metadata (tên, tác giả, bìa, thể loại, mô tả) & toàn bộ danh sách chương (tự động phân trang 500 chap/lượt)
- Lấy danh sách ảnh chương sạch 100% (không banner quảng cáo) qua @Home API, tuân thủ X-RateLimit-Retry-After
"""

import asyncio
import re
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

MANGADEX_API = "https://api.mangadex.org"
MANGADEX_UPLOADS = "https://uploads.mangadex.org"
USER_AGENT = "LuminaStudio/17.0 (https://luminatruyen.click)"

UUID_RE = re.compile(
    r"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})"
)


def extract_mangadex_id(url_or_id: str) -> Optional[str]:
    if not url_or_id:
        return None
    m = UUID_RE.search(url_or_id.strip())
    return m.group(1).lower() if m else None


def is_mangadex_url(url: str) -> bool:
    if not url:
        return False
    low = url.strip().lower()
    return ("mangadex.org/title/" in low or "mangadex.org/manga/" in low) and bool(
        extract_mangadex_id(low)
    )


def _pick_localized(obj: Any, preferred: Tuple[str, ...] = ("vi", "en", "ja-ro", "ja", "ko")) -> str:
    if not isinstance(obj, dict) or not obj:
        return ""
    for lang in preferred:
        val = obj.get(lang)
        if isinstance(val, str) and val.strip():
            return val.strip()
    for val in obj.values():
        if isinstance(val, str) and val.strip():
            return val.strip()
    return ""


def _pick_alt_title(alt_titles: Any, preferred: Tuple[str, ...] = ("vi", "en", "ja-ro")) -> str:
    if not isinstance(alt_titles, list):
        return ""
    for lang in preferred:
        for item in alt_titles:
            if isinstance(item, dict) and item.get(lang):
                v = str(item[lang]).strip()
                if v:
                    return v
    return ""


def _parse_manga_object(data: Dict[str, Any], prefer_lang: str = "vi") -> Dict[str, Any]:
    manga_id = str(data.get("id") or "")
    attrs = data.get("attributes") or {}
    rels = data.get("relationships") or []

    lang_order = (prefer_lang, "vi", "en", "ja-ro", "ja", "ko")
    title = _pick_localized(attrs.get("title"), lang_order)
    if prefer_lang == "vi":
        vi_alt = _pick_alt_title(attrs.get("altTitles"), ("vi",))
        if vi_alt:
            title = vi_alt
    if not title:
        title = _pick_alt_title(attrs.get("altTitles"), lang_order) or f"MangaDex #{manga_id[:8]}"

    description = _pick_localized(attrs.get("description"), lang_order)

    author = "Đang cập nhật"
    cover_file = ""
    for rel in rels:
        rtype = rel.get("type")
        rattrs = rel.get("attributes") or {}
        if rtype == "author" and rattrs.get("name"):
            author = str(rattrs["name"]).strip()
        elif rtype == "cover_art" and rattrs.get("fileName"):
            cover_file = str(rattrs["fileName"]).strip()

    cover_url = (
        f"{MANGADEX_UPLOADS}/covers/{manga_id}/{cover_file}.512.jpg"
        if cover_file
        else ""
    )

    tags: List[str] = []
    for t in attrs.get("tags") or []:
        tname = _pick_localized((t.get("attributes") or {}).get("name"), ("en", "vi"))
        if tname:
            tags.append(tname)

    avail_langs = [str(x) for x in (attrs.get("availableTranslatedLanguages") or []) if x]
    return {
        "id": manga_id,
        "url": f"https://mangadex.org/title/{manga_id}",
        "title": title,
        "author": author,
        "description": description[:2000],
        "coverUrl": cover_url,
        "tags": tags[:10],
        "status": str(attrs.get("status") or "ongoing"),
        "year": attrs.get("year"),
        "availableLanguages": avail_langs,
    }


async def _md_get_json(
    client: httpx.AsyncClient,
    path: str,
    params: Optional[List[Tuple[str, Any]]] = None,
    retries: int = 3,
) -> Dict[str, Any]:
    url = f"{MANGADEX_API}{path}"
    last_err = ""
    for attempt in range(retries):
        try:
            resp = await client.get(
                url,
                params=params,
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
                timeout=18.0,
            )
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code == 429:
                retry_after = resp.headers.get("X-RateLimit-Retry-After") or resp.headers.get("Retry-After")
                wait_sec = 2.0 + attempt * 2.0
                if retry_after:
                    try:
                        val = float(retry_after)
                        # [V18-GĐ4] Tôn trọng X-RateLimit-Retry-After tới 65s (tránh clamp 15s làm cháy hết retries trên bộ dài)
                        wait_sec = max(1.0, min(65.0, val - time.time() if val > 1_000_000_000 else val))
                    except Exception:
                        pass
                await asyncio.sleep(wait_sec)
                continue
            last_err = f"HTTP {resp.status_code}"
            if resp.status_code in (500, 502, 503, 504):
                await asyncio.sleep(1.0 + attempt * 1.5)
                continue
            break
        except Exception as e:
            last_err = str(e)
            await asyncio.sleep(0.8 + attempt * 1.2)
    raise RuntimeError(f"MangaDex API error ({path}): {last_err}")


async def search_mangadex(query: str, lang: str = "vi", limit: int = 10) -> List[Dict[str, Any]]:
    q = (query or "").strip()
    if not q:
        return []
    limit = max(1, min(20, int(limit)))
    params: List[Tuple[str, Any]] = [
        ("title", q),
        ("limit", min(25, limit + 8)),
        ("includes[]", "cover_art"),
        ("includes[]", "author"),
        ("hasAvailableChapters", "true"),
        ("contentRating[]", "safe"),
        ("contentRating[]", "suggestive"),
        ("order[relevance]", "desc"),
    ]
    async with httpx.AsyncClient(http2=True, follow_redirects=True) as client:
        data = await _md_get_json(client, "/manga", params=params)
        items = data.get("data") or []
        results = [
            _parse_manga_object(m, prefer_lang=lang)
            for m in items
        ]
        # Loại bỏ các bộ rỗng chưa có chương dịch trực tuyến trên MangaDex
        results = [r for r in results if len(r.get("availableLanguages") or []) > 0]
        # Ưu tiên đưa các bộ có sẵn ngôn ngữ người dùng chọn lên đầu
        if lang and lang != "all":
            results.sort(key=lambda r: (0 if lang in r.get("availableLanguages", []) else 1))
        return results[:limit]


async def _fetch_feed_for_lang(
    client: httpx.AsyncClient,
    manga_id: str,
    lang: str,
    max_chapters: int = 0,
) -> List[Dict[str, Any]]:
    all_raw: List[Dict[str, Any]] = []
    offset = 0
    # [V18-GĐ4] Dừng phân trang sớm khi đã gom đủ max_chapters
    page_size = min(500, max(60, max_chapters * 2)) if (max_chapters and max_chapters > 0) else 500
    while True:
        params: List[Tuple[str, Any]] = [
            ("limit", page_size),
            ("offset", offset),
            ("order[chapter]", "asc"),
            ("contentRating[]", "safe"),
            ("contentRating[]", "suggestive"),
            ("includeExternalUrl", "0"),
            ("includeEmptyPages", "0"),
        ]
        if lang and lang != "all":
            params.append(("translatedLanguage[]", lang))

        feed = await _md_get_json(client, f"/manga/{manga_id}/feed", params=params)
        chunk = feed.get("data") or []
        all_raw.extend(chunk)
        total = int(feed.get("total") or 0)
        offset += len(chunk)
        if not chunk or offset >= total or offset >= 3000:
            break
        if max_chapters and max_chapters > 0 and len(all_raw) >= max_chapters * 2:
            break

    # Deduplicate theo số chương (chọn bản có nhiều trang nhất nếu có nhiều nhóm dịch)
    by_ch: Dict[str, Dict[str, Any]] = {}
    order_keys: List[str] = []
    for item in all_raw:
        cid = str(item.get("id") or "")
        attrs = item.get("attributes") or {}
        if attrs.get("externalUrl"):
            continue
        pages = int(attrs.get("pages") or 0)
        if pages <= 0:
            continue
        ch_num_raw = str(attrs.get("chapter") or "").strip()
        ch_key = ch_num_raw if ch_num_raw else f"id_{cid}"
        ch_title_part = str(attrs.get("title") or "").strip()
        label = f"Chương {ch_num_raw}" if ch_num_raw else "Chương đặc biệt"
        if ch_title_part:
            label = f"{label}: {ch_title_part}"

        entry = {
            "id": cid,
            "chapter": ch_num_raw,
            "title": label,
            "pages": pages,
            "lang": str(attrs.get("translatedLanguage") or lang),
            "url": f"https://mangadex.org/chapter/{cid}",
        }
        if ch_key not in by_ch:
            by_ch[ch_key] = entry
            order_keys.append(ch_key)
        elif pages > by_ch[ch_key]["pages"]:
            by_ch[ch_key] = entry

    def _sort_key(k: str) -> Tuple[int, float, str]:
        try:
            return (0, float(k), k)
        except ValueError:
            return (1, 0.0, k)

    order_keys.sort(key=_sort_key)
    chapters = [by_ch[k] for k in order_keys]
    if max_chapters and max_chapters > 0:
        chapters = chapters[:max_chapters]
    return chapters


async def get_mangadex_metadata(
    url_or_id: str,
    lang: str = "vi",
    max_chapters: int = 0,
) -> Dict[str, Any]:
    manga_id = extract_mangadex_id(url_or_id)
    if not manga_id:
        return {"ok": False, "error": "Link MangaDex không chứa mã UUID truyện hợp lệ."}

    async with httpx.AsyncClient(http2=True, follow_redirects=True) as client:
        raw = await _md_get_json(
            client,
            f"/manga/{manga_id}",
            params=[("includes[]", "cover_art"), ("includes[]", "author")],
        )
        manga_data = raw.get("data")
        if not manga_data:
            return {"ok": False, "error": "Không tìm thấy truyện trên MangaDex."}

        meta = _parse_manga_object(manga_data, prefer_lang=lang)
        used_lang = lang or "vi"
        chapters = await _fetch_feed_for_lang(client, manga_id, used_lang, max_chapters=max_chapters)

        # [V18-GĐ4] Lọc ngôn ngữ fallback dựa trên meta["availableLanguages"] sẵn có (không gọi API thừa!)
        avail = meta.get("availableLanguages") or []
        if not chapters and used_lang != "all":
            candidates = [l for l in ("en", "vi", "ja", "ko") if l != used_lang and (not avail or l in avail)]
            candidates.append("all")
            for fb_lang in candidates:
                chapters = await _fetch_feed_for_lang(client, manga_id, fb_lang, max_chapters=max_chapters)
                if chapters:
                    used_lang = fb_lang
                    break

        return {
            "ok": len(chapters) > 0,
            "manga": meta,
            "usedLang": used_lang,
            "chapters": chapters,
            "error": "" if chapters else "Truyện này trên MangaDex hiện không có chương đọc trực tuyến (chỉ có link ngoài).",
        }


# [V18-GĐ4] Bộ điều nhịp toàn cục MangaDex @Home <= 38 req/phút (tuân thủ giới hạn cứng 40 req/phút)
_AT_HOME_LOCK = asyncio.Lock()
_LAST_AT_HOME_TS = 0.0


async def fetch_mangadex_chapters_images(
    chapters: List[Dict[str, Any]],
    data_saver: bool = False,
) -> Dict[str, Any]:
    """
    Lấy URL ảnh sạch cho từng lô chương MangaDex qua /at-home/server/{chapterId}.
    Tuân thủ giới hạn cứng 40 req/phút của MangaDex @Home (1.55s/lượt toàn cục) để 0% 429 trên bộ 500+ chương.
    """
    results: List[Dict[str, Any]] = [None] * len(chapters)  # type: ignore

    async with httpx.AsyncClient(http2=True, follow_redirects=True) as client:
        async def _fetch_one(idx: int, ch: Dict[str, Any]):
            global _LAST_AT_HOME_TS
            cid = str(ch.get("id") or extract_mangadex_id(str(ch.get("url") or "")) or "")
            title = str(ch.get("title") or f"Chương {idx + 1}")
            if not cid:
                results[idx] = {"index": idx, "id": "", "title": title, "ok": False, "images": []}
                return
            try:
                async with _AT_HOME_LOCK:
                    now_t = time.monotonic()
                    gap = 1.55 - (now_t - _LAST_AT_HOME_TS)
                    if gap > 0:
                        await asyncio.sleep(gap)
                    _LAST_AT_HOME_TS = time.monotonic()
                payload = await _md_get_json(client, f"/at-home/server/{cid}", retries=4)
                base_url = str(payload.get("baseUrl") or "").rstrip("/")
                ch_obj = payload.get("chapter") or {}
                ch_hash = str(ch_obj.get("hash") or "")
                files = (
                    ch_obj.get("dataSaver")
                    if data_saver and ch_obj.get("dataSaver")
                    else ch_obj.get("data")
                ) or []
                quality_seg = "data-saver" if (data_saver and ch_obj.get("dataSaver")) else "data"
                imgs = [f"{base_url}/{quality_seg}/{ch_hash}/{fn}" for fn in files if fn]
                results[idx] = {
                    "index": idx,
                    "id": cid,
                    "title": title,
                    "ok": len(imgs) > 0,
                    "images": imgs,
                }
            except Exception as e:
                results[idx] = {
                    "index": idx,
                    "id": cid,
                    "title": title,
                    "ok": False,
                    "error": str(e),
                    "images": [],
                }

        await asyncio.gather(*[_fetch_one(i, c) for i, c in enumerate(chapters)])

    return {"chapters": results, "removed_banners": 0}
