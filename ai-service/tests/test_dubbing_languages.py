import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import kokoro_multi_engine as multi
import tts_engine as tts


class DubbingLanguages(unittest.IsolatedAsyncioTestCase):
    @patch("phonemizer.phonemize", return_value="dˈäɽe̞")
    def test_kokoro_keeps_japanese_a(self, phonemize):
        self.assertEqual(multi.japanese_phonemes("誰"), "dˈaɽe")
        self.assertEqual(phonemize.call_args.args[0], "ダレ")

    def test_japanese_reading(self):
        self.assertEqual(multi.japanese_reading("東京駅で待ってください。"), "トーキョーエキデマッテクダサイ。")

    @patch("kokoro_multi_engine.supports_kokoro_multi", return_value=True)
    @patch("kokoro_multi_engine.synthesize_kokoro_multi", return_value=(b"mock", 500, "jm_kumo"))
    @patch("tts_engine._try_edge", return_value=(b"mock", [], 500, "edge"))
    async def test_local_first(self, edge, local, _):
        result = await tts.synthesize_tts("東京駅", "ja-JP-KeitaNeural", prefer_local=True)
        self.assertEqual(result["boundary_mode"], "kokoro-multi:jm_kumo")
        edge.assert_not_called()
        local.assert_called_once_with("東京駅", "ja", 1.0, True)

    @patch("kokoro_multi_engine.supports_kokoro_multi", return_value=True)
    @patch("kokoro_multi_engine.synthesize_kokoro_multi", return_value=(b"", 0, ""))
    @patch("tts_engine._try_edge", return_value=(b"mock", [], 500, "edge"))
    async def test_fallback(self, edge, local, _):
        result = await tts.synthesize_tts("東京駅", "ja-JP-NanamiNeural", prefer_local=True)
        self.assertEqual(result["boundary_mode"], "edge")
        local.assert_called_once()
        edge.assert_awaited_once()
