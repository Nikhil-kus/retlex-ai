const wordEdge = '(?<![\\p{L}\\p{M}\\p{N}])';
const wordEnd = '(?![\\p{L}\\p{M}\\p{N}])';
const clauseBreak = /[,;।!?]/u;
const orderBoundary = new RegExp('[,;।!?]|'+wordEdge+'(?:और|तथा|फिर|aur|and|plus|phir|then)'+wordEnd,'iu');
const leadIn = /^(?:(?:और|and|हाँ|हां|जी|भैया|भाई|अब|अभी|ok|okay|haan|ji|bhaiya|ab|achha|अच्छा|अरे)\s*)*$/iu;
const negation = /(?<![\p{L}\p{M}])(?:मत|नहीं|नही|न|mat|nahi|nahin|not|no)(?![\p{L}\p{M}])/iu;
export const makeBill = '(?:बना\\s*(?:दीजिएगा|दीजियेगा|दीजिए|दीजिये|देना|दो)|बनाओ|बनाना(?:\\s+(?:है|हैं))?|bana\\s*(?:dijiyega|dijiye|dijie|dena|do)|banao|banana(?:\\s+(?:hai|hain))?)';
export const billNoun = '(?:(?:पूरा|पूरी|एक|नया|pura|poora|ek|naya|a|full)\\s+){0,3}(?:बिल|bill)';
const billRequest = new RegExp(wordEdge+
  '(?:(?:नाम\\s+(?:पर|से|पे)|naam\\s+(?:par|se|pe))\\s+)?'+
  '(?:(?:आज|मेरा|इनका|उसका|इसका|aaj|mera|inka|uska|iska)\\s+){0,2}'+billNoun+'\\s+'+makeBill+wordEnd,'giu');
const politeLeadIn = new RegExp(wordEdge+
  '(?:एक\\s+काम\\s+(?:कीजिए|कीजिये|करिए|करो|करना|कर\\s+दीजिए)|ऐसा\\s+(?:कीजिए|कीजिये|करिए)|ek\\s+kaam\\s+(?:kijiye|karo))'+wordEnd,'giu');
const announcements = new RegExp(wordEdge +
  '(?:(?:ऑर्डर|आर्डर|order)\\s+)?(?:(?:अब|अभी|ab|abhi)\\s+)?(?:मैं|main|mai)\\s+' +
  '(?:(?:अब|अभी|ऑर्डर|आर्डर|order|आपको|aapko|ab)\\s+){0,3}' +
  '(?:बोलने|बताने|bolne|batane)\\s+(?:जा\\s+रह[ाीे]|ja\\s+rah[ai])' +
  '(?:\\s+(?:हूँ|हूं|हुं|है|हैं|hoon|hun|hu|hai))?' + wordEnd, 'giu');
const listenRequest = new RegExp(wordEdge +
  '(?:मेरी\\s+बात\\s+(?:(?:ध्यान\\s+से|तो|ज़रा|जरा)\\s+)?(?:सुनो|सुनिए|सुनिये)|meri\\s+baat\\s+(?:suno|suniye))'+wordEnd,'giu');
const requestWords = new RegExp(wordEdge +
  '(?:(?:भी|bhi|also)\\s+)?(मुझे|mujhe|मुझको|mujhko|हमको|humko|हमें|humein|मेरे\\s+लिए|mere\\s+liye|' +
  'चाहिए|चाहिये|chahiye|chahie|please|कृपया|(?:बिल|bill)\\s+(?:में|mein|me)|दे\\s+(?:दीजिएगा|दीजियेगा|दीजिए|दीजिये|दो)|de\\s+(?:dijiyega|dijiye|dijie|do)|give\\s+me|' +
  'जोड़\\s+(?:दीजिएगा|दीजियेगा|दीजिए|दीजिये|देना|दो)|jod\\s+(?:dijiyega|dijiye|dena|do))' + wordEnd, 'giu');
const incompleteCustomerCue = new RegExp(wordEdge +
  '(?:(?:ग्राहक|कस्टमर)\\s+का|customer\\s+ka)\\s*(?=$|[,;।!?])', 'giu');
const leadingQuantity = '(?:[0-9०-९]+(?:\\.[0-9०-९]+)?|(?:आधा|आधी|पाव|सवा|डेढ़|ढाई|एक|दो|तीन|चार|पाँच|पांच|छह|सात|आठ|नौ|दस|ek|do|teen|char|paanch|panch|aadha|dedh|dhai|one|two|three|four|five|half)'+wordEnd+')';
const hesitation = '(?:मतलब|यानी|तो फिर|तो|ना|न|हाँ|हां|जी|भैया|अच्छा|ज़रा|जरा|matlab|yaani|toh|na|haan|ji|bhaiya|achha|uh|um)'+wordEnd+'[\\s,]+';
const quantityBridge = new RegExp(wordEdge +
  '(?:(चाहिए|चाहिये|chahiye|chahie)[\\s,]+)?(?:'+hesitation+'){1,3}(?='+leadingQuantity+')','giu');

type ConversationSpan = { start: number; end: number; join: 'space' | 'clause' };

/** Suppress explicit conversational phrases while leaving unclassified retail speech for review. */
export function findConversationalSpans(
  text: string,
  isProduct: (phrase: string) => boolean,
): ConversationSpan[] {
  const spans: ConversationSpan[] = [];
  for (const match of [...text.matchAll(announcements), ...text.matchAll(listenRequest), ...text.matchAll(politeLeadIn),
    ...text.matchAll(billRequest), ...text.matchAll(incompleteCustomerCue)]) {
    const start = match.index!;
    const end = start + match[0].length;
    const before = text.slice(0, start).split(clauseBreak).at(-1) ?? '';
    const after = text.slice(end).split(clauseBreak)[0];
    if (!protectedPhrase(match[0], before, after, isProduct)) {
      const includeLeadIn = leadIn.test(before.trim());
      spans.push({start: includeLeadIn ? start - before.length : start, end, join:'clause'});
    }
  }
  for (const match of text.matchAll(quantityBridge)) {
    const start = match.index!;
    const end = start + match[0].length;
    const before = text.slice(0, start).trimEnd().replace(/[,\s]+$/u,'').split(orderBoundary).at(-1) ?? '';
    const after = text.slice(end).split(orderBoundary)[0];
    // Unpaired 'न' before a quantity may be an exclusion or a correction.
    if (!match[1] && /^(?:न|ना|na)\s/iu.test(match[0])) continue;
    const precedingWords = before.trim().split(/\s+/u).slice(-6);
    const hasProduct = precedingWords.some((_, index) => isProduct(precedingWords.slice(index).join(' ')));
    const spokenRequest = Boolean(match[1] && /[\p{L}\p{M}]/u.test(before));
    if ((!hasProduct && !spokenRequest) || negation.test(before) || negation.test(after) ||
        protectedPhrase(match[0].trim(), before, after, isProduct)) continue;
    spans.push({start,end,join:'space'});
  }
  for (const match of text.matchAll(requestWords)) {
    const start = match.index!;
    const end = start + match[0].length;
    const before = text.slice(0, start).split(clauseBreak).at(-1) ?? '';
    const after = text.slice(end).split(clauseBreak)[0];
    // Preserve exclusions and corrections for the existing review flow.
    const beforeOrder = before.split(orderBoundary).at(-1) ?? '';
    const afterOrder = after.split(orderBoundary)[0];
    if (negation.test(beforeOrder) || negation.test(afterOrder) || protectedPhrase(match[0], before, after, isProduct)) continue;
    if (match[1] !== match[0] && protectedPhrase(match[1], '', after, isProduct)) continue;
    spans.push({start,end,join:'space'});
  }
  return spans;
}

function protectedPhrase(
  phrase: string, before: string, after: string, isProduct: (phrase: string) => boolean,
) {
  const left = before.trim().split(/\s+/u).filter(Boolean).slice(-3);
  const right = after.trim().split(/\s+/u).filter(Boolean).slice(0,3);
  for (let i = 0; i <= left.length; i++) {
    for (let j = 0; j <= right.length; j++) {
      if (isProduct([...left.slice(left.length-i), phrase, ...right.slice(0,j)].join(' '))) return true;
    }
  }
  return false;
}
