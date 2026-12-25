"""Structural checks only. Matching a JSON shape never proves semantic fidelity."""
import json
from collections import Counter


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def schema_ok(case, obj):
    task = case["task"]
    if task == "manga":
        source = json.loads(case["input"])
        return isinstance(obj, list) and len(obj) == len(source) and all(
            item["id"] == src["id"] and item["original"] == src["ocr_hint"]
            and nonempty(item["translated"]) and item["translated"] != item["original"]
            for item, src in zip(obj, source))
    if task == "voice":
        items = obj["segments"]
        return isinstance(items, list) and "\n".join(
            s["speaker"] + " | " + s["text"] for s in items
        ) == case["input"] and all(
            type(s["speed"]) in (int, float) and 0.84 <= s["speed"] <= 1.16
            and type(s["pause_ms"]) is int and 150 <= s["pause_ms"] <= 800
            and nonempty(s["emotion"]) and nonempty(s["breath_cue"]) for s in items)
    if task == "tags":
        return (nonempty(obj["prompt_en"]) and nonempty(obj["negative_extra"])
                and obj["scene_category"] in ("character", "background"))
    if task == "storyboard":
        items = obj["panels"]
        return isinstance(items, list) and len(items) == 2 and all(
            type(s["index"]) is int and s["index"] == i and nonempty(s["description"])
            for i,s in enumerate(items,1))
    raise ValueError("unknown structured task")


def grade_attempt(case, result):
    text = result.get("text")
    reason = result.get("error")
    schema = None
    if not reason and (result.get("done") != "stop" or not nonempty(text)):
        reason = "incomplete"
    if not reason and case["group"] == "structured":
        try:
            schema = schema_ok(case, json.loads(text))
        except (TypeError, ValueError, KeyError, IndexError):
            schema = False
        if not schema:
            reason = "schema"
    return {"verdict": "fail" if reason else "review", "reason":reason, "schemaPass":schema}


def summarize(rows, case_ids, attempt=1):
    """One model, one attempt level. Only human-confirmed passes count."""
    cases = {key:{} for key in case_ids}
    counts = Counter()
    for row in rows:
        if row["attempt"] != attempt:
            continue
        votes = cases[row["caseId"]]
        i = row["repeat"]
        if i not in range(3) or i in votes or row["verdict"] not in ("pass","fail","review"):
            raise ValueError("invalid or duplicate grade")
        votes[i] = row["verdict"]
    for votes in cases.values():
        if len(votes) < 3:
            counts["missing"] += 1
        elif "review" in votes.values():
            counts["pending"] += 1
        else:
            counts[("zero","one","two","stable")[list(votes.values()).count("pass")]] += 1
    return {k:counts[k] for k in ("missing","pending","zero","one","two","stable")}
