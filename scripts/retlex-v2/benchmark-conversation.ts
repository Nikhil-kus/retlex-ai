import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {parseVoiceItems} from '../../src/lib/voice-parser';
import {createVoiceProductMatcher} from '../../src/lib/voice-product-matcher';
import {partitionTranscript} from '../../src/lib/intelligence/coordinator';
import {candidateDecisions} from '../../src/lib/intelligence/v2/candidate-disposition';
import {createContextualRuntime,type ModelFile} from '../../src/lib/intelligence/v2/contextual-runtime';
import {createCatalogueLookup,type KnowledgeFile} from '../../src/lib/intelligence/v2/product-knowledge';

const asset=(file:string)=>JSON.parse(readFileSync('public/intelligence-v2/'+file+'.json','utf8'));
const testCatalogue=(asset('knowledge') as KnowledgeFile).entries.map((entry,i)=>({
  id:'benchmark-'+i,name:entry.name,localAliases:entry.aliases,baseUnit:'pc',
}));
const lookup=createCatalogueLookup(testCatalogue);
const options={isProduct:(text:string)=>lookup.exact(text).length>0};
const matcher=createVoiceProductMatcher(testCatalogue);
const classify=createContextualRuntime(asset('candidate-model') as ModelFile);
const entity=createContextualRuntime(asset('model') as ModelFile);
const phrases=[
  'मुझे दो किलो चावल दे दो।', 'दो किलो टाटा नमक लगा देना।','अरे भैया मेरी बात सुनो।',
  'एड्रेस गांधीनगर भोपाल फोन नंबर है 98765 43210 और दो किलो चावल',
  'क्या आप मेरी आवाज सुन पा रहे हैं', 'एक पैकेट रतनजोत का तेल',
  'Ek packet Tata Salt and two kg Basmati Rice', 'फोन नंबर 8570 और एक किलो नमक',
];
const billing=(phrase:string)=>parseVoiceItems(phrase).map(item=>matcher.match(item));
function bench(fn:(phrase:string)=>unknown){
  for(const phrase of phrases)fn(phrase);
  const elapsed:number[]=[];
  for(let i=0;i<160;i++){
    const start=performance.now();
    fn(phrases[i%phrases.length]);
    elapsed.push(performance.now()-start);
  }
  elapsed.sort((a,b)=>a-b);
  return {p50Ms:Number(elapsed[80].toFixed(3)),p95Ms:Number(elapsed[152].toFixed(3))};
}
console.log(JSON.stringify({
  host:process.platform,node:process.version,catalogueSize:testCatalogue.length,rounds:160,
  originalParserMatcher:bench(billing),
  enhancedParserMatcher:bench(text=>billing(partitionTranscript(text,options).productText)),
  customerAndFillerRouting:bench(text=>partitionTranscript(text,options)),
  entityInference:bench(entity),
  candidateDisposition:bench(text=>candidateDecisions(text,[{start:0,end:text.length,id:'b1',revision:'r1'}],classify,options.isProduct)),
},null,2));
