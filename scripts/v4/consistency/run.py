"""Local benchmark. The managed relay owns the single-flight GPU lock."""
import argparse
import hashlib
import http.client
import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path

from score import grade_attempt
from suite import DATA, PILOT, PROMPTS, ROOT, message, read_rows, validate_suite

MODELS = ("lumina-story:4b", "lumina-story:4b-v3", "lumina-story:4b-v4-rc1")
OPTIONS = dict(num_ctx=4096, num_predict=200, temperature=0.35)
MEASUREMENTS = ("eval_count","prompt_eval_count","load_duration","prompt_eval_duration","eval_duration")


def append_row(path, row):
    with path.open("a", encoding="utf8", newline="\n") as f:
        f.write(json.dumps(row, ensure_ascii=False)+"\n")
        f.flush()
        os.fsync(f.fileno())


def relay(path, body=None):
    conn = http.client.HTTPConnection("127.0.0.1", 18093, timeout=320 if body else 8)
    try:
        payload = json.dumps(body).encode() if body else None
        conn.request("POST" if body else "GET", "/api/"+path, payload,
                     {"Content-Type":"application/json"})
        res = conn.getresponse()
        if res.status != 200:
            raise RuntimeError(f"relay HTTP {res.status}")
        return json.loads(res.read())
    finally:
        conn.close()


def schedule(models, fixed):
    for repeat, seed in enumerate((17,42,73)):
        for name in models[repeat:] + models[:repeat]:
            yield repeat, name, 42 if fixed else seed


def checkpoint(root, manifest, resume):
    file = root/"manifest.json"
    if resume:
        if json.loads(file.read_text(encoding="utf8")) != manifest:
            raise ValueError("manifest mismatch")
    else:
        with file.open("x", encoding="utf8") as f:
            json.dump(manifest, f, indent=2)
    log = root/"attempts.jsonl"
    seen = set()
    if log.exists():
        if not resume or (log.stat().st_size and not log.read_bytes().endswith(b"\n")):
            raise ValueError("unexpected or truncated log")
        for row in read_rows(log):
            key = (row["repeat"], row["provider"], row["caseId"])
            if key in seen or row["attempt"] != 1 or row["runId"] != root.name:
                raise ValueError("invalid checkpoint")
            seen.add(key)
    return seen


def parse_response(model, data):
    if data.get("error") or data.get("model") != model or data.get("done") is not True:
        raise ValueError("unexpected provider or unfinished response")
    result = dict(provider=model, text=data["message"]["content"], done=data["done_reason"])
    for k in MEASUREMENTS:
        if type(data.get(k)) is not int or data[k] < 0:
            raise ValueError("invalid measurement: "+k)
    result.update(eval_count=data["eval_count"], prompt_eval_count=data["prompt_eval_count"],
                  load_ms=data["load_duration"]/1e6, prompt_ms=data["prompt_eval_duration"]/1e6,
                  decode_ms=data["eval_duration"]/1e6)
    return result


def run_block(api, root, cases, repeat, model, seed):
    if api("ps")["models"]:
        raise RuntimeError("model already loaded")
    confirmed = False
    try:
        for case in cases:
            if (root/"STOP").exists():
                raise RuntimeError("stopped between requests")
            m = message(case)
            body = dict(model=model, stream=False, think=False, keep_alive="30s",
                        options={**OPTIONS, "seed":seed},
                        messages=[dict(role=role,content=text) for role,text in m.items()])
            confirmed = False
            start = time.monotonic()
            response = api("chat", body)
            elapsed = round(1000*(time.monotonic()-start))
            confirmed = response.get("model") == model and response.get("done") is True
            try:
                result = parse_response(model, response)
            except (KeyError, TypeError, ValueError):
                append_row(root/"invalid.jsonl", dict(
                    caseId=case["id"], repeat=repeat, seed=seed, model=model,
                    confirmed=confirmed, wall_ms=elapsed, timestamp=time.time(),
                    fields={k: response[k] for k in MEASUREMENTS if k in response}))
                raise
            result.update(caseId=case["id"], repeat=repeat, seed=seed, attempt=1,
                          runId=root.name, wall_ms=elapsed, timestamp=time.time(),
                          requestId=f"{root.name}/{model}/{repeat}/{case['id']}")
            result.update(grade_attempt(case,result))
            append_row(root/"attempts.jsonl", result)
    finally:
        if confirmed:
            loaded = api("ps")["models"]
            if [x["name"] for x in loaded] == [model]:
                api("generate",dict(model=model,stream=False,keep_alive=0))
                for _ in range(30):
                    if not api("ps")["models"]:
                        break
                    time.sleep(.5)
                else:
                    raise RuntimeError("unload not confirmed")
            elif loaded:
                raise RuntimeError("unexpected model, left untouched")


def inventory():
    expected = {}
    for name in MODELS:
        old = DATA/(name.split(":")[1]+"-eval.json")
        expected[name] = json.loads(old.read_text(encoding="utf8"))["digest"]
    actual = {r["name"]:r["digest"] for r in relay("tags")["models"]}
    if any(actual.get(k) != v for k,v in expected.items()):
        raise RuntimeError("installed model differs from historical digest")
    return expected


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--phase", choices=["pilot","fixed","smoke","dev","thermal"], required=True)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{2,48}",args.run_id):
        parser.error("invalid id")
    root = DATA/"consistency"/args.run_id
    if root.resolve() != root.absolute():
        parser.error("unexpected destination")
    manifest = dict(suite=validate_suite(PILOT,[DATA/"train.jsonl",DATA/"valid.jsonl"]),
                    phase=args.phase, models=inventory(), settings=OPTIONS, prompts=PROMPTS,
                    head=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip(),
                    code={p.name:hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in Path(__file__).parent.glob("*.py")})
    cases = read_rows(PILOT)
    if args.phase=="dev":
        from development import FOLDER, select_cases
        frozen = json.loads((FOLDER/"frozen.json").read_text(encoding="utf8"))
        manifest["suite"] = validate_suite(FOLDER/"dev.jsonl",[DATA/"train.jsonl",DATA/"valid.jsonl"],"dev")
        if frozen["dev"] != manifest["suite"]:
            raise ValueError("changed development split")
        cases = select_cases("dev")
    if args.phase=="thermal":
        OPTIONS.update(num_predict=128)
        cases=[dict(id="speed-"+str(i),group="instructions",task="write",context=[],
                    input="Viết một chương truyện tiếng Việt dài 1000 từ về một người gác hải đăng trong đêm bão.") for i in range(6)]
    if not args.resume:
        root.mkdir(parents=True,exist_ok=False)
    seen = checkpoint(root,manifest,args.resume)
    blocks = list(schedule(MODELS,args.phase=="fixed"))
    if args.phase == "smoke":
        blocks = blocks[:1]
        cases = cases[::5]
    finished=threading.Event()
    sampler=threading.Thread(target=monitor,args=(root,finished))
    sampler.start()
    try:
        execute_blocks(root,cases,blocks,seen,manifest)
    finally:
        finished.set()
        sampler.join()


def execute_blocks(root,cases,blocks,seen,manifest):
    for repeat, model, seed in blocks:
        todo = [r for r in cases if (repeat,model,r["id"]) not in seen]
        if todo:
            if inventory() != manifest["models"]:
                raise RuntimeError("model changed")
            for retry in range(4):
                try:
                    run_block(relay,root,todo,repeat,model,seed)
                    break
                except ValueError as exc:
                    if not str(exc).startswith("invalid measurement:") or retry == 3:
                        raise
                    seen = checkpoint(root,manifest,True)
                    todo=[r for r in todo if (repeat,model,r["id"]) not in seen]
                    print("invalid timing, remeasure",model,todo[0]["id"],flush=True)
            print("completed",repeat,model,len(todo),flush=True)


def monitor(root, finished):
    with (root/"gpu.csv").open("a",encoding="ascii") as out:
        process=subprocess.Popen(["nvidia-smi","--query-gpu=timestamp,memory.used,utilization.gpu,temperature.gpu",
                                  "--format=csv,noheader,nounits","-lms","500"],stdout=out)
        try:
            finished.wait()
        finally:
            if process.poll() is None:
                process.terminate()
            process.wait()


if __name__ == "__main__":
    main()
