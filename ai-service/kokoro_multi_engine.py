import io
import os
import re
import unicodedata
from functools import lru_cache
import threading
import time
import wave
from typing import Dict, Optional, Tuple

import numpy as np

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "kokoro_multi")
ONNX_PATH = os.path.join(MODEL_DIR, "kokoro-v1.0.int8.onnx")
VOICES_PATH = os.path.join(MODEL_DIR, "voices-v1.0.bin")

_LOCK = threading.Lock()
_INFER_LOCK = threading.Lock()
_KOKORO = None
_INIT_FAILED_UNTIL = 0.0

# Map ngôn ngữ & giới tính sang cặp giọng Kokoro-82M v1.0 chuẩn
MULTI_VOICE_MAP: Dict[str, Dict[str, str]] = {
    "en": {"female": "af_heart", "male": "am_michael", "lang": "en-us"},
    "ja": {"female": "jf_alpha", "male": "jm_kumo", "lang": "ja"},
    "fr": {"female": "ff_siwis", "male": "ff_siwis", "lang": "fr-fr"},
    "es": {"female": "ef_dora", "male": "em_alex", "lang": "es"},
}


@lru_cache(maxsize=1)
def _japanese_tagger():
    from fugashi import Tagger
    return Tagger()


def japanese_reading(text: str) -> str:
    """Convert Kanji and particles to spoken kana before eSpeak phonemization."""
    tokens = _japanese_tagger()(unicodedata.normalize("NFKC", text))
    reading = "".join((token.white_space or "") + (token.feature.pron or token.surface)
                      for token in tokens)
    if re.search(r"[\u3400-\u9fff]", reading):
        raise ValueError("Missing Japanese reading for Kanji")
    return reading


def japanese_phonemes(text: str) -> str:
    import phonemizer
    reading = japanese_reading(text).translate(str.maketrans("。、「」", '.,""'))
    ipa = phonemizer.phonemize(reading, language="ja", with_stress=True, preserve_punctuation=True)
    # eSpeak's central ä is absent from Kokoro's vocabulary and would be dropped.
    return ipa.replace("ä", "a").replace("\u031e", "").strip()


def supports_kokoro_multi(lang: str) -> bool:
    short = (lang or "").split("-")[0].lower()
    return short in MULTI_VOICE_MAP and os.path.exists(ONNX_PATH) and os.path.exists(VOICES_PATH) and time.monotonic() >= _INIT_FAILED_UNTIL


def _ensure_loaded() -> bool:
    """Load the multilingual model on CPU on first use."""
    global _KOKORO, _INIT_FAILED_UNTIL
    if _KOKORO is not None:
        return True
    if time.monotonic() < _INIT_FAILED_UNTIL:
        return False
    with _LOCK:
        if _KOKORO is not None:
            return True
        if time.monotonic() < _INIT_FAILED_UNTIL:
            return False
        if not os.path.exists(ONNX_PATH) or not os.path.exists(VOICES_PATH):
            return False
        try:
            import shutil
            import tempfile
            import espeakng_loader
            import onnxruntime as ort
            from kokoro_onnx import Kokoro, EspeakConfig

            # Đảm bảo toàn bộ đường dẫn (ONNX + voices + espeak-ng DLL + data) là thuần ASCII trên Windows có dấu Tiếng Việt!
            ascii_dir = os.path.join(tempfile.gettempdir(), "lumina_kokoro_multi")
            os.makedirs(ascii_dir, exist_ok=True)
            dst_onnx = os.path.join(ascii_dir, "kokoro-v1.0.int8.onnx")
            dst_voices = os.path.join(ascii_dir, "voices-v1.0.bin")
            if not os.path.exists(dst_onnx) or os.path.getsize(dst_onnx) != os.path.getsize(ONNX_PATH):
                shutil.copy2(ONNX_PATH, dst_onnx)
            if not os.path.exists(dst_voices) or os.path.getsize(dst_voices) != os.path.getsize(VOICES_PATH):
                shutil.copy2(VOICES_PATH, dst_voices)

            src_data = espeakng_loader.get_data_path()
            dst_data = os.path.join(ascii_dir, "espeak-ng-data")
            if not os.path.exists(os.path.join(dst_data, "phontab")):
                shutil.copytree(src_data, dst_data, dirs_exist_ok=True)

            src_lib = espeakng_loader.get_library_path()
            dst_lib = os.path.join(ascii_dir, os.path.basename(src_lib))
            if not os.path.exists(dst_lib):
                shutil.copy2(src_lib, dst_lib)

            _KOKORO = Kokoro.from_session(
                ort.InferenceSession(dst_onnx, providers=["CPUExecutionProvider"]),
                dst_voices,
                espeak_config=EspeakConfig(lib_path=dst_lib, data_path=dst_data),
            )
            print("[TTS/Kokoro-Multi] Lazy-loaded Kokoro-82M INT8 fallback ready (en/ja/fr/es).")
            return True
        except Exception as e:
            _INIT_FAILED_UNTIL = time.monotonic() + 60.0
            print(f"[TTS/Kokoro-Multi] Init failed (retry in 60s): {e}")
            return False


def synthesize_kokoro_multi(
    text: str,
    lang: str,
    speed: float = 1.0,
    is_male: bool = False,
) -> Tuple[bytes, int, str]:
    short = (lang or "").split("-")[0].lower()
    if short not in MULTI_VOICE_MAP:
        return b"", 0, ""
    if not _ensure_loaded() or _KOKORO is None:
        return b"", 0, ""

    cfg = MULTI_VOICE_MAP[short]
    v_name = cfg["male"] if is_male else cfg["female"]
    k_lang = cfg["lang"]
    clamped_speed = float(max(0.75, min(1.30, speed)))

    try:
        with _INFER_LOCK:
            if short == "ja":
                text = japanese_phonemes(text)
            samples, sr = _KOKORO.create(text, voice=v_name, speed=clamped_speed, lang=k_lang,
                                         is_phonemes=short == "ja")
        arr = np.asarray(samples, dtype=np.float32).reshape(-1)
        if arr.size == 0:
            return b"", 0, v_name
        peak = float(np.max(np.abs(arr)))
        if peak > 0.96:
            arr = arr * (0.96 / peak)
        pcm16 = np.clip(arr * 32767.0, -32768, 32767).astype(np.int16)
        dur_ms = max(400, int((pcm16.size / max(1, sr)) * 1000))
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(int(sr))
            wf.writeframes(pcm16.tobytes())
        return buf.getvalue(), dur_ms, v_name
    except Exception as e:
        print(f"[TTS/Kokoro-Multi] Synth failed ({short}): {e}")
        return b"", 0, v_name
