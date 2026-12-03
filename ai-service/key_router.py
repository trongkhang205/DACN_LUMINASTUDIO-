import hashlib
import itertools
import os
import threading
from typing import List, Optional, Tuple
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

_lock = threading.Lock()
_keys_cache: List[str] = []
_cycle = None


def get_gemini_keys() -> List[str]:
    """
    Hỗ trợ nhiều API key qua biến GEMINI_API_KEYS="key1,key2,key3"
    (tự fallback sang GEMINI_API_KEY / GOOGLE_GENERATIVE_AI_API_KEY).
    """
    global _keys_cache, _cycle
    if _keys_cache:
        return _keys_cache

    raw_multi = os.getenv("GEMINI_API_KEYS", "")
    keys = [k.strip() for k in raw_multi.split(",") if k.strip()]
    for single_env in ("GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"):
        val = (os.getenv(single_env) or "").strip()
        if val and val not in keys:
            keys.append(val)

    _keys_cache = keys
    _cycle = itertools.cycle(keys) if keys else None
    return _keys_cache


def get_rotated_gemini_keys() -> List[str]:
    """Trả về danh sách key đã xoay vòng (Round-Robin) để chia tải đều."""
    keys = get_gemini_keys()
    if not keys:
        return []
    if len(keys) == 1:
        return keys
    with _lock:
        first = next(_cycle)
    idx = keys.index(first)
    return keys[idx:] + keys[:idx]


def make_gemini_client(api_key: str, timeout_ms: int = 12000):
    """
    Khởi tạo Google GenAI SDK với:
    - api_version='v1beta'
    - timeout cứng >= 10s (yêu cầu tối thiểu của Google)
    - retry_options(attempts=1): TẮT retry ngầm theo hàm mũ của SDK (mặc định thử lại 5 lần gây treo 30-60s!),
      để khi 1 cặp (key, model) báo 429/503/404 -> thất bại trong ~0.4s và nhảy TỨC THÌ sang bể khác trong 1.5s!
    """
    from google import genai
    from google.genai import types

    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            api_version="v1beta",
            timeout=timeout_ms,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )


_cooldown_lock = threading.Lock()
_model_cooldowns: dict = {}
_model_rr_lock = threading.Lock()
_model_rr_idx = 0
_pair_rr_idx = 0

# V13.4: Chỉ giữ nhóm model SIÊU TỐC ĐÃ ĐO THỰC TẾ (1.5s-2.7s trên ảnh manga thật) trong tầng ưu tiên 1:
# - gemini-3.5-flash-lite (4 key = 4 bể, 1.5-2.7s)
# - gemini-flash-lite-latest (4 key = 4 bể, 1.5-2.2s)
# - gemini-2.5-flash (2 key cũ = 2 bể, 1.8-2.7s; 2 key mới tự cooldown 404 3600s ngay lần chạm đầu)
# => 10 bể siêu tốc độc lập!
# Loại bỏ hẳn gemini-3.1-flash-lite-preview (liên tục 503/504/9.5s) và đẩy gemini-3.1-flash-lite (6.2-11.5s) xuống dự phòng!
GEMINI_FAST_POOL = [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-2.5-flash",
]
GEMINI_BACKUP_POOL: List[str] = [
    "gemini-3.1-flash-lite",
]
GEMINI_FAST_CASCADE = GEMINI_FAST_POOL + GEMINI_BACKUP_POOL


def key_fingerprint(api_key: str) -> str:
    """Dấu vân tay ngắn 8 ký tự cho API key (an toàn log, KHÔNG bao giờ in lộ key thật)."""
    return hashlib.sha256((api_key or "").encode("utf-8")).hexdigest()[:8]


def is_in_cooldown(tag: str) -> bool:
    import time
    with _cooldown_lock:
        until = _model_cooldowns.get(tag, 0.0)
        return time.monotonic() < until


def mark_cooldown(tag: str, seconds: float = 45.0):
    import time
    with _cooldown_lock:
        _model_cooldowns[tag] = time.monotonic() + seconds


def is_key_model_in_cooldown(api_key: str, model_name: str) -> bool:
    """Kiểm tra cooldown riêng cho từng cặp (key, model) để 1 key bị 404/429 KHÔNG khóa oan các key còn lại!"""
    return is_in_cooldown(f"gemini:{key_fingerprint(api_key)}:{model_name}")


def mark_key_model_cooldown(api_key: str, model_name: str, seconds: float = 65.0):
    """Đánh dấu cooldown riêng cho đúng cặp (key, model)."""
    mark_cooldown(f"gemini:{key_fingerprint(api_key)}:{model_name}", seconds)


def _build_diagonal_pairs(keys: List[str], models: List[str]) -> List[Tuple[str, str]]:
    nk = len(keys)
    nm = len(models)
    if nk == 0 or nm == 0:
        return []
    out: List[Tuple[str, str]] = []
    seen = set()
    for step in range(nk * nm):
        ki = step % nk
        mi = (step + (step // nk)) % nm if nk == nm else step % nm
        if (ki, mi) not in seen:
            seen.add((ki, mi))
            out.append((keys[ki], models[mi]))
    for ki in range(nk):
        for mi in range(nm):
            if (ki, mi) not in seen:
                seen.add((ki, mi))
                out.append((keys[ki], models[mi]))
    return out


def get_rotated_gemini_pairs() -> List[Tuple[str, str]]:
    """
    Trả về danh sách cặp (api_key, model_name) ĐANG KHỎE theo đúng thứ tự 2 tầng:
    - Tầng 1 (xoay vòng chéo): 10 bể siêu tốc 1.5-2.7s (3.5-flash-lite, flash-lite-latest, 2.5-flash).
    - Tầng 2 (dự phòng ở cuối): gemini-3.1-flash-lite (chỉ dùng nếu Tầng 1 tạm nghẽn hết).
    """
    global _pair_rr_idx
    keys = get_gemini_keys()
    if not keys:
        return []

    fast_active = [
        (k, m) for (k, m) in _build_diagonal_pairs(keys, GEMINI_FAST_POOL)
        if not is_key_model_in_cooldown(k, m)
    ]
    backup_active = [
        (k, m) for (k, m) in _build_diagonal_pairs(keys, GEMINI_BACKUP_POOL)
        if not is_key_model_in_cooldown(k, m)
    ]

    if len(fast_active) > 1:
        with _model_rr_lock:
            start = _pair_rr_idx % len(fast_active)
            _pair_rr_idx += 1
        fast_active = fast_active[start:] + fast_active[:start]
    elif len(backup_active) > 1:
        with _model_rr_lock:
            start = _pair_rr_idx % len(backup_active)
            _pair_rr_idx += 1
        backup_active = backup_active[start:] + backup_active[:start]

    return fast_active + backup_active


def get_active_gemini_cascade(rotate: bool = True) -> List[str]:
    """Giữ tương thích cũ: trả về danh sách model còn ít nhất 1 key chưa cooldown."""
    global _model_rr_idx
    keys = get_gemini_keys()
    if not keys:
        return []
    fast_ready = [
        m for m in GEMINI_FAST_POOL
        if any(not is_key_model_in_cooldown(k, m) for k in keys)
    ]
    backup_ready = [
        m for m in GEMINI_BACKUP_POOL
        if any(not is_key_model_in_cooldown(k, m) for k in keys)
    ]
    if not fast_ready and not backup_ready:
        return []
    if rotate and len(fast_ready) > 1:
        with _model_rr_lock:
            start = _model_rr_idx % len(fast_ready)
            _model_rr_idx += 1
        fast_ready = fast_ready[start:] + fast_ready[:start]
    return fast_ready + backup_ready


def get_openai_key() -> Optional[str]:
    val = (os.getenv("OPENAI_API_KEY") or "").strip()
    return val or None


def get_groq_key() -> Optional[str]:
    val = (os.getenv("GROQ_API_KEY") or "").strip()
    return val or None


def get_deepseek_key() -> Optional[str]:
    val = (os.getenv("DEEPSEEK_API_KEY") or "").strip()
    return val or None


def get_manga_translator_url() -> Optional[str]:
    """Tùy chọn adapter kết nối server zyddnys/manga-image-translator ngoài (vd http://127.0.0.1:5003)."""
    val = (os.getenv("MANGA_TRANSLATOR_URL") or "").strip().rstrip("/")
    return val or None
