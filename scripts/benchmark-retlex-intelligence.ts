import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { createAnalyzer } from '../src/lib/intelligence/nlu';
import { catalogue } from '../src/lib/intelligence/fixtures';
import { emptyMemory } from '../src/lib/intelligence/memory';
import { createVoiceProductMatcher,voiceQuantityForProduct } from '../src/lib/voice-product-matcher';
import { parseVoiceItems } from '../src/lib/voice-parser';
type Line={id:string;quantity:number;unit:string};
const lines=(id:string,quantity:number,unit:string):Line=>({id,quantity,unit});
const cases=[
 {text:'Do kilo chawal',expected:[lines('rice',2,'kg')]},
 {text:'दो किलो चावल',expected:[lines('rice',2,'kg')]},
 {text:'two kg rice',expected:[lines('rice',2,'kg')]},
 {text:'Bhaiya Rahul ke naam se bill bana do aur ek kilo cheeni laga dena',expected:[lines('sugar',1,'kg')],entities:{name:'Rahul'}},
 {text:'Arey bhaiya Rahul ke naam se bill bana do, uska number 9876543210 hai, do kilo chawal aur teen packet Parle-G bhi laga dena',expected:[lines('rice',2,'kg'),lines('p10',3,'pc')],entities:{name:'Rahul',phone:'9876543210'}},
 {text:'Colgate',expected:[lines('colgate',1,'pc')]},
 {text:'Cheeni mat daalna',expected:[]},
 {text:'Cheeni hata do',expected:[]},
 {text:'Chawal do nahi, teen kilo kar do',expected:[]},
 {text:'Rahul ka number 9876543210 hai aur address Indrapuri Bhopal hai',expected:[],entities:{phone:'9876543210',address:'Indrapuri Bhopal'}},
 {text:'Das rupaye discount kar do',expected:[],entities:{discount:10}},
 {text:'200 rupaye cash diye hain baaki udhaar',expected:[],entities:{method:'CASH',received:200,balanceCredit:true}},
 {text:'aaj mausam accha hai',expected:[]},
];
const memory=emptyMemory('fixture');
const m=createVoiceProductMatcher(catalogue);const analyze=createAnalyzer(catalogue);
const newStats=()=>({expectedLines:0,productCorrect:0,quantityCorrect:0,falseAdds:0,completeProductBills:0,entityCorrect:0,entityExpected:0});
const a=newStats(),b=newStats();const t0:number[]=[],t1:number[]=[];
function measure(stats:ReturnType<typeof newStats>,actual:Line[],expected:Line[],entities?:Record<string,unknown>,observed:Record<string,unknown>={}){
 stats.expectedLines+=expected.length;
 for(const line of expected){const hit=actual.find(x=>x.id===line.id);if(hit){stats.productCorrect++;if(hit.quantity===line.quantity&&hit.unit===line.unit)stats.quantityCorrect++;}}
 stats.falseAdds+=actual.filter(x=>!expected.some(e=>e.id===x.id)).length;
 if(actual.length===expected.length&&expected.every(e=>actual.some(x=>x.id===e.id&&x.quantity===e.quantity&&x.unit===e.unit)))stats.completeProductBills++;
 for(const [k,v] of Object.entries(entities||{})){stats.entityExpected++;if(observed[k]===v)stats.entityCorrect++;}
}
for(const c of cases){
 let t=performance.now();
 const base=parseVoiceItems(c.text).flatMap(p=>{const r=m.match(p);return r.product?[{id:r.product.id,...voiceQuantityForProduct(p.quantity,p.unit,r.product,r.packetCount)}]:[];});t0.push(performance.now()-t);
 t=performance.now();const r=analyze(c.text,'browser',memory);t1.push(performance.now()-t);
 const enhanced=r.products.filter(p=>p.kind==='add'&&p.matchedId).map(p=>({id:p.matchedId!,quantity:p.quantity,unit:p.unit}));
 measure(a,base,c.expected,c.entities);measure(b,enhanced,c.expected,c.entities,{...r.customer,...r.payment,discount:r.discount});
}
const percentile=(xs:number[],p:number)=>[...xs].sort((a,b)=>a-b)[Math.min(xs.length-1,Math.ceil(xs.length*p)-1)];
const saved=JSON.parse(readFileSync('krishna-products-catalog.json','utf8')) as typeof catalogue;
const large=[...catalogue,...saved.filter(p=>!catalogue.some(c=>c.id===p.id))];
const heap0=process.memoryUsage();const start=performance.now();const big=createAnalyzer(large);const coldIndex=performance.now()-start;const cold=big(cases[0].text,'browser',memory).ms;
const warm:number[]=[];for(let i=0;i<4;i++)for(const c of cases)warm.push(big(c.text,'browser',memory).ms);
const heap1=process.memoryUsage();
console.log(JSON.stringify({note:'Synthetic typed transcripts, baseline parser/matcher only versus advisory analysis; not ASR accuracy or live billing latency. Local saved catalogue used only for performance.',cases:cases.length,baseline:a,enhanced:b,fixtureComputeMs:{baselineP95:percentile(t0,.95),enhancedP95:percentile(t1,.95)},largeCatalogue:{products:large.length,coldIndexMs:coldIndex,firstInferenceMs:cold,warmP50Ms:percentile(warm,.5),warmP95Ms:percentile(warm,.95),nodeHeapDeltaBytes:heap1.heapUsed-heap0.heapUsed,nodeRssDeltaBytes:heap1.rss-heap0.rss}},null,2));
