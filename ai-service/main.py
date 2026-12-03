import asyncio
import base64
import hmac
import io
import json
import os
import threading
import cv2
import numpy as np
import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import List, Optional, Dict, Any

from pipeline import MangaLocalizationPipeline
from detector import detect_bubbles
from sorter import sort_reading_order
from ocr import extract_text_from_bubbles
from inpainter import inpaint_bubbles
from typesetter import typeset_image
from translator import translate_bubbles_context, translate_batch_text_only
from key_router import get_gemini_keys
from tts_engine import synthesize_tts, warmup_local_tts_background
from manga_onnx_detector import warmup_manga_v11_sync
from lama_onnx_inpainter import warmup_lama_256_sync


def _warmup_manga_gpu_sequential():
    """
    Làm nóng GPU RTX 4060 (Native CUDA 12 / DirectML) tuần tự trong 1 luồng nền duy nhất:
    Chờ 1.5s để Uvicorn mở cổng :8001, trả /health tức thì & Kokoro-VI nạp xong không tranh Windows Loader Lock,
    sau đó tuần tự nạp: 1) CTD + FP32 RT-DETR (CUDA) -> 2) LaMa 256x256 + 512x512 (CUDA).
    """
    import time
    time.sleep(1.5)
    try:
        warmup_manga_v11_sync()
        warmup_lama_256_sync()
    except Exception as e:
        print(f"[MangaV13/Warmup] GPU warmup warning: {e}")


# Nạp & làm nóng lúc khởi động :8001:
# 1) Kokoro-Vietnamese 24kHz trên CPU (Audio Zero-Delay V9.1) — độc lập với GPU
# 2) Chuỗi GPU RTX 4060 tuần tự (CTD + RT-DETR -> LaMa 256x256, tự xả RAM sau 180s nhàn rỗi)
warmup_local_tts_background()
threading.Thread(target=_warmup_manga_gpu_sequential, daemon=True).start()

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

AI_SERVICE_SECRET = os.getenv("AI_SERVICE_SECRET", "")
# V13 Native CUDA 1-Wave 5-Pool: cho phép 5 lô Manga AI song song khớp 1-1 với 5 bể Gemini Vision độc lập!
# Tensor chạy trên 8 GB VRAM RTX 4060 (kSameAsRequested), RAM 16 GB chỉ dùng ~1.1 GB -> trọn 24-30 trang < 10s!
AI_SEMAPHORE = asyncio.Semaphore(6)

app = FastAPI(
    title="Lumina Studio AI Microservice",
    description="Hệ thống Tự động Dịch thuật & Bản địa hóa Truyện Tranh Đa Ngôn Ngữ + Edge-TTS WordBoundary (v2.1)",
    version="2.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Internal-API-Key"],
)


MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB trần upload chống OOM
MAX_IMAGE_PIXELS = 25_000_000        # 25 Megapixels trần chống Image Bomb


@app.middleware("http")
async def verify_internal_api_key(request: Request, call_next):
    if request.url.path.startswith("/api/v1/"):
        if not AI_SERVICE_SECRET:
            return JSONResponse(
                status_code=503,
                content={"detail": "AI_SERVICE_SECRET is not configured on server"},
            )
        provided = request.headers.get("X-Internal-API-Key", "")
        if not hmac.compare_digest(provided, AI_SERVICE_SECRET):
            return JSONResponse(
                status_code=401,
                content={"detail": "Unauthorized: missing or invalid X-Internal-API-Key"},
            )
    return await call_next(request)


async def _read_bounded_upload(file: UploadFile, max_bytes: int = MAX_UPLOAD_BYTES) -> bytes:
    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"File ảnh quá lớn (tối đa {max_bytes // (1024 * 1024)}MB)",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _decode_valid_image(contents: bytes) -> np.ndarray:
    if not contents or len(contents) < 12:
        raise HTTPException(status_code=400, detail="File ảnh trống hoặc không hợp lệ")
    arr = np.frombuffer(contents, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Không thể giải mã định dạng ảnh (chỉ hỗ trợ JPG/PNG/WebP)")
    h, w = img.shape[:2]
    if h * w > MAX_IMAGE_PIXELS:
        raise HTTPException(
            status_code=400,
            detail="Độ phân giải ảnh vượt quá giới hạn an toàn (tối đa 25 Megapixels)",
        )
    return img


def _parse_json_param(raw: Optional[str], field_name: str):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail=f"Tham số {field_name} không phải JSON hợp lệ")


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "Lumina Studio AI Pipeline",
        "version": "2.1.0",
        "auth_protected": bool(AI_SERVICE_SECRET),
        "gemini_keys_pool": len(get_gemini_keys()),
        "max_concurrency": 6,
        "models": [
            "Hybrid-Vision/OpenCV-Detector",
            "Webtoon-Auto-Slicer",
            "Hybrid-MangaOCR/Vision-OCR",
            "Multi-Lang-Context-Translator+Glossary",
            "Oval-Aware-Adaptive-Inpainter",
            "Multi-Lang-Oval-Typesetter",
            "Edge-TTS-WordBoundary-Python",
        ],
    }


class TranslateRequest(BaseModel):
    bubbles: List[Dict[str, Any]]
    source_lang: str = "ja"
    target_lang: str = "vi"
    glossary: Optional[List[Dict[str, Any]]] = None
    prev_context: Optional[str] = None
    quality_mode: str = "fast"
    genre: Optional[str] = None


@app.post("/api/v1/translate")
async def api_translate(req: TranslateRequest):
    async with AI_SEMAPHORE:
        res = await asyncio.to_thread(
            translate_bubbles_context,
            req.bubbles,
            req.source_lang,
            req.target_lang,
            req.glossary,
            req.prev_context,
            req.quality_mode,
            req.genre,
        )
        return {"bubbles": res}


@app.post("/api/v1/detect-ocr")
async def api_detect_ocr(
    file: UploadFile = File(...),
    source_lang: str = Form("ja"),
    mode: str = Form("manga"),
    quality_mode: str = Form("fast"),
):
    contents = await _read_bounded_upload(file)
    img = _decode_valid_image(contents)
    async with AI_SEMAPHORE:
        try:
            def _run():
                b = detect_bubbles(img, source_lang=source_lang, quality_mode=quality_mode)
                b = sort_reading_order(b, mode=mode)
                return extract_text_from_bubbles(img, b, lang=source_lang)

            bubbles = await asyncio.to_thread(_run)
            return {"status": "SUCCESS", "bubbles": bubbles}
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/v1/inpaint")
async def api_inpaint(
    file: UploadFile = File(...),
    bubbles_json: str = Form("[]"),
    quality_mode: str = Form("fast"),
):
    contents = await _read_bounded_upload(file)
    img = _decode_valid_image(contents)
    bubbles = _parse_json_param(bubbles_json, "bubbles_json") or []
    try:
        inpainted = await asyncio.to_thread(inpaint_bubbles, img, bubbles, quality_mode)
        ok, buf = cv2.imencode(".jpg", inpainted)
        b64 = base64.b64encode(buf).decode("utf-8") if ok else ""
        return {"status": "SUCCESS", "inpainted_image_base64": f"data:image/jpeg;base64,{b64}"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/v1/typeset")
async def api_typeset(
    file: UploadFile = File(...),
    bubbles_json: str = Form("[]"),
    target_lang: str = Form("vi"),
    text_style_json: Optional[str] = Form(None),
):
    contents = await _read_bounded_upload(file)
    img = _decode_valid_image(contents)
    bubbles = _parse_json_param(bubbles_json, "bubbles_json") or []
    text_style = _parse_json_param(text_style_json, "text_style_json")
    try:
        final_pil = await asyncio.to_thread(typeset_image, img, bubbles, target_lang, text_style)
        out = io.BytesIO()
        final_pil.save(out, format="JPEG", quality=92)
        b64 = base64.b64encode(out.getvalue()).decode("utf-8")
        return {"status": "SUCCESS", "final_image_base64": f"data:image/jpeg;base64,{b64}", "bubbles": bubbles}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/v1/pipeline/process-page")
async def process_single_page(
    file: UploadFile = File(...),
    source_lang: str = Form("ja"),
    target_lang: str = Form("vi"),
    mode: str = Form("manga"),
    quality_mode: str = Form("fast"),
    manual_bubbles_json: Optional[str] = Form(None),
    glossary_json: Optional[str] = Form(None),
    prev_context: Optional[str] = Form(None),
    text_style_json: Optional[str] = Form(None),
):
    contents = await _read_bounded_upload(file)
    img = _decode_valid_image(contents)
    manual_bubbles = _parse_json_param(manual_bubbles_json, "manual_bubbles_json")
    glossary = _parse_json_param(glossary_json, "glossary_json")
    text_style = _parse_json_param(text_style_json, "text_style_json")

    async with AI_SEMAPHORE:
        try:
            p = MangaLocalizationPipeline(mode=mode, quality_mode=quality_mode)
            return await asyncio.to_thread(
                p.process_page,
                img,
                source_lang,
                target_lang,
                manual_bubbles,
                glossary,
                prev_context,
                text_style,
            )
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))


class TranslateBatchRequest(BaseModel):
    pages_bubbles: List[List[Dict[str, Any]]]
    source_lang: str = "auto"
    target_lang: str = "vi"
    glossary: Optional[List[Dict[str, Any]]] = None


@app.post("/api/v1/translate-batch")
async def api_translate_batch(req: TranslateBatchRequest):
    """Dịch gộp văn bản tối đa 8 trang đã cache nền (Tầng Cache 1) trong 1 lượt LLM -> đổi ngôn ngữ 24 trang trong ~4-6s!"""
    async with AI_SEMAPHORE:
        res = await asyncio.to_thread(
            translate_batch_text_only,
            req.pages_bubbles,
            req.source_lang,
            req.target_lang,
            req.glossary,
        )
        return {"pages_bubbles": res}


@app.post("/api/v1/pipeline/process-batch")
async def api_process_batch(
    request: Request,
    files: List[UploadFile] = File(...),
    source_lang: str = Form("auto"),
    target_lang: str = Form("vi"),
    mode: str = Form("manga"),
    quality_mode: str = Form("fast"),
    glossary_json: Optional[str] = Form(None),
    prev_context: Optional[str] = Form(None),
    text_style_json: Optional[str] = Form(None),
):
    """
    V13.4 Contact-Sheet Batch Endpoint:
    Tự hủy ngay nếu client đã đóng/đổi ngôn ngữ để không chiếm GPU & Gemini cho luồng Pre-Warm cũ!
    """
    if not files or len(files) > 6:
        raise HTTPException(status_code=400, detail="Batch hỗ trợ từ 1 đến 6 trang ảnh mỗi lượt")
    if await request.is_disconnected():
        raise HTTPException(status_code=499, detail="Client disconnected")

    glossary = _parse_json_param(glossary_json, "glossary_json")
    text_style = _parse_json_param(text_style_json, "text_style_json")
    imgs: List[np.ndarray] = []
    for f in files:
        contents = await _read_bounded_upload(f)
        imgs.append(_decode_valid_image(contents))

    async with AI_SEMAPHORE:
        if await request.is_disconnected():
            raise HTTPException(status_code=499, detail="Client disconnected")
        try:
            pipeline = MangaLocalizationPipeline(mode=mode, quality_mode=quality_mode)
            res = await asyncio.to_thread(
                pipeline.process_batch,
                imgs,
                source_lang,
                target_lang,
                glossary,
                prev_context,
                text_style,
            )
            t = res.get("timings") or {}
            total_b = sum(len(p.get("bubbles") or []) for p in (res.get("pages") or []) if isinstance(p, dict))
            print(
                f"[Batch OK] pages={len(imgs)} bubbles={total_b} lang={target_lang} "
                f"detect={t.get('detect_ms',0)}ms translate={t.get('translate_ms',0)}ms "
                f"inpaint={t.get('inpaint_ms',0)}ms total={t.get('total_ms',0)}ms"
            )
            return res
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))


class EdgeTTSRequest(BaseModel):
    text: str
    voice: str = "kokoro:ngoc_huyen"
    rate: str = "+0%"
    pitch: str = "+0Hz"
    prefer_local: bool = True
    force_skip_tier: Optional[str] = None


@app.post("/api/v1/tts/edge")
async def api_edge_tts(req: EdgeTTSRequest, request: Request):
    """
    Hệ thống TTS Zero-Delay Đa Tầng V9.1:
    - Tiếng Việt: Kokoro-Vietnamese ONNX 24kHz (6 giọng Nữ/Nam) -> Piper ONNX -> Edge-TTS -> Google TTS.
    - 10 ngôn ngữ quốc tế: Edge-TTS -> Kokoro-82M INT8 ONNX nạp lười (en/ja/fr/es) -> Google TTS.
    - Tự động hủy tổng hợp giữa chừng khi client đổi giọng / ngắt kết nối (<200ms) để tránh kẹt hàng đợi CPU!
    """
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text is empty")

    cancel_event = threading.Event()

    async def _watch_disconnect():
        try:
            while not cancel_event.is_set():
                if await request.is_disconnected():
                    cancel_event.set()
                    return
                await asyncio.sleep(0.08)
        except asyncio.CancelledError:
            pass

    watcher = asyncio.create_task(_watch_disconnect())
    try:
        return await synthesize_tts(
            text=text,
            voice=req.voice,
            rate=req.rate,
            pitch=req.pitch,
            prefer_local=req.prefer_local,
            force_skip_tier=req.force_skip_tier,
            cancel_event=cancel_event,
        )
    except asyncio.CancelledError:
        raise HTTPException(status_code=499, detail="Client disconnected")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"TTS multi-tier failed: {e}")
    finally:
        cancel_event.set()
        watcher.cancel()


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8001, reload=True)
