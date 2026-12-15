import {normalizeVoiceName,type VoiceProduct} from '../../voice-product-matcher';
import type {ContextualProduct} from './analyzer';

type ReviewCard<T extends VoiceProduct> = {
  productId?:string|null;
  needsMatchReview?:boolean;
  spokenWord?:string;
  name?:string;
  requestedPrice?:number;
  packSize?:unknown;
  saleForm?:string;
  suggestions?:{brandVariants?:T[];sizeVariants?:T[]};
};

/** Only extend suggestions on the exact unmodified review card for this utterance. */
export function attachContextualSuggestions<T extends VoiceProduct & {stockQuantity?:number},C extends ReviewCard<T>>(
  cards:C[], currentUtterance:ReadonlySet<C>, proposals:readonly ContextualProduct[], catalogue:readonly T[],
):C[]{
  const products=new Map(catalogue.map(p=>[p.id,p]));
  return cards.map(card=>{
    if(!currentUtterance.has(card)||card.productId||!card.needsMatchReview||
       card.requestedPrice!==undefined||card.packSize||card.saleForm)return card;
    const term=normalizeVoiceName(card.spokenWord||card.name||'');
    if(!term)return card;
    const matching=proposals.filter(s=>s.confidence>=.85&&!s.explicit&&normalizeVoiceName(s.text)===term);
    if(matching.length!==1)return card;
    const existing=card.suggestions?.brandVariants??[];
    const ids=new Set(existing.map(p=>p.id));
    const extra=matching[0].candidates.flatMap(candidate=>{
      const product=products.get(candidate.id);
      if(!product||product.stockQuantity===0||ids.has(product.id))return [];
      ids.add(product.id);
      return [product];
    });
    return extra.length?{...card,suggestions:{brandVariants:[...existing,...extra].slice(0,8),sizeVariants:card.suggestions?.sizeVariants??[]}}:card;
  });
}
