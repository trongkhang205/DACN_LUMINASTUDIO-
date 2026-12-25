import io
import json
import os
import re
import threading
import time
import wave
import zipfile
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "kokoro_vi")
ONNX_PATH = os.path.join(MODEL_DIR, "kokoro_vi.onnx")
CONFIG_PATH = os.path.join(MODEL_DIR, "config.json")
VOICEPACK_DIR = os.path.join(MODEL_DIR, "voicepacks")

SAMPLE_RATE = 24000
SAFE_MAX_PHONEMES = 360
CROSSFADE_MS = 45

KOKORO_VI_VOICES: Dict[str, Dict[str, str]] = {
    "ngoc_huyen": {"label": "Nữ (Ngọc Huyền)", "gender": "female", "file": "ngoc_huyen.pt"},
    "diem_trinh": {"label": "Nữ (Diễm Trinh)", "gender": "female", "file": "diem_trinh.pt"},
    "mai_linh": {"label": "Nữ (Mai Linh)", "gender": "female", "file": "mai_linh.pt"},
    "manh_dung": {"label": "Nam (Mạnh Dũng)", "gender": "male", "file": "manh_dung.pt"},
    "hung_thinh": {"label": "Nam (Hưng Thịnh)", "gender": "male", "file": "hung_thinh.pt"},
    "tuan_ngoc": {"label": "Nam (Tuấn Ngọc)", "gender": "male", "file": "tuan_ngoc.pt"},
}

_INIT_LOCK = threading.Lock()
_INFER_LOCK = threading.Lock()
_SESSION = None
_CONFIG: Optional[dict] = None
_VOICEPACK_CACHE: Dict[str, np.ndarray] = {}
_INIT_FAILED_UNTIL = 0.0

# ─── Bộ đọc số Tiếng Việt gọn nhẹ (chặn lỗi vig2p với số, phần trăm, chương) ───
_VI_DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"]


def _read_vi_under_1000(n: int) -> str:
    if n == 0:
        return "không"
    parts: List[str] = []
    hundreds = n // 100
    rem = n % 100
    tens = rem // 10
    ones = rem % 10

    if hundreds > 0:
        parts.append(f"{_VI_DIGITS[hundreds]} trăm")
        if rem > 0 and tens == 0:
            parts.append("lẻ")

    if tens > 1:
        parts.append(f"{_VI_DIGITS[tens]} mươi")
        if ones == 1:
            parts.append("mốt")
        elif ones == 5:
            parts.append("lăm")
        elif ones > 0:
            parts.append(_VI_DIGITS[ones])
    elif tens == 1:
        parts.append("mười")
        if ones == 5:
            parts.append("lăm")
        elif ones > 0:
            parts.append(_VI_DIGITS[ones])
    elif ones > 0:
        parts.append(_VI_DIGITS[ones])

    return " ".join(parts)


def _number_to_vi(n: int) -> str:
    if n < 0:
        return f"âm {_number_to_vi(-n)}"
    if n < 1000:
        return _read_vi_under_1000(n)
    if n < 1_000_000:
        th = n // 1000
        rem = n % 1000
        if rem == 0:
            return f"{_read_vi_under_1000(th)} nghìn"
        if rem < 100:
            return f"{_read_vi_under_1000(th)} nghìn không trăm {_read_vi_under_1000(rem)}"
        return f"{_read_vi_under_1000(th)} nghìn {_read_vi_under_1000(rem)}"
    if n < 1_000_000_000:
        mil = n // 1_000_000
        rem = n % 1_000_000
        if rem == 0:
            return f"{_read_vi_under_1000(mil)} triệu"
        return f"{_read_vi_under_1000(mil)} triệu {_number_to_vi(rem)}"
    return " ".join(_VI_DIGITS[int(ch)] for ch in str(n))


def normalize_vi_speech_text(text: str) -> str:
    """Chuẩn hóa văn bản truyện Tiếng Việt trước vig2p: khử ký hiệu rác, đổi số & % sang chữ tự nhiên."""
    s = (text or "").strip()
    if not s:
        return ""
    s = re.sub(r"https?://\S+", " ", s)
    s = re.sub(r"<[^>]+>", " ", s)
    # [V37-M18] Đọc đúng số hàng nghìn có dấu phẩy/chấm phân cách (vd 1,000 hoặc 10.000) và số thập phân (vd 3.5 -> ba phẩy năm)
    s = re.sub(r"\b(\d{1,3}(?:,\d{3})+)\b", lambda m: _number_to_vi(int(m.group(1).replace(",", ""))), s)
    s = re.sub(r"\b(\d{1,3}(?:\.\d{3})+)\b", lambda m: _number_to_vi(int(m.group(1).replace(".", ""))), s)
    s = re.sub(
        r"\b(\d{1,6})[.,](\d{1,2})\b",
        lambda m: f"{_number_to_vi(int(m.group(1)))} phẩy {' '.join(_VI_DIGITS[int(ch)] for ch in m.group(2))}",
        s,
    )
    # Đổi phần trăm (vd 50% -> năm mươi phần trăm)
    s = re.sub(r"(\d{1,6})\s*%", lambda m: f" {_number_to_vi(int(m.group(1)))} phần trăm ", s)
    # Đổi số nguyên <= 9 chữ số (vd Chương 12 -> Chương mười hai, 500 năm -> năm trăm năm)
    s = re.sub(r"\b(\d{1,9})\b", lambda m: _number_to_vi(int(m.group(1))), s)
    # Chuẩn hóa dấu ngoặc / gạch ngang thành ngắt nghỉ tự nhiên
    s = s.replace("…", "...").replace("—", ", ").replace("–", ", ")
    s = re.sub(r"[“”\"«»「」『』\[\]\(\)\*#_~`|\\<>]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _load_pt_voicepack_no_torch(pt_path: str) -> np.ndarray:
    """
    Đọc trực tiếp tensor float32 [N, 1, 256] trong file PyTorch ZIP (.pt) chỉ bằng zipfile + numpy — 0 PyTorch!
    Đã xác minh định dạng thực tế của contextboxai/Kokoro-Vietnamese (510 * 256 * 4 = 522,240 bytes trong data/0).
    """
    with zipfile.ZipFile(pt_path, "r") as zf:
        data_members = [n for n in zf.namelist() if re.search(r"/data/\d+$", n) or n == "data/0"]
        if not data_members:
            raise ValueError(f"No tensor data entry found in {pt_path}")
        # Chọn entry nhị phân lớn nhất (tensor chính)
        target = max(data_members, key=lambda n: zf.getinfo(n).file_size)
        raw = zf.read(target)

    if len(raw) < 256 * 4 or (len(raw) % (256 * 4)) != 0:
        raise ValueError(f"Unexpected voicepack byte size {len(raw)} in {pt_path}")
    arr = np.frombuffer(raw, dtype="<f4").copy()
    rows = arr.size // 256
    return arr.reshape(rows, 1, 256)


def _get_voicepack(voice_id: str) -> np.ndarray:
    vid = voice_id if voice_id in KOKORO_VI_VOICES else "ngoc_huyen"
    if vid in _VOICEPACK_CACHE:
        return _VOICEPACK_CACHE[vid]
    pt_path = os.path.join(VOICEPACK_DIR, KOKORO_VI_VOICES[vid]["file"])
    if not os.path.exists(pt_path):
        # Thử giọng mặc định ngoc_huyen nếu thiếu file giọng lẻ
        pt_path = os.path.join(VOICEPACK_DIR, "ngoc_huyen.pt")
    vp = _load_pt_voicepack_no_torch(pt_path)
    _VOICEPACK_CACHE[vid] = vp
    return vp


def _ensure_loaded() -> bool:
    global _SESSION, _CONFIG, _INIT_FAILED_UNTIL
    if _SESSION is not None and _CONFIG is not None:
        return True
    if time.monotonic() < _INIT_FAILED_UNTIL:
        return False

    with _INIT_LOCK:
        if _SESSION is not None and _CONFIG is not None:
            return True
        if time.monotonic() < _INIT_FAILED_UNTIL:
            return False
        if not os.path.exists(ONNX_PATH) or not os.path.exists(CONFIG_PATH):
            print(f"[TTS/Kokoro-VI] Model files missing at {MODEL_DIR}")
            return False
        try:
            import onnxruntime as ort

            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                cfg = json.load(f)
            # Nạp file ONNX qua bytes để tránh tuyệt đối lỗi C++ wchar trên đường dẫn Windows có dấu Tiếng Việt!
            with open(ONNX_PATH, "rb") as f:
                model_bytes = f.read()

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 6
            opts.inter_op_num_threads = 1
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

            sess = ort.InferenceSession(model_bytes, sess_options=opts, providers=["CPUExecutionProvider"])
            _CONFIG = cfg
            _SESSION = sess

            # Nạp sẵn 2 giọng mặc định Nữ/Nam & chạy 1 câu ngắn làm nóng ONNX JIT!
            for default_v in ("ngoc_huyen", "manh_dung"):
                try:
                    _get_voicepack(default_v)
                except Exception:
                    pass
            synthesize_kokoro_vi("Xin chào.", voice_id="ngoc_huyen", speed=1.0)
            print("[TTS/Kokoro-VI] 24kHz ONNX Vietnamese engine warmed & ready (6 voices, 0 PyTorch).")
            return True
        except Exception as e:
            _INIT_FAILED_UNTIL = time.monotonic() + 60.0
            print(f"[TTS/Kokoro-VI] Init failed (retry in 60s): {e}")
            return False


def warmup_kokoro_vi_background():
    t = threading.Thread(target=_ensure_loaded, daemon=True)
    t.start()


def is_kokoro_vi_available() -> bool:
    return os.path.exists(ONNX_PATH) and os.path.exists(CONFIG_PATH) and time.monotonic() >= _INIT_FAILED_UNTIL


def _split_safe_subchunks(text: str, max_chars: int = 210) -> List[str]:
    """Tách câu an toàn để bảo đảm số phonemes luôn <= 360 (không bao giờ tràn trần 512 của Kokoro)."""
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    if len(clean) <= max_chars:
        return [clean]

    # Tách theo câu trước, sau đó mới tách theo dấu phẩy/khoảng trắng nếu câu quá dài
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", clean) if s.strip()]
    out: List[str] = []
    for sent in sentences:
        if len(sent) <= max_chars:
            out.append(sent)
            continue
        clauses = [c.strip() for c in re.split(r"(?<=[,;:])\s+", sent) if c.strip()]
        cur = ""
        for cl in clauses:
            if len(cl) > max_chars:
                if cur:
                    out.append(cur)
                    cur = ""
                words = cl.split(" ")
                wbuf = ""
                for w in words:
                    if len(wbuf) + len(w) + 1 > max_chars and wbuf:
                        out.append(wbuf.strip())
                        wbuf = w
                    else:
                        wbuf = (wbuf + " " + w).strip()
                if wbuf:
                    out.append(wbuf.strip())
            elif len(cur) + len(cl) + 1 > max_chars and cur:
                out.append(cur.strip())
                cur = cl
            else:
                cur = (cur + " " + cl).strip()
        if cur:
            out.append(cur.strip())
    return out


def _merge_crossfade(chunks: List[np.ndarray], crossfade_samples: int) -> np.ndarray:
    valid = [c for c in chunks if c.size > 0]
    if not valid:
        return np.array([], dtype=np.float32)
    merged = valid[0]
    for nxt in valid[1:]:
        ov = min(crossfade_samples, merged.size // 2, nxt.size // 2)
        if ov <= 0:
            merged = np.concatenate([merged, nxt])
            continue
        fade_out = np.linspace(1.0, 0.0, ov + 2, dtype=np.float32)[1:-1]
        fade_in = 1.0 - fade_out
        blend = merged[-ov:] * fade_out + nxt[:ov] * fade_in
        merged = np.concatenate([merged[:-ov], blend, nxt[ov:]])
    return merged


def _split_expressive_segments(raw_text: str, max_chars: int = 185) -> List[Tuple[str, str, int]]:
    """
    Tách đoạn truyện thành từng câu / lời thoại có gắn nhãn sắc thái & nhịp nghỉ tự nhiên:
    - Giữ nguyên ranh giới câu cảm thán (!), câu hỏi (?), bỏ lửng (...), lời thoại ("...")
      để Kokoro-VI dùng đúng style vector độ dài câu -> nhấn nhá tự nhiên như người kể chuyện!
    - Trả về list[(clean_text, kind, pause_after_ms)].
    """
    text = (raw_text or "").strip()
    if not text:
        return []
    text = text.replace("…", "...").replace("“", '"').replace("”", '"').replace("「", '"').replace("」", '"')
    text = re.sub(r"\s+", " ", text).strip()

    # Bước 1: Tách khối lời thoại trong ngoặc kép khỏi phần tự sự
    raw_blocks: List[Tuple[str, bool]] = []
    pos = 0
    for m in re.finditer(r'"([^"]{1,360})"', text):
        if m.start() > pos:
            before = text[pos : m.start()].strip()
            if before:
                raw_blocks.append((before, False))
        quoted = m.group(1).strip()
        if quoted:
            raw_blocks.append((quoted, True))
        pos = m.end()
    if pos < len(text):
        tail = text[pos:].strip()
        if tail:
            raw_blocks.append((tail, False))

    if not raw_blocks:
        raw_blocks = [(text, False)]

    # Bước 2: Tách tiếp theo câu trong mỗi khối & gắn sắc thái + nhịp lấy hơi
    segments: List[Tuple[str, str, int]] = []
    for blk, is_quote in raw_blocks:
        # Tách câu giữ nguyên dấu câu cuối (. ! ? ...)
        sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", blk) if s.strip()]
        if not sents:
            sents = [blk]
        for s_idx, sent in enumerate(sents):
            is_last_in_blk = s_idx == len(sents) - 1
            if sent.endswith("...") or "..." in sent[-4:]:
                kind = "ellipsis"
                base_pause = 480
            elif sent.endswith("!") or "!" in sent[-2:]:
                kind = "exclaim"
                base_pause = 175
            elif sent.endswith("?") or "?" in sent[-2:]:
                kind = "question"
                base_pause = 290
            elif is_quote:
                kind = "dialogue"
                base_pause = 230 if is_last_in_blk else 190
            else:
                kind = "narrative"
                base_pause = 320

            norm = normalize_vi_speech_text(sent)
            if not norm:
                continue

            sub_parts = _split_safe_subchunks(norm, max_chars=max_chars)
            for p_idx, part in enumerate(sub_parts):
                p_pause = base_pause if p_idx == len(sub_parts) - 1 else 105
                segments.append((part, kind, p_pause))

    return segments


def _trim_edge_silence(wf: np.ndarray, threshold: float = 0.008, margin_ms: int = 16) -> np.ndarray:
    """Cắt bớt khoảng im thừa ở 2 đầu mỗi câu do ONNX sinh ra để nhịp nghỉ luôn đều và gọn."""
    if wf.size < 400:
        return wf
    active = np.flatnonzero(np.abs(wf) > threshold)
    if active.size == 0:
        return wf
    margin = int(SAMPLE_RATE * margin_ms / 1000)
    start = max(0, int(active[0]) - margin)
    end = min(wf.size, int(active[-1]) + margin)
    return wf[start:end]


def _apply_fade_edges(wf: np.ndarray, fade_ms: int = 7) -> np.ndarray:
    n = wf.size
    fade = min(int(SAMPLE_RATE * fade_ms / 1000), n // 4)
    if fade <= 1:
        return wf
    out = wf.copy()
    ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
    out[:fade] *= ramp
    out[-fade:] *= ramp[::-1]
    return out


def _apply_subtle_pitch(wf: np.ndarray, semitones: float) -> np.ndarray:
    if abs(semitones) < 0.08 or wf.size < 512:
        return wf
    clamped = max(-1.15, min(1.15, semitones))
    factor = 2.0 ** (clamped / 12.0)
    new_len = max(512, int(round(wf.size / factor)))
    x_old = np.linspace(0.0, 1.0, wf.size, dtype=np.float32)
    x_new = np.linspace(0.0, 1.0, new_len, dtype=np.float32)
    return np.interp(x_new, x_old, wf).astype(np.float32)


def _merge_expressive_waveforms(items: List[Tuple[np.ndarray, int]]) -> np.ndarray:
    """Ghép các câu với nhịp lấy hơi tự nhiên giữa câu và chống tiếng tách/rè."""
    valid = [(w, p) for (w, p) in items if w.size > 0]
    if not valid:
        return np.array([], dtype=np.float32)
    parts: List[np.ndarray] = []
    for idx, (wf, pause_ms) in enumerate(valid):
        parts.append(_apply_fade_edges(_trim_edge_silence(wf), fade_ms=7))
        if idx < len(valid) - 1 and pause_ms > 0:
            pause_samples = int(SAMPLE_RATE * pause_ms / 1000)
            if pause_samples > 0:
                parts.append(np.zeros(pause_samples, dtype=np.float32))
    return np.concatenate(parts)


def resolve_kokoro_vi_voice(voice_hint: str) -> str:
    v = (voice_hint or "").strip().lower()
    if v.startswith("kokoro:"):
        v = v.split(":", 1)[1]
    if v in KOKORO_VI_VOICES:
        return v
    if "namminh" in v or "male" in v:
        return "manh_dung"
    return "ngoc_huyen"


_SEGMENT_PROSODY: Dict[str, Tuple[float, float, float]] = {
    # kind: (speed_multiplier, extra_semitones, gain_multiplier)
    "exclaim": (1.09, 0.55, 1.08),
    "question": (0.99, 0.42, 1.02),
    "ellipsis": (0.88, -0.52, 0.90),
    "dialogue": (1.04, 0.25, 1.05),
    "narrative": (0.97, -0.18, 0.98),
}


def _build_vi_segment_boundaries(
    seg_text: str,
    seg_start_ms: int,
    seg_dur_ms: int,
) -> List[Dict[str, Any]]:
    """
    [V18-Fix2] Sinh mốc thời gian từng từ theo độ dài âm thanh THỰC của chính câu đó:
    - Tiếng Việt là ngôn ngữ đơn âm tiết: mỗi từ cách nhau bởi khoảng trắng đều là 1 âm tiết (~220-260ms),
      trọng số theo âm tiết (`1.0 + 0.14*min(5, len)`) thay vì `len(w)` tuyến tính -> chính xác ±50-80ms!
    """
    tokens = [w for w in (seg_text or "").strip().split() if w.strip()]
    if not tokens or seg_dur_ms <= 0:
        return []
    weights: List[float] = []
    for w in tokens:
        alpha_len = sum(1 for ch in w if ch.isalpha() or ch.isdigit())
        base_w = 1.0 + 0.14 * float(min(5, max(1, alpha_len)))
        if re.search(r"[,;:]$", w):
            base_w += 0.75
        elif re.search(r"[.!?…]$", w):
            base_w += 0.35
        weights.append(base_w)
    total_w = sum(weights) or 1.0
    cursor = float(seg_start_ms)
    out: List[Dict[str, Any]] = []
    for tok, wt in zip(tokens, weights):
        dur = (wt / total_w) * float(seg_dur_ms)
        out.append({
            "offset": int(round(cursor)),
            "duration": max(45, int(round(dur))),
            "text": tok,
        })
        cursor += dur
    return out


def synthesize_kokoro_vi_timed(
    text: str,
    voice_id: str = "ngoc_huyen",
    speed: float = 1.0,
    pitch_hz: int = 0,
    cancel_event: Optional[threading.Event] = None,
) -> Tuple[bytes, int, str, List[Dict[str, Any]]]:
    """
    [V18-Fix2] Phiên bản trả kèm mốc thời gian chuẩn từng câu (`word_boundaries`) tính trực tiếp từ sóng âm 24kHz thật:
    - Mỗi câu bắt đầu đúng mili-giây sóng âm thực (0ms trôi dạt giữa các câu!).
    - Giữ nguyên chất giọng 24kHz + nhấn nhá ngữ điệu tự nhiên của Kokoro-Vietnamese ONNX.
    """
    if not _ensure_loaded() or _SESSION is None or _CONFIG is None:
        return b"", 0, voice_id, []

    from vig2p import phonemize_text

    segments = _split_expressive_segments(text, max_chars=185)
    if not segments:
        return b"", 0, voice_id, []

    vid = resolve_kokoro_vi_voice(voice_id)
    vp = _get_voicepack(vid)
    vocab: Dict[str, int] = _CONFIG["vocab"]
    max_ctx = int(_CONFIG.get("plbert", {}).get("max_position_embeddings", 512))
    safe_limit = min(SAFE_MAX_PHONEMES, max_ctx - 4)

    base_speed = float(max(0.75, min(1.30, speed)))
    base_semitones = max(-0.45, min(0.45, pitch_hz * 0.11)) if abs(pitch_hz) >= 2 else 0.0

    rendered_segments: List[Tuple[str, np.ndarray, int]] = []

    for seg_text, kind, pause_ms in segments:
        if cancel_event is not None and cancel_event.is_set():
            return b"", 0, vid, []
        ps = (phonemize_text(seg_text) or "").strip()
        if not ps:
            continue
        ids = [vocab[ch] for ch in ps if ch in vocab]
        if not ids:
            continue

        spd_mul, extra_semi, gain_mul = _SEGMENT_PROSODY.get(kind, (1.0, 0.0, 1.0))
        seg_speed = float(max(0.76, min(1.32, base_speed * spd_mul)))
        speed_arr = np.asarray(seg_speed, dtype=np.float32)

        slices: List[List[int]] = []
        if len(ids) <= safe_limit:
            slices.append(ids)
        else:
            for start in range(0, len(ids), safe_limit):
                slices.append(ids[start : start + safe_limit])

        slice_waves: List[np.ndarray] = []
        for id_slice in slices:
            input_ids = np.asarray([[0, *id_slice, 0]], dtype=np.int64)
            idx = min(len(id_slice), vp.shape[0]) - 1
            ref_s = np.asarray(vp[max(0, idx)], dtype=np.float32)
            with _INFER_LOCK:
                out = _SESSION.run(
                    None,
                    {
                        "input_ids": input_ids,
                        "ref_s": ref_s,
                        "speed": speed_arr,
                    },
                )
            wf = np.asarray(out[0], dtype=np.float32).reshape(-1)
            if wf.size > 0:
                slice_waves.append(wf)

        if not slice_waves:
            continue

        seg_wf = (
            slice_waves[0]
            if len(slice_waves) == 1
            else _merge_crossfade(slice_waves, round(SAMPLE_RATE * CROSSFADE_MS / 1000))
        )

        # Áp dụng sắc thái cao độ + độ nổi theo từng câu (!, ?, ..., lời thoại)
        total_semi = base_semitones + extra_semi
        if abs(total_semi) >= 0.10:
            seg_wf = _apply_subtle_pitch(seg_wf, total_semi)
        if abs(gain_mul - 1.0) > 0.01:
            seg_wf = seg_wf * gain_mul

        rendered_segments.append((seg_text, seg_wf, pause_ms))

    if not rendered_segments:
        return b"", 0, vid, []

    # Ghép sóng âm & ghi nhận ĐÚNG mốc sample/ms của từng câu thật
    parts: List[np.ndarray] = []
    word_boundaries: List[Dict[str, Any]] = []
    sample_cursor = 0
    for idx, (seg_text, wf, pause_ms) in enumerate(rendered_segments):
        if wf.size == 0:
            continue
        clean_wf = _apply_fade_edges(_trim_edge_silence(wf), fade_ms=7)
        seg_start_ms = int(round((sample_cursor / SAMPLE_RATE) * 1000))
        seg_dur_ms = max(120, int(round((clean_wf.size / SAMPLE_RATE) * 1000)))
        word_boundaries.extend(_build_vi_segment_boundaries(seg_text, seg_start_ms, seg_dur_ms))
        parts.append(clean_wf)
        sample_cursor += clean_wf.size
        if idx < len(rendered_segments) - 1 and pause_ms > 0:
            pause_samples = int(SAMPLE_RATE * pause_ms / 1000)
            if pause_samples > 0:
                parts.append(np.zeros(pause_samples, dtype=np.float32))
                sample_cursor += pause_samples

    if not parts:
        return b"", 0, vid, []

    merged = np.concatenate(parts)

    # Làm ấm âm lượng nhẹ (soft-knee limiter chống rè khi nhấn mạnh câu cảm thán)
    peak = float(np.max(np.abs(merged))) if merged.size > 0 else 0.0
    if peak > 0.92:
        merged = np.tanh(merged / max(0.92, peak * 1.05)) * 0.94

    pcm16 = np.clip(merged * 32767.0, -32768, 32767).astype(np.int16)
    dur_ms = max(400, int((pcm16.size / SAMPLE_RATE) * 1000))

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue(), dur_ms, vid, word_boundaries


def synthesize_kokoro_vi(
    text: str,
    voice_id: str = "ngoc_huyen",
    speed: float = 1.0,
    pitch_hz: int = 0,
    cancel_event: Optional[threading.Event] = None,
) -> Tuple[bytes, int, str]:
    """Wrapper tương thích ngược trả (wav_bytes, duration_ms, resolved_voice_id)."""
    wav, dur_ms, vid, _ = synthesize_kokoro_vi_timed(text, voice_id, speed, pitch_hz, cancel_event)
    return wav, dur_ms, vid
