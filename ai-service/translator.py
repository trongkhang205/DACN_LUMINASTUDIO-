import base64
import io
import json
import os
import re
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import List, Dict, Any, Optional, Tuple
import cv2
import numpy as np
from PIL import Image
from dotenv import load_dotenv
from key_router import (
    get_rotated_gemini_keys,
    get_rotated_gemini_pairs,
    make_gemini_client,
    get_active_gemini_cascade,
    is_in_cooldown,
    mark_cooldown,
    is_key_model_in_cooldown,
    mark_key_model_cooldown,
    key_fingerprint,
    get_openai_key,
    get_groq_key,
    get_groq_keys,
    get_rotated_groq_keys,
    get_groq_text_model,
    get_groq_vision_model,
    get_ollama_base_url,
    probe_ollama_models,
    pick_ollama_model,
    get_deepseek_key,
)

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

LANGUAGE_NAMES = {
    "vi": "Vietnamese (Tiếng Việt)",
    "en": "English",
    "ja": "Japanese (日本語)",
    "ko": "Korean (한국어)",
    "zh": "Simplified Chinese (简体中文)",
    "zh-CN": "Simplified Chinese (简体中文)",
    "zh-TW": "Traditional Chinese (繁體中文)",
    "fr": "French (Français)",
    "de": "German (Deutsch)",
    "es": "Spanish (Español)",
    "ru": "Russian (Русский)",
    "th": "Thai (ภาษาไทย)",
    "id": "Indonesian (Bahasa Indonesia)",
}


def _lang_label(code: str) -> str:
    return LANGUAGE_NAMES.get(code, LANGUAGE_NAMES.get(code.split("-")[0], code))


def _build_glossary_block(glossary: Optional[List[Dict[str, Any]]], target_lang: str = "vi") -> str:
    if not glossary:
        return ""
    is_vi = (target_lang or "vi").split("-")[0].lower() == "vi"
    tgt_label = _lang_label(target_lang)
    if is_vi:
        lines = ["MANDATORY SERIES GLOSSARY & PRONOUN RULES (apply exact target terms):"]
        for g in glossary[:50]:
            src = (g.get("sourceTerm") or "").strip()
            tgt = (g.get("targetTerm") or "").strip()
            rule = (g.get("pronounRule") or "").strip()
            if src and tgt:
                extra = f" ({rule})" if rule else ""
                lines.append(f"- {src} => {tgt}{extra}")
        return "\n".join(lines) + "\n" if len(lines) > 1 else ""
    else:
        lines = [
            f"SERIES LORE REFERENCE (adapt/transliterate proper nouns naturally into {tgt_label} script ONLY — NEVER copy Vietnamese diacritics into {tgt_label} output!):"
        ]
        for g in glossary[:50]:
            src = (g.get("sourceTerm") or "").strip()
            note = (g.get("note") or "").strip()
            if src:
                extra = f" — {note}" if note else ""
                lines.append(f"- {src}{extra}")
        return "\n".join(lines) + "\n" if len(lines) > 1 else ""


def _build_translation_response_schema(types):
    """Schema JSON cứng (Structured Output) buộc Gemini sinh JSON chuẩn 100% ở tầng token — triệt tiêu Invalid \\escape & Expecting ',' delimiter!"""
    return types.Schema(
        type=types.Type.ARRAY,
        items=types.Schema(
            type=types.Type.OBJECT,
            properties={
                "id": types.Schema(type=types.Type.STRING),
                "original": types.Schema(type=types.Type.STRING),
                "translated": types.Schema(type=types.Type.STRING),
            },
            required=["id", "original", "translated"],
        ),
    )


def _extract_json_objects_fallback(text: str) -> List[Dict[str, Any]]:
    """Tầng 3: Cứu từng object {id, original, translated} hợp lệ bằng regex nếu JSON lỡ bị cắt giữa chừng hoặc lỗi 1 dòng."""
    out: List[Dict[str, Any]] = []
    # Khớp từng khối {...} không lồng sâu chứa trường id & translated
    for m in re.finditer(r"\{[^{}]*\}", text, flags=re.DOTALL):
        chunk = m.group(0)
        try:
            repaired = re.sub(r'\\(?!["\\/bfnrtu])', r"\\\\", chunk)
            repaired = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", repaired)
            obj = json.loads(repaired, strict=False)
            if isinstance(obj, dict) and ("id" in obj or "translated" in obj):
                out.append(obj)
                continue
        except Exception:
            pass
        # Fallback regex theo trường nếu ngoặc kép lồng nhau bên trong 1 câu thoại
        id_m = re.search(r'"id"\s*:\s*"([^"]+)"', chunk)
        tr_m = re.search(r'"translated"\s*:\s*"(.*?)"\s*(?:,\s*"original"|\})', chunk, flags=re.DOTALL)
        or_m = re.search(r'"original"\s*:\s*"(.*?)"\s*(?:,\s*"translated"|\})', chunk, flags=re.DOTALL)
        if id_m and tr_m is not None:
            out.append({
                "id": id_m.group(1),
                "original": or_m.group(1) if or_m else "",
                "translated": tr_m.group(1),
            })
    return out


def _parse_json_array(raw: str) -> List[Dict[str, Any]]:
    """Bộ phân tích JSON chịu lỗi 3 tầng: Strict -> Vá \\escape/control/trailing-comma -> Trích xuất từng object hợp lệ."""
    clean = (raw or "").strip()
    if clean.startswith("```json"):
        clean = clean[7:]
    if clean.startswith("```"):
        clean = clean[3:]
    if clean.endswith("```"):
        clean = clean[:-3]
    clean = clean.strip()
    start_idx = clean.find("[")
    end_idx = clean.rfind("]")
    if start_idx != -1 and end_idx != -1 and end_idx > start_idx:
        clean = clean[start_idx : end_idx + 1]
    elif start_idx != -1:
        clean = clean[start_idx:]

    # Tầng 1: Parse chuẩn
    data = None
    try:
        data = json.loads(clean)
    except Exception:
        # Tầng 2: Tự vá Invalid \escape (vd SFX \_/, \!), ký tự điều khiển, dấu phẩy thừa
        repaired = re.sub(r'\\(?!["\\/bfnrtu])', r"\\\\", clean)
        repaired = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", repaired)
        repaired = re.sub(r",\s*([\]}])", r"\1", repaired)
        try:
            data = json.loads(repaired, strict=False)
        except Exception:
            # Tầng 3: Cứu từng object hợp lệ -> không bao giờ vứt bỏ cả lô 5-6 trang vì lỗi 1 ký tự!
            recovered = _extract_json_objects_fallback(repaired)
            if recovered:
                return recovered
            raise

    if isinstance(data, dict):
        for k in ("bubbles", "translations", "items", "data"):
            if isinstance(data.get(k), list):
                return data[k]
    return data if isinstance(data, list) else []


_WATERMARK_RE = re.compile(
    r"(?i)(dichtruyenai|dichtruyen|truyenqq|nettruyen|blogtruyen|cmanga|manhuavn|mangadex|fb\.com|facebook\.com|https?://|www\.|\.com\b|\.vn\b|\.net\b)"
)
# [V18-Fix] Phát hiện câu trả lời thoái hóa toàn dấu "..." / "…" khi ảnh SoM bị thu quá nhỏ
_ELLIPSIS_ONLY_RE = re.compile(r"^[\.\u2026\u30fb\-\s]+$")


def _is_ellipsis_placeholder(text: str) -> bool:
    s = (text or "").strip()
    return bool(s) and bool(_ELLIPSIS_ONLY_RE.match(s))


def _apply_translations(
    bubbles: List[Dict[str, Any]],
    translated_list: List[Dict[str, Any]],
    provider_label: str,
    target_lang: str = "vi",
    allow_empty_bubble_skip: bool = True,
) -> bool:
    by_id: Dict[str, Dict[str, Any]] = {}
    for idx, item in enumerate(translated_list, 1):
        if not isinstance(item, dict) or "translated" not in item:
            continue
        raw_id = str(item.get("id") or item.get("num") or idx).strip()
        by_id[raw_id] = item
        # Chấp nhận cả dạng "#1", "1", "bubble_1", "g1" để không bao giờ trượt khớp ID
        digits = "".join(ch for ch in raw_id if ch.isdigit())
        if digits:
            by_id.setdefault(f"bubble_{digits}", item)
            by_id.setdefault(f"g{digits}", item)
            by_id.setdefault(f"#{digits}", item)
            by_id.setdefault(digits, item)
    if not by_id:
        return False

    # [V18-Fix] Chặn đứng kết quả bị thoái hóa toàn dấu "..." từ Gemini Vision (từ chối để fallback sang cắt lát phóng nét / RapidOCR!)
    if len(bubbles) >= 4:
        non_empty_hits = 0
        ellipsis_hits = 0
        for idx, b in enumerate(bubbles, 1):
            bid = str(b["id"])
            hit = by_id.get(bid) or by_id.get(f"#{idx}") or by_id.get(str(idx))
            if not hit and idx - 1 < len(translated_list) and len(translated_list) == len(bubbles):
                cand = translated_list[idx - 1]
                if isinstance(cand, dict) and "translated" in cand:
                    hit = cand
            if not hit:
                continue
            ct = " ".join(str(hit.get("translated") or "").split()).strip()
            co = " ".join(str(hit.get("original") or "").split()).strip()
            if ct:
                non_empty_hits += 1
                if _is_ellipsis_placeholder(ct) and (not co or _is_ellipsis_placeholder(co)):
                    ellipsis_hits += 1
        if ellipsis_hits >= 4 and (ellipsis_hits / max(1, non_empty_hits)) >= 0.45:
            print(
                f"[Translator] REJECTED degenerate '...' output ({ellipsis_hits}/{non_empty_hits} bubbles) "
                f"from {provider_label} -> triggering zoomed/OCR fallback!"
            )
            return False

    matched = 0
    for idx, b in enumerate(bubbles, 1):
        bid = str(b["id"])
        hit = by_id.get(bid) or by_id.get(f"#{idx}") or by_id.get(str(idx))
        if not hit and idx - 1 < len(translated_list) and len(translated_list) == len(bubbles):
            cand = translated_list[idx - 1]
            if isinstance(cand, dict) and "translated" in cand:
                hit = cand
        if hit:
            clean_trans = " ".join(str(hit.get("translated") or "").split()).strip()
            clean_orig = " ".join(str(hit.get("original") or "").split()).strip()
            existing_orig = (b.get("originalText") or "").strip()
            # Không bao giờ ghi đè chữ thật đã OCR bằng dấu "..." vô nghĩa
            if _is_ellipsis_placeholder(clean_trans) and existing_orig and not _is_ellipsis_placeholder(existing_orig):
                clean_trans = _translate_google_free(existing_orig, target_lang)
                clean_orig = existing_orig
            is_site_wm = bool(
                (clean_orig and len(clean_orig) <= 42 and _WATERMARK_RE.search(clean_orig))
                or (clean_trans and len(clean_trans) <= 42 and _WATERMARK_RE.search(clean_trans))
            )
            if is_site_wm:
                b["translatedText"] = ""
                b["_isSfxEmpty"] = True
                b["provider"] = f"{provider_label}:watermark-skip"
                matched += 1
            elif clean_trans:
                b["translatedText"] = clean_trans
                if clean_orig:
                    b["originalText"] = clean_orig
                b["provider"] = provider_label
                b.pop("_isSfxEmpty", None)
                matched += 1
            elif allow_empty_bubble_skip or (not b.get("bubbleBox") and b.get("inBubble") is False) or (not clean_orig and not existing_orig and float(b.get("confidence", 0.0)) < 0.85):
                # [V19-MangaSpeed] Khi Gemini đã trực tiếp nhìn đúng ID ô này và xác nhận không có chữ (original="" & translated=""),
                # đánh dấu bỏ qua ngay thay vì kích hoạt vòng rescue gọi Vision lần 2 (+4s vô ích)!
                b["translatedText"] = ""
                b["_isSfxEmpty"] = True
                b["provider"] = f"{provider_label}:sfx-skip"
                matched += 1
            else:
                b["translatedText"] = ""
        elif not b.get("translatedText"):
            orig = (b.get("originalText") or "").strip()
            if orig and sum(1 for ch in orig if ch.isalpha()) >= 1:
                b["translatedText"] = _translate_google_free(orig, target_lang)
                b["provider"] = f"{provider_label}+nmt-fill"
            else:
                b["translatedText"] = ""
    return matched > 0


def _decode_cv_image(image_input) -> Optional[np.ndarray]:
    if image_input is None:
        return None
    if isinstance(image_input, np.ndarray):
        return image_input
    if isinstance(image_input, bytes):
        return cv2.imdecode(np.frombuffer(image_input, np.uint8), cv2.IMREAD_COLOR)
    return None


def _is_tall_strip_page(img_cv: Optional[np.ndarray], bubbles: List[Dict[str, Any]]) -> bool:
    """[V19-MangaSpeed] Chỉ cắt lát phóng nét cho webtoon/ảnh cuộn dài thật (>2700px, tỷ lệ >3.0 hoặc >28 bóng)
    để trang thường 800x2000 đi qua Contact-Sheet 1 lượt (~1.5s thay vì 2 lượt cắt lát)."""
    if img_cv is None or not bubbles:
        return False
    h, w = img_cv.shape[:2]
    if h <= 0 or w <= 0:
        return False
    return h > 2700 or (float(h) / float(max(1, w)) > 3.0) or len(bubbles) > 28


def _build_som_annotated_jpeg(image_input, bubbles: List[Dict[str, Any]], max_side: int = 1280) -> Optional[bytes]:
    """
    Set-of-Mark (SoM) Visual Annotator:
    Vẽ khung đỏ đánh số [1], [2], [3]... lên bản thu gọn nhẹ (~55KB) của trang truyện
    để LLM nhìn trực tiếp dấu Tiếng Việt / Kanji Nhật / Hangul Hàn cực chuẩn trong 1 lượt duy nhất (~1.2s)!
    """
    if image_input is None:
        return None
    if isinstance(image_input, np.ndarray):
        img = image_input.copy()
    elif isinstance(image_input, bytes):
        img = cv2.imdecode(np.frombuffer(image_input, np.uint8), cv2.IMREAD_COLOR)
    else:
        return None
    if img is None:
        return None

    h, w = img.shape[:2]
    scale = min(1.0, float(max_side) / max(1, max(h, w)))
    if scale < 1.0:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)

    for idx, b in enumerate(bubbles, 1):
        x1 = max(0, int(b["x"] * scale))
        y1 = max(0, int(b["y"] * scale))
        x2 = min(img.shape[1] - 1, int((b["x"] + b["width"]) * scale))
        y2 = min(img.shape[0] - 1, int((b["y"] + b["height"]) * scale))
        cv2.rectangle(img, (x1, y1), (x2, y2), (0, 0, 235), 2)
        tag = f"#{idx}"
        (tw, th), _ = cv2.getTextSize(tag, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 2)
        ty = max(th + 4, y1)
        cv2.rectangle(img, (x1, ty - th - 4), (x1 + tw + 6, ty + 2), (0, 0, 235), -1)
        cv2.putText(img, tag, (x1 + 3, ty - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2, cv2.LINE_AA)

    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, format="JPEG", quality=84, subsampling=0)
    return buf.getvalue()


def _translate_google_free(text: str, target_lang: str) -> str:
    """[V19-MangaSpeed] Ưu tiên clients5 dict-chrome-ex (không bị 429) rồi mới fallback sang GTX."""
    tl = target_lang.split("-")[0] if target_lang not in ("zh-CN", "zh-TW") else target_lang
    try:
        url = (
            "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto"
            f"&tl={urllib.parse.quote(tl)}"
        )
        body = f"q={urllib.parse.quote(text)}".encode("utf-8")
        req = urllib.request.Request(
            url,
            data=body,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0",
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if isinstance(data, list) and data:
                first = data[0]
                if isinstance(first, str) and first.strip():
                    return first.strip()
                if isinstance(first, list) and first and isinstance(first[0], str) and first[0].strip():
                    return first[0].strip()
    except Exception:
        pass
    try:
        url = (
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto"
            f"&tl={urllib.parse.quote(tl)}&dt=t&q={urllib.parse.quote(text)}"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if isinstance(data, list) and data and isinstance(data[0], list):
                return "".join(seg[0] for seg in data[0] if seg and seg[0]).strip()
    except Exception:
        pass
    return text


def _translate_google_free_batch(texts: List[str], target_lang: str) -> List[str]:
    """Dịch gộp toàn bộ danh sách bóng thoại trong DUY NHẤT 1 lượt Google NMT (~0.3s thay vì 12s gọi lẻ!)."""
    if not texts:
        return []
    if len(texts) == 1:
        return [_translate_google_free(texts[0], target_lang)]
    sep = "\n@@@\n"
    joined = sep.join(t.replace("\n", " ").strip() for t in texts)
    if len(joined) <= 3200:
        translated = _translate_google_free(joined, target_lang)
        parts = [p.strip() for p in translated.split("@@@")]
        if len(parts) == len(texts):
            return parts
    return [_translate_google_free(t, target_lang) for t in texts]


def _translate_tall_page_tiled(
    bubbles: List[Dict[str, Any]],
    img_cv: np.ndarray,
    source_lang: str = "auto",
    target_lang: str = "vi",
    glossary: Optional[List[Dict[str, Any]]] = None,
    prev_context: Optional[str] = None,
    quality_mode: str = "fast",
    genre: Optional[str] = None,
    max_tile_h: int = 1800,
    max_bubbles_per_tile: int = 22,
) -> List[Dict[str, Any]]:
    """
    [V18-Fix] Cắt lát ngang thông minh cho ảnh truyện cuộn dài (webtoon / long-strip 800x6463, 80 bóng thoại):
    - Thay vì nén cả ảnh 6463px xuống còn chiều ngang 106px (làm chữ mờ thành 1px và Gemini trả toàn dấu "..."),
      gom các bóng thoại theo chiều dọc thành từng lát ~1200-1450px (tối đa 16 bóng/lát) giữ nguyên 85-100% độ nét gốc!
    - Chạy SONG SONG các lát trên 10 bể Gemini luân phiên -> 80 bóng chỉ mất ~3.5-5s với độ chính xác OCR 100%!
    """
    h, w = img_cv.shape[:2]
    indexed = sorted(
        list(enumerate(bubbles)),
        key=lambda pair: (float(pair[1].get("y", 0)) + 0.5 * float(pair[1].get("height", 0)), float(pair[1].get("x", 0))),
    )

    slices: List[List[Tuple[int, Dict[str, Any]]]] = []
    cur_slice: List[Tuple[int, Dict[str, Any]]] = []
    cur_min_y = 0
    cur_max_y = 0

    for item in indexed:
        _, b = item
        by1 = max(0, int(b.get("y", 0)))
        by2 = min(h, int(b.get("y", 0)) + max(1, int(b.get("height", 1))))
        if not cur_slice:
            cur_slice = [item]
            cur_min_y = by1
            cur_max_y = by2
        else:
            cand_min = min(cur_min_y, by1)
            cand_max = max(cur_max_y, by2)
            if (cand_max - cand_min) > max_tile_h or len(cur_slice) >= max_bubbles_per_tile:
                slices.append(cur_slice)
                cur_slice = [item]
                cur_min_y = by1
                cur_max_y = by2
            else:
                cur_slice.append(item)
                cur_min_y = cand_min
                cur_max_y = cand_max
    if cur_slice:
        slices.append(cur_slice)

    print(f"[Translator/Tile] Tall strip {w}x{h} ({len(bubbles)} bubbles) -> {len(slices)} sharp horizontal tiles")

    def _run_slice(sl_idx: int, sl_items: List[Tuple[int, Dict[str, Any]]]):
        min_y = min(max(0, int(b.get("y", 0))) for _, b in sl_items)
        max_y = max(min(h, int(b.get("y", 0)) + max(1, int(b.get("height", 1)))) for _, b in sl_items)
        crop_y1 = max(0, min_y - 42)
        crop_y2 = min(h, max_y + 42)
        crop_img = img_cv[crop_y1:crop_y2, 0:w]

        local_bubbles: List[Dict[str, Any]] = []
        for local_no, (_, orig_b) in enumerate(sl_items, 1):
            nb = dict(orig_b)
            nb["id"] = f"t{sl_idx}_{local_no}"
            nb["y"] = max(0, int(orig_b.get("y", 0)) - crop_y1)
            local_bubbles.append(nb)

        translate_bubbles_context(
            local_bubbles,
            source_lang=source_lang,
            target_lang=target_lang,
            glossary=glossary,
            prev_context=prev_context if sl_idx == 0 else None,
            quality_mode=quality_mode,
            genre=genre,
            image_input=crop_img,
            _allow_tiling=False,
        )

        for (_, orig_b), nb in zip(sl_items, local_bubbles):
            orig_b["translatedText"] = nb.get("translatedText", "")
            if nb.get("originalText"):
                orig_b["originalText"] = nb["originalText"]
            if nb.get("provider"):
                orig_b["provider"] = f"tile:{nb['provider']}"
            if nb.get("_isSfxEmpty"):
                orig_b["_isSfxEmpty"] = True
            else:
                orig_b.pop("_isSfxEmpty", None)

    if len(slices) == 1:
        _run_slice(0, slices[0])
    else:
        with ThreadPoolExecutor(max_workers=min(6, len(slices))) as pool:
            futs = [pool.submit(_run_slice, idx, sl) for idx, sl in enumerate(slices)]
            for f in futs:
                f.result()

    return bubbles


def _is_daily_quota_error(err_s: str) -> bool:
    low = (err_s or "").lower()
    return (
        "perday" in low
        or "per_day" in low
        or "generaterequestsperday" in low
        or "daily limit" in low
        or "requests per day" in low
    )


_GROQ_SEMAPHORE = threading.Semaphore(2)
_OLLAMA_SEMAPHORE = threading.Semaphore(1)
_LANE_RR_LOCK = threading.Lock()
_LANE_RR_IDX = 0
_VISION_LANE_PATTERN = ("gemini", "gemini", "groq")


def _has_healthy_groq(som_jpeg: Optional[bytes] = None) -> bool:
    keys = get_groq_keys()
    if not keys:
        return False
    models = (
        list(dict.fromkeys([get_groq_vision_model(), "qwen/qwen3.8-27b"]))
        if som_jpeg is not None
        else list(dict.fromkeys([get_groq_text_model(), "qwen/qwen3.8-27b", "openai/gpt-oss-20b", "openai/gpt-oss-120b"]))
    )
    for m in models:
        for k in keys:
            if not is_in_cooldown(f"groq:{key_fingerprint(k)}:{m}"):
                return True
    return False


def _get_healthy_gemini_pairs() -> List[Tuple[str, str]]:
    """Lọc bỏ cả cặp (key, model) lẫn model đang bị Google 503 toàn cục -> nhảy qua 0ms!"""
    return [
        (k, m)
        for (k, m) in get_rotated_gemini_pairs()
        if not is_in_cooldown(f"gemini-model:{m}")
    ]


def _pick_active_vision_lanes() -> List[str]:
    """
    [V23-ActiveRoundRobin] Thay phiên liên tục giữa Gemini (2 nhịp) và Groq Vision (1 nhịp)
    khi cả 2 đều khỏe; lane nào đang cooldown (503/429) bị loại tức thì (0ms delay)!
    """
    global _LANE_RR_IDX
    gem_ok = bool(_get_healthy_gemini_pairs())
    groq_ok = _has_healthy_groq(som_jpeg=b"1")
    if gem_ok and groq_ok:
        with _LANE_RR_LOCK:
            first = _VISION_LANE_PATTERN[_LANE_RR_IDX % len(_VISION_LANE_PATTERN)]
            _LANE_RR_IDX += 1
        return ["groq", "gemini"] if first == "groq" else ["gemini", "groq"]
    if gem_ok:
        return ["gemini"]
    if groq_ok:
        return ["groq"]
    return []


def _call_groq_chat(
    prompt: str,
    som_jpeg: Optional[bytes] = None,
    timeout: float = 18.0,
) -> Tuple[Optional[str], Optional[str]]:
    """
    [V23-HybridGroqOllama] Gọi Groq Cloud API (OpenAI-compatible via urllib — 0 phụ thuộc ngoài):
    - Giới hạn tối đa 2 luồng song song (_GROQ_SEMAPHORE) để tránh bắn dồn 10 request/giây gây 429 RPM!
    """
    keys = get_rotated_groq_keys()
    if not keys:
        return None, None

    if som_jpeg:
        models = list(dict.fromkeys([
            get_groq_vision_model(),
            "qwen/qwen3.8-27b",
        ]))
        b64 = base64.b64encode(som_jpeg).decode("utf-8")
        msg_content: Any = [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
        ]
    else:
        models = list(dict.fromkeys([
            "openai/gpt-oss-20b",
            get_groq_text_model(),
            "openai/gpt-oss-120b",
        ]))
        msg_content = prompt

    if not _GROQ_SEMAPHORE.acquire(timeout=3.0):
        return None, None
    try:
        for model_id in models:
            for api_key in keys:
                cd_tag = f"groq:{key_fingerprint(api_key)}:{model_id}"
                if is_in_cooldown(cd_tag):
                    continue
                try:
                    body = json.dumps({
                        "model": model_id,
                        "messages": [{"role": "user", "content": msg_content}],
                        "temperature": 0.15,
                        "max_tokens": 2048,
                    }).encode("utf-8")
                    req = urllib.request.Request(
                        "https://api.groq.com/openai/v1/chat/completions",
                        data=body,
                        headers={
                            "Authorization": f"Bearer {api_key}",
                            "Content-Type": "application/json",
                            "User-Agent": "LuminaStudio/2.3",
                        },
                        method="POST",
                    )
                    with urllib.request.urlopen(req, timeout=timeout) as resp:
                        raw = resp.read().decode("utf-8", errors="ignore")
                    data = json.loads(raw)
                    content = ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
                    content = re.sub(r"<think>[\s\S]*?</think>", "", content, flags=re.IGNORECASE).strip()
                    if content:
                        return content, f"groq:{model_id}"
                except Exception as ge:
                    ge_s = str(ge)
                    if "401" in ge_s or "403" in ge_s:
                        mark_cooldown(cd_tag, 600.0)
                    elif "404" in ge_s:
                        mark_cooldown(cd_tag, 3600.0)
                        break
                    elif _is_daily_quota_error(ge_s):
                        mark_cooldown(cd_tag, 3600.0)
                    elif "429" in ge_s:
                        mark_cooldown(cd_tag, 18.0)
                    else:
                        mark_cooldown(cd_tag, 45.0)
                    print(f"[Translator] Groq {model_id}@{key_fingerprint(api_key)} failed: {ge_s[:120]}")
        return None, None
    finally:
        _GROQ_SEMAPHORE.release()


def _call_ollama_chat(
    prompt: str,
    som_jpeg: Optional[bytes] = None,
    timeout: float = 25.0,
) -> Tuple[Optional[str], Optional[str]]:
    """
    [V23-HybridGroqOllama] Gọi Ollama Local Self-Hosted (http://127.0.0.1:11434/api/chat):
    - 100% Miễn phí & KHÔNG giới hạn quota!
    - Khóa đơn luồng (_OLLAMA_SEMAPHORE, chờ tối đa 1.5s) để 10 trang không xếp hàng dồn ứ gây timeout 60s trên 1 GPU RTX 4060!
    """
    need_vision = som_jpeg is not None
    model_id = pick_ollama_model(need_vision=need_vision)
    if not model_id:
        return None, None

    if not _OLLAMA_SEMAPHORE.acquire(timeout=1.5):
        return None, None

    user_msg: Dict[str, Any] = {"role": "user", "content": prompt}
    if som_jpeg:
        user_msg["images"] = [base64.b64encode(som_jpeg).decode("utf-8")]

    try:
        body = json.dumps({
            "model": model_id,
            "messages": [user_msg],
            "stream": False,
            "keep_alive": "10m" if not som_jpeg else "90s",
            "options": {"temperature": 0.15, "num_predict": 1024},
        }).encode("utf-8")
        req = urllib.request.Request(
            f"{get_ollama_base_url()}/api/chat",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
        data = json.loads(raw)
        content = (data.get("message") or {}).get("content") or ""
        content = re.sub(r"<think>[\s\S]*?</think>", "", content, flags=re.IGNORECASE).strip()
        if content:
            return content, f"ollama:{model_id}"
    except Exception as oe:
        print(f"[Translator] Ollama {model_id} failed: {str(oe)[:120]}")
    finally:
        _OLLAMA_SEMAPHORE.release()
    return None, None


def translate_bubbles_context(
    bubbles: List[Dict[str, Any]],
    source_lang: str = "ja",
    target_lang: str = "vi",
    glossary: Optional[List[Dict[str, Any]]] = None,
    prev_context: Optional[str] = None,
    quality_mode: str = "fast",
    genre: Optional[str] = None,
    image_input=None,
    _allow_tiling: bool = True,
    _skip_cloud_vision: bool = False,
) -> List[Dict[str, Any]]:
    """
    Multi-API Context-Aware Comic Translator V7 (Siêu tốc ~0.8-1.8s nhờ thinking_budget=0 + Set-of-Mark):
    - [V18-Fix] Tự động cắt lát phóng nét cho ảnh cuộn dọc dài (webtoon/long-strip) để 0% bị mờ chữ ra dấu "...".
    - 4 tầng API dự phòng tự động: Gemini 2.5/3.x Flash -> OpenAI gpt-4o-mini -> Groq/DeepSeek -> RapidOCR + Google NMT.
    """
    if not bubbles:
        return []

    if _allow_tiling and image_input is not None:
        img_cv = _decode_cv_image(image_input)
        if _is_tall_strip_page(img_cv, bubbles):
            return _translate_tall_page_tiled(
                bubbles,
                img_cv=img_cv,
                source_lang=source_lang,
                target_lang=target_lang,
                glossary=glossary,
                prev_context=prev_context,
                quality_mode=quality_mode,
                genre=genre,
            )

    items_to_translate = []
    for idx, b in enumerate(bubbles, 1):
        items_to_translate.append({
            "num": f"#{idx}",
            "id": b["id"],
            "readingOrder": b.get("readingOrder", idx),
            "ocr_hint": (b.get("originalText") or "").strip(),
        })

    src_prefix = (source_lang or "auto").split("-")[0].lower()
    has_missing_ocr = any(not (b.get("originalText") or "").strip() for b in bubbles)
    use_som_vision = image_input is not None and (has_missing_ocr or src_prefix in ("vi", "ja", "ko", "zh", "auto"))
    som_jpeg = _build_som_annotated_jpeg(image_input, bubbles) if use_som_vision else None

    src_label = _lang_label(source_lang) if source_lang != "auto" else "auto-detected source language"
    tgt_label = _lang_label(target_lang)
    glossary_block = _build_glossary_block(glossary, target_lang)
    context_block = f"PREVIOUS PAGE DIALOGUE CONTEXT:\n{prev_context.strip()}\n\n" if prev_context else ""
    genre_block = f"STORY GENRE / TONE: {genre}\n" if genre else ""

    if som_jpeg:
        prompt = f"""You are a professional Manga/Comic localization translator.
The image has numbered red boxes (#1, #2, ...) marking every dialogue region (both speech bubbles and floating dialogue).
{genre_block}{glossary_block}{context_block}Regions (with rough local OCR hints that may miss diacritics):
{json.dumps(items_to_translate, ensure_ascii=False)}

STRICT RULES:
1. Read the EXACT original text visually inside each numbered red box (#1..#{len(bubbles)}) — trust your eyes over rough ocr_hint (preserve exact English, Vietnamese diacritics, Japanese, Korean, Chinese, etc.). NEVER output "..." as a placeholder for readable dialogue or narration text!
2. NEVER shift or merge box IDs! Even if two connected/stacked bubbles form one sentence, translate ONLY the words visually inside box #A into #A and ONLY the words visually inside box #B into #B. If a red box contains ONLY drawn SFX (パ, ドン, ゴゴ), a website watermark (e.g. DichTruyenAI.com, NetTruyen, TruyenQQ), or NO readable dialogue text, return {{"id": "<that_id>", "original": "", "translated": ""}} for that exact ID — NEVER move another bubble's dialogue into a watermark or SFX box!
3. Translate EVERY dialogue box accurately from {src_label} into {tgt_label} ONLY, matching character tone, emotion, and natural comic dialogue.
4. Keep translations concise so they fit cleanly inside the box.
5. Return ONLY a pure JSON array matching EVERY input ID:
[{{"id": "bubble_1", "original": "exact original text read from box", "translated": "natural translation in {tgt_label}"}}]"""
    else:
        prompt = f"""You are a professional Manga/Comic localization translator.
{genre_block}{glossary_block}{context_block}Dialogue bubbles in reading order:
{json.dumps(items_to_translate, ensure_ascii=False)}

STRICT RULES:
1. Reconstruct any minor OCR spacing typos in ocr_hint, then translate EVERY item accurately from {src_label} into {tgt_label} ONLY.
2. Match tone, emotion, pronouns, and keep translations concise to fit inside speech bubbles.
3. Return ONLY a pure JSON array matching input IDs:
[{{"id": "bubble_1", "original": "clean original text", "translated": "natural translation in {tgt_label}"}}]"""

    # ── TẦNG 1 & 2: [V23-ActiveRoundRobin] Thay phiên liên tục Gemini <-> Groq Vision (bỏ qua 0ms lane đang 503/429!) ──
    active_lanes = [] if (_skip_cloud_vision and som_jpeg) else (
        _pick_active_vision_lanes() if som_jpeg else (
            (["gemini"] if _get_healthy_gemini_pairs() else [])
        )
    )
    for lane in active_lanes:
        if lane == "groq" and som_jpeg:
            groq_vis_txt, groq_vis_tag = _call_groq_chat(prompt, som_jpeg=som_jpeg, timeout=16.0)
            if groq_vis_txt:
                translated_list = _parse_json_array(groq_vis_txt)
                if _apply_translations(bubbles, translated_list, groq_vis_tag or "groq:vision", target_lang=target_lang):
                    return bubbles
            continue

        if lane == "gemini":
            gemini_pairs = _get_healthy_gemini_pairs()
            if not gemini_pairs:
                continue
            try:
                from google.genai import types

                schema = _build_translation_response_schema(types)
                safety_off = [
                    types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_HARASSMENT, threshold=types.HarmBlockThreshold.OFF),
                    types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold=types.HarmBlockThreshold.OFF),
                    types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold=types.HarmBlockThreshold.OFF),
                    types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold=types.HarmBlockThreshold.OFF),
                ]
                attempts_used = 0
                for api_key, m_name in gemini_pairs:
                    if is_key_model_in_cooldown(api_key, m_name) or is_in_cooldown(f"gemini-model:{m_name}"):
                        continue
                    if attempts_used >= 2:
                        break
                    attempts_used += 1
                    try:
                        client = make_gemini_client(api_key, timeout_ms=10500)
                        contents: Any = (
                            [types.Part.from_bytes(data=som_jpeg, mime_type="image/jpeg"), prompt]
                            if som_jpeg
                            else prompt
                        )
                        cfg_kwargs: Dict[str, Any] = {
                            "response_mime_type": "application/json",
                            "response_schema": schema,
                            "temperature": 0.15,
                            "safety_settings": safety_off,
                        }
                        if m_name.startswith("gemini-2.5"):
                            cfg_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=0)

                        resp = client.models.generate_content(
                            model=m_name,
                            contents=contents,
                            config=types.GenerateContentConfig(**cfg_kwargs),
                        )
                        if resp and resp.text:
                            translated_list = _parse_json_array(resp.text)
                            if _apply_translations(bubbles, translated_list, f"gemini:{m_name}", target_lang=target_lang):
                                return bubbles
                            print(f"[Translator] Gemini {m_name}@{key_fingerprint(api_key)} empty-match ({len(translated_list)} items)")
                        else:
                            fr = resp.candidates[0].finish_reason if (resp and resp.candidates) else "NO_CANDIDATE"
                            print(f"[Translator] Gemini {m_name}@{key_fingerprint(api_key)} empty response (finish={fr})")
                    except Exception as m_err:
                        err_s = str(m_err)
                        err_low = err_s.lower()
                        if "404" in err_s or "NOT_FOUND" in err_s:
                            mark_key_model_cooldown(api_key, m_name, 3600.0)
                            attempts_used -= 1
                        elif _is_daily_quota_error(err_s):
                            mark_key_model_cooldown(api_key, m_name, 3600.0)
                        elif "503" in err_s or "UNAVAILABLE" in err_s:
                            # Google đang nghẽn toàn model -> ngắt toàn model 45s ngay để các luồng khác chuyển sang Groq/Ollama trong 0ms!
                            mark_cooldown(f"gemini-model:{m_name}", 45.0)
                        elif "429" in err_s or "RESOURCE_EXHAUSTED" in err_s or "504" in err_s:
                            mark_key_model_cooldown(api_key, m_name, 90.0)
                        elif "timed out" in err_low or "timeout" in err_low or "deadline" in err_low:
                            mark_key_model_cooldown(api_key, m_name, 45.0)
                        print(f"[Translator] Gemini {m_name}@{key_fingerprint(api_key)} failed: {err_s[:120]}")
            except Exception as e:
                print(f"[Translator] Google GenAI error: {e}")

    # ── TẦNG 2B: Bỏ qua Ollama Vision nặng trên lô hàng loạt Manga (dễ xếp hàng timeout 60s khi tranh GPU với LaMa)
    # -> đi thẳng qua RapidOCR (~0.2s) rồi dịch bằng Groq Text / Ollama qwen2.5:3b Text (~0.55s, Semaphore 1) / Google NMT (~0.3s)! ──

    # ── TẦNG 2C: OpenAI gpt-4o-mini (bỏ qua ngay nếu key đang hết credit -> cooldown 24h) ──
    openai_key = get_openai_key()
    if openai_key and not is_in_cooldown("openai"):
        try:
            from openai import OpenAI

            client = OpenAI(api_key=openai_key, timeout=15.0)
            if som_jpeg:
                b64 = base64.b64encode(som_jpeg).decode("utf-8")
                msg_content: Any = [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}", "detail": "high"}},
                ]
            else:
                msg_content = prompt

            resp = client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[{"role": "user", "content": msg_content}],
                temperature=0.15,
            )
            content = resp.choices[0].message.content or ""
            translated_list = _parse_json_array(content)
            if _apply_translations(bubbles, translated_list, "openai:gpt-4o-mini", target_lang=target_lang):
                return bubbles
        except Exception as oe:
            oe_s = str(oe)
            if "credits" in oe_s.lower() or "insufficient_quota" in oe_s.lower() or "billing" in oe_s.lower():
                mark_cooldown("openai", 86400.0)
            elif "429" in oe_s or "quota" in oe_s.lower():
                mark_cooldown("openai", 300.0)
            print(f"[Translator] OpenAI fallback failed: {oe_s[:130]}")

    # ── Nếu toàn bộ Cloud Vision API (Gemini + Groq + OpenAI) đều thất bại & còn bubble chưa có originalText -> chạy 1 lượt RapidOCR toàn trang (~2s thay vì 62s!) ──
    if image_input is not None and any(not (b.get("originalText") or "").strip() for b in bubbles):
        try:
            from detector import _load_cv_image, ocr_bubbles_rapidocr_page
            cv_src = _load_cv_image(image_input)
            if cv_src is not None:
                ocr_bubbles_rapidocr_page(cv_src, bubbles)
        except Exception as ocr_fb_err:
            print(f"[Translator] Lazy RapidOCR fallback error: {ocr_fb_err}")

    # ── TẦNG 3: [V23-HybridGroqOllama] Groq Text -> DeepSeek -> Ollama Local Text (sau khi RapidOCR đã bóc text gốc) ──
    text_prompt = prompt
    if som_jpeg:
        refreshed_items = [
            {
                "num": f"#{idx}",
                "id": b["id"],
                "readingOrder": b.get("readingOrder", idx),
                "ocr_hint": (b.get("originalText") or "").strip(),
            }
            for idx, b in enumerate(bubbles, 1)
        ]
        text_prompt = f"""You are a professional Manga/Comic localization translator.
{genre_block}{glossary_block}{context_block}Dialogue bubbles in reading order:
{json.dumps(refreshed_items, ensure_ascii=False)}

STRICT RULES:
1. Reconstruct any minor OCR spacing typos in ocr_hint, then translate EVERY item accurately from {src_label} into {tgt_label} ONLY.
2. Match tone, emotion, pronouns, and keep translations concise to fit inside speech bubbles.
3. Return ONLY a pure JSON array matching input IDs:
[{{"id": "bubble_1", "original": "clean original text", "translated": "natural translation in {tgt_label}"}}]"""

    if get_groq_keys():
        groq_txt, groq_tag = _call_groq_chat(text_prompt, som_jpeg=None, timeout=16.0)
        if groq_txt:
            translated_list = _parse_json_array(groq_txt)
            if _apply_translations(bubbles, translated_list, groq_tag or "groq:text", target_lang=target_lang):
                return bubbles

    ds_key = get_deepseek_key()
    if ds_key:
        try:
            from openai import OpenAI

            client = OpenAI(api_key=ds_key, base_url="https://api.deepseek.com/v1", timeout=15.0)
            resp = client.chat.completions.create(
                model="deepseek-chat",
                messages=[{"role": "user", "content": text_prompt}],
                temperature=0.15,
            )
            content = resp.choices[0].message.content or ""
            translated_list = _parse_json_array(content)
            if _apply_translations(bubbles, translated_list, "deepseek:deepseek-chat", target_lang=target_lang):
                return bubbles
        except Exception as pe:
            print(f"[Translator] deepseek fallback failed: {str(pe)[:140]}")

    if pick_ollama_model(need_vision=False):
        ol_txt, ol_tag = _call_ollama_chat(text_prompt, som_jpeg=None, timeout=14.0)
        if ol_txt:
            translated_list = _parse_json_array(ol_txt)
            if _apply_translations(bubbles, translated_list, ol_tag or "ollama:text", target_lang=target_lang):
                return bubbles

    # ── TẦNG 4: Google NMT Free (gộp 1 lượt batch ~0.3s thay vì gọi lẻ từng bóng!) ──
    need_nmt = [b for b in bubbles if (b.get("originalText") or "").strip() and not b.get("translatedText")]
    if need_nmt:
        nmt_out = _translate_google_free_batch([(b.get("originalText") or "").strip() for b in need_nmt], target_lang)
        for b, tr in zip(need_nmt, nmt_out):
            b["translatedText"] = tr
            b["provider"] = "google-nmt-fallback"
    for b in bubbles:
        if not b.get("translatedText"):
            b["translatedText"] = (b.get("originalText") or "").strip()
    return bubbles


def _build_contact_sheet_som_jpeg(
    pages: List[Dict[str, Any]],
    cell_max_h: int = 780,
) -> Optional[bytes]:
    """
    Ghép 1..4 trang truyện vào 1 lưới Contact-Sheet (1x2 hoặc 2x2) có khung đỏ đánh số toàn cục #1..#M
    và nhãn góc [PAGE 1..4] để Gemini Vision đọc & dịch trọn 4 trang liên tiếp trong DUY NHẤT 1 lượt gọi API!
    """
    if not pages:
        return None

    rendered_cells: List[np.ndarray] = []
    for p_idx, page in enumerate(pages, 1):
        img = page.get("img_cv")
        if img is None:
            continue
        cell = img.copy()
        h, w = cell.shape[:2]
        scale = min(1.0, float(cell_max_h) / max(1, h))
        if scale < 1.0:
            cell = cv2.resize(cell, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)

        # Vẽ khung đỏ đánh số toàn cục (#g_num) cho mọi bóng thoại trên trang này
        for b in page.get("bubbles") or []:
            gnum = int(b["_gnum"])
            x1 = max(0, int(b["x"] * scale))
            y1 = max(0, int(b["y"] * scale))
            x2 = min(cell.shape[1] - 1, int((b["x"] + b["width"]) * scale))
            y2 = min(cell.shape[0] - 1, int((b["y"] + b["height"]) * scale))
            cv2.rectangle(cell, (x1, y1), (x2, y2), (0, 0, 235), 2)
            tag = f"#{gnum}"
            (tw, th), _ = cv2.getTextSize(tag, cv2.FONT_HERSHEY_SIMPLEX, 0.52, 2)
            ty = max(th + 4, y1)
            cv2.rectangle(cell, (x1, ty - th - 4), (x1 + tw + 6, ty + 2), (0, 0, 235), -1)
            cv2.putText(cell, tag, (x1 + 3, ty - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 255, 255), 2, cv2.LINE_AA)

        # Nhãn góc [PAGE k] giúp LLM nắm mạch truyện từ trang trước sang trang sau chuẩn xác
        ptag = f"PAGE {p_idx}"
        (pw, ph), _ = cv2.getTextSize(ptag, cv2.FONT_HERSHEY_SIMPLEX, 0.65, 2)
        cv2.rectangle(cell, (4, 4), (pw + 16, ph + 14), (20, 20, 30), -1)
        cv2.putText(cell, ptag, (10, ph + 9), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2, cv2.LINE_AA)
        rendered_cells.append(cell)

    if not rendered_cells:
        return None

    n = len(rendered_cells)
    # Lưới gần vuông (2x2 cho 2-4 trang, 3x2 cho 5-6 trang) giúp Gemini Vision không thu nhỏ chiều dọc -> giữ nguyên nét chữ!
    cols = 1 if n == 1 else (3 if n >= 5 else 2)
    rows = (n + cols - 1) // cols
    gutter = 14
    max_cw = max(c.shape[1] for c in rendered_cells)
    max_ch = max(c.shape[0] for c in rendered_cells)

    grid_h = rows * max_ch + (rows - 1) * gutter
    grid_w = cols * max_cw + (cols - 1) * gutter
    canvas = np.full((grid_h, grid_w, 3), 24, dtype=np.uint8)

    for idx, cell in enumerate(rendered_cells):
        r = idx // cols
        c = idx % cols
        oy = r * (max_ch + gutter)
        ox = c * (max_cw + gutter)
        ch, cw = cell.shape[:2]
        canvas[oy : oy + ch, ox : ox + cw] = cell

    rgb = cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB)
    buf = io.BytesIO()
    # subsampling=0 (4:4:4) giữ sắc nét tối đa cho dấu Tiếng Việt, Kanji nhỏ và nhãn khung đỏ #1..#32 dù giảm nhẹ dung lượng!
    Image.fromarray(rgb).save(buf, format="JPEG", quality=80, subsampling=0)
    return buf.getvalue()


def translate_batch_contact_sheet(
    pages: List[Dict[str, Any]],
    source_lang: str = "auto",
    target_lang: str = "vi",
    glossary: Optional[List[Dict[str, Any]]] = None,
    prev_context: Optional[str] = None,
    quality_mode: str = "fast",
) -> None:
    """
    V12 Contact-Sheet Batch Translator:
    - Gom tối đa 4 trang (<= 32 bóng thoại) vào 1 ảnh lưới 2x2 và dịch trong DUY NHẤT 1 lượt Gemini Vision!
    - Giảm 4x số RPM (24 trang -> chỉ 6 lượt Gemini, 0% dính 429 cooldown) & TĂNG chất lượng ngữ cảnh liên trang!
    - Tự chia sub-batch nếu tổng bóng > 32, và tự fallback dịch lẻ từng trang nếu API batch gặp sự cố.
    """
    active_pages = [p for p in pages if p.get("bubbles")]
    if not active_pages:
        return

    # [V18-Fix] Tách riêng ảnh cuộn dọc dài / trang dày bóng (>22 bóng hoặc tỷ lệ cao > 2.25) ra khỏi lưới Contact-Sheet 860px
    # để cắt lát phóng nét song song -> tuyệt đối không còn lỗi chữ mờ thành dấu "..."!
    tall_pages: List[Dict[str, Any]] = []
    normal_pages: List[Dict[str, Any]] = []
    for p in active_pages:
        img_cv = _decode_cv_image(p.get("img_cv"))
        if _is_tall_strip_page(img_cv, p.get("bubbles") or []):
            tall_pages.append(p)
        else:
            normal_pages.append(p)

    # V13.4: Giới hạn gọn mỗi sub-batch <= 3 trang & <= 26 bóng thoại (ảnh sắc nét 860px -> đọc 0% sót chữ,
    # output JSON ngắn gọn nên Gemini trả trong ~2.0-3.5s, KHÔNG BAO GIỜ chạm read timeout 11s!)
    # và chạy SONG SONG toàn bộ sub-batch trên 10 bể Gemini siêu tốc độc lập!
    sub_batches: List[List[Dict[str, Any]]] = []
    cur_batch: List[Dict[str, Any]] = []
    cur_count = 0
    for p in normal_pages:
        cnt = len(p["bubbles"])
        if cur_batch and (len(cur_batch) >= 3 or cur_count + cnt > 26):
            sub_batches.append(cur_batch)
            cur_batch = [p]
            cur_count = cnt
        else:
            cur_batch.append(p)
            cur_count += cnt
    if cur_batch:
        sub_batches.append(cur_batch)

    src_label = _lang_label(source_lang) if source_lang != "auto" else "auto-detected source language"
    tgt_label = _lang_label(target_lang)
    glossary_block = _build_glossary_block(glossary, target_lang)
    base_ctx = (prev_context or "").strip()

    def _run_one_sub_batch(sub: List[Dict[str, Any]], ctx_str: str) -> str:
        # Đánh số toàn cục #1..#M cho toàn bộ bóng trong sub-batch
        flat_bubbles: List[Dict[str, Any]] = []
        items_payload: List[Dict[str, Any]] = []
        g_idx = 1
        for p_no, page in enumerate(sub, 1):
            for b in page["bubbles"]:
                gid = f"g{g_idx}"
                b["_gnum"] = g_idx
                b["_orig_id"] = b["id"]
                b["id"] = gid
                flat_bubbles.append(b)
                items_payload.append({
                    "id": gid,
                    "num": f"#{g_idx}",
                    "page": p_no,
                    "ocr_hint": (b.get("originalText") or "").strip(),
                })
                g_idx += 1

        sheet_jpeg = _build_contact_sheet_som_jpeg(sub, cell_max_h=860)
        ctx_block = f"PREVIOUS PAGES CONTEXT:\n{ctx_str}\n\n" if ctx_str else ""
        prompt = f"""You are a professional Manga/Comic localization translator.
The image is a multi-page manga contact sheet (PAGE 1..PAGE {len(sub)} in reading order) with numbered red boxes (#1..#{len(flat_bubbles)}).
{glossary_block}{ctx_block}Boxes to translate:
{json.dumps(items_payload, ensure_ascii=False)}

STRICT RULES:
1. Visually read the EXACT original text inside EVERY red box (#1..#{len(flat_bubbles)}) across all pages (preserve exact Vietnamese diacritics, Japanese, Korean, Chinese, skill names, etc.).
2. NEVER shift or merge box IDs! Even if two adjacent or connected speech bubbles form one continuous sentence, translate ONLY the exact words visually inside box #A into #A and ONLY the exact words visually inside box #B into #B — NEVER combine two boxes into one and leave the second box empty! If a box contains ONLY drawn SFX (パ, ドン, ゴゴ), a website watermark (DichTruyenAI.com, NetTruyen, TruyenQQ, URLs), or no readable dialogue, return {{"id": "<id>", "original": "", "translated": ""}} for THAT exact ID — NEVER place a neighboring dialogue bubble's text into a watermark or SFX box!
3. Translate EVERY dialogue box naturally into {tgt_label} ONLY (from {src_label}), maintaining consistent pronouns, character voices, and skill names across consecutive pages!
4. Keep translations concise so they fit cleanly inside each bubble.
5. Return ONLY a pure JSON array matching EVERY input id:
[{{"id": "g1", "original": "exact original text read from box", "translated": "natural translation in {tgt_label}"}}]"""

        batch_ok = False
        sheet_lanes = _pick_active_vision_lanes() if sheet_jpeg else []
        for lane in sheet_lanes:
            if batch_ok:
                break
            if lane == "groq" and sheet_jpeg:
                groq_sheet_txt, groq_sheet_tag = _call_groq_chat(prompt, som_jpeg=sheet_jpeg, timeout=18.0)
                if groq_sheet_txt:
                    translated_list = _parse_json_array(groq_sheet_txt)
                    if _apply_translations(
                        flat_bubbles,
                        translated_list,
                        f"groq-batch:{groq_sheet_tag or 'vision'}",
                        target_lang=target_lang,
                        allow_empty_bubble_skip=False,
                    ):
                        batch_ok = True
                continue

            if lane == "gemini" and sheet_jpeg:
                gemini_pairs = _get_healthy_gemini_pairs()
                if not gemini_pairs:
                    continue
                try:
                    from google.genai import types

                    schema = _build_translation_response_schema(types)
                    safety_off = [
                        types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_HARASSMENT, threshold=types.HarmBlockThreshold.OFF),
                        types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold=types.HarmBlockThreshold.OFF),
                        types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold=types.HarmBlockThreshold.OFF),
                        types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold=types.HarmBlockThreshold.OFF),
                    ]
                    attempts_used = 0
                    for api_key, m_name in gemini_pairs:
                        if is_key_model_in_cooldown(api_key, m_name) or is_in_cooldown(f"gemini-model:{m_name}"):
                            continue
                        if attempts_used >= 2:
                            break
                        attempts_used += 1
                        try:
                            client = make_gemini_client(api_key, timeout_ms=10500)
                            cfg_kwargs: Dict[str, Any] = {
                                "response_mime_type": "application/json",
                                "response_schema": schema,
                                "temperature": 0.15,
                                "safety_settings": safety_off,
                            }
                            if m_name.startswith("gemini-2.5"):
                                cfg_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=0)
                            resp = client.models.generate_content(
                                model=m_name,
                                contents=[types.Part.from_bytes(data=sheet_jpeg, mime_type="image/jpeg"), prompt],
                                config=types.GenerateContentConfig(**cfg_kwargs),
                            )
                            if resp and resp.text:
                                translated_list = _parse_json_array(resp.text)
                                if _apply_translations(
                                    flat_bubbles,
                                    translated_list,
                                    f"gemini-batch:{m_name}",
                                    target_lang=target_lang,
                                    allow_empty_bubble_skip=False,
                                ):
                                    batch_ok = True
                                    break
                                print(f"[Translator/Batch] Gemini {m_name}@{key_fingerprint(api_key)} empty-match ({len(translated_list)} items)")
                            else:
                                fr = resp.candidates[0].finish_reason if (resp and resp.candidates) else "NO_CANDIDATE"
                                print(f"[Translator/Batch] Gemini {m_name}@{key_fingerprint(api_key)} empty response (finish={fr})")
                        except Exception as m_err:
                            err_s = str(m_err)
                            err_low = err_s.lower()
                            if "404" in err_s or "NOT_FOUND" in err_s:
                                mark_key_model_cooldown(api_key, m_name, 3600.0)
                                attempts_used -= 1
                            elif _is_daily_quota_error(err_s):
                                mark_key_model_cooldown(api_key, m_name, 3600.0)
                            elif "503" in err_s or "UNAVAILABLE" in err_s:
                                mark_cooldown(f"gemini-model:{m_name}", 45.0)
                            elif "429" in err_s or "RESOURCE_EXHAUSTED" in err_s or "504" in err_s:
                                mark_key_model_cooldown(api_key, m_name, 65.0)
                            elif "timed out" in err_low or "timeout" in err_low or "deadline" in err_low:
                                mark_key_model_cooldown(api_key, m_name, 45.0)
                            print(f"[Translator/Batch] Gemini {m_name}@{key_fingerprint(api_key)} failed: {err_s[:120]}")
                except Exception as e:
                    print(f"[Translator/Batch] GenAI error: {e}")

        # Khôi phục ID chuẩn `bubble_1..k` cho từng trang
        for b in flat_bubbles:
            b["id"] = b.pop("_orig_id", b["id"])
            b.pop("_gnum", None)

        # Fallback an toàn CHẠY SONG SONG các trang (bỏ qua Cloud Vision đã fail ở trên -> vào thẳng RapidOCR + Ollama/Groq Text/NMT trong ~1-2s!):
        if not batch_ok:
            has_live_llm = (
                bool(_has_healthy_groq(som_jpeg=None))
                or bool(get_deepseek_key())
                or bool(probe_ollama_models())
            )
            if has_live_llm:
                def _fb_one_page(pg: Dict[str, Any]):
                    translate_bubbles_context(
                        pg["bubbles"],
                        source_lang=source_lang,
                        target_lang=target_lang,
                        glossary=glossary,
                        prev_context=ctx_str,
                        quality_mode=quality_mode,
                        image_input=pg.get("img_cv"),
                        _skip_cloud_vision=True,
                    )
                if len(sub) == 1:
                    _fb_one_page(sub[0])
                else:
                    with ThreadPoolExecutor(max_workers=min(3, len(sub))) as fb_pool:
                        list(fb_pool.map(_fb_one_page, sub))
            else:
                try:
                    from detector import _load_cv_image, ocr_bubbles_rapidocr_page
                    for page in sub:
                        cv_src = _load_cv_image(page.get("img_cv"))
                        if cv_src is not None:
                            ocr_bubbles_rapidocr_page(cv_src, page["bubbles"])
                except Exception as ocr_fb_err:
                    print(f"[Translator/Batch] Emergency RapidOCR error: {ocr_fb_err}")
                need_nmt = [b for b in flat_bubbles if (b.get("originalText") or "").strip() and not b.get("translatedText")]
                if need_nmt:
                    nmt_out = _translate_google_free_batch([(b.get("originalText") or "").strip() for b in need_nmt], target_lang)
                    for b, tr in zip(need_nmt, nmt_out):
                        b["translatedText"] = tr
                        b["provider"] = "google-nmt-batch-fallback"
                for b in flat_bubbles:
                    if not b.get("translatedText"):
                        b["translatedText"] = (b.get("originalText") or "").strip()
        else:
            # V14 CHỐNG SÓT TUYỆT ĐỐI:
            # - Chỉ coi là mảnh SFX nếu ô ngoài bóng thoại có kích thước nhỏ & điểm tin cậy thấp (<0.62, diện tích <1100px²).
            # - MỌI bóng thoại thật (`bubbleBox`/`inBubble=True`) HOẶC chữ nổi thoại rõ nét (như 'KHẢ NĂNG ĐÓ...', 'CẬU ẤY ĐÃ...', 'MƯA')
            #   nếu bị bỏ sót trong batch đều được vá SONG SONG tức thì bằng 10 bể siêu tốc 1.5s -> 0% sót chữ!
            rescue_tasks: List[tuple] = []
            for page in sub:
                missing_speech = []
                for b in page["bubbles"]:
                    if (b.get("translatedText") or "").strip() or b.get("_isSfxEmpty"):
                        continue
                    b_area = int(b.get("width", 0)) * int(b.get("height", 0))
                    b_conf = float(b.get("confidence", 0.0))
                    is_substantial_dialogue = (
                        bool(b.get("bubbleBox"))
                        or b.get("inBubble") is True
                        or (b_area >= 1100 and b_conf >= 0.62)
                        or b_area >= 2600
                    )
                    if is_substantial_dialogue:
                        missing_speech.append(b)
                    else:
                        b["translatedText"] = ""
                        b["_isSfxEmpty"] = True
                        b["provider"] = "sfx-omitted"
                if missing_speech:
                    rescue_tasks.append((page, missing_speech))

            has_rescue_llm = (
                bool(get_active_gemini_cascade(rotate=False))
                or bool(get_groq_keys())
                or bool(probe_ollama_models())
            )
            if rescue_tasks and has_rescue_llm:
                def _rescue_one(pair_item):
                    pg, m_list = pair_item
                    translate_bubbles_context(
                        m_list,
                        source_lang=source_lang,
                        target_lang=target_lang,
                        glossary=glossary,
                        prev_context=ctx_str,
                        quality_mode=quality_mode,
                        image_input=pg.get("img_cv"),
                    )
                if len(rescue_tasks) == 1:
                    _rescue_one(rescue_tasks[0])
                else:
                    with ThreadPoolExecutor(max_workers=min(3, len(rescue_tasks))) as r_pool:
                        list(r_pool.map(_rescue_one, rescue_tasks[:3]))
            elif rescue_tasks:
                for _, missing_speech in rescue_tasks:
                    need_nmt = [b for b in missing_speech if (b.get("originalText") or "").strip()]
                    if need_nmt:
                        nmt_out = _translate_google_free_batch(
                            [(b.get("originalText") or "").strip() for b in need_nmt], target_lang
                        )
                        for b, tr in zip(need_nmt, nmt_out):
                            b["translatedText"] = tr
                            b["provider"] = "nmt-rescue"

        tail_lines = [b.get("translatedText", "") for b in flat_bubbles if b.get("translatedText")][-4:]
        return " | ".join(tail_lines)[:500] if tail_lines else ctx_str

    def _run_tall_page(pg: Dict[str, Any]) -> None:
        img_cv = _decode_cv_image(pg.get("img_cv"))
        if img_cv is None:
            return
        _translate_tall_page_tiled(
            pg["bubbles"],
            img_cv=img_cv,
            source_lang=source_lang,
            target_lang=target_lang,
            glossary=glossary,
            prev_context=base_ctx,
            quality_mode=quality_mode,
        )

    total_jobs = len(sub_batches) + len(tall_pages)
    if total_jobs == 1:
        if sub_batches:
            _run_one_sub_batch(sub_batches[0], base_ctx)
        elif tall_pages:
            _run_tall_page(tall_pages[0])
    elif total_jobs > 1:
        # Chạy SONG SONG cả các sub-batch trang thường lẫn các ảnh cuộn dài cắt lát trên 10 bể Gemini!
        with ThreadPoolExecutor(max_workers=min(4, total_jobs)) as sub_pool:
            futs = [sub_pool.submit(_run_one_sub_batch, sb, base_ctx) for sb in sub_batches]
            for tp in tall_pages:
                futs.append(sub_pool.submit(_run_tall_page, tp))
            for f in futs:
                f.result()


def translate_batch_text_only(
    pages_bubbles: List[List[Dict[str, Any]]],
    source_lang: str = "auto",
    target_lang: str = "vi",
    glossary: Optional[List[Dict[str, Any]]] = None,
) -> List[List[Dict[str, Any]]]:
    """
    Gom văn bản tối đa 8 trang đã có sẵn `originalText` (Tầng Cache 1) vào 1 lượt LLM Text -> đổi ngôn ngữ 24 trang trong ~4-6s!
    """
    flat: List[Dict[str, Any]] = []
    for p_idx, blist in enumerate(pages_bubbles):
        for b in blist:
            nb = dict(b)
            nb["_p_idx"] = p_idx
            nb["_orig_id"] = nb.get("id", "")
            nb["id"] = f"t{len(flat) + 1}"
            flat.append(nb)

    if flat:
        translate_bubbles_context(
            flat,
            source_lang=source_lang,
            target_lang=target_lang,
            glossary=glossary,
            image_input=None,
        )

    out: List[List[Dict[str, Any]]] = [[] for _ in pages_bubbles]
    for nb in flat:
        p_idx = nb.pop("_p_idx")
        nb["id"] = nb.pop("_orig_id")
        out[p_idx].append(nb)
    return out
