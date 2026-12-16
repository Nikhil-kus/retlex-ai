"""CPU training, model selection, INT8 browser export and reproducible evaluation."""
import argparse
import base64
import json
import math
import os
import random
import time
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from dataset import ROOT, TAGS, INTENTS, norm

BUCKETS, WIDTH, LIMIT = 4096, 32, 64
TEACHER = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
SEED = 27183

def token_hash(s):
    h=2166136261
    for char in s:
        h=((h^ord(char))*16777619)&0xffffffff
    return 1+h%(BUCKETS-1)

def features(token):
    chars=list(norm(token))
    joined="".join(chars)
    if joined.isdecimal():
        return [token_hash("number"),token_hash(str(len(chars))+"-digits"),0,0]
    return [token_hash("w:"+joined),token_hash("p:"+"".join(chars[:3])),token_hash("s:"+"".join(chars[-3:])),token_hash("c:"+"".join(chars[:1]+chars[-1:]))]

def tensors(rows):
    x=np.zeros((len(rows),LIMIT,4),dtype=np.int64)
    y=np.full((len(rows),LIMIT),-100,dtype=np.int64)
    z=np.zeros((len(rows),len(INTENTS)),dtype=np.float32)
    for i,row in enumerate(rows):
        n=len(row["tokens"])
        x[i,:n]=[features(t) for t in row["tokens"]]
        y[i,:n]=[TAGS.index(t) for t in row["labels"]]
        z[i,[INTENTS.index(t) for t in row["intents"]]]=1
    return tuple(torch.from_numpy(a) for a in (x,y,z))

class RetailModel(nn.Module):
    def __init__(self,kind):
        super().__init__()
        self.kind=kind
        self.embedding=nn.Embedding(BUCKETS,WIDTH,padding_idx=0)
        self.position=nn.Embedding(LIMIT,WIDTH)
        self.local=nn.Linear(WIDTH*3,WIDTH)
        self.q=nn.Linear(WIDTH,WIDTH)
        self.k=nn.Linear(WIDTH,WIDTH)
        self.v=nn.Linear(WIDTH,WIDTH)
        self.attn=nn.Linear(WIDTH,WIDTH)
        self.recurrent=nn.LSTM(WIDTH,WIDTH//2,batch_first=True,bidirectional=True)
        self.ff1=nn.Linear(WIDTH,WIDTH*2)
        self.ff2=nn.Linear(WIDTH*2,WIDTH)
        self.tag=nn.Linear(WIDTH,len(TAGS))
        self.intent=nn.Linear(WIDTH,len(INTENTS))

    def forward(self,x):
        mask=x[:,:,0]!=0
        d=self.embedding(x).mean(dim=2)+self.position(torch.arange(x.shape[1]))[None,:,:]
        d=d*mask.unsqueeze(-1)
        previous=F.pad(d[:,:-1,:],(0,0,1,0))
        following=F.pad(d[:,1:,:],(0,0,0,1))
        d=(d+torch.tanh(self.local(torch.cat([previous,d,following],dim=-1))))*mask.unsqueeze(-1)
        if self.kind=="attention":
            scores=(self.q(d)@self.k(d).transpose(-2,-1))/math.sqrt(WIDTH)
            scores=scores.masked_fill(~mask[:,None,:],-1e4)
            d=d+self.attn(scores.softmax(dim=-1)@self.v(d))
        elif self.kind=="bilstm":
            packed=nn.utils.rnn.pack_padded_sequence(d,mask.sum(1).cpu(),batch_first=True,enforce_sorted=False)
            packed,_=self.recurrent(packed)
            seq,_=nn.utils.rnn.pad_packed_sequence(packed,batch_first=True,total_length=d.shape[1])
            d=d+seq
        d=(d+self.ff2(F.relu(self.ff1(d))))*mask.unsqueeze(-1)
        sentence=d.sum(dim=1)/mask.sum(dim=1,keepdim=True).clamp_min(1)
        return self.tag(d),self.intent(sentence),d

def load_rows(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]

def batch(x,y,z,ids):
    n=int((y[ids]!=-100).sum(1).max())
    return x[ids,:n],y[ids,:n],z[ids]

@torch.no_grad()
def measure(model,dataset):
    model.eval()
    x,y,z=dataset
    actual=[];pred=[];ints=[];exact=0
    for chunk in torch.arange(len(x)).split(96):
        a,b,c=batch(x,y,z,chunk)
        t,i,_=model(a)
        p=t.argmax(-1)
        actual.extend(b[b!=-100].tolist())
        pred.extend(p[b!=-100].tolist())
        exact+=((p==b)|(b==-100)).all(1).sum().item()
        ints.extend(((i>0)==(c>0)).all(1).tolist())
    per={}
    for i,tag in enumerate(TAGS[1:],1):
        tp=sum(a==b==i for a,b in zip(actual,pred));pp=pred.count(i);gp=actual.count(i)
        per[tag]={"precision":tp/max(pp,1),"recall":tp/max(gp,1),"f1":2*tp/max(pp+gp,1),"support":gp}
    tp=sum(a==b and a!=0 for a,b in zip(actual,pred))
    f=2*tp/max(sum(a!=0 for a in actual)+sum(b!=0 for b in pred),1)
    return {"entity_micro_f1":f,"exact_tag_sequence":exact/len(x),"exact_multilabel_intent":sum(ints)/len(ints),"tags":per}

def fit(kind,train,validation,epochs,limit):
    torch.manual_seed(SEED)
    model=RetailModel(kind)
    opt=torch.optim.AdamW(model.parameters(),lr=.004)
    best=(-1,None)
    x,y,z=train
    for epoch in range(epochs):
        started=time.perf_counter()
        model.train()
        for ids in torch.randperm(len(x))[:limit].split(96):
            a,b,c=batch(x,y,z,ids)
            t,i,_=model(a)
            loss=F.cross_entropy(t.flatten(0,1),b.flatten())+.38*F.binary_cross_entropy_with_logits(i,c)
            opt.zero_grad(); loss.backward();nn.utils.clip_grad_norm_(model.parameters(),1.0);opt.step()
        v=measure(model,validation)
        print(kind,"epoch",epoch+1,"validation entity F1",round(v["entity_micro_f1"],4),"seconds",round(time.perf_counter()-started,1),flush=True)
        if v["entity_micro_f1"]>best[0]:
            best=(v["entity_micro_f1"],{k:p.detach().clone() for k,p in model.state_dict().items()})
    model.load_state_dict(best[1])
    return model

def distill(model,rows,train,limit):
    """Transfer the teacher's contextual token representations into the student."""
    os.environ["USE_TF"]="0"
    from transformers import AutoModel,AutoTokenizer
    tokenizer=AutoTokenizer.from_pretrained(TEACHER,local_files_only=True)
    teacher=AutoModel.from_pretrained(TEACHER,local_files_only=True).eval()
    ids=torch.randperm(len(rows),generator=torch.Generator().manual_seed(SEED+1))[:limit]
    projection=torch.randn(teacher.config.hidden_size,WIDTH,generator=torch.Generator().manual_seed(SEED))/math.sqrt(teacher.config.hidden_size)
    opt=torch.optim.AdamW(model.parameters(),lr=.001)
    start=time.perf_counter()
    for chunk in ids.split(24):
        token_batch=[rows[i]["tokens"] for i in chunk.tolist()]
        inputs=tokenizer(token_batch,is_split_into_words=True,padding=True,truncation=True,max_length=160,return_tensors="pt")
        with torch.no_grad():
            h=teacher(**inputs).last_hidden_state@projection
        a,b,c=batch(*train,chunk)
        target=torch.zeros((a.shape[0],a.shape[1],WIDTH))
        weights=torch.zeros(a.shape[:2])
        for row_idx in range(len(chunk)):
            for sub_idx,word_idx in enumerate(inputs.word_ids(row_idx)):
                if word_idx is not None and word_idx<a.shape[1]:
                    target[row_idx,word_idx]+=h[row_idx,sub_idx];weights[row_idx,word_idx]+=1
        keep=weights>0
        target=target/weights.clamp_min(1).unsqueeze(-1)
        t,i,d=model(a)
        dist=(1-F.cosine_similarity(d[keep],target[keep])).mean()
        loss=F.cross_entropy(t.flatten(0,1),b.flatten())+.38*F.binary_cross_entropy_with_logits(i,c)+.10*dist
        opt.zero_grad();loss.backward();opt.step()
    print("teacher contextual distillation",len(ids),"examples",round(time.perf_counter()-start,1),"seconds",flush=True)

def quantize(model):
    out={}; copies={}
    for name,t in model.state_dict().items():
        if name.startswith("recurrent.") or (model.kind=="cnn" and name.split(".")[0] in {"q","k","v","attn"}):
            copies[name]=t
            continue
        raw=t.cpu().numpy()
        scale=max(float(np.abs(raw).max())/127,1e-8)
        q=np.clip(np.round(raw/scale),-127,127).astype(np.int8)
        copies[name]=torch.from_numpy((q*scale).astype(np.float32))
        out[name]={"scale":scale,"shape":list(t.shape),"int8":base64.b64encode(q.tobytes()).decode()}
    return out,copies

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--data",type=Path,default=ROOT/"scratch/retlex-v2-data")
    p.add_argument("--output",type=Path,default=ROOT/"scratch/retlex-v2-training")
    p.add_argument("--epochs",type=int,default=4)
    p.add_argument("--teacher-count",type=int,default=480)
    args=p.parse_args()
    torch.set_num_threads(4);random.seed(SEED);np.random.seed(SEED);torch.manual_seed(SEED)
    args.output.mkdir(parents=True,exist_ok=True)
    rows=load_rows(args.data/"train.jsonl");train=tensors(rows)
    validation=tensors(load_rows(args.data/"validation.jsonl"))
    heldout=tensors(load_rows(args.data/"heldout.jsonl"))
    versions={}
    candidates=[]
    for kind,epochs,cap in [("attention",args.epochs,len(rows)),("cnn",2,len(rows)),("bilstm",1,8000)]:
        model=fit(kind,train,validation,epochs,cap)
        v=measure(model,validation)
        versions[kind]={"validation":v,"epochs":epochs,"examples_per_epoch":cap}
        torch.save(model.state_dict(),args.output/(kind+".pt"))
        if kind!="bilstm":candidates.append((v["entity_micro_f1"],model,kind))
    teacher_status={"id":TEACHER,"examples":0,"selected":False}
    if args.teacher_count:
        student=RetailModel("attention")
        student.load_state_dict(torch.load(args.output/"attention.pt",weights_only=True))
        try:
            distill(student,rows,train,args.teacher_count)
            v=measure(student,validation)
            versions["distilled_attention"]={"validation":v}
            teacher_status["examples"]=args.teacher_count
            candidates.append((v["entity_micro_f1"],student,"distilled_attention"))
            torch.save(student.state_dict(),args.output/"distilled-attention.pt")
        except (OSError,RuntimeError,ImportError) as e:
            teacher_status["error"]=type(e).__name__
            print("teacher transfer unavailable:",type(e).__name__,flush=True)
    _,model,selected=max(candidates,key=lambda x:x[0])
    raw_heldout=measure(model,heldout)
    weights,quantized=quantize(model)
    model.load_state_dict(quantized)
    int8_heldout=measure(model,heldout)
    teacher_status["selected"]=selected=="distilled_attention"
    export={"schema":1,"version":"retlex-retail-v2.1","architecture":model.kind,"width":WIDTH,"buckets":BUCKETS,"limit":LIMIT,"tags":TAGS,"intents":INTENTS,"weights":weights}
    path=ROOT/"public/intelligence-v2/model.json"
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(export,separators=(",",":")),encoding="utf-8")
    report={"selected":selected,"teacher":teacher_status,"candidates":versions,"heldout_float":raw_heldout,"heldout_int8":int8_heldout,"json_bytes":path.stat().st_size,"int8_bytes":sum(math.prod(w["shape"]) for w in weights.values()),"dataset":json.loads((args.data/"manifest.json").read_text())}
    torch.save(model.state_dict(),args.output/"selected-int8-dequantized.pt")
    (args.output/"evaluation.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
    print(json.dumps({"selected":selected,"validation":{k:v["validation"]["entity_micro_f1"] for k,v in versions.items()},"teacher":teacher_status,"bytes":report["json_bytes"],"heldout_f1":int8_heldout["entity_micro_f1"],"heldout_exact":int8_heldout["exact_tag_sequence"]}),flush=True)
if __name__=="__main__":
    main()
