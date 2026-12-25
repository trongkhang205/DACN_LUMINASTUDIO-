import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'ai-service'))
import gpu_gate


class GateTest(unittest.TestCase):
    def test_fake_request_waits(self):
        attempted = threading.Event()
        entered = threading.Event()
        lock = gpu_gate._try_lock

        def observe(file):
            attempted.set()
            lock(file)

        def fake_request():
            with gpu_gate.gpu_slot("ollama"):
                entered.set()

        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {
            "LUMINA_GPU_DIR": tmp, "LUMINA_GPU_LOG": ""
        }):
            self.assertEqual(gpu_gate.state_dir(), Path(tmp))
            with gpu_gate.gpu_slot("qa"), patch.object(gpu_gate, "_try_lock", observe):
                worker = threading.Thread(target=fake_request, daemon=True)
                worker.start()
                self.assertTrue(attempted.wait(2))
                self.assertFalse(entered.wait(0.15))
            worker.join(3)
            self.assertTrue(entered.is_set())
            self.assertFalse(worker.is_alive())
            Path(tmp, "ollama.pending").touch()
            with self.assertRaises(RuntimeError), gpu_gate.gpu_slot("qa"):
                self.fail("pending inference was ignored")
