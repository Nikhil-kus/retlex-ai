import { findConversationalSpans } from './v2/conversation';

/** Fast, conservative span partitioning shared by the primary UI and local NLU.
 * No catalogue guessing, no network, no financial or destructive actions.
 */
export type CustomerFields={name?:string;phone?:string;address?:string};
export type Span={start:number;end:number;kind:'customer-name'|'mobile'|'address'|'filler'|'billing-instruction';value?:string;confidence:'explicit';join?:'space';completeness?:'locality'|'address'};
export type Partition={original:string;productText:string;customer:CustomerFields;spans:Span[];phoneUnclear?:boolean;phoneFragment?:string};
const word='[\\p{L}\\p{M}]';
const edge='(?<![\\p{L}\\p{M}\\d])';
const end='(?![\\p{L}\\p{M}\\d])';
const join='(?:aur|and|plus|tatha|और|तथा)';
const NAME=word+'+(?:\\s+'+word+'+){0,3}?';
const prefix='(?:arey|arre|bhaiya|bhai|haan|han|woh|vo|please|अरे|भैया|भाई|हाँ|हां|वो|वह|कृपया)';
const marker='(?:ke naam (?:se|pe|par)|ke name se|के नाम (?:से|पर|पे)|के नेम से)';
const command='(?:(?:bill|बिल)\\s+)?(?:bana\\s*(?:do|dena|dijiye)|banao|banado|बना\\s*(?:दो|देना|दीजिए)|बनाओ|बनाना)';
const badName=new RegExp(edge+'(?:'+join+'|kilo|kg|packet|litre|gram|chawal|cheeni|sugar|rice|discount|cash|number|address|mobile|phone|चावल|चीनी|किलो|पैकेट|नंबर|पता|कैश)'+end,'iu');
const digits:Record<string,string>={zero:'0',oh:'0',one:'1',two:'2',three:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8',nine:'9',shunya:'0',ek:'1',do:'2',teen:'3',char:'4',chaar:'4',panch:'5',paanch:'5',chhe:'6',che:'6',saat:'7',aath:'8',nau:'9','शून्य':'0','जीरो':'0','एक':'1','दो':'2','तीन':'3','चार':'4','पांच':'5','पाँच':'5','छह':'6','सात':'7','आठ':'8','नौ':'9'};
const numeric=(s:string)=>s.replace(/[०-९]/g,d=>String(d.charCodeAt(0)-0x966));
const hindiGroups='शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्नासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(' ');
const groups:Record<string,string>=Object.fromEntries(hindiGroups.map((word,i)=>[word,String(i)]));
const englishTens:Record<string,number>={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
const englishTeens:Record<string,string>={ten:'10',eleven:'11',twelve:'12',thirteen:'13',fourteen:'14',fifteen:'15',sixteen:'16',seventeen:'17',eighteen:'18',nineteen:'19'};
export function normalizePhoneDigits(value:string):string|undefined {
 const tokens=numeric(value.toLowerCase()).replace(/^\+91\s*/,'').split(/[\s-]+/).filter(Boolean);
 let phone='';
 for(let i=0;i<tokens.length;i++){
   const token=tokens[i];
   if(Object.hasOwn(englishTens,token)){
     const unit=digits[tokens[i+1]];
     if(unit!==undefined && Number(unit)>0){phone+=String(englishTens[token]+Number(unit));i++;}
     else phone+=String(englishTens[token]);
   }else{
     const value=/^\d+$/.test(token)?token:digits[token]??groups[token]??englishTeens[token];
     if(value===undefined)return;
     phone+=value;
   }
   if(phone.length>10)return;
 }
 return phone||undefined;
}
export function normalizeMobile(value:string):string|undefined {
 const digits=normalizePhoneDigits(value);
 return digits&&/^[6-9]\d{9}$/.test(digits)?digits:undefined;
}
const fillerWhole=new RegExp('^(?:[\\s,;.?!]*(?:'+prefix+'|ji|theek hai|thik hai|okay|ok|yes|जी|ठीक है|अच्छा|ओके))+[\\s,;.?!]*$','iu');
type ConversationalContext = { isProduct: (text: string) => boolean; previousPhone?:string };
export function partitionTranscript(original:string, conversation?:ConversationalContext):Partition{
 const customer:CustomerFields={},spans:Span[]=[];
 let phoneUnclear=false;
 let phoneFragment:string|undefined;
 if(conversation?.previousPhone){
   const continuation=normalizePhoneDigits(original.trim().replace(/[।,.!?]+$/u,''));
   if(continuation){
     const progress=(conversation.previousPhone==='pending'?'':conversation.previousPhone)+continuation;
     const combined=normalizeMobile(continuation)||normalizeMobile(progress);
     return {original,productText:'',customer:combined?{phone:combined}:{},
       spans:[{start:0,end:original.length,kind:'mobile',value:combined,confidence:'explicit'}],
       ...(combined?{}:{phoneUnclear:true,phoneFragment:progress.length<10?progress:undefined})};
   }
 }
 if(!original.trim()||original.length>2000)return {original,productText:original,customer,spans};
 // Clauses must be explicitly signalled. Mask only their proven spans.
 const add=(start:number,endAt:number,kind:Span['kind'],value?:string,join?:'space')=>{
   if(spans.some(s=>start<s.end&&endAt>s.start))return false;
   spans.push({start,end:endAt,kind,value,confidence:'explicit',...(join&&{join})});return true;
 };
 const set=(key:keyof CustomerFields,value:string,match:RegExpMatchArray,kind:Span['kind'])=>{
   if(!value||customer[key]&&customer[key]!==value)return;
   if(add(match.index!,match.index!+match[0].length,kind,value))customer[key]=value;
 };
 const cleanName=(s:string)=>s.replace(new RegExp('^(?:(?:'+prefix+'|बिल|bill)\\s+)+','iu'),'').trim();
 for(const m of original.matchAll(new RegExp('(?:^|[,;]\\s*|'+edge+join+'\\s+)(?:(?:'+prefix+')[\\s,]+){0,8}('+NAME+')\\s+'+marker+'\\s+'+command+end,'giu'))){
   const name=cleanName(m[1]);if(name&&!badName.test(name))set('name',name,m,'customer-name');
 }
 const stripNameVerb=(value:string, billFirst=false) => {
   if(!conversation)return value;
   const name=value.replace(billFirst ? /^(?:(?:दो|दीजिए|दीजिये|देना|do|dijiye|dena)(?:\s+|$))?(?:(?:है|हैं|hai|hain|is)(?:\s+|$))?/iu
     : /^(?:है|हैं|hai|hain|is)(?:\s+|$)/iu,'').trim();
   // A request such as "नाम दे दो" contains no declared customer name.
   return findConversationalSpans(name,()=>false).some(span=>span.start===0&&span.end===name.length)?'':name;
 };
 // Explicit Hindi billing cue can precede the customer name.
 const nextCustomerField = conversation ? '|\\s+(?:mobile|phone|number|मोबाइल|फ़ोन|फोन|नंबर|नम्बर|पता|address|एड्रेस)'+end : '';
 const billFirst=new RegExp(edge+'(?:बिल|bill)\\s+(?:(?:बना(?:ओ|ना)?|bana(?:o)?)\\s+)?('+NAME+')(?:\\s+'+marker+'(?:\\s+'+command+')?|(?=\\s*(?:[।.!?,;]|$)|\\s+'+join+end+nextCustomerField+'))','giu');
 for(const m of original.matchAll(billFirst)){
   const name=stripNameVerb(cleanName(m[1]),true);
   if(name&&!badName.test(name)&&(/^(?:बिल|bill)\s+(?:बना|bana)/iu.test(m[0])||new RegExp(marker,'iu').test(m[0])))set('name',name,m,'customer-name');
 }
 const boundary='(?=\\s+(?:'+join+'|hai|है|is|address|एड्रेस|अड्रेस|पता|mobile|number|phone|मोबाइल|नंबर)'+end+'|[,;.!?।]|$)';
 for(const m of original.matchAll(new RegExp(edge+'(?:customer\\s+name(?:\\s+is)?|customer\\s+ka\\s+naam|(?:ग्राहक|कस्टमर)\\s+का\\s+नाम|नाम|(?:prepare|make|create)\\s+(?:(?:the|a)\\s+)?bill\\s+for|bill\\s+for)\\s*:?\\s*('+NAME+')'+boundary+(conversation?'(?:\\s+(?:hai|hain|is|है|हैं)'+end+')?':''),'giu'))){
   const name=stripNameVerb(cleanName(m[1]));if(name&&!badName.test(name))set('name',name,m,'customer-name');
 }
 // Explicit mobile cues only: digit groups and spoken single digits.
 const spokenDigits=[...Object.keys(digits),...Object.keys(groups),...Object.keys(englishTens),...Object.keys(englishTeens)].sort((a,b)=>b.length-a.length).join('|');
 const phoneToken='(?:\\+?\\d+|[०-९]+|'+spokenDigits+')';
 const phonePattern=new RegExp(edge+'(?:(?:uska|unka|उसका|उनका|'+word+'+\\s+(?:ka|का))\\s+)?(?:mobile\\s+number|phone\\s+number|mobile|number|फोन\\s+नंबर|मोबाइल\\s+नंबर|मोबाइल|नंबर)\\s*(?:is|hai|है|:)?\\s*('+phoneToken+'(?:[\\s-]+'+phoneToken+'){0,19})'+end+'(?:\\s+(?:hai|है))?','giu');
 if(conversation){
   const cue = new RegExp(edge+'(?:(?:(?:इनका|उनका|उसका|मेरा|iska|inka|unka|uska|mera|ग्राहक का|customer ka)\\s+)?(?:फ़ोन|फोन|मोबाइल|mobile|phone)(?:\\s+(?:का\\s+)?(?:नंबर|नम्बर|number))?|(?:इनका|उनका|उसका|मेरा|inka|unka|uska|mera|ग्राहक का|customer ka|customer)\\s+(?:नंबर|नम्बर|number))'+end+'\\s*(?:[:：]|(?:is|hai|है|हैं)'+end+')?\\s*','giu');
   const next = new RegExp('^[\\s,-]*('+phoneToken+')'+end,'iu');
   const unitNext = /^\s*(?:kg|kilo|g|grams?|ml|lit(?:re|er)s?|l|packets?|pack|pcs?|pieces?|किलो|ग्राम|लीटर|पैकेट|पीस)(?![\p{L}\p{M}\d])/iu;
   for(const m of original.matchAll(cue)){
     let cursor=m.index!+m[0].length;
     const values:string[]=[];
     for(let i=0;i<19;i++){
       const digit=original.slice(cursor).match(next);
       if(!digit||unitNext.test(original.slice(cursor+digit[0].length))) break;
       values.push(digit[1]);
       cursor+=digit[0].length;
     }
     if(!values.length){
       if(/^(?:$|[,;।!?])/u.test(original.slice(cursor))&&!conversation.isProduct(m[0].trim())){
         if(add(m.index!,cursor,'mobile')){phoneUnclear=true;phoneFragment='pending';}
       }
       continue;
     }
     const tail=original.slice(cursor).match(/^\s+(?:है|हैं|hai|hain)(?![\p{L}\p{M}])/iu);
     const value=normalizeMobile(values.join(' '));
     if(value&&customer.phone&&customer.phone!==value)continue;
     if(add(m.index!,cursor+(tail?.[0].length??0),'mobile',value)){
       if(value)customer.phone=value;
       else {phoneUnclear=true;phoneFragment=normalizePhoneDigits(values.join(' '));}
     }
   }
 }
 for(const m of original.matchAll(phonePattern)){const value=normalizeMobile(m[1]);if(value)set('phone',value,m,'mobile');}
 // A declared address can contain numerals, but not a product/unit instruction.
 const addressPattern=new RegExp(edge+'(?:(?:उसका|उनका|uska|unka)\\s+)?(?:customer\\s+address|address|एड्रेस|अड्रेस|पता)\\s*(?:is|hai|है|:)?\\s*([\\p{L}\\p{M}\\d०-९][\\p{L}\\p{M}\\d०-९ ./#-]{1,119}?)(?=\\s+(?:hai|है|'+join+'|mobile|phone|number|मोबाइल|नंबर)'+end+'|[,;!?।]|$)(?:\\s+(?:hai|है))?','giu');
 const addressBad=new RegExp(edge+'(?:kilo|kg|packet|packets|pcs|litre|grams?|add|remove|discount|cash|laga|daal|dena|किलो|पैकेट|लीटर|ग्राम|डाल|लगा|रुपये|powder|पाउडर|soap|साबुन|biscuit|बिस्कुट)'+end,'iu');
 for(const m of original.matchAll(addressPattern)){const value=m[1].trim();if(!addressBad.test(value)&&value.length<=120&&(value.split(/\s+/).length>=2||/\b(?:is|hai)\b|है|पता|एड्रेस|अड्रेस/u.test(m[0]))){set('address',value,m,'address');}}
 // An explicit suffix order can put the locality before the cue.
 const suffixAddress=new RegExp('(?:^|[,;]\\s*|'+edge+join+'\\s+)('+NAME+')\\s+(?:ka\\s+address\\s+laga\\s+(?:do|dena)|का\\s+पता\\s+(?:लगा\\s+दो|लिखो))'+end,'giu');
 for(const m of original.matchAll(suffixAddress))if(!addressBad.test(m[1])&&!badName.test(m[1]))set('address',m[1].trim(),m,'address');
 const residency = new RegExp(edge+'(?:वो|वह|woh|vo)\\s+('+NAME+')\\s+(?:में\\s+रहत[ाीे]\\s+(?:है|हैं)|me(?:in)?\\s+reht[ai]\\s+hai)'+end,'giu');
 for(const m of original.matchAll(residency))if(!addressBad.test(m[1])&&!badName.test(m[1]))set('address',m[1].trim(),m,'address');
 for(const span of spans)if(span.kind==='address'&&span.value)span.completeness=/\p{N}|\b(?:house|flat|street|road|lane|sector|block)\b|मकान|गली|मार्ग|रोड|सेक्टर/iu.test(span.value)?'address':'locality';
 // Remove clear additive instruction suffixes only after a named, explicitly
 // quantified product. Negations and dal/daal identities remain untouched.
 const qtyProduct=/(?:\d|\b(?:one|two|three|four|five|ek|do|teen|char|paanch)\b|[०-९]|एक|दो|तीन|चार|पाँच)\s*(?:kg|kilo|kilogram|g|gram|litre|liter|l|packet|pack|piece|pc|किलो|ग्राम|लीटर|पैकेट|पीस)\s+[\p{L}\p{M}]/iu;
 const instructionSuffix=new RegExp(edge+'(?:(?:bhi|भी)\\s+)?(?:laga\\s+(?:do|dena|dijiye)|daal\\s+(?:do|dena|dijiye)|add\\s+it|लगा\\s+(?:दो|देना|दीजिए)|डाल\\s+(?:दो|देना|दीजिए))(?=\\s*(?:[,;.!?।]|$)|\\s+'+join+end+')','giu');
 for(const m of original.matchAll(instructionSuffix)){
   const before=original.slice(0,m.index).split(/[,;]|(?<![\p{L}\p{M}])(?:aur|and|plus|और)(?![\p{L}\p{M}])/iu).at(-1)||'';
   if(!qtyProduct.test(before)||/(?:\b(?:mat|not|nahi|nahin)\b|मत|नहीं)/iu.test(before))continue;
   // 'toor daal do' can be a product + count, not 'put it'.
   if(/(?:daal|डाल)/iu.test(m[0])&&/(?:\b(?:toor|tur|arhar|moong|masoor|urad|chana)\b|तूर|अरहर|मूंग|मसूर|उड़द|चना)\s*$/iu.test(before))continue;
   add(m.index!,m.index!+m[0].length,'billing-instruction');
 }
 for(const m of original.matchAll(new RegExp('(?:^|(?<=,)|(?<=;)|(?<=\\s))(?:add|give\\s+me|put)\\s+(?=(?:\\d|one|two|three|four|five|ek|do|teen)\\s)','giu'))){
   const rest=original.slice(m.index!+m[0].length);if(qtyProduct.test(rest))add(m.index!,m.index!+m[0].length,'billing-instruction');
 }
 if(conversation){
   for(const span of findConversationalSpans(original,conversation.isProduct)){
     add(span.start,span.end,'filler',undefined,span.join==='space'?'space':undefined);
   }
 }
 // Only entire conversational clauses, never strip unknown retail words.
 let cursor=0;let residual='';
 for(const s of [...spans].sort((a,b)=>a.start-b.start)){residual+=original.slice(cursor,s.start)+(s.join==='space'?' ':' , ');cursor=s.end;}
 residual+=original.slice(cursor);
 if(conversation) residual=residual.replace(/\s+/gu,' ').trim();
 const withoutConnectors=residual.replace(new RegExp(edge+join+end,'giu'),' ').trim();
 if(fillerWhole.test(withoutConnectors)||(!withoutConnectors.replace(/[\s,;.?!।]/g,'')&&spans.length>0)){
   if(!spans.length&&fillerWhole.test(original))add(0,original.length,'filler');
   return {original,productText:'',customer,spans:spans.sort((a,b)=>a.start-b.start),...(phoneUnclear&&{phoneUnclear,phoneFragment})};
 }
 if(!spans.length)return {original,productText:original,customer,spans};
 // Cleanup only leading conversational fillers at a clause boundary.
 // Do not touch product quantities, negations or suffixes.
 let productText=residual.replace(new RegExp('(^|[,;]\\s*)('+prefix+'(?:[\\s,]+(?:'+prefix+'))*)[\\s,]+','giu'),'$1').trim();
 productText=productText.replace(new RegExp('^(?:[\\s,;]+|'+join+end+'\\s*)+','iu'),'').replace(new RegExp('(?:[\\s,;]+|'+edge+join+')+$','iu'),'').trim();
 const connector = new RegExp('^(?:'+join+')'+end+'\\s*|\\s+'+edge+join+'$','giu');
 productText=productText.split(/[,;।]+/u).map(piece=>piece.trim().replace(connector,'').trim())
   .filter(piece=>/[\p{L}\p{M}\p{N}]/u.test(piece)).join(', ');
 return {original,productText,customer,spans:spans.sort((a,b)=>a.start-b.start),...(phoneUnclear&&{phoneUnclear,phoneFragment})};
}
export function applyEmptyCustomer<T extends {name:string;phone:string;address?:string}>(current:T,values:CustomerFields):{draft:T;applied:(keyof CustomerFields)[];conflicts:(keyof CustomerFields)[]}{
 const draft={...current},applied:(keyof CustomerFields)[]=[],conflicts:(keyof CustomerFields)[]=[];
 for(const key of ['name','phone','address'] as const){
   const v=values[key];if(!v)continue;
   if(current[key]?.trim()){if(current[key]!==v)conflicts.push(key);continue;}
   Object.assign(draft,{[key]:v});applied.push(key);
 }
 return {draft,applied,conflicts};
}
