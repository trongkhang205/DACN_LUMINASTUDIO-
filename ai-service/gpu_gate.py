"""One physical GPU for the managed Lumina processes. No lock expiry."""
import contextlib
import http.client
import functools
import json
import os
from pathlib import Path
import subprocess
import threading
import time
import uuid

_local = threading.local()


def state_dir():
    root = Path(os.getenv("LUMINA_GPU_DIR") or (Path(os.getenv("LOCALAPPDATA") or Path.home()) / "Lumina" / "gpu"))
    root.mkdir(parents=True, exist_ok=True)
    return root


def _memory():
    try:
        return int(subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
            timeout=3, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
        ).splitlines()[0])
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _event(event, **fields):
    log = os.getenv("LUMINA_GPU_LOG")
    if log:
        row = dict(event=event, pid=os.getpid(), at=time.time_ns(), **fields)
        with open(log, "a", encoding="utf-8") as stream:
            stream.write(json.dumps(row) + "\n")


def _read_ai_service_secret() -> str:
    secret = (os.getenv("AI_SERVICE_SECRET") or "").strip()
    if secret:
        return secret
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if env_path.exists():
        try:
            for line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                s = line.strip()
                if s.startswith("AI_SERVICE_SECRET="):
                    val = s.split("=", 1)[1].strip().strip('"').strip("'")
                    if val:
                        return val
        except OSError:
            pass
    return ""


def _try_lock(file):
    file.seek(0)
    if os.name == "nt":
        import msvcrt
        msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl
        fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)


def unconfirmed_backend():
    root = state_dir()
    marker = root / "ollama.pending"
    if not marker.exists():
        return False
    with (root / "single-flight.lock").open("a+b") as lock:
        try:
            _try_lock(lock)
        except (PermissionError, BlockingIOError):
            return False  # active inference
        return marker.exists()


@contextlib.contextmanager
def gpu_slot(kind):
    if getattr(_local, "holding", False):
        yield
        return
    root = state_dir()
    ticket = uuid.uuid4().hex
    started = time.monotonic()
    waiting = root / (ticket + ".waiting")
    waiting.touch()
    try:
        with (root / "single-flight.lock").open("a+b") as lock:
            while True:
                try:
                    _try_lock(lock)
                    break
                except PermissionError:
                    time.sleep(0.05)
                except BlockingIOError:
                    time.sleep(0.05)
            waiting.unlink(missing_ok=True)
            if (root / "ollama.pending").exists():
                raise RuntimeError("Unconfirmed Ollama completion. Check the backend before resuming.")
            _local.holding = True
            try:
                _event("enter", kind=kind, ticket=ticket, wait_ms=round((time.monotonic()-started)*1000),
                       queued=len(list(root.glob("*.waiting"))), memory_mib=_memory() if os.getenv("LUMINA_GPU_LOG") else None)
                warm = root / "renderer.warm"
                manga_warm = root / "manga.warm"
                if kind == "renderer":
                    if manga_warm.exists():
                        ai_headers = {}
                        secret = _read_ai_service_secret()
                        if secret:
                            ai_headers["X-Internal-API-Key"] = secret
                        conn = http.client.HTTPConnection("127.0.0.1", int(os.getenv("LUMINA_AI_PORT", "8001")), timeout=15)
                        released_ok = False
                        try:
                            conn.request("POST", "/api/v1/release-gpu", b"", ai_headers)
                            res = conn.getresponse()
                            res.read()
                            released_ok = (res.status == 200)
                        except OSError:
                            released_ok = True  # :8001 offline -> no VRAM held
                        finally:
                            conn.close()
                        if released_ok:
                            manga_warm.unlink(missing_ok=True)
                    warm.touch()
                elif kind.startswith("manga"):
                    manga_warm.touch()
                if kind != "renderer" and warm.exists():
                    # The unload endpoint uses only the renderer-local lock. The external gate
                    # is always acquired before that local lock on render requests.
                    conn = http.client.HTTPConnection("127.0.0.1", int(os.getenv("LUMINA_RENDERER_PORT","8002")), timeout=30)
                    try:
                        conn.request("POST","/api/v1/unload", b"")
                        res = conn.getresponse()
                        res.read()
                        if res.status != 200:
                            raise RuntimeError("Renderer unload not confirmed")
                        warm.unlink(missing_ok=True)
                    except ConnectionRefusedError:
                        # [V43.1-R08] Neu :8002 da tat (ConnectionRefused) VA nvidia-smi xac nhan VRAM < 2000 MiB
                        # (Animagine XL 4.0 chiem >5000 MiB khi nap), day la tep renderer.warm ton dong tu phien cu -> don an toan!
                        used_mib = _memory()
                        if used_mib is not None and used_mib < 2000:
                            warm.unlink(missing_ok=True)
                            _event("stale_renderer_warm_cleared", memory_mib=used_mib)
                        else:
                            raise RuntimeError("Renderer not reachable, check its process before resuming")
                    finally:
                        conn.close()
                yield
            finally:
                _local.holding = False
                _event("exit", kind=kind, ticket=ticket)
    finally:
        waiting.unlink(missing_ok=True)


def gpu_job(kind):
    def wrap(fn):
        @functools.wraps(fn)
        def guarded(*args, **kwargs):
            with gpu_slot(kind):
                return fn(*args, **kwargs)
        return guarded
    return wrap
