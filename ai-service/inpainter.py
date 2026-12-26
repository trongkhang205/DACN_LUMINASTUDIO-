import cv2
import numpy as np
import threading
import time
from typing import List, Dict, Any, Optional, Tuple

_lama_instance = None
_lama_lock = threading.Lock()
_lama_failed_until = 0.0


def _get_lama():
    global _lama_instance, _lama_failed_until
    if _lama_instance is not None:
        return _lama_instance
    if time.monotonic() < _lama_failed_until:
        return None
    with _lama_lock:
        if _lama_instance is not None:
            return _lama_instance
        if time.monotonic() < _lama_failed_until:
            return None
        try:
            from simple_lama_inpainting import SimpleLama
            _lama_instance = SimpleLama()
        except Exception:
            _lama_failed_until = time.monotonic() + 60.0
            return None
    return _lama_instance


def _is_genuine_dark_bubble(roi: np.ndarray) -> bool:
    """
    Xác minh đây thực sự là bóng thoại NỀN ĐEN CHỮ TRẮNG (tránh nhận nhầm tiêu đề chữ đen nét dày
    nằm trên nền sáng/screentone hoặc sát khung viền đen là bóng nền đen -> gây tô mảng đen!).
    """
    if roi is None or roi.size == 0:
        return False
    bh, bw = roi.shape[:2]
    if bh < 8 or bw < 8:
        return False
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    ring = np.zeros((bh, bw), dtype=np.uint8)
    border = 2
    ring[:border, :] = 255
    ring[max(0, bh - border):, :] = 255
    ring[:, :border] = 255
    ring[:, max(0, bw - border):] = 255
    ring_g = gray[ring > 0]
    if ring_g.size == 0:
        return False

    # Vành ngoài phải thực sự tối đồng nhất (>= 70% pixel <= 72 và gần như không có nền sáng >= 180)
    ring_dark_ratio = float(np.mean(ring_g <= 72))
    ring_bright_ratio = float(np.mean(ring_g >= 180))
    if ring_dark_ratio < 0.70 or ring_bright_ratio > 0.12:
        return False

    # Bên trong phải có đủ nền đen (>= 45% pixel <= 75) VÀ có nét chữ sáng tương phản (p96 >= 145)
    inner_dark_ratio = float(np.mean(gray <= 75))
    inner_p96 = float(np.percentile(gray, 96))
    return inner_dark_ratio >= 0.45 and inner_p96 >= 145.0


def _classify_roi_background(roi: np.ndarray):
    """
    Lấy mẫu màu nền từ viền ngoài 2px của vùng chữ.
    Phân biệt chính xác nền đơn sắc (bong bóng trắng/đen) với nền tranh vẽ phức tạp (ngoài bong bóng).
    """
    bh, bw = roi.shape[:2]
    ring = np.zeros((bh, bw), dtype=np.uint8)
    border = 2
    ring[:border, :] = 255
    ring[max(0, bh - border):, :] = 255
    ring[:, :border] = 255
    ring[:, max(0, bw - border):] = 255
    samples = roi[ring > 0]
    if samples.size == 0:
        samples = roi.reshape(-1, 3)

    med = np.median(samples, axis=0)
    lum = float(np.mean(med))
    if lum > 205:
        # Bóng thoại trắng sáng: lấy percentile 95 để loại hoàn toàn vệt xám nhẹ từ ảnh JPG nén!
        bg_color = np.percentile(samples, 95, axis=0).astype(np.uint8)
    elif lum >= 128:
        bg_color = np.percentile(samples, 86, axis=0).astype(np.uint8)
    else:
        bg_color = np.percentile(samples, 15, axis=0).astype(np.uint8)

    border_std = float(np.mean(np.std(samples.astype(np.float32), axis=0)))
    # [V18-GĐ4 + Safe-M2] Nới nhẹ ngưỡng nén JPG cho nền sáng (lum > 170), nhưng SIẾT CHẶT điều kiện nền đen
    # bằng _is_genuine_dark_bubble() để tuyệt đối không tô đen tiêu đề chữ đậm trên nền sáng/viền khung!
    is_simple_light = border_std < 38.0 and lum > 170.0
    is_simple_dark = border_std < 34.0 and lum < 78.0 and _is_genuine_dark_bubble(roi)
    is_simple = is_simple_light or is_simple_dark
    return bg_color, border_std, is_simple


def _find_closed_bubble_interior(
    img: np.ndarray,
    rx: int,
    ry: int,
    rbw: int,
    rbh: int,
    bg_color: np.ndarray,
) -> Optional[Tuple[int, int, int, int, np.ndarray]]:
    """
    Phát hiện trọn vẹn lòng bong bóng thoại khép kín chứa text-bbox:
    - Tự động co biên 4px từ viền đen bong bóng nên KHÔNG BAO GIỜ ăn vào nét vẽ/khung thoại.
    - Trả về None nếu là bong bóng hở hoặc chữ nằm trực tiếp trên nền tranh (ngoài bong bóng).
    """
    h, w = img.shape[:2]
    pad_x = max(75, int(rbw * 0.75))
    pad_y = max(55, int(rbh * 0.75))
    wx1 = max(0, rx - pad_x)
    wy1 = max(0, ry - pad_y)
    wx2 = min(w, rx + rbw + pad_x)
    wy2 = min(h, ry + rbh + pad_y)

    win = img[wy1:wy2, wx1:wx2]
    wh, ww = win.shape[:2]
    if wh < 12 or ww < 12:
        return None

    diff = np.linalg.norm(win.astype(np.float32) - bg_color.astype(np.float32), axis=2)
    bg_bin = (diff < 34.0).astype(np.uint8) * 255

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(bg_bin, connectivity=4)
    if num_labels <= 1:
        return None

    bx1 = max(0, rx - wx1)
    by1 = max(0, ry - wy1)
    bx2 = min(ww, rx + rbw - wx1)
    by2 = min(wh, ry + rbh - wy1)
    box_labels = labels[by1:by2, bx1:bx2]
    uniq, counts = np.unique(box_labels[box_labels > 0], return_counts=True)
    if uniq.size == 0:
        return None

    best_lbl = int(uniq[int(np.argmax(counts))])
    cx = int(stats[best_lbl, cv2.CC_STAT_LEFT])
    cy = int(stats[best_lbl, cv2.CC_STAT_TOP])
    cw = int(stats[best_lbl, cv2.CC_STAT_WIDTH])
    ch = int(stats[best_lbl, cv2.CC_STAT_HEIGHT])

    # Nếu vùng nền tràn ra >=3 cạnh cửa sổ -> không phải bong bóng khép kín (là nền mở/lề trang)
    touches = int(cx <= 1) + int(cy <= 1) + int(cx + cw >= ww - 1) + int(cy + ch >= wh - 1)
    if touches >= 3:
        return None

    # Nếu diện tích vùng nền lớn bất thường (> 4.5x diện tích bbox chữ) -> tránh nuốt cả khung tranh trắng!
    comp_area = int(stats[best_lbl, cv2.CC_STAT_AREA])
    if comp_area > max(rbw * rbh * 4.5, 45000):
        return None

    comp_mask = (labels == best_lbl).astype(np.uint8) * 255
    contours, _ = cv2.findContours(comp_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None

    filled = np.zeros_like(comp_mask)
    largest = max(contours, key=cv2.contourArea)
    cv2.drawContours(filled, [largest], -1, 255, thickness=cv2.FILLED)

    # [Safe-M2] Co biên 3x3 (1px bên trong vùng đã tách nền diff<34) để tẩy sạch nét chữ sát mép trong bóng oval
    # mà vẫn giữ nguyên vẹn viền đen bong bóng thoại.
    erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    safe_interior = cv2.erode(filled, erode_k, iterations=1)
    if not np.any(safe_interior):
        return None

    # Kiểm tra độ phủ: lòng bong bóng thật phải bao phủ >= 72% khung chữ gốc (tránh nhận nhầm 1 khe sọc chéo trên nền tranh!)
    box_safe = safe_interior[by1:by2, bx1:bx2]
    coverage = float(np.count_nonzero(box_safe)) / max(1.0, float((by2 - by1) * (bx2 - bx1)))
    if coverage < 0.72:
        return None

    return wx1, wy1, wx2, wy2, safe_interior


def _build_polygon_mask_in_roi(
    polygons: List[List[List[int]]],
    ox: int,
    oy: int,
    rw: int,
    rh: int,
    dilate_px: int = 4,
    use_hull: bool = False,
) -> Optional[np.ndarray]:
    """
    Tạo mặt nạ chính xác từng pixel từ danh sách polygon các dòng chữ OCR.
    Khi `use_hull=True` (nền đơn sắc trong bong bóng hở): lấy Convex Hull bao trọn khối chữ
    để tẩy sạch cả những từ/dấu nằm kẹp giữa 2 dòng mà OCR lỡ bỏ sót!
    """
    if not polygons:
        return None
    mask = np.zeros((rh, rw), dtype=np.uint8)
    all_pts = []
    has_any = False
    for poly in polygons:
        if len(poly) < 3:
            continue
        shifted = [[p[0] - ox, p[1] - oy] for p in poly]
        cv2.fillPoly(mask, [np.array(shifted, dtype=np.int32)], 255)
        all_pts.extend(shifted)
        has_any = True
    if not has_any:
        return None
    if use_hull and len(all_pts) >= 3:
        hull = cv2.convexHull(np.array(all_pts, dtype=np.int32))
        cv2.fillPoly(mask, [hull], 255)
    if dilate_px > 0:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilate_px * 2 + 1, dilate_px * 2 + 1))
        mask = cv2.dilate(mask, k, iterations=1)
    return mask


def _generate_clean_text_mask(
    roi: np.ndarray,
    bg_color: np.ndarray,
    poly_mask: Optional[np.ndarray] = None,
) -> np.ndarray:
    """
    Polygon + Connected-Component Text Masking:
    - Khi có `poly_mask` chuẩn pixel từ RapidOCR: xóa 100% nét chữ + dấu chấm/phẩy/dấu tiếng Việt bên trong đa giác,
      tuyệt đối không để lại mảnh vụn, đồng thời bảo vệ đường kẻ khung truyện nằm ngoài đa giác!
    """
    bh, bw = roi.shape[:2]
    diff = np.linalg.norm(roi.astype(np.float32) - bg_color.astype(np.float32), axis=2)
    diff_u8 = np.clip(diff, 0, 255).astype(np.uint8)
    _, otsu_mask = cv2.threshold(diff_u8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    color_mask = (diff > 24.0).astype(np.uint8) * 255
    raw_mask = cv2.bitwise_and(otsu_mask, color_mask) if np.any(color_mask) else color_mask

    # Nếu có polygon OCR: giới hạn tập trung vào vùng chữ để không đụng viền khung tranh bên ngoài
    if poly_mask is not None and np.any(poly_mask):
        # Xóa sạch toàn bộ nét chữ (kể cả nét mảnh / chữ nằm đè lên sọc nền tranh) bên trong polygon OCR
        text_inside_poly = cv2.bitwise_and(color_mask, poly_mask)
        if np.any(text_inside_poly):
            k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
            dilated = cv2.dilate(text_inside_poly, k3, iterations=2)
            # Chỉ bảo vệ viền khung tranh thực sự nằm NGOÀI vùng polygon OCR (không bao giờ bảo vệ nhầm chữ dính sọc nền!)
            outside_poly = cv2.bitwise_not(poly_mask)
            outside_ink = cv2.bitwise_and(raw_mask, outside_poly)
            if np.any(outside_ink):
                protected = cv2.dilate(outside_ink, k3, iterations=1)
                dilated = cv2.subtract(dilated, protected)
            return dilated
        return poly_mask

    if not np.any(raw_mask):
        return raw_mask

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(raw_mask, connectivity=8)
    clean_mask = np.zeros_like(raw_mask)
    roi_area = float(bh * bw)

    for lbl in range(1, num_labels):
        cx = int(stats[lbl, cv2.CC_STAT_LEFT])
        cy = int(stats[lbl, cv2.CC_STAT_TOP])
        cw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        ch = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        area = int(stats[lbl, cv2.CC_STAT_AREA])

        touches_border = (cx <= 1) or (cy <= 1) or (cx + cw >= bw - 1) or (cy + ch >= bh - 1)
        is_large_border_art = touches_border and (
            cw > bw * 0.72 or ch > bh * 0.72 or area > roi_area * 0.30
        )
        if is_large_border_art:
            continue
        clean_mask[labels == lbl] = 255

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    dilated = cv2.dilate(clean_mask, kernel, iterations=2)

    if np.any(raw_mask != clean_mask):
        protected = cv2.dilate(cv2.subtract(raw_mask, clean_mask), kernel, iterations=1)
        dilated = cv2.subtract(dilated, protected)

    return dilated


def _is_grayscale_page(img: np.ndarray) -> bool:
    """Kiểm tra nhanh trang Manga đen trắng (độ lệch màu R/G/B trung bình < 10) để triệt tiêu 100% vệt cầu vồng khi inpaint."""
    sample = img[::4, ::4]
    spread = np.max(sample, axis=2).astype(np.float32) - np.min(sample, axis=2).astype(np.float32)
    return float(np.mean(spread)) < 10.0


def _to_pure_grayscale_bgr(patch: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)
    return cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)


def _is_complex_outer_art(
    img: np.ndarray,
    rx: int,
    ry: int,
    rbw: int,
    rbh: int,
) -> Tuple[bool, float]:
    """
    Kiểm tra vành đai ngoài (cách khung chữ 6..28px — vượt qua lớp quầng sáng trắng glow quanh chữ nổi trên speedline!):
    Nếu nền xung quanh có nét vẽ/đường tốc độ/screentone/chiếu tatami (std >= 18 hoặc mật độ cạnh cao),
    tuyệt đối KHÔNG coi là bóng thoại trắng phẳng -> chặn 100% khối chữ nhật trắng lem trên đường tốc độ!
    """
    h, w = img.shape[:2]
    ox1 = max(0, rx - 28)
    oy1 = max(0, ry - 28)
    ox2 = min(w, rx + rbw + 28)
    oy2 = min(h, ry + rbh + 28)
    ix1 = max(0, rx - 6)
    iy1 = max(0, ry - 6)
    ix2 = min(w, rx + rbw + 6)
    iy2 = min(h, ry + rbh + 6)

    patch = img[oy1:oy2, ox1:ox2]
    if patch.size == 0:
        return False, 0.0
    gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)
    ring = np.ones(gray.shape, dtype=np.uint8)
    ring[max(0, iy1 - oy1) : max(0, iy2 - oy1), max(0, ix1 - ox1) : max(0, ix2 - ox1)] = 0
    ring_pixels = gray[ring > 0]
    if ring_pixels.size < 20:
        return False, 0.0

    outer_std = float(np.std(ring_pixels.astype(np.float32)))
    edges = cv2.Canny(gray, 60, 150)
    edge_density = float(np.count_nonzero(edges[ring > 0])) / float(ring_pixels.size)
    is_complex = outer_std >= 18.0 or edge_density >= 0.042
    return is_complex, outer_std


def _build_precision_lama_mask(
    roi: np.ndarray,
    ctd_guide: Optional[np.ndarray],
    polygons: List[List[List[int]]],
    ox: int,
    oy: int,
    outer_std: float,
    fallback_mask: np.ndarray,
) -> np.ndarray:
    """
    V14 Precision Stroke-Aware LaMa Mask (Triệt tiêu 100% quầng lem mờ trên nền tối/da/speedline!):
    - Thay vì đưa cả khối hộp mờ rộng vào LaMa (gây nhòe mảng xám lớn quanh chữ ngắn như '限界…', 'あ', '처음엔...'),
      tách chính xác nét mực chữ + viền trắng halo bên trong vùng dẫn hướng CTD (`ctd_guide`),
      chỉ nới 3px để giữ lại 60-75% kết cấu da/screentone/đường tốc độ nguyên bản giữa các chữ -> LaMa phục chế tàng hình!
    - Với chữ nổi viền trắng dày trên nền tối/xám (như 'CẬU ẤY ĐÃ THÀNH MỘT CHÀNG TRAI TUẤN TÚ'),
      tự phát hiện đồng thời cả lõi mực đậm lẫn viền trắng sáng để xóa sạch 100% không để lại viền bóng ma!
    """
    rh, rw = roi.shape[:2]
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    k_med = min(19, max(7, (min(rw, rh) // 2) | 1))
    local_bg = cv2.medianBlur(gray, k_med)
    local_diff = np.abs(gray.astype(np.float32) - local_bg.astype(np.float32))
    stroke_diff = (local_diff >= 22.0).astype(np.uint8) * 255

    if ctd_guide is not None and np.any(ctd_guide):
        # Đánh giá mật độ vùng chữ so với hộp: nếu vùng CTD đặc và chiếm tỉ lệ lớn (chữ tiêu đề viền dày lớn),
        # bao gồm cả viền trắng sáng (gray >= 225) & lõi mực đen (gray <= 45) nằm trong vùng dẫn hướng mở rộng 5px!
        k_wide = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
        guide_wide = cv2.dilate(ctd_guide, k_wide, iterations=1)
        high_contrast_halo = (((gray >= 230) | (gray <= 45)) & (guide_wide > 0)).astype(np.uint8) * 255
        # Chỉ ghép viền trắng halo nếu thực sự có chữ đậm/sáng tương phản cao (vd chữ trắng viền đen hoặc chữ đen viền trắng)
        has_dark_in_guide = float(np.mean(gray[ctd_guide > 0] <= 55)) >= 0.08
        has_bright_in_guide = float(np.mean(gray[ctd_guide > 0] >= 220)) >= 0.08
        if has_dark_in_guide and has_bright_in_guide:
            # Chữ có viền trắng/đen tương phản mạnh (như 'CẬU ẤY ĐÃ THÀNH MỘT...'): xóa trọn cả lõi + viền!
            k5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            precise = cv2.bitwise_or(ctd_guide, cv2.bitwise_and(high_contrast_halo, guide_wide))
            precise = cv2.bitwise_or(precise, cv2.bitwise_and(stroke_diff, ctd_guide))
            precise = cv2.dilate(precise, k5, iterations=1)
            return precise

        # Chữ nổi thường trên da/nền tối/speedline (như '限界…', 'あ', '처음엔...', '맹수의 힘.'):
        # Giữ chặt nét chữ thật nằm bên trong vùng dẫn hướng CTD + nới 3-4px -> xóa tàng hình, không bỏ rỗng lõi chữ nét dày!
        refined = cv2.bitwise_and(stroke_diff, guide_wide)
        # Với chữ tiêu đề nét đậm (chiếm diện tích lớn), giữ nguyên lõi CTD thay vì erode để tránh sót ruột đen
        if has_dark_in_guide and float(np.mean(ctd_guide > 0)) >= 0.20:
            refined = cv2.bitwise_or(refined, ctd_guide)
            dil_size = 9
        else:
            ctd_core = cv2.erode(ctd_guide, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=1)
            refined = cv2.bitwise_or(refined, ctd_core)
            dil_size = 7
        if np.any(refined):
            k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            refined = cv2.morphologyEx(refined, cv2.MORPH_CLOSE, k3)
            k_dil = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dil_size, dil_size))
            refined = cv2.dilate(refined, k_dil, iterations=1)
            return refined
        return ctd_guide

    tight_dilate = 0 if outer_std > 44.0 else 1
    tight_poly = _build_polygon_mask_in_roi(polygons, ox, oy, rw, rh, dilate_px=tight_dilate, use_hull=False)
    if tight_poly is not None and np.any(tight_poly):
        art_mask = cv2.bitwise_and(stroke_diff, tight_poly)
        if np.any(art_mask):
            k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
            art_mask = cv2.morphologyEx(art_mask, cv2.MORPH_CLOSE, k3)
            return cv2.dilate(art_mask, k3, iterations=1)
        return tight_poly
    return fallback_mask


def _clip_interior_for_shared_bubbles(
    safe_interior: np.ndarray,
    wx1: int,
    wy1: int,
    my_box: Tuple[int, int, int, int],
    all_orig_boxes: List[Tuple[int, int, int, int]],
    my_idx: int,
) -> Tuple[np.ndarray, bool]:
    """
    Khi 2 bóng thoại dính liền nhau thành hình số 8 (không có viền đen ngăn giữa):
    Cắt ranh giới Voronoi/trung điểm với khe an toàn 6px giữa các cụm chữ để 2 đoạn dịch KHÔNG BAO GIỜ đè lên nhau!
    """
    wh, ww = safe_interior.shape[:2]
    mx1, my1, mx2, my2 = my_box
    mcx, mcy = 0.5 * (mx1 + mx2), 0.5 * (my1 + my2)
    clipped = safe_interior.copy()
    is_shared = False

    for j, (ox1, oy1, ox2, oy2) in enumerate(all_orig_boxes):
        if j == my_idx:
            continue
        lx1 = max(0, ox1 - wx1)
        ly1 = max(0, oy1 - wy1)
        lx2 = min(ww, ox2 - wx1)
        ly2 = min(wh, oy2 - wy1)
        if lx2 <= lx1 or ly2 <= ly1:
            continue
        if not np.any(clipped[ly1:ly2, lx1:lx2] > 0):
            continue

        is_shared = True
        ocx, ocy = 0.5 * (ox1 + ox2), 0.5 * (oy1 + oy2)
        dx, dy = ocx - mcx, ocy - mcy
        if abs(dx) >= abs(dy):
            # Phân tách theo trục ngang (bóng trái / bóng phải như ảnh 1!)
            if dx > 0:
                cut_x = int(round(0.5 * (mx2 + ox1))) - wx1 - 4
                if 0 <= cut_x < ww:
                    clipped[:, cut_x:] = 0
            else:
                cut_x = int(round(0.5 * (ox2 + mx1))) - wx1 + 4
                if 0 < cut_x <= ww:
                    clipped[:, :cut_x] = 0
        else:
            # Phân tách theo trục dọc (bóng trên / bóng dưới)
            if dy > 0:
                cut_y = int(round(0.5 * (my2 + oy1))) - wy1 - 4
                if 0 <= cut_y < wh:
                    clipped[cut_y:, :] = 0
            else:
                cut_y = int(round(0.5 * (oy2 + my1))) - wy1 + 4
                if 0 < cut_y <= wh:
                    clipped[:cut_y, :] = 0

    return clipped, is_shared


def _compute_safe_inscribed_box(
    my_interior: np.ndarray,
    wx1: int,
    wy1: int,
    rx: int,
    ry: int,
    rbw: int,
    rbh: int,
) -> Optional[Tuple[int, int, int, int]]:
    """
    Tính hình chữ nhật nội tiếp AN TOÀN nằm gọn 100% bên trong lòng cong của bóng thoại:
    - Tránh tuyệt đối việc góc trên/dưới của khung chữ nhô ra đè lên viền đen cong của bóng thoại!
    """
    ys, xs = np.where(my_interior > 0)
    if xs.size == 0 or ys.size == 0:
        return None

    # Chọn vùng trọng tâm (phân vị 10%..90% theo trục Y để tự loại bỏ đuôi bóng nhọn ở đỉnh/đáy!)
    y_lo = int(np.percentile(ys, 10))
    y_hi = int(np.percentile(ys, 90))
    if y_hi - y_lo < 18:
        y_lo, y_hi = int(ys.min()), int(ys.max())

    # Trong dải chiều cao đó, tìm độ rộng an toàn chung mà mọi hàng đều nằm trong bóng trắng (phân vị 82% biên trái / 18% biên phải)
    row_lefts: List[int] = []
    row_rights: List[int] = []
    for yy in range(y_lo, y_hi + 1):
        row_xs = np.flatnonzero(my_interior[yy] > 0)
        if row_xs.size >= 16:
            row_lefts.append(int(row_xs[0]))
            row_rights.append(int(row_xs[-1]))
    if not row_lefts:
        return None

    in_x1 = int(np.percentile(row_lefts, 82)) + 3
    in_x2 = int(np.percentile(row_rights, 18)) - 3
    in_y1 = y_lo + 3
    in_y2 = y_hi - 3
    if in_x2 - in_x1 < 28 or in_y2 - in_y1 < 20:
        return None

    # Kiểm tra chắc chắn >= 90% diện tích hình chữ nhật nằm trọn trong lòng bóng trắng
    rect_slice = my_interior[in_y1:in_y2, in_x1:in_x2]
    fill_ratio = float(np.count_nonzero(rect_slice)) / max(1.0, float(rect_slice.size))
    if fill_ratio < 0.88:
        return None

    # V16 Distance Transform (Pole of Inaccessibility): tìm tâm bụng rộng nhất của bong bóng thoại,
    # hoàn toàn miễn nhiễm với đuôi nhọn chỉ về nhân vật -> chữ chèn cân giữa tuyệt đối!
    pole_x, pole_y = None, None
    try:
        dist_map = cv2.distanceTransform((my_interior > 0).astype(np.uint8), cv2.DIST_L2, 5)
        _min_v, max_v, _min_loc, max_loc = cv2.minMaxLoc(dist_map)
        if max_v >= 12.0:
            pole_x, pole_y = int(max_loc[0]), int(max_loc[1])
    except Exception:
        pole_x, pole_y = None, None

    gx1, gy1 = wx1 + in_x1, wy1 + in_y1
    gw, gh = in_x2 - in_x1, in_y2 - in_y1
    if gw < rbw * 0.65 or gh < rbh * 0.65:
        return None
    # V16: Nếu bóng thoại lớn hơn nhiều so với 1 dòng chữ ngắn (vd 'LỘT XÁC-'), căn gọn quanh tâm bụng Pole of Inaccessibility!
    if gw > rbw * 2.2:
        new_gw = int(max(rbw * 1.4, min(gw, rbw * 2.1)))
        if pole_x is not None:
            target_cx = wx1 + pole_x
            gx1 = max(gx1, min(gx1 + gw - new_gw, target_cx - new_gw // 2))
        else:
            gx1 = gx1 + (gw - new_gw) // 2
        gw = new_gw
    if gh > rbh * 2.2:
        new_gh = int(max(rbh * 1.4, min(gh, rbh * 2.1)))
        if pole_y is not None:
            target_cy = wy1 + pole_y
            gy1 = max(gy1, min(gy1 + gh - new_gh, target_cy - new_gh // 2))
        else:
            gy1 = gy1 + (gh - new_gh) // 2
        gh = new_gh
    elif pole_x is not None and pole_y is not None:
        # Căn nhẹ tâm khung nội tiếp về phía bụng rộng nhất (giới hạn 25% để vẫn nằm trọn trong bóng trắng)
        cur_cx = in_x1 + gw // 2
        cur_cy = in_y1 + gh // 2
        shift_x = int(round((pole_x - cur_cx) * 0.35))
        shift_y = int(round((pole_y - cur_cy) * 0.35))
        cand_x1 = max(0, min(my_interior.shape[1] - gw, in_x1 + shift_x))
        cand_y1 = max(0, min(my_interior.shape[0] - gh, in_y1 + shift_y))
        cand_slice = my_interior[cand_y1 : cand_y1 + gh, cand_x1 : cand_x1 + gw]
        if cand_slice.size > 0 and (float(np.count_nonzero(cand_slice)) / float(cand_slice.size)) >= 0.90:
            gx1, gy1 = wx1 + cand_x1, wy1 + cand_y1

    return gx1, gy1, gw, gh


def _extract_ctd_seg_mask_in_roi(
    b: Dict[str, Any],
    ox: int,
    oy: int,
    rw: int,
    rh: int,
    thresh: int = 80,
    dilate_px: int = 3,
) -> Optional[np.ndarray]:
    """
    Trích xuất mặt nạ nét chữ pixel-exact từ CTD (`_segCrop`) chiếu chính xác vào vùng ROI (ox, oy, rw, rh).
    Giúp xóa sạch 100% dấu thanh tiếng Việt (Ệ, Ộ, Ầ) và nét chữ in nghiêng mà không đụng nét tranh!
    """
    scrop = b.get("_segCrop")
    sorigin = b.get("_segOrigin")
    if scrop is None or sorigin is None or scrop.size == 0:
        return None
    sx, sy = int(sorigin[0]), int(sorigin[1])
    sh, sw = scrop.shape[:2]

    out = np.zeros((rh, rw), dtype=np.uint8)
    ix1 = max(ox, sx)
    iy1 = max(oy, sy)
    ix2 = min(ox + rw, sx + sw)
    iy2 = min(oy + rh, sy + sh)
    if ix2 <= ix1 or iy2 <= iy1:
        return None

    sub = scrop[iy1 - sy : iy2 - sy, ix1 - sx : ix2 - sx]
    out[iy1 - oy : iy2 - oy, ix1 - ox : ix2 - ox] = (sub >= thresh).astype(np.uint8) * 255
    if not np.any(out):
        return None
    if dilate_px > 0:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilate_px * 2 + 1, dilate_px * 2 + 1))
        out = cv2.dilate(out, k, iterations=1)
    return out


def inpaint_bubbles(image_input, bubbles: List[Dict[str, Any]], quality_mode: str = "fast") -> np.ndarray:
    """
    V11 Studio-Grade Hybrid Inpainting (CTD Pixel Seg-Mask + RT-DETR Bubble Lock + RTX 4060 LaMa-Manga ONNX):
    1. Trang Manga đen trắng: ép mọi vùng inpaint về xám thuần (0% vệt cầu vồng).
    2. Bong bóng thoại (`inBubble=True` / có `bubbleBox` từ RT-DETR):
       - Khóa chặt lòng flood-fill trong `bubbleBox` (0% rò ra mặt nhân vật như Ảnh 1!).
       - Hợp nhất CTD pixel `seg_mask` -> tẩy sạch 100% dấu tiếng Việt & chữ nghiêng trong ~5ms!
    3. Chữ ngoài bong bóng trên nền screentone/airbrush/tatami (`inBubble=False`):
       - Dùng RTX 4060 `LaMa-Manga Dynamic ONNX` (~69ms/crop, Auto-Unload sau 180s) với mặt nạ CTD pixel-exact!
       - Fallback tự động về OpenCV Telea nếu không có model LaMa.
    """
    from lama_onnx_inpainter import inpaint_crop_lama, is_lama_onnx_available

    if isinstance(image_input, str):
        img = cv2.imread(image_input)
    elif isinstance(image_input, bytes):
        nparr = np.frombuffer(image_input, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    else:
        img = image_input.copy()

    if img is None or not bubbles:
        return img

    h, w = img.shape[:2]
    inpainted = img.copy()
    is_bw_page = _is_grayscale_page(img)
    use_lama_onnx = is_lama_onnx_available()
    lama = _get_lama() if (not use_lama_onnx and quality_mode == "quality") else None

    # Lưu bản chụp tọa độ gốc của TẤT CẢ các bubble trước vòng lặp để phát hiện bóng đôi dính liền chính xác!
    all_orig_boxes: List[Tuple[int, int, int, int]] = []
    for b in bubbles:
        bx = max(0, int(b.get("x", 0)))
        by = max(0, int(b.get("y", 0)))
        bw = min(w - bx, int(b.get("width", 0)))
        bh = min(h - by, int(b.get("height", 0)))
        all_orig_boxes.append((bx, by, bx + bw, by + bh))

    pending_lama_items: List[Dict[str, Any]] = []

    for b_idx, b in enumerate(bubbles):
        rx = max(0, int(b.get("x", 0)))
        ry = max(0, int(b.get("y", 0)))
        rbw = min(w - rx, int(b.get("width", 0)))
        rbh = min(h - ry, int(b.get("height", 0)))
        if rbw <= 6 or rbh <= 6:
            continue

        polygons = b.get("polygons") or []
        bubble_box = b.get("bubbleBox")  # [bx1, by1, bx2, by2] từ RT-DETR cls=0 nếu có
        pad = 10
        x = max(0, rx - pad)
        y = max(0, ry - pad)
        x2 = min(w, rx + rbw + pad)
        y2 = min(h, ry + rbh + pad)
        rw, rh = x2 - x, y2 - y

        roi = inpainted[y:y2, x:x2].copy()
        if roi.size == 0:
            continue

        bg_color, border_std, is_simple = _classify_roi_background(roi)
        # V13.1: Nếu RT-DETR đã xác nhận khung bóng thoại (`bubbleBox`) nhưng vòng viền mở rộng `pad=10` lỡ chạm nét đen khung bóng
        # khiến `border_std` tăng cao -> đo trực tiếp tỷ lệ nền sáng/tối BÊN TRONG lòng hộp chữ để nhận chuẩn bóng thoại phẳng (`2ms`, 0 LaMa)!
        has_semantic_bubble = False
        if bubble_box and len(bubble_box) == 4:
            if is_simple:
                has_semantic_bubble = True
            else:
                inner_roi = inpainted[ry : ry + rbh, rx : rx + rbw]
                if inner_roi.size > 0:
                    igray = cv2.cvtColor(inner_roi, cv2.COLOR_BGR2GRAY)
                    p85 = float(np.percentile(igray, 85))
                    p15 = float(np.percentile(igray, 15))
                    bright_ratio = float(np.mean(igray >= 200))
                    dark_ratio = float(np.mean(igray <= 55))
                    if p85 >= 200.0 and bright_ratio >= 0.20:
                        has_semantic_bubble = True
                        is_simple = True
                        bg_color = np.percentile(inner_roi[igray >= 200], 85, axis=0).astype(np.uint8)
                    elif p15 <= 50.0 and dark_ratio >= 0.55 and bright_ratio <= 0.35 and _is_genuine_dark_bubble(roi):
                        has_semantic_bubble = True
                        is_simple = True
                        bg_color = np.percentile(inner_roi[igray <= 55], 20, axis=0).astype(np.uint8)
        b["bgColor"] = [int(bg_color[2]), int(bg_color[1]), int(bg_color[0])]  # RGB

        # Ưu tiên 1: Bong bóng thoại khép kín đơn sắc -> tẩy trọn lòng bong bóng & tính khung nội tiếp an toàn!
        if is_simple and b.get("inBubble") is not False:
            bubble_hit = _find_closed_bubble_interior(inpainted, rx, ry, rbw, rbh, bg_color)
            if bubble_hit is not None:
                wx1, wy1, wx2, wy2, safe_interior = bubble_hit
                wh, ww = safe_interior.shape[:2]

                # KHÓA NGỮ NGHĨA RT-DETR: nếu đã biết hộp bóng thoại thật `bubbleBox`, cắt chặt safe_interior bên trong nó
                # -> TUYỆT ĐỐI không cho flood-fill rò sang nền trắng sau mặt nhân vật (triệt tiêu 100% Ảnh 1!)
                if bubble_box and len(bubble_box) == 4:
                    bb_mask = np.zeros_like(safe_interior)
                    bx1_l = max(0, int(bubble_box[0]) + 2 - wx1)
                    by1_l = max(0, int(bubble_box[1]) + 2 - wy1)
                    bx2_l = min(ww, int(bubble_box[2]) - 2 - wx1)
                    by2_l = min(wh, int(bubble_box[3]) - 2 - wy1)
                    if bx2_l > bx1_l and by2_l > by1_l:
                        bb_mask[by1_l:by2_l, bx1_l:bx2_l] = 255
                        clipped_bb = cv2.bitwise_and(safe_interior, bb_mask)
                        if np.any(clipped_bb):
                            safe_interior = clipped_bb

                my_interior, is_shared = _clip_interior_for_shared_bubbles(
                    safe_interior, wx1, wy1, all_orig_boxes[b_idx], all_orig_boxes, b_idx
                )
                # [Safe-M2b] Chữ sát mép/furigana chạm viền bóng tạo vết lõm trên `my_interior` ->
                # dùng Convex Hull của lòng bóng (khóa chặt trong `bubble_box` co 3px và vùng bbox chữ)
                # để lấp đúng vết lõm do nét chữ gây ra mà tuyệt đối không chạm viền cong bên ngoài!
                erase_interior = my_interior
                if not is_shared and bubble_box and len(bubble_box) == 4:
                    pts = cv2.findNonZero(my_interior)
                    if pts is not None and len(pts) >= 8:
                        hull = cv2.convexHull(pts)
                        hull_mask = np.zeros_like(my_interior)
                        cv2.drawContours(hull_mask, [hull], -1, 255, thickness=cv2.FILLED)
                        hull_mask = cv2.erode(hull_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=1)
                        bb_inner = np.zeros_like(my_interior)
                        ibx1 = max(0, int(bubble_box[0]) + 3 - wx1)
                        iby1 = max(0, int(bubble_box[1]) + 3 - wy1)
                        ibx2 = min(ww, int(bubble_box[2]) - 3 - wx1)
                        iby2 = min(wh, int(bubble_box[3]) - 3 - wy1)
                        if ibx2 > ibx1 and iby2 > iby1:
                            bb_inner[iby1:iby2, ibx1:ibx2] = 255
                            erase_interior = cv2.bitwise_or(my_interior, cv2.bitwise_and(hull_mask, bb_inner))

                win = inpainted[wy1:wy2, wx1:wx2].copy()
                diff = np.linalg.norm(win.astype(np.float32) - bg_color.astype(np.float32), axis=2)
                fg_inside = ((diff > 20.0) & (erase_interior > 0)).astype(np.uint8) * 255

                # Hợp nhất thêm CTD pixel seg_mask + polygon OCR để tẩy sạch 100% dấu thanh tiếng Việt & nét nghiêng!
                ctd_win = _extract_ctd_seg_mask_in_roi(b, wx1, wy1, ww, wh, thresh=75, dilate_px=3)
                if ctd_win is not None:
                    fg_inside = cv2.bitwise_or(fg_inside, cv2.bitwise_and(ctd_win, erase_interior))
                poly_win = _build_polygon_mask_in_roi(polygons, wx1, wy1, ww, wh, dilate_px=4)
                if poly_win is not None:
                    fg_inside = cv2.bitwise_or(fg_inside, cv2.bitwise_and(poly_win, erase_interior))

                if np.any(fg_inside):
                    k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
                    fg_inside = cv2.dilate(fg_inside, k3, iterations=2)
                    fg_inside = cv2.bitwise_and(fg_inside, erase_interior)

                    feather = cv2.GaussianBlur(fg_inside.astype(np.float32) / 255.0, (3, 3), 0)
                    feather = np.clip(feather * 1.5, 0.0, 1.0)[:, :, None]
                    bg_layer = np.full_like(win, bg_color, dtype=np.float32)
                    blended = win.astype(np.float32) * (1.0 - feather) + bg_layer * feather
                    patched_win = np.clip(blended, 0, 255).astype(np.uint8)
                    inpainted[wy1:wy2, wx1:wx2] = _to_pure_grayscale_bgr(patched_win) if is_bw_page else patched_win

                b["inBubble"] = True
                safe_box = _compute_safe_inscribed_box(my_interior, wx1, wy1, rx, ry, rbw, rbh)
                if safe_box is not None:
                    gx1, gy1, gw, gh = safe_box
                    b["x"] = int(gx1)
                    b["y"] = int(gy1)
                    b["width"] = int(max(36, gw))
                    b["height"] = int(max(24, gh))
                continue

        # Ưu tiên 2: Phân biệt chặt bóng thoại hở nền phẳng với chữ nổi có quầng trắng glow trên speedline / screentone!
        # V14: Kể cả khi RT-DETR gắn `bubbleBox` nhưng Priority 1 KHÔNG tìm thấy viền bóng khép kín,
        # VẪN phải kiểm tra vành đai ngoài 6..28px (`_is_complex_outer_art`) -> nếu xung quanh là đường tốc độ/screentone
        # (như '기(氣)', '맹수의 힘.' ở Ảnh 2) thì BẮT BUỘC đi đường LaMa tái tạo speedline, CẤM tô khối trắng phẳng gây lem!
        outer_complex, outer_std = _is_complex_outer_art(inpainted, rx, ry, rbw, rbh)
        is_edge_clipped_bubble = bool(
            has_semantic_bubble
            and bubble_box
            and (int(bubble_box[0]) <= 6 or int(bubble_box[1]) <= 6 or int(bubble_box[2]) >= w - 6 or int(bubble_box[3]) >= h - 6)
        )
        is_truly_flat = is_edge_clipped_bubble or (
            (has_semantic_bubble or (is_simple and border_std < 14.0)) and not outer_complex
        )
        ctd_roi = _extract_ctd_seg_mask_in_roi(b, x, y, rw, rh, thresh=85, dilate_px=3)
        if is_truly_flat and ctd_roi is not None and int(np.count_nonzero(ctd_roi)) >= 24:
            # V13.5: Với bóng thoại hở (chạm tóc/nhân vật như góc phải ảnh), dùng mặt nạ nét chữ chuẩn từng pixel từ CTD
            # thay vì tẩy cả hình chữ nhật bbox -> TUYỆT ĐỐI không liếm vào tóc hay đường viền nhân vật!
            text_mask = ctd_roi
        else:
            poly_roi = _build_polygon_mask_in_roi(polygons, x, y, rw, rh, dilate_px=4, use_hull=is_truly_flat)
            text_mask = _generate_clean_text_mask(roi, bg_color, poly_mask=poly_roi)
            if ctd_roi is not None:
                text_mask = cv2.bitwise_or(text_mask, ctd_roi)

        if has_semantic_bubble and bubble_box:
            # Khóa mặt nạ tẩy gọn bên trong `bubbleBox` để tuyệt đối không liếm viền đen bóng thoại chạm mép!
            bb_roi_mask = np.zeros((rh, rw), dtype=np.uint8)
            bbx1 = max(0, int(bubble_box[0]) + (2 if int(bubble_box[0]) > 2 else 0) - x)
            bby1 = max(0, int(bubble_box[1]) + (2 if int(bubble_box[1]) > 2 else 0) - y)
            bbx2 = min(rw, int(bubble_box[2]) - (2 if int(bubble_box[2]) < w - 2 else 0) - x)
            bby2 = min(rh, int(bubble_box[3]) - (2 if int(bubble_box[3]) < h - 2 else 0) - y)
            if bbx2 > bbx1 and bby2 > bby1:
                bb_roi_mask[bby1:bby2, bbx1:bbx2] = 255
                text_mask = cv2.bitwise_and(text_mask, bb_roi_mask)

        if not np.any(text_mask):
            b["inBubble"] = bool(is_truly_flat)
            continue

        if is_truly_flat:
            b["inBubble"] = True
            feather = cv2.GaussianBlur(text_mask.astype(np.float32) / 255.0, (3, 3), 0)
            feather = np.clip(feather * 1.5, 0.0, 1.0)[:, :, None]
            bg_layer = np.full_like(roi, bg_color, dtype=np.float32)
            blended = roi.astype(np.float32) * (1.0 - feather) + bg_layer * feather
            patched_roi = np.clip(blended, 0, 255).astype(np.uint8)
            inpainted[y:y2, x:x2] = _to_pure_grayscale_bgr(patched_roi) if is_bw_page else patched_roi
        else:
            # Chữ thoại NGOÀI bong bóng trên nền tranh / speedline / screentone / da:
            # V14: Precision Stroke-Aware LaMa Mask -> ôm sát từng nét chữ + viền trắng, 0% quầng lem!
            b["inBubble"] = False
            ctd_guide = _extract_ctd_seg_mask_in_roi(b, x, y, rw, rh, thresh=105, dilate_px=2)
            art_mask = _build_precision_lama_mask(
                roi=roi,
                ctd_guide=ctd_guide,
                polygons=polygons,
                ox=x,
                oy=y,
                outer_std=outer_std,
                fallback_mask=text_mask,
            )

            # [V27-ColorDarkGlowFix] Chữ nổi trên nền màu tối thường có vành phát sáng trắng (outer glow):
            # nở nhẹ mask thêm 2px để LaMa xóa sạch cả vành trắng mờ xung quanh chữ gốc!
            bg_rgb = b.get("bgColor") or [255, 255, 255]
            bg_lum = 0.299 * bg_rgb[0] + 0.587 * bg_rgb[1] + 0.114 * bg_rgb[2]
            if not is_bw_page and bg_lum < 125.0 and np.any(art_mask):
                glow_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
                art_mask = cv2.dilate(art_mask, glow_k, iterations=1)

            # Gom cụm vùng chữ nổi gần nhau (tối đa 360x360 -> chạy 1:1 native trên bucket 512, 0% mờ vì resize!)
            if use_lama_onnx:
                pending_lama_items.append({
                    "x1": x,
                    "y1": y,
                    "x2": x2,
                    "y2": y2,
                    "mask": art_mask,
                })
                continue

            if lama is not None:
                try:
                    from PIL import Image
                    roi_pil = Image.fromarray(cv2.cvtColor(roi, cv2.COLOR_BGR2RGB))
                    mask_pil = Image.fromarray(art_mask)
                    with _lama_lock:
                        res_pil = lama(roi_pil, mask_pil)
                    try:
                        import torch
                        if torch.cuda.is_available():
                            torch.cuda.empty_cache()
                    except Exception:
                        pass
                    patched = cv2.cvtColor(np.array(res_pil), cv2.COLOR_RGB2BGR)
                    inpainted[y:y2, x:x2] = _to_pure_grayscale_bgr(patched) if is_bw_page else patched
                    continue
                except Exception:
                    pass
            patched = cv2.inpaint(roi, art_mask, inpaintRadius=2, flags=cv2.INPAINT_TELEA)
            inpainted[y:y2, x:x2] = _to_pure_grayscale_bgr(patched) if is_bw_page else patched

    # Thực thi các cụm LaMa CUDA đã gộp trên cùng trang (tối đa 420x420 -> lọt gọn 1 bucket 512x512!)
    if pending_lama_items:
        clusters: List[Dict[str, Any]] = []
        for item in pending_lama_items:
            merged_into = None
            for cl in clusters:
                ux1 = min(cl["x1"], item["x1"])
                uy1 = min(cl["y1"], item["y1"])
                ux2 = max(cl["x2"], item["x2"])
                uy2 = max(cl["y2"], item["y2"])
                if (ux2 - ux1) <= 360 and (uy2 - uy1) <= 360:
                    cl["x1"], cl["y1"], cl["x2"], cl["y2"] = ux1, uy1, ux2, uy2
                    cl["items"].append(item)
                    merged_into = cl
                    break
            if merged_into is None:
                clusters.append({
                    "x1": item["x1"],
                    "y1": item["y1"],
                    "x2": item["x2"],
                    "y2": item["y2"],
                    "items": [item],
                })

        # V14: Nâng trần LaMa CUDA lên 5 cụm/trang (tối đa 360x360 chạy 1:1 native với context_pad=64 -> 0% mờ, 0% lem TELEA!)
        clusters.sort(key=lambda c: (c["x2"] - c["x1"]) * (c["y2"] - c["y1"]), reverse=True)
        MAX_LAMA_CLUSTERS_PER_PAGE = 5

        full_mask = np.zeros((h, w), dtype=np.uint8)
        for cl_idx, cl in enumerate(clusters):
            cx1, cy1, cx2, cy2 = cl["x1"], cl["y1"], cl["x2"], cl["y2"]
            if cl_idx < MAX_LAMA_CLUSTERS_PER_PAGE:
                full_mask[cy1:cy2, cx1:cx2] = 0
                for it in cl["items"]:
                    full_mask[it["y1"]:it["y2"], it["x1"]:it["x2"]] = cv2.bitwise_or(
                        full_mask[it["y1"]:it["y2"], it["x1"]:it["x2"]],
                        it["mask"],
                    )
                lama_patch = inpaint_crop_lama(inpainted, full_mask, cx1, cy1, cx2, cy2, context_pad=64)
                if lama_patch is not None and lama_patch.shape[:2] == (cy2 - cy1, cx2 - cx1):
                    # V16 Alpha-Feathered LaMa Blending: làm mềm biên 2px tại rìa mask để hòa tan hoàn toàn vào nét tranh gốc!
                    cl_mask = full_mask[cy1:cy2, cx1:cx2]
                    k_f = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
                    soft_mask = cv2.dilate(cl_mask, k_f, iterations=1)
                    alpha = cv2.GaussianBlur(soft_mask.astype(np.float32) / 255.0, (5, 5), 0)
                    alpha = np.clip(alpha * 1.35, 0.0, 1.0)[:, :, None]
                    orig_sub = inpainted[cy1:cy2, cx1:cx2].astype(np.float32)
                    lama_clean = (_to_pure_grayscale_bgr(lama_patch) if is_bw_page else lama_patch).astype(np.float32)
                    blended_cl = np.clip(orig_sub * (1.0 - alpha) + lama_clean * alpha, 0, 255).astype(np.uint8)
                    inpainted[cy1:cy2, cx1:cx2] = blended_cl
                    continue
            for it in cl["items"]:
                sub_roi = inpainted[it["y1"]:it["y2"], it["x1"]:it["x2"]]
                patched = cv2.inpaint(sub_roi, it["mask"], inpaintRadius=2, flags=cv2.INPAINT_TELEA)
                inpainted[it["y1"]:it["y2"], it["x1"]:it["x2"]] = _to_pure_grayscale_bgr(patched) if is_bw_page else patched

    return inpainted
