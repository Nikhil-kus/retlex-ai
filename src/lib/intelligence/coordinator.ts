/** Fast, conservative span partitioning shared by the primary UI and local NLU.
 * No catalogue guessing, no network, no financial or destructive actions.
 */
export type CustomerFields={name?:string;phone?:string;address?:string};
export type Span={start:number;end:number;kind:'customer-name'|'mobile'|'address'|'filler'|'billing-instruction';value?:string;confidence:'explicit'};
export type Partition={original:string;productText:string;customer:CustomerFields;spans:Span[]};
const word='[\\p{L}\\p{M}]';
const edge='(?<![\\p{L}\\p{M}\\d])';
const end='(?![\\p{L}\\p{M}\\d])';
const join='(?:aur|and|plus|tatha|और|तथा)';
const NAME=word+'+(?:\\s+'+word+'+){0,3}?';
const prefix='(?:arey|arre|bhaiya|bhai|haan|han|woh|vo|please|अरे|भैया|भाई|हाँ|हां|वो|वह|कृपया)';
const marker='(?:ke naam se|ke name se|के नाम से|के नेम से)';
const command='(?:bill\\s+(?:bana\\s*(?:do|dena|dijiye)|banao|banado)|बिल\\s+(?:बना\\s*(?:दो|देना|दीजिए)|बनाओ))';
const badName=new RegExp(edge+'(?:'+join+'|kilo|kg|packet|litre|gram|chawal|cheeni|sugar|rice|discount|cash|number|address|mobile|phone|चावल|चीनी|किलो|पैकेट|नंबर|पता|कैश)'+end,'iu');
const digits:Record<string,string>={zero:'0',oh:'0',one:'1',two:'2',three:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8',nine:'9',shunya:'0',ek:'1',do:'2',teen:'3',char:'4',chaar:'4',panch:'5',paanch:'5',chhe:'6',che:'6',saat:'7',aath:'8',nau:'9','शून्य':'0','जीरो':'0','एक':'1','दो':'2','तीन':'3','चार':'4','पांच':'5','पाँच':'5','छह':'6','सात':'7','आठ':'8','नौ':'9'};
const numeric=(s:string)=>s.replace(/[०-९]/g,d=>String(d.charCodeAt(0)-0x966));
function phoneValue(value:string):string|undefined{
 const tokens=numeric(value.toLowerCase()).replace(/\+91\s*/,'').split(/[\s-]+/).filter(Boolean);
 if(!tokens.length||tokens.some(t=>!/^\d+$/.test(t)&&!(t in digits)))return;
 const phone=tokens.map(t=>digits[t]??t).join('');
 return /^[6-9]\d{9}$/.test(phone)?phone:undefined;
}
const fillerWhole=new RegExp('^(?:[\\s,;.?!]*(?:'+prefix+'|ji|theek hai|thik hai|okay|ok|yes|जी|ठीक है|अच्छा|ओके))+[\\s,;.?!]*$','iu');
export function partitionTranscript(original:string):Partition{
 const customer:CustomerFields={},spans:Span[]=[];
 if(!original.trim()||original.length>2000)return {original,productText:original,customer,spans};
 // Clauses must be explicitly signalled. Mask only their proven spans.
 const add=(start:number,endAt:number,kind:Span['kind'],value?:string)=>{
   if(spans.some(s=>start<s.end&&endAt>s.start))return false;
   spans.push({start,end:endAt,kind,value,confidence:'explicit'});return true;
 };
 const set=(key:keyof CustomerFields,value:string,match:RegExpMatchArray,kind:Span['kind'])=>{
   if(!value||customer[key]&&customer[key]!==value)return;
   if(add(match.index!,match.index!+match[0].length,kind,value))customer[key]=value;
 };
 const cleanName=(s:string)=>s.replace(new RegExp('^(?:(?:'+prefix+')\\s+)+','iu'),'').trim();
 for(const m of original.matchAll(new RegExp('(?:^|[,;]\\s*|'+edge+join+'\\s+)(?:(?:'+prefix+')[\\s,]+){0,8}('+NAME+')\\s+'+marker+'\\s+'+command+end,'giu'))){
   const name=cleanName(m[1]);if(name&&!badName.test(name))set('name',name,m,'customer-name');
 }
 const boundary='(?=\\s+(?:'+join+'|hai|है|is|address|पता|mobile|number|phone|मोबाइल|नंबर)'+end+'|[,;.!?]|$)';
 for(const m of original.matchAll(new RegExp(edge+'(?:customer\\s+name(?:\\s+is)?|customer\\s+ka\\s+naam|ग्राहक\\s+का\\s+नाम|नाम|(?:prepare|make|create)\\s+(?:(?:the|a)\\s+)?bill\\s+for|bill\\s+for)\\s*:?\\s*('+NAME+')'+boundary,'giu'))){
   const name=cleanName(m[1]);if(name&&!badName.test(name))set('name',name,m,'customer-name');
 }
 // Explicit mobile cues only: digit groups and spoken single digits.
 const spokenDigits=Object.keys(digits).join('|');
 const phoneToken='(?:\\+?\\d+|[०-९]+|'+spokenDigits+')';
 const phonePattern=new RegExp(edge+'(?:(?:uska|unka|उसका|उनका|'+word+'+\\s+(?:ka|का))\\s+)?(?:mobile\\s+number|phone\\s+number|mobile|number|फोन\\s+नंबर|मोबाइल\\s+नंबर|मोबाइल|नंबर)\\s*(?:is|hai|है|:)?\\s*('+phoneToken+'(?:[\\s-]+'+phoneToken+'){0,10})'+end+'(?:\\s+(?:hai|है))?','giu');
 for(const m of original.matchAll(phonePattern)){const value=phoneValue(m[1]);if(value)set('phone',value,m,'mobile');}
 // A declared address can contain numerals, but not a product/unit instruction.
 const addressPattern=new RegExp(edge+'(?:customer\\s+address|address|पता)\\s*(?:is|hai|है|:)?\\s*([\\p{L}\\p{M}\\d०-९][\\p{L}\\p{M}\\d०-९ ./#-]{1,119}?)(?=\\s+(?:hai|है|'+join+'|mobile|phone|number|मोबाइल|नंबर)'+end+'|[,;!?]|$)(?:\\s+(?:hai|है))?','giu');
 const addressBad=new RegExp(edge+'(?:kilo|kg|packet|packets|pcs|litre|grams?|add|remove|discount|cash|laga|daal|dena|किलो|पैकेट|लीटर|ग्राम|डाल|लगा|रुपये)'+end,'iu');
 for(const m of original.matchAll(addressPattern)){const value=m[1].trim();if(!addressBad.test(value)&&value.length<=120&&(value.split(/\s+/).length>=2||/\b(?:is|hai)\b|है/u.test(m[0])))set('address',value,m,'address');}
 // Remove clear additive instruction suffixes only after a named, explicitly
 // quantified product. Negations and dal/daal identities remain untouched.
 const qtyProduct=/(?:\d|\b(?:one|two|three|four|five|ek|do|teen|char|paanch)\b|[०-९]|एक|दो|तीन|चार|पाँच)\s*(?:kg|kilo|kilogram|g|gram|litre|liter|l|packet|pack|piece|pc|किलो|ग्राम|लीटर|पैकेट|पीस)\s+[\p{L}\p{M}]/iu;
 const instructionSuffix=new RegExp(edge+'(?:(?:bhi|भी)\\s+)?(?:laga\\s+(?:do|dena|dijiye)|daal\\s+(?:do|dena|dijiye)|add\\s+it|लगा\\s+(?:दो|देना|दीजिए)|डाल\\s+(?:दो|देना|दीजिए))(?=\\s*(?:[,;.!?]|$)|\\s+'+join+end+')','giu');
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
 // Only entire conversational clauses, never strip unknown retail words.
 let cursor=0;let residual='';
 for(const s of [...spans].sort((a,b)=>a.start-b.start)){residual+=original.slice(cursor,s.start)+' , ';cursor=s.end;}
 residual+=original.slice(cursor);
 const withoutConnectors=residual.replace(new RegExp(edge+join+end,'giu'),' ').trim();
 if(fillerWhole.test(withoutConnectors)||(!withoutConnectors.replace(/[\s,;.?!]/g,'')&&spans.length>0)){
   if(!spans.length&&fillerWhole.test(original))add(0,original.length,'filler');
   return {original,productText:'',customer,spans:spans.sort((a,b)=>a.start-b.start)};
 }
 if(!spans.length)return {original,productText:original,customer,spans};
 // Cleanup only leading conversational fillers at a clause boundary.
 // Do not touch product quantities, negations or suffixes.
 let productText=residual.replace(new RegExp('(^|[,;]\\s*)('+prefix+'(?:[\\s,]+(?:'+prefix+'))*)[\\s,]+','giu'),'$1').trim();
 productText=productText.replace(new RegExp('^(?:[\\s,;]+|'+join+end+'\\s*)+','iu'),'').replace(new RegExp('(?:[\\s,;]+|'+edge+join+')+$','iu'),'').trim();
 return {original,productText,customer,spans:spans.sort((a,b)=>a.start-b.start)};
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
