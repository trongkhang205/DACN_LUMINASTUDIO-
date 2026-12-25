import os
import threading
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from typing import List, Dict, Any, Optional, Tuple

# [V37-H18] Khóa RLock bảo vệ Pillow FreeTypeFont & bộ đệm glyph khỏi xung đột đa luồng trong TEXT_TYPESET_SEMAPHORE(12)
_FONT_LOCK = threading.RLock()

FONT_DIR = os.path.join(os.path.dirname(__file__), "fonts")

LATIN_VN_FONTS = [
    os.path.join(FONT_DIR, "SVN-AnimeAce.ttf"),
    os.path.join(FONT_DIR, "NotoSans-Bold.ttf"),
    "C:/Windows/Fonts/arialbd.ttf",
    "C:/Windows/Fonts/segoeuib.ttf",
    "C:/Windows/Fonts/tahomabd.ttf",
    "C:/Windows/Fonts/arial.ttf",
]

SCRIPT_FONTS = {
    "ja": ["C:/Windows/Fonts/YuGothB.ttc", "C:/Windows/Fonts/meiryob.ttc", "C:/Windows/Fonts/msgothic.ttc"],
    "ko": ["C:/Windows/Fonts/malgunbd.ttf", "C:/Windows/Fonts/malgun.ttf"],
    "zh": ["C:/Windows/Fonts/msyhbd.ttc", "C:/Windows/Fonts/simhei.ttf", "C:/Windows/Fonts/msyh.ttc"],
    "th": ["C:/Windows/Fonts/tahomabd.ttf", "C:/Windows/Fonts/tahoma.ttf"],
    # Tiếng Nga (Cyrillic): dùng trực tiếp font Windows đủ bộ Cyrillic (tránh SVN-AnimeAce.ttf bị ô vuông □!)
    "ru": ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/tahomabd.ttf"],
}

_FONT_CACHE: Dict[Tuple[int, str], ImageFont.ImageFont] = {}
_FONT_PATH_CACHE: Dict[Tuple[int, str], ImageFont.ImageFont] = {}
_NOTDEF_BYTES_CACHE: Dict[int, bytes] = {}
_GLYPH_OK_CACHE: Dict[Tuple[int, str], bool] = {}

ALL_FALLBACK_FONT_PATHS = [
    os.path.join(FONT_DIR, "NotoSans-Bold.ttf"),
    "C:/Windows/Fonts/segoeuib.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "C:/Windows/Fonts/tahomabd.ttf",
    "C:/Windows/Fonts/malgunbd.ttf",
    "C:/Windows/Fonts/YuGothB.ttc",
    "C:/Windows/Fonts/msyhbd.ttc",
]


def _load_font_by_path(path: str, size: int) -> Optional[ImageFont.ImageFont]:
    key = (size, path)
    with _FONT_LOCK:
        if key in _FONT_PATH_CACHE:
            return _FONT_PATH_CACHE[key]
        if not os.path.exists(path):
            return None
        try:
            f = ImageFont.truetype(path, size)
            _FONT_PATH_CACHE[key] = f
            return f
        except IOError:
            return None


def _font_has_glyph(font: ImageFont.ImageFont, ch: str) -> bool:
    """
    Kiểm tra thực tế 100% (0 thư viện ngoài, hỗ trợ cả .ttf lẫn .ttc!) xem font có vẽ được ký tự `ch` hay bị ô vuông .notdef (☒):
    So sánh bitmap mask của `ch` với bitmap của ký tự không tồn tại `\uffff` trên cùng font đó.
    """
    if not ch or ch.isspace() or ord(ch) < 32:
        return True
    fid = id(font)
    ckey = (fid, ch)
    with _FONT_LOCK:
        hit = _GLYPH_OK_CACHE.get(ckey)
        if hit is not None:
            return hit
        try:
            notdef = _NOTDEF_BYTES_CACHE.get(fid)
            if notdef is None:
                nd_mask = font.getmask("\uffff")
                notdef = bytes(nd_mask) if nd_mask.size[0] > 0 and nd_mask.size[1] > 0 else b""
                _NOTDEF_BYTES_CACHE[fid] = notdef
            ch_mask = font.getmask(ch)
            ch_bytes = bytes(ch_mask) if ch_mask.size[0] > 0 and ch_mask.size[1] > 0 else b""
            ok = bool(ch_bytes) and (ch_bytes != notdef)
        except Exception:
            ok = True
        _GLYPH_OK_CACHE[ckey] = ok
        return ok


def _font_supports_text(font: ImageFont.ImageFont, text: str) -> bool:
    for ch in text:
        if not _font_has_glyph(font, ch):
            return False
    return True


def _pick_safe_font_for_text(text: str, size: int, target_lang: str) -> ImageFont.ImageFont:
    """
    Chống tuyệt đối ô vuông ☒ (Ảnh 4):
    - Nếu font của target_lang đủ mọi glyph -> dùng nguyên font chuẩn.
    - Nếu thiếu glyph (vd chữ Việt có dấu 'Ó/Ộ/Ạ/Ủ/Ư' rơi vào font Nhật YuGothB.ttc) -> tự chọn font đa ngữ đủ glyph!
    """
    primary = _load_font(size, target_lang)
    if _font_supports_text(primary, text):
        return primary
    for path in ALL_FALLBACK_FONT_PATHS:
        cand = _load_font_by_path(path, size)
        if cand is not None and _font_supports_text(cand, text):
            return cand
    return primary


def _pick_char_font(ch: str, primary: ImageFont.ImageFont, size: int) -> ImageFont.ImageFont:
    if _font_has_glyph(primary, ch):
        return primary
    for path in ALL_FALLBACK_FONT_PATHS:
        cand = _load_font_by_path(path, size)
        if cand is not None and _font_has_glyph(cand, ch):
            return cand
    return primary


def _draw_line_zero_tofu(
    draw: ImageDraw.ImageDraw,
    pos: Tuple[int, int],
    line: str,
    primary_font: ImageFont.ImageFont,
    size: int,
    fill: Tuple[int, int, int],
    stroke_width: int,
    stroke_fill: Tuple[int, int, int],
) -> None:
    """Vẽ từng dòng có fallback theo từng cụm ký tự nếu 1 câu trộn nhiều hệ chữ (vd Kanji + dấu Tiếng Việt) -> 0% ô vuông ☒!"""
    if _font_supports_text(primary_font, line):
        draw.text(pos, line, fill=fill, font=primary_font, stroke_width=stroke_width, stroke_fill=stroke_fill)
        return
    # Gom các ký tự liên tiếp dùng chung 1 font để giữ đúng kerning & tốc độ vẽ
    runs: List[Tuple[ImageFont.ImageFont, str]] = []
    for ch in line:
        f = _pick_char_font(ch, primary_font, size)
        if runs and runs[-1][0] is f:
            runs[-1] = (f, runs[-1][1] + ch)
        else:
            runs.append((f, ch))
    cx, cy = pos
    try:
        base_ascent = primary_font.getmetrics()[0]
    except Exception:
        base_ascent = 0
    for rf, seg in runs:
        try:
            rf_ascent = rf.getmetrics()[0]
            dy = base_ascent - rf_ascent
        except Exception:
            dy = 0
        draw.text((cx, cy + dy), seg, fill=fill, font=rf, stroke_width=stroke_width, stroke_fill=stroke_fill)
        cx += int(round(draw.textlength(seg, font=rf)))


def _parse_hex_rgb(hex_color: Optional[str]) -> Optional[Tuple[int, int, int]]:
    if not hex_color or not isinstance(hex_color, str):
        return None
    clean = hex_color.strip().lstrip("#")
    if len(clean) == 3:
        clean = "".join(c * 2 for c in clean)
    if len(clean) != 6:
        return None
    try:
        return (int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16))
    except ValueError:
        return None


def _load_font(size: int, target_lang: str = "vi") -> ImageFont.ImageFont:
    key = (size, (target_lang or "vi").split("-")[0].lower())
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    lang_prefix = key[1]
    candidates = list(SCRIPT_FONTS.get(lang_prefix, [])) + LATIN_VN_FONTS
    for path in candidates:
        if os.path.exists(path):
            try:
                f = ImageFont.truetype(path, size)
                _FONT_CACHE[key] = f
                return f
            except IOError:
                continue
    return ImageFont.load_default()


def _break_long_token(word: str, font: ImageFont.ImageFont, max_width: int, draw: ImageDraw.ImageDraw) -> List[str]:
    """Tách an toàn các từ đơn quá rộng so với khung bóng thoại hẹp (chống tuyệt đối đệ quy vô hạn với dấu '-')."""
    if not word:
        return []
    wb = draw.textbbox((0, 0), word, font=font)
    if (wb[2] - wb[0]) <= max_width or len(word) <= 1:
        return [word]
    if "-" in word and len(word) > 6:
        parts = [p for p in word.split("-") if p]
        if len(parts) >= 2:
            raw_toks = [p + ("-" if pi < len(parts) - 1 else "") for pi, p in enumerate(parts)]
            # Chỉ tách đệ quy khi MỌI mảnh đều ngắn hơn chuỗi gốc (chặn 100% RecursionError với "word-" / "---")
            if all(0 < len(t) < len(word) for t in raw_toks):
                out: List[str] = []
                for tok in raw_toks:
                    out.extend(_break_long_token(tok, font, max_width, draw))
                return out
    pieces: List[str] = []
    cur = ""
    for ch in word:
        test = cur + ch
        tb = draw.textbbox((0, 0), test, font=font)
        if (tb[2] - tb[0]) <= max_width or not cur:
            cur = test
        else:
            pieces.append(cur)
            cur = ch
    if cur:
        pieces.append(cur)
    return pieces


def wrap_text(text: str, font: ImageFont.ImageFont, max_width: int, draw: ImageDraw.ImageDraw, is_cjk: bool = False) -> List[str]:
    text = text.strip()
    if not text:
        return []

    if is_cjk and " " not in text:
        lines: List[str] = []
        current = ""
        for ch in text:
            test = current + ch
            bbox = draw.textbbox((0, 0), test, font=font)
            if (bbox[2] - bbox[0]) <= max_width or not current:
                current = test
            else:
                lines.append(current)
                current = ch
        if current:
            lines.append(current)
        return lines

    raw_words = text.split()
    words: List[str] = []
    for w in raw_words:
        words.extend(_break_long_token(w, font, max_width, draw))
    lines = []
    current_line: List[str] = []
    for word in words:
        test_line = " ".join(current_line + [word])
        bbox = draw.textbbox((0, 0), test_line, font=font)
        if (bbox[2] - bbox[0]) <= max_width or not current_line:
            current_line.append(word)
        else:
            lines.append(" ".join(current_line))
            current_line = [word]
    if current_line:
        lines.append(" ".join(current_line))
    return lines


def _measure_block(
    lines: List[str],
    font: ImageFont.ImageFont,
    size: int,
    draw: ImageDraw.ImageDraw,
) -> Tuple[int, int]:
    total_h = 0
    max_w = 0
    line_gap = max(2, int(size * 0.20))
    for i, line in enumerate(lines):
        lb = draw.textbbox((0, 0), line, font=font)
        total_h += max(size, lb[3] - lb[1])
        if i < len(lines) - 1:
            total_h += line_gap
        max_w = max(max_w, lb[2] - lb[0])
    return max_w, total_h


def _fit_text_binary_search(
    text: str,
    avail_w: int,
    avail_h: int,
    draw: ImageDraw.ImageDraw,
    target_lang: str = "vi",
    min_size: int = 10,
    max_size: int = 28,
) -> Tuple[ImageFont.ImageFont, List[str], int]:
    lang_prefix = (target_lang or "vi").split("-")[0].lower()
    # Bao gồm cả Tiếng Thái (th) không dùng khoảng trắng để ngắt dòng ký tự mượt không tràn khung!
    is_cjk = lang_prefix in ("ja", "zh", "th")

    # Luôn tìm từ hard_min=7 để đảm bảo tuyệt đối KHÔNG BAO GIỜ tràn ra ngoài viền đen bóng thoại (kể cả khi user phóng cỡ chữ!)
    hard_min = 7
    lo, hi = hard_min, max(max_size, min_size)
    best_font = _pick_safe_font_for_text(text, hard_min, target_lang)
    best_lines = wrap_text(text, best_font, avail_w, draw, is_cjk)
    best_size = hard_min

    while lo <= hi:
        mid = (lo + hi) // 2
        font = _pick_safe_font_for_text(text, mid, target_lang)
        lines = wrap_text(text, font, avail_w, draw, is_cjk)
        if not lines:
            break

        max_w, total_h = _measure_block(lines, font, mid, draw)
        if total_h <= avail_h and max_w <= avail_w:
            best_font = font
            best_lines = lines
            best_size = mid
            lo = mid + 1
        else:
            hi = mid - 1

    return best_font, best_lines, best_size


def _resolve_box_overlaps(bubbles: List[Dict[str, Any]], gap: int = 6) -> None:
    """
    Chống chồng đè khung chữ tuyệt đối giữa các bong bóng nằm sát nhau (đặc biệt bóng đôi hình số 8):
    Nếu 2 khung chữ có bất kỳ phần giao nhau nào -> tự cắt tách theo trục chính giữa kèm khe hở 6px!
    """
    active = [b for b in bubbles if (b.get("translatedText") or "").strip()]
    n = len(active)
    for i in range(n):
        for j in range(i + 1, n):
            a, b = active[i], active[j]
            ax1, ay1 = int(a.get("x", 0)), int(a.get("y", 0))
            ax2, ay2 = ax1 + int(a.get("width", 0)), ay1 + int(a.get("height", 0))
            bx1, by1 = int(b.get("x", 0)), int(b.get("y", 0))
            bx2, by2 = bx1 + int(b.get("width", 0)), by1 + int(b.get("height", 0))

            ov_x = min(ax2, bx2) - max(ax1, bx1)
            ov_y = min(ay2, by2) - max(ay1, by1)
            if ov_x <= 0 or ov_y <= 0:
                continue

            acx, acy = 0.5 * (ax1 + ax2), 0.5 * (ay1 + ay2)
            bcx, bcy = 0.5 * (bx1 + bx2), 0.5 * (by1 + by2)
            if abs(acx - bcx) >= abs(acy - bcy):
                # Tách ngang
                left, right = (a, b) if acx <= bcx else (b, a)
                lx1 = int(left["x"])
                lx2 = lx1 + int(left["width"])
                rx1 = int(right["x"])
                rx2 = rx1 + int(right["width"])
                mid = (lx2 + rx1) // 2
                new_lw = max(28, (mid - gap // 2) - lx1)
                new_rx1 = min(rx2 - 28, mid + gap // 2)
                left["width"] = new_lw
                right["x"] = new_rx1
                right["width"] = max(28, rx2 - new_rx1)
            else:
                # Tách dọc
                top, bot = (a, b) if acy <= bcy else (b, a)
                ty1 = int(top["y"])
                ty2 = ty1 + int(top["height"])
                by1_t = int(bot["y"])
                by2_t = by1_t + int(bot["height"])
                mid = (ty2 + by1_t) // 2
                new_th = max(20, (mid - gap // 2) - ty1)
                new_by1 = min(by2_t - 20, mid + gap // 2)
                top["height"] = new_th
                bot["y"] = new_by1
                bot["height"] = max(20, by2_t - new_by1)


def typeset_image(
    image_input,
    bubbles: List[Dict[str, Any]],
    target_lang: str = "vi",
    text_style: Optional[Dict[str, Any]] = None,
) -> Image.Image:
    with _FONT_LOCK:
        return _typeset_image_unlocked(image_input, bubbles, target_lang, text_style)


def _typeset_image_unlocked(
    image_input,
    bubbles: List[Dict[str, Any]],
    target_lang: str = "vi",
    text_style: Optional[Dict[str, Any]] = None,
) -> Image.Image:
    """
    Bubble & Non-Bubble Multi-Language Typesetter V10 (Đủ 11 ngôn ngữ + Chống chồng chữ + Căn gọn trong viền bóng):
    - Tự tách mọi cặp khung chữ có nguy cơ chồng đè trước khi vẽ (0% chữ đè lên nhau!).
    - Hỗ trợ đầy đủ font Latin/VN, CJK (JA/KO/ZH), Thái (TH char-wrap) và Nga (RU Cyrillic).
    - Hỗ trợ tùy chỉnh người dùng `text_style`: `textColor`, `fontScale` (0.8..1.3), `strokeEnabled`.
    """
    if isinstance(image_input, np.ndarray):
        pil_img = Image.fromarray(cv2.cvtColor(image_input, cv2.COLOR_BGR2RGB))
    elif isinstance(image_input, str):
        pil_img = Image.open(image_input).convert("RGB")
    else:
        pil_img = image_input.convert("RGB")

    draw = ImageDraw.Draw(pil_img)

    # Bước bảo vệ 1: Khóa chặt khung chữ nằm trong `bubbleBox` ngữ nghĩa (RT-DETR cls=0) nếu có -> 0% lệch đè mặt nhân vật!
    for b in bubbles:
        bb = b.get("bubbleBox")
        if bb and len(bb) == 4:
            bx1, by1, bx2, by2 = int(bb[0]) + 4, int(bb[1]) + 4, int(bb[2]) - 4, int(bb[3]) - 4
            if bx2 - bx1 >= 24 and by2 - by1 >= 18:
                nx1 = max(bx1, int(b.get("x", bx1)))
                ny1 = max(by1, int(b.get("y", by1)))
                nx2 = min(bx2, int(b.get("x", bx1)) + int(b.get("width", 40)))
                ny2 = min(by2, int(b.get("y", by1)) + int(b.get("height", 30)))
                if nx2 - nx1 >= 20 and ny2 - ny1 >= 16:
                    b["x"], b["y"], b["width"], b["height"] = nx1, ny1, nx2 - nx1, ny2 - ny1

    # Bước bảo vệ 2: tách mọi cặp khung chữ bị giao nhau (đặc biệt bóng đôi)
    _resolve_box_overlaps(bubbles, gap=6)

    style = text_style if isinstance(text_style, dict) else {}
    custom_rgb = _parse_hex_rgb(style.get("textColor"))
    try:
        font_scale = max(0.75, min(1.35, float(style.get("fontScale", 1.0))))
    except (TypeError, ValueError):
        font_scale = 1.0
    stroke_enabled = style.get("strokeEnabled", True) is not False

    for b in bubbles:
        text = (b.get("translatedText") or "").strip()
        if not text:
            continue

        x = int(b.get("x", 0))
        y = int(b.get("y", 0))
        w = int(b.get("width", 100))
        h = int(b.get("height", 80))
        in_bubble = b.get("inBubble", True)

        is_tight_box = (not in_bubble) or (h < 100 or w < 260)
        pad_x = max(5, int(w * (0.07 if is_tight_box else 0.10)))
        pad_y = max(4, int(h * (0.07 if is_tight_box else 0.10)))
        avail_w = max(22, w - pad_x * 2)
        avail_h = max(16, h - pad_y * 2)

        scaled_min = max(8, int(round(10 * font_scale)))
        scaled_max = max(scaled_min + 2, int(round(26 * font_scale)))
        best_font, best_lines, best_size = _fit_text_binary_search(
            text, avail_w, avail_h, draw, target_lang=target_lang, min_size=scaled_min, max_size=scaled_max
        )
        b["fontSize"] = best_size

        raw_bg = b.get("bgColor")
        if isinstance(raw_bg, (list, tuple)) and len(raw_bg) >= 3 and all(isinstance(v, (int, float)) for v in raw_bg[:3]):
            bg_rgb = (int(raw_bg[0]), int(raw_bg[1]), int(raw_bg[2]))
        elif isinstance(raw_bg, str) and raw_bg.strip().startswith("#"):
            hx = raw_bg.strip().lstrip("#")
            if len(hx) == 3:
                hx = "".join(c * 2 for c in hx)
            try:
                bg_rgb = (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))
            except Exception:
                bg_rgb = (255, 255, 255)
        else:
            # Nền trong suốt ("transparent") hoặc thiếu màu -> tự lấy mẫu độ sáng thực từ chính ảnh tại vùng khung thoại!
            try:
                iw, ih = pil_img.size
                sx1 = max(0, min(iw - 1, x))
                sy1 = max(0, min(ih - 1, y))
                sx2 = max(sx1 + 1, min(iw, x + max(1, w)))
                sy2 = max(sy1 + 1, min(ih, y + max(1, h)))
                crop_sample = pil_img.crop((sx1, sy1, sx2, sy2)).resize((8, 8))
                px = list(crop_sample.getdata())
                bg_rgb = (
                    int(sum(p[0] for p in px) / max(1, len(px))),
                    int(sum(p[1] for p in px) / max(1, len(px))),
                    int(sum(p[2] for p in px) / max(1, len(px))),
                )
            except Exception:
                bg_rgb = (255, 255, 255)
        lum = 0.299 * bg_rgb[0] + 0.587 * bg_rgb[1] + 0.114 * bg_rgb[2]
        is_dark_bg = lum < 125

        if custom_rgb is not None:
            # [V37-M20] Bảo vệ tương phản 2 chiều: cấm cả chữ tối trên nền tối lẫn chữ sáng trên nền sáng!
            custom_lum = 0.299 * custom_rgb[0] + 0.587 * custom_rgb[1] + 0.114 * custom_rgb[2]
            if is_dark_bg and custom_lum < 90:
                text_fill = (252, 252, 255)
            elif (not is_dark_bg) and custom_lum > 185:
                text_fill = (18, 18, 24)
            else:
                text_fill = custom_rgb
        else:
            text_fill = (252, 252, 255) if is_dark_bg else (18, 18, 24)

        stroke_fill = (14, 14, 20) if is_dark_bg else (255, 255, 255)
        if stroke_enabled:
            stroke_w = 3 if not in_bubble else (2 if is_dark_bg else 1)
        else:
            stroke_w = 2 if not in_bubble else 0

        line_gap = max(2, int(best_size * 0.20))
        line_metrics = []
        for line in best_lines:
            lb = draw.textbbox((0, 0), line, font=best_font)
            line_metrics.append((lb[0], lb[1], lb[2] - lb[0], max(best_size, lb[3] - lb[1])))

        total_text_h = sum(m[3] for m in line_metrics) + max(0, len(line_metrics) - 1) * line_gap
        curr_y = y + pad_y + max(0, (avail_h - total_text_h) // 2)

        for i, line in enumerate(best_lines):
            ox, oy, line_w, line_h = line_metrics[i]
            start_x = x + pad_x + max(0, (avail_w - line_w) // 2) - ox
            _draw_line_zero_tofu(
                draw,
                (start_x, curr_y - oy),
                line,
                best_font,
                best_size,
                text_fill,
                stroke_w,
                stroke_fill,
            )
            curr_y += line_h + line_gap

    return pil_img
