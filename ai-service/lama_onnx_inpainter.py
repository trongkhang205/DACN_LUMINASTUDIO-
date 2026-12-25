import gc
import os
import threading
import time
from typing import Optional

import cv2
import numpy as np
import onnxruntime as ort

from gpu_gate import gpu_job
from gpu_lock import (
    GPU_DML_LOCK,
    LAMA_GPU_LOCK,
    bootstrap_cuda_dlls,
    get_gpu_providers,
    gpu_run_lock,
)

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "manga_v11")
LAMA_ONNX_PATH = os.path.join(MODEL_DIR, "lama-manga-dynamic.onnx")

# [V27-EcoVRAM] Giữ LaMa ấm trên VRAM 3 phút (180s) khi dịch liên tục, sau đó tự xả VRAM/RAM để máy luôn nhẹ
IDLE_UNLOAD_SECONDS = float(os.getenv("LAMA_IDLE_UNLOAD_SECONDS", "180"))
MAX_CROP_SIDE = 512

_LAMA_SESS: Optional[ort.InferenceSession] = None
_LAMA_PROVIDER = "CPUExecutionProvider"
_LAMA_FAILED = False
_LAST_USED_MONO = 0.0
_WATCHER_STARTED = False


def is_lama_onnx_available() -> bool:
    return os.path.exists(LAMA_ONNX_PATH) and not _LAMA_FAILED


def is_lama_session_loaded() -> bool:
    return _LAMA_SESS is not None


def unload_lama_session() -> bool:
    """Giai phong LaMa ONNX khoi VRAM/RAM de nhuong GPU cho Animagine XL 4.0."""
    global _LAMA_SESS
    if _LAMA_SESS is None:
        return False
    with GPU_DML_LOCK:
        with LAMA_GPU_LOCK:
            if _LAMA_SESS is not None:
                _LAMA_SESS = None
                gc.collect()
                print("[MangaV13/LaMa] Released LaMa GPU session for memory rotation.")
                return True
    return False


def _idle_unload_loop():
    global _LAMA_SESS
    while True:
        time.sleep(30.0)
        if _LAMA_SESS is None:
            continue
        if (time.monotonic() - _LAST_USED_MONO) >= IDLE_UNLOAD_SECONDS:
            with GPU_DML_LOCK:
                with LAMA_GPU_LOCK:
                    if _LAMA_SESS is not None and (time.monotonic() - _LAST_USED_MONO) >= IDLE_UNLOAD_SECONDS:
                        _LAMA_SESS = None
                        gc.collect()
                        print(f"[MangaV13/LaMa] Auto-unloaded after {int(IDLE_UNLOAD_SECONDS)}s idle (RAM/VRAM released).")


@gpu_job("manga-init")
def _ensure_lama_loaded() -> Optional[ort.InferenceSession]:
    global _LAMA_SESS, _LAMA_PROVIDER, _LAMA_FAILED, _LAST_USED_MONO, _WATCHER_STARTED
    _LAST_USED_MONO = time.monotonic()
    if _LAMA_SESS is not None:
        return _LAMA_SESS
    if _LAMA_FAILED or not os.path.exists(LAMA_ONNX_PATH):
        return None

    with GPU_DML_LOCK:
        with LAMA_GPU_LOCK:
            if _LAMA_SESS is not None:
                _LAST_USED_MONO = time.monotonic()
                return _LAMA_SESS
            if _LAMA_FAILED or not os.path.exists(LAMA_ONNX_PATH):
                return None
            try:
                t0 = time.perf_counter()
                bootstrap_cuda_dlls()
                # Đọc bytes để tránh lỗi đường dẫn Windows có dấu Tiếng Việt
                with open(LAMA_ONNX_PATH, "rb") as f:
                    raw_bytes = f.read()

                provs = get_gpu_providers(prefer_gpu=True)
                primary = provs[0][0] if isinstance(provs[0], tuple) else provs[0]
                sess = None

                if primary == "CUDAExecutionProvider":
                    try:
                        opts = ort.SessionOptions()
                        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                        sess = ort.InferenceSession(raw_bytes, sess_options=opts, providers=provs)
                    except Exception as cuda_err:
                        print(f"[MangaV13/LaMa] CUDA fallback: {cuda_err}")

                if sess is None and primary == "DmlExecutionProvider":
                    try:
                        opts = ort.SessionOptions()
                        opts.enable_mem_pattern = False
                        opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
                        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                        sess = ort.InferenceSession(
                            raw_bytes,
                            sess_options=opts,
                            providers=["DmlExecutionProvider", "CPUExecutionProvider"],
                        )
                    except Exception as dml_err:
                        print(f"[MangaV11/LaMa] DirectML fallback to CPU: {dml_err}")

                if sess is None:
                    opts_cpu = ort.SessionOptions()
                    opts_cpu.intra_op_num_threads = 6
                    opts_cpu.inter_op_num_threads = 1
                    opts_cpu.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                    sess = ort.InferenceSession(raw_bytes, sess_options=opts_cpu, providers=["CPUExecutionProvider"])

                _LAMA_SESS = sess
                _LAMA_PROVIDER = sess.get_providers()[0]
                _LAST_USED_MONO = time.monotonic()
                if not _WATCHER_STARTED:
                    _WATCHER_STARTED = True
                    threading.Thread(target=_idle_unload_loop, daemon=True).start()
                print(
                    f"[MangaV13/LaMa] Loaded on {_LAMA_PROVIDER} in {(time.perf_counter()-t0)*1000:.0f}ms "
                    f"(auto-unload {int(IDLE_UNLOAD_SECONDS)}s)."
                )
                return _LAMA_SESS
            except Exception as e:
                _LAMA_FAILED = True
                print(f"[MangaV13/LaMa] Load failed: {e}")
                return None


def warmup_lama_256_sync():
    """Biên dịch sẵn CẢ 2 shader DirectML (256x256 & 512x512) trên RTX 4060 tuần tự dưới GPU_DML_LOCK (xóa khựng 0.92s lô đầu, 0% race!)."""
    global _LAST_USED_MONO
    sess = _ensure_lama_loaded()
    if sess is None:
        return
    try:
        for side in (256, 512):
            dummy_img = np.zeros((1, 3, side, side), dtype=np.float32)
            dummy_msk = np.zeros((1, 1, side, side), dtype=np.float32)
            with gpu_run_lock(_LAMA_PROVIDER, LAMA_GPU_LOCK):
                _LAST_USED_MONO = time.monotonic()
                sess.run(None, {"image": dummy_img, "mask": dummy_msk})
        print(f"[MangaV13/LaMa] 256x256 + 512x512 {_LAMA_PROVIDER} kernels warmed & ready (~47ms / ~93ms).")
    except Exception as e:
        print(f"[MangaV12.3/LaMa] Warmup skipped: {e}")


def warmup_lama_256_background():
    """Giữ tương thích cũ: khởi chạy warmup LaMa trong luồng nền."""
    def _warm():
        time.sleep(2.5)
        warmup_lama_256_sync()

    threading.Thread(target=_warm, daemon=True).start()


def unload_lama_now():
    """Giải phóng tức thì session LaMa (giữ đúng thứ tự khóa GPU_DML_LOCK -> LAMA_GPU_LOCK tránh deadlock)."""
    global _LAMA_SESS
    with GPU_DML_LOCK:
        with LAMA_GPU_LOCK:
            _LAMA_SESS = None
            gc.collect()


def inpaint_crop_lama(
    img_bgr: np.ndarray,
    mask_u8_full: np.ndarray,
    x1: int,
    y1: int,
    x2: int,
    y2: int,
    context_pad: int = 64,
) -> Optional[np.ndarray]:
    """
    V12 Fixed-Bucket LaMa-Manga Dynamic ONNX trên RTX 4060 DirectML (~50-70ms/crop!):
    - Khóa cứng về đúng 2 kích thước bucket `256x256` hoặc `512x512` -> DirectML KHÔNG biên dịch lại shader DX12!
    - Chỉ hòa trộn alpha trong phạm vi mask -> bảo toàn 100% độ sắc nét của nét tranh bên ngoài.
    """
    sess = _ensure_lama_loaded()
    if sess is None:
        return None

    h, w = img_bgr.shape[:2]
    cx1 = max(0, x1 - context_pad)
    cy1 = max(0, y1 - context_pad)
    cx2 = min(w, x2 + context_pad)
    cy2 = min(h, y2 + context_pad)
    cw, ch = cx2 - cx1, cy2 - cy1
    if cw < 16 or ch < 16:
        return None

    crop_bgr = img_bgr[cy1:cy2, cx1:cx2]
    crop_mask = mask_u8_full[cy1:cy2, cx1:cx2]
    if not np.any(crop_mask > 127):
        return None

    # Khóa cố định 2 bucket (256 hoặc 512) để DirectML tái sử dụng shader tức thì (~60ms thay vì ~486ms!)
    bucket = 256 if max(cw, ch) <= 300 else 512
    scale = min(1.0, float(bucket) / max(cw, ch))
    rw = max(16, min(bucket, int(round(cw * scale))))
    rh = max(16, min(bucket, int(round(ch * scale))))

    work_rgb = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB)
    work_msk = (crop_mask > 127).astype(np.uint8) * 255
    if scale < 1.0:
        work_rgb = cv2.resize(work_rgb, (rw, rh), interpolation=cv2.INTER_AREA)
        work_msk = cv2.resize(work_msk, (rw, rh), interpolation=cv2.INTER_NEAREST)

    pad_r = bucket - rw
    pad_b = bucket - rh
    if pad_r > 0 or pad_b > 0:
        work_rgb = cv2.copyMakeBorder(work_rgb, 0, pad_b, 0, pad_r, cv2.BORDER_REFLECT_101)
        work_msk = cv2.copyMakeBorder(work_msk, 0, pad_b, 0, pad_r, cv2.BORDER_CONSTANT, value=0)

    inp_img = np.transpose(work_rgb.astype(np.float32) / 255.0, (2, 0, 1))[None, ...]
    inp_msk = (work_msk.astype(np.float32) / 255.0)[None, None, ...]

    try:
        # [V34-B29] Nạp session TRƯỚC khi giữ LAMA_GPU_LOCK để tránh lock inversion (LAMA_GPU_LOCK -> GPU_DML_LOCK) gây deadlock!
        if _LAMA_SESS is None:
            sess = _ensure_lama_loaded()
            if sess is None:
                return None
        with gpu_run_lock(_LAMA_PROVIDER, LAMA_GPU_LOCK):
            global _LAST_USED_MONO
            sess = _LAMA_SESS
            if sess is None:
                return None
            _LAST_USED_MONO = time.monotonic()
            out = sess.run(None, {"image": inp_img, "mask": inp_msk})[0]
    except Exception as e:
        print(f"[MangaV13/LaMa] Inference error: {e}")
        return None

    out_rgb = np.transpose(out[0], (1, 2, 0))[:rh, :rw]
    if float(np.max(out_rgb)) <= 1.5:
        out_rgb = np.clip(out_rgb * 255.0, 0, 255).astype(np.uint8)
    else:
        out_rgb = np.clip(out_rgb, 0, 255).astype(np.uint8)

    if scale < 1.0:
        out_rgb = cv2.resize(out_rgb, (cw, ch), interpolation=cv2.INTER_CUBIC)

    out_bgr = cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR)

    # Chỉ thay thế pixel bên trong mask với viền chuyển mượt hẹp 1px -> giữ 100% độ sắc nét đường tốc độ & screentone xung quanh!
    alpha = cv2.GaussianBlur((crop_mask > 127).astype(np.float32), (3, 3), 0)
    alpha = np.clip(alpha * 1.65, 0.0, 1.0)[:, :, None]
    blended = crop_bgr.astype(np.float32) * (1.0 - alpha) + out_bgr.astype(np.float32) * alpha
    blended_u8 = np.clip(blended, 0, 255).astype(np.uint8)

    # Cắt lại đúng vùng [y1:y2, x1:x2]
    ly1, ly2 = y1 - cy1, y2 - cy1
    lx1, lx2 = x1 - cx1, x2 - cx1
    return blended_u8[ly1:ly2, lx1:lx2]
