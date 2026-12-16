import { createContextualRuntime, type ContextPrediction, type ModelFile } from './contextual-runtime';
import type { VoiceProduct } from '../../voice-product-matcher';

export type CandidateTarget = { id: string; revision: string; start: number; end: number };
export type CandidateDecision = CandidateTarget & {
  role: string;
  confidence: number;
  action: 'dismiss' | 'keep';
  reason: string;
};
type Card = {
  voiceId?: string;
  voiceRevision?: string;
  productId?: string | null;
  needsMatchReview?: boolean;
  spokenWord?: string;
  sourceRawText?: string;
  hasExplicitQty?: boolean;
  parsedUnit?: string;
  requestedPrice?: number;
  packSize?: unknown;
  saleForm?: string;
  matchCandidateDetails?: { eligible:boolean; missingTokens:string[]; coverage:number; score:number }[];
  suggestions?: { brandVariants?:VoiceProduct[]; sizeVariants?:VoiceProduct[] };
};
const tokens = (text:string) => [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
const normalized = (word:string) => word.normalize('NFC').toLowerCase();

function uniqueSpan(transcript:string, phrase:string) {
  const full=tokens(transcript);
  const target=tokens(phrase).map(w=>normalized(w[0]));
  if(!target.length||target.length>24)return;
  const matches=[];
  for(let i=0;i<=full.length-target.length;i++){
    if(target.every((token,j)=>normalized(full[i+j][0])===token)){
      const last=full[i+target.length-1];
      matches.push({start:full[i].index!,end:last.index!+last[0].length});
      if(matches.length>1)return;
    }
  }
  return matches[0];
}

function eligible(card:Card) {
  return !card.productId&&card.needsMatchReview&&card.voiceId&&card.voiceRevision&&
    card.requestedPrice===undefined&&!card.packSize&&!card.saleForm&&
    !(card.hasExplicitQty&&/^(kg|g|ml|l|ltr)$/u.test(card.parsedUnit??''))&&
    !card.suggestions?.brandVariants?.length&&!card.suggestions?.sizeVariants?.length&&
    !card.matchCandidateDetails?.some(p=>p.eligible&&p.missingTokens.length===0&&p.coverage>=.8&&p.score>=.7);
}

export function gatherCandidateTargets(transcript:string,cards:readonly Card[]):CandidateTarget[]{
  return cards.flatMap(card=>{
    if(!eligible(card)||/\d/u.test(card.sourceRawText??'')&&card.hasExplicitQty)return [];
    const span=uniqueSpan(transcript,card.sourceRawText??'')??uniqueSpan(transcript,card.spokenWord??'');
    if(!span)return [];
    return [{...span,id:card.voiceId!,revision:card.voiceRevision!}];
  }).slice(0,12);
}

let model:Promise<ReturnType<typeof createContextualRuntime>>|undefined;
function loadCandidateModel(){
  model??=fetch('/intelligence-v2/candidate-model.json').then(async r=>{
    if(!r.ok)throw Error('Candidate model unavailable');
    return createContextualRuntime(await r.json() as ModelFile);
  }).catch(error=>{model=undefined;throw error;});
  return model;
}

export function candidateDecisions(
  transcript:string,targets:readonly CandidateTarget[],predict:(text:string)=>ContextPrediction,
  isProduct:(text:string)=>boolean,
):CandidateDecision[]{
  return targets.slice(0,12).flatMap(target=>{
    if(target.start<0||target.end<=target.start||target.end>transcript.length)return [];
    const phrase=transcript.slice(target.start,target.end);
    const marked=transcript.slice(0,target.start)+' ▸ '+phrase+' ◂ '+transcript.slice(target.end);
    const [top,next]=predict(marked).intents.sort((a,b)=>b.confidence-a.confidence);
    const role=top?.name??'uncertain';
    const confidence=top?.confidence??0;
    const words=tokens(phrase).map(word=>word[0]);
    const protectedTerm=words.some((_,index)=>words.slice(index,index+7).some((_,n)=>isProduct(words.slice(index,index+n+1).join(' '))));
    const dismiss=role==='conversation'&&confidence>=.93&&confidence-(next?.confidence??.5)>=.42&&
      !protectedTerm&&words.length>=2&&!/\p{Nd}/u.test(phrase);
    return [{...target,role,confidence,action:dismiss?'dismiss':'keep',reason:dismiss?'model: conversational span':
      protectedTerm?'catalogue or knowledge evidence':'needs review'}];
  });
}

export async function classifyReviewCandidates(
  transcript:string,targets:readonly CandidateTarget[],isProduct:(text:string)=>boolean,
) {
  if(!targets.length)return [];
  return candidateDecisions(transcript,targets,await loadCandidateModel(),isProduct);
}

export function dismissUnconfirmedCards<T extends Card>(cards:readonly T[], decisions:readonly CandidateDecision[]):T[]{
  const dismissals=new Map(decisions.filter(d=>d.action==='dismiss').map(d=>[d.id,d.revision]));
  return cards.filter(card=>!eligible(card)||dismissals.get(card.voiceId!)!==card.voiceRevision);
}
