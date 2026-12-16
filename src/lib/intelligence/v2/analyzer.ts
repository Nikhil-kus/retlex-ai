import { createVoiceProductMatcher } from '../../voice-product-matcher';
import { parseVoiceItems } from '../../voice-parser';
import { partitionTranscript, normalizeMobile, type CustomerFields } from '../coordinator';
import { preferenceScores, type Memory } from '../memory';
import type { CatalogueProduct } from '../nlu';
import { createContextualRuntime, type ContextPrediction, type ModelFile } from './contextual-runtime';
import { adjacentSlots, createCatalogueLookup, createProductKnowledge, discoverTerms, hasCompleteProductIdentity, type KnowledgeFile } from './product-knowledge';
import type { TranscriptEvent } from './transcript';
import { classifyReviewCandidates, type CandidateTarget, type CandidateDecision } from './candidate-disposition';

export type ContextualProduct = {
  text: string;
  quantity?: number;
  unit?: string;
  variant?: string;
  confidence: number;
  explicit: boolean;
  knowledge: string[];
  candidates: { id: string; name: string; evidence: 'catalogue'|'knowledge'|'learned'|'matcher' }[];
};
export type ContextualAnalysis = ContextPrediction & {
  totalMs: number;
  customer: CustomerFields;
  products: ContextualProduct[];
  status?: string;
  candidateDecisions?:CandidateDecision[];
  candidateAnalysisMs?:number;
};

type Runtime = ReturnType<typeof createContextualRuntime>;
type Knowledge = ReturnType<typeof createProductKnowledge>;
let runtime: Promise<Runtime> | undefined;
let productKnowledge: Promise<Knowledge> | undefined;

function loadRuntime() {
  runtime ??= fetch('/intelligence-v2/model.json').then(async res => {
    if (!res.ok) throw new Error('Model unavailable');
    return createContextualRuntime(await res.json() as ModelFile);
  }).catch(error => { runtime = undefined; throw error; });
  return runtime;
}

function loadKnowledge() {
  productKnowledge ??= fetch('/intelligence-v2/knowledge.json').then(async res => {
    if (!res.ok) throw new Error('Knowledge unavailable');
    return createProductKnowledge(await res.json() as KnowledgeFile);
  }).catch(error => { productKnowledge = undefined; throw error; });
  return productKnowledge;
}

export function createContextualAnalyzer(catalogue: CatalogueProduct[]) {
  const index = createCatalogueLookup(catalogue);
  const byId = new Map(catalogue.map(product => [product.id, product]));
  let matcher: ReturnType<typeof createVoiceProductMatcher<CatalogueProduct>> | undefined;
  return async (event: TranscriptEvent, memory: Memory, knowledgeEnabled: boolean, correctionEnabled: boolean, targets:readonly CandidateTarget[]=[]): Promise<ContextualAnalysis> => {
    const start = performance.now();
    const [predict, knowledge] = await Promise.all([
      loadRuntime(),
      knowledgeEnabled ? loadKnowledge().catch(() => undefined) : undefined,
    ]);
    const inference = predict(event.text);
    const partition = partitionTranscript(event.text, {
      isProduct: phrase => index.exact(phrase).length > 0,
      hasProductIdentity: phrase => {
        matcher ??= createVoiceProductMatcher(catalogue);
        return hasCompleteProductIdentity(matcher.match({name:phrase}));
      },
    });
    const customer = {...partition.customer};
    const products: ContextualProduct[] = [];
    const hasOrderContext = inference.intents.some(i=>i.name==='order'&&i.confidence>=.75);
    const explicitNonProducts = [...partition.spans,...inference.spans.filter(s=>['NAME','ADDRESS','PHONE'].includes(s.tag)&&s.confidence>=.95)];
    const lexical = hasOrderContext ? discoverTerms(event.text, term=>Boolean(index.exact(term).length||knowledge?.names(term).length),explicitNonProducts) : [];
    const productSpans = [...lexical, ...inference.spans.filter(s=>s.tag==='PRODUCT'&&!lexical.some(exact=>s.start<exact.end&&s.end>exact.start))];
    const routingSpans = [...inference.spans.filter(s=>s.tag!=='PRODUCT'&&!lexical.some(exact=>s.start<exact.end&&s.end>exact.start)), ...productSpans].sort((a,b)=>a.start-b.start);
    for (const span of routingSpans.slice(0, 48)) {
      if (span.confidence < .65) continue;
      if (span.tag === 'PHONE' && !customer.phone && !partition.customerUnclear) {
        const before = event.text.slice(Math.max(0, span.start - 32), span.start);
        if (/(?:mobile|phone|number|मोबाइल|फोन|नंबर)\s*(?:number|नंबर)?\s*(?:is|hai|है|:)?\s*$/iu.test(before)) customer.phone = normalizeMobile(span.text);
      }
      if (span.tag !== 'PRODUCT' || partition.spans.some(s => span.start < s.end && span.end > s.start)) continue;
      const slots = adjacentSlots(routingSpans, span);
      const first = Math.min(span.start, ...slots.map(x => x.start));
      const last = Math.max(span.end, ...slots.map(x => x.end));
      const parsed = parseVoiceItems(event.text.slice(first, last))[0];
      const quantityMentioned = slots.some(x => x.tag === 'QUANTITY');
      const unitMentioned = slots.some(x => x.tag === 'UNIT');
      const variant = slots.find(x => x.tag === 'VARIANT')?.text;
      const explicit = Boolean(variant || parsed?.packSize || parsed?.requestedPrice !== undefined);
      const known = knowledge?.names(span.text) ?? [];
      const found = new Map<string, ContextualProduct['candidates'][number]>();
      const add = (product: CatalogueProduct, evidence: ContextualProduct['candidates'][number]['evidence']) => {
        if (product.stockQuantity !== 0 && !found.has(product.id)) found.set(product.id, {id: product.id, name: product.name, evidence});
      };
      for (const product of index.exact(span.text)) add(product, 'catalogue');
      for (const name of known) for (const product of index.exact(name)) add(product, 'knowledge');
      if (found.size < 1 || explicit) {
        matcher ??= createVoiceProductMatcher(catalogue);
        const matched = matcher.match({ ...parsed, name: known[0] ?? span.text });
        if(explicit)found.clear();
        for (const result of matched.candidates.filter(x => x.eligible && x.missingTokens.length === 0).slice(0, 5)) add(result.product, 'matcher');
      }
      const scores = explicit ? new Map<string, number>() : preferenceScores(memory, event.provider, span.text);
      if (correctionEnabled && !explicit && !found.size) {
        for (const id of preferenceScores(memory, event.provider, span.text, true).keys()) {
          const product = byId.get(id);
          if (product) add(product, 'learned');
        }
      }
      const candidates = [...found.values()].sort((a,b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0)).slice(0, 5);
      products.push({text:span.text, confidence:span.confidence, quantity:quantityMentioned?parsed?.quantity:undefined,
        unit:unitMentioned?parsed?.unit:undefined, variant, explicit, knowledge:known, candidates});
      if(products.length===12)break;
    }
    const candidateStart=performance.now();
    const decisions=await classifyReviewCandidates(event.text,targets,
      phrase=>index.exact(phrase).length>0||Boolean(knowledge?.names(phrase).length)).catch(()=>undefined);
    return {...inference,candidateDecisions:decisions,candidateAnalysisMs:performance.now()-candidateStart,totalMs: performance.now() - start, customer, products,
      status:knowledgeEnabled&&!knowledge?'Product knowledge unavailable':undefined};
  };
}
