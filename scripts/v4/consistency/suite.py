"""Validate the public development pilot without exposing the answer key."""
import hashlib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PILOT = Path(__file__).with_name("pilot.jsonl")
DATA = ROOT / "backups/v4"
GROUPS = ("translation", "names", "facts", "continuity", "structured", "instructions")
PROMPTS = {
    "translate": "Dịch sang tiếng Việt. Giữ nguyên nghĩa, vai, mốc giờ và phủ định. Chỉ trả bản dịch.",
    "write": "Viết tiếng Việt theo đúng yêu cầu và dữ kiện. Chỉ trả nội dung được yêu cầu.",
    "manga": "Dịch sang tiếng Việt. Chỉ trả mảng JSON đúng thứ tự, mỗi phần tử có id, original giữ nguyên ocr_hint và translated là bản dịch.",
    "voice": "Chỉ trả JSON segments chứa speaker, emotion, speed (0.84 đến 1.16), pause_ms (150 đến 800), breath_cue, text. Giữ nguyên lời và thứ tự.",
    "tags": "Chỉ trả JSON gồm prompt_en (tag tiếng Anh), negative_extra và scene_category (character hoặc background).",
    "storyboard": "Chỉ trả JSON có panels là mảng các khung gồm index bắt đầu từ 1 và description tiếng Việt.",
}


def read_rows(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf8").splitlines()]


def message(row):
    system = PROMPTS[row["task"]]
    if row["context"]:
        system += "\nNgữ cảnh tham khảo, không chép lại: " + "\n".join(row["context"])
    return {"system": system, "user": row["input"]}


def canonical(text):
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def validate_suite(path, train_paths, split="pilot"):
    rows = read_rows(path)
    sizes = {"pilot": (5,)*6, "dev": (96,64,64,64,56,56), "holdout": (24,16,16,16,14,14)}
    if Counter(r["group"] for r in rows) != dict(zip(GROUPS, sizes[split])):
        raise ValueError("invalid allocation")
    seen = set()
    families = set()
    for other in train_paths:
        for row in read_rows(other):
            if "messages" in row:
                seen.add(canonical(row["messages"][1]["content"]))
            else:
                seen.add(canonical(row["input"]))
                families.add(row["family"])
    for old in DATA.glob("*-eval.json"):
        for row in json.loads(old.read_text(encoding="utf8"))["results"]:
            seen.add(canonical(row["input"]))
    ids = set()
    for row in rows:
        key = canonical(row["input"])
        if not key or key in seen or row["family"] in families or row["id"] in ids:
            raise ValueError("duplicate or empty: " + row["id"])
        if not all(row.get(k) for k in ("source", "id", "family", "lang", "must")):
            raise ValueError("incomplete: " + row["id"])
        if not isinstance(row["must"], list) or not all(isinstance(x,str) and x.strip() for x in row["must"]):
            raise ValueError("invalid rubric")
        if row["task"] not in PROMPTS or not isinstance(row["context"], list):
            raise ValueError("invalid task or context")
        if re.search(r"\?{3,}|\ufffd", "\n".join(message(row).values())):
            raise ValueError("suspect encoding")
        ids.add(row["id"])
        seen.add(key)
        if split == "pilot":
            families.add(row["family"])
    return {"count":len(rows), "sha256":hashlib.sha256(Path(path).read_bytes()).hexdigest()}


if __name__ == "__main__":
    print(validate_suite(PILOT, [DATA/"train.jsonl", DATA/"valid.jsonl"]))
