import { normalizeVoiceName, type VoiceMatch, type VoiceProduct } from '../../voice-product-matcher';
import type { ContextSpan } from './contextual-runtime';

export type KnowledgeEntry = { name: string; aliases: string[]; source: string; category: string; brand: string };
export type KnowledgeFile = { schema: 1; entries: KnowledgeEntry[] };
const key = (text: string) => normalizeVoiceName(text).trim();

/** Knowledge supplies terms only. Candidate IDs always come from the current catalogue. */
export function createProductKnowledge(file: KnowledgeFile) {
  if (file.schema !== 1 || !Array.isArray(file.entries) || file.entries.length > 30_000) throw new Error('Unsupported product knowledge');
  const terms = new Map<string, Set<string>>();
  for (const row of file.entries) {
    if (typeof row.name !== 'string' || !Array.isArray(row.aliases)) continue;
    for (const alias of [row.name, ...row.aliases]) {
      if (typeof alias !== 'string') continue;
      const normalized = key(alias);
      if (!normalized) continue;
      const names = terms.get(normalized) ?? new Set<string>();
      names.add(row.name);
      terms.set(normalized, names);
    }
  }
  return {
    names: (text: string) => Array.from(terms.get(key(text)) ?? []).slice(0, 8),
  };
}

export function createCatalogueLookup<T extends VoiceProduct>(catalogue: readonly T[]) {
  const names = new Map<string, T[]>();
  for (const entry of catalogue) {
    for (const alias of [entry.name, entry.localName, ...(entry.localAliases ?? [])]) {
      if (!alias) continue;
      const normalized = key(alias);
      const values = names.get(normalized) ?? [];
      if (!values.some(product => product.id === entry.id)) values.push(entry);
      names.set(normalized, values);
    }
  }
  return {
    exact: (text: string) => names.get(key(text)) ?? [],
  };
}

/** Boundary evidence for spoken quantities. Any product or variant selection still belongs to the billing matcher. */
export function hasCompleteProductIdentity(match: VoiceMatch<VoiceProduct> | undefined) {
  return match?.candidates.some(candidate => candidate.eligible && candidate.identityComplete &&
    candidate.missingTokens.length === 0 && candidate.coverage >= .9) ?? false;
}

export function adjacentSlots(spans: ContextSpan[], product: ContextSpan) {
  const index = spans.indexOf(product);
  const nearby: ContextSpan[] = [];
  for (const dir of [-1, 1]) {
    for (let i = index + dir; i >= 0 && i < spans.length; i += dir) {
      const span = spans[i];
      if (!['QUANTITY', 'UNIT', 'VARIANT'].includes(span.tag)) break;
      if (Math.min(Math.abs(span.end - product.start), Math.abs(span.start - product.end)) > 36) break;
      nearby.push(span);
    }
  }
  return nearby.sort((a, b) => a.start - b.start);
}

/** Recover exact multiword catalogue terms when the tagger predicts a wider span. */
export function discoverTerms(text: string, exact: (value: string) => boolean, blocked: readonly {start:number;end:number}[]) {
  const words = Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*/gu)).slice(0, 64);
  const spans: ContextSpan[] = [];
  for (let i = 0; i < words.length && spans.length < 12; i++) {
    const start = words[i].index!;
    for (let j = Math.min(words.length - 1, i + 6); j >= i; j--) {
      const end = words[j].index! + words[j][0].length;
      if (blocked.some(s=>start<s.end&&end>s.start)) continue;
      const value = text.slice(start, end);
      if (/[,;।]/u.test(value) || !exact(value)) continue;
      spans.push({start,end,text:value,tag:'PRODUCT',confidence:1});
      i=j;
      break;
    }
  }
  return spans;
}
