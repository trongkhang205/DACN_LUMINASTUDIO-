"""Managed entry points. The renderer retains its own asyncio lock and thermal guard."""
import asyncio
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ai-service"))
from gpu_gate import gpu_slot, state_dir, unconfirmed_backend


class OllamaRelay(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def _send(self, status, data):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _forward(self, data=None):
        # Never inherit the browser deadline. A disconnected client can leave live inference.
        conn = http.client.HTTPConnection("127.0.0.1", int(os.getenv("LUMINA_OLLAMA_PORT","11434")), timeout=4)
        try:
            conn.connect()
            conn.sock.settimeout(300 if data is not None else 4)
            pending = state_dir() / "ollama.pending"
            if data is not None:
                pending.write_text(str(os.getpid()), encoding="ascii")
            conn.request(self.command, self.path, data, {"Content-Type":"application/json"})
            resp = conn.getresponse()
            payload = resp.read()
            if data is not None:
                pending.unlink()
            return resp.status, payload
        finally:
            conn.close()

    def do_GET(self):
        if self.path not in ("/api/ps", "/api/tags"):
            return self.send_error(404)
        try:
            if self.path == "/api/tags" and unconfirmed_backend():
                return self._send(503, b'{"gpu_blocked":true}')
            self._send(*self._forward())
        except (OSError, http.client.HTTPException):
            self.send_error(503)

    def do_POST(self):
        if self.path not in ("/api/chat", "/api/generate"):
            return self.send_error(404)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 32*1024*1024:
                return self.send_error(413)
            request = json.loads(self.rfile.read(size))
            if not isinstance(request, dict):
                return self.send_error(400)
            request["stream"] = False
            with gpu_slot("ollama"):
                status, payload = self._forward(json.dumps(request).encode())
        except ValueError:
            return self.send_error(400)
        except (OSError, RuntimeError, http.client.HTTPException):
            return self.send_error(503)
        self._send(status, payload)


class DrainingRelay(ThreadingHTTPServer):
    # server_close joins all accepted requests, including those whose client went away.
    daemon_threads = False

    def run(self, stop):
        with self:
            self.timeout = 0.25
            while not stop.exists():
                self.handle_request()


class ManagedRenderer:
    def __init__(self, app):
        self.app = app
        self.running = set()
        self.queue = asyncio.Lock()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] not in {
            "/api/v1/preencode-batch", "/api/v1/generate", "/api/v1/refine"
        }:
            return await self.app(scope, receive, send)
        loop = asyncio.get_running_loop()

        def execute():
            # Acquire and release on one thread. Run the actual ASGI app on its own event loop.
            with gpu_slot("renderer"):
                asyncio.run_coroutine_threadsafe(self.app(scope, receive, send), loop).result()

        async def serialized():
            async with self.queue:
                await asyncio.to_thread(execute)

        task = asyncio.create_task(serialized())
        self.running.add(task)
        task.add_done_callback(self.running.discard)
        await asyncio.shield(task)


if __name__ == "__main__":
    port = int(sys.argv[2])
    if sys.argv[1] == "relay":
        with DrainingRelay(("127.0.0.1", port), OllamaRelay) as relay:
            if os.getenv("LUMINA_RELAY_STOP"):
                relay.run(Path(os.environ["LUMINA_RELAY_STOP"]))
            else:
                relay.serve_forever()
    elif sys.argv[1] == "renderer":
        import uvicorn
        sys.path.insert(0, os.getcwd())
        import server
        # Renderer unload requests are already inside the slot. Calling the relay would deadlock.
        server.OLLAMA_URL = "http://127.0.0.1:" + os.getenv("LUMINA_OLLAMA_PORT","11434")
        uvicorn.run(ManagedRenderer(server.app), host="127.0.0.1", port=port, interface="asgi3")
    else:
        raise SystemExit("Unknown service")
