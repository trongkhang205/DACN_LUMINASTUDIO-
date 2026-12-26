import importlib.util
import io
import json
import os
import re
from typing import List, Dict, Any, Tuple
import cv2
import numpy as np
from PIL import Image, ImageDraw
from dotenv import load_dotenv
from gpu_gate import gpu_slot
from key_router import get_rotated_gemini_pairs, make_gemini_client, mark_key_model_cooldown

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

_manga_ocr_instance = None


def _is_local_only() -> bool:
    return os.getenv("AI_LOCAL_ONLY", "0").strip().lower() in {"1", "true", "yes", "on"}


def _is_manga_ocr_installed() -> bool:
    if _manga_ocr_instance is False:
        return False
    if _manga_ocr_instance is not None:
        return True
    try:
        return importlib.util.find_spec("manga_ocr") is not None
    except Exception:
        return False


def _get_manga_ocr():
    """Lazy-load manga-ocr nếu máy đã cài đặt."""
    global _manga_ocr_instance
    if _manga_ocr_instance is None:
        try:
            from manga_ocr import MangaOcr
            _manga_ocr_instance = MangaOcr()
        except Exception:
            _manga_ocr_instance = False
    return _manga_ocr_instance if _manga_ocr_instance else None


def _get_shared_rapidocr():
    """Tái sử dụng đúng singleton RapidOCR (CPU ONNX, 0 MB VRAM) từ detector.py để không nhân đôi RAM."""
    try:
        from detector import _get_rapidocr, _rapid_infer_lock
        return _get_rapidocr(), _rapid_infer_lock
    except Exception:
        return None, None


def _to_pil(image_input) -> Image.Image:
    if isinstance(image_input, Image.Image):
        return image_input.convert("RGB")
    if isinstance(image_input, np.ndarray):
        return Image.fromarray(cv2.cvtColor(image_input, cv2.COLOR_BGR2RGB))
    if isinstance(image_input, bytes):
        return Image.open(io.BytesIO(image_input)).convert("RGB")
    if isinstance(image_input, str):
        return Image.open(image_input).convert("RGB")
    return None


def _parse_rapidocr_result(res, is_vertical_cjk: bool = False) -> Tuple[str, float]:
    if not res:
        return "", 0.0
    items = []
    for row in res:
        if not row or len(row) < 3:
            continue
        box, txt, score = row[0], str(row[1] or "").strip(), float(row[2] or 0.0)
        if not txt or score < 0.42:
            continue
        try:
            xs = [float(p[0]) for p in box]
            ys = [float(p[1]) for p in box]
            cx = sum(xs) / max(1, len(xs))
            cy = sum(ys) / max(1, len(ys))
        except Exception:
            cx, cy = 0.0, 0.0
        items.append((cx, cy, txt, score))

    if not items:
        return "", 0.0

    if is_vertical_cjk:
        # Chữ dọc Nhật/Trung: đọc từ cột phải sang trái, trên xuống dưới
        items.sort(key=lambda it: (-round(it[0] / 28.0), it[1]))
        joined = "".join(it[2] for it in items).strip()
    else:
        # Chữ ngang (Anh/Hàn/Trung ngang/Việt): đọc trên xuống dưới, trái sang phải
        items.sort(key=lambda it: (round(it[1] / 18.0), it[0]))
        joined = " ".join(it[2] for it in items).strip()

    avg_score = sum(it[3] for it in items) / len(items)
    return joined, avg_score


def _ocr_crop_with_rapidocr(crop_pil: Image.Image, lang: str = "ja") -> Tuple[str, float]:
    """
    OCR cục bộ 0-VRAM bằng RapidOCR ONNX (tái dùng singleton detector._get_rapidocr).
    Tự thêm viền trắng bảo vệ nét sát mép và hỗ trợ thử xoay với crop dọc Nhật/Trung.
    """
    rapid, infer_lock = _get_shared_rapidocr()
    if rapid is None:
        return "", 0.0

    rgb = np.array(crop_pil.convert("RGB"))
    if rgb.size == 0:
        return "", 0.0
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    ch, cw = bgr.shape[:2]

    # Phóng nhẹ các crop quá nhỏ (< 48px) để bộ nhận diện ký tự ONNX đọc nét hơn
    if min(ch, cw) < 48:
        scale = min(2.0, 48.0 / max(1, min(ch, cw)))
        bgr = cv2.resize(bgr, (max(8, int(cw * scale)), max(8, int(ch * scale))), interpolation=cv2.INTER_CUBIC)
        ch, cw = bgr.shape[:2]

    padded = cv2.copyMakeBorder(bgr, 12, 12, 12, 12, cv2.BORDER_CONSTANT, value=(255, 255, 255))
    lang_norm = (lang or "ja").strip().lower()
    is_cjk = lang_norm in {"ja", "jp", "zh", "zh-cn", "zh-tw", "auto"}
    is_tall = ch > cw * 1.4

    def _run_once(img_arr: np.ndarray):
        if infer_lock is not None:
            with infer_lock:
                out = rapid(img_arr)
        else:
            out = rapid(img_arr)
        return out[0] if isinstance(out, tuple) else out

    try:
        res_main = _run_once(padded)
    except Exception as err:
        print(f"[OCR/RapidOCR] Primary pass error: {err}")
        return "", 0.0

    best_text, best_score = _parse_rapidocr_result(res_main, is_vertical_cjk=(is_cjk and is_tall))

    # Nếu crop dọc (chữ đứng Nhật/Trung) đọc chưa chắc chắn -> thử xoay 90° ngược chiều kim đồng hồ lấy kết quả cao điểm hơn
    if is_cjk and is_tall and (not best_text or best_score < 0.62):
        try:
            rot = cv2.rotate(padded, cv2.ROTATE_90_COUNTERCLOCKWISE)
            res_rot = _run_once(rot)
            rot_text, rot_score = _parse_rapidocr_result(res_rot, is_vertical_cjk=False)
            if rot_text and (not best_text or rot_score > best_score + 0.08):
                best_text, best_score = rot_text, rot_score
        except Exception:
            pass

    return best_text, best_score


def _build_ocr_contact_sheet(crops: List[Image.Image], max_cols: int = 3) -> Image.Image:
    """Ghép danh sách crop bóng thoại thành 1 ảnh lưới đánh số [1]..[N] để gửi 1 request Gemini duy nhất."""
    n = len(crops)
    cols = max(1, min(max_cols, n))
    rows = (n + cols - 1) // cols

    norm_tiles: List[Image.Image] = []
    max_w, max_h = 160, 120
    for c in crops:
        cw, ch = c.size
        # Giới hạn mỗi ô tối đa 420px để giữ ảnh lưới sắc nét nhưng gọn dung lượng
        scale = min(1.0, 420.0 / max(1, max(cw, ch)))
        nw = max(40, int(round(cw * scale)))
        nh = max(40, int(round(ch * scale)))
        tile = c.resize((nw, nh), Image.Resampling.LANCZOS) if scale < 1.0 else c
        norm_tiles.append(tile)
        max_w = max(max_w, nw)
        max_h = max(max_h, nh)

    header_h = 24
    pad = 12
    cell_w = max_w + pad * 2
    cell_h = max_h + header_h + pad * 2

    sheet = Image.new("RGB", (cols * cell_w + pad, rows * cell_h + pad), (242, 244, 248))
    draw = ImageDraw.Draw(sheet)

    for idx, tile in enumerate(norm_tiles):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * cell_w
        y0 = pad + r * cell_h
        draw.rectangle([x0, y0, x0 + cell_w - pad, y0 + cell_h - pad], fill=(255, 255, 255), outline=(40, 40, 48), width=2)
        draw.rectangle([x0, y0, x0 + cell_w - pad, y0 + header_h], fill=(24, 24, 34))
        draw.text((x0 + 8, y0 + 5), f"[{idx + 1}]", fill=(255, 255, 255))
        tx = x0 + (cell_w - pad - tile.width) // 2
        ty = y0 + header_h + (cell_h - pad - header_h - tile.height) // 2
        sheet.paste(tile, (tx, ty))

    return sheet


def _ocr_crops_batch_with_gemini(crops: List[Image.Image], lang: str = "ja") -> Dict[int, str]:
    """
    Gom tối đa 12 crop còn thiếu vào 1 ảnh lưới (contact-sheet) -> chỉ tốn 1 request Gemini Vision
    thay vì N request lẻ (giảm mạnh độ trễ và tránh cạn quota 429).
    """
    if not crops or _is_local_only():
        return {}
    pairs = get_rotated_gemini_pairs()
    if not pairs:
        return {}

    from google.genai import types

    results: Dict[int, str] = {}
    chunk_size = 12
    for offset in range(0, len(crops), chunk_size):
        chunk = crops[offset : offset + chunk_size]
        sheet = _build_ocr_contact_sheet(chunk)
        buf = io.BytesIO()
        sheet.save(buf, format="JPEG", quality=92)
        img_bytes = buf.getvalue()

        prompt = (
            f"This image is a numbered contact sheet with tiles labeled [1] to [{len(chunk)}]. "
            f"Transcribe ONLY the exact original dialogue text inside each tile (language: {lang}). "
            "Do NOT translate, do NOT include the tile number label, and return empty string if a tile has no text. "
            'Return ONLY a valid JSON object mapping string tile numbers to transcribed text, e.g. {"1": "...", "2": "..."}.'
        )

        parsed_chunk = None
        for api_key, model_name in pairs[:3]:
            try:
                client = make_gemini_client(api_key)
                resp = client.models.generate_content(
                    model=model_name,
                    contents=[
                        types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"),
                        prompt,
                    ],
                    config=types.GenerateContentConfig(
                        temperature=0.0,
                        response_mime_type="application/json",
                        thinking_config=types.ThinkingConfig(thinking_budget=0),
                    ),
                )
                raw = (resp.text or "").strip()
                if not raw:
                    continue
                if raw.startswith("```"):
                    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.IGNORECASE | re.DOTALL).strip()
                data = json.loads(raw)
                if isinstance(data, dict):
                    parsed_chunk = data
                    break
            except Exception as e:
                err_s = str(e)
                if "404" in err_s or "429" in err_s or "RESOURCE_EXHAUSTED" in err_s:
                    mark_key_model_cooldown(api_key, model_name, 120.0)
                print(f"[OCR/GeminiBatch] Sheet OCR failed ({model_name}): {err_s[:120]}")

        if parsed_chunk is not None:
            for local_i in range(len(chunk)):
                key_str = str(local_i + 1)
                val = parsed_chunk.get(key_str)
                if val is None:
                    val = parsed_chunk.get(f"[{key_str}]", "")
                results[offset + local_i] = str(val or "").strip()

    return results


def _ocr_crop_with_gemini(crop_pil: Image.Image, lang: str = "ja") -> str:
    if _is_local_only():
        return ""
    # [V37-H19] Dùng pool xoay vòng (key, model) hợp lệ thay vì khóa cứng gemini-2.5-flash đã khai tử 404
    pairs = get_rotated_gemini_pairs()
    if not pairs:
        return ""
    from google.genai import types

    buf = io.BytesIO()
    crop_pil.save(buf, format="JPEG", quality=90)
    img_bytes = buf.getvalue()

    for api_key, model_name in pairs[:3]:
        try:
            client = make_gemini_client(api_key)
            resp = client.models.generate_content(
                model=model_name,
                contents=[
                    types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"),
                    f"Transcribe ONLY the exact dialogue text in this comic text area (language: {lang}). Do not translate or explain. If no text, return empty string.",
                ],
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            txt = (resp.text or "").strip()
            if txt:
                return txt
        except Exception as e:
            err_s = str(e)
            if "404" in err_s or "429" in err_s or "RESOURCE_EXHAUSTED" in err_s:
                mark_key_model_cooldown(api_key, model_name, 120.0)
            print(f"[OCR/Gemini] Crop OCR failed ({model_name}): {err_s[:120]}")
    return ""


def _map_full_page_rapidocr(
    pil_img: Image.Image,
    bubbles: List[Dict[str, Any]],
    lang: str = "ja",
) -> Dict[int, str]:
    """
    Quét RapidOCR ĐÚNG 1 LƯỢT toàn trang (~1–3s cho cả trang 25 bóng thay vì ~48s quét từng crop!),
    sau đó ánh xạ từng dòng chữ nhận diện được vào đúng bóng thoại chứa tâm của nó.
    """
    rapid, infer_lock = _get_shared_rapidocr()
    if rapid is None or not bubbles:
        return {}

    rgb = np.array(pil_img.convert("RGB"))
    if rgb.size == 0:
        return {}
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)

    try:
        if infer_lock is not None:
            with infer_lock:
                out = rapid(bgr)
        else:
            out = rapid(bgr)
        raw_lines = out[0] if isinstance(out, tuple) else out
    except Exception as err:
        print(f"[OCR/RapidOCR-FullPage] Error: {err}")
        return {}

    if not raw_lines:
        return {}

    lang_norm = (lang or "ja").strip().lower()
    is_cjk = lang_norm in {"ja", "jp", "zh", "zh-cn", "zh-tw", "auto"}

    bucket: Dict[int, List[Tuple[float, float, str, float]]] = {}
    for row in raw_lines:
        if not row or len(row) < 3:
            continue
        box, txt, score = row[0], str(row[1] or "").strip(), float(row[2] or 0.0)
        if not txt or score < 0.42:
            continue
        try:
            xs = [float(p[0]) for p in box]
            ys = [float(p[1]) for p in box]
            cx = sum(xs) / max(1, len(xs))
            cy = sum(ys) / max(1, len(ys))
            lx1, ly1, lx2, ly2 = min(xs), min(ys), max(xs), max(ys)
        except Exception:
            continue

        best_idx = -1
        best_rank = (0, 0.0, float("-inf"))  # (tier: 2=real_overlap, 1=padded_near, overlap_ratio, -dist2)
        line_area = max(1.0, (lx2 - lx1) * (ly2 - ly1))
        for idx, b in enumerate(bubbles):
            bx = float(b.get("x", 0))
            by = float(b.get("y", 0))
            bw = float(b.get("width", 0))
            bh = float(b.get("height", 0))
            if bw < 8 or bh < 8:
                continue
            bx2, by2 = bx + bw, by + bh
            bcx, bcy = bx + bw * 0.5, by + bh * 0.5
            dist2 = (cx - bcx) ** 2 + (cy - bcy) ** 2

            # Tầng 1 (ưu tiên tuyệt đối): diện tích giao thực tế (KHÔNG cộng đệm) -> tránh bóng sát mép cướp chữ!
            ix1, iy1 = max(bx, lx1), max(by, ly1)
            ix2, iy2 = min(bx2, lx2), min(by2, ly2)
            inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
            ratio = inter / line_area
            if ratio >= 0.45:
                cand_rank = (2, round(ratio, 4), -dist2)
            elif (bx <= cx <= bx2) and (by <= cy <= by2):
                cand_rank = (2, round(max(ratio, 0.45), 4), -dist2)
            elif (bx - 8 <= cx <= bx2 + 8) and (by - 8 <= cy <= by2 + 8):
                # Tầng 2 (dự phòng): chỉ dùng vùng đệm 8px khi KHÔNG có bóng nào chứa/giao thực tế với dòng chữ
                cand_rank = (1, round(ratio, 4), -dist2)
            else:
                continue

            if cand_rank > best_rank:
                best_rank = cand_rank
                best_idx = idx

        if best_idx >= 0:
            bucket.setdefault(best_idx, []).append((cx, cy, txt, score))

    mapped: Dict[int, str] = {}
    for idx, items in bucket.items():
        b = bubbles[idx]
        bw = float(b.get("width", 0))
        bh = float(b.get("height", 0))
        is_vert = is_cjk and (bh > bw * 1.35)
        if is_vert:
            items.sort(key=lambda it: (-round(it[0] / 28.0), it[1]))
            text = "".join(it[2] for it in items).strip()
        else:
            items.sort(key=lambda it: (round(it[1] / 18.0), it[0]))
            text = " ".join(it[2] for it in items).strip()
        if text:
            mapped[idx] = text

    return mapped


def extract_text_from_bubbles(image_input, bubbles: List[Dict[str, Any]], lang: str = "ja") -> List[Dict[str, Any]]:
    """
    Hybrid OCR (Safe-Tier M1 — 1-Pass Full-Page RapidOCR + Batch Gemini Fallback):
    1. Nếu bubble đã có originalText -> bỏ qua (0ms).
    2. Quét 1 lượt toàn trang RapidOCR (CPU ONNX, 0 VRAM, ~1-3s cho cả trang 25 bóng thay vì ~48s)
       nếu có >= 2 bóng cần OCR; chỉ quét crop lẻ cho những bóng còn sót (vd chữ dọc/cỡ nhỏ).
    3. Các bóng vẫn trống sau tầng cục bộ: nếu không ở chế độ AI_LOCAL_ONLY=1, gom toàn bộ thành 1 ảnh lưới
       (contact-sheet) gửi đúng 1 request Gemini Vision duy nhất thay vì N request nối tiếp.
    """
    if not bubbles:
        return []

    need_ocr = [b for b in bubbles if not (b.get("originalText") or "").strip()]
    if not need_ocr:
        return bubbles

    pil_img = _to_pil(image_input)
    if pil_img is None:
        return bubbles

    w, h = pil_img.size
    mocr = None
    if (lang or "ja").strip().lower() == "ja" and _is_manga_ocr_installed():
        with gpu_slot("manga-ocr-init"):
            mocr = _get_manga_ocr()

    # Tối ưu tốc độ: khi có >= 2 bóng chưa có chữ và không dùng manga-ocr, quét RapidOCR đúng 1 lượt toàn trang!
    full_page_map: Dict[int, str] = {}
    if mocr is None and len(need_ocr) >= 2:
        full_page_map = _map_full_page_rapidocr(pil_img, need_ocr, lang=lang)

    missing_bubbles: List[Dict[str, Any]] = []
    missing_crops: List[Image.Image] = []
    # Khi có cloud dự phòng (Gemini batch 1 lượt), giới hạn 4 crop lẻ để giữ tốc độ nhanh;
    # khi chạy offline / không có cloud key, KHÔNG cắt sớm ở 4 -> xử lý hết các bóng còn thiếu (trần an toàn 24).
    has_cloud_fallback = (not _is_local_only()) and bool(get_rotated_gemini_pairs())
    if len(need_ocr) < 2:
        per_crop_rapid_budget = 1
    elif has_cloud_fallback:
        per_crop_rapid_budget = 4
    else:
        per_crop_rapid_budget = min(24, len(need_ocr))

    for idx, b in enumerate(need_ocr):
        x = max(0, int(b.get("x", 0)))
        y = max(0, int(b.get("y", 0)))
        bw = min(w - x, int(b.get("width", 0)))
        bh = min(h - y, int(b.get("height", 0)))
        if bw < 8 or bh < 8:
            b["originalText"] = ""
            continue

        text = full_page_map.get(idx, "")

        # Lấy thêm đệm nhỏ 4px quanh hộp để tránh cắt mất nét chữ sát viền
        px1 = max(0, x - 4)
        py1 = max(0, y - 4)
        px2 = min(w, x + bw + 4)
        py2 = min(h, y + bh + 4)
        crop = None

        if not text and mocr is not None:
            crop = pil_img.crop((px1, py1, px2, py2))
            try:
                with gpu_slot("manga-ocr"):
                    text = (mocr(crop) or "").strip()
            except Exception as err:
                print(f"[OCR/MangaOCR] Error: {err}")

        if not text and per_crop_rapid_budget > 0:
            crop = crop or pil_img.crop((px1, py1, px2, py2))
            per_crop_rapid_budget -= 1
            rapid_text, _rapid_score = _ocr_crop_with_rapidocr(crop, lang=lang)
            if rapid_text:
                text = rapid_text

        if text:
            b["originalText"] = text
        else:
            b["originalText"] = ""
            missing_bubbles.append(b)
            missing_crops.append(crop or pil_img.crop((px1, py1, px2, py2)))

    # Tầng dự phòng Cloud: gom toàn bộ bóng còn thiếu thành 1 lượt gọi contact-sheet duy nhất
    if missing_crops and not _is_local_only():
        if len(missing_crops) == 1:
            missing_bubbles[0]["originalText"] = _ocr_crop_with_gemini(missing_crops[0], lang=lang)
        else:
            batch_map = _ocr_crops_batch_with_gemini(missing_crops, lang=lang)
            for idx, b in enumerate(missing_bubbles):
                val = batch_map.get(idx, "")
                if val:
                    b["originalText"] = val

    return bubbles
