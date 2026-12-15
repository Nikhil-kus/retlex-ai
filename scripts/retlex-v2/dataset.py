"""Deterministic synthetic retail dataset. Splits isolate catalog families and templates."""
import hashlib
import json
import random
import re
import unicodedata
from pathlib import Path
import regex

ROOT = Path(__file__).resolve().parents[2]
TAGS = ["O", "PRODUCT", "QUANTITY", "UNIT", "NAME", "ADDRESS", "PHONE", "FILLER", "INSTRUCTION", "NEGATION", "VARIANT", "PAYMENT", "REFERENCE"]
INTENTS = ["order", "customer", "correct", "negate", "payment", "chatter", "reference"]
TOKEN = regex.compile(r"[\p{L}\p{M}\p{N}]+|[^\s]")
SCHEMA = "retlex-retail-2026-12-v2"
# Each entry is a source-backed concept. Synonyms carry no SKU, price or stock.
GLOSSARY = [
    ("toor dal", "अरहर की दाल", "तूर दाल", "arhar dal", "tuvar dal"),
    ("moong dal", "मूंग दाल", "मूँग", "mung dal"), ("urad dal", "उड़द दाल", "उरद"),
    ("masoor dal", "मसूर दाल"), ("chana dal", "चना दाल", "बंगाल ग्राम"),
    ("poha", "पोहा", "चिवड़ा", "flattened rice"), ("sabudana", "साबूदाना", "sago"),
    ("atta", "आटा", "गेहूं का आटा", "wheat flour"), ("besan", "बेसन", "gram flour"),
    ("sooji", "सूजी", "रवा", "semolina"), ("maida", "मैदा", "refined flour"),
    ("jaggery", "गुड़", "gur"), ("rock salt", "सेंधा नमक", "sendha namak"),
    ("fennel", "सौंफ", "saunf"), ("cumin", "जीरा", "jeera"), ("ajwain", "अजवाइन", "carom"),
    ("turmeric", "हल्दी", "haldi"), ("asafoetida", "हींग", "hing"), ("cardamom", "इलायची", "elaichi"),
    ("rice", "चावल", "chawal"), ("sugar", "चीनी", "cheeni", "शक्कर", "shakkar"),
    ("mustard oil", "सरसों का तेल", "sarson tel"), ("groundnut oil", "मूंगफली तेल"),
    ("milk", "दूध", "doodh"), ("curd", "दही", "dahi"), ("buttermilk", "छाछ", "chaas"),
    ("paneer", "पनीर"), ("ghee", "घी"), ("makhana", "मखाना", "fox nuts"),
    ("papad", "पापड़"), ("sev", "सेव"), ("namkeen", "नमकीन"), ("chikki", "चिक्की"),
    ("idli rava", "इडली रवा"), ("kodo millet", "कोदो"), ("ragi", "रागी", "नाचनी"),
    ("bajra", "बाजरा", "pearl millet"), ("jowar", "ज्वार", "sorghum"),
    ("washing powder", "कपड़े धोने का पाउडर", "detergent"),
    ("dishwash bar", "बर्तन धोने का साबुन"), ("notebook", "कॉपी", "कापी"),
    ("pencil", "पेंसिल"), ("eraser", "रबर", "इरेज़र"),
    ("Tata Salt", "टाटा नमक", "tata namak"), ("3 Roses Tea", "तीन रोज चाय", "three roses tea"),
    ("Parle-G", "पारले जी", "parle g"), ("Amul Milk", "अमूल दूध", "amul doodh"),
    ("Colgate", "कोलगेट"), ("Surf Excel", "सर्फ एक्सेल"), ("Maggi", "मैगी"),
    ("Aashirvaad Atta", "आशीर्वाद आटा"), ("Haldiram's", "हल्दीराम"),
    ("Britannia", "ब्रिटानिया"), ("Patanjali", "पतंजलि"), ("Ariel", "एरियल"),
    ("Nirma", "निरमा"), ("Ghadi", "घड़ी"), ("Dabur", "डाबर"), ("Godrej", "गोदरेज"), ("ITC", "आईटीसी"),
]
BRANDS = ("amul", "parle", "britannia", "tata", "aashirvaad", "haldiram", "patanjali", "colgate", "maggi", "surf excel", "ariel", "nirma", "ghadi", "dabur", "godrej", "itc", "goodricke", "gowardhan", "saffola", "fortune", "sunfeast", "balaji", "bikaji", "mdh", "everest", "vim", "lizol", "harpic", "dettol", "lux")
TARGETS = {"order": 5000, "customer": 3000, "mixed": 5000, "asr": 5000, "correction": 2000, "variant": 3000, "chatter": 2000}
NAMES = [["Ravi Verma","Meena Rao","Kiran Das","Rakesh Jain","Kabir Joshi","मीरा वर्मा","आशा पाटिल","सुरेश राव","नीलम शर्मा","कविता जोशी"],["Dev Shah","Suman Roy","आलोक दास","सीमा नायर"],["Komal Bansal","Nitin Desai","Amit Sen","अरुण मेहता","रजनी दत्ता","अनिल पवार"]]
PLACES = [["Bhopal","Indrapuri Bhopal","Sector 14 Noida","Kolkata","लखनऊ","गांधी नगर भोपाल","सूरत","वाराणसी","कोलकाता"],["Pune","Lal Bagh","इंदौर","नासिक"],["Nagpur","Ashok Vihar Delhi","Civil Lines Jaipur","जबलपुर","राजकोट","पटना","नेहरू नगर भोपाल"]]
QUANTITIES = [["do","ek","teen","aadha","two","three","1","2.5","पाँच","दो","तीन","आधा"],["1.5","चार","char","four"],["ek","do","4","half","सवा","दो","सात"]]
UNITS = ["kilo","kg","packet","litre","piece","किलो","ग्राम","पैकेट","लीटर","पीस"]
FILLERS = ["arey bhaiya","haan ji","well please","अरे भैया","हाँ जी","जरा सुनिए","bhai sahab"]
ASR = [("Colgate","Kolkata"),("Parle G","Parle ji"),("3 Roses Tea","three rose tea"),("Maggi","Maggie"),("Ghadi","gaadi"),("Tata Salt","tata salat"),("Surf Excel","सरप एक्सेल"),("अरहर की दाल","अरहर डाल")]

def norm(s):
    return unicodedata.normalize("NFC", s).lower()

def catalog():
    raw = json.loads((ROOT / "krishna-products-catalog.json").read_text(encoding="utf-8"))
    entries = []
    for row in raw:
        name = (row.get("name") or "").strip()
        if not name:
            continue
        aliases = list(dict.fromkeys(x.strip() for x in [row.get("localName") or ""] if x.strip() and norm(x.strip()) != norm(name)))
        brand = next((brand for brand in BRANDS if re.search(r"(?<!\w)" + re.escape(brand) + r"(?!\w)", norm(name))), "")
        entries.append({"name":name,"aliases":aliases,"category":row.get("category") or "","brand":brand,"source":"retlex-snapshot"})
    entries.extend({"name":x[0],"aliases":list(x[1:]),"category":"","brand":"","source":"retail-glossary"} for x in GLOSSARY)
    return entries

def family(name):
    return re.sub(r"\b\d+(?:\.\d+)?\s*(?:ml|g|kg|l|pcs?|packets?)?\b|[^\w\s]", "", norm(name)).strip()

def group(name):
    return int(hashlib.sha256(family(name).encode()).hexdigest()[:8],16)%10

def parts(*items):
    return [(x,"O") if isinstance(x,str) else x for x in items if x]

def example(rng, split, category, products):
    product = rng.choice(products)
    alias = rng.choice(product["aliases"]+[product["name"]])
    name, place = rng.choice(NAMES[split]), rng.choice(PLACES[split])
    if split == 0 and rng.random() < .55:
        first = rng.choice(["Pooja","Vijay","Mohan","Sneha","Ishaan","नरेश","सुमा","गौरव","रमेश","दीपा","विनोद","सपना","विद्या","निधि"])
        last = rng.choice(["Patel","Kapoor","Yadav","Gill","Nair"] if first.isascii() else ["सिंह","गुप्ता","यादव","कुमार","मिश्रा","शेट्टी","दास"])
        name = first+" "+last
    if split == 0 and rng.random() < .35:
        place = rng.choice(["मकान", "गली", "Plot", "Ward"])+" "+str(rng.randrange(1,99))+" "+place
    phone = str(rng.choice([6,7,8,9]))+"".join(str(rng.randrange(10)) for _ in range(9))
    if rng.random()<.35:
        phone = " ".join(phone) if rng.random()<.6 else phone[:5]+" "+phone[5:]
    p=(alias,"PRODUCT")
    q=(rng.choice(QUANTITIES[split]),"QUANTITY")
    u=(rng.choice(UNITS),"UNIT")
    f=(rng.choice(FILLERS),"FILLER")
    n=(name,"NAME")
    a=(place,"ADDRESS")
    m=(phone,"PHONE")
    cmd=lambda s:(s,"INSTRUCTION")
    orders = [
        [parts(q,u,p),parts(f,q,u,p,cmd("laga do")),parts(cmd("add"),q,u,p),parts(p,q,u,cmd("दे दीजिए")),parts(q,u,p,cmd("de dena")),parts(p,cmd("chahiye"),q,u)],
        [parts(cmd("pack"),q,u,p,cmd("please")),parts(f,p,q,u),parts(cmd("लिख लो"),q,u,p)],
        [parts(f,q,u,p,cmd("rakh dena")),parts(cmd("put in"),q,u,p),parts(q,u,p,cmd("भी जोड़िए")),parts(cmd("customer ko"),q,u,p,cmd("chahiye"))],
    ][split]
    customers = [
        [parts(n,cmd("ke naam se bill banao")),parts(cmd("customer name is"),n),parts(cmd("बिल बनाओ"),n),parts(cmd("address"),a),parts(cmd("पता"),a,"है"),parts(a,cmd("ka address likho")),parts(cmd("mobile number"),m,"hai"),parts(cmd("उसका फोन नंबर"),m),parts(cmd("ग्राहक का नाम"),n),parts(f,cmd("बिल बना दो"),n,cmd("के लिए")),parts(cmd("बिल"),n,cmd("के नाम पर बनाइए")),parts(f,cmd("एड्रेस है"),a),parts(cmd("मेरा पता"),a,cmd("लिखिए")),parts(cmd("पता लिखो"),a),parts(cmd("वह"),a,cmd("में रहता है")),parts(cmd("इसका अड्रेस"),a),parts(cmd("invoice name"),n),parts(a,cmd("वाला पता डालिए")),parts(cmd("मोबाइल नंबर है"),m),parts(cmd("बिल का नाम"),n)],
        [parts(cmd("make the bill for"),n),parts(cmd("उसका पता"),a),parts(cmd("mobile"),m,cmd("save karo"))],
        [parts(cmd("बिल बना"),n),parts(cmd("invoice for"),n),parts(n,cmd("ke naam pe bana dena")),parts(cmd("एड्रेस"),a),parts(cmd("पता"),a),parts(a,cmd("ka address laga dena")),parts(a,cmd("में रहता है")),parts(cmd("phone number is"),m),parts(cmd("उनका मोबाइल नंबर"),m,"है")],
    ][split]
    order=rng.choice(orders); customer=rng.choice(customers)
    if category=="order":
        return order+ (parts("aur",(rng.choice(QUANTITIES[split]),"QUANTITY"),u,(rng.choice(products)["name"],"PRODUCT")) if rng.random()<.25 else []), ["order"]
    if category=="customer":
        return customer, ["customer"]
    if category=="mixed":
        extra = rng.choice([parts(",",cmd("number"),m),parts("और",cmd("पता है"),a),parts(",",cmd("बिल"),n,cmd("के लिए")),[]])
        return (order+parts(",")+customer if rng.random()<.5 else customer+parts(rng.choice(["aur","और","and",","]))+order)+(extra if rng.random()<.45 else []), ["order","customer"]
    if category=="asr":
        if rng.random()<.35:
            intended, wrong = rng.choice(ASR[0:4] if split==0 else ASR[4:6] if split==1 else ASR[6:])
            # The transcript is a product mention only when an order context supports it.
            return parts(f,q,u,(wrong,"PRODUCT"),cmd("laga do"),(rng.choice(["wala","please","जी"]),"FILLER")), ["order"]
        corrupted=alias.replace("v","w").replace("ph","f").replace("aa","a").replace("सर्फ","सरप")
        return parts(f,q,u,(corrupted,"PRODUCT"),cmd(rng.choice(["dena","please pack","रख देना","laga dena"]))), ["order"]
    if category=="correction":
        return rng.choice([(parts(p,("mat","NEGATION"),cmd("daalna")),["negate"]),(parts(p,q,("nahi","NEGATION"),(rng.choice(QUANTITIES[split]),"QUANTITY"),u,cmd("kar do")),["correct"]),(parts(n,("nahi","NEGATION"),(rng.choice(NAMES[split]),"NAME"),cmd("ke naam se banao")),["correct","customer"]),(parts(("wahi","REFERENCE"),("bada packet","VARIANT"),cmd("laga do")),["reference"])] )
    if category=="variant":
        return parts(f,(rng.choice(["chhota wala","bada packet","family pack","बीस वाला","पांच वाला","500 ml","नीला पैकेट"]),"VARIANT"),p,cmd(rng.choice(["dena","laga do","दीजिए","please"]))), ["order"]
    conversation = [
        ["कल बारिश थी","aaj dukaan late khuli","Tata bye bye","Kolkata mein baarish","haan theek hai","बस ऐसे ही","acha theek","holidays kab hain","light chali gayi","kal milte hain","aaj bahut garmi hai","shutter band karna","गाड़ी कहाँ है","बाहर कोई आया है","मौसम अच्छा था"],
        ["आज सोमवार है","please wait outside","दुकान बहुत दूर है","gaadi kahan hai","parso milte hain","will you be here tomorrow","there is a festival today","अभी टाइम क्या हुआ"],
        ["rain has stopped","अब घर चलना है","jaldi aa jao","बस थोड़ी देर","फोन बाद में करना","shop was busy yesterday","तुम कहाँ थे","आज छुट्टी है","Jabalpur is far away","अभी मौसम ठंडा है"],
    ][split]
    ending=["theek hai","dhanyavad","shukriya","phir milenge","please wait","okay","जी अच्छा","बहुत बढ़िया","thank you","जरा रुकिए","आज नहीं","kal baat karenge","मैंने सुना","haan ji","all right"]
    if rng.random()<.17:
        payment=("cash de diya","UPI se payment","card payment","बाकी उधार","नकद दिया")[rng.randrange(5)]
        return parts(f,(payment,"PAYMENT"),(rng.choice(ending),"FILLER")),["payment"]
    return parts(f,(rng.choice(conversation),"FILLER"),(",", "O"),(rng.choice(ending),"FILLER"),(rng.choice(conversation),"FILLER") if rng.random()<.55 else ""),["chatter"]

def encode(items, intents, category):
    text=" ".join(value for value,_ in items).strip()
    tokens=[]; labels=[]
    for value,tag in items:
        matches=TOKEN.findall(value)
        tokens.extend(matches)
        labels.extend([tag]*len(matches))
    assert TOKEN.findall(text)==tokens
    return {"text":text,"tokens":tokens,"labels":labels,"intents":intents,"category":category}

def build(output):
    output.mkdir(parents=True,exist_ok=True)
    entries=catalog()
    public=ROOT/"public/intelligence-v2/knowledge.json"
    public.parent.mkdir(parents=True,exist_ok=True)
    public.write_text(json.dumps({"schema":1,"entries":entries},ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    manifest={"schema":SCHEMA,"seed":28419,"source":"Retlex checked-in read-only catalogue snapshot + curated glossary + synthetic utterances","splits":{}}
    seen=set()
    for split, filename in enumerate(["train","validation","heldout"]):
        rng=random.Random(28419+split)
        products=[row for row in entries if (0 if group(row["name"])<=6 else 1 if group(row["name"])==7 else 2)==split]
        data=[]
        counts={}
        for category, target in TARGETS.items():
            count=target if split==0 else (90 if split==1 else 150)
            attempts=0
            for _ in range(count*14):
                if attempts>=count: break
                row=encode(*example(rng,split,category,products),category)
                key=norm(row["text"])
                if key in seen or len(row["tokens"])>64:continue
                seen.add(key);data.append(row);attempts+=1
            counts[category]=attempts
        rng.shuffle(data)
        path=output/(filename+".jsonl")
        raw="".join(json.dumps(row,ensure_ascii=False,separators=(",",":"))+"\n" for row in data)
        path.write_bytes(raw.encode())
        manifest["splits"][filename]={"examples":len(data),"categories":counts,"product_families":len({family(p["name"]) for p in products}),"sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
    manifest["knowledge"]={"rows":len(entries),"unique_names":len({norm(x["name"]) for x in entries}),"unique_aliases":len({norm(a) for x in entries for a in x["aliases"]}),"mapped_brands":len({x["brand"] for x in entries if x["brand"]}),"categories":len({x["category"] for x in entries if x["category"]})}
    (output/"manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf-8")
    print(json.dumps(manifest,indent=2))
if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path,default=ROOT/"scratch"/"retlex-v2-data")
    build(parser.parse_args().output)
