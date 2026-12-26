import asyncio
import base64
import io
import os
import re
import shutil
import tempfile
import threading
import urllib.parse
import urllib.request
import wave
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from dotenv import load_dotenv
from key_router import is_in_cooldown, mark_cooldown
from kokoro_vi_engine import (
    KOKORO_VI_VOICES,
    is_kokoro_vi_available,
    resolve_kokoro_vi_voice,
    synthesize_kokoro_vi,
    synthesize_kokoro_vi_timed,
    warmup_kokoro_vi_background,
)

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

FPTAI_API_KEY = (os.getenv("FPTAI_API_KEY") or os.getenv("FPT_API_KEY") or "").strip()

_EDGE_SEMAPHORE: Optional[asyncio.Semaphore] = None
_ONNX_SEMAPHORE: Optional[asyncio.Semaphore] = None
_FPT_SEMAPHORE: Optional[asyncio.Semaphore] = None
_EDGE_FAIL_STREAK: Dict[str, int] = {}

_PIPER_LOCK = threading.Lock()
_PIPER_VOICE = None
_PIPER_INIT_TRIED = False

PIPER_MODEL_PATH = os.path.join(
    os.path.dirname(__file__), "models", "piper", "vi_VN-vais1000-medium.onnx"
)

SLOW_TIER_LANGS = {"vi", "th", "id", "ru"}


def _get_edge_semaphore() -> asyncio.Semaphore:
    global _EDGE_SEMAPHORE
    if _EDGE_SEMAPHORE is None:
        _EDGE_SEMAPHORE = asyncio.Semaphore(4)
    return _EDGE_SEMAPHORE


def _get_onnx_semaphore() -> asyncio.Semaphore:
    global _ONNX_SEMAPHORE
    if _ONNX_SEMAPHORE is None:
        # [V18-GĐ4] Khớp 1-1 với _INFER_LOCK để prewarm không chen ngang làm nhân đôi độ trễ chunk đang phát
        _ONNX_SEMAPHORE = asyncio.Semaphore(1)
    return _ONNX_SEMAPHORE


def _get_fpt_semaphore() -> asyncio.Semaphore:
    global _FPT_SEMAPHORE
    if _FPT_SEMAPHORE is None:
        _FPT_SEMAPHORE = asyncio.Semaphore(1)
    return _FPT_SEMAPHORE


def _ensure_ascii_espeak_dir() -> str:
    import piper

    src = os.path.join(os.path.dirname(piper.__file__), "espeak-ng-data")
    dst = os.path.join(tempfile.gettempdir(), "lumina_espeak_ng_data")
    if not os.path.exists(os.path.join(dst, "phontab")):
        shutil.copytree(src, dst, dirs_exist_ok=True)
    return dst


def _get_piper_vi_voice():
    """Tầng dự phòng cục bộ số 2 cho Tiếng Việt (Piper ONNX vi_VN-vais1000-medium — ~0.35s, 0 mạng)."""
    global _PIPER_VOICE, _PIPER_INIT_TRIED
    if _PIPER_VOICE is not None:
        return _PIPER_VOICE
    if _PIPER_INIT_TRIED:
        return None
    with _PIPER_LOCK:
        if _PIPER_VOICE is not None:
            return _PIPER_VOICE
        if _PIPER_INIT_TRIED:
            return None
        _PIPER_INIT_TRIED = True
        if not os.path.exists(PIPER_MODEL_PATH):
            return None
        try:
            from piper.voice import PiperVoice
            from piper.config import SynthesisConfig

            espeak_dir = _ensure_ascii_espeak_dir()
            v = PiperVoice.load(PIPER_MODEL_PATH, espeak_data_dir=espeak_dir)
            warm_buf = io.BytesIO()
            with wave.open(warm_buf, "wb") as wf:
                v.synthesize_wav("Xin chào.", wf, syn_config=SynthesisConfig(length_scale=1.0))
            _PIPER_VOICE = v
            print("[TTS/Piper] Backup Local Neural Vietnamese warmed & ready (~0.35s/chunk).")
            return _PIPER_VOICE
        except Exception as e:
            print(f"[TTS/Piper] Init failed: {e}")
            return None


def warmup_local_tts_background():
    """Làm nóng sẵn Kokoro-Vietnamese 24kHz ngay lúc khởi động :8001 (Piper nạp lười khi cần để tiết kiệm RAM)."""
    warmup_kokoro_vi_background()


def _parse_rate_pct(rate: str) -> int:
    m = re.match(r"^\s*([+-]?\d+)\s*%\s*$", rate or "")
    return max(-40, min(60, int(m.group(1)))) if m else 0


def _parse_pitch_hz(pitch: str) -> int:
    m = re.match(r"^\s*([+-]?\d+)\s*Hz\s*$", pitch or "", re.IGNORECASE)
    return max(-8, min(8, int(m.group(1)))) if m else 0


def _apply_wav_pitch_shift(pcm: np.ndarray, semitones: float) -> np.ndarray:
    if abs(semitones) < 0.08 or pcm.size < 256:
        return pcm
    factor = 2.0 ** (semitones / 12.0)
    n = pcm.size
    new_len = max(256, int(round(n / factor)))
    x_old = np.linspace(0.0, 1.0, n, dtype=np.float32)
    x_new = np.linspace(0.0, 1.0, new_len, dtype=np.float32)
    shifted = np.interp(x_new, x_old, pcm.astype(np.float32))
    return np.clip(shifted, -32768, 32767).astype(np.int16)


def _synth_piper_vi_sync(
    text: str,
    rate: str = "+0%",
    pitch: str = "+0Hz",
    is_male: bool = False,
) -> Tuple[bytes, int]:
    voice = _get_piper_vi_voice()
    if voice is None:
        return b"", 0

    from piper.config import SynthesisConfig

    rate_pct = _parse_rate_pct(rate)
    pitch_hz = _parse_pitch_hz(pitch)
    length_scale = max(0.75, min(1.30, 1.0 / (1.0 + rate_pct / 100.0)))
    noise_scale = 0.78 if pitch_hz >= 3 else (0.56 if pitch_hz <= -2 else 0.67)
    cfg = SynthesisConfig(length_scale=length_scale, noise_scale=noise_scale, noise_w_scale=0.80)

    raw_buf = io.BytesIO()
    with _PIPER_LOCK:
        with wave.open(raw_buf, "wb") as wf:
            voice.synthesize_wav(text, wf, syn_config=cfg)

    raw_buf.seek(0)
    with wave.open(raw_buf, "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        frames = wf.readframes(wf.getnframes())

    pcm = np.frombuffer(frames, dtype=np.int16)
    semitones = (pitch_hz * 0.16) + (-2.0 if is_male else 0.0)
    if abs(semitones) >= 0.12:
        pcm = _apply_wav_pitch_shift(pcm, semitones)

    dur_ms = max(400, int((pcm.size / max(1, sr * nch)) * 1000))
    out_buf = io.BytesIO()
    with wave.open(out_buf, "wb") as wf:
        wf.setnchannels(nch)
        wf.setsampwidth(sw)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    return out_buf.getvalue(), dur_ms


def _tokenize_for_estimate(text: str, lang: str) -> List[str]:
    clean = (text or "").strip()
    if not clean:
        return []
    if lang in ("ja", "zh-CN", "zh-TW", "zh", "th") or re.search(r"[\u3040-\u30ff\u4e00-\u9fff\u0e00-\u0e7f]", clean):
        tokens: List[str] = []
        for m in re.finditer(r"[A-Za-z0-9]+|[\u3040-\u30ff\u4e00-\u9fff\u0e00-\u0e7f]{1,2}|[^\s]", clean):
            tok = m.group(0).strip()
            if tok:
                tokens.append(tok)
        return tokens
    return [w for w in clean.split() if w.strip()]


def _estimate_word_boundaries(text: str, duration_ms: int, lang: str = "en") -> List[Dict[str, Any]]:
    """[V18-Fix2] Nội suy mốc thời gian từng từ (ưu tiên trọng số đơn âm tiết cho Tiếng Việt tránh trôi chữ!)."""
    tokens = _tokenize_for_estimate(text, lang)
    if not tokens or duration_ms <= 0:
        return []
    is_vi = (lang or "").split("-")[0].lower() == "vi"
    weights: List[float] = []
    for w in tokens:
        if is_vi:
            alpha_len = sum(1 for ch in w if ch.isalpha() or ch.isdigit())
            base_w = 1.0 + 0.14 * float(min(5, max(1, alpha_len)))
            if re.search(r"[.!?…]$", w):
                base_w += 1.45
            elif re.search(r"[,;:]$", w):
                base_w += 0.75
        else:
            base_w = float(max(1, len(w)))
            if re.search(r"[.!?。！？…]$", w):
                base_w += 3.2
            elif re.search(r"[,;:、，]$", w):
                base_w += 1.5
        weights.append(base_w)
    total_w = sum(weights)
    cursor = 0.0
    out: List[Dict[str, Any]] = []
    for tok, wt in zip(tokens, weights):
        dur = (wt / total_w) * duration_ms
        out.append({
            "offset": int(round(cursor)),
            "duration": max(40, int(round(dur))),
            "text": tok,
        })
        cursor += dur
    return out


def _voice_to_lang(voice: str) -> str:
    v = (voice or "kokoro:ngoc_huyen").strip()
    low = v.lower()
    if low.startswith("kokoro:") or low in KOKORO_VI_VOICES:
        return "vi"
    if low.startswith("zh-tw") or low.startswith("zh-hk"):
        return "zh-TW"
    if low.startswith("zh"):
        return "zh-CN"
    prefix = low.split("-")[0]
    return prefix if prefix in ("vi", "en", "ja", "ko", "fr", "de", "es", "ru", "th", "id") else "en"


def _sanitize_rate(rate: str) -> str:
    val = _parse_rate_pct(rate)
    return f"{'+' if val >= 0 else ''}{val}%"


def _sanitize_pitch(pitch: str) -> str:
    val = _parse_pitch_hz(pitch)
    return f"{'+' if val >= 0 else ''}{val}Hz"


async def _run_edge_stream(
    text: str,
    voice: str,
    rate: str,
    pitch: str,
    boundary: str,
    timeout_sec: float,
):
    import edge_tts

    communicate = edge_tts.Communicate(
        text=text,
        voice=voice,
        rate=rate,
        pitch=pitch,
        volume="+0%",
        boundary=boundary,
    )
    audio_chunks: List[bytes] = []
    boundaries: List[Dict[str, Any]] = []
    max_end_ms = 0

    async def _collect():
        nonlocal max_end_ms
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.append(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                offset_ms = round(chunk.get("offset", 0) / 10000)
                dur_ms = round(chunk.get("duration", 0) / 10000)
                max_end_ms = max(max_end_ms, offset_ms + dur_ms)
                boundaries.append({
                    "offset": offset_ms,
                    "duration": dur_ms,
                    "text": chunk.get("text", ""),
                })

    await asyncio.wait_for(_collect(), timeout=timeout_sec)
    return b"".join(audio_chunks), boundaries, max_end_ms


def _split_gtts_fragments(text: str, max_len: int = 175) -> List[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    if len(clean) <= max_len:
        return [clean] if clean else []
    parts = re.split(r"(?<=[.!?,;。！？،\n])\s*", clean)
    frags: List[str] = []
    cur = ""
    for p in parts:
        p = p.strip()
        if not p:
            continue
        if len(p) > max_len:
            words = p.split(" ")
            for w in words:
                if len(w) > max_len:
                    if cur:
                        frags.append(cur.strip())
                        cur = ""
                    for idx in range(0, len(w), max_len):
                        frags.append(w[idx : idx + max_len])
                elif len(cur) + len(w) + 1 > max_len and cur:
                    frags.append(cur.strip())
                    cur = w
                else:
                    cur = (cur + " " + w).strip()
        elif len(cur) + len(p) + 1 > max_len and cur:
            frags.append(cur.strip())
            cur = p
        else:
            cur = (cur + " " + p).strip()
    if cur.strip():
        frags.append(cur.strip())
    return frags


def _synth_google_translate_tts_sync(text: str, lang: str) -> bytes:
    frags = _split_gtts_fragments(text, max_len=175)
    out_bytes: List[bytes] = []
    for frag in frags:
        url = (
            "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob"
            f"&tl={urllib.parse.quote(lang)}&q={urllib.parse.quote(frag)}"
        )
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
                "Referer": "https://translate.google.com/",
            },
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = resp.read()
            if data and len(data) > 200:
                out_bytes.append(data)
    return b"".join(out_bytes)


def _is_male_voice(voice: str) -> bool:
    low = (voice or "").lower()
    return any(
        k in low
        for k in (
            "manh_dung", "hung_thinh", "tuan_ngoc", "namminh",
            "andrew", "guy", "keita", "injoon", "yunxi", "yunjhe",
            "henri", "christoph", "alvaro", "dmitry", "niwat", "ardi",
        )
    )


class _CompositeCancelEvent:
    """[V34-B28] Cô lập cờ hủy tầng Kokoro: đọc cancel_event cha nhưng set() chỉ hủy riêng tầng Kokoro, không làm hỏng fallback Edge-TTS."""

    def __init__(self, parent: Optional[threading.Event] = None):
        self._parent = parent
        self._local = threading.Event()

    def is_set(self) -> bool:
        return self._local.is_set() or (self._parent is not None and self._parent.is_set())

    def set(self) -> None:
        self._local.set()


async def _try_kokoro_vi(
    clean_text: str,
    voice: str,
    rate_pct: int,
    pitch_hz: int,
    cancel_event: Optional[threading.Event] = None,
) -> Tuple[bytes, int, str, List[Dict[str, Any]]]:
    if not is_kokoro_vi_available():
        return b"", 0, "", []
    if cancel_event is not None and cancel_event.is_set():
        return b"", 0, "", []
    speed_float = max(0.80, min(1.25, 1.0 + rate_pct / 100.0))
    # Fail-fast 4.5..8.5s -> nếu Kokoro-VI chậm sẽ chuyển ngay sang Piper ONNX cục bộ (~0.35s/câu) thay vì chờ 10-18s!
    timeout_sec = min(8.5, max(4.5, len(clean_text) / 30.0))
    tier_cancel = _CompositeCancelEvent(cancel_event)
    async with _get_onnx_semaphore():
        if tier_cancel.is_set():
            return b"", 0, "", []
        try:
            return await asyncio.wait_for(
                asyncio.to_thread(
                    synthesize_kokoro_vi_timed,
                    clean_text,
                    resolve_kokoro_vi_voice(voice),
                    speed_float,
                    pitch_hz,
                    tier_cancel,
                ),
                timeout=timeout_sec,
            )
        except asyncio.TimeoutError:
            tier_cancel.set()
            print(f"[TTS/Kokoro-VI] Timeout (>{timeout_sec:.1f}s) for {voice}")
            return b"", 0, "", []
        except asyncio.CancelledError:
            tier_cancel.set()
            raise


async def _try_piper_vi(
    clean_text: str,
    safe_rate: str,
    safe_pitch: str,
    is_male: bool,
) -> Tuple[bytes, int]:
    async with _get_onnx_semaphore():
        return await asyncio.to_thread(
            _synth_piper_vi_sync, clean_text, safe_rate, safe_pitch, is_male
        )


async def _try_edge(
    clean_text: str,
    edge_voice: str,
    safe_rate: str,
    safe_pitch: str,
    lang: str,
) -> Tuple[bytes, List[Dict[str, Any]], int, str]:
    edge_tag = f"tts:edge:{edge_voice}"
    if is_in_cooldown(edge_tag):
        return b"", [], 0, ""

    if lang == "vi":
        attempts = [("WordBoundary", 3.0, safe_pitch)]
    else:
        # Fail-fast 3.8s -> nếu Edge-TTS mạng chậm sẽ chuyển ngay sang Google TTS (~0.3s), tổng tối đa ~4.1s thay vì 9-10s!
        attempts = [("WordBoundary", 3.8, safe_pitch)]

    async with _get_edge_semaphore():
        for attempt_idx, (boundary_mode, timeout_sec, try_pitch) in enumerate(attempts):
            try:
                ab, bnd, mend = await _run_edge_stream(
                    text=clean_text,
                    voice=edge_voice,
                    rate=safe_rate,
                    pitch=try_pitch,
                    boundary=boundary_mode,
                    timeout_sec=timeout_sec,
                )
                if ab:
                    _EDGE_FAIL_STREAK[edge_tag] = 0
                    return ab, bnd, mend, f"edge:{boundary_mode}"
            except Exception as e:
                print(
                    f"[TTS/Edge] {boundary_mode}#{attempt_idx + 1} ({timeout_sec}s) for {edge_voice}: "
                    f"{type(e).__name__}: {str(e)[:80]}"
                )

        streak = _EDGE_FAIL_STREAK.get(edge_tag, 0) + 1
        _EDGE_FAIL_STREAK[edge_tag] = streak
        if streak >= 2:
            mark_cooldown(edge_tag, 25.0)
            _EDGE_FAIL_STREAK[edge_tag] = 0
    return b"", [], 0, ""


async def synthesize_tts(
    text: str,
    voice: str = "kokoro:ngoc_huyen",
    rate: str = "+0%",
    pitch: str = "+0Hz",
    prefer_local: bool = True,
    force_skip_tier: Optional[str] = None,
    cancel_event: Optional[threading.Event] = None,
) -> Dict[str, Any]:
    """
    Bộ Điều Phối TTS Đa Tầng Zero-Delay V9 (Không nối đuôi timeout, ~0% rớt giọng mặc định):
    - Tiếng Việt (vi):
      * Mặc định (`prefer_local=True` — Studio AI Cục bộ):
        Tầng 1: Kokoro-Vietnamese 24kHz (6 giọng Nữ/Nam, 0 mạng, ~0.5s)
        -> Tầng 2: Piper VAIS-1000 ONNX (~0.35s, 0 mạng)
        -> Tầng 3: Edge-TTS Hoài My / Nam Minh (fail-fast 2.8s)
        -> Tầng 4: Google TTS (~0.4s)
      * Khi user chủ động chọn `EDGE` (`prefer_local=False`):
        Tầng 1: Edge-TTS Hoài My / Nam Minh (fail-fast 2.8s + cooldown 90s)
        -> Tầng 2: Kokoro-Vietnamese 24kHz (~0.5s)
        -> Tầng 3: Piper ONNX (~0.35s)
        -> Tầng 4: Google TTS
    - Quốc tế `en / ja / fr / es`:
      Ưu tiên Kokoro Multi khi prefer_local, còn lại ưu tiên Edge. Google TTS dự phòng.
    - Quốc tế `zh-CN / zh-TW / ko / de / ru / th / id`:
      Tầng 1: Edge-TTS (4.5s + cooldown 90s) -> Tầng 2: Google TTS (~0.4s)
    """
    clean_text = (text or "").strip()
    lang = _voice_to_lang(voice)
    rate_pct = _parse_rate_pct(rate)
    pitch_hz = _parse_pitch_hz(pitch)
    safe_rate = _sanitize_rate(rate)
    safe_pitch = _sanitize_pitch(pitch)
    is_male = _is_male_voice(voice)
    skip_tag = (force_skip_tier or "").strip().lower()

    audio_bytes = b""
    audio_mime = "audio/mpeg"
    boundaries: List[Dict[str, Any]] = []
    max_end_ms = 0
    used_engine = ""

    if skip_tag == "google_only":
        pass
    elif lang == "vi":
        edge_vi_voice = "vi-VN-NamMinhNeural" if is_male else "vi-VN-HoaiMyNeural"
        if prefer_local:
            # Tầng 1: Kokoro-Vietnamese 24kHz (Studio cục bộ, 0 mạng + mốc thời gian sóng âm thật từng câu!)
            if skip_tag != "kokoro":
                wav, dur, vid, kokoro_bnd = await _try_kokoro_vi(clean_text, voice, rate_pct, pitch_hz, cancel_event)
                if cancel_event is not None and cancel_event.is_set():
                    raise asyncio.CancelledError("TTS client disconnected")
                if wav:
                    audio_bytes, audio_mime, max_end_ms = wav, "audio/wav", dur
                    boundaries = kokoro_bnd
                    used_engine = f"kokoro:{vid}"

            # Tầng 2: Piper VAIS-1000 ONNX (Dự phòng cục bộ tức thì!)
            if cancel_event is not None and cancel_event.is_set():
                raise asyncio.CancelledError("TTS client disconnected")
            if not audio_bytes and skip_tag != "piper":
                wav, dur = await _try_piper_vi(clean_text, safe_rate, safe_pitch, is_male)
                if wav:
                    audio_bytes, audio_mime, max_end_ms = wav, "audio/wav", dur
                    used_engine = "piper:vi_VN-vais1000"

            # Tầng 3: Edge-TTS online dự phòng
            if cancel_event is not None and cancel_event.is_set():
                raise asyncio.CancelledError("TTS client disconnected")
            if not audio_bytes and skip_tag != "edge":
                ab, bnd, mend, eng = await _try_edge(clean_text, edge_vi_voice, safe_rate, safe_pitch, "vi")
                if ab:
                    audio_bytes, boundaries, max_end_ms, used_engine = ab, bnd, mend, eng
        else:
            # Người dùng chủ động chọn Microsoft Edge (Hoài My / Nam Minh): thử nhanh 2.8s -> dự phòng Kokoro-VI -> Piper!
            if skip_tag != "edge":
                ab, bnd, mend, eng = await _try_edge(clean_text, edge_vi_voice, safe_rate, safe_pitch, "vi")
                if ab:
                    audio_bytes, boundaries, max_end_ms, used_engine = ab, bnd, mend, eng

            if cancel_event is not None and cancel_event.is_set():
                raise asyncio.CancelledError("TTS client disconnected")
            if not audio_bytes and skip_tag != "kokoro":
                wav, dur, vid, kokoro_bnd = await _try_kokoro_vi(clean_text, voice, rate_pct, pitch_hz, cancel_event)
                if wav:
                    audio_bytes, audio_mime, max_end_ms = wav, "audio/wav", dur
                    boundaries = kokoro_bnd
                    used_engine = f"kokoro:{vid}"

            if cancel_event is not None and cancel_event.is_set():
                raise asyncio.CancelledError("TTS client disconnected")
            if not audio_bytes and skip_tag != "piper":
                wav, dur = await _try_piper_vi(clean_text, safe_rate, safe_pitch, is_male)
                if wav:
                    audio_bytes, audio_mime, max_end_ms = wav, "audio/wav", dur
                    used_engine = "piper:vi_VN-vais1000"
    else:
        tiers = ("kokoro", "edge") if prefer_local else ("edge", "kokoro")
        for tier in tiers:
            if cancel_event is not None and cancel_event.is_set():
                raise asyncio.CancelledError("TTS client disconnected")
            if audio_bytes:
                break
            if tier == skip_tag:
                continue
            if tier == "edge":
                ab, bnd, mend, eng = await _try_edge(clean_text, voice, safe_rate, safe_pitch, lang)
                if ab:
                    audio_bytes, boundaries, max_end_ms, used_engine = ab, bnd, mend, eng
                continue
            try:
                from kokoro_multi_engine import supports_kokoro_multi, synthesize_kokoro_multi
                if supports_kokoro_multi(lang):
                    k_speed = max(0.75, min(1.30, 1.0 + rate_pct / 100.0))
                    wav, dur, vname = await asyncio.wait_for(
                        asyncio.to_thread(synthesize_kokoro_multi, clean_text, lang, k_speed, is_male),
                        timeout=5.5,
                    )
                    if wav:
                        audio_bytes, audio_mime, max_end_ms = wav, "audio/wav", dur
                        used_engine = f"kokoro-multi:{vname or lang}"
            except Exception as kme:
                print(f"[TTS/Kokoro-Multi] fallback failed: {str(kme)[:100]}")

    # Lưới an toàn cuối cùng (Google TTS ~0.3s — dừng ngay nếu client đã hủy!)
    if cancel_event is not None and cancel_event.is_set():
        raise asyncio.CancelledError("TTS client disconnected")
    if not audio_bytes:
        try:
            audio_bytes = await asyncio.wait_for(
                asyncio.to_thread(_synth_google_translate_tts_sync, clean_text, lang),
                timeout=6.0,
            )
            if audio_bytes:
                audio_mime = "audio/mpeg"
                used_engine = f"gtts:{lang}"
        except Exception as ge:
            print(f"[TTS/GTTS] fallback failed: {str(ge)[:100]}")

    if not audio_bytes:
        raise RuntimeError("All TTS tiers failed to synthesize audio")

    bytes_per_ms = 4.0 if used_engine.startswith("gtts:") else 6.0
    duration_ms = max_end_ms if max_end_ms > 0 else max(600, int(len(audio_bytes) / bytes_per_ms))
    if not boundaries:
        boundaries = _estimate_word_boundaries(clean_text, duration_ms, lang=lang)

    return {
        "status": "SUCCESS",
        "boundary_mode": used_engine,
        "voice": voice,
        "rate": safe_rate,
        "pitch": safe_pitch,
        "audio_base64": f"data:{audio_mime};base64,{base64.b64encode(audio_bytes).decode('utf-8')}",
        "bytes": len(audio_bytes),
        "duration_ms": duration_ms,
        "metadata": boundaries,
    }
