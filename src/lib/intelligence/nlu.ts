import { parseVoiceItems } from '../voice-parser';
import { createVoiceProductMatcher, voiceQuantityForProduct, type VoiceProduct, type MatchRequest } from '../voice-product-matcher';
import { classify, type Model } from './classifier';
import trained from './model.json';
import { preferenceScores, type Memory, type Provider } from './memory';

export type CatalogueProduct = VoiceProduct & { stockQuantity?:number; category?:string };
export type Candidate={ id:string; name:string; score:number; source:'catalogue'|'learned' };
export type ProductAction={kind:'add'|'remove'|'change'|'reference'|'exclude'; spoken:string; quantity:number; unit:string; candidates:Candidate[]; explicit:boolean; matchedId?:string};
export type BillContext={billId:string;utteranceId:string;items:{id:string;quantity:number;unit:string}[]};
export type Analysis={intent:ReturnType<typeof classify>; customer:{name?:string;phone?:string;address?:string}; products:ProductAction[]; discount?:number; payment?:{method?:'CASH'|'UPI'|'CARD'|'CREDIT';received?:number;balanceCredit?:boolean}; conflict:boolean; ms:number};
const model=trained as Model;
const numbers:Record<string,number>={ek:1,do:2,teen:3,char:4,paanch:5,das:10,bees:20,pachas:50,one:1,two:2,three:3,five:5,ten:10,twenty:20,'एक':1,'दो':2,'तीन':3,'चार':4,'पांच':5,'दस':10,'बीस':20,'पचास':50};
const number=(s:string)=>numbers[s.toLowerCase()]??Number(s);
const explicit=(p:MatchRequest)=>Boolean(p.requestedPrice!==undefined||p.packSize||p.saleForm||/\b(?:bada|bade|chhota|small|large|family|jumbo|big)\b|बड़ा|छोटा|बड़े|बड़े/u.test(p.rawText||p.name)||/\d/.test(p.name));
export function createAnalyzer(catalogue:CatalogueProduct[]) {
  const matcher=createVoiceProductMatcher(catalogue), byId=new Map(catalogue.map(p=>[p.id,p]));
  return (transcript:string,provider:Provider,memory:Memory,enableCorrection=true,context?:BillContext):Analysis=>{
    const start=performance.now();
    const original=transcript.slice(0,500).replace(/[०-९]/g,d=>String(d.charCodeAt(0)-0x966));
    const intent=classify(model,original), customer:Analysis['customer']={};
    let text=original.replace(/(?:^|\s)(?:arey|arre|bhaiya|bhai|please|अरे|भैया|भाई|कृपया)(?=\s|$)/giu,' ').trim();
    const extract=(pattern:RegExp,key:keyof typeof customer)=>{
      text=text.replace(pattern,(_all,value:string)=>{ if(!customer[key])customer[key]=value.trim();return ' , ';});
    };
    extract(/(?:^|[\s,])([\p{L}\p{M}]+(?:\s+[\p{L}\p{M}]+)?)\s+(?:ke naam se|के नाम से)\s+(?:bill bana do|bill banao|बिल बना दो|बिल बनाओ)/giu,'name');
    extract(/(?:customer name|customer ka naam|ग्राहक का नाम|bill for)\s+([\p{L}\p{M}]+)(?=\s|$)/giu,'name');
    extract(/(?:(?:uska|उसका)\s+|[\p{L}\p{M}]+\s+(?:ka|का)\s+)?(?:mobile number|phone number|mobile|number|मोबाइल नंबर|मोबाइल|नंबर)\s*(?:is|hai|है|:)?\s*([6-9]\d{9})(?:\s+(?:hai|है))?/giu,'phone');
    extract(/(?:address|पता)\s+([\p{L}\p{M}\d ]{2,100}?)(?=\s+(?:hai|है|aur|और|and)\b|[,;]|$)(?:\s+(?:hai|है))?/giu,'address');
    const discountMatch=text.match(/([\p{L}\p{M}\d]+)\s*(?:rupaye|rupees?|रुपये|रुपए|₹)?\s*(?:discount|chhoot|छूट)(?:\s+(?:kar do|laga do|कर दो|लगा दो))?/iu);
    let discount:number|undefined;
    if(discountMatch){const value=number(discountMatch[1]);if(Number.isFinite(value)&&value>=0)discount=value;text=text.replace(discountMatch[0],' , ');}
    const paymentMatch=text.match(/(?:([\d]+)\s*(?:rupaye|rupees?|रुपये|₹)?\s*)?(?:cash|nakad|नकद|upi|यूपीआई|card|udhaar|उधार)(?:\s+(?:diye hain|diya hai|payment|भुगतान|दिए हैं))?/giu);
    let payment:Analysis['payment'];
    if(paymentMatch?.length&&(intent.intent==='payment'||/\b(?:payment|cash|udhaar|upi)\b|उधार|नकद|भुगतान/iu.test(text))){
      const all=paymentMatch.join(' '), amount=all.match(/\d+/);
      payment={method:/cash|nakad|नकद/iu.test(all)?'CASH':/upi|यूपीआई/iu.test(all)?'UPI':/card/iu.test(all)?'CARD':'CREDIT',received:amount?Number(amount[0]):undefined,balanceCredit:/udhaar|उधार/iu.test(all)};
      for(const phrase of paymentMatch)text=text.replace(phrase,' , ');
      text=text.replace(/\b(?:baaki|payment|received|paid|pay by|via|by)\b|बाकी|भुगतान/giu,' ');
    }
    text=text.replace(/(?:^|\s)(?:arey|arre|bhaiya|bhai|please|ji|अरे|भैया|भाई|कृपया)(?=\s|$)/giu,' ')
      .replace(/(?:\s|^)(?:laga dena|laga do|daal do|daalna|lagana|dena|de do|भी लगा देना|लगा देना|लगा दो|डाल दो|दे दो|देना|please)(?=\s|$|[,;])/giu,' ')
      .replace(/(?:^|[\s,])(?:add|put|give)(?=\s)/giu,' ').replace(/\s+/g,' ').trim();
    const products:ProductAction[]=[];
    const addParsed=(phrase:string,kind:ProductAction['kind'])=>{
      for(const p of parseVoiceItems(phrase.replace(/\s+(?:ka|ke|ki|का|के|की)\s+(?=(?:bada|bade|chhota|बड़ा|बड़े|छोटा)\b)/giu,' ')).slice(0,12)){
        if(!p.name||!Number.isFinite(p.quantity)||p.quantity<=0)continue;
        const strict=explicit(p), result=matcher.match(p);
        const eligible=result.candidates.filter(c=>c.eligible&&c.missingTokens.length===0);
        const scores=preferenceScores(memory,provider,p.name);
        const candidates:Candidate[]=eligible.slice(0,8).map(c=>({id:c.product.id,name:c.product.name,score:c.score+(!strict&&c.product.stockQuantity!==0?(scores.get(c.product.id)||0)*0.1:0),source:'catalogue'}));
        if(enableCorrection&&!strict&&!result.product&&kind==='add'){
          for(const [id,score] of preferenceScores(memory,provider,p.name,true)){
            const product=byId.get(id);
            if(product&&product.stockQuantity!==0&&!candidates.some(c=>c.id===id))candidates.push({id,name:product.name,score:Math.min(.7,.4+score*.1),source:'learned'});
          }
        }
        candidates.sort((a,b)=>b.score-a.score);
        const quantity=result.product?voiceQuantityForProduct(p.quantity,p.unit,result.product,result.packetCount):{quantity:p.quantity,unit:p.unit};
        // Learned candidates are suggestions only. Explicit identity is decided by existing matcher.
        if(candidates.length||result.product||kind!=='add'||(intent.intent==='add'&&p.hasExplicitQty)) products.push({kind,spoken:p.name,quantity:quantity.quantity,unit:quantity.unit,candidates:candidates.slice(0,8),explicit:strict,matchedId:result.product && (strict || eligible.length<=1) ? result.product.id : undefined});
      }
    };
    // Corrections are never treated as extra additions.
    const change=text.match(/^(.+?)\s+([\p{L}\p{M}\d]+)\s+(?:nahi|nahin|नहीं)[,\s]+(.+?)(?:\s+(?:kar do|कर दो))?$/iu);
    if(change){addParsed(change[3]+' '+change[1],'change');}
    else if(/\b(?:wahi|same|instead)\b|वही|उसी/iu.test(text)){const last=context?.items.at(-1),product=last&&byId.get(last.id);products.push({kind:'reference',spoken:'previous product',quantity:last?.quantity||1,unit:last?.unit||'pc',candidates:product?[{id:product.id,name:product.name,score:1,source:'catalogue'}]:[],explicit:true});}
    else if(/\b(?:mat|not|nahi|nahin)\b|मत|नहीं/iu.test(text)){addParsed(text.replace(/\b(?:mat|not|nahi|nahin|do not|no)\b|मत|नहीं/giu,' '),'exclude');}
    else if(/\b(?:hata|remove|delete|nikal)\b|हटा|निकाल/iu.test(text)){addParsed(text.replace(/\b(?:hata do|hata dena|remove|delete|nikal do|from bill)\b|हटा दो|निकाल दो/giu,' '),'remove');}
    else if(!['other','payment','discount','customer'].includes(intent.intent)||Object.keys(customer).length||text.includes(',')){for(const clause of text.split(/[,;]+|(?<![\p{L}\p{M}])(?:aur|and|plus|bhi|और|भी)(?![\p{L}\p{M}])/giu).map(s=>s.trim()).filter(Boolean))addParsed(clause,'add');}
    else if(text.trim() && !payment && discount===undefined && !Object.keys(customer).length && (matcher.match({name:text}).product||preferenceScores(memory,provider,text,true).size)){addParsed(text,'add');}
    return {intent,customer,products,discount,payment,conflict:products.some(p=>p.kind!=='add'||!p.matchedId)||Boolean(discount!==undefined||payment||Object.keys(customer).length),ms:performance.now()-start};
  };
}
