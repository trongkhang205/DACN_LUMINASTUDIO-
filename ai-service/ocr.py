import io
import os
from typing import List, Dict, Any
import cv2
import numpy as np
from PIL import Image
from dotenv import load_dotenv
from key_router import get_rotated_gemini_keys, make_gemini_client

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

_manga_ocr_instance = None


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


def _ocr_crop_with_gemini(crop_pil: Image.Image, lang: str = "ja") -> str:
    keys = get_rotated_gemini_keys()
    if not keys:
        return ""
    try:
        from google.genai import types

        buf = io.BytesIO()
        crop_pil.save(buf, format="JPEG", quality=90)
        client = make_gemini_client(keys[0])
        resp = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[
                types.Part.from_bytes(data=buf.getvalue(), mime_type="image/jpeg"),
                f"Transcribe ONLY the exact dialogue text in this comic text area (language: {lang}). Do not translate or explain. If no text, return empty string.",
            ],
            config=types.GenerateContentConfig(
                temperature=0.0,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        return (resp.text or "").strip()
    except Exception as e:
        print(f"[OCR/Gemini] Crop OCR failed: {str(e)[:120]}")
        return ""


def extract_text_from_bubbles(image_input, bubbles: List[Dict[str, Any]], lang: str = "ja") -> List[Dict[str, Any]]:
    """
    Hybrid OCR V7:
    - Nếu bubble đã có originalText từ RapidOCR/Vision -> bỏ qua (0ms).
    - Nếu chưa có (vd khung người dùng vẽ tay trong Studio hoặc OpenCV fallback):
      ưu tiên manga-ocr (cho tiếng Nhật) -> fallback Gemini 2.5 Flash-Lite trên v1beta.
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
    mocr = _get_manga_ocr() if lang == "ja" else None

    for b in need_ocr:
        x = max(0, int(b.get("x", 0)))
        y = max(0, int(b.get("y", 0)))
        bw = min(w - x, int(b.get("width", 0)))
        bh = min(h - y, int(b.get("height", 0)))
        if bw < 8 or bh < 8:
            b["originalText"] = ""
            continue

        crop = pil_img.crop((x, y, x + bw, y + bh))
        text = ""
        if mocr is not None:
            try:
                text = (mocr(crop) or "").strip()
            except Exception as err:
                print(f"[OCR/MangaOCR] Error: {err}")

        if not text:
            text = _ocr_crop_with_gemini(crop, lang=lang)

        b["originalText"] = text

    return bubbles
