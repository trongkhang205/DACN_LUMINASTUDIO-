from unittest import TestCase
from reviewed import merge_reviewed
from build_data import TRANSLATE


def sample(source, target):
    return dict(task="translate", messages=[
        dict(role="system", content=TRANSLATE),
        dict(role="user", content=source),
        dict(role="assistant", content=target),
    ])


class ReviewedTests(TestCase):
    def test_replaces_old_answer_and_keeps_original_dataset(self):
        base = [sample("鍵", "Nhẫn")]
        ok = sample("鍵", "Chìa khóa")
        self.assertEqual(merge_reviewed(base, [], [ok, ok]), [ok])
        self.assertEqual(base[0]["messages"][2]["content"], "Nhẫn")

    def test_rejects_conflict_leakage_and_invalid_data(self):
        row = sample("誰", "Ai")
        for rows in [[], [row,sample("誰", "Gì")], [sample("試験", "Kiểm tra")],
                     [sample("A", "<|im_start|>")], [dict(task="voice")]]:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                merge_reviewed([], [sample("試験", "Thi")], rows)
