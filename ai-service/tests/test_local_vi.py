import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import translator


class LocalVietnameseTests(unittest.TestCase):
    @patch.dict("os.environ", {"AI_LOCAL_ONLY": "1", "AI_PRIORITY_MODE": "local_first"})
    @patch.object(translator, "is_in_cooldown", return_value=False)
    @patch.object(translator, "pick_ollama_model", return_value="test")
    @patch.object(translator, "_call_ollama_chat")
    def test_retry_only_missing_or_expanded_line_once(self, chat, *_):
        chat.side_effect = [
            ('[{"id":"t1","translated":"Đợi!"},{"id":"t2","translated":"Hai vé. Anh ấy tới."}]', "ollama:test"),
            ('[{"id":"t2","translated":"Hai vé."}]', "ollama:test"),
        ]
        rows = [{"id": i, "originalText": text} for i, text in enumerate(["Wait!", "Two tickets.", "Go!"])]
        result = translator.translate_batch_text_only([rows], "en", "vi")[0]
        self.assertEqual([b["translatedText"] for b in result], ["Đợi!", "Hai vé.", "Go!"])
        self.assertEqual(chat.call_count, 2)
        self.assertNotIn("Wait!", chat.call_args.args[0])
        self.assertEqual(result[2]["provider"], "original-untranslated")

    def test_only_remove_generated_id_suffix(self):
        for source, expected in [("Wait!", "Chờ đã!"), ("Wait! (t2)", "Chờ đã! (t2)")]:
            rows = [{"id": "t2", "originalText": source}]
            reply = [{"id": "t2", "translated": "Chờ đã! (t2)"}]
            self.assertTrue(translator._apply_translations(rows, reply, "ollama:test"))
            self.assertEqual(rows[0]["translatedText"], expected)

    def test_incomplete_reply_cannot_replace_a_line_with_metadata_or_another_line(self):
        for bad in ("", 'Tùng!", ", "speaker": "sfx', "미나가 왔다"):
            rows = [{"id": "t1", "originalText": "Wait!"}, {"id": "t2", "originalText": "Clang!"},
                    {"id": "t3", "originalText": "Go!"}]
            reply = [{"id": "t3", "translated": "Đi!"}, {"id": "t2", "translated": bad}]
            with patch.object(translator, "is_local_only_mode", return_value=True):
                self.assertTrue(translator._apply_translations(rows, reply, "ollama:test"))
            self.assertEqual([b["translatedText"] for b in rows], ["Wait!", "Clang!", "Đi!"])
            self.assertEqual([b["provider"] for b in rows[:2]], ["original-untranslated"] * 2)

    def test_mixed_batch_keeps_good_translation_and_flags_source(self):
        for source in ("미나는 열쇠를 주었다.", "鍵を返す", "不能走"):
            with self.subTest(source=source):
                rows = [{"id": "t1", "originalText": source}, {"id": "t2", "originalText": "Wait!"}]
                reply = [{"id": "t1", "translated": "Mina " + source},
                         {"id": "t2", "translated": "Đợi đã!"}]
                with patch.object(translator, "is_local_only_mode", return_value=True), \
                        patch.object(translator, "_translate_google_free_batch") as cloud:
                    self.assertTrue(translator._apply_translations(rows, reply, "ollama:test"))
                    cloud.assert_not_called()
                self.assertEqual(rows[0]["provider"], "original-untranslated")
                self.assertEqual(rows[0]["translatedText"], source)
                self.assertEqual(rows[1]["translatedText"], "Đợi đã!")

    def test_korean_target_keeps_hangul(self):
        rows = [{"id": "t1", "originalText": "Wait!"}]
        self.assertTrue(translator._apply_translations(rows, [{"id": "t1", "translated": "기다려!"}], "ollama:test", "ko"))
        self.assertEqual(rows[0]["translatedText"], "기다려!")
