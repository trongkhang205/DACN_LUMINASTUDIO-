import json
import unittest
from pathlib import Path
from tune_dialogue import dataset


class TrainingDataTests(unittest.TestCase):
    def test_disjoint_and_verbatim(self):
        train, valid = dataset()
        old = [json.loads(line) for line in Path("backups/v4/train.jsonl").read_text(encoding="utf8").splitlines()]
        def prompts(rows):
            return {r["messages"][1]["content"] for r in rows}
        self.assertFalse(prompts(train + old) & prompts(valid))
        self.assertEqual(len(prompts(train)), len(train))
        for rows in [train, valid]:
            self.assertEqual({r["task"] for r in rows}, {"translate", "voice", "tags"})
            for row in rows:
                if row["task"] == "voice":
                    _, source, answer = row["messages"]
                    lines = json.loads(answer["content"])["segments"]
                    self.assertEqual(source["content"], "\n".join(s["speaker"]+" | "+s["text"] for s in lines))
