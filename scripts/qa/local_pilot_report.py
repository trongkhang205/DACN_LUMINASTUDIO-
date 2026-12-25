"""Create an anonymized review packet only for a complete local pilot."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import secrets

ROOT = Path(__file__).resolve().parents[2]
PILOT = ROOT/"scripts/v4/consistency/pilot.jsonl"


def load_bundle(rows, cases, models):
    expected = {(name,c["id"],i) for name in models for c in cases for i in range(3)}
    actual = {(r["provider"],r["caseId"],r["repeat"]) for r in rows}
    if actual != expected or len(rows) != len(expected):
        raise ValueError("wrong, incomplete or duplicate run")
    if len({r["requestId"] for r in rows}) != len(rows) or any(r["attempt"] != 1 for r in rows):
        raise ValueError("invalid request id or attempt")


def blind(cases, rows, prompts):
    rubric = {c["id"]: c for c in cases}
    shuffled = list(rows)
    secrets.SystemRandom().shuffle(shuffled)
    answers, key = [], {}
    for row in shuffled:
        token = secrets.token_hex(10)
        key[token] = row["requestId"]
        case = rubric[row["caseId"]]
        answers.append(dict(token=token, instruction=prompts[case["task"]],
                            input=case["input"],context=case["context"],
                            must=case["must"],text=row["text"], fidelity=None,
                            naturalness=None, criticalFlags=[], note="", reviewer=""))
    return answers, key


def review_plan(packet,key,rows,cases):
    """Sample at least one fifth per model and group without revealing either."""
    groups = {case["id"]: case["group"] for case in cases}
    strata = {r["requestId"]:(r["provider"],groups[r["caseId"]]) for r in rows}
    buckets = {}
    for item in packet:
        buckets.setdefault(strata[key[item["token"]]],[]).append(item)
    sample = [item for bucket in buckets.values() for item in bucket[:math.ceil(len(bucket)/5)]]
    secrets.SystemRandom().shuffle(sample)
    return sample


def check_reviews(packet, grades, sample, second):
    def validate(original, marked):
        expected = {x["token"]:x for x in original}
        result = {}
        for item in marked:
            token = item["token"]
            if token not in expected or token in result:
                raise ValueError("unexpected or duplicate token")
            for field in ("text","input","context","instruction","must"):
                if item[field] != expected[token][field]:
                    raise ValueError("edited source")
            for field in ("fidelity","naturalness"):
                if type(item[field]) is not int or item[field] not in (0,1,2):
                    raise ValueError("incomplete grade")
            if not isinstance(item["criticalFlags"],list) or not item["reviewer"].strip():
                raise ValueError("missing reviewer or flags")
            result[token] = item
        if not result or result.keys() != expected.keys():
            raise ValueError("missing grades")
        return result

    def passed(row):
        return row["fidelity"]==2 and row["naturalness"]>=1 and not row["criticalFlags"]

    first = validate(packet, grades)
    other = validate(sample, second)
    disputes, critical = [], []
    for token, row in other.items():
        original = first[token]
        if row["reviewer"].strip().casefold()==original["reviewer"].strip().casefold():
            raise ValueError("need an independent second reviewer")
        if passed(row) != passed(original):
            disputes.append(token)
        if set(row["criticalFlags"]) != set(original["criticalFlags"]):
            critical.append(token)
    agreement = 1 - len(disputes)/len(other)
    return dict(agreement=agreement, disputes=disputes, critical=critical,
                accepted=agreement>=0.9 and not critical)


def report(rows):
    times = sorted(r["wall_ms"] for r in rows)
    n = len(rows)
    decode = sum(r["decode_ms"] for r in rows)
    return dict(n=n, stop=sum(r["done"]=="stop" for r in rows),
                review=sum(r["verdict"]=="review" for r in rows),
                schema_ok=sum(r["schemaPass"] is True for r in rows),
                structured=sum(r["schemaPass"] is not None for r in rows),
                p50_ms=times[math.ceil(n*.5)-1], p95_ms=times[math.ceil(n*.95)-1],
                tokens_s=round(1000*sum(r["eval_count"] for r in rows)/decode,2) if decode else None,
                wall_s=round(sum(times)/1000,2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("run_id")
    parser.add_argument("--sample",action="store_true")
    parser.add_argument("--check",action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{2,48}", args.run_id):
        parser.error("invalid id")
    root = ROOT/"backups/v4/consistency"/args.run_id
    if root.resolve() != root.absolute():
        raise ValueError("unexpected location")
    manifest = json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if manifest["phase"] not in ("pilot","fixed","dev") or len(manifest["models"]) != 3:
        raise ValueError("expected three-model comparison")
    source = root.parent/"suite01/dev.jsonl" if manifest["phase"]=="dev" else PILOT
    if manifest["suite"]["sha256"] != hashlib.sha256(source.read_bytes()).hexdigest():
        raise ValueError("suite changed")
    cases = [json.loads(s) for s in source.read_text(encoding="utf8").splitlines()]
    rows = [json.loads(s) for s in (root/"attempts.jsonl").read_text(encoding="utf8").splitlines()]
    load_bundle(rows,cases,manifest["models"])
    for r in rows:
        seed = 42 if manifest["phase"]=="fixed" else (17,42,73)[r["repeat"]]
        if r["runId"] != args.run_id or r["seed"] != seed:
            raise ValueError("wrong seed or run")
    summary = {m:report([r for r in rows if r["provider"]==m]) for m in manifest["models"]}
    dest=root/"review"
    if args.sample or args.check:
        def read(name):
            return json.loads((dest/(name+".json")).read_text(encoding="utf8"))
        packet = read("blind")
        if args.check:
            print(json.dumps(check_reviews(packet,read("first"),read("sample"),read("second"))))
            return
        sample = review_plan(packet,read("private-key"),rows,cases)
        with (dest/"sample.json").open("x",encoding="utf8") as f:
            json.dump(sample,f,ensure_ascii=False,indent=2)
        print("sample",len(sample))
        return
    packet,key = blind(cases,rows,manifest["prompts"])
    dest.mkdir(exist_ok=False)
    for name,obj in (("private-key",key),("summary",summary),("blind",packet)):
        with (dest/(name+".json")).open("x",encoding="utf8") as f:
            json.dump(obj,f,ensure_ascii=False,indent=2)
    print(json.dumps(summary,indent=2))


if __name__=="__main__":
    main()
