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
from key_router import get_gemini_keys, get_groq_keys, probe_ollama_models
import httpx
from tts_engine import synthesize_tts, warmup_local_tts_background
from crawler_engine import (
    fetch_chapters_batch as crawl_fetch_chapters_batch,
    fetch_html_fast as crawl_fetch_html_fast,
    fetch_paginated_toc_html as crawl_fetch_paginated_toc,
    is_safe_http_url as crawl_is_safe_url,
    HAS_CURL_CFFI,
)
from mangadex_adapter import (
    search_mangadex,
    get_mangadex_metadata,
    fetch_mangadex_chapters_images,
)
from lncrawl_adapter import (
    inspect_lncrawl_novel,
    fetch_lncrawl_chapters_batch,
)
from manga_onnx_detector import (
    warmup_manga_v11_sync,
    is_detector_session_loaded,
    unload_manga_detector_sessions,
)
from lama_onnx_inpainter import (
    warmup_lama_256_sync,
    is_lama_session_loaded,
    unload_lama_session,
)
from kokoro_vi_engine import is_kokoro_vi_available
import subprocess
import time as _time


def _warmup_manga_gpu_sequential():
    """
    Làm nóng GPU RTX 4060 (Native CUDA 12 / DirectML) tuần tự trong 1 luồng nền duy nhất
    (chỉ bật khi MANGA_WARMUP_ON_BOOT=1; mặc định nạp lười khi mở truyện tranh lần đầu để khởi động Web < 2s!).
    """
    _time.sleep(2.0)
    try:
        warmup_manga_v11_sync()
        warmup_lama_256_sync()
    except Exception as e:
        print(f"[MangaV13/Warmup] GPU warmup warning: {e}")


load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

# Nạp & làm nóng lúc khởi động :8001:
# 1) Kokoro-Vietnamese 24kHz trên CPU (~0.8s, 0 VRAM) — sẵn sàng Audio tức thì
# 2) Manga ONNX GPU (CTD + RT-DETR + LaMa): nạp lười thông minh khi có yêu cầu Manga đầu tiên (tránh chiếm GPU 42s lúc vừa bật Web!)
warmup_local_tts_background()
if os.getenv("MANGA_WARMUP_ON_BOOT", "0").strip() == "1":
    threading.Thread(target=_warmup_manga_gpu_sequential, daemon=True).start()

_gpu_stat_cache: Dict[str, Any] = {"ts": 0.0, "data": None}


def _probe_gpu_vram_cached() -> Optional[Dict[str, int]]:
    now = _time.monotonic()
    if _gpu_stat_cache["data"] is not None and (now - _gpu_stat_cache["ts"]) < 4.0:
        return _gpu_stat_cache["data"]
    try:
        out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=memory.used,memory.total,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            timeout=1.5,
        ).decode("utf-8", errors="ignore").strip()
        first = out.splitlines()[0] if out else ""
        parts = [int(x.strip()) for x in first.split(",")]
        if len(parts) >= 3:
            info = {"used_mb": parts[0], "total_mb": parts[1], "util_pct": parts[2]}
            _gpu_stat_cache["ts"] = now
            _gpu_stat_cache["data"] = info
            return info
    except Exception:
        pass
    return None

AI_SERVICE_SECRET = os.getenv("AI_SERVICE_SECRET", "")
# ═══ [V27-MultiUserBulkhead] Cô lập 4 hàng đợi độc lập chống tranh VRAM 8GB khi nhiều user cùng truy cập ═══
# 1) GPU Manga (CTD + RT-DETR + LaMa): 1 lô sạch/lượt để VRAM luôn <3.5GB, không đẩy ra Shared RAM, 0 timeout!
# 2) Text/Typeset CPU: 12 luồng song song (đổi ngôn ngữ cache & ghép chữ không đụng GPU)
# 3) TTS CPU (Kokoro-VI ONNX): 6 luồng song song, KHÔNG BAO GIỜ bị Manga GPU hay Vẽ tranh chặn
# 4) Crawler I/O: 6 luồng tránh cạn socket/RAM
GPU_MANGA_SEMAPHORE = asyncio.Semaphore(1)
TEXT_TYPESET_SEMAPHORE = asyncio.Semaphore(12)  # [V21-PreTranslateTurbo] Dịch text & Typeset CPU không đụng GPU
TTS_CPU_SEMAPHORE = asyncio.Semaphore(6)
CRAWLER_IO_SEMAPHORE = asyncio.Semaphore(6)
AI_SEMAPHORE = GPU_MANGA_SEMAPHORE  # Tương thích ngược

_raw_cors = os.getenv("AI_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
CORS_ORIGINS = [o.strip() for o in _raw_cors.split(",") if o.strip()]

app = FastAPI(
    title="Lumina Studio AI Microservice",
    description="Hệ thống Tự động Dịch thuật & Bản địa hóa Truyện Tranh Đa Ngôn Ngữ + Edge-TTS WordBoundary (v2.2 Bulkhead)",
    version="2.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Internal-API-Key"],
)


MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB trần upload chống OOM
MAX_IMAGE_PIXELS = 25_000_000        # 25 Megapixels trần chống Image Bomb


@app.middleware("http")
async def verify_internal_api_key(request: Request, call_next):
    if request.method != "OPTIONS" and request.url.path.startswith("/api/v1/"):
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
    ollama_models = probe_ollama_models()
    gpu_info = _probe_gpu_vram_cached()
    return {
        "status": "healthy",
        "service": "Lumina Studio AI Pipeline",
        "version": "2.4.0",
        "auth_protected": bool(AI_SERVICE_SECRET),
        "gemini_keys_pool": len(get_gemini_keys()),
        "groq_keys_pool": len(get_groq_keys()),
        "ollama_ready": bool(ollama_models),
        "ollama_models": ollama_models[:6],
        "gpu": gpu_info,
        "engines": {
            "kokoro_vi_tts_ready": is_kokoro_vi_available(),
            "manga_detector_loaded": is_detector_session_loaded(),
            "lama_inpainter_loaded": is_lama_session_loaded(),
            "manga_warmup_mode": "boot" if os.getenv("MANGA_WARMUP_ON_BOOT", "0").strip() == "1" else "lazy_on_demand",
        },
        "shared_gpu_gate": bool(os.getenv("LUMINA_GPU_LOG")),
        "max_concurrency": 1,
        "bulkheads": {
            "gpu_manga": {"limit": 1, "free": getattr(GPU_MANGA_SEMAPHORE, "_value", None)},
            "text_typeset": {"limit": 12, "free": getattr(TEXT_TYPESET_SEMAPHORE, "_value", None)},
            "tts_cpu": {"limit": 6, "free": getattr(TTS_CPU_SEMAPHORE, "_value", None)},
            "crawler_io": {"limit": 6, "free": getattr(CRAWLER_IO_SEMAPHORE, "_value", None)},
        },
        "models": [
            "Lumina-Story-4B-QLoRA-Local-Primary",
            "Dual-ONNX-CTD+RTDETR-Detector",
            "LaMa-Manga-CUDA-Inpainter",
            "Multi-Lang-Oval-Typesetter",
            "Kokoro-VI-24kHz+Edge-TTS-WordBoundary",
        ],
    }


@app.post("/api/v1/release-gpu")
async def release_gpu_memory():
    """Giai phong cac ONNX GPU sessions (CTD, RT-DETR, LaMa) khi he thong xoay vong sang ve truyen tranh :8002."""
    async with GPU_MANGA_SEMAPHORE:
        det_freed = await asyncio.to_thread(unload_manga_detector_sessions)
        lama_freed = await asyncio.to_thread(unload_lama_session)
    if os.name == "nt" and (det_freed or lama_freed):
        try:
            import ctypes as _ctypes
            h = _ctypes.windll.kernel32.GetCurrentProcess()
            _ctypes.windll.kernel32.SetProcessWorkingSetSize(h, _ctypes.c_size_t(-1), _ctypes.c_size_t(-1))
        except Exception:
            pass
    return {
        "status": "released",
        "detector_released": det_freed,
        "lama_released": lama_freed,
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
    # [V37-C06] Dịch text thuần KHÔNG chạm GPU -> dùng TEXT_TYPESET_SEMAPHORE(12) thay vì GPU_MANGA_SEMAPHORE(1)
    async with TEXT_TYPESET_SEMAPHORE:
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
    img = await asyncio.to_thread(_decode_valid_image, contents)
    async with AI_SEMAPHORE:
        try:
            def _run():
                b = detect_bubbles(img, source_lang=source_lang, quality_mode=quality_mode)
                b = sort_reading_order(b, mode=mode)
                return extract_text_from_bubbles(img, b, lang=source_lang)

            bubbles = await asyncio.to_thread(_run)
            # Segment arrays stay in the inpaint pipeline, never in the HTTP payload.
            public = [{k: v for k, v in item.items() if not k.startswith("_")} for item in bubbles]
            return {"status": "SUCCESS", "bubbles": public}
        except HTTPException:
            raise
        except Exception as e:
            print(f"[detect-ocr] Error: {e}")
            raise HTTPException(status_code=500, detail="Lỗi nội bộ khi nhận diện bóng thoại và OCR")


@app.post("/api/v1/inpaint")
async def api_inpaint(
    file: UploadFile = File(...),
    bubbles_json: str = Form("[]"),
    quality_mode: str = Form("fast"),
):
    contents = await _read_bounded_upload(file)
    img = await asyncio.to_thread(_decode_valid_image, contents)
    bubbles = _parse_json_param(bubbles_json, "bubbles_json") or []
    async with GPU_MANGA_SEMAPHORE:
        try:
            inpainted = await asyncio.to_thread(inpaint_bubbles, img, bubbles, quality_mode)
            ok, buf = cv2.imencode(".jpg", inpainted)
            b64 = base64.b64encode(buf).decode("utf-8") if ok else ""
            return {"status": "SUCCESS", "inpainted_image_base64": f"data:image/jpeg;base64,{b64}"}
        except Exception as e:
            print(f"[inpaint] Error: {e}")
            raise HTTPException(status_code=500, detail="Lỗi nội bộ khi xóa chữ và phục hồi nền")


@app.post("/api/v1/typeset")
async def api_typeset(
    file: UploadFile = File(...),
    bubbles_json: str = Form("[]"),
    target_lang: str = Form("vi"),
    text_style_json: Optional[str] = Form(None),
):
    contents = await _read_bounded_upload(file)
    img = await asyncio.to_thread(_decode_valid_image, contents)
    bubbles = _parse_json_param(bubbles_json, "bubbles_json") or []
    text_style = _parse_json_param(text_style_json, "text_style_json")
    async with TEXT_TYPESET_SEMAPHORE:
        try:
            final_pil = await asyncio.to_thread(typeset_image, img, bubbles, target_lang, text_style)
            out = io.BytesIO()
            final_pil.save(out, format="JPEG", quality=92)
            b64 = base64.b64encode(out.getvalue()).decode("utf-8")
            return {"status": "SUCCESS", "final_image_base64": f"data:image/jpeg;base64,{b64}", "bubbles": bubbles}
        except Exception as e:
            print(f"[typeset] Error: {e}")
            raise HTTPException(status_code=500, detail="Lỗi nội bộ khi chèn chữ vào khung thoại")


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
    img = await asyncio.to_thread(_decode_valid_image, contents)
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
            print(f"[process-page] Error: {e}")
            raise HTTPException(status_code=500, detail="Lỗi nội bộ khi xử lý dịch trang truyện")


class TranslateBatchRequest(BaseModel):
    pages_bubbles: List[List[Dict[str, Any]]]
    source_lang: str = "auto"
    target_lang: str = "vi"
    glossary: Optional[List[Dict[str, Any]]] = None


@app.post("/api/v1/translate-batch")
async def api_translate_batch(req: TranslateBatchRequest):
    """Dịch gộp văn bản tối đa 8 trang đã cache nền (Tầng Cache 1) trong 1 lượt LLM -> đổi ngôn ngữ 24 trang trong ~4-6s!"""
    async with TEXT_TYPESET_SEMAPHORE:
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
        imgs.append(await asyncio.to_thread(_decode_valid_image, contents))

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
            print(f"[process-batch] Error: {e}")
            raise HTTPException(status_code=500, detail="Lỗi nội bộ khi xử lý dịch lô trang truyện")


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
        async with TTS_CPU_SEMAPHORE:
            if cancel_event.is_set() or await request.is_disconnected():
                raise HTTPException(status_code=499, detail="Client disconnected")
            return await synthesize_tts(
                text=text,
                voice=req.voice,
                rate=req.rate,
                pitch=req.pitch,
                prefer_local=req.prefer_local,
                force_skip_tier=req.force_skip_tier,
                cancel_event=cancel_event,
            )
    except HTTPException:
        raise
    except asyncio.CancelledError:
        raise HTTPException(status_code=499, detail="Client disconnected")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"TTS multi-tier failed: {e}")
    finally:
        cancel_event.set()
        watcher.cancel()


class CrawlFetchHtmlRequest(BaseModel):
    url: str
    referer: str = ""
    cookie: str = ""
    user_agent: str = ""
    allow_playwright: bool = False


class CrawlChapterItem(BaseModel):
    url: str
    title: str = ""


class CrawlChaptersBatchRequest(BaseModel):
    chapters: List[CrawlChapterItem]
    story_type: int = 0
    referer: str = ""
    cookie: str = ""
    user_agent: str = ""
    custom_content_selector: str = ""
    concurrency: int = 8
    filter_banners: bool = True


@app.post("/api/v1/crawl/fetch-html")
async def api_crawl_fetch_html(req: CrawlFetchHtmlRequest):
    ok, reason = await asyncio.to_thread(crawl_is_safe_url, req.url)
    if not ok:
        raise HTTPException(status_code=403, detail=reason)
    async with CRAWLER_IO_SEMAPHORE:
        async with httpx.AsyncClient(http2=True, follow_redirects=False, verify=True) as client:
            html, status = await crawl_fetch_html_fast(
                client,
                req.url,
                referer=req.referer,
                cookie=req.cookie,
                user_agent=req.user_agent,
                allow_playwright=req.allow_playwright,
            )
            return {"ok": status == 200 and len(html) > 200, "status": status, "html": html}


@app.post("/api/v1/crawl/fetch-chapters-batch")
async def api_crawl_chapters_batch(req: CrawlChaptersBatchRequest):
    if not req.chapters or len(req.chapters) > 60:
        raise HTTPException(status_code=400, detail="Batch hỗ trợ từ 1 đến 60 chương mỗi lượt")
    payload = [{"url": c.url, "title": c.title} for c in req.chapters]
    async with CRAWLER_IO_SEMAPHORE:
        return await crawl_fetch_chapters_batch(
            chapters=payload,
            story_type=req.story_type,
            referer=req.referer,
            cookie=req.cookie,
            user_agent=req.user_agent,
            custom_content_selector=req.custom_content_selector,
            concurrency=req.concurrency,
            filter_banners=req.filter_banners,
        )


class CrawlPaginatedTocRequest(BaseModel):
    url: str
    referer: str = ""
    cookie: str = ""
    user_agent: str = ""
    max_pages: int = 12
    allow_playwright: bool = True


class MangaDexMetadataRequest(BaseModel):
    url: str
    lang: str = "vi"
    max_chapters: int = 0


class MangaDexChapterItem(BaseModel):
    id: str = ""
    url: str = ""
    title: str = ""


class MangaDexChaptersImagesRequest(BaseModel):
    chapters: List[MangaDexChapterItem]
    data_saver: bool = False


class LnCrawlInspectRequest(BaseModel):
    url: str
    max_chapters: int = 0
    allow_generic: bool = False


class LnCrawlFetchChaptersRequest(BaseModel):
    novel_url: str
    chapters: List[CrawlChapterItem]


@app.post("/api/v1/crawl/fetch-paginated-toc")
async def api_crawl_paginated_toc(req: CrawlPaginatedTocRequest):
    ok, reason = await asyncio.to_thread(crawl_is_safe_url, req.url)
    if not ok:
        raise HTTPException(status_code=403, detail=reason)
    async with CRAWLER_IO_SEMAPHORE:
        return await crawl_fetch_paginated_toc(
            start_url=req.url,
            referer=req.referer,
            cookie=req.cookie,
            user_agent=req.user_agent,
            max_pages=req.max_pages,
            allow_playwright=req.allow_playwright,
        )


@app.get("/api/v1/crawl/mangadex/search")
async def api_crawl_mangadex_search(q: str = "", lang: str = "vi", limit: int = 10):
    async with CRAWLER_IO_SEMAPHORE:
        items = await search_mangadex(query=q, lang=lang, limit=limit)
        return {"ok": True, "items": items}


@app.post("/api/v1/crawl/mangadex/metadata")
async def api_crawl_mangadex_metadata(req: MangaDexMetadataRequest):
    async with CRAWLER_IO_SEMAPHORE:
        return await get_mangadex_metadata(
            url_or_id=req.url,
            lang=req.lang,
            max_chapters=req.max_chapters,
        )


@app.post("/api/v1/crawl/mangadex/chapter-images")
async def api_crawl_mangadex_chapter_images(req: MangaDexChaptersImagesRequest):
    if not req.chapters or len(req.chapters) > 30:
        raise HTTPException(status_code=400, detail="Batch MangaDex hỗ trợ 1-30 chương mỗi lượt")
    payload = [{"id": c.id, "url": c.url, "title": c.title} for c in req.chapters]
    async with CRAWLER_IO_SEMAPHORE:
        return await fetch_mangadex_chapters_images(chapters=payload, data_saver=req.data_saver)


@app.post("/api/v1/crawl/lncrawl/inspect")
async def api_crawl_lncrawl_inspect(req: LnCrawlInspectRequest):
    ok, reason = await asyncio.to_thread(crawl_is_safe_url, req.url)
    if not ok:
        raise HTTPException(status_code=403, detail=reason)
    async with CRAWLER_IO_SEMAPHORE:
        return await inspect_lncrawl_novel(
            url=req.url,
            max_chapters=req.max_chapters,
            allow_generic=req.allow_generic,
        )


@app.post("/api/v1/crawl/lncrawl/fetch-chapters")
async def api_crawl_lncrawl_fetch_chapters(req: LnCrawlFetchChaptersRequest):
    ok, reason = await asyncio.to_thread(crawl_is_safe_url, req.novel_url)
    if not ok:
        raise HTTPException(status_code=403, detail=reason)
    if not req.chapters or len(req.chapters) > 40:
        raise HTTPException(status_code=400, detail="Batch lncrawl hỗ trợ 1-40 chương mỗi lượt")
    payload = [{"url": c.url, "title": c.title} for c in req.chapters]
    async with CRAWLER_IO_SEMAPHORE:
        return await fetch_lncrawl_chapters_batch(novel_url=req.novel_url, chapters=payload)


if __name__ == "__main__":
    dev_reload = os.getenv("AI_DEV_RELOAD", "0").strip() == "1"
    uvicorn.run("main:app", host="127.0.0.1", port=8001, reload=dev_reload)
