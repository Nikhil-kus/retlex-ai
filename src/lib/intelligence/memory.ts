import { normalizeVoiceName } from '../voice-product-matcher';

export type Provider = 'browser' | 'vosk' | 'gnani' | 'android';
export type Scope = { shopId: string; userId: string };
export const scopeKey = (scope: Scope) => JSON.stringify([scope.shopId, scope.userId]);
export type Flags = { enabled: boolean; shadow: boolean; learning: boolean; correction: boolean; nlu: boolean; assistance: boolean; automatic: boolean; contextual:boolean; knowledge:boolean; customerExtraction:boolean; productCoordination:boolean };
export const defaults: Flags = { enabled: false, shadow: true, learning: true, correction: true, nlu: true, assistance: false, automatic: false, contextual:false, knowledge:true, customerExtraction:true, productCoordination:false };
export const flagKey = 'retlex-intelligence:v1:flags';

export function enableIntelligenceV2(flags: Flags, shadow = false): Flags {
  return {
    ...flags,
    enabled: true,
    shadow,
    assistance: !shadow,
    nlu: true,
    automatic: false,
    contextual: true,
    knowledge: true,
    customerExtraction: true,
    productCoordination: !shadow,
  };
}
export function readFlags(storage: Pick<Storage,'getItem'>): Flags {
  try {
    const raw = JSON.parse(storage.getItem(flagKey) || '{}');
    return Object.fromEntries(Object.entries(defaults).map(([key, value]) =>
      [key, key === 'automatic' ? false : typeof raw?.[key] === 'boolean' ? raw[key] : value])) as Flags;
  } catch { return { ...defaults }; }
}

export type Evidence = { eventId: string; scope: string; provider: Provider; word: string; productId: string; method: 'selection' | 'selection-correction' | 'hold' | 'fallback'; corrected?: string; candidateIds: string[]; quantity?: number; unit?: string };
export type Preference = { provider: Provider; word: string; productId: string; count: number; correctedCount: number; last: number };
export type Memory = { version: 1; scope: string; preferences: Preference[]; receipts: string[] };
export const emptyMemory = (scope: string): Memory => ({ version: 1, scope, preferences: [], receipts: [] });
const TTL = 180 * 86400000;
const MAX = 1000;
const providers = new Set(['browser','vosk','gnani','android']);
// Learn only short product-context phrases. Never persist complete utterances or customer fields.
export function safeWord(text: unknown): string {
  if (typeof text !== 'string' || text.length > 80 || /\d|@|\b(?:name|number|mobile|phone|address|customer|bill|naam|pata|cash|udhaar|discount)\b|नाम|नंबर|मोबाइल|पता|ग्राहक|बिल/u.test(text.toLowerCase())) return '';
  const word = normalizeVoiceName(text);
  return word.length <= 64 && word.split(/\s+/).length <= 5 && /^[\p{L}\p{M} ]+$/u.test(word) ? word : '';
}
export function validateMemory(value: unknown, scope: string, now = Date.now()): Memory {
  const raw = value as Partial<Memory> | null;
  if (!raw || raw.version !== 1 || raw.scope !== scope || !Array.isArray(raw.preferences) || !Array.isArray(raw.receipts)) return emptyMemory(scope);
  const preferences = raw.preferences.filter(p => p && providers.has(p.provider) && safeWord(p.word) === p.word && p.word &&
    typeof p.productId === 'string' && p.productId.length <= 160 && Number.isInteger(p.count) && p.count > 0 && p.count <= 10000 &&
    Number.isInteger(p.correctedCount) && p.correctedCount >= 0 && p.correctedCount <= p.count &&
    Number.isFinite(p.last) && p.last <= now && now - p.last < TTL).sort((a,b) => b.last-a.last).slice(0,MAX);
  return { version: 1, scope, preferences, receipts: [...new Set(raw.receipts.filter(r => typeof r === 'string' && r.length <= 160))].slice(-MAX) };
}
export function learn(memory: Memory, receiptId: string, evidence: Evidence[], catalogue: Set<string>, now = Date.now()): Memory {
  const clean = validateMemory(memory,memory.scope,now);
  if (!receiptId || receiptId.length > 160 || clean.receipts.includes(receiptId)) return clean;
  const entries = new Map(clean.preferences.map(p => [JSON.stringify([p.provider,p.word,p.productId]),p]));
  const seen = new Set<string>();
  for (const e of evidence.slice(0,100)) {
    if (e.scope !== clean.scope || seen.has(e.eventId) || !catalogue.has(e.productId) || !providers.has(e.provider)) continue;
    const word = safeWord(e.word);
    if (!word) continue;
    seen.add(e.eventId);
    const key = JSON.stringify([e.provider,word,e.productId]);
    const old = entries.get(key);
    const count = Math.min(10000,(old?.count || 0)+1);
    entries.set(key,{provider:e.provider,word,productId:e.productId,count,correctedCount:Math.min(count,(old?.correctedCount || 0)+(e.method !== 'selection' ? 1 : 0)),last:now});
  }
  return validateMemory({version:1,scope:clean.scope,preferences:[...entries.values()],receipts:[...clean.receipts,receiptId]},clean.scope,now);
}
export function preferenceScores(memory: Memory, provider: Provider, text: string, correctedOnly = false, now = Date.now()) {
  const word = safeWord(text);
  const scores = new Map<string,number>();
  for (const p of memory.preferences) {
    if (!word || p.word !== word || p.provider !== provider || p.count < 2 || (correctedOnly && p.correctedCount < 2) || now-p.last >= TTL) continue;
    scores.set(p.productId, Math.log1p(correctedOnly ? p.correctedCount : p.count) * (0.5 + 0.5*Math.exp(-(now-p.last)/(30*86400000))));
  }
  return scores;
}
export function rankExisting<T extends {id:string;stockQuantity?:number}>(items:T[],scores:Map<string,number>,explicit:boolean):T[] {
  if(explicit || !scores.size) return items;
  return [...items].sort((a,b)=>(b.stockQuantity === 0 ? 0 : scores.get(b.id)||0)-(a.stockQuantity === 0 ? 0 : scores.get(a.id)||0));
}
// Symbols stay local even when card objects are spread; JSON serialization excludes them.
export const evidenceKey: unique symbol = Symbol('retlex.intelligence.evidence');
export type EvidenceCard = { productId?: string|null; quantity?:number; unit?:string; [evidenceKey]?: Evidence };
export function finalEvidence(cards: EvidenceCard[], scope: string): Evidence[] {
  return cards.flatMap(card => {
    const e = card[evidenceKey];
    return e && e.scope === scope && e.productId === card.productId && e.quantity === card.quantity && e.unit === card.unit ? [e] : [];
  });
}
