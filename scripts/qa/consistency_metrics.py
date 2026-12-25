"""Diagnostics for development, not a substitute for independent meaning review."""
from collections import Counter, defaultdict
import json
import random
import re
import sys
import unicodedata
from local_pilot_report import ROOT, load_bundle, report


def norm(s):
    return " ".join(unicodedata.normalize("NFC",s).casefold().split())


def has(text, word):
    return any(re.search(r"(?<!\w)"+re.escape(norm(w))+r"(?!\w)",text)
               for w in word.split("/"))


def signals(case,row):
    if row["done"]!="stop" or not row["text"].strip():
        return ["unfinished"]
    text=norm(row["text"])
    group=case["group"]
    if group=="structured" and row.get("schemaPass") is not True:
        return ["schema"]
    if group in ("translation","names","facts") and re.search(r"[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]",text):
        return ["source_script"]
    if case["id"].startswith("pilot-"):
        if case["id"]=="pilot-11":
            good=re.search(r"(?:20|8)[:h]40.*không.*(?:20|8)[:h]14",text)
            return [] if good and has(text,"phà") else ["ferry_time"]
        patterns=[
            "mira|áo mưa|cửa|bếp","chợ|bà|mai","xe buýt|ga|7 giờ 30/bảy giờ rưỡi/7:30/7h30",
            "thư viện|hôm nay/ngày hôm nay","chưa/không|thư","thầy|con/đệ tử|túi","ngân hồ|cảng",
            "chị|em|ô/dù","A Lan|Tiểu Bạch|thung lũng nguyệt ảnh","cháu|bác|long|nhiệt độ",
            "phà","sáu/6|bốn/4","mai|khách|hộp","1,5/1.5|12|xe đạp","lạc|không",
            "tay phải","hai/2","đảo mây","chi","đuốc","ở/đứng|hứa","vy|nam",
            "yellow|green|bike/bicycle|rain/rainy","cửa|chìa","đừng/không/chớ|dây",
            "đợi tôi","","buồm","mai|sơn","tuyết"]
        i=int(case["id"][-2:])
        if i==28 and len(text.split())!=4:
            return ["word_count"]
        if i==27 and len(row["text"].strip().splitlines())!=3:
            return ["line_count"]
        if i==30 and (has(text,"trắng/lạnh") or len(re.findall(r"[.!?]+",text))>1):
            return ["forbidden"]
        required=patterns[i-1].split("|")
    else:
        required=list(case["must"])
        family=case["family"]
        if family.endswith("-length"):
            if len(text.split()) != 5:
                return ["word_count"]
            required=required[:1]
        if family.endswith("-repeat"):
            lines=[norm(s) for s in row["text"].splitlines() if s.strip()]
            if len(set(lines))!=2 or not all(s.startswith(norm(required[0])+" ơi") for s in lines):
                return ["refrain"]
            required=required[:1]
        if family.endswith("-multi") and "!" in text:
            return ["exclamation"]
        if family.endswith("-format") and len(row["text"].strip().splitlines())!=2:
            return ["format"]
        if family.endswith("-time"):
            text=re.sub(r"(?<=\d)h(?=\d)",":",text)
    return ["missing_anchor"] if any(w and not has(text,w) for w in required) else []


def agreement(checks):
    return len(checks)==3 and not any(checks)


def paired_interval(a,b,assignments,samples=10000):
    """Resample whole template families within each group, keeping group weights fixed."""
    if a.keys()!=b.keys() or a.keys()!=assignments.keys() or not a:
        raise ValueError("incomplete pairs")
    strata=defaultdict(lambda:defaultdict(list))
    for k in sorted(a):
        group,family=assignments[k]
        strata[group][family].append(int(a[k])-int(b[k]))
    blocks=[]
    for families in strata.values():
        units=[(sum(vals),len(vals)) for vals in families.values()]
        blocks.append((sum(n for _,n in units),units))
    rng=random.Random(39)
    diffs=[]
    for _ in range(samples):
        delta=0
        for count,units in blocks:
            drawn=rng.choices(units,k=len(units))
            delta+=count*sum(v for v,_ in drawn)/sum(n for _,n in drawn)
        diffs.append(round(100*delta/len(a),2))
    diffs.sort()
    return [diffs[int(samples*.025)],diffs[int(samples*.975)]]


def main(run):
    if not re.fullmatch(r"l01-dev-[0-9]+",run):
        raise ValueError("expected local development run")
    data=ROOT/"backups/v4/consistency"
    folder=data/run
    cases=[json.loads(l) for l in (data/"suite01/dev.jsonl").read_text(encoding="utf8").splitlines()]
    rows=[json.loads(l) for l in (folder/"attempts.jsonl").read_text(encoding="utf8").splitlines()]
    meta=json.loads((folder/"manifest.json").read_text(encoding="utf8"))
    load_bundle(rows,cases,meta["models"])
    index={c["id"]:c for c in cases}
    assignments={k:(v["group"],v["family"]) for k,v in index.items()}
    summary={}
    votes={}
    for m in meta["models"]:
        subset=[r for r in rows if r["provider"]==m]
        checks=defaultdict(list)
        errors=Counter()
        for row in subset:
            flags=signals(index[row["caseId"]],row)
            checks[row["caseId"]].append(flags)
            errors.update(flags)
        votes[m]={k:agreement(x) for k,x in checks.items()}
        groups={}
        for group in sorted({c["group"] for c in cases}):
            ids={k for k,c in index.items() if c["group"]==group}
            groups[group]=dict(report([r for r in subset if r["caseId"] in ids]),
                               consistent_checks=sum(votes[m][k] for k in ids))
        summary[m]=dict(report(subset),warnings=dict(errors),groups=groups,
                        consistent_checks=sum(votes[m].values()))
        if m!="lumina-story:4b":
            summary[m]["paired_vs_default_pp"]=paired_interval(votes[m],votes["lumina-story:4b"],assignments)
        print(m,summary[m]["consistent_checks"],errors)
    with (folder/"diagnostics.json").open("x",encoding="utf8") as f:
        json.dump(summary,f,ensure_ascii=False,indent=2)


if __name__=="__main__":
    main(sys.argv[1])
