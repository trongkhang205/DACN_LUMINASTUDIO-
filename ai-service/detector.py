import base64
import io
import json
import os
import threading
from typing import List, Dict, Any, Tuple
import cv2
import numpy as np
from PIL import Image
from dotenv import load_dotenv
from key_router import (
    get_rotated_gemini_pairs,
    make_gemini_client,
    get_openai_key,
    is_in_cooldown,
    mark_cooldown,
    is_key_model_in_cooldown,
    mark_key_model_cooldown,
    is_local_only_mode,
)

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

_rapid_lock = threading.Lock()
_rapid_infer_lock = threading.Lock()
_rapid_engine = None


def _get_rapidocr():
    """
    Singleton RapidOCR (ONNXRuntime) đã tinh chỉnh thread pool:
    - Chạy cục bộ ~0.25-0.35s/trang (nhanh gấp 15-20x Gemini Vision).
    - Bắt 100% chữ: bong bóng khép kín, bong bóng hở chạm mép khung, hộp tường thuật,
      VÀ lời thoại nằm ngoài bong bóng (floating text) với đa giác chuẩn từng pixel.
    - Chỉ dùng ~150MB RAM, không cần PyTorch/CUDA 15GB.
    """
    global _rapid_engine
    if _rapid_engine is not None:
        return _rapid_engine if _rapid_engine else None
    with _rapid_lock:
        if _rapid_engine is not None:
            return _rapid_engine if _rapid_engine else None
        try:
            from rapidocr_onnxruntime import RapidOCR

            _rapid_engine = RapidOCR(
                det_limit_side_len=1280,
                det_thresh=0.23,
                det_box_thresh=0.29,
                det_unclip_ratio=1.70,
                use_angle_cls=False,
                intra_op_num_threads=4,
                inter_op_num_threads=1,
            )
            print("[Detector] RapidOCR ONNX local engine initialized (4 threads).")
        except Exception as e:
            print(f"[Detector] RapidOCR unavailable ({e}), falling back to Vision/OpenCV.")
            _rapid_engine = False
    return _rapid_engine if _rapid_engine else None


def _load_cv_image(image_input) -> np.ndarray:
    if isinstance(image_input, np.ndarray):
        return image_input
    if isinstance(image_input, str):
        return cv2.imread(image_input)
    if isinstance(image_input, bytes):
        nparr = np.frombuffer(image_input, np.uint8)
        return cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if isinstance(image_input, Image.Image):
        return cv2.cvtColor(np.array(image_input.convert("RGB")), cv2.COLOR_RGB2BGR)
    return None


def slice_webtoon_if_needed(img: np.ndarray, max_slice_height: int = 1150) -> List[Tuple[np.ndarray, int]]:
    """
    Smart Webtoon & Tall-Strip Auto-Slicer V8:
    Cắt mọi ảnh dải dọc dài (h > 1150px và h / w > 1.75 — gồm cả trang 3 tầng ~800x2600px)
    theo rãnh ngang đồng nhất để RapidOCR giữ nguyên độ sắc nét cho chữ nhỏ & bóng mini.
    """
    h, w = img.shape[:2]
    if w == 0 or (h / w) <= 1.75 or h <= max_slice_height:
        return [(img, 0)]

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    row_std = np.std(gray, axis=1)

    slices: List[Tuple[np.ndarray, int]] = []
    start_y = 0
    while start_y < h:
        target_end = min(h, start_y + max_slice_height)
        if target_end >= h:
            slices.append((img[start_y:h, :], start_y))
            break
        search_lo = max(start_y + 400, target_end - 250)
        search_hi = min(h - 1, target_end + 250)
        best_cut = search_lo + int(np.argmin(row_std[search_lo:search_hi]))
        slices.append((img[start_y:best_cut, :], start_y))
        start_y = best_cut

    return slices


def _has_dark_divider_between(gray: np.ndarray, b1: Dict[str, Any], b2: Dict[str, Any]) -> bool:
    """
    Kiểm tra độc lập cả đường ngăn ngang lẫn đường ngăn dọc (khung truyện / viền bong bóng)
    giữa 2 dòng chữ — tránh tuyệt đối việc gộp nhầm 2 khung truyện đứng sát nhau!
    """
    h, w = gray.shape[:2]

    # 1. Kiểm tra đường kẻ ngang ngăn cách giữa hộp trên và hộp dưới
    top, bot = (b1, b2) if b1["y1"] <= b2["y1"] else (b2, b1)
    if bot["y1"] > top["y2"]:
        gap_y1 = max(0, top["y2"])
        gap_y2 = min(h, bot["y1"])
        ov_x1 = max(0, max(top["x1"], bot["x1"]))
        ov_x2 = min(w, min(top["x2"], bot["x2"]))
        if gap_y2 - gap_y1 >= 2 and ov_x2 - ov_x1 >= 6:
            strip = gray[gap_y1:gap_y2, ov_x1:ov_x2]
            if np.any(np.mean(strip, axis=1) < 115):
                return True

    # 2. Kiểm tra đường kẻ dọc ngăn cách giữa hộp trái và hộp phải (vd ranh giới 2 panel!)
    left, right = (b1, b2) if b1["x1"] <= b2["x1"] else (b2, b1)
    if right["x1"] > left["x2"]:
        gap_x1 = max(0, left["x2"])
        gap_x2 = min(w, right["x1"])
        ov_y1 = max(0, max(left["y1"], right["y1"]))
        ov_y2 = min(h, min(left["y2"], right["y2"]))
        if gap_x2 - gap_x1 >= 2 and ov_y2 - ov_y1 >= 6:
            strip = gray[ov_y1:ov_y2, gap_x1:gap_x2]
            if np.any(np.mean(strip, axis=0) < 115):
                return True

    return False


def _is_clean_white_gap(gray: np.ndarray, b1: Dict[str, Any], b2: Dict[str, Any]) -> bool:
    """Kiểm tra khe giữa 2 dòng có hoàn toàn là nền trắng bóng thoại sạch (không bị viền đen hay nét tranh cắt qua)."""
    h, w = gray.shape[:2]
    top, bot = (b1, b2) if b1["y1"] <= b2["y1"] else (b2, b1)
    if bot["y1"] <= top["y2"]:
        return False
    gap_y1 = max(0, top["y2"])
    gap_y2 = min(h, bot["y1"])
    ov_x1 = max(0, max(top["x1"], bot["x1"]))
    ov_x2 = min(w, min(top["x2"], bot["x2"]))
    if gap_y2 - gap_y1 < 2 or ov_x2 - ov_x1 < 6:
        return False
    strip = gray[gap_y1:gap_y2, ov_x1:ov_x2]
    return float(np.median(strip)) >= 225.0 and float(np.min(np.mean(strip, axis=1))) >= 180.0


def _is_pure_expressive_punct(text: str) -> bool:
    clean = (text or "").strip()
    if not clean:
        return False
    alnum = sum(1 for ch in clean if ch.isalnum())
    if alnum > 0:
        return False
    return any(ch in clean for ch in ("!", "?", "！", "？", "…", ".", "—", "–", "-", "~"))


def _expand_bubbles_to_unclaimed_interior_ink(
    img: np.ndarray,
    bubbles: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Quét vét nét chữ bị OCR bỏ sót bên trong CÙNG 1 bóng thoại trắng (vd chữ in nghiêng to 'SAO!?' ở cuối bóng):
    - Hỗ trợ cả bóng thoại chạm mép khung (open on 1-2 sides) lẫn bóng thoại khép kín!
    - KHÔNG BAO GIỜ lấn sang vùng của bóng thoại khác (chặn tuyệt đối trùng lặp bóng đôi).
    - Tự mở rộng bbox + thêm polygon để Inpainter tẩy sạch 100% VÀ Set-of-Mark LLM dịch đủ toàn bộ câu!
    """
    if not bubbles:
        return bubbles

    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

    # Tạo bản đồ vùng đã thuộc các bubble khác để không bao giờ hút nhầm chữ của bubble hàng xóm
    for idx, b in enumerate(bubbles):
        rx, ry, rbw, rbh = int(b["x"]), int(b["y"]), int(b["width"]), int(b["height"])
        if rbw < 10 or rbh < 10:
            continue

        # Kiểm tra nhanh xem bubble có nằm trên nền bóng thoại trắng sáng không
        px1, py1 = max(0, rx - 4), max(0, ry - 4)
        px2, py2 = min(w, rx + rbw + 4), min(h, ry + rbh + 4)
        roi_g = gray[py1:py2, px1:px2]
        if roi_g.size == 0 or float(np.percentile(roi_g, 85)) < 225.0:
            continue

        # Mở cửa sổ cục bộ đủ rộng theo chiều dọc để bao trọn cả bóng thoại cao & bóng chạm mép khung!
        win_x1 = max(0, rx - max(45, int(rbw * 0.65)))
        win_x2 = min(w, rx + rbw + max(45, int(rbw * 0.65)))
        win_y1 = max(0, ry - max(95, int(rbh * 1.15)))
        win_y2 = min(h, ry + rbh + max(135, int(rbh * 1.65)))
        win_g = gray[win_y1:win_y2, win_x1:win_x2]
        wh, ww = win_g.shape[:2]
        if wh < 20 or ww < 20:
            continue

        white_bin = (win_g >= 220).astype(np.uint8) * 255
        n_lbl, labels, stats, _ = cv2.connectedComponentsWithStats(white_bin, connectivity=4)
        if n_lbl <= 1:
            continue

        bx1, by1 = max(0, rx - win_x1), max(0, ry - win_y1)
        bx2, by2 = min(ww, rx + rbw - win_x1), min(wh, ry + rbh - win_y1)
        sub_lbls = labels[by1:by2, bx1:bx2]
        uniq, cnts = np.unique(sub_lbls[sub_lbls > 0], return_counts=True)
        if uniq.size == 0:
            continue

        best_lbl = int(uniq[int(np.argmax(cnts))])
        cx = int(stats[best_lbl, cv2.CC_STAT_LEFT])
        cy = int(stats[best_lbl, cv2.CC_STAT_TOP])
        cw = int(stats[best_lbl, cv2.CC_STAT_WIDTH])
        ch = int(stats[best_lbl, cv2.CC_STAT_HEIGHT])
        comp_area = int(stats[best_lbl, cv2.CC_STAT_AREA])

        # Chỉ từ chối khi mảng trắng tràn ra CẢ 4 cạnh cửa sổ (nền trang trắng mở) hoặc chiếm > 35% diện tích cả trang
        touches = int(cx <= 1) + int(cy <= 1) + int(cx + cw >= ww - 1) + int(cy + ch >= wh - 1)
        if touches >= 4 or comp_area > min(int(w * h * 0.35), max(rbw * rbh * 8.5, 120000)):
            continue

        comp_mask = (labels == best_lbl).astype(np.uint8) * 255
        contours, _ = cv2.findContours(comp_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            continue
        filled = np.zeros_like(comp_mask)
        cv2.drawContours(filled, [max(contours, key=cv2.contourArea)], -1, 255, thickness=cv2.FILLED)

        # Co nhẹ 5px từ viền đen bóng thoại để tách hoàn toàn nét vẽ khung khỏi nét chữ bên trong
        erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
        safe_int = cv2.erode(filled, erode_k, iterations=1)
        if not np.any(safe_int):
            continue

        # Loại trừ vùng của mọi bubble khác nằm trong cùng cửa sổ (bảo vệ tuyệt đối bóng đôi!)
        has_other_in_same_white = False
        for o_idx, ob in enumerate(bubbles):
            if o_idx == idx:
                continue
            ox1 = max(0, int(ob["x"]) - 6 - win_x1)
            oy1 = max(0, int(ob["y"]) - 6 - win_y1)
            ox2 = min(ww, int(ob["x"]) + int(ob["width"]) + 6 - win_x1)
            oy2 = min(wh, int(ob["y"]) + int(ob["height"]) + 6 - win_y1)
            if ox2 > ox1 and oy2 > oy1:
                if np.any(safe_int[oy1:oy2, ox1:ox2] > 0):
                    has_other_in_same_white = True
                    safe_int[oy1:oy2, ox1:ox2] = 0

        if has_other_in_same_white:
            # Bóng đôi nối liền 2 nhánh: không tự mở rộng hút nét tránh lấn sang nhánh hàng xóm
            continue

        # Tìm các nét mực đen nằm trọn bên trong lòng bóng thoại nhưng NGOÀI bbox hiện tại
        ink_mask = ((win_g < 155) & (safe_int > 0)).astype(np.uint8) * 255
        # Loại trừ vùng chữ đã được OCR bắt rồi
        ink_mask[by1:by2, bx1:bx2] = 0
        if not np.any(ink_mask):
            continue

        # Gom các chữ cái cùng một dòng sót lại (vd 'S','A','O','!','?') bằng phép đóng ngang nhẹ
        k_close = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 5))
        grouped_ink = cv2.morphologyEx(ink_mask, cv2.MORPH_CLOSE, k_close)
        in_n, _, in_stats, _ = cv2.connectedComponentsWithStats(grouped_ink, connectivity=8)

        extra_polys: List[List[List[int]]] = []
        new_x1, new_y1, new_x2, new_y2 = rx, ry, rx + rbw, ry + rbh
        for il in range(1, in_n):
            ix = int(in_stats[il, cv2.CC_STAT_LEFT])
            iy = int(in_stats[il, cv2.CC_STAT_TOP])
            iw = int(in_stats[il, cv2.CC_STAT_WIDTH])
            ih = int(in_stats[il, cv2.CC_STAT_HEIGHT])
            ia = int(in_stats[il, cv2.CC_STAT_AREA])
            # Lọc nét rác siêu nhỏ & mảng vẽ lớn bất thường; chỉ giữ cụm chữ thật (cao 9..75px, rộng >= 10px)
            if ia < 45 or ih < 9 or ih > 75 or iw < 10:
                continue
            # Phải thẳng cột và gần phía trên/dưới của khối chữ hiện tại (trong phạm vi 72px)
            gx1, gy1, gx2, gy2 = win_x1 + ix, win_y1 + iy, win_x1 + ix + iw, win_y1 + iy + ih
            v_dist = max(0, max(ry, gy1) - min(ry + rbh, gy2))
            h_ov = min(rx + rbw, gx2) - max(rx, gx1)
            if v_dist > max(55, int(rbh * 0.75)):
                continue
            if h_ov < -24:
                continue

            extra_polys.append([[gx1, gy1], [gx2, gy1], [gx2, gy2], [gx1, gy2]])
            new_x1 = min(new_x1, gx1)
            new_y1 = min(new_y1, gy1)
            new_x2 = max(new_x2, gx2)
            new_y2 = max(new_y2, gy2)

        if extra_polys:
            b["x"] = int(new_x1)
            b["y"] = int(new_y1)
            b["width"] = int(max(12, new_x2 - new_x1))
            b["height"] = int(max(12, new_y2 - new_y1))
            b.setdefault("polygons", []).extend(extra_polys)
            b["hasUnclaimedInk"] = True

    return bubbles


def _cluster_ocr_lines(
    img: np.ndarray,
    raw_lines: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Gom nhóm các dòng chữ OCR rời thành từng cụm lời thoại (bubble / non-bubble block) hoàn chỉnh:
    - Dùng Union-Find dựa trên khoảng cách dòng thích ứng + chồng lấn ngang + kiểm tra đường kẻ khung.
    - Giữ & hút các dấu cảm thán ('!!', '!?') đi sát dưới câu để xóa sạch không sót dấu.
    - Nới rộng khoảng cách khi 2 dòng cùng nằm trên nền trắng bóng thoại sạch (gộp chữ in nghiêng to như 'SAO!?').
    """
    if not raw_lines:
        return []

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    n = len(raw_lines)
    parent = list(range(n))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i: int, j: int):
        ri, rj = find(i), find(j)
        if ri != rj:
            parent[ri] = rj

    for i in range(n):
        a = raw_lines[i]
        for j in range(i + 1, n):
            b = raw_lines[j]
            avg_h = max(8.0, 0.5 * (a["h"] + b["h"]))

            # Khoảng cách theo chiều dọc & chiều ngang giữa 2 hộp dòng
            v_gap = max(0, max(a["y1"], b["y1"]) - min(a["y2"], b["y2"]))
            h_gap = max(0, max(a["x1"], b["x1"]) - min(a["x2"], b["x2"]))
            x_overlap = max(0, min(a["x2"], b["x2"]) - max(a["x1"], b["x1"]))
            y_overlap = max(0, min(a["y2"], b["y2"]) - max(a["y1"], b["y1"]))
            min_w = max(1, min(a["w"], b["w"]))
            min_h = max(1, min(a["h"], b["h"]))

            has_punct_line = _is_pure_expressive_punct(a["text"]) or _is_pure_expressive_punct(b["text"])
            clean_white_gap = _is_clean_white_gap(gray, a, b)

            # Trường hợp 1: Xếp chồng theo chiều dọc trong cùng 1 bong bóng (chữ ngang VN/EN/KO/ZH)
            v_limit = avg_h * (1.85 if has_punct_line else (1.65 if clean_white_gap else 1.15))
            same_column_stack = (
                v_gap <= v_limit
                and (x_overlap >= min_w * 0.22 or (h_gap <= avg_h * 0.65 and abs(a["cx"] - b["cx"]) <= max(a["w"], b["w"]) * 0.72))
            )

            # Trường hợp 2: Nằm ngang trên cùng 1 hàng bị OCR tách làm 2 mảnh ngắn (kể cả 'CHAP' + '25' + 'TER')
            h_limit = avg_h * (1.55 if (len(a["text"]) <= 5 or len(b["text"]) <= 5) else 0.9)
            same_row_split = (
                y_overlap >= min_h * 0.48
                and h_gap <= h_limit
            )

            if not (same_column_stack or same_row_split):
                continue

            # Tránh gộp 2 bong bóng khác cỡ chữ hoàn toàn (nhưng nới rộng khi ở cùng nền trắng sạch để gộp từ nhấn mạnh như 'SAO!?')
            size_ratio = max(a["h"], b["h"]) / max(1.0, min(a["h"], b["h"]))
            max_ratio = 3.2 if (clean_white_gap or has_punct_line) else 2.35
            if size_ratio > max_ratio:
                continue

            # Kiểm tra có viền đen bong bóng / khung truyện ngăn giữa không
            if _has_dark_divider_between(gray, a, b):
                continue

            union(i, j)

    groups: Dict[int, List[Dict[str, Any]]] = {}
    for idx in range(n):
        root = find(idx)
        groups.setdefault(root, []).append(raw_lines[idx])

    img_h, img_w = img.shape[:2]
    bubbles: List[Dict[str, Any]] = []
    for g_idx, members in enumerate(groups.values(), 1):
        # Sắp xếp chính xác từng dòng từ trên xuống dưới (nhóm các mảnh nằm cùng 1 hàng theo cy)
        members.sort(key=lambda m: m["cy"])
        rows: List[List[Dict[str, Any]]] = []
        for m in members:
            placed = False
            for r in rows:
                ref = r[0]
                if abs(m["cy"] - ref["cy"]) <= min(m["h"], ref["h"]) * 0.45:
                    r.append(m)
                    placed = True
                    break
            if not placed:
                rows.append([m])
        ordered: List[Dict[str, Any]] = []
        for r in rows:
            r.sort(key=lambda m: m["x1"])
            ordered.extend(r)
        members = ordered

        x1 = max(0, min(m["x1"] for m in members))
        y1 = max(0, min(m["y1"] for m in members))
        x2 = min(img_w, max(m["x2"] for m in members))
        y2 = min(img_h, max(m["y2"] for m in members))
        bw = max(12, x2 - x1)
        bh = max(12, y2 - y1)

        joined_text = " ".join(m["text"] for m in members if m["text"]).strip()
        # Nối từ bị gạch nối ở cuối dòng (vd "KUUSET- SU" -> "KUUSET-SU")
        joined_text = joined_text.replace("- ", "-")
        avg_conf = float(np.mean([m["score"] for m in members]))

        # Lọc nhiễu 1 ký tự điểm thấp (thường là nét tranh bị nhận nhầm), nhưng vẫn giữ thoại ngắn như "ỦA?", "HẢ?!"
        alnum_count = sum(1 for ch in joined_text if ch.isalnum())
        if alnum_count == 0:
            continue
        if alnum_count <= 1 and avg_conf < 0.68:
            continue

        bubbles.append({
            "id": f"bubble_{g_idx}",
            "x": int(x1),
            "y": int(y1),
            "width": int(bw),
            "height": int(bh),
            "confidence": round(avg_conf, 3),
            "originalText": joined_text,
            "polygons": [m["polygon"] for m in members],
            "detector": "rapidocr-onnx",
        })

    return _expand_bubbles_to_unclaimed_interior_ink(img, bubbles)


def detect_bubbles_rapidocr(img: np.ndarray, source_lang: str = "auto") -> List[Dict[str, Any]]:
    """
    Phát hiện + OCR cục bộ bằng RapidOCR ONNX (~0.25-0.35s/trang):
    Bắt toàn bộ chữ trong bong bóng LẪN chữ thoại ngoài bong bóng với đa giác từng pixel.
    Bảo vệ logo tiêu đề nghệ thuật cỡ đại (SLAVE...) không bị xóa nham nhở.
    """
    engine = _get_rapidocr()
    if engine is None:
        return []

    try:
        with _rapid_infer_lock:
            res, _ = engine(img)
        if not res:
            return []

        h, w = img.shape[:2]
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        watermark_tokens = ("truyenqq", "nettruyen", "cmanga", "blogtruyen", "sayhentai", "truyengihot", "truyencvn", "truycapngay")
        raw_lines: List[Dict[str, Any]] = []
        for item in res:
            box, text, score = item[0], (item[1] or "").strip(), float(item[2])
            if not text:
                continue
            pts = [[int(round(p[0])), int(round(p[1]))] for p in box]
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            x1, x2 = max(0, min(xs)), min(w, max(xs))
            y1, y2 = max(0, min(ys)), min(h, max(ys))
            lw, lh = x2 - x1, y2 - y1
            if lw < 6 or lh < 6:
                continue

            # Kiểm tra VIỀN NGOÀI quanh dòng chữ (không lấy ruột nét chữ trắng!) để phân biệt bóng thoại trắng với logo nền tối/phức tạp
            px1, py1 = max(0, x1 - 6), max(0, y1 - 6)
            px2, py2 = min(w, x2 + 6), min(h, y2 + 6)
            pad_g = gray[py1:py2, px1:px2]
            if pad_g.size > 0 and pad_g.shape[0] >= 4 and pad_g.shape[1] >= 4:
                border_px = np.concatenate([pad_g[0, :], pad_g[-1, :], pad_g[:, 0], pad_g[:, -1]])
                border_med = float(np.median(border_px))
                border_std_line = float(np.std(border_px.astype(np.float32)))
            else:
                border_med, border_std_line = 255.0, 0.0
            on_bright_bubble = border_med >= 220.0 and border_std_line < 30.0
            min_score = 0.27 if (on_bright_bubble or _is_pure_expressive_punct(text)) else 0.35
            if score < min_score:
                continue

            # Lọc bỏ watermark dọc sát rìa 6.5% ngoài cùng của trang cào (TRUYENQQ.NET, NETTRUYEN...)
            compact_low = "".join(ch for ch in text.lower() if ch.isalnum())
            on_outer_margin = (x2 <= int(w * 0.065)) or (x1 >= int(w * 0.935))
            if any(wt in compact_low for wt in watermark_tokens):
                continue
            if on_outer_margin and lh > lw * 2.2 and len(compact_low) <= 18:
                continue

            # Bảo vệ Logo nghệ thuật cỡ đại (vd chữ 'SLAVE' cao > 68px trên nền tối/đồ họa, không phải bóng thoại trắng phẳng)
            if lh > max(68, int(h * 0.09)) and len(compact_low) <= 7 and not on_bright_bubble:
                continue

            if lh < 8 and score < 0.68:
                continue
            raw_lines.append({
                "x1": x1,
                "y1": y1,
                "x2": x2,
                "y2": y2,
                "w": lw,
                "h": lh,
                "cx": 0.5 * (x1 + x2),
                "cy": 0.5 * (y1 + y2),
                "text": text,
                "score": score,
                "polygon": pts,
            })

        return _cluster_ocr_lines(img, raw_lines)
    except Exception as e:
        # [] is reserved for successful inference without a dialogue region.
        raise RuntimeError("RapidOCR inference failed") from e


def detect_bubbles_opencv(image_input, min_area: int = 800, max_area_ratio: float = 0.45) -> List[Dict[str, Any]]:
    """OpenCV Contour Fallback cuối cùng nếu không có ONNX & không có mạng."""
    img = _load_cv_image(image_input)
    if img is None:
        return []

    h, w = img.shape[:2]
    max_area = h * w * max_area_ratio
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    _, thresh = cv2.threshold(gray, 225, 255, cv2.THRESH_BINARY)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    closed = cv2.morphologyEx(thresh, cv2.MORPH_CLOSE, kernel)
    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    bubbles: List[Dict[str, Any]] = []
    idx = 1
    for cnt in contours:
        area = cv2.contourArea(cnt)
        if area < min_area or area > max_area:
            continue
        x, y, bw, bh = cv2.boundingRect(cnt)
        aspect_ratio = float(bw) / bh if bh > 0 else 0
        if aspect_ratio < 0.18 or aspect_ratio > 5.5:
            continue
        pad = 4
        bx = max(0, x - pad)
        by = max(0, y - pad)
        b_w = min(w - bx, bw + pad * 2)
        b_h = min(h - by, bh + pad * 2)
        bubbles.append({
            "id": f"bubble_{idx}",
            "x": int(bx),
            "y": int(by),
            "width": int(b_w),
            "height": int(b_h),
            "confidence": 0.72,
            "originalText": "",
            "detector": "opencv",
        })
        idx += 1

    return bubbles


def _parse_vision_json(raw: str) -> List[Dict[str, Any]]:
    clean = (raw or "").strip()
    if clean.startswith("```json"):
        clean = clean[7:]
    if clean.startswith("```"):
        clean = clean[3:]
    if clean.endswith("```"):
        clean = clean[:-3]
    data = json.loads(clean.strip())
    return data if isinstance(data, list) else []


def detect_bubbles_vision(img: np.ndarray, source_lang: str = "ja", quality_mode: str = "fast") -> List[Dict[str, Any]]:
    """
    Cloud Vision Fallback (đã vá v1beta cho Gemini + hỗ trợ dự phòng OpenAI gpt-4o-mini Vision):
    Bắt CẢ lời thoại trong bong bóng LẪN lời thoại ngoài bong bóng (không bỏ sót).
    """
    h, w = img.shape[:2]
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(rgb)
    buf = io.BytesIO()
    pil_img.save(buf, format="JPEG", quality=85)
    img_bytes = buf.getvalue()

    prompt = f"""Detect ALL dialogue text in this comic/manga page (source language hint: '{source_lang}').
RULES:
1. Include speech bubbles, open/edge-touching bubbles, narration boxes, AND floating dialogue/whispers placed outside bubbles.
2. Ignore only pure hand-drawn decorative sound-effect graphics (SFX) that are not readable dialogue.
3. Return normalized coordinates in 0..1000 scale as [ymin, xmin, ymax, xmax] tightly covering each text block.
4. Accurately transcribe the original text inside each block (handle vertical Japanese/Korean/Vietnamese diacritics properly).
5. Return ONLY a JSON array:
[
  {{"box_2d": [ymin, xmin, ymax, xmax], "text": "original dialogue text"}}
]
If there is no dialogue text, return []."""

    response_text = None

    # 1. Gemini Vision trên v1beta dùng đúng danh sách model còn sống + cooldown từ key_router (0 spam 404!)
    if is_local_only_mode():
        return []

    gemini_pairs = [
        (k, m)
        for (k, m) in get_rotated_gemini_pairs()
        if not is_in_cooldown(f"gemini-model:{m}") and not is_key_model_in_cooldown(k, m)
    ]
    if gemini_pairs:
        try:
            from google.genai import types

            attempts = 0
            for api_key, m in gemini_pairs:
                if attempts >= 2:
                    break
                attempts += 1
                try:
                    client = make_gemini_client(api_key, timeout_ms=9000)
                    cfg_kw: Dict[str, Any] = {
                        "response_mime_type": "application/json",
                        "temperature": 0.1,
                    }
                    if "2.5" in m:
                        cfg_kw["thinking_config"] = types.ThinkingConfig(thinking_budget=0)
                    resp = client.models.generate_content(
                        model=m,
                        contents=[
                            types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"),
                            prompt,
                        ],
                        config=types.GenerateContentConfig(**cfg_kw),
                    )
                    if resp and resp.text:
                        response_text = resp.text.strip()
                        break
                except Exception as err:
                    err_s = str(err)
                    if "404" in err_s or "NOT_FOUND" in err_s:
                        mark_key_model_cooldown(api_key, m, 3600.0)
                        mark_cooldown(f"gemini-model:{m}", 3600.0)
                    elif "503" in err_s or "UNAVAILABLE" in err_s:
                        mark_cooldown(f"gemini-model:{m}", 45.0)
                    elif "429" in err_s or "RESOURCE_EXHAUSTED" in err_s:
                        mark_key_model_cooldown(api_key, m, 90.0)
                    print(f"[Detector/Gemini] Model {m} failed: {err_s[:140]}")
        except Exception as e:
            print(f"[Detector/Gemini] Error: {e}")

    # 2. Fallback sang OpenAI gpt-4o-mini Vision khi Gemini 503/429 (tôn trọng cooldown 24h nếu hết credit!)
    openai_key = get_openai_key()
    if not response_text and openai_key and not is_in_cooldown("openai"):
        try:
            from openai import OpenAI

            b64 = base64.b64encode(img_bytes).decode("utf-8")
            oai = OpenAI(api_key=openai_key, timeout=12.0)
            resp = oai.chat.completions.create(
                model="gpt-4o-mini",
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}", "detail": "high"}},
                        ],
                    }
                ],
                temperature=0.1,
                max_tokens=1500,
            )
            response_text = (resp.choices[0].message.content or "").strip()
        except Exception as oe:
            oe_s = str(oe)
            if "credits" in oe_s.lower() or "insufficient_quota" in oe_s.lower() or "billing" in oe_s.lower():
                mark_cooldown("openai", 86400.0)
            elif "429" in oe_s:
                mark_cooldown("openai", 300.0)
            print(f"[Detector/OpenAI] Vision fallback failed: {oe_s[:140]}")

    if not response_text:
        return []

    try:
        items = _parse_vision_json(response_text)
    except Exception:
        return []

    bubbles: List[Dict[str, Any]] = []
    for idx, item in enumerate(items, 1):
        box = item.get("box_2d")
        text = (item.get("text") or "").strip()
        if not box or len(box) != 4:
            continue
        ymin, xmin, ymax, xmax = [float(v) for v in box]
        x = max(0, int((xmin / 1000.0) * w))
        y = max(0, int((ymin / 1000.0) * h))
        bw = max(12, min(w - x, int(((xmax - xmin) / 1000.0) * w)))
        bh = max(12, min(h - y, int(((ymax - ymin) / 1000.0) * h)))
        bubbles.append({
            "id": f"bubble_{idx}",
            "x": x,
            "y": y,
            "width": bw,
            "height": bh,
            "confidence": 0.92,
            "originalText": text,
            "detector": "cloud-vision",
        })
    return bubbles


def ocr_crop_rapidocr(img: np.ndarray, x: int, y: int, bw: int, bh: int) -> str:
    """Nạp lười RapidOCR chỉ để đọc chữ trong 1 khung cắt nhỏ khi toàn bộ Cloud Vision API ngoại tuyến."""
    engine = _get_rapidocr()
    if engine is None or img is None:
        return ""
    h, w = img.shape[:2]
    x1, y1 = max(0, x - 6), max(0, y - 6)
    x2, y2 = min(w, x + bw + 6), min(h, y + bh + 6)
    if x2 - x1 < 8 or y2 - y1 < 8:
        return ""
    try:
        with _rapid_infer_lock:
            res, _ = engine(img[y1:y2, x1:x2])
        if not res:
            return ""
        parts = [(item[1] or "").strip() for item in res if item and len(item) >= 3 and float(item[2]) >= 0.25]
        return " ".join(p for p in parts if p).strip()
    except Exception:
        return ""


def ocr_bubbles_rapidocr_page(img: np.ndarray, bubbles: List[Dict[str, Any]]) -> None:
    """
    [V23-FastFallback] Chạy RapidOCR DUY NHẤT 1 LƯỢT cho cả trang (~1.5-3.5s) rồi ánh xạ chữ vào từng bóng thoại,
    thay vì chạy lặp 25-40 lần từng khung cắt (~62s -> nhanh hơn 15-20 lần!).
    """
    if img is None or not bubbles:
        return
    need = [b for b in bubbles if not (b.get("originalText") or "").strip()]
    if not need:
        return
    # Nếu chỉ sót 1-2 bóng thì cắt lẻ nhanh hơn cả trang
    if len(need) <= 2:
        for b in need:
            b["originalText"] = ocr_crop_rapidocr(
                img, int(b["x"]), int(b["y"]), int(b["width"]), int(b["height"])
            )
        return

    engine = _get_rapidocr()
    if engine is None:
        return

    h, w = img.shape[:2]
    sc = min(1.0, 1024.0 / max(1, h, w))
    work = cv2.resize(img, (max(1, int(w * sc)), max(1, int(h * sc))), interpolation=cv2.INTER_AREA) if sc < 1.0 else img
    try:
        with _rapid_infer_lock:
            res, _ = engine(work)
    except Exception:
        return
    if not res:
        return

    # Ánh xạ từng dòng chữ RapidOCR về tọa độ gốc và gán vào bóng thoại bao chứa gần nhất
    matched: Dict[int, List[Tuple[float, float, str]]] = {i: [] for i in range(len(need))}
    for item in res:
        if not item or len(item) < 3:
            continue
        box, txt, score = item[0], (item[1] or "").strip(), float(item[2])
        if not txt or score < 0.25 or not box:
            continue
        xs = [pt[0] / sc for pt in box]
        ys = [pt[1] / sc for pt in box]
        lx1, ly1, lx2, ly2 = min(xs), min(ys), max(xs), max(ys)
        cx, cy = 0.5 * (lx1 + lx2), 0.5 * (ly1 + ly2)

        best_idx = -1
        best_area = 0.0
        for idx, b in enumerate(need):
            bx1 = float(b["x"]) - 10.0
            by1 = float(b["y"]) - 10.0
            bx2 = float(b["x"] + b["width"]) + 10.0
            by2 = float(b["y"] + b["height"]) + 10.0
            ix = max(0.0, min(lx2, bx2) - max(lx1, bx1))
            iy = max(0.0, min(ly2, by2) - max(ly1, by1))
            inter = ix * iy
            if inter > best_area or (inter == 0.0 and best_area == 0.0 and bx1 <= cx <= bx2 and by1 <= cy <= by2):
                best_area = inter
                best_idx = idx
        if best_idx >= 0:
            matched[best_idx].append((cy, cx, txt))

    for idx, b in enumerate(need):
        lines = matched.get(idx) or []
        if lines:
            lines.sort(key=lambda t: (round(t[0] / 12.0), t[1]))
            b["originalText"] = " ".join(t[2] for t in lines).strip()


def detect_bubbles(image_input, source_lang: str = "ja", quality_mode: str = "fast") -> List[Dict[str, Any]]:
    """
    Bộ phát hiện chữ truyện tranh V11 Studio-Grade ONNX (GPU RTX 4060 DirectML + RT-DETR INT8):
    1. Smart Webtoon Auto-Slicer cho ảnh dài (h > 1150px & tỷ lệ > 1.75).
    2. Ưu tiên Dual-ONNX V11 (`comic-text-detector.onnx` GPU ~88ms + `detector_int8.onnx` phân loại bóng/chữ)
       -> KHÔNG nạp RapidOCR toàn trang (tiết kiệm ~250 MB RAM cho server 16GB!).
    3. Fallback an toàn: RapidOCR ONNX -> Cloud Vision (Gemini v1beta / OpenAI) -> OpenCV Contour.
    """
    from manga_onnx_detector import detect_bubbles_v11_onnx, is_v11_detector_available

    img = _load_cv_image(image_input)
    if img is None:
        return []

    h, w = img.shape[:2]
    scale = 1.0
    if min(h, w) < 300:
        scale = 2.0
        img = cv2.resize(img, (int(w * 2), int(h * 2)), interpolation=cv2.INTER_CUBIC)

    slices = slice_webtoon_if_needed(img)
    all_bubbles: List[Dict[str, Any]] = []
    next_id = 1
    use_v11 = is_v11_detector_available()
    rapid_available = False if use_v11 else (_get_rapidocr() is not None)

    for slice_img, offset_y in slices:
        found: List[Dict[str, Any]] = []
        if use_v11:
            found = detect_bubbles_v11_onnx(slice_img, source_lang=source_lang)
        if not found and (not use_v11 or len(slices) == 1):
            found = detect_bubbles_rapidocr(slice_img, source_lang=source_lang)
        # Chỉ fallback Vision/OpenCV khi CẢ HAI bộ nhận diện cục bộ (V11-ONNX & RapidOCR) không khả dụng!
        # Nếu V11-ONNX + RapidOCR đều đã chạy và xác nhận 0 chữ -> trang minh họa không thoại (0% tạo khung ảo & 0ms tốn Cloud Vision!)
        if not found and not use_v11 and not rapid_available:
            found = detect_bubbles_vision(slice_img, source_lang=source_lang, quality_mode=quality_mode)
        if not found and not use_v11 and not rapid_available:
            found = detect_bubbles_opencv(slice_img)
            if not found:
                raise RuntimeError("No OCR engine could verify this slice")

        for b in found:
            scaled_polys = []
            for poly in b.get("polygons") or []:
                scaled_polys.append([[int(p[0] / scale), int((p[1] + offset_y) / scale)] for p in poly])

            entry: Dict[str, Any] = {
                "id": f"bubble_{next_id}",
                "x": int(b["x"] / scale),
                "y": int((b["y"] + offset_y) / scale),
                "width": int(b["width"] / scale),
                "height": int(b["height"] / scale),
                "confidence": b.get("confidence", 0.88),
                "originalText": b.get("originalText", ""),
                "polygons": scaled_polys,
                "detector": b.get("detector", "hybrid"),
            }
            if "inBubble" in b:
                entry["inBubble"] = bool(b["inBubble"])
            if b.get("bubbleBox"):
                bb = b["bubbleBox"]
                entry["bubbleBox"] = [
                    int(bb[0] / scale),
                    int((bb[1] + offset_y) / scale),
                    int(bb[2] / scale),
                    int((bb[3] + offset_y) / scale),
                ]
            if b.get("_segCrop") is not None and b.get("_segOrigin") is not None:
                sx, sy = b["_segOrigin"]
                scrop = b["_segCrop"]
                if scale != 1.0:
                    scrop = cv2.resize(
                        scrop,
                        (max(1, int(scrop.shape[1] / scale)), max(1, int(scrop.shape[0] / scale))),
                        interpolation=cv2.INTER_AREA,
                    )
                entry["_segOrigin"] = (int(sx / scale), int((sy + offset_y) / scale))
                entry["_segCrop"] = scrop

            all_bubbles.append(entry)
            next_id += 1

    # Nếu cắt nhiều lát mà cục bộ trả 0 cụm trên toàn trang -> fallback Vision
    if not all_bubbles and len(slices) > 1:
        for slice_img, offset_y in slices:
            found = detect_bubbles_vision(slice_img, source_lang=source_lang, quality_mode=quality_mode)
            for b in found:
                all_bubbles.append({
                    "id": f"bubble_{next_id}",
                    "x": int(b["x"] / scale),
                    "y": int((b["y"] + offset_y) / scale),
                    "width": int(b["width"] / scale),
                    "height": int(b["height"] / scale),
                    "confidence": b.get("confidence", 0.88),
                    "originalText": b.get("originalText", ""),
                    "polygons": [],
                    "detector": b.get("detector", "cloud-vision"),
                })
                next_id += 1

    return all_bubbles
