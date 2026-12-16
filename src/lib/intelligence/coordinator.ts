import { parseVoiceItems } from '../voice-parser';
import { billNoun, findConversationalSpans, makeBill } from './v2/conversation';

/** Fast, conservative span partitioning shared by the primary UI and local NLU.
 * No catalogue guessing, no network, no financial or destructive actions.
 */
export type CustomerFields={name?:string;phone?:string;address?:string};
export type Span={start:number;end:number;kind:'customer-name'|'mobile'|'address'|'filler'|'billing-instruction';value?:string;confidence:'explicit';join?:'space';completeness?:'locality'|'address'};
export type Partition={original:string;productText:string;customer:CustomerFields;spans:Span[];phoneUnclear?:boolean;phoneFragment?:string;customerUnclear?:boolean};
const word='[\\p{L}\\p{M}]';
const edge='(?<![\\p{L}\\p{M}\\d])';
const end='(?![\\p{L}\\p{M}\\d])';
const join='(?:aur|and|plus|tatha|और|तथा)';
const nextClause = '(?:'+join+'|फिर|phir|then)';
const NAME=word+'+(?:\\s+'+word+'+){0,3}?';
const bareName = new RegExp('^'+NAME+'$','iu');
const prefix='(?:arey|arre|bhaiya|bhai|haan|han|woh|vo|please|अरे|भैया|भाई|हाँ|हां|वो|वह|कृपया)';
const marker='(?:(?:ke\\s+(?:naam|name)\\s+(?:se|pe|par))|(?:के\\s+(?:नाम|नेम)\\s+(?:से|पर|पे)))';
const command='(?:'+billNoun+'\\s+)?'+makeBill;
const badName=new RegExp(edge+'(?:'+nextClause+'|kilo|kg|packet|litre|gram|chawal|cheeni|sugar|rice|discount|cash|number|address|mobile|phone|bill|name|chahiye|बिल|नाम|चाहिए|चाहिये|चावल|चीनी|किलो|पैकेट|नंबर|पता|कैश)'+end,'iu');
const writeFieldVerb = '(?:(?:लिख|डाल|लगा|दर्ज\\s+कर)\\s*(?:दीजिएगा|दीजियेगा|दीजिए|दीजिये|देना|दो)|लिखो|डालो|लिखिए|लिखिये|(?:likh|daal|dal|laga)\\s*(?:dijiyega|dijiye|dijie|dena|do)|write\\s+down|enter)';
const writeFieldIntro = '(?:(?:में|mein|me)\\s+)?'+writeFieldVerb;
const invalidFieldValue = new RegExp(edge+writeFieldVerb+end,'iu');
const nameMarkerTail = new RegExp('^(?:पर|पे|से|par|pe|se)'+end,'iu');
const addressLabel = '(?:customer\\s+address|address|एड्रेस|अड्रेस|ऐड्रेस|पता)';
const nameLabel = '(?:customer\\s+name|customer\\s+ka\\s+naam|(?:ग्राहक|कस्टमर)\\s+का\\s+नाम|नाम)';
const digits:Record<string,string>={zero:'0',oh:'0',one:'1',two:'2',three:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8',nine:'9',shunya:'0',ek:'1',do:'2',teen:'3',char:'4',chaar:'4',panch:'5',paanch:'5',chhe:'6',che:'6',saat:'7',aath:'8',nau:'9','शून्य':'0','जीरो':'0','एक':'1','दो':'2','तीन':'3','चार':'4','पांच':'5','पाँच':'5','छह':'6','सात':'7','आठ':'8','नौ':'9'};
Object.assign(digits, {'ज़ीरो':'0','ओ':'0','वन':'1','टू':'2','थ्री':'3','फोर':'4','फ़ोर':'4','फाइव':'5','फ़ाइव':'5','सिक्स':'6','सेवन':'7','एट':'8','नाइन':'9','छः':'6'});
const numeric=(s:string)=>s.replace(/[०-९]/g,d=>String(d.charCodeAt(0)-0x966));
const hindiGroups='शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्नासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(' ');
const groups:Record<string,string>=Object.fromEntries(hindiGroups.map((word,i)=>[word,String(i)]));
const englishTens:Record<string,number>={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
const englishTeens:Record<string,string>={ten:'10',eleven:'11',twelve:'12',thirteen:'13',fourteen:'14',fifteen:'15',sixteen:'16',seventeen:'17',eighteen:'18',nineteen:'19'};
const phoneOwner = '(?:इनक[ाेी]|इसक[ाेी]|उनक[ाेी]|उसक[ाेी]|मेर[ाेी]|ink[aei]|isk[aei]|unk[aei]|usk[aei]|mer[aei]|(?:ग्राहक|कस्टमर)\\s+(?:का|के|की)|customer(?:\\s+k[aei])?)';
const phoneDevice = '(?:फ़ोन|फोन|मोबाइल|mobile|phone)';
const phoneNumber = '(?:नंबर|नम्बर|number)';
const phoneLabel = '(?:'+phoneDevice+'(?:\\s*(?:का\\s+)?'+phoneNumber+')?|'+phoneNumber+')';
const phoneLinker = '(?:[:：]|'+writeFieldIntro+end+'|(?:is|hai|hain|है|हैं)(?![\\p{L}\\p{M}]))';
const nextPhoneField = '(?:'+phoneOwner+'\\s+)?'+phoneLabel+'(?:\\s*'+phoneLinker+'|(?![\\p{L}\\p{M}]))';
const phoneSeparator = '[\\s,‐‑–-]';
const phoneSeparators = new RegExp(phoneSeparator+'+');
const spokenDigits = [...new Set([...Object.keys(digits),...Object.keys(groups),...Object.keys(englishTens),...Object.keys(englishTeens)])]
  .sort((a,b)=>b.length-a.length).join('|');
const phoneToken = '(?:\\+?[0-9०-९]+|'+spokenDigits+')';
const nextPhoneToken = new RegExp('^'+phoneSeparator+'*('+phoneToken+')(?![\\p{L}\\p{M}0-9०-९])','iu');
const phoneCue = (owner: string) => new RegExp(edge+'(?:('+owner+')\\s+)?('+phoneLabel+')'+
  '(?:\\s*('+phoneLinker+')|(?![\\p{L}\\p{M}]))\\s*','giu');
const explicitPhoneCue = new RegExp('^(?:'+phoneOwner+'$|'+phoneDevice+')','iu');
const phoneTailWord = '(?:है|हैं|hai|hain)';
const phoneTail = new RegExp('^\\s+'+phoneTailWord+'(?![\\p{L}\\p{M}\\p{N}])','iu');
const phoneTailAtEnd = new RegExp('\\s+'+phoneTailWord+'[।,.!?\\s]*$','iu');
const retailUnit = /^\s*(?:kg|kilos?|kilograms?|g|gm|grams?|ml|lit(?:re|er)s?|l|packets?|pkt|packs?|pcs?|pieces?|किलो(?:ग्राम)?|ग्राम|लीटर|पैकेट|पीस|मिली|रुपये|rupees?)(?![\p{L}\p{M}\p{N}])/iu;
const productClauseBreak = new RegExp('[,;।!?]|'+edge+join+end,'iu');
const phoneClauseEnd = new RegExp('^(?:$|[,;।.!?]|'+join+end+')','iu');
const customerClauseBoundary = new RegExp('[,;।!?]|'+edge+nextClause+end,'giu');
const possessiveAtEnd = /\s+(?:का|के|की|ka|ke|ki)\s*$/iu;
const namePart = /[\p{L}\p{M}]+/gu;
const standalonePossessor = /^(?:मैं|हम|आप|वो|वह|ये|वे|उस|इस|इन|उन|ग्राहक|कस्टमर|customer|उसका|इसका|उनका|इनका|मेरे|अपने)$/iu;
const billReferent = new RegExp(edge+'(?:इसका|इसको|इनका|इनको|उसका|उसको|इनके\\s+लिए|इसके\\s+लिए|iska|isko|inka|uska)\\s+(?:(?:ना|न|जी|na|ji)\\s+)?','giu');
export function normalizePhoneDigits(value:string):string|undefined {
 const tokens=numeric(value.toLowerCase()).trim().replace(/^\+91/,'').split(phoneSeparators).filter(Boolean);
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
type ConversationalContext = {
 isProduct: (text: string) => boolean;
 hasProductIdentity?: (text: string) => boolean;
 previousPhone?: string;
 expectCustomerPhone?: boolean;
 customerName?: string;
};

function removeSpans(text: string, spans: readonly {start: number; end: number; join?: 'space'|'clause'}[]) {
 let cursor = 0;
 let residual = '';
 for (const span of [...spans].sort((left,right) => left.start-right.start)) {
   if (span.end <= cursor) continue;
   residual += text.slice(cursor,Math.max(cursor,span.start)) + (span.join==='space' ? ' ' : ' , ');
   cursor = span.end;
 }
 return residual + text.slice(cursor);
}

const nameKey = (name: string) => name.normalize('NFC').toLowerCase().trim().replace(/\s+/gu,' ');
function sameOwner(first: string, second: string) {
 const a = nameKey(first), b = nameKey(second);
 return a === b || a.startsWith(b+' ') || b.startsWith(a+' ');
}

function nameBeforeCue(text: string, {isProduct, hasProductIdentity}: ConversationalContext, cleanName: (text: string) => string, ...knownNames: (string|undefined)[]) {
 const boundary = Array.from(text.matchAll(customerClauseBoundary)).at(-1);
 const clauseStart = boundary ? boundary.index! + boundary[0].length : 0;
 const clause = text.slice(clauseStart);
 const introductionEnd = findConversationalSpans(clause,isProduct).reduce((end,span) => span.join==='clause' ? Math.max(end,span.end) : end,0);
 const referent = Array.from(clause.matchAll(billReferent)).at(-1);
 const referentEnd = referent ? referent.index!+referent[0].length : 0;
 const offset = clauseStart + Math.max(introductionEnd,referentEnd);
 const candidate = text.slice(offset);
 const words = Array.from(candidate.matchAll(/\S+/gu));
 const validName = (name: string) => bareName.test(name) && !badName.test(name) && !possessiveAtEnd.test(name) &&
   !standalonePossessor.test(name) && !isProduct(name);
 const startAt = (start: number) => referent && referentEnd >= introductionEnd && !candidate.slice(0,start).trim()
   ? clauseStart+referent.index! : offset+start;
 for (const knownName of knownNames) {
   if(!knownName)continue;
   const first = words.at(-Array.from(knownName.matchAll(namePart)).length);
   if (first) {
     const stated = candidate.slice(first.index!).trim();
     if (validName(stated) && nameKey(stated) === nameKey(knownName)) return {start:startAt(first.index!),name:stated};
   }
 }
 for (let i = words.length-1; i > 0 && words.length-i <= 4; i--) {
   const start = words[i].index!;
   const name = cleanName(candidate.slice(start));
   if (!validName(name)) continue;
   const spokenOrder = candidate.slice(0,start);
   const order = removeSpans(spokenOrder,findConversationalSpans(spokenOrder,isProduct)).trim();
   const item = parseVoiceItems(order).at(-1);
   if (!item) continue;
   // A trailing, measured quantity also establishes the end of an unknown item.
   const endsInUnit = retailUnit.test(order.split(/\s+/u).at(-1)?.replace(/^[\d.]+/u,'') ?? '');
   const measuredItem = item.hasExplicitQty && endsInUnit;
   const knownItem = isProduct(item.name) || ((item.hasExplicitQty || words.length-i >= 2) && hasProductIdentity?.(item.name));
   if (measuredItem || knownItem) {
     return {start:startAt(start),name};
   }
 }
 const name = cleanName(candidate);
 return validName(name) ? {start:startAt(0),name} : undefined;
}

function retailStartInAddress(value: string, conversation: ConversationalContext) {
 // Cut a run-on address only where its suffix starts with a catalogue item and a measured quantity.
 for (const token of value.matchAll(/\s+\S+/gu)) {
   const index = token.index! + token[0].search(/\S/u);
   const item = parseVoiceItems(value.slice(index))[0];
   if (item?.hasExplicitQty && item.rawText.split(/\s+/u).some((part:string)=>retailUnit.test(part.replace(/^[\d.]+/u,''))) &&
       (conversation.isProduct(item.name) || conversation.hasProductIdentity?.(item.name))) return index;
 }
 return value.length;
}

export function partitionTranscript(original:string, conversation?:ConversationalContext):Partition{
 const customer:CustomerFields={},spans:Span[]=[];
 const fields: Record<'phone'|'address', {value:string; owner?:string}[]> = {phone:[],address:[]};
 const mentionedOwners = new Set<string>();
 let conflictingNames = false;
 let customerUnclear = false;
 let phoneUnclear=false;
 let phoneFragment:string|undefined;
 let phoneFragmentOwner:string|undefined;
 if(conversation?.previousPhone || conversation?.expectCustomerPhone){
   const value=original.trim().replace(phoneTailAtEnd,'').replace(/[।,.!?]+$/u,'');
   const continuation=normalizePhoneDigits(value);
   const complete=continuation && normalizeMobile(continuation);
   if(continuation && (complete || conversation.previousPhone) && !conversation.isProduct(value)){
     const previous=conversation.previousPhone;
     const progress=(previous && previous!=='pending' ? previous : '')+continuation;
     const combined=complete||normalizeMobile(progress);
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
   if(!value)return;
   if(!conversation && customer[key] && customer[key]!==value)return;
   if(!add(match.index!,match.index!+match[0].length,kind,value))return;
   if(conversation && key==='address')fields.address.push({value});
   else if(conversation && key==='name' && customer.name && !sameOwner(customer.name,value))conflictingNames=true;
   else customer[key]=value;
 };
 const cleanName=(s:string)=>s.replace(new RegExp('^(?:(?:'+prefix+'|बिल|bill)\\s+)+','iu'),'').trim();
 const ownerAt = (cueStart:number) => {
   if(!conversation)return;
   const before = original.slice(0,cueStart);
   const possessive = before.match(possessiveAtEnd);
   if(!possessive)return;
   const limit = possessive.index!;
   const start = spans.reduce((end,span)=>span.end<=limit ? Math.max(end,span.end) : end,0);
   const owner = nameBeforeCue(before.slice(start,limit),conversation,cleanName,customer.name ?? conversation.customerName,...mentionedOwners);
   if(owner)return {start:start+owner.start,name:owner.name};
 };
 if(!conversation)for(const m of original.matchAll(new RegExp('(?:^|[,;]\\s*|'+edge+join+'\\s+)(?:(?:'+prefix+')[\\s,]+){0,8}('+NAME+')\\s+'+marker+'\\s+'+command+end,'giu'))){
   const name=cleanName(m[1]);if(name&&!badName.test(name))set('name',name,m,'customer-name');
 }
 const stripNameVerb=(value:string, billFirst=false) => {
   if(!conversation)return value;
   const name=value.replace(billFirst ? /^(?:(?:दो|दीजिएगा|दीजियेगा|दीजिए|दीजिये|देना|do|dijiyega|dijiye|dena)(?:\s+|$))?(?:(?:है|हैं|hai|hain|is)(?:\s+|$))?/iu
     : /^(?:है|हैं|hai|hain|is)(?:\s+|$)/iu,'').trim();
   // A request such as "नाम दे दो" contains no declared customer name.
   return conversation.isProduct(name) || findConversationalSpans(name,()=>false).some(span=>span.start===0&&span.end===name.length)?'':name;
 };
 // Explicit Hindi billing cue can precede the customer name.
 const nextCustomerField = conversation ? '|\\s+(?:'+nextPhoneField+'|(?:पता|address|एड्रेस)'+end+')' : '';
 const billFirst=new RegExp(edge+'(?:बिल|bill)\\s+(?:(?:बना(?:ओ|ना)?|bana(?:o)?)\\s+)?('+NAME+')(?:\\s+'+marker+'(?:\\s+'+command+')?|(?=\\s*(?:[।.!?,;]|$)|\\s+'+join+end+nextCustomerField+'))','giu');
 for(const m of original.matchAll(billFirst)){
   const name=stripNameVerb(cleanName(m[1]),true);
   if(name&&!badName.test(name)&&(/^(?:बिल|bill)\s+(?:बना|bana)/iu.test(m[0])||new RegExp(marker,'iu').test(m[0])))set('name',name,m,'customer-name');
 }
 if(conversation)for(const m of original.matchAll(new RegExp(edge+marker+end+'(?:\\s+'+command+end+')?','giu'))){
   if(spans.some(span=>span.start<=m.index! && span.end>m.index!))continue;
   const named = nameBeforeCue(original.slice(0,m.index),conversation,cleanName,customer.name ?? conversation.customerName);
   const stop = m.index! + m[0].length;
   if(named && conversation.isProduct(original.slice(named.start,stop).trim()))continue;
   if(named && add(named.start,stop,'customer-name',named.name)){
     if(customer.name && !sameOwner(customer.name,named.name))conflictingNames=true;
     else if(!customer.name || named.name.length>customer.name.length)customer.name=named.name;
   } else if(new RegExp('\\s'+command+end,'iu').test(m[0])) add(m.index!,stop,'billing-instruction');
 }
 const fieldTail = '(?:'+writeFieldVerb+'|hai|hain|is|है|हैं)'+end;
 const boundary='(?=\\s+(?:'+nextClause+end+'|'+fieldTail+'|'+addressLabel+end+'|'+nextPhoneField+')|[,;.!?।]|$)';
 const declaredName = '(?:'+nameLabel+'|(?:prepare|make|create)\\s+(?:(?:the|a)\\s+)?bill\\s+for|bill\\s+for)';
 for(const m of original.matchAll(new RegExp(edge+declaredName+end+'\\s*:?\\s*(?:(?:'+writeFieldIntro+'|is|है|हैं|hai|hain)\\s+)?('+NAME+')'+boundary+'(?:\\s+'+fieldTail+')?','giu'))){
   const name=stripNameVerb(cleanName(m[1]));
   if(name&&!badName.test(name)&&!invalidFieldValue.test(name)&&!nameMarkerTail.test(name)&&!possessiveAtEnd.test(name))set('name',name,m,'customer-name');
 }
 // Earlier named address cues can establish a boundary for a later phone cue, even when ASR drops punctuation.
 if(conversation)for(const match of original.matchAll(new RegExp(edge+addressLabel+end,'giu'))){
   const owner = ownerAt(match.index!);
   if(owner)mentionedOwners.add(owner.name);
 }
 for (const match of original.matchAll(phoneCue(conversation ? phoneOwner : phoneOwner+'|'+word+'+\\s+(?:ka|का)'))) {
   const owner = ownerAt(match.index!);
   const start = owner?.start ?? match.index!;
   let cursor = match.index! + match[0].length;
   const tokens: string[] = [];
   for (let i = 0; i < 20; i++) {
     const token = original.slice(cursor).match(nextPhoneToken);
     if (!token) break;
     const after = original.slice(cursor + token[0].length);
     if (retailUnit.test(after)) break;
     // A completed phone can be followed by a unitless count and a catalogue item.
     if (conversation && normalizeMobile(tokens.join(' ')) &&
         conversation.isProduct(after.split(productClauseBreak)[0].trim())) break;
     tokens.push(token[1]);
     cursor += token[0].length;
   }
   const number = normalizeMobile(tokens.join(' '));
   const afterNumber = original.slice(cursor);
   const explicit = Boolean(owner || match[3]) || explicitPhoneCue.test(match[1] ?? '') || explicitPhoneCue.test(match[2]);
   if (!number && (!conversation || !explicit || (!tokens.length && !phoneClauseEnd.test(afterNumber)))) continue;
   if (conversation?.isProduct(original.slice(start).split(productClauseBreak)[0].trim())) continue;
   if (!conversation && number && customer.phone && customer.phone !== number) continue;
   const tail = afterNumber.match(phoneTail)?.[0].length ?? 0;
   if (!add(start,cursor+tail,'mobile',number)) continue;
   if (number && conversation) fields.phone.push({value:number,owner:owner?.name});
   else if (number) customer.phone = number;
   else {
     phoneUnclear = true;
     phoneFragmentOwner = owner?.name;
     const partial = normalizePhoneDigits(tokens.join(' '));
     phoneFragment = !tokens.length ? 'pending' : partial && partial.length < 10 ? partial : undefined;
   }
 }
 // A declared address can contain numerals, but not a product/unit instruction.
 const addressPattern=new RegExp(edge+'(?:'+phoneOwner+'\\s+)?'+addressLabel+end+'\\s*(?:[:：]\\s*)?(?:(?:'+writeFieldIntro+'|is|hai|है|as)\\s+)?([\\p{L}\\p{M}\\d०-९][\\p{L}\\p{M}\\d०-९ ./#-]{1,119}?)(?=\\s+(?:'+nextClause+end+'|'+fieldTail+'|'+nextPhoneField+'|'+nameLabel+end+')|[,;!?।]|$)(?:\\s+'+fieldTail+')?','giu');
 const addressBad=new RegExp(edge+'(?:kilo|kg|packet|packets|pcs|litre|grams?|add|remove|discount|cash|laga|daal|dena|किलो|पैकेट|लीटर|ग्राम|डाल|लगा|रुपये|powder|पाउडर|soap|साबुन|biscuit|बिस्कुट)'+end,'iu');
 for(const m of original.matchAll(addressPattern)){
   const cueStart = m.index!;
   const endAt = cueStart+m[0].length;
   const valueStart = cueStart+m[0].lastIndexOf(m[1]);
   let fieldEnd = conversation ? spans.reduce((earliest,span)=>span.start>=valueStart ? Math.min(earliest,span.start) : earliest,endAt) : endAt;
   let value = original.slice(valueStart,Math.min(fieldEnd,valueStart+m[1].length)).trim();
   if(conversation && addressBad.test(value)){
     const retailStart = retailStartInAddress(value,conversation);
     if(retailStart<value.length){fieldEnd=valueStart+retailStart;value=value.slice(0,retailStart).trimEnd();}
   }
   if(!value || addressBad.test(value) || invalidFieldValue.test(value) || possessiveAtEnd.test(value) ||
      (value.split(/\s+/).length<2 && !/\b(?:is|hai)\b|है|पता|एड्रेस|अड्रेस|ऐड्रेस/u.test(m[0]))) continue;
   if(!conversation){set('address',value,m,'address');continue;}
   const owner = ownerAt(cueStart);
   if(!conversation.isProduct(original.slice(owner?.start ?? cueStart,fieldEnd).trim()) &&
      add(owner?.start ?? cueStart,fieldEnd,'address',value)) fields.address.push({value,owner:owner?.name});
 }
 // An explicit suffix order can put the locality before the cue.
 const suffixAddress=new RegExp('(?:^|[,;]\\s*|'+edge+join+'\\s+)('+NAME+')\\s+(?:ka\\s+address\\s+laga\\s+(?:do|dena)|का\\s+पता\\s+(?:लगा\\s+दो|लिखो))'+end,'giu');
 for(const m of original.matchAll(suffixAddress))if(!addressBad.test(m[1])&&!badName.test(m[1]))set('address',m[1].trim(),m,'address');
 const residency = new RegExp(edge+'(?:वो|वह|woh|vo)\\s+('+NAME+')\\s+(?:में\\s+रहत[ाीे]\\s+(?:है|हैं)|me(?:in)?\\s+reht[ai]\\s+hai)'+end,'giu');
 for(const m of original.matchAll(residency))if(!addressBad.test(m[1])&&!badName.test(m[1]))set('address',m[1].trim(),m,'address');
 if(conversation){
   const owners = [...fields.phone,...fields.address,{owner:phoneFragmentOwner}].flatMap(claim=>claim.owner ? [claim.owner] : []);
   const draftName = conversation.customerName;
   const validDraft = draftName && !possessiveAtEnd.test(draftName) ? draftName : undefined;
   const known = customer.name || validDraft;
   const matchingOwners = known ? owners.filter(owner=>sameOwner(known,owner)) : owners;
   const inferred = matchingOwners.reduce<string|undefined>((longest,name)=>!longest || name.length>longest.length ? name : longest,undefined);
   const target = known ?? inferred;
   const disagree = target && owners.some(owner=>!sameOwner(target,owner));
   const ambiguous = inferred && matchingOwners.some(owner=>!sameOwner(inferred,owner));
   const differentDraft = owners.length>0 && validDraft && customer.name && !sameOwner(validDraft,customer.name);
   customerUnclear = Boolean(conflictingNames || disagree || ambiguous || differentDraft);
   if(conflictingNames || ambiguous || differentDraft){
     delete customer.name;
   }else if(known || !disagree){
     if(!known && inferred && fields.phone.some(c=>c.owner) && fields.address.some(c=>c.owner))customer.name=inferred;
     for(const key of ['phone','address'] as const){
       const values = new Set(fields[key].filter(claim=>!claim.owner || !target || sameOwner(target,claim.owner)).map(claim=>claim.value));
       if(values.size===1)customer[key]=values.values().next().value;
       else if(values.size>1)customerUnclear=true;
     }
   }
 }
 for(const span of spans)if(span.kind==='address'&&span.value)span.completeness=/\p{N}|\b(?:house|flat|street|road|lane|sector|block)\b|मकान|गली|मार्ग|रोड|सेक्टर/iu.test(span.value)?'address':'locality';
 // Remove clear additive instruction suffixes only after a named, explicitly
 // quantified product. Negations and dal/daal identities remain untouched.
 const qtyProduct=/(?:\d|\b(?:one|two|three|four|five|ek|do|teen|char|paanch)\b|[०-९]|एक|दो|तीन|चार|पाँच)\s*(?:kg|kilo|kilogram|g|gram|litre|liter|l|packet|pack|piece|pc|किलो|ग्राम|लीटर|पैकेट|पीस)\s+[\p{L}\p{M}]/iu;
 const instructionSuffix=new RegExp(edge+'(?:(?:bhi|भी)\\s+)?(?:(?:laga|daal|dal)\\s+(?:dijiyega|dijiye|dena|do)|add\\s+it|(?:लगा|डाल)\\s+(?:दीजिएगा|दीजियेगा|दीजिए|दीजिये|देना|दो))(?=\\s*(?:[,;.!?।]|$)|\\s+'+nextClause+end+')','giu');
 for(const m of original.matchAll(instructionSuffix)){
   const before=original.slice(0,m.index).split(/[,;]|(?<![\p{L}\p{M}])(?:aur|and|plus|और)(?![\p{L}\p{M}])/iu).at(-1)||'';
   if(/(?:\b(?:mat|not|nahi|nahin)\b|मत|नहीं)/iu.test(before))continue;
   // 'toor daal do' can be a product + count, not 'put it'.
   if(/(?:daal|dal|डाल)/iu.test(m[0])&&/(?:\b(?:toor|tur|arhar|moong|masoor|urad|chana)\b|तूर|अरहर|मूंग|मसूर|उड़द|चना)\s*$/iu.test(before))continue;
   if(!qtyProduct.test(before)){
     if(!conversation)continue;
     const item = parseVoiceItems(before).at(-1);
     if(!item || (!item.hasExplicitQty && !conversation.isProduct(item.name)))continue;
   }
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
 let residual = removeSpans(original,spans);
 if(conversation) residual=residual.replace(/\s+/gu,' ').trim();
 const withoutConnectors=residual.replace(new RegExp(edge+join+end,'giu'),' ').trim();
 const uncertainty = {...(phoneUnclear&&{phoneUnclear,phoneFragment}),...(customerUnclear&&{customerUnclear})};
 if(fillerWhole.test(withoutConnectors)||(!withoutConnectors.replace(/[\s,;.?!।]/g,'')&&spans.length>0)){
   if(!spans.length&&fillerWhole.test(original))add(0,original.length,'filler');
   return {original,productText:'',customer,spans:spans.sort((a,b)=>a.start-b.start),...uncertainty};
 }
 if(!spans.length)return {original,productText:original,customer,spans};
 // Cleanup only leading conversational fillers at a clause boundary.
 // Do not touch product quantities, negations or suffixes.
 let productText=residual.replace(new RegExp('(^|[,;]\\s*)('+prefix+'(?:[\\s,]+(?:'+prefix+'))*)[\\s,]+','giu'),'$1').trim();
 const connectors = conversation ? nextClause : join;
 productText=productText.replace(new RegExp('^(?:[\\s,;]+|'+connectors+end+'\\s*)+','iu'),'').replace(new RegExp('(?:[\\s,;]+|'+edge+connectors+')+$','iu'),'').trim();
 const connector = new RegExp('^(?:'+connectors+')'+end+'\\s*|\\s+'+edge+connectors+'$','giu');
 productText=productText.split(/[,;।]+/u).map(piece=>piece.trim().replace(connector,'').trim())
   .filter(piece=>/[\p{L}\p{M}\p{N}]/u.test(piece)).join(', ');
 return {original,productText,customer,spans:spans.sort((a,b)=>a.start-b.start),...uncertainty};
}

/** Web Speech's separate final results can contain repeated digits that the product overlap merge removes. */
export function phoneFromFinalSegments(parsed: Partition, finalSegments: readonly string[], conversation: ConversationalContext) {
 if (parsed.customer.phone || parsed.customerUnclear || !parsed.phoneUnclear || finalSegments.length < 2) return parsed.customer.phone;
 return partitionTranscript(finalSegments.join(' '), conversation).customer.phone;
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
