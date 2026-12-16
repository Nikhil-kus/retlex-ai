const wordEdge = '(?<![\\p{L}\\p{M}\\p{N}])';
const wordEnd = '(?![\\p{L}\\p{M}\\p{N}])';
const clauseBreak = /[,;।!?]/u;
const leadIn = /^(?:(?:और|and|हाँ|हां|जी|भैया|भाई|अब|अभी|ok|okay|haan|ji|bhaiya|ab|achha|अच्छा)\s*)*$/iu;
const negation = /(?<![\p{L}\p{M}])(?:मत|नहीं|नही|न|mat|nahi|nahin|not|no)(?![\p{L}\p{M}])/iu;
const announcements = new RegExp(wordEdge +
  '(?:(?:ऑर्डर|आर्डर|order)\\s+)?(?:(?:अब|अभी|ab|abhi)\\s+)?(?:मैं|main|mai)\\s+' +
  '(?:(?:अब|अभी|ऑर्डर|आर्डर|order|आपको|aapko|ab)\\s+){0,3}' +
  '(?:बोलने|बताने|bolne|batane)\\s+(?:जा\\s+रह[ाीे]|ja\\s+rah[ai])' +
  '(?:\\s+(?:हूँ|हूं|हुं|है|हैं|hoon|hun|hu|hai))?' + wordEnd, 'giu');
const listenRequest = new RegExp(wordEdge +
  '(?:मेरी\\s+बात\\s+(?:(?:ध्यान\\s+से|तो|ज़रा|जरा)\\s+)?(?:सुनो|सुनिए|सुनिये)|meri\\s+baat\\s+(?:suno|suniye))'+wordEnd,'giu');
const requestWords = new RegExp(wordEdge +
  '(?:मुझे|mujhe|मेरे\\s+लिए|mere\\s+liye|दे\\s+(?:दो|दीजिए|दीजिये)|de\\s+(?:do|dijiye|dijie)|give\\s+me)' +
  wordEnd, 'giu');

type ConversationSpan = { start: number; end: number; join: 'space' | 'clause' };

/** Suppress explicit conversational phrases while leaving unclassified retail speech for review. */
export function findConversationalSpans(
  text: string,
  isProduct: (phrase: string) => boolean,
): ConversationSpan[] {
  const spans: ConversationSpan[] = [];
  for (const match of [...text.matchAll(announcements),...text.matchAll(listenRequest)]) {
    const start = match.index!;
    const end = start + match[0].length;
    const before = text.slice(0, start).split(clauseBreak).at(-1) ?? '';
    const after = text.slice(end).split(clauseBreak)[0];
    if (!protectedPhrase(match[0], before, after, isProduct)) {
      const includeLeadIn = leadIn.test(before.trim());
      spans.push({start: includeLeadIn ? start - before.length : start, end, join:'clause'});
    }
  }
  for (const match of text.matchAll(requestWords)) {
    const start = match.index!;
    const end = start + match[0].length;
    const before = text.slice(0, start).split(clauseBreak).at(-1) ?? '';
    const after = text.slice(end).split(clauseBreak)[0];
    // Preserve exclusions and corrections for the existing review flow.
    if (negation.test(before) || negation.test(after) || protectedPhrase(match[0], before, after, isProduct)) continue;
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
