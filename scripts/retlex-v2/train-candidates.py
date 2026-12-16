"""Train a candidate-role attention model initialized from Retlex's v2 entity model.

The model receives an utterance with the candidate span marked. No audio, live
transcripts, customer records, or cloud services are used.
"""
import argparse
import json
import random
from pathlib import Path

import torch
from torch.nn import functional as F

from dataset import ROOT, TAGS, TOKEN
import train as retail

ROLES = ["conversation", "customer", "instruction", "quantity", "product", "uncertain", "reference"]
PHRASES = {
    "conversation": [
        "सुनिए ज़रा मेरी तरफ देखिए", "भाई साहब मेरी बात तो सुनिए", "माफ करना मैं जरा उलझ गया",
        "मैं एक बात बताना भूल गया था", "थोड़ा इंतजार करना मैं अभी आया", "आवाज बहुत धीमी आ रही है",
        "आपको मेरी बात समझ आ रही है क्या", "लगता है नेटवर्क बीच में चला गया",
        "आज दुकान में काफी भीड़ है", "पहले मेरी बात पूरी होने दीजिए", "रुकना फोन आ रहा है",
        "मैं सूची पढ़ कर बताऊंगा", "हम अभी बात कर रहे हैं", "भैया थोड़ा पास आ जाओ",
        "यहां आज बहुत गर्मी हो रही है", "कोई जल्दी नहीं है", "आप अभी कहां हैं",
        "मैं अभी ऑर्डर बताने वाला हूं", "मैं बोलूंगी आप ध्यान से सुनना", "अच्छा ठीक है फिर बात होगी",
        "एक बार मुझे बोलने दीजिए", "ठहरिए मैं देखने जा रहा था", "पता नहीं मुझे ठीक से याद नहीं",
        "रुको मुझे सुनाई नहीं दे रहा", "बाहर बहुत शोर हो रहा है", "भाई कैसी चल रही है दुकान",
        "अभी लाइन थोड़ी कमजोर है", "मेरी आवाज साफ आ रही है क्या", "आप आराम से सुनिए",
        "wait a second I will read my list", "zara meri baat dhyan se sunna",
        "can you hear what I am saying", "abhi network thoda slow hai",
        "theek hai bhaiya main bol raha hoon", "aaj kaafi bheed hai", "please give me a minute",
        "hold on I have to check", "meri baat puri hone dijiye", "main abhi bolne wala tha",
    ],
    "customer": [
        "ग्राहक का नाम कविता है", "रेखा वर्मा के नाम पर रसीद बनाओ", "नाम है काव्या सेन",
        "इनका मोबाइल ९८७६५ ४३२१० है", "उसका फोन आठ नौ आठ सात पांच चार तीन दो एक शून्य",
        "पता पुराना बस स्टैंड", "एड्रेस बीस नंबर चौक", "वह विजय नगर में रहती है",
        "number for this customer is 98765 43210", "bill for Kiran Mehta", "customer name Sampat Rao",
        "inka contact number nahi mila", "uska address Bhopal hai", "customer ka naam Riya Jain",
    ],
    "instruction": [
        "मुझे देने के लिए रख देना", "दे दीजिए", "बिल में लगा देना", "मुझे चाहिए", "भैया दे दो",
        "इसको बिल में डाल देना", "एक तरफ रखिए", "उसे साथ में देना", "निकाल देना",
        "इसका बिल तैयार कर दो", "फिर से जाँच कर लो", "मेरे लिए लगा दो",
        "add this to the bill", "mujhe de dijie", "packet bana dena", "laga dena",
        "separately pack it", "write this on a new bill",
    ],
    "quantity": [
        "दो किलो", "आधा किलो", "डेढ़ पाव", "पांच पैकेट", "साढ़े तीन ग्राम", "250 ग्राम",
        "तीन पीस", "चार लीटर", "दो बोतल", "सौ ग्राम", "half kilo", "one packet", "teentees rupaye",
        "two pieces", "चार किलो पांच सौ ग्राम", "100 ml", "बारह नग", "0.25 kg",
    ],
    "uncertain": [
        "कल वाली चीज", "वहां से", "मिला था वह", "पिछली बार का", "बड़ी वाली चीज", "दूसरी वाली पूछो",
        "ब्रांड याद नहीं", "जो बोल रहा था", "क्या है यह", "नहीं वो वाला", "कुछ और", "सिर्फ वही",
        "something like that", "there is that other one", "I cannot remember the brand", "kuch aur tha",
    ],
    "reference": [
        "पिछली बार वाला ही", "वही वाला डालना", "उनकी पुरानी रसीद", "इस वाले की जगह दूसरा",
        "वही जो रोज लेते हैं", "दो की जगह तीन कर दो", "पहले वाला हटा देना",
        "same one as last time", "remove the last item", "correct the earlier item", "wahi purana wala",
    ],
}
PRODUCTS = [
    "रतनजोत", "टाटा नमक", "गुड़ की डली", "नवरत्न तेल", "सोनपापड़ी", "काला तिल", "साबूदाना",
    "जामुन पाउडर", "खसखस", "बड़ियां", "ज्वार का आटा", "कुटकी चावल", "सुनो ब्रांड साबुन",
    "मेरी बात चाय", "ऑर्डर मसाला", "दे दो बिस्कुट", "लाइन वाला नमक", "कविता अगरबत्ती",
    "जबलपुर वाली नमकीन", "काला नमक", "लाइफबॉय", "कोलगेट", "पारले जी", "पोहा", "हींग",
    "सौंठ", "चिरौंजी", "मखाना", "अरहर दाल", "tejpata", "bluebird custard powder", "daawat chawal",
    "ajwain", "millet mix", "moong mogar", "rangoli soap", "masoor", "Maggie masala", "sarso tel",
    "ज़ोरबिक्स", "सूरती सेव", "टेबल सॉल्ट", "निरमा पावडर", "अमूल बटर", "phenyl", "tata salat",
]
CONTROLS = [
    ("अरे भैया मेरी बात सुनो।", "conversation"), ("ऑर्डर अब मैं बोलने जा रहा हूं।", "conversation"),
    ("मैं बस आपको एक बात बताना चाहता हूं", "conversation"), ("देखिए अभी लाइन कट रही है", "conversation"),
    ("रुको जरा मैं वापस आ रहा हूँ", "conversation"), ("अपने यहां बहुत भीड़ है", "conversation"),
    ("क्या आप मेरी आवाज सुन पा रहे हैं", "conversation"), ("एक मिनट रुको", "conversation"),
    ("अभी मेरे हाथ खाली नहीं हैं", "conversation"), ("जब आप फुर्सत में हों तो बता देना", "conversation"),
    ("तुम मेरी तरफ सुन रहे हो", "conversation"), ("वहाँ सामने किसी से पूछ कर देखो", "conversation"),
    ("वैसे आज तुम्हारी दुकान जल्दी खुल गई", "conversation"), ("main thodi der mein wapas aaunga", "conversation"),
    ("bus do minute bas sun paoge kya", "conversation"), ("ye microphone se awaz theek aa rahi", "conversation"),
    ("ग्राहक का नाम राहुल है", "customer"), ("फोन नंबर पचासी सत्रह दस पचपन छिहत्तर", "customer"),
    ("पता जबलपुर", "customer"), ("एड्रेस गांधीनगर भोपाल", "customer"),
    ("नाम है कविता शर्मा", "customer"), ("bill for Nita Pal", "customer"),
    ("बाद में इसे बिल में जोड़ देना", "instruction"), ("इसके साथ दे दो", "instruction"),
    ("सत्तर मिली", "quantity"), ("सवा किलो", "quantity"),
    ("तेजपत्ता", "product"), ("जोरबिक्स छोटा वाला", "product"), ("रतनजोत का तेल", "product"),
    ("बनारसी पान मसाला", "product"), ("गिर गाय घी", "product"), ("झारखंड का लाल चावल", "product"),
    ("आवाज ब्रांड सरसों तेल", "product"), ("नगर वाला दंत मंजन", "product"), ("बात चाय पत्ती", "product"),
    ("रुको ब्रांड डिशवॉश", "product"), ("Golu Masala", "product"), ("jeeravan powder", "product"),
    ("बहुत अच्छा वाला", "uncertain"), ("उसके जैसा थोड़ा", "uncertain"),
    ("पहले वाला हटाना", "reference"), ("उसी का बड़ा पैक", "reference"),
]

def rows():
    rng = random.Random(12983)
    product_knowledge = json.loads((ROOT/"public/intelligence-v2/knowledge.json").read_text(encoding="utf-8"))["entries"]
    names = PRODUCTS + [term for row in product_knowledge for term in [row["name"], *row["aliases"]] if 1 <= len(term.split()) <= 5]
    result = []
    for label, phrases in {**PHRASES, "product": names}.items():
        for i in range(540):
            phrase = rng.choice(phrases)
            qty = rng.choice(PHRASES["quantity"])
            product = rng.choice(PRODUCTS)
            if label == "product":
                scaffold = rng.choice(["{}", f"{qty} {{}} दे दो", "मुझे {} चाहिए", "और {} भी", "{} छोटा वाला",
                                       f"{qty} {{}} और एक किलो {product}", "भैया {} मिला क्या", "क्या {} मिलेगा"])
            elif label == "quantity":
                scaffold = rng.choice(["{}", f"मुझे {{}} {product} दे दो", f"{product} {{}} लगा देना", "{}, फिर मैं और बोलूंगा"])
            else:
                scaffold = rng.choice(["{}", f"{{}} और {qty} {product}", f"{qty} {product}, {{}}",
                                       "भैया {}, ठीक है", "हाँ {}, उसके बाद", "{}, हाँ जी"])
            result.append((scaffold.format("▸ "+phrase+" ◂"), ROLES.index(label)))
    rng.shuffle(result)
    return list(dict.fromkeys(result))

def tensorize(examples):
    tokens = [TOKEN.findall(sentence) for sentence, _ in examples]
    limit = max(map(len, tokens))
    x = torch.zeros((len(examples), limit, 4), dtype=torch.long)
    y = torch.tensor([label for _,label in examples])
    for i, row in enumerate(tokens):
        x[i,:len(row)] = torch.tensor([retail.features(word) for word in row])
    return x,y

def evaluate(model, split):
    model.eval()
    with torch.no_grad():
        x,y = tensorize(split)
        _, raw, _ = model(x)
        scores = raw.sigmoid()
    candidates = scores.argmax(1)
    passed = (candidates == y).sum().item()
    # Apply the conservative probability and margin used by the runtime.
    top = scores.topk(2,dim=1)
    drop = (top.indices[:,0] == 0)&(top.values[:,0]>=.93)&((top.values[:,0]-top.values[:,1])>=.42)
    product = y==ROLES.index("product")
    conversation = y==0
    return {"set_size":len(y),"correct_roles":passed,"conversation_suppressed":int((drop&conversation).sum()),"conversation_total":int(conversation.sum()),
        "products_suppressed":int((drop&product).sum()),"product_total":int(product.sum()),"other_non_conversation_suppressed":int((drop&~conversation&~product).sum())}

def main():
    parser=argparse.ArgumentParser();parser.add_argument("--epochs",type=int,default=6)
    parser.add_argument("--base",type=Path,default=ROOT/"public/intelligence-v2/model.json")
    args=parser.parse_args()
    torch.set_num_threads(4);torch.manual_seed(9273)
    model=retail.RetailModel("attention")
    base=json.loads(args.base.read_text(encoding="utf-8"))
    import base64
    import numpy as np
    weights={k:torch.from_numpy((np.frombuffer(base64.b64decode(w["int8"]),dtype=np.int8).astype(np.float32)*w["scale"]).reshape(w["shape"]))
             for k,w in base["weights"].items() if not k.startswith("intent.")}
    model.load_state_dict(weights,strict=False)
    examples=rows()
    x,y=tensorize(examples)
    optimizer=torch.optim.AdamW(model.parameters(),lr=.0018)
    for epoch in range(args.epochs):
        model.train()
        for ids in torch.randperm(len(x)).split(96):
            seq=x[ids]
            seq=seq[:,:int((seq[:,:,0]!=0).sum(1).max())]
            _, out, _=model(seq)
            loss=F.binary_cross_entropy_with_logits(out,F.one_hot(y[ids],len(ROLES)).float())
            optimizer.zero_grad();loss.backward();optimizer.step()
        print(f"epoch {epoch+1}, training loss {float(loss.detach()):.4f}",flush=True)
    weights,quantized=retail.quantize(model)
    model.load_state_dict(quantized)
    holdout=[("▸ "+phrase+" ◂",ROLES.index(label)) for phrase,label in CONTROLS]
    result=evaluate(model,holdout)
    output=ROOT/"public/intelligence-v2/candidate-model.json"
    output.write_text(json.dumps({**base,"version":"retlex-retail-candidate-v1","intents":ROLES,"weights":weights},separators=(",",":")),encoding="utf-8")
    report={"training_examples":len(examples),"initial_model":base["version"],"holdout":result,"bytes":output.stat().st_size}
    (ROOT/"scratch/retlex-v2-training/candidate-report.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
    print(json.dumps(report),flush=True)
if __name__=="__main__":
    main()
