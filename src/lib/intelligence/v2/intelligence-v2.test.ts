import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {applyEmptyCustomer,partitionTranscript} from '../coordinator';
import {emptyMemory} from '../memory';
import {createContextualAnalyzer,type ContextualProduct} from './analyzer';
import {attachContextualSuggestions,learnedReviewCandidates} from './catalogue-reconciliation';
import {createContextualRuntime,type ModelFile} from './contextual-runtime';
import {createCatalogueLookup,createProductKnowledge,discoverTerms,type KnowledgeFile} from './product-knowledge';

const model = JSON.parse(readFileSync('public/intelligence-v2/model.json','utf8')) as ModelFile;
const knowledge = JSON.parse(readFileSync('public/intelligence-v2/knowledge.json','utf8')) as KnowledgeFile;
const products = [
  {id:'r',name:'Basmati Rice',localAliases:['chawal'],baseUnit:'kg',baseQuantity:1},
  {id:'s',name:'Tata Salt',localAliases:['tata namak'],baseUnit:'kg',baseQuantity:1},
  {id:'unavailable',name:'Expired fixture',localAliases:['expired fixture'],stockQuantity:0},
];
const routing = [
  ['पता जबलपुर',{address:'जबलपुर'},''],
  ['एड्रेस गांधीनगर भोपाल',{address:'गांधीनगर भोपाल'},''],
  ['बिल बना अंजलि कुशवाहा',{name:'अंजलि कुशवाहा'},''],
  ['फोन नंबर अट्ठानवे छिहत्तर चौवन बत्तीस दस',{phone:'9876543210'},''],
  ['वो भोपाल में रहता है',{address:'भोपाल'},''],
  ['वह न्यू मार्केट में रहती है',{address:'न्यू मार्केट'},''],
  ['पता जबलपुर और दो किलो चावल डाल दो',{address:'जबलपुर'},'दो किलो चावल'],
  ['एड्रेस भोपाल, दो किलो चावल',{address:'भोपाल'},'दो किलो चावल'],
  ['Address Civil Lines Jaipur',{address:'Civil Lines Jaipur'},''],
  ['Mobile number 98765 43210',{phone:'9876543210'},''],
  ['bill for Pooja Verma',{name:'Pooja Verma'},''],
  ['Okay bhaiya',{},''],
  ['दो किलो चावल',{},'दो किलो चावल'],
  ['दो किलो चावल मत डालना',{},'दो किलो चावल मत डालना'],
  ['Chawal do nahi teen kilo kar do',{},'Chawal do nahi teen kilo kar do'],
  ['packet wali cheeni',{},'packet wali cheeni'],
  ['toor daal',{},'toor daal'],
  ['mobile number 1234',{},'mobile number 1234'],
  ['number 10 biscuit',{},'number 10 biscuit'],
  ['address powder',{},'address powder'],
  ['Zorbix special',{},'Zorbix special'],
  ['address 6 kg rice',{},'address 6 kg rice'],
  ['cash discount 10',{},'cash discount 10'],
  ['नाम ब्रांड डिटर्जेंट दो किलो',{},'नाम ब्रांड डिटर्जेंट दो किलो'],
  ['mobile number 1234567890',{},'mobile number 1234567890'],
] as const;

for (const [transcript,customer,productText] of routing) {
  test('v2 route: '+transcript,()=>{
    const result=partitionTranscript(transcript);
    assert.deepEqual(result.customer,customer);
    assert.equal(result.productText,productText);
  });
}

test('a locality fills an empty address and preserves a populated one',()=>{
  const partition=partitionTranscript(routing[0][0]);
  assert.equal(partition.spans[0].completeness,'locality');
  assert.equal(applyEmptyCustomer({name:'',phone:'',address:''},partition.customer).draft.address,'जबलपुर');
  assert.deepEqual(applyEmptyCustomer({name:'',phone:'',address:'22 Civil Lines',status:'UNPAID'},partition.customer),
    {draft:{name:'',phone:'',address:'22 Civil Lines',status:'UNPAID'},applied:[],conflicts:['address']});
});

test('selected quantized model yields bounded token offsets and an order intent',()=>{
  const predict=createContextualRuntime(model);
  const transcript='add two kg basmati rice';
  const result=predict(transcript);
  assert.equal(result.modelVersion,model.version);
  assert.ok(result.intents.some(i=>i.name==='order'&&i.confidence>.5));
  assert.ok(result.spans.some(s=>s.tag==='PRODUCT'));
  for(const span of result.spans) assert.equal(transcript.slice(span.start,span.end),span.text);
  assert.deepEqual(predict('').spans,[]);
});

test('exact term recovery is catalogue-scoped and skips classified customer spans',()=>{
  const lookup=createCatalogueLookup(products);
  const spans=discoverTerms('address Tata Namak, add Basmati Rice',term=>lookup.exact(term).length>0,[{start:0,end:18}]);
  assert.deepEqual(spans.map(s=>s.text),['Basmati Rice']);
  assert.ok(createProductKnowledge(knowledge).names('Tata Salt').length>0);
  assert.deepEqual(lookup.exact('parle g'),[]);
});

test('contextual worker analysis does not suggest glossary-only or out-of-stock products',async(context)=>{
  context.mock.method(globalThis,'fetch',async(path:string)=>Response.json(path.endsWith('model.json')?model:knowledge));
  const analyze=createContextualAnalyzer(products);
  const analyzeText=(text:string)=>analyze({text,provider:'browser',phase:'final',billId:'test-bill',utteranceId:'test-utterance'},emptyMemory('test'),true,true);
  const order=await analyzeText('add two kg basmati rice and one kg tata namak');
  assert.ok(order.products.some(p=>p.candidates.some(c=>c.id==='r')));
  assert.ok(order.products.some(p=>p.candidates.some(c=>c.id==='s')));
  const scarce=await analyzeText('add two packets of expired fixture and one pack of parle g');
  assert.ok(scarce.products.every(p=>p.candidates.length===0));
  const customer=await analyzeText('एड्रेस गांधीनगर भोपाल');
  assert.deepEqual(customer.customer,{address:'गांधीनगर भोपाल'});
  assert.ok(customer.products.every(p=>p.candidates.length===0));
});

test('contextual suggestions use the same customer boundaries as the billing cards', async (context) => {
  context.mock.method(globalThis,'fetch',async(path:string)=>Response.json(path.endsWith('model.json')?model:knowledge));
  const catalogue = [
    {id:'rice',name:'Rice',localName:'चावल',baseUnit:'kg',price:50},
    {id:'suji',name:'Suji',localName:'सूजी',baseUnit:'kg',price:45},
    {id:'salt',name:'Salt',localName:'नमक',baseUnit:'kg',price:20},
  ];
  const text = '1 kg चावल, 2 kg सूजी निखिल के नाम से बिल बनाना है और निखिल का फोन नंबर है 9876543210 निखिल का address है सुरगांव जोशी इसका ना निखिल के नाम से पूरा एक बिल बना दो';
  const result = await createContextualAnalyzer(catalogue)({text,provider:'browser',phase:'final',billId:'test-bill',utteranceId:'test-utterance'},emptyMemory('test'),true,true);
  assert.deepEqual(result.customer,{name:'निखिल',phone:'9876543210',address:'सुरगांव जोशी'});
  assert.deepEqual([...new Set(result.products.flatMap(product=>product.candidates.map(candidate=>candidate.id)))].sort(),['rice','suji']);
});

test('contextual product proposals only add live candidates to the original review card',()=>{
  const proposal:ContextualProduct={text:'tata namak',confidence:.95,knowledge:[],explicit:false,
    candidates:[{id:'s',name:'Tata Salt',evidence:'catalogue'},{id:'withdrawn',name:'Withdrawn',evidence:'learned'},
      {id:'unavailable',name:'Expired fixture',evidence:'catalogue'}]};
  const original={name:'tata namak',needsMatchReview:true,productId:null};
  const committed={...original,productId:'r'};
  const manual={...original};
  const explicit={...original,requestedPrice:10};
  const [result,resolved,stale,priced] = attachContextualSuggestions([original,committed,manual,explicit],new Set([original,committed,explicit]),[proposal],products);
  assert.deepEqual(result,{...original,suggestions:{brandVariants:[products[1]],sizeVariants:[]}});
  assert.equal(resolved,committed);
  assert.equal(stale,manual);
  assert.equal(priced,explicit);
});

test('explicit filler and phone routing have a catalogue-guarded fallback for unknown terms',()=>{
  const options={isProduct:(phrase:string)=>phrase==='मुझे वाला साबुन'};
  for(const phrase of ['मुझे','दे दो','ऑर्डर अब मैं बोलने जा रहा हूं','भैया अब मैं बोलने जा रही हूँ']){
    assert.equal(partitionTranscript(phrase,options).productText,'',phrase);
  }
  assert.equal(partitionTranscript('मुझे वाला साबुन दे दो',options).productText,'मुझे वाला साबुन');
  assert.equal(partitionTranscript('मुझे दो किलो अनजान नाम दे दो',options).productText,'दो किलो अनजान नाम');
  assert.equal(partitionTranscript('दो किलो चावल मत दे दो',options).productText,'दो किलो चावल मत दे दो');
  assert.equal(partitionTranscript('number 10 biscuit',options).productText,'number 10 biscuit');
  assert.equal(partitionTranscript('दो किलो चावल 8570',options).phoneUnclear,undefined);
  assert.equal(partitionTranscript('नाम है कविता शर्मा',options).customer.name,'कविता शर्मा');
  assert.equal(partitionTranscript('मोबाइल नंबर है',options).phoneUnclear,true);
  assert.equal(partitionTranscript('मोबाइल नंबर है',options).productText,'');
  const incomplete=partitionTranscript('फोन नंबर 8570 दो किलो चावल',options);
  assert.equal(incomplete.phoneUnclear,true);
  assert.equal(incomplete.customer.phone,undefined);
  assert.equal(incomplete.productText,'दो किलो चावल');
  const complete=partitionTranscript('ग्राहक का नंबर है ९८७६५, ४३२१० दो किलो चावल',options);
  assert.equal(complete.customer.phone,'9876543210');
  assert.equal(complete.productText,'दो किलो चावल');
});

test('learned review suggestions require current stock and a compatible spoken quantity',()=>{
  const shelf=[
    {id:'r',name:'Loose Basmati Rice',baseUnit:'kg',baseQuantity:1,stockQuantity:10},
    {id:'old',name:'Old rice',baseUnit:'kg',stockQuantity:0},
    {id:'b',name:'Soda 1L',baseUnit:'l',baseQuantity:1,stockQuantity:10},
  ];
  const scores=new Map([['r',1],['old',2],['b',3],['deleted',4]]);
  assert.deepEqual(learnedReviewCandidates(shelf,scores,[],2,'kg').map(p=>p.id),['r']);
  assert.deepEqual(learnedReviewCandidates(shelf,scores,[shelf[0]],2,'kg'),[]);
  assert.deepEqual(learnedReviewCandidates(shelf,new Map(),[],2,'kg'),[]);
});

test('candidate decisions preserve ambiguity, protected dialogue-like products and edited cards',async()=>{
  const {candidateDecisions,dismissUnconfirmedCards,gatherCandidateTargets}=await import('./candidate-disposition');
  const text='क्या आप मेरी आवाज सुन पा रहे हैं';
  const model=createContextualRuntime(JSON.parse(readFileSync('public/intelligence-v2/candidate-model.json','utf8')) as ModelFile);
  const card={voiceId:'u1:c1',voiceRevision:'r1',spokenWord:text,needsMatchReview:true,productId:null as string|null};
  const decisions=candidateDecisions(text,gatherCandidateTargets(text,[card]),model,()=>false);
  assert.equal(decisions[0].action,'dismiss');
  assert.equal(dismissUnconfirmedCards([card],decisions).length,0);
  const protectedProduct=candidateDecisions(text,gatherCandidateTargets(text,[card]),model,phrase=>phrase==='आवाज');
  assert.equal(protectedProduct[0].action,'keep');
  assert.equal(dismissUnconfirmedCards([{...card,voiceRevision:'r2'}],decisions).length,1);
  assert.equal(dismissUnconfirmedCards([{...card,productId:'confirmed'}],decisions).length,1);
  assert.deepEqual(gatherCandidateTargets(text+', '+text,[card]),[]);
  const unknown='रतनजोत का तेल';
  assert.equal(candidateDecisions(unknown,gatherCandidateTargets(unknown,[{...card,spokenWord:unknown}]),model,()=>false)[0].action,'keep');
});

test('exact required Hindi examples preserve billing content and clean name boundaries',()=>{
  const route={isProduct:()=>false};
  const examples = [
    ['अरे भैया मेरी बात सुनो।',{},''],
    ['बिल बना दो कविता शर्मा।',{name:'कविता शर्मा'},''],
    ['कस्टमर का नाम है कविता शर्मा।',{name:'कविता शर्मा'},''],
    ['ग्राहक का नाम राहुल है',{name:'राहुल'},''],
    ['पता जबलपुर।',{address:'जबलपुर'},''],
    ['एड्रेस गांधीनगर भोपाल।',{address:'गांधीनगर भोपाल'},''],
  ] as const;
  for(const [text,customer,productText] of examples){
    const result=partitionTranscript(text,route);
    assert.deepEqual(result.customer,customer,text);
    assert.equal(result.productText,productText,text);
  }
});
