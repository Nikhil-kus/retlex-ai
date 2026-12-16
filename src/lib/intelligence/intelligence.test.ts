import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnalyzer } from './nlu';
import { emptyMemory,learn,preferenceScores,rankExisting,scopeKey,safeWord,evidenceKey,finalEvidence,validateMemory,readFlags,enableIntelligenceV2,type Evidence } from './memory';
import { classify,train,type Model } from './classifier';
import { training,validation,heldOut } from './dataset';
import model from './model.json';
import { catalogue } from './fixtures';
const scope=scopeKey({shopId:'shopA',userId:'userA'}),blank=emptyMemory(scope),analyze=createAnalyzer(catalogue),ids=new Set(catalogue.map(p=>p.id));
const ev=(eventId:string,word:string,productId:string,method:Evidence['method']='selection',provider:Evidence['provider']='browser'):Evidence=>({eventId,scope,word,productId,method,provider,candidateIds:[],quantity:1,unit:'pc'});
test('trained model is reproducible; independent synthetic validation and holdout',()=>{
  assert.deepEqual(train(training),model);
  for(const split of [validation,heldOut])assert.ok(split.filter(s=>classify(model as Model,s.text).intent===s.intent).length>=17);
});
test('Hindi, Hinglish, English simple billing and exact quantity',()=>{
  for(const phrase of ['Do kilo chawal','दो किलो चावल','two kg rice']){
    const a=analyze(phrase,'browser',blank);assert.equal(a.products.length,1,phrase);assert.equal(a.products[0].matchedId,'rice',phrase);assert.equal(a.products[0].quantity,2);assert.equal(a.products[0].unit,'kg');
  }
});
test('conversational customer info and multiple products without filler additions',()=>{
  const a=analyze('Arey bhaiya Rahul ke naam se bill bana do, uska number 9876543210 hai, do kilo chawal aur teen packet Parle-G bhi laga dena','browser',blank);
  assert.deepEqual(a.customer,{name:'Rahul',phone:'9876543210'});assert.deepEqual(a.products.map(p=>[p.quantity,p.unit]),[[2,'kg'],[3,'pc']]);assert.equal(a.products[0].matchedId,'rice');assert.ok(a.products[1].candidates.some(p=>p.id==='p10'));
  const b=analyze('Rahul ka number 9876543210 hai aur address Indrapuri Bhopal hai','browser',blank);assert.equal(b.customer.address,'Indrapuri Bhopal');assert.equal(b.products.length,0);
});
test('negation and corrections are never additions; current-bill references are advisory',()=>{
  assert.deepEqual(analyze('Chawal do nahi, teen kilo kar do','browser',blank).products.map(p=>[p.kind,p.quantity]),[['change',3]]);
  assert.equal(analyze('Cheeni mat daalna','browser',blank).products[0].kind,'exclude');
  assert.equal(analyze('Cheeni hata do','browser',blank).products[0].kind,'remove');
  const a=analyze('Wahi bada packet laga do','browser',blank,true,{billId:'b',utteranceId:'u',items:[{id:'p5',quantity:1,unit:'pc'}]});
  assert.equal(a.products[0].kind,'reference');assert.equal(a.products[0].candidates[0].id,'p5');assert.ok(a.conflict);
});
test('discount, partial payment and chatter do not produce products',()=>{
  assert.equal(analyze('Das rupaye discount kar do','browser',blank).discount,10);
  assert.deepEqual(analyze('200 rupaye cash diye hain baaki udhaar','browser',blank).payment,{method:'CASH',received:200,balanceCredit:true});
  assert.equal(analyze('aaj mausam accha hai','browser',blank).products.length,0);
});
test('confirmed repeated selections prioritize an existing candidate only, explicit overrides untouched',()=>{
  const a=learn(blank,'r1',[ev('e1','Parle-G','p5')],ids);
  assert.equal(preferenceScores(a,'browser','Parle-G').size,0);
  const b=learn(a,'r2',[ev('e2','Parle-G','p5')],ids);
  assert.equal(analyze('Ek Parle-G','browser',b).products[0].candidates[0].id,'p5');
  const candidates=[{id:'p10'},{id:'p5'}];assert.equal(rankExisting(candidates,preferenceScores(b,'browser','Parle-G'),true),candidates);
  assert.equal(rankExisting([{id:'p10'}],preferenceScores(b,'browser','Parle-G'),false).length,1);
});
test('hold correction needs repeated saved confirmations, provider isolation, known catalogue only',()=>{
  const a=learn(blank,'r1',[ev('e1','Kolkata','colgate','hold')],ids);
  const b=learn(a,'r2',[ev('e2','Kolkata','colgate','hold')],ids);
  assert.equal(preferenceScores(a,'browser','Kolkata',true).size,0);
  assert.equal(preferenceScores(b,'browser','Kolkata',true).size,1);
  assert.equal(preferenceScores(b,'android','Kolkata',true).size,0);
  const p=analyze('Kolkata','browser',b).products[0];assert.ok(p.candidates.some(c=>c.id==='colgate'&&c.source==='learned'));assert.equal(p.matchedId,undefined);
  assert.equal(analyze('Kolkata','browser',b,false).products.length,0);
  assert.equal(createAnalyzer(catalogue.filter(p=>p.id!=='colgate'))('Kolkata','browser',b).products.length,0);
});
test('unexpected scope, duplicate receipt, expired memory, and removed products cannot learn',()=>{
  const a=learn(blank,'r',[ev('e','Kolkata','colgate','hold'),ev('e','Kolkata','colgate','hold'),{...ev('other','Kolkata','colgate'),scope:'other'},ev('fake','item','not-in-catalogue')],ids);
  assert.equal(a.preferences.length,1);assert.equal(a.preferences[0].count,1);
  assert.deepEqual(learn(a,'r',[ev('new','Kolkata','colgate','hold')],ids),a);
  assert.deepEqual(validateMemory(a,'other'),emptyMemory('other'));
  assert.equal(validateMemory(a,scope,Date.now()+181*86400000).preferences.length,0);
});
test('private local-only symbol metadata survives review but never enters JSON; undo and edits excluded',()=>{
  const e=ev('e','parle g','p5'),card={productId:'p5',quantity:1,unit:'pc',[evidenceKey]:e};
  assert.deepEqual(finalEvidence([{...card}],scope),[e]);
  assert.deepEqual(finalEvidence([],scope),[]);
  assert.deepEqual(finalEvidence([{...card,quantity:2}],scope),[]);
  assert.deepEqual(finalEvidence([{...card,productId:'p10'}],scope),[]);
  assert.ok(!JSON.stringify(card).includes('parle'));
  assert.equal(safeWord('Rahul phone 9876543210'),'');
});
test('engine disabled by default, automatic actions cannot be enabled by tampered settings',()=>{
  assert.equal(readFlags({getItem:()=>null}).enabled,false);
  assert.equal(readFlags({getItem:()=>JSON.stringify({enabled:true,automatic:true})}).automatic,false);
  const saved=readFlags({getItem:()=>JSON.stringify({learning:false,knowledge:false,customerExtraction:false,nlu:false})});
  const assist=enableIntelligenceV2(saved);
  assert.deepEqual(assist,{...saved,enabled:true,shadow:false,assistance:true,nlu:true,automatic:false,
    contextual:true,knowledge:true,customerExtraction:true,productCoordination:true});
  assert.deepEqual(enableIntelligenceV2(saved,true),{...assist,shadow:true,assistance:false,productCoordination:false});
  assert.equal(saved.enabled,false);
});
