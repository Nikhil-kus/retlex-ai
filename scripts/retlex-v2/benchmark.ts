import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {createContextualRuntime,type ModelFile} from '../../src/lib/intelligence/v2/contextual-runtime';
import {createCatalogueLookup,type KnowledgeFile} from '../../src/lib/intelligence/v2/product-knowledge';

const model = JSON.parse(readFileSync('public/intelligence-v2/model.json','utf8')) as ModelFile;
const knowledge = JSON.parse(readFileSync('public/intelligence-v2/knowledge.json','utf8')) as KnowledgeFile;
const elapsed = (run:()=>unknown) => { const start=performance.now(); run(); return performance.now()-start; };
const summary = (data:number[])=>{
  data.sort((a,b)=>a-b);
  return {p50Ms:data[Math.floor(data.length*.5)],p95Ms:data[Math.floor(data.length*.95)]};
};
const init = performance.now();
const predict = createContextualRuntime(model);
const modelInitializationMs = performance.now()-init;
const inputs = [
  'add two kg basmati rice and one packet of parle g',
  'customer name is Asha Das, five kilos rice and 500 grams Tata Salt',
  'पता जबलपुर',
  'एड्रेस गांधीनगर भोपाल',
  'दो किलो चावल और दो पैकेट नमक',
  'एक छोटा अमूल बटर और दो लीटर तेल',
];
const firstInferenceMs = elapsed(()=>predict(inputs[0]));
const modelWarm = summary(Array.from({length:240},(_,i)=>elapsed(()=>predict(inputs[i%inputs.length]))));
const catalogue = [1000,5000,10000].map(size=>{
  // Each load SKU is an artificial copy of one known name with a unique ID.
  const rows=Array.from({length:size},(_,i)=>{
    const source=knowledge.entries[i%knowledge.entries.length];
    return {id:String(i), name:source.name, localAliases:source.aliases};
  });
  const start=performance.now();
  const lookup=createCatalogueLookup(rows);
  const indexMs=performance.now()-start;
  const exact=summary(Array.from({length:500},(_,i)=>elapsed(()=>lookup.exact(rows[i].name))));
  return {size,indexMs,exact};
});
console.log(JSON.stringify({node:process.version,modelInitializationMs,firstInferenceMs,modelWarm,catalogue},null,2));
