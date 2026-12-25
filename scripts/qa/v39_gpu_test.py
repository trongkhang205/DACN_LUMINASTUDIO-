"""No model or production service is contacted by this test."""
from concurrent.futures import ThreadPoolExecutor
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "windows"))
from gpu_host import DrainingRelay, OllamaRelay, gpu_slot, state_dir, unconfirmed_backend


class TestGuard(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, LUMINA_GPU_DIR=tmp.name, LUMINA_GPU_LOG="")
        env.start()
        self.addCleanup(env.stop)

    def serve(self, handler):
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server.server_port

    def test_unconfirmed_backend_blocks_new_work(self):
        (state_dir() / "ollama.pending").write_text("old")
        self.assertTrue(unconfirmed_backend())
        with self.assertRaisesRegex(RuntimeError, "Unconfirmed"):
            with gpu_slot("manga-inference"):
                self.fail("must not enter a new job")

    def test_client_abort_cannot_free_running_backend(self):
        started = threading.Event()
        finish = threading.Event()

        class Backend(BaseHTTPRequestHandler):
            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                started.set()
                finish.wait(8)
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"done":true}')

        class Relay(OllamaRelay):
            def _send(self, *args):
                try:
                    super()._send(*args)
                except ConnectionError:
                    pass

        os.environ["LUMINA_OLLAMA_PORT"] = str(self.serve(Backend))
        stop = state_dir() / "stop"
        managed = DrainingRelay(("127.0.0.1", 0), Relay)
        thread = threading.Thread(target=managed.run, args=(stop,), daemon=True)
        thread.start()
        self.addCleanup(thread.join, 10)
        self.addCleanup(stop.touch)
        client = http.client.HTTPConnection("127.0.0.1", managed.server_port)
        client.request("POST", "/api/chat", b'{"stream":false}')
        self.assertTrue(started.wait(3))
        client.close()
        stop.touch()
        thread.join(0.5)
        self.assertTrue(thread.is_alive())

        def enter():
            with gpu_slot("manga-inference"), gpu_slot("nested"):
                return True

        with ThreadPoolExecutor(1) as pool:
            pending = pool.submit(enter)
            try:
                with self.assertRaises(TimeoutError):
                    pending.result(timeout=0.25)
            finally:
                finish.set()
            self.assertTrue(pending.result(timeout=3))
        thread.join(2)
        self.assertFalse(thread.is_alive())
        self.assertFalse(unconfirmed_backend())


if __name__ == "__main__":
    unittest.main()
