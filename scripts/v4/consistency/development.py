"""Freeze local splits. No inference on holdout through this module."""
from collections import Counter
import json
import random

from suite import DATA, GROUPS, read_rows, validate_suite

FOLDER = DATA / "consistency/suite01"


def validate_pack(folder):
    train = [DATA/"train.jsonl", DATA/"valid.jsonl"]
    dev, closed = folder/"dev.jsonl", folder/"holdout.jsonl"
    manifest = dict(dev=validate_suite(dev,train,"dev"),
                    holdout=validate_suite(closed,train+[dev],"holdout"))
    rows = read_rows(dev)+read_rows(closed)
    if len({r['id'] for r in rows}) != 500:
        raise ValueError("cross-split id")
    if Counter(r["lang"] for r in rows if r["group"]=="translation") != dict(en=30,ja=30,zh=30,ko=30):
        raise ValueError("language allocation")
    return manifest


def select_cases(phase):
    if phase not in ("screen","dev"):
        raise ValueError("closed phase")
    rows = read_rows(FOLDER/"dev.jsonl")
    if phase == "screen":
        chosen=[]
        rng=random.Random(39)
        for group in GROUPS:
            pool=[r for r in rows if r["group"]==group]
            chosen.extend(pool[:5]+rng.sample(pool[5:],15))
        rows=chosen
    return rows


if __name__=="__main__":
    manifest = validate_pack(FOLDER)
    with (FOLDER/"frozen.json").open("x",encoding="utf8") as f:
        json.dump(manifest,f,indent=2)
    print(manifest)
