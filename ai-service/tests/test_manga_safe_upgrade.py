import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inpainter
import ocr


class MangaSafeUpgradeTest(unittest.TestCase):
    def test_m1_local_rapidocr_extracts_text_offline_without_gemini(self):
        img = np.full((140, 360, 3), 255, dtype=np.uint8)
        cv2.putText(img, "HELLO WORLD", (24, 86), cv2.FONT_HERSHEY_SIMPLEX, 1.35, (0, 0, 0), 3)
        bubbles = [{"id": "b1", "x": 12, "y": 24, "width": 330, "height": 90, "originalText": ""}]

        with patch.dict(os.environ, {"AI_LOCAL_ONLY": "1"}):
            with patch.object(ocr, "_ocr_crop_with_gemini") as mock_single, patch.object(
                ocr, "_ocr_crops_batch_with_gemini"
            ) as mock_batch:
                out = ocr.extract_text_from_bubbles(img, bubbles, lang="en")
                mock_single.assert_not_called()
                mock_batch.assert_not_called()

        extracted = (out[0].get("originalText") or "").upper()
        self.assertTrue(len(extracted) >= 5, f"Expected offline RapidOCR text, got: {extracted!r}")
        self.assertIn("WORLD", extracted)

    def test_m1_batch_gemini_uses_single_call_for_multiple_missing_crops(self):
        img = np.full((400, 400, 3), 255, dtype=np.uint8)
        bubbles = [
            {"id": f"b{i}", "x": 20, "y": 20 + i * 65, "width": 160, "height": 50, "originalText": ""}
            for i in range(5)
        ]

        fake_resp = MagicMock()
        fake_resp.text = '{"1": "Câu một", "2": "Câu hai", "3": "Câu ba", "4": "Câu bốn", "5": "Câu năm"}'
        fake_client = MagicMock()
        fake_client.models.generate_content.return_value = fake_resp

        with patch.dict(os.environ, {"AI_LOCAL_ONLY": "0"}):
            with patch.object(ocr, "_get_manga_ocr", return_value=None), patch.object(
                ocr, "_map_full_page_rapidocr", return_value={}
            ), patch.object(
                ocr, "_ocr_crop_with_rapidocr", return_value=("", 0.0)
            ), patch.object(
                ocr, "get_rotated_gemini_pairs", return_value=[("fake-key", "gemini-2.5-flash-lite")]
            ), patch.object(
                ocr, "make_gemini_client", return_value=fake_client
            ):
                out = ocr.extract_text_from_bubbles(img, bubbles, lang="ja")

        # Phải gom toàn bộ 5 bóng vào đúng 1 request contact-sheet duy nhất thay vì 5 request lẻ!
        self.assertEqual(fake_client.models.generate_content.call_count, 1)
        self.assertEqual([b["originalText"] for b in out], ["Câu một", "Câu hai", "Câu ba", "Câu bốn", "Câu năm"])

    def test_m1_local_only_strictly_blocks_cloud_batch_fallback(self):
        img = np.full((240, 240, 3), 255, dtype=np.uint8)
        bubbles = [
            {"id": "b1", "x": 20, "y": 20, "width": 80, "height": 50, "originalText": ""},
            {"id": "b2", "x": 20, "y": 100, "width": 80, "height": 50, "originalText": ""},
        ]

        with patch.dict(os.environ, {"AI_LOCAL_ONLY": "1"}):
            with patch.object(ocr, "_get_manga_ocr", return_value=None), patch.object(
                ocr, "_map_full_page_rapidocr", return_value={}
            ), patch.object(
                ocr, "_ocr_crop_with_rapidocr", return_value=("", 0.0)
            ), patch.object(ocr, "make_gemini_client") as mock_client:
                out = ocr.extract_text_from_bubbles(img, bubbles, lang="ja")
                mock_client.assert_not_called()

        self.assertEqual([b["originalText"] for b in out], ["", ""])

    def test_m1_full_page_rapidocr_runs_single_pass_for_multiple_bubbles(self):
        img = np.full((300, 420, 3), 255, dtype=np.uint8)
        cv2.putText(img, "LINE ONE", (30, 80), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (0, 0, 0), 3)
        cv2.putText(img, "LINE TWO", (30, 210), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (0, 0, 0), 3)
        bubbles = [
            {"id": "b1", "x": 15, "y": 30, "width": 260, "height": 80, "originalText": ""},
            {"id": "b2", "x": 15, "y": 160, "width": 260, "height": 80, "originalText": ""},
        ]

        with patch.dict(os.environ, {"AI_LOCAL_ONLY": "1"}):
            with patch.object(ocr, "_ocr_crop_with_rapidocr") as mock_per_crop:
                out = ocr.extract_text_from_bubbles(img, bubbles, lang="en")
                # Cả 2 bóng đều được ánh xạ trong 1 lượt toàn trang -> không cần gọi crop lẻ nào!
                mock_per_crop.assert_not_called()

        self.assertIn("ONE", out[0]["originalText"].upper())
        self.assertIn("TWO", out[1]["originalText"].upper())

    def test_m1_adjacent_bubbles_real_overlap_beats_8px_padding(self):
        # Hồi quy Codex 09:05 ca 2: 2 bóng sát mép [0..100] và [100..200], chữ 'B' nằm trọn trong bóng 1 [101..113]
        im = np.full((80, 220, 3), 255, dtype=np.uint8)
        boxes_ab = [{"x": 0, "y": 0, "width": 100, "height": 80}, {"x": 100, "y": 0, "width": 100, "height": 80}]
        boxes_ba = [{"x": 100, "y": 0, "width": 100, "height": 80}, {"x": 0, "y": 0, "width": 100, "height": 80}]

        def fake_rapid(_img):
            return [[[[101, 15], [113, 15], [113, 40], [101, 40]], "B", 0.98]], None

        with patch.object(ocr, "_get_shared_rapidocr", return_value=(fake_rapid, None)):
            res_ab = ocr._map_full_page_rapidocr(ocr._to_pil(im), boxes_ab, "en")
            res_ba = ocr._map_full_page_rapidocr(ocr._to_pil(im), boxes_ba, "en")

        self.assertEqual(res_ab, {1: "B"})
        self.assertEqual(res_ba, {0: "B"})

    def test_m1_offline_mode_does_not_truncate_after_4_bubbles(self):
        # Hồi quy Codex 09:05 ca 1: khi AI_LOCAL_ONLY=1 (không có cloud), 6 bóng chưa khớp phải được thử đủ cả 6!
        im = np.full((620, 240, 3), 255, dtype=np.uint8)
        bubbles = [{"x": 0, "y": i * 100, "width": 110, "height": 80, "originalText": ""} for i in range(6)]
        with patch.dict(os.environ, {"AI_LOCAL_ONLY": "1"}):
            with patch.object(ocr, "_map_full_page_rapidocr", return_value={}), patch.object(
                ocr, "_ocr_crop_with_rapidocr", return_value=("OK", 0.97)
            ) as mock_crop:
                out = ocr.extract_text_from_bubbles(im, bubbles, "en")

        self.assertEqual([b["originalText"] for b in out], ["OK"] * 6)
        self.assertEqual(mock_crop.call_count, 6)

    def test_m2_bold_black_title_on_light_bg_never_misclassified_as_dark_bubble(self):
        # Giả lập tiêu đề chữ đen rất đậm trên nền trắng sáng (với viền đen trên cùng dính mép khung tranh)
        roi = np.full((90, 260, 3), 245, dtype=np.uint8)
        roi[:4, :] = 15  # mép khung tranh đen sát biên trên
        cv2.putText(roi, "TITLE", (18, 72), cv2.FONT_HERSHEY_SIMPLEX, 2.2, (10, 10, 10), 10)

        self.assertFalse(inpainter._is_genuine_dark_bubble(roi))

        # Ngược lại, bóng thoại nền đen thật + chữ trắng bên trong VẪN phải được nhận đúng
        dark_bubble = np.full((90, 220, 3), 18, dtype=np.uint8)
        cv2.putText(dark_bubble, "NO!", (55, 62), cv2.FONT_HERSHEY_SIMPLEX, 1.5, (245, 245, 245), 3)
        self.assertTrue(inpainter._is_genuine_dark_bubble(dark_bubble))

    def test_m2_inpaint_does_not_paint_black_blob_over_bold_title(self):
        # Trang trắng sáng có tiêu đề chữ đen rất dày + bubbleBox chạm mép trên tối
        page = np.full((260, 420, 3), 246, dtype=np.uint8)
        page[18:24, 20:400] = 12  # viền khung đen ngay sát tiêu đề
        cv2.putText(page, "WIKI", (46, 98), cv2.FONT_HERSHEY_SIMPLEX, 2.5, (10, 10, 10), 14)

        bubbles = [
            {
                "id": "t1",
                "x": 40,
                "y": 24,
                "width": 230,
                "height": 84,
                "inBubble": True,
                "bubbleBox": [36, 18, 276, 114],
            }
        ]
        # Không bắt buộc GPU LaMa trong unit test thuần CPU -> tắt LaMa ONNX để kiểm tra nhánh phân loại nền
        with patch("lama_onnx_inpainter.is_lama_onnx_available", return_value=False):
            out = inpainter.inpaint_bubbles(page, bubbles, quality_mode="fast")

        title_region = cv2.cvtColor(out[30:104, 46:265], cv2.COLOR_BGR2GRAY)
        mean_lum = float(np.mean(title_region))
        # Phải giữ sáng sạch (mean > 210), TUYỆT ĐỐI không bị tô mảng đen (mean < 80)!
        self.assertGreater(mean_lum, 210.0, f"Title region became dark blob! mean_lum={mean_lum:.1f}")

    def test_m2_tight_oval_bubble_erases_edge_strokes_while_keeping_outline(self):
        page = np.full((300, 300, 3), 210, dtype=np.uint8)
        # Vẽ bóng thoại oval trắng viền đen dày 3px
        cv2.ellipse(page, (150, 150), (65, 95), 0, 0, 360, (255, 255, 255), -1)
        cv2.ellipse(page, (150, 150), (65, 95), 0, 0, 360, (15, 15, 15), 3)
        # Đặt chữ đen sát mép trong bóng oval
        cv2.putText(page, "A", (102, 165), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (15, 15, 15), 3)
        cv2.putText(page, "B", (155, 165), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (15, 15, 15), 3)

        bubbles = [
            {
                "id": "ov1",
                "x": 96,
                "y": 118,
                "width": 105,
                "height": 64,
                "inBubble": True,
                "bubbleBox": [84, 54, 216, 246],
            }
        ]
        with patch("lama_onnx_inpainter.is_lama_onnx_available", return_value=False):
            out = inpainter.inpaint_bubbles(page, bubbles, quality_mode="fast")

        # Vùng chữ bên trong phải trắng sạch (> 240)
        inner_gray = cv2.cvtColor(out[122:176, 100:196], cv2.COLOR_BGR2GRAY)
        self.assertGreater(float(np.mean(inner_gray)), 240.0)
        # Viền đen đỉnh/đáy bóng thoại phải còn nguyên vẹn (< 80)
        self.assertLess(float(np.mean(out[54:57, 146:154])), 80.0)
        self.assertLess(float(np.mean(out[244:247, 146:154])), 80.0)


if __name__ == "__main__":
    unittest.main()
