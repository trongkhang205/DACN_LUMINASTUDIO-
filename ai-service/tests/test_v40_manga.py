import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import detector
import pipeline


class MangaOcrTest(unittest.TestCase):
    @patch.dict("os.environ", {"AI_LOCAL_ONLY": "1"})
    @patch("urllib.request.urlopen", side_effect=RuntimeError("offline test"))
    def test_no_remote_nmt_rescue_in_local_mode(self, urlopen):
        import translator
        translator._translate_google_free_batch(["A", "B"], "vi")
        urlopen.assert_not_called()

    @patch("pipeline.is_credit_or_qr_page", return_value=(False, ""))
    @patch("manga_onnx_detector.is_v11_detector_available", return_value=False)
    def test_one_broken_detector_keeps_the_other_page(self, *_):
        image = np.zeros((440, 340, 3), dtype=np.uint8)

        def recognize(img):
            if img[0, 0, 0]:
                raise RuntimeError("OCR unavailable")
            return [], None

        with patch.object(detector, "_get_rapidocr", return_value=recognize):
            pages = pipeline.MangaLocalizationPipeline().process_batch([image, image + 1])["pages"]
        self.assertEqual(pages[0]["skipped_reason"], "no_dialogue")
        self.assertTrue(pages[0]["final_image_base64"])
        self.assertEqual(pages[1]["status"], "ERROR")
        self.assertEqual(pages[1]["error_code"], "OCR_FAILED")
        self.assertFalse(pages[1].get("final_image_base64"))

    @patch("pipeline.is_credit_or_qr_page", return_value=(False, ""))
    @patch("manga_onnx_detector.is_v11_detector_available", return_value=False)
    @patch("detector._get_rapidocr", return_value=None)
    @patch("detector.detect_bubbles_vision", return_value=[])
    @patch("detector.detect_bubbles_opencv", return_value=[])
    def test_no_ocr_engine_cannot_certify_silence(self, *_):
        image = np.zeros((440, 340, 3), dtype=np.uint8)
        page = pipeline.MangaLocalizationPipeline().process_batch([image])["pages"][0]
        self.assertEqual(page["status"], "ERROR")
        self.assertEqual(page["error_code"], "OCR_FAILED")
