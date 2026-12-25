import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


class TranslationFallbackTests(unittest.TestCase):
    def test_local_only_keeps_source_without_cloud_label(self):
        import translator
        rows = [{"originalText": "At dawn."}, {"originalText": "Hello", "translatedText": "Chào", "provider": "local"}]
        with patch.object(translator, "is_local_only_mode", return_value=True), \
                patch.object(translator, "_translate_google_free_batch") as online:
            translator._fill_missing_translations(rows, "vi", "google-nmt-fallback")
            online.assert_not_called()
        self.assertEqual(rows[0]["provider"], "original-untranslated")
        self.assertEqual(rows[0]["translatedText"], "At dawn.")
        self.assertEqual(rows[1]["provider"], "local")

    def test_short_batch_and_empty_result(self):
        import translator
        rows = [{"originalText": s} for s in ["One", "Two", "Three"]]
        with patch.object(translator, "is_local_only_mode", return_value=False), \
                patch.object(translator, "_translate_google_free_batch", return_value=["Một", " "]):
            translator._fill_missing_translations(rows, "vi", "google-nmt-batch-fallback")
        self.assertEqual([b["translatedText"] for b in rows], ["Một", "Two", "Three"])
        self.assertEqual([b["provider"] for b in rows], ["google-nmt-batch-fallback", "original-untranslated", "original-untranslated"])
