"""Prepare a separate training set from an explicitly exported correction notebook."""
import argparse
import json
import random
import unicodedata
from pathlib import Path
from build_data import TRANSLATE
from tune_dialogue import dataset


def key(text):
    return unicodedata.normalize("NFC", text.strip())


def merge_reviewed(base, valid, reviewed):
    excluded = {key(row["messages"][1]["content"]) for row in valid}
    accepted = {}
    for index, row in enumerate(reviewed, 1):
        try:
            system, user, answer = row["messages"]
            source, target = key(user["content"]), key(answer["content"])
            if (row["task"] != "translate" or system != {"role":"system", "content":TRANSLATE}
                    or user["role"] != "user" or answer["role"] != "assistant"
                    or not source or not target or source == target or "<|" in source + target
                    or max(len(source), len(target)) > 500):
                raise ValueError
        except (KeyError, ValueError, TypeError, AttributeError) as exc:
            raise ValueError(f"Invalid example at line {index}") from exc
        if source in excluded:
            raise ValueError(f"Validation overlap at line {index}")
        if source in accepted and accepted[source] != target:
            raise ValueError(f"Conflicting answers at line {index}")
        accepted[source] = target
    if not accepted:
        raise ValueError("No reviewed examples")
    merged = [r for r in base if key(r["messages"][1]["content"]) not in accepted]
    for source, target in accepted.items():
        merged.append(dict(task="translate", messages=[
            dict(role="system", content=TRANSLATE), dict(role="user", content=source),
            dict(role="assistant", content=target)]))
    return merged


def prepare_file(reviewed, output):
    base, valid = dataset()
    rows = [json.loads(s) for s in reviewed.read_text(encoding="utf-8-sig").splitlines() if s.strip()]
    train = merge_reviewed(base, valid, rows)
    random.Random(42).shuffle(train)
    output.mkdir(parents=True, exist_ok=False)
    for name, samples in [("train", train), ("valid", valid)]:
        with (output / (name + ".jsonl")).open("x", encoding="utf8") as f:
            for row in samples:
                print(json.dumps(row, ensure_ascii=False), file=f)
    print(f"Reviewed lines: {len(rows)}, training rows: {len(train)}, validation rows: {len(valid)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("reviewed", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    prepare_file(args.reviewed, args.output)
