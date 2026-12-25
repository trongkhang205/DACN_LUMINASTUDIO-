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

    with _lock:
        if _keys_cache:
            return _keys_cache

        raw_multi = os.getenv("GEMINI_API_KEYS", "")
        keys = [k.strip() for k in raw_multi.split(",") if k.strip()]
        for single_env in ("GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"):
            val = (os.getenv(single_env) or "").strip()
            if val and val not in keys:
                keys.append(val)

        # Ưu tiên key chuẩn AI Studio (AIza...) lên trước để tránh đốt retry vào key Vertex Express
        aiza_keys = [k for k in keys if k.startswith("AIza")]
        other_keys = [k for k in keys if not k.startswith("AIza")]
        keys = aiza_keys + other_keys if aiza_keys else keys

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

# [V26-LocalFirstSpeed] Chỉ giữ các model Gemini thật sự còn sống làm dự phòng sau lumina-story:4b
# (Loại bỏ gemini-2.5-flash-lite & gemini-2.5-flash bị Google trả 404 NOT_FOUND gây đốt 30-55s/batch!)
GEMINI_FAST_POOL = [
    "gemini-flash-lite-latest",
]
# [V23-Speed] Bỏ gemini-2.5-flash khỏi backup pool vì 3/5 key mới trả 404 và 2/5 key cũ hay dính 429 -> nhảy thẳng sang Groq/Ollama tức thì!
GEMINI_BACKUP_POOL: List[str] = []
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
    keys = get_groq_keys()
    return keys[0] if keys else None


# ═══ [V23-HybridGroqOllama] Multi-Key Groq + Ollama Local Self-Hosted Helpers ═══
_groq_rr_lock = threading.Lock()
_groq_rr_idx = 0
_ollama_probe_lock = threading.Lock()
_ollama_probe_cache: Tuple[float, List[str]] = (0.0, [])


def get_groq_keys() -> List[str]:
    """Hỗ trợ 1 hoặc nhiều GROQ_API_KEYS (phân tách bằng dấu phẩy) + GROQ_API_KEY."""
    raw_multi = os.getenv("GROQ_API_KEYS", "")
    keys = [k.strip() for k in raw_multi.split(",") if k.strip()]
    single = (os.getenv("GROQ_API_KEY") or "").strip()
    if single and single not in keys:
        keys.append(single)
    return keys


def get_rotated_groq_keys() -> List[str]:
    global _groq_rr_idx
    keys = get_groq_keys()
    if len(keys) <= 1:
        return keys
    with _groq_rr_lock:
        start = _groq_rr_idx % len(keys)
        _groq_rr_idx += 1
    return keys[start:] + keys[:start]


def get_groq_text_model() -> str:
    return (os.getenv("GROQ_MODEL") or "llama-3.3-70b-versatile").strip()


def get_groq_vision_model() -> str:
    return (os.getenv("GROQ_VISION_MODEL") or "meta-llama/llama-4-scout-17b-16e-instruct").strip()


def get_ollama_base_url() -> str:
    return (os.getenv("OLLAMA_BASE_URL") or "http://127.0.0.1:11434").strip().rstrip("/")


def probe_ollama_models(force: bool = False) -> List[str]:
    """
    Thăm dò nhanh Ollama local (/api/tags, timeout 1.2s, cache 30s).
    Nếu chưa cài hoặc chưa bật Ollama -> trả [] ngay trong 0ms ở các lượt sau!
    """
    import json
    import time
    import urllib.request

    global _ollama_probe_cache
    now = time.monotonic()
    with _ollama_probe_lock:
        if not force and (now - _ollama_probe_cache[0]) < 30.0:
            return list(_ollama_probe_cache[1])

    models: List[str] = []
    try:
        req = urllib.request.Request(f"{get_ollama_base_url()}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=1.2) as resp:
            if resp.status == 200:
                payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
                models = [
                    str(m.get("name", "")).strip()
                    for m in (payload.get("models") or [])
                    if isinstance(m, dict) and str(m.get("name", "")).strip()
                ]
    except Exception:
        models = []

    with _ollama_probe_lock:
        _ollama_probe_cache = (time.monotonic(), models)
    return list(models)


def pick_ollama_model(need_vision: bool = False) -> Optional[str]:
    """Chọn model Ollama tốt nhất đã tải sẵn trên máy (tự phân biệt Vision vs Text)."""
    installed = probe_ollama_models()
    if not installed:
        return None

    env_pref = (
        os.getenv("OLLAMA_VISION_MODEL")
        if need_vision
        else (os.getenv("OLLAMA_STUDIO_MODEL") or os.getenv("OLLAMA_MODEL"))
    ) or ""
    env_pref = env_pref.strip()
    if env_pref:
        for m in installed:
            if m == env_pref or m.startswith(f"{env_pref}:"):
                return m

    if need_vision:
        for hint in ("gemma3", "qwen2.5vl", "qwen2-vl", "llava", "minicpm-v", "llama3.2-vision", "moondream"):
            for m in installed:
                if hint in m.lower():
                    return m
        return None

    for hint in (
        "lumina-story:4b-v3",
        "lumina-story:4b",
        "lumina-story",
        "qwen3:4b-instruct",
        "qwen2.5:3b",
        "qwen2.5:7b",
        "qwen2.5",
        "gemma3:4b",
        "gemma3",
        "llama3.2",
        "mistral",
        "phi",
    ):
        for m in installed:
            if hint in m.lower():
                return m
    return installed[0]


def is_local_first_mode() -> bool:
    """[V24-LuminaFirst] Mặc định ưu tiên model tự train lumina-story:4b làm Tầng #1, Cloud API xếp dự phòng phía sau."""
    return (os.getenv("AI_PRIORITY_MODE") or "local_first").strip().lower() != "cloud_first"


def is_local_only_mode() -> bool:
    """Khi AI_LOCAL_ONLY=1: khóa 100% không gọi Cloud API (Gemini/Groq/OpenAI/DeepSeek)."""
    return (os.getenv("AI_LOCAL_ONLY") or "0").strip().lower() in {"1", "true"}


def get_deepseek_key() -> Optional[str]:
    val = (os.getenv("DEEPSEEK_API_KEY") or "").strip()
    return val or None


def get_manga_translator_url() -> Optional[str]:
    """Tùy chọn adapter kết nối server zyddnys/manga-image-translator ngoài (vd http://127.0.0.1:5003)."""
    val = (os.getenv("MANGA_TRANSLATOR_URL") or "").strip().rstrip("/")
    return val or None
