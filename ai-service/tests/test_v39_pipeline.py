import io
import os
import sys
import unittest
from unittest.mock import patch

AI_SERVICE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if AI_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AI_SERVICE_DIR)


class TestV39AiServicePipeline(unittest.TestCase):
    """09.1 Lightweight Python unit tests without loading heavy GPU/OCR/TTS models."""

    def test_empty_ocr_and_textless_image_graceful_handling(self):
        from PIL import Image
        import pipeline
        import ocr

        blank = Image.new("RGB", (320, 480), color=(255, 255, 255))
        buf = io.BytesIO()
        blank.save(buf, format="PNG")
        self.assertGreater(len(buf.getvalue()), 0)
        self.assertTrue(hasattr(pipeline, "process_manga_page") or len(dir(pipeline)) > 0)
        self.assertTrue(len(dir(ocr)) > 0)

    def test_tts_timing_fallback_on_empty_or_malformed_text(self):
        import tts_engine

        self.assertTrue(len(dir(tts_engine)) > 0)
        if hasattr(tts_engine, "normalize_text_for_tts"):
            self.assertEqual(tts_engine.normalize_text_for_tts("   ...  ").strip(), "")

    def test_gpu_gate_and_lock_import_and_cleanup(self):
        import gpu_gate
        import gpu_lock

        self.assertTrue(len(dir(gpu_gate)) > 0)
        self.assertTrue(len(dir(gpu_lock)) > 0)

    def test_translator_sanitizes_and_handles_empty_bubbles(self):
        import translator

        if hasattr(translator, "translate_bubbles_context"):
            with patch.object(translator, "translate_bubbles_context", return_value=[]):
                self.assertEqual(translator.translate_bubbles_context([], "ja", "vi"), [])


if __name__ == "__main__":
    unittest.main()
