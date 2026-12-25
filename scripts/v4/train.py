"""Offline Qwen3 4B pilot. Reads native GGUF blocks, never edits the Ollama store."""
import argparse
import json
import math
import os
import random
import subprocess
import time
from pathlib import Path

import bitsandbytes.functional as bnb
import gguf
import torch
from torch.nn import functional as F
from tokenizers import Tokenizer
from safetensors.torch import save_file, load_file

ROOT = Path("D:/MyLocalAIGateway")
OUT = Path("backups/v4")
DT = torch.bfloat16
RANK, SCALE, FIRST = 16, 2.0, 28

def gguf_path():
    store = ROOT/"models/ollama"
    manifest = json.loads((store/"manifests/registry.ollama.ai/library/qwen3/4b-instruct-2507-q4_K_M").read_text())
    layer = next(x for x in manifest["layers"] if x["mediaType"].endswith(".model"))
    path = store/"blobs"/layer["digest"].replace(":", "-")
    assert path.stat().st_size == layer["size"]
    return path

def decode(t):
    # Chunk the tied embedding to avoid a multi-GB temporary array on 16 GB hosts.
    return torch.from_numpy(gguf.dequantize(t.data,t.tensor_type).copy()).to("cuda",DT)

def load():
    reader=gguf.GGUFReader(str(gguf_path()))
    assert reader.fields["general.architecture"].contents()=="qwen3"
    assert reader.fields["qwen3.block_count"].contents()==36
    assert reader.fields["qwen3.rope.freq_base"].contents()==5000000
    mats,adapters={},{}
    for t in reader.tensors:
        name=t.name.removesuffix(".weight")
        if name=="token_embd":
            w=torch.empty((151936,2560),device="cuda",dtype=DT)
            for i in range(0,len(w),2048):
                w[i:i+2048].copy_(torch.from_numpy(gguf.dequantize(t.data[i:i+2048],t.tensor_type)))
            mats[name]=w
            continue
        w=decode(t)
        if name.startswith("blk.") and w.ndim==2:
            layer=int(name.split(".")[1])
            if layer < FIRST:
                mats[name]=bnb.quantize_4bit(w,quant_type="nf4")
                continue
            if name.endswith(("attn_q","attn_v")):
                a=torch.empty(RANK,w.shape[1],device="cuda")
                torch.nn.init.kaiming_uniform_(a,a=math.sqrt(5))
                adapters[name+".A"]=a.requires_grad_()
                adapters[name+".B"]=torch.zeros(w.shape[0],RANK,device="cuda",requires_grad=True)
        mats[name]=w
    torch.cuda.empty_cache()
    print("loaded",len(mats),"tensors",sum(v.numel() for v in adapters.values()),"trainable",
          round(torch.cuda.memory_allocated()/2**20),"MiB",flush=True)
    return mats,adapters

def prepare(split,tok,root=OUT):
    batches=[]
    for line in (root/(split+".jsonl")).read_text(encoding="utf-8").splitlines():
        row=json.loads(line)
        system,user,answer=(msg["content"] for msg in row["messages"])
        prefix=f"<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n{user}<|im_end|>\n<|im_start|>assistant\n"
        p=tok.encode(prefix).ids
        a=tok.encode(answer+"<|im_end|>").ids
        assert p[0]==151644 and a[-1]==151645
        if len(p)+len(a)<=512:
            batches.append((row["task"],p,a))
        elif root != OUT:
            raise ValueError(f"{split} row {len(batches)+1} exceeds 512 tokens. Split the example.")
    return batches

def loss(rows,mats,lora):
    n=max(len(p)+len(a)-1 for _,p,a in rows)
    idx=torch.tensor([(p+a)[:-1]+[0]*(n-len(p)-len(a)+1) for _,p,a in rows],device="cuda")
    mask=torch.tensor([[-100]*(len(p)-1)+a+[-100]*(n-len(p)-len(a)+1) for _,p,a in rows],device="cuda")
    h=F.embedding(idx,mats["token_embd"])
    theta=torch.outer(torch.arange(n,device='cuda').float(),5000000.**(-torch.arange(64,device='cuda')/64))
    c,s=theta.cos().to(DT),theta.sin().to(DT)
    def rotate(x):
        a,b=x.chunk(2,dim=-1)
        return torch.cat([a*c-b*s,b*c+a*s],dim=-1)
    for i in range(36):
        prefix=f"blk.{i}."
        def norm(x,key):
            return F.rms_norm(x,(x.shape[-1],),mats[prefix+key],eps=1e-6)
        def linear(x,key):
            name=prefix+key
            w=mats[name]
            if isinstance(w,tuple): w=bnb.dequantize_4bit(*w)
            y=F.linear(x,w)
            if name+".A" in lora:
                y=y+SCALE*F.linear(F.linear(x,lora[name+".A"].to(DT)),lora[name+".B"].to(DT))
            return y
        x=norm(h,"attn_norm")
        def heads(key):
            return linear(x,key).view(len(rows),n,-1,128).transpose(1,2)
        q=rotate(norm(heads("attn_q"),"attn_q_norm"))
        k=rotate(norm(heads("attn_k"),"attn_k_norm"))
        v=heads("attn_v")
        att=F.scaled_dot_product_attention(q,k.repeat_interleave(4,1),v.repeat_interleave(4,1),is_causal=True)
        h=h+linear(att.transpose(1,2).reshape(len(rows),n,-1),"attn_output")
        x=norm(h,"ffn_norm")
        h=h+linear(F.silu(linear(x,"ffn_gate"))*linear(x,"ffn_up"),"ffn_down")
    x=F.rms_norm(h[mask!=-100],(2560,),mats["output_norm"],eps=1e-6)
    return F.cross_entropy(F.linear(x,mats["token_embd"]).float(),mask[mask!=-100])

def temperature():
    val=subprocess.check_output(["nvidia-smi","--query-gpu=temperature.gpu","--format=csv,noheader,nounits"],text=True)
    return int(val.strip().splitlines()[0])

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--steps",type=int,default=60)
    ap.add_argument("--batch",type=int,default=2)
    ap.add_argument("--accum",type=int,default=4)
    ap.add_argument("--run",default="pilot")
    ap.add_argument("--resume",action="store_true")
    ap.add_argument("--data", type=Path, default=OUT)
    ap.add_argument("--init-adapter", type=Path)
    ap.add_argument("--lr", type=float, default=0.00015)
    args=ap.parse_args()
    if args.resume and args.init_adapter:
        ap.error("Use either --resume or --init-adapter")
    folder=OUT/args.run
    folder.mkdir(parents=True,exist_ok=args.resume)
    torch.manual_seed(39)
    torch.set_num_threads(4)
    tok=Tokenizer.from_file(str(ROOT/"training/outputs/lora_adapter/tokenizer.json"))
    train=prepare("train",tok,args.data)
    val=prepare("valid",tok,args.data)
    print("usable rows:",len(train),"validation:",len(val),flush=True)
    assert torch.cuda.is_available() and torch.cuda.mem_get_info()[0]>6*1024**3
    mats,lora=load()
    if args.init_adapter:
        weights=load_file(str(args.init_adapter))
        assert weights.keys()==lora.keys()
        with torch.no_grad():
            for k,w in lora.items():
                assert w.shape==weights[k].shape
                w.copy_(weights[k])
    opt=torch.optim.AdamW(list(lora.values()),lr=args.lr)
    resume=0
    if args.resume:
        state=torch.load(folder/"latest.pt",map_location="cuda",weights_only=True)
        with torch.no_grad():
            for k,w in lora.items(): w.copy_(state["weights"][k])
        opt.load_state_dict(state["optimizer"])
        resume=state["step"]
    def score():
        scores={}
        with torch.no_grad():
            for task in ["translate","tags","voice"]:
                tests=[r for r in val if r[0]==task]
                if args.data == OUT:
                    tests=tests[:8]
                scores[task]=sum(loss([r],mats,lora).item() for r in tests)/len(tests)
        return scores
    def log(info, sample_gpu=True):
        if sample_gpu:
            info.update(peak_mib=round(torch.cuda.max_memory_allocated()/2**20),temp=temperature())
            print(info,flush=True)
        with (folder/"metrics.jsonl").open("a") as f: f.write(json.dumps(info)+"\n")
        if sample_gpu and info["temp"]>=82:
            while temperature()>75: time.sleep(10)
    log(dict(step=resume,validation=score()))
    chunks=[sorted(train[i:i+32],key=lambda r:len(r[1])+len(r[2])) for i in range(0,len(train),32)]
    batches=[g[i:i+args.batch] for g in chunks for i in range(0,len(g),args.batch)]
    random.Random(39).shuffle(batches)
    t=time.monotonic()
    for step in range(resume+1,args.steps+1):
        opt.zero_grad(set_to_none=True)
        total=0
        for j in range(args.accum):
            batch=batches[((step-1)*args.accum+j)%len(batches)]
            value=loss(batch,mats,lora)/args.accum
            value.backward()
            total+=value.item()
        torch.nn.utils.clip_grad_norm_(list(lora.values()),1.0,error_if_nonfinite=True)
        opt.step()
        log(dict(step=step,loss=round(total,4),seconds=round(time.monotonic()-t,2)),
            sample_gpu=step%5==0 or step==1 or step==args.steps)
        if step%20==0 or step==args.steps:
            torch.save(dict(weights=lora,optimizer=opt.state_dict(),step=step),folder/"next.pt")
            os.replace(folder/"next.pt",folder/"latest.pt")
            save_file({k:v.detach().cpu() for k,v in lora.items()},folder/f"step-{step}.safetensors")
            log(dict(step=step,validation=score()))
if __name__=="__main__":
    main()
