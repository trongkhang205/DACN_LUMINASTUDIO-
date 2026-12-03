from typing import List, Dict, Any
import statistics


def sort_reading_order(bubbles: List[Dict[str, Any]], mode: str = "manga") -> List[Dict[str, Any]]:
    """
    Sắp xếp thứ tự đọc các bóng thoại bằng thuật toán Band Clustering động:
    - Manga (Nhật Bản): Phải sang Trái (RTL), Trên xuống Dưới (TTB).
    - Manhwa / Manhua / Webtoon / Comic: Trái sang Phải (LTR), Trên xuống Dưới (TTB).
    """
    if not bubbles:
        return []

    heights = [max(20, b.get("height", 60)) for b in bubbles]
    band_tolerance = max(45.0, statistics.median(heights) * 0.75)

    for b in bubbles:
        b["center_x"] = b.get("x", 0) + b.get("width", 0) / 2.0
        b["center_y"] = b.get("y", 0) + b.get("height", 0) / 2.0

    # Sắp sơ bộ theo Y để gom thành các dải ngang (horizontal bands)
    y_sorted = sorted(bubbles, key=lambda item: item["center_y"])
    bands: List[List[Dict[str, Any]]] = []
    for b in y_sorted:
        if not bands or abs(b["center_y"] - bands[-1][0]["center_y"]) > band_tolerance:
            bands.append([b])
        else:
            bands[-1].append(b)

    is_rtl = mode.lower() in ("manga", "rtl", "ja")
    sorted_bubbles: List[Dict[str, Any]] = []
    for band in bands:
        band.sort(key=lambda item: -item["center_x"] if is_rtl else item["center_x"])
        sorted_bubbles.extend(band)

    for idx, b in enumerate(sorted_bubbles, 1):
        b["readingOrder"] = idx

    return sorted_bubbles
