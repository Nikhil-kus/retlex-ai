export const intents = ['add','customer','remove','change','discount','payment','other'] as const;
export type Intent = typeof intents[number];
export type Sample = {text:string;intent:Intent};
export type Model = {version:1; labels:Intent[]; priors:number[]; weights:Record<string,number[]>};
export function features(text:string):string[] {
  const words=text.toLowerCase().normalize('NFKC').replace(/\d+/g,'#').match(/[\p{L}\p{M}#]+/gu)||[];
  return [...new Set(words.flatMap(w=>[w,...Array.from({length:Math.max(0,w.length-2)},(_,i)=>w.slice(i,i+3))]))].slice(0,180);
}
export function train(samples:Sample[]):Model {
  const counts=intents.map(()=>0), total=intents.map(()=>0), vocab=new Map<string,number[]>();
  for(const s of samples){const i=intents.indexOf(s.intent);counts[i]++; for(const f of features(s.text)){const a=vocab.get(f)||intents.map(()=>0);a[i]++;total[i]++;vocab.set(f,a);}}
  return {version:1,labels:[...intents],priors:counts.map(c=>Math.log((c+1)/(samples.length+intents.length))),
    weights:Object.fromEntries([...vocab].map(([f,a])=>[f,a.map((n,i)=>Math.round(1000*Math.log((n+1)/(total[i]+vocab.size)))/1000)]))};
}
export function classify(model:Model,text:string):{intent:Intent; margin:number} {
  const scores=[...model.priors];for(const f of features(text)){const w=Object.hasOwn(model.weights,f)?model.weights[f]:undefined;if(w)w.forEach((v,i)=>scores[i]+=v);}
  const ranked=scores.map((s,i)=>({s,i})).sort((a,b)=>b.s-a.s);
  return {intent:model.labels[ranked[0].i],margin:ranked[0].s-ranked[1].s};
}
