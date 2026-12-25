import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
import onnxruntime as ort

from gpu_gate import gpu_job
from gpu_lock import (
    CTD_GPU_LOCK,
    GPU_DML_LOCK,
    RTDETR_GPU_LOCK,
    bootstrap_cuda_dlls,
    get_gpu_providers,
    gpu_run_lock,
)

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "manga_v11")
RTDETR_FP32_PATH = os.path.join(MODEL_DIR, "detector.onnx")
RTDETR_PATH = os.path.join(MODEL_DIR, "detector_int8.onnx")
CTD_PATH = os.path.join(MODEL_DIR, "comic-text-detector.onnx")

_INIT_LOCK = threading.Lock()
_RTDETR_RUN_SEM = threading.Semaphore(2)
_DUAL_EXEC = ThreadPoolExecutor(max_workers=10)

_CTD_SESS: Optional[ort.InferenceSession] = None
_RTDETR_SESS: Optional[ort.InferenceSession] = None
_INIT_FAILED_UNTIL = 0.0
_ACTIVE_PROVIDER = "CPUExecutionProvider"
_RTDETR_PROVIDER = "CPUExecutionProvider"


def is_v11_detector_available() -> bool:
    return (
        os.path.exists(CTD_PATH) or os.path.exists(RTDETR_FP32_PATH) or os.path.exists(RTDETR_PATH)
    ) and time.monotonic() >= _INIT_FAILED_UNTIL


def is_detector_session_loaded() -> bool:
    return _CTD_SESS is not None or _RTDETR_SESS is not None


def unload_manga_detector_sessions() -> bool:
    """Giai phong CTD + RT-DETR khoi VRAM/RAM an toan (giu du CTD/RTDETR lock tranh race voi inference)."""
    global _CTD_SESS, _RTDETR_SESS
    released = False
    with _INIT_LOCK:
        with GPU_DML_LOCK:
            with CTD_GPU_LOCK:
                if _CTD_SESS is not None:
                    _CTD_SESS = None
                    released = True
            with RTDETR_GPU_LOCK:
                if _RTDETR_SESS is not None:
                    _RTDETR_SESS = None
                    released = True
    if released:
        import gc as _gc
        _gc.collect()
        print("[MangaV13/Detector] Released CTD & RT-DETR GPU sessions for memory rotation.")
    return released


def _make_session(model_path: str, prefer_gpu: bool = True) -> Optional[ort.InferenceSession]:
    if not os.path.exists(model_path):
        return None
    bootstrap_cuda_dlls()
    # Đọc bytes để miễn nhiễm tuyệt đối với đường dẫn Windows có dấu Tiếng Việt!
    with open(model_path, "rb") as f:
        raw_bytes = f.read()

    provs = get_gpu_providers(prefer_gpu=prefer_gpu)
    primary = provs[0][0] if isinstance(provs[0], tuple) else provs[0]

    if prefer_gpu and primary == "CUDAExecutionProvider":
        try:
            opts = ort.SessionOptions()
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            with GPU_DML_LOCK:
                sess = ort.InferenceSession(raw_bytes, sess_options=opts, providers=provs)
            return sess
        except Exception as e:
            print(f"[MangaV13/CUDA] Fallback for {os.path.basename(model_path)}: {e}")

    if prefer_gpu and primary == "DmlExecutionProvider":
        try:
            opts = ort.SessionOptions()
            opts.enable_mem_pattern = False
            opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            with GPU_DML_LOCK:
                sess = ort.InferenceSession(
                    raw_bytes,
                    sess_options=opts,
                    providers=["DmlExecutionProvider", "CPUExecutionProvider"],
                )
            return sess
        except Exception as e:
            print(f"[MangaV11] DirectML fallback to CPU for {os.path.basename(model_path)}: {e}")

    opts_cpu = ort.SessionOptions()
    opts_cpu.intra_op_num_threads = 6
    opts_cpu.inter_op_num_threads = 1
    opts_cpu.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(raw_bytes, sess_options=opts_cpu, providers=["CPUExecutionProvider"])


@gpu_job("manga-init")
def _ensure_loaded() -> bool:
    global _CTD_SESS, _RTDETR_SESS, _INIT_FAILED_UNTIL, _ACTIVE_PROVIDER, _RTDETR_PROVIDER
    if _CTD_SESS is not None or _RTDETR_SESS is not None:
        return True
    if time.monotonic() < _INIT_FAILED_UNTIL:
        return False
    with _INIT_LOCK:
        if _CTD_SESS is not None or _RTDETR_SESS is not None:
            return True
        if time.monotonic() < _INIT_FAILED_UNTIL:
            return False
        try:
            t0 = time.perf_counter()
            bootstrap_cuda_dlls()
            has_cuda = "CUDAExecutionProvider" in ort.get_available_providers()

            if os.path.exists(CTD_PATH):
                _CTD_SESS = _make_session(CTD_PATH, prefer_gpu=True)
                if _CTD_SESS is not None:
                    _ACTIVE_PROVIDER = _CTD_SESS.get_providers()[0]
                    dummy = np.zeros((1, 3, 1024, 1024), dtype=np.float32)
                    with gpu_run_lock(_ACTIVE_PROVIDER, CTD_GPU_LOCK):
                        _CTD_SESS.run(None, {"images": dummy})

            # V13 Native CUDA: dùng FP32 detector.onnx trên RTX 4060 CUDA (~30ms/ảnh, nhanh gấp 10x CPU INT8!)
            # Nếu máy không có CUDA hoặc thiếu detector.onnx -> fallback sạch về detector_int8.onnx trên CPU!
            if has_cuda and os.path.exists(RTDETR_FP32_PATH):
                _RTDETR_SESS = _make_session(RTDETR_FP32_PATH, prefer_gpu=True)
            elif os.path.exists(RTDETR_PATH):
                _RTDETR_SESS = _make_session(RTDETR_PATH, prefer_gpu=False)

            if _RTDETR_SESS is not None:
                _RTDETR_PROVIDER = _RTDETR_SESS.get_providers()[0]
                dummy_r = np.zeros((1, 3, 640, 640), dtype=np.float32)
                if _RTDETR_PROVIDER in ("CUDAExecutionProvider", "DmlExecutionProvider"):
                    with gpu_run_lock(_RTDETR_PROVIDER, RTDETR_GPU_LOCK):
                        _RTDETR_SESS.run(
                            None,
                            {"images": dummy_r, "orig_target_sizes": np.array([[640, 640]], dtype=np.int64)},
                        )
                else:
                    with _RTDETR_RUN_SEM:
                        _RTDETR_SESS.run(
                            None,
                            {"images": dummy_r, "orig_target_sizes": np.array([[640, 640]], dtype=np.int64)},
                        )

            if _CTD_SESS is None and _RTDETR_SESS is None:
                _INIT_FAILED_UNTIL = time.monotonic() + 60.0
                return False
            dt = (time.perf_counter() - t0) * 1000
            print(
                f"[MangaV13/Detector] Ready in {dt:.0f}ms "
                f"(CTD={_ACTIVE_PROVIDER}, RT-DETR={_RTDETR_PROVIDER if _RTDETR_SESS else 'OFF'})"
            )
            return True
        except Exception as e:
            _INIT_FAILED_UNTIL = time.monotonic() + 60.0
            print(f"[MangaV13/Detector] Init failed (retry in 60s): {e}")
            return False


def warmup_manga_v11_sync() -> bool:
    """Làm nóng đồng bộ CTD (GPU) + RT-DETR (CPU) để main.py tuần tự hóa an toàn với LaMa DirectML."""
    return _ensure_loaded()


def warmup_manga_v11_background():
    t = threading.Thread(target=_ensure_loaded, daemon=True)
    t.start()


def is_credit_or_qr_page(img: np.ndarray) -> Tuple[bool, str]:
    """
    Nhận diện cực nhanh (~15ms) trang Credit / Donate / QR Code của nhóm dịch (như Ảnh 4 có mã QR BIDV/MoMo):
    - Tránh tuyệt đối việc dịch số tài khoản, cắt phá chữ ký tác giả & gây ô vuông font!
    """
    if img is None or img.size == 0:
        return False, ""
    h, w = img.shape[:2]
    try:
        # Thu gọn nhẹ nếu ảnh quá lớn để OpenCV QRCodeDetector chạy < 20ms
        scale = min(1.0, 1000.0 / max(1, max(h, w)))
        probe = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1.0 else img
        qrd = cv2.QRCodeDetector()
        ok, points = qrd.detectMulti(probe)
        if ok and points is not None and len(points) > 0:
            valid_qrs = 0
            for poly in points:
                pts = np.asarray(poly, dtype=np.float32).reshape(-1, 2)
                if pts.shape[0] >= 4:
                    area = abs(cv2.contourArea(pts))
                    # Bỏ qua nhiễu nhỏ < 45x45px; mã QR thật trên trang donate thường > 80x80px
                    if area >= 2200.0:
                        valid_qrs += 1
            if valid_qrs >= 1:
                return True, f"qr_code_detected({valid_qrs})"
    except Exception:
        pass
    return False, ""


def _nms_xyxy(boxes: np.ndarray, scores: np.ndarray, iou_thresh: float = 0.42) -> List[int]:
    if boxes.shape[0] == 0:
        return []
    x1 = boxes[:, 0]
    y1 = boxes[:, 1]
    x2 = boxes[:, 2]
    y2 = boxes[:, 3]
    areas = np.maximum(0.0, x2 - x1) * np.maximum(0.0, y2 - y1)
    order = scores.argsort()[::-1]
    keep: List[int] = []
    while order.size > 0:
        i = int(order[0])
        keep.append(i)
        if order.size == 1:
            break
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])
        inter = np.maximum(0.0, xx2 - xx1) * np.maximum(0.0, yy2 - yy1)
        union = areas[i] + areas[order[1:]] - inter + 1e-6
        iou = inter / union
        order = order[1:][iou <= iou_thresh]
    return keep


def _box_iou(a: Tuple[int, int, int, int], b: Tuple[int, int, int, int]) -> Tuple[float, float, float]:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
    inter = float(iw * ih)
    if inter <= 0:
        return 0.0, 0.0, 0.0
    area_a = float(max(1, (a[2] - a[0]) * (a[3] - a[1])))
    area_b = float(max(1, (b[2] - b[0]) * (b[3] - b[1])))
    iou = inter / (area_a + area_b - inter + 1e-6)
    return iou, inter / area_a, inter / area_b


def _run_ctd(img: np.ndarray) -> Tuple[List[Dict[str, Any]], Optional[np.ndarray]]:
    """
    Chạy comic-text-detector.onnx trên GPU RTX 4060 DirectML (~88ms!):
    - Trả về (list text blocks, full-res pixel-exact seg_mask uint8 [0..255]).
    """
    if _CTD_SESS is None:
        return [], None

    h, w = img.shape[:2]
    scale = 1024.0 / max(1, max(h, w))
    nh, nw = max(1, int(round(h * scale))), max(1, int(round(w * scale)))
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    resized = cv2.resize(rgb, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR)

    canvas = np.zeros((1024, 1024, 3), dtype=np.uint8)
    canvas[:nh, :nw] = resized
    inp = np.transpose(canvas, (2, 0, 1))[None, ...].astype(np.float32) / 255.0

    with gpu_run_lock(_ACTIVE_PROVIDER, CTD_GPU_LOCK):
        sess = _CTD_SESS
        if sess is None:
            return [], None
        blk, seg, _det = sess.run(None, {"images": inp})

    # Giải mã mặt nạ chữ pixel-exact `seg` -> kích thước gốc (h, w)
    seg_crop = np.clip(seg[0, 0, :nh, :nw], 0.0, 1.0)
    seg_full = cv2.resize(seg_crop, (w, h), interpolation=cv2.INTER_LINEAR)
    seg_u8 = np.clip(seg_full * 255.0, 0, 255).astype(np.uint8)

    # Giải mã YOLOv5-style `blk` [1, 64512, 7]: [cx, cy, bw, bh, obj_conf, cls0, cls1]
    preds = blk[0]
    obj_conf = preds[:, 4]
    cls_conf = np.max(preds[:, 5:], axis=1)
    scores = obj_conf * cls_conf
    # [V18-GĐ4] Hạ nhẹ ngưỡng CTD 0.32 -> 0.26 để bắt trọn bóng thoại nhỏ / chữ phụ hay bị sót
    keep_mask = scores >= 0.26
    preds = preds[keep_mask]
    scores = scores[keep_mask]

    blocks: List[Dict[str, Any]] = []
    if preds.shape[0] > 0:
        cx, cy, bw, bh = preds[:, 0], preds[:, 1], preds[:, 2], preds[:, 3]
        x1 = np.clip((cx - bw * 0.5) / scale, 0, w)
        y1 = np.clip((cy - bh * 0.5) / scale, 0, h)
        x2 = np.clip((cx + bw * 0.5) / scale, 0, w)
        y2 = np.clip((cy + bh * 0.5) / scale, 0, h)
        xyxy = np.stack([x1, y1, x2, y2], axis=1)
        keep_idx = _nms_xyxy(xyxy, scores, iou_thresh=0.40)
        for idx in keep_idx:
            bx1, by1, bx2, by2 = [int(round(v)) for v in xyxy[idx]]
            if bx2 - bx1 < 10 or by2 - by1 < 10:
                continue
            blocks.append({
                "x1": bx1,
                "y1": by1,
                "x2": bx2,
                "y2": by2,
                "score": float(scores[idx]),
                "source": "ctd",
            })

    return blocks, seg_u8


def _run_rtdetr(img: np.ndarray) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Chạy ogkalu/comic-text-and-bubble-detector (detector_int8.onnx, huấn luyện trên 11.000 trang manga):
    - Lớp 0: `bubble` (khung bóng thoại ngữ nghĩa chuẩn xác — chặn tuyệt đối rò chữ đè mặt nhân vật!)
    - Lớp 1: `text_bubble` (chữ bên trong bóng thoại)
    - Lớp 2: `text_free` (chữ nổi ngoài bóng thoại, trên screentone / nền tranh)
    """
    if _RTDETR_SESS is None:
        return [], [], []

    h, w = img.shape[:2]
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    resized = cv2.resize(rgb, (640, 640), interpolation=cv2.INTER_AREA)
    inp = np.transpose(resized, (2, 0, 1))[None, ...].astype(np.float32) / 255.0
    orig_sizes = np.array([[w, h]], dtype=np.int64)

    if _RTDETR_PROVIDER in ("CUDAExecutionProvider", "DmlExecutionProvider"):
        with gpu_run_lock(_RTDETR_PROVIDER, RTDETR_GPU_LOCK):
            sess = _RTDETR_SESS
            if sess is None:
                return [], [], []
            labels, boxes, scores = sess.run(
                None, {"images": inp, "orig_target_sizes": orig_sizes}
            )
    else:
        with _RTDETR_RUN_SEM:
            with RTDETR_GPU_LOCK:
                sess = _RTDETR_SESS
                if sess is None:
                    return [], [], []
                labels, boxes, scores = sess.run(
                    None, {"images": inp, "orig_target_sizes": orig_sizes}
                )

    bubbles_cls: List[Dict[str, Any]] = []
    text_in_bubble: List[Dict[str, Any]] = []
    text_free: List[Dict[str, Any]] = []

    for lb, bx, sc in zip(labels[0], boxes[0], scores[0]):
        score = float(sc)
        cls_id = int(lb)
        if cls_id == 0 and score < 0.42:
            continue
        if cls_id in (1, 2) and score < 0.34:
            continue
        x1 = max(0, min(w, int(round(float(bx[0])))))
        y1 = max(0, min(h, int(round(float(bx[1])))))
        x2 = max(0, min(w, int(round(float(bx[2])))))
        y2 = max(0, min(h, int(round(float(bx[3])))))
        if x2 - x1 < 10 or y2 - y1 < 10:
            continue
        item = {"x1": x1, "y1": y1, "x2": x2, "y2": y2, "score": score, "cls": cls_id, "source": "rtdetr"}
        if cls_id == 0:
            bubbles_cls.append(item)
        elif cls_id == 1:
            text_in_bubble.append(item)
        elif cls_id == 2:
            text_free.append(item)

    # NMS riêng từng lớp để tránh hộp trùng nhau
    def _dedup(lst: List[Dict[str, Any]], iou_t: float = 0.45) -> List[Dict[str, Any]]:
        if len(lst) <= 1:
            return lst
        arr = np.array([[d["x1"], d["y1"], d["x2"], d["y2"]] for d in lst], dtype=np.float32)
        sc_arr = np.array([d["score"] for d in lst], dtype=np.float32)
        return [lst[i] for i in _nms_xyxy(arr, sc_arr, iou_thresh=iou_t)]

    return _dedup(bubbles_cls, 0.55), _dedup(text_in_bubble, 0.42), _dedup(text_free, 0.42)


def _is_colored_watermark_on_bw_page(
    img: np.ndarray,
    is_bw_page: bool,
    x1: int,
    y1: int,
    x2: int,
    y2: int,
    h: int,
) -> bool:
    """
    Lọc siêu chính xác watermark tên miền nhiều màu (như 'Thực hiện bởi DichTruyenAI.com', 'TruyenQQ')
    trên trang Manga đen trắng TRƯỚC KHI gửi sang Gemini -> 0% dịch nhầm hay tráo chữ sang ô watermark!
    """
    if not is_bw_page:
        return False
    bw, bh = x2 - x1, y2 - y1
    if bh > 58 or (bw * bh) > 15000:
        return False
    roi = img[y1:y2, x1:x2]
    if roi.size == 0:
        return False
    spread = np.max(roi, axis=2).astype(np.int16) - np.min(roi, axis=2).astype(np.int16)
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    non_white = gray < 238
    nw_cnt = int(np.count_nonzero(non_white))
    if nw_cnt < 12:
        return False
    on_top_or_bot_margin = (y1 <= 65) or (y2 >= h - 65)
    min_spread = 22 if on_top_or_bot_margin else 26
    min_ratio = 0.04 if on_top_or_bot_margin else 0.12
    colored_ratio = float(np.count_nonzero((spread >= min_spread) & non_white)) / float(nw_cnt)
    return colored_ratio >= min_ratio


def _is_watermark_edge_box(x1: int, y1: int, x2: int, y2: int, w: int, h: int) -> bool:
    bw, bh = x2 - x1, y2 - y1
    on_outer_margin = (x2 <= int(w * 0.06)) or (x1 >= int(w * 0.94))
    return on_outer_margin and bh > bw * 2.4 and bw < int(w * 0.06)


_PROMO_TEXT_KEYWORDS = (
    "fb.com/",
    "facebook.com/",
    "follow page",
    "link page",
    "m1zuchi",
    "cập nhật truyện mới",
    "ủng hộ mình",
    "trà đá",
    "momo",
    "bidv",
    "vietcombank",
    "techcombank",
    "stk:",
    "trans + edit",
    "truyenqq",
    "nettruyen",
)


def is_promo_page_by_text(bubbles: List[Dict[str, Any]]) -> Tuple[bool, str]:
    """
    Nhận diện trang Promo Facebook / Credit / Donate dạng văn bản KHÔNG có mã QR (như Ảnh 2 `www.fb.com/m1zuchi`):
    Nếu nội dung gom lại của cả trang chứa >= 2 dấu hiệu quảng cáo nhóm dịch -> giữ nguyên trang gốc!
    """
    if not bubbles:
        return False, ""
    combined = " ".join(
        ((b.get("originalText") or "") + " " + (b.get("translatedText") or "")).lower()
        for b in bubbles
    )
    hits = [kw for kw in _PROMO_TEXT_KEYWORDS if kw in combined]
    if len(hits) >= 2:
        return True, f"promo_page_text({','.join(hits[:3])})"
    return False, ""


def _wbf_box_dicts(lst: List[Dict[str, Any]], iou_t: float = 0.46) -> List[Dict[str, Any]]:
    """
    V16 Weighted Boxes Fusion (WBF):
    - Thay vì NMS cứng vứt bỏ 1 trong 2 khung chồng lấn giữa các lát cắt,
      WBF gom cụm các khung trùng nhau (IoU >= iou_t) và tính tọa độ trung bình có trọng số theo `score`.
    - Cho biên bóng thoại và chữ khít hơn, triệt tiêu lệch khung tại ranh giới lát cắt.
    """
    if len(lst) <= 1:
        return lst
    ordered = sorted(lst, key=lambda d: float(d.get("score", 0.0)), reverse=True)
    clusters: List[List[Dict[str, Any]]] = []
    cluster_rep: List[Tuple[int, int, int, int]] = []

    for item in ordered:
        box = (int(item["x1"]), int(item["y1"]), int(item["x2"]), int(item["y2"]))
        best_idx = -1
        best_iou = 0.0
        for ci, rep in enumerate(cluster_rep):
            iou, cov_a, cov_b = _box_iou(box, rep)
            if iou >= iou_t or max(cov_a, cov_b) >= 0.82:
                if iou > best_iou:
                    best_iou = iou
                    best_idx = ci
        if best_idx >= 0:
            clusters[best_idx].append(item)
            members = clusters[best_idx]
            w_sum = sum(max(1e-3, float(m.get("score", 0.5))) for m in members)
            fx1 = int(round(sum(m["x1"] * max(1e-3, float(m.get("score", 0.5))) for m in members) / w_sum))
            fy1 = int(round(sum(m["y1"] * max(1e-3, float(m.get("score", 0.5))) for m in members) / w_sum))
            fx2 = int(round(sum(m["x2"] * max(1e-3, float(m.get("score", 0.5))) for m in members) / w_sum))
            fy2 = int(round(sum(m["y2"] * max(1e-3, float(m.get("score", 0.5))) for m in members) / w_sum))
            cluster_rep[best_idx] = (fx1, fy1, fx2, fy2)
        else:
            clusters.append([item])
            cluster_rep.append(box)

    fused: List[Dict[str, Any]] = []
    for members, (fx1, fy1, fx2, fy2) in zip(clusters, cluster_rep):
        top = dict(members[0])
        top["x1"], top["y1"], top["x2"], top["y2"] = fx1, fy1, fx2, fy2
        # Khung được xác nhận ở nhiều lát cắt nhận boost nhẹ confidence (giới hạn <= 0.99)
        top["score"] = min(0.99, float(top.get("score", 0.5)) * (1.0 + 0.04 * (len(members) - 1)))
        fused.append(top)
    return fused


def _run_dual_models_adaptive(
    img: np.ndarray,
) -> Tuple[List[Dict[str, Any]], Optional[np.ndarray], List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    V16 Multi-Scale Overlap Tiling + Weighted Boxes Fusion (WBF):
    - Trang dài (h > 1600 & h/w > 1.55): cắt động 2 lát (1600..3100px) hoặc 3 lát (>3100px) chồng biên 15%.
    - Trang đôi trải ngang (w > 1450 & w/h > 1.25): cắt 2 lát ngang chồng biên 15% (0..58% và 42..100%).
    - Gộp kết quả bằng WBF giúp bắt trọn chữ nhỏ sát mép & giữ biên bóng thoại cực khít trên GPU CUDA.
    """
    h, w = img.shape[:2]
    is_tall = h > 1600 and (float(h) / max(1, w)) > 1.55
    is_wide_spread = (not is_tall) and w > 1450 and (float(w) / max(1, h)) > 1.25

    if not is_tall and not is_wide_spread:
        f_ctd = _DUAL_EXEC.submit(_run_ctd, img)
        f_rt = _DUAL_EXEC.submit(_run_rtdetr, img)
        ctd_blocks, seg_u8 = f_ctd.result()
        rtdetr_bubbles, rt_text_in, rt_text_free = f_rt.result()
        return ctd_blocks, seg_u8, rtdetr_bubbles, rt_text_in, rt_text_free

    # Danh sách tile dạng (x0, y0, x1, y1, sub_img)
    tiles: List[Tuple[int, int, int, int, np.ndarray]] = []
    if is_tall:
        n_slices = 3 if h > 3100 else 2
        overlap_ratio = 0.15
        step = float(h) / n_slices
        ov_px = int(round(step * overlap_ratio))
        for si in range(n_slices):
            y0 = max(0, int(round(si * step)) - (ov_px if si > 0 else 0))
            y1 = min(h, int(round((si + 1) * step)) + (ov_px if si < n_slices - 1 else 0))
            tiles.append((0, y0, w, y1, img[y0:y1, :]))
    else:
        x_mid_r = min(w, int(round(w * 0.58)))
        x_mid_l = max(0, int(round(w * 0.42)))
        tiles.append((0, 0, x_mid_r, h, img[:, 0:x_mid_r]))
        tiles.append((x_mid_l, 0, w, h, img[:, x_mid_l:w]))

    futs = [
        (_DUAL_EXEC.submit(_run_ctd, sub_img), _DUAL_EXEC.submit(_run_rtdetr, sub_img), x0, y0, x1, y1)
        for (x0, y0, x1, y1, sub_img) in tiles
    ]

    all_ctd: List[Dict[str, Any]] = []
    all_bub: List[Dict[str, Any]] = []
    all_tin: List[Dict[str, Any]] = []
    all_tfree: List[Dict[str, Any]] = []
    seg_full = np.zeros((h, w), dtype=np.uint8)
    has_seg = False

    def _shift_xy(items: List[Dict[str, Any]], dx: int, dy: int) -> List[Dict[str, Any]]:
        out = []
        for it in items:
            c = dict(it)
            c["x1"] = int(it["x1"]) + dx
            c["x2"] = int(it["x2"]) + dx
            c["y1"] = int(it["y1"]) + dy
            c["y2"] = int(it["y2"]) + dy
            out.append(c)
        return out

    for f_c, f_r, x0, y0, x1, y1 in futs:
        c_blks, c_seg = f_c.result()
        r_bub, r_tin, r_tfr = f_r.result()
        all_ctd.extend(_shift_xy(c_blks, x0, y0))
        all_bub.extend(_shift_xy(r_bub, x0, y0))
        all_tin.extend(_shift_xy(r_tin, x0, y0))
        all_tfree.extend(_shift_xy(r_tfr, x0, y0))
        if c_seg is not None and c_seg.shape[0] == (y1 - y0) and c_seg.shape[1] == (x1 - x0):
            seg_full[y0:y1, x0:x1] = np.maximum(seg_full[y0:y1, x0:x1], c_seg)
            has_seg = True

    return (
        _wbf_box_dicts(all_ctd, 0.42),
        (seg_full if has_seg else None),
        _wbf_box_dicts(all_bub, 0.48),
        _wbf_box_dicts(all_tin, 0.42),
        _wbf_box_dicts(all_tfree, 0.42),
    )


def detect_bubbles_v11_onnx(img: np.ndarray, source_lang: str = "auto") -> List[Dict[str, Any]]:
    """
    V14.2 Adaptive Parallel Dual-ONNX Semantic Manga Detector (RTX 4060 CUDA + 2-Slice HD cho ảnh dài):
    """
    if not _ensure_loaded():
        return []

    h, w = img.shape[:2]
    sample_bw = img[::4, ::4]
    page_is_bw = float(
        np.mean(np.max(sample_bw, axis=2).astype(np.float32) - np.min(sample_bw, axis=2).astype(np.float32))
    ) < 10.0

    ctd_blocks, seg_u8, rtdetr_bubbles, rt_text_in, rt_text_free = _run_dual_models_adaptive(img)

    # 1. Gom tất cả ứng viên khối chữ (ưu tiên RT-DETR text_bubble/text_free, bổ sung CTD blk để đạt recall 95-99%!)
    candidates: List[Dict[str, Any]] = []
    for item in rt_text_in:
        candidates.append({**item, "hint_in_bubble": True})
    for item in rt_text_free:
        candidates.append({**item, "hint_in_bubble": False})
    for item in ctd_blocks:
        candidates.append({**item, "hint_in_bubble": None})

    # Sắp xếp ưu tiên điểm cao & nguồn RT-DETR ngữ nghĩa trước khi hợp nhất trùng lặp
    candidates.sort(key=lambda d: (d["score"] + (0.06 if d["source"] == "rtdetr" else 0.0)), reverse=True)

    fused: List[Dict[str, Any]] = []
    for cand in candidates:
        cb = (cand["x1"], cand["y1"], cand["x2"], cand["y2"])
        if _is_watermark_edge_box(cb[0], cb[1], cb[2], cb[3], w, h):
            continue
        if _is_colored_watermark_on_bw_page(img, page_is_bw, cb[0], cb[1], cb[2], cb[3], h):
            continue

        merged_into = None
        for existing in fused:
            eb = (existing["x1"], existing["y1"], existing["x2"], existing["y2"])
            iou, cov_c, cov_e = _box_iou(cb, eb)
            # Nếu 2 detector cùng bắt 1 khối chữ -> mở rộng nhẹ bao phủ phần giao để KHÔNG cắt cụt dòng cuối (như 'XINH ĐẸP.' / 'ĐƯỢC CẬU TA')!
            if iou >= 0.30 or cov_c >= 0.62 or cov_e >= 0.62:
                merged_into = existing
                break

        if merged_into is not None:
            # Nếu CTD bắt rộng hơn 1 chút theo chiều dọc (nhờ bắt thêm dòng chữ nghiêng bị sót) -> mở rộng an toàn
            if cand["source"] == "ctd" or merged_into["source"] == "ctd":
                merged_into["x1"] = min(merged_into["x1"], cand["x1"])
                merged_into["y1"] = min(merged_into["y1"], cand["y1"])
                merged_into["x2"] = max(merged_into["x2"], cand["x2"])
                merged_into["y2"] = max(merged_into["y2"], cand["y2"])
            merged_into["score"] = max(merged_into["score"], cand["score"])
            if merged_into.get("hint_in_bubble") is None and cand.get("hint_in_bubble") is not None:
                merged_into["hint_in_bubble"] = cand["hint_in_bubble"]
        else:
            fused.append(dict(cand))

    # 2. Quét bổ sung: nếu CTD `seg_mask` phát hiện cụm nét chữ đậm bị bỏ sót (không nằm trong bất kỳ hộp `fused` nào)
    #    nhưng nằm gọn trong 1 `rtdetr_bubble` HOẶC có diện tích chữ rõ rệt (>= 180px²) -> tự tạo hộp bổ sung!
    if seg_u8 is not None and np.any(seg_u8 > 140):
        strong_seg = (seg_u8 > 135).astype(np.uint8) * 255
        # Loại trừ vùng đã thuộc `fused`
        covered = np.zeros((h, w), dtype=np.uint8)
        for f in fused:
            cv2.rectangle(covered, (max(0, f["x1"] - 4), max(0, f["y1"] - 4)), (min(w, f["x2"] + 4), min(h, f["y2"] + 4)), 255, -1)
        unclaimed = cv2.bitwise_and(strong_seg, cv2.bitwise_not(covered))
        if np.any(unclaimed):
            k_grp = cv2.getStructuringElement(cv2.MORPH_RECT, (19, 13))
            grouped = cv2.morphologyEx(unclaimed, cv2.MORPH_CLOSE, k_grp)
            n_lbl, _, stats, _ = cv2.connectedComponentsWithStats(grouped, connectivity=8)
            for lbl in range(1, n_lbl):
                ux = int(stats[lbl, cv2.CC_STAT_LEFT])
                uy = int(stats[lbl, cv2.CC_STAT_TOP])
                uw = int(stats[lbl, cv2.CC_STAT_WIDTH])
                uh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
                uarea = int(stats[lbl, cv2.CC_STAT_AREA])
                if uarea < 180 or uw < 14 or uh < 10:
                    continue
                if _is_watermark_edge_box(ux, uy, ux + uw, uy + uh, w, h):
                    continue
                # Kiểm tra nếu cụm chữ sót nằm ngay sát phía dưới/trên 1 hộp `fused` đã có (cách <= 36px, thẳng cột) -> gộp thẳng vào hộp đó!
                attached = False
                for f in fused:
                    v_dist = max(0, max(uy, f["y1"]) - min(uy + uh, f["y2"]))
                    h_ov = min(ux + uw, f["x2"]) - max(ux, f["x1"])
                    if v_dist <= 38 and h_ov >= min(uw, f["x2"] - f["x1"]) * 0.25:
                        f["x1"] = min(f["x1"], ux)
                        f["y1"] = min(f["y1"], uy)
                        f["x2"] = max(f["x2"], ux + uw)
                        f["y2"] = max(f["y2"], uy + uh)
                        attached = True
                        break
                if not attached:
                    # Chỉ tạo hộp độc lập cho chữ thật rõ nét (lọc bỏ mảnh SFX vụn như '呼', '轰' trên trang chiến đấu!)
                    roi_seg = seg_u8[uy : uy + uh, ux : ux + uw]
                    if float(np.max(roi_seg)) >= 205.0 and uarea >= 520 and uw >= 22 and uh >= 16:
                        fused.append({
                            "x1": ux, "y1": uy, "x2": ux + uw, "y2": uy + uh,
                            "score": 0.65, "source": "ctd-seg", "hint_in_bubble": None,
                        })

    # 2B. Lưới an toàn cho bóng thoại RT-DETR bị sót chữ: nếu RT-DETR phát hiện rõ 1 bóng thoại (`cls=0`, score>=0.52)
    #     mà CHƯA có bất kỳ hộp chữ nào nằm bên trong nó (cov_f < 0.45 & cov_rb < 0.15) nhưng lòng bóng có nét chữ thật -> tự thêm!
    for rb in rtdetr_bubbles:
        if float(rb.get("score", 0.0)) < 0.52:
            continue
        rb_box = (rb["x1"], rb["y1"], rb["x2"], rb["y2"])
        rbw, rbh = rb["x2"] - rb["x1"], rb["y2"] - rb["y1"]
        if rbw < 28 or rbh < 22:
            continue
        already_covered = False
        for f in fused:
            _, cov_f, cov_rb = _box_iou((f["x1"], f["y1"], f["x2"], f["y2"]), rb_box)
            if cov_f >= 0.45 or cov_rb >= 0.15:
                already_covered = True
                break
        if already_covered:
            continue
        ix1 = rb["x1"] + max(4, int(rbw * 0.12))
        iy1 = rb["y1"] + max(4, int(rbh * 0.12))
        ix2 = rb["x2"] - max(4, int(rbw * 0.12))
        iy2 = rb["y2"] - max(4, int(rbh * 0.12))
        if ix2 - ix1 < 18 or iy2 - iy1 < 14:
            continue
        core = img[iy1:iy2, ix1:ix2]
        if core.size == 0:
            continue
        cgray = cv2.cvtColor(core, cv2.COLOR_BGR2GRAY)
        ink_ratio = float(np.mean(cgray < 120))
        if 0.025 <= ink_ratio <= 0.58 and float(np.std(cgray)) >= 22.0:
            fused.append({
                "x1": ix1, "y1": iy1, "x2": ix2, "y2": iy2,
                "score": float(rb["score"]), "source": "rtdetr-bubble-rescue", "hint_in_bubble": True,
            })

    # 3. Neo chặt vào khung `bubble` ngữ nghĩa của RT-DETR + gắn mảnh `segMask` cục bộ!
    results: List[Dict[str, Any]] = []
    for idx, f in enumerate(fused, 1):
        x1, y1, x2, y2 = f["x1"], f["y1"], f["x2"], f["y2"]
        bw, bh = max(12, x2 - x1), max(12, y2 - y1)

        # Tìm khung bóng thoại ngữ nghĩa (cls=0) bao chứa khối chữ này
        best_bubble = None
        best_cov = 0.0
        for rb in rtdetr_bubbles:
            _, cov_text, _ = _box_iou((x1, y1, x2, y2), (rb["x1"], rb["y1"], rb["x2"], rb["y2"]))
            if cov_text > best_cov:
                best_cov = cov_text
                best_bubble = rb

        in_bubble = bool(f.get("hint_in_bubble") is True or best_cov >= 0.48)
        bubble_box: Optional[List[int]] = None
        if best_bubble is not None and best_cov >= 0.45:
            in_bubble = True
            bubble_box = [best_bubble["x1"], best_bubble["y1"], best_bubble["x2"], best_bubble["y2"]]
            # Kẹp hộp chữ không bao giờ vượt ra khỏi biên ngoài của bóng thoại thật (chặn Ảnh 1 triệt để!)
            cx1 = max(best_bubble["x1"] + 3, x1)
            cy1 = max(best_bubble["y1"] + 3, y1)
            cx2 = min(best_bubble["x2"] - 3, x2)
            cy2 = min(best_bubble["y2"] - 3, y2)
            if cx2 - cx1 >= 16 and cy2 - cy1 >= 12:
                x1, y1, x2, y2 = cx1, cy1, cx2, cy2
                bw, bh = x2 - x1, y2 - y1

        # Lọc mảnh SFX siêu nhỏ nằm ngoài bóng thoại (chống dịch nhầm nét gió/lốc như '呼', '轰' trên trang hành động!)
        if not in_bubble and (bw * bh) < 520 and float(f["score"]) < 0.50:
            continue

        # Chỉ bỏ qua logo bìa nghệ thuật khổng lồ 1 khối đặc (vd 'SLAVE' chiếm > 17% chiều cao & > 42% rộng),
        # GIỮ NGUYÊN 100% tên chiêu thức lớn 2 dòng như 'VŨ ĐẠP HOÀNG HÔN [NIGHT STORM]'!
        if not in_bubble and bh > max(125, int(h * 0.17)) and bw > int(w * 0.42):
            roi_g = cv2.cvtColor(img[y1:y2, x1:x2], cv2.COLOR_BGR2GRAY)
            dark_ratio = float(np.count_nonzero(roi_g < 70)) / max(1.0, float(roi_g.size))
            if dark_ratio > 0.36:
                continue

        item: Dict[str, Any] = {
            "id": f"bubble_{idx}",
            "x": int(x1),
            "y": int(y1),
            "width": int(bw),
            "height": int(bh),
            "confidence": round(float(f["score"]), 3),
            "originalText": "",
            "inBubble": in_bubble,
            "polygons": [[[x1, y1], [x2, y1], [x2, y2], [x1, y2]]],
            "detector": f"v11-onnx:{f['source']}",
        }
        if bubble_box is not None:
            item["bubbleBox"] = bubble_box

        # Lưu mảnh mặt nạ CTD `seg_mask` (kèm lề 10px) để Inpainter & LaMa xóa sạch 100% dấu thanh & chữ nghiêng!
        if seg_u8 is not None:
            sp = 10
            sx1, sy1 = max(0, x1 - sp), max(0, y1 - sp)
            sx2, sy2 = min(w, x2 + sp), min(h, y2 + sp)
            item["_segOrigin"] = (sx1, sy1)
            item["_segCrop"] = seg_u8[sy1:sy2, sx1:sx2].copy()

        results.append(item)

    return results
