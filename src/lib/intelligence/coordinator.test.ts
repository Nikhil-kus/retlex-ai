import assert from 'node:assert/strict';
import {test} from 'node:test';
import {partitionTranscript,applyEmptyCustomer,phoneFromFinalSegments,type CustomerFields} from './coordinator';
import {createAnalyzer} from './nlu';
import {emptyMemory} from './memory';
import {catalogue} from './fixtures';
import {parseVoiceItems} from '../voice-parser';
import {createVoiceProductMatcher} from '../voice-product-matcher';
import {createCatalogueLookup, hasCompleteProductIdentity} from './v2/product-knowledge';
type Case={text:string;customer:CustomerFields;product?:string;qty?:number};
const examples:Case[]=[
 {text:'Rahul Sharma ke naam se bill bana do',customer:{name:'Rahul Sharma'}},
 {text:'Bhaiya Anita Verma ke naam se bill bana dena',customer:{name:'Anita Verma'}},
 {text:'Arey bhaiya haan woh Rahul ke naam se bill bana dena aur do kilo chawal bhi laga dena',customer:{name:'Rahul'},product:'chawal',qty:2},
 {text:'Do kilo chawal aur Rahul Sharma ke naam se bill bana do',customer:{name:'Rahul Sharma'},product:'chawal',qty:2},
 {text:'Vikram Singh ke naam se bill banao',customer:{name:'Vikram Singh'}},
 {text:'Priya Rani ke naam se bill bana dijiye',customer:{name:'Priya Rani'}},
 {text:'prepare the bill for Rahul Sharma',customer:{name:'Rahul Sharma'}},
 {text:'make a bill for Meena Verma',customer:{name:'Meena Verma'}},
 {text:'customer name is Asha Das',customer:{name:'Asha Das'}},
 {text:'customer name is Kamal Kumar and add two kg rice',customer:{name:'Kamal Kumar'},product:'rice',qty:2},
 {text:'राहुल शर्मा के नाम से बिल बना दो',customer:{name:'राहुल शर्मा'}},
 {text:'सुनीता वर्मा के नाम से बिल बना देना',customer:{name:'सुनीता वर्मा'}},
 {text:'ग्राहक का नाम अमित सिंह',customer:{name:'अमित सिंह'}},
 {text:'Address Indrapuri Bhopal hai',customer:{address:'Indrapuri Bhopal'}},
 {text:'Address house 22 Indrapuri Bhopal and 2 kg rice',customer:{address:'house 22 Indrapuri Bhopal'},product:'rice',qty:2},
 {text:'customer address is Gandhi Nagar Delhi',customer:{address:'Gandhi Nagar Delhi'}},
 {text:'address 12 MG Road Pune hai',customer:{address:'12 MG Road Pune'}},
 {text:'address Scheme 54 Indore hai aur do kilo chawal daal do',customer:{address:'Scheme 54 Indore'},product:'chawal',qty:2},
 {text:'पता इंद्रपुरी भोपाल है',customer:{address:'इंद्रपुरी भोपाल'}},
 {text:'पता मकान १२ अशोक नगर है',customer:{address:'मकान १२ अशोक नगर'}},
 {text:'address Civil Lines Jaipur',customer:{address:'Civil Lines Jaipur'}},
 {text:'Mobile number 9876543210 hai',customer:{phone:'9876543210'}},
 {text:'Uska number 9876543210 hai',customer:{phone:'9876543210'}},
 {text:'phone number 98765 43210',customer:{phone:'9876543210'}},
 {text:'mobile number +91 9876543210',customer:{phone:'9876543210'}},
 {text:'mobile number 987-654-3210',customer:{phone:'9876543210'}},
 {text:'mobile number nine eight seven six five four three two one zero',customer:{phone:'9876543210'}},
 {text:'number nau aath saat chhe paanch char teen do ek zero',customer:{phone:'9876543210'}},
 {text:'मोबाइल नंबर ९८७६५४३२१० है',customer:{phone:'9876543210'}},
 {text:'फोन नंबर नौ आठ सात छह पांच चार तीन दो एक जीरो',customer:{phone:'9876543210'}},
 {text:'number 9876543210 hai aur ek kilo cheeni laga do',customer:{phone:'9876543210'},product:'cheeni',qty:1},
 {text:'Rahul Sharma ke naam se bill bana do aur address Indrapuri Bhopal hai',customer:{name:'Rahul Sharma',address:'Indrapuri Bhopal'}},
 {text:'Rahul ke naam se bill bana do, number 9876543210 hai aur do kilo chawal daal do',customer:{name:'Rahul',phone:'9876543210'},product:'chawal',qty:2},
 {text:'Bhaiya Rahul ke naam se bill bana do aur do kilo chawal aur ek kilo cheeni laga do',customer:{name:'Rahul'},product:'chawal',qty:2},
 {text:'Arey bhaiya, haan theek hai',customer:{}},
 {text:'अरे भैया हाँ ठीक है',customer:{}},
 {text:'okay yes',customer:{}},
 {text:'जी ठीक है',customer:{}},
];
const preserve=['Zorbix special','Colgate','Parle G','do kilo chawal','do kilo toor daal do','do kilo chawal mat laga do','Chawal do nahi teen kilo kar do','Cheeni hata do','Address unknown 2 kilo chawal','mobile number 1234','name brand detergent','cash discount 10','customer soap','address powder','number 10 biscuit'];
test('expanded held-out conversational routing cases (not training samples)',()=>{
 for(const x of examples){
   const p=partitionTranscript(x.text);assert.deepEqual(p.customer,x.customer,x.text);
   if(x.product){assert.ok(parseVoiceItems(p.productText).some(i=>i.name.toLowerCase()===x.product&&i.quantity===x.qty),x.text+':'+p.productText);}
   else assert.equal(p.productText,'',x.text);
 }
});
test('unknowns, incomplete numbers and meaningful negations remain on the old path',()=>{
 for(const s of preserve)assert.equal(partitionTranscript(s).productText,s,s);
});
test('partition and worker NLU use the same explicit entities; mixed products are not duplicated',()=>{
 const nlu=createAnalyzer(catalogue);
 const x=nlu('Bhaiya Rahul ke naam se bill bana do aur do kilo chawal aur ek kilo cheeni laga do','browser',emptyMemory('test'));
 assert.deepEqual(x.customer,{name:'Rahul'});assert.deepEqual(x.products.map(p=>[p.matchedId,p.quantity,p.unit]),[['rice',2,'kg'],['sugar',1,'kg']]);
 assert.equal(nlu('Rahul Sharma ke naam se bill bana do aur address Indrapuri Bhopal hai','browser',emptyMemory('test')).products.length,0);
});
test('validated fields are non-destructive and financial state is unchanged',()=>{
 const current={name:'Manual',phone:'',address:'',status:'UNPAID',paymentMethod:'UPI'};
 const r=applyEmptyCustomer(current,{name:'Rahul',phone:'9876543210',address:'Indrapuri Bhopal'});
 assert.deepEqual(r.draft,{...current,phone:'9876543210',address:'Indrapuri Bhopal'});assert.deepEqual(r.applied,['phone','address']);assert.deepEqual(r.conflicts,['name']);
});

test('mobile draft accepts fused cues, mixed digit scripts and spoken digit groups', () => {
 const conversation = {isProduct: (phrase: string) => phrase === 'नमक'};
 const examples = [
   ['उसका नंबरहै९८७६५४३२१०', ''],
   ['मोबाइल नंबर ९८765, ४३210', ''],
   ['फोन नंबर +९१‑९८७६५‑४३२१०', ''],
   ['उसका नंबर है nine एट seven सिक्स फाइव four तीन two वन ज़ीरो', ''],
   ['फोन नंबर 98 76 54 32 10 2 नमक', '2 नमक'],
   ['मोबाइल नंबर 9876543210 दो किलो नमक', 'दो किलो नमक'],
 ];
 for (const [text, productText] of examples) {
   const result = partitionTranscript(text, conversation);
   assert.equal(result.customer.phone, '9876543210', text);
   assert.equal(result.productText, productText, text);
   assert.equal(applyEmptyCustomer({name:'',phone:''}, result.customer).draft.phone, '9876543210');
 }
 const mixed = partitionTranscript('ग्राहक का नाम अनुज वर्मा है पता नई बस्ती उसका नंबरहै ९८७६५४३२१०', conversation);
 assert.deepEqual(mixed.customer, {name:'अनुज वर्मा', address:'नई बस्ती', phone:'9876543210'});
 assert.equal(mixed.productText, '');
});

test('unclear phone cues stay out of cards while a complete number can fill an active draft', () => {
 const conversation = {isProduct: () => false};
 const pending = partitionTranscript('उसका नंबरहै', conversation);
 assert.equal(pending.productText, '');
 assert.equal(pending.phoneUnclear, true);
 assert.equal(pending.phoneFragment, 'pending');
 const first = partitionTranscript('फोन नंबर ९८765', conversation);
 const next = partitionTranscript('४३210 है।', {...conversation, previousPhone: first.phoneFragment});
 assert.equal(next.customer.phone, '9876543210');
 assert.equal(next.productText, '');
 assert.equal(partitionTranscript('98765 43210', conversation).customer.phone, undefined);
 assert.equal(partitionTranscript('98765 43210', {...conversation, expectCustomerPhone: true}).customer.phone, '9876543210');
 assert.equal(partitionTranscript('9876543210', {expectCustomerPhone:true, isProduct: () => true}).customer.phone, undefined);
 assert.equal(partitionTranscript('फोन नंबर 9876543210 7', conversation).customer.phone, undefined);
 assert.equal(partitionTranscript('ग्राहक का', conversation).productText, '');
});

test('distinct final speech results recover repeated digits lost during product overlap merging', () => {
 const conversation = {isProduct: () => false};
 const merged = partitionTranscript('उसका नंबरहै ९८ ७६ ५४ ३२', conversation);
 assert.equal(merged.customer.phone, undefined);
 assert.equal(phoneFromFinalSegments(merged, ['उसका नंबरहै ९८ ७६ ५४', '५४ ३२'], conversation), '9876545432');
 assert.equal(phoneFromFinalSegments(merged, ['उसका नंबरहै ९८ ७६ ५४'], conversation), undefined);
 const complete = partitionTranscript('उसका नंबरहै ९८७६५४३२१०', conversation);
 assert.equal(phoneFromFinalSegments(complete, ['उसका नंबरहै ९८ ७६ ५४', '५४ ३२'], conversation), '9876543210');
});

test('filler is removed before product parsing while quantities and product wording are preserved', () => {
 const conversation = {isProduct: (phrase: string) => phrase === 'चाहिए साबुन'};
 const routed = partitionTranscript('पाँच किलो चाहिए मुझको चावल और एक किलो चाहिए नमक', conversation);
 assert.deepEqual(parseVoiceItems(routed.productText).map(item => [item.name, item.quantity, item.unit]), [
   ['चावल',5,'kg'], ['नमक',1,'kg'],
 ]);
 for (const [text, productText] of [
   ['mujhko do kilo chawal chahiye', 'do kilo chawal'],
   ['मुझको दो पारले जी पैकेट चाहिए', 'दो पारले जी पैकेट'],
   ['मुझे एक चाहिए साबुन', 'एक चाहिए साबुन'],
   ['मुझे एक भी चाहिए साबुन', 'एक भी चाहिए साबुन'],
   ['दो किलो चावल नहीं चाहिए', 'दो किलो चावल नहीं चाहिए'],
   ['मुझको दो किलो रतनजोत तेल चाहिए', 'दो किलो रतनजोत तेल'],
 ]) assert.equal(partitionTranscript(text, conversation).productText, productText, text);
});

test('a named bill after an item uses catalogue identity for the boundary, without selecting the product', () => {
 const products = [{id:'suji',name:'Suji',baseUnit:'kg',price:45}];
 const index = createCatalogueLookup(products);
 const matcher = createVoiceProductMatcher(products);
 const conversation = {
   isProduct: (phrase: string) => index.exact(phrase).length > 0,
   hasProductIdentity: (phrase: string) => hasCompleteProductIdentity(matcher.match({name:phrase})),
 };
 assert.equal(conversation.isProduct('सूजी'),false);
 for (const text of [
   'आधा किलो सूजी राहुल शर्मा के नाम पर बिल बना दीजिए',
   'आधा किलो सूजी चाहिए राहुल शर्मा के नाम पर बिल बना दीजिए',
 ]) {
   const result = partitionTranscript(text,conversation);
   assert.deepEqual(result.customer,{name:'राहुल शर्मा'},text);
   assert.equal(result.productText,'आधा किलो सूजी',text);
 }
 const unitless = partitionTranscript('सूजी राहुल शर्मा के नाम पर बिल बना दीजिए',conversation);
 assert.deepEqual(unitless.customer,{name:'राहुल शर्मा'});
 assert.equal(unitless.productText,'सूजी');
 const unknown = partitionTranscript('दो किलो अज्ञात मसाला राहुल शर्मा के नाम पर बिल बना दीजिए',conversation);
 assert.deepEqual(unknown.customer,{});
 assert.match(unknown.productText,/अज्ञात मसाला/u);
});

test('polite prompts and requests to write a field are kept out of its value', () => {
 const conversation = {isProduct: () => false};
 for (const [text,customer,productText] of [
   ['नाम पर बिल बना दीजिए',{},''],
   ['भैया एक काम कीजिए राहुल शर्मा के नाम पर बिल बना दीजिएगा और सूजी दो किलो',{name:'राहुल शर्मा'},'सूजी दो किलो'],
   ['ग्राहक का नाम लिख दीजिए राहुल शर्मा और दो किलो सूजी',{name:'राहुल शर्मा'},'दो किलो सूजी'],
   ['पता सुरगांव जोशी लिख दीजिएगा फिर दो किलो नमक',{address:'सुरगांव जोशी'},'दो किलो नमक'],
   ['एड्रेस में लिख दीजिएगा सुरगांव जोशी',{address:'सुरगांव जोशी'},''],
   ['पता मकान 22 शांति नगर लिख दीजिए',{address:'मकान 22 शांति नगर'},''],
 ] as const) {
   const result = partitionTranscript(text,conversation);
   assert.deepEqual(result.customer,customer,text);
   assert.equal(result.productText,productText,text);
 }
});

test('a pause or filler between a product and quantity preserves each spoken amount', () => {
 const conversation = {isProduct: (phrase: string) => phrase === 'चावल'};
 for (const phrase of ['नमक चाहिए तो दो किलो','नमक चाहिए न दो किलो','नमक चाहिए, हाँ जी दो किलो',
   'नमक चाहिए, मतलब दो किलो','नमक चाहिए दो किलो डाल दीजिए']) {
   const result = partitionTranscript(`${phrase} और चावल चाहिए तीन किलो और पोहा चाहिए दो पैकेट`,conversation);
   assert.deepEqual(parseVoiceItems(result.productText).map(item=>[item.name,item.quantity,item.unit]), [
     ['नमक',2,'kg'],['चावल',3,'kg'],['पोहा',2,'pc'],
   ],phrase);
 }
 assert.equal(partitionTranscript('नमक चाहिए तो दो किलो और चावल नहीं चाहिए',conversation).productText,'नमक दो किलो और चावल नहीं चाहिए');
 assert.equal(partitionTranscript('नमक नहीं चाहिए दो किलो',conversation).productText,'नमक नहीं चाहिए दो किलो');
});

test('a repeated named bill request ties phone and address to the same customer with or without punctuation', () => {
 const conversation = {isProduct: (phrase: string) => ['चावल','सूजी'].includes(phrase)};
 const spoken = '1 kg चावल, 2 kg सूजी। निखिल के नाम से बिल बनाना है और निखिल का फोन नंबर है 9876543210। निखिल का address है सुरगांव जोशी। इसका ना निखिल के नाम से पूरा एक बिल बना दो';
 const expected = {name:'निखिल', phone:'9876543210', address:'सुरगांव जोशी'};
 for (const transcript of [spoken, spoken.replace(/।/gu,''), spoken.replace(/[,।]/gu,'')]) {
   const result = partitionTranscript(transcript,conversation);
   assert.deepEqual(result.customer,expected);
   assert.deepEqual(parseVoiceItems(result.productText).map(item=>[item.name,item.quantity,item.unit]), [
     ['चावल',1,'kg'], ['सूजी',2,'kg'],
   ]);
 }
 const partial = partitionTranscript('सूजी निखिल के नाम से',conversation);
 assert.deepEqual(partial.customer,{name:'निखिल'});
 assert.equal(partial.productText,'सूजी');
 const followUp = partitionTranscript('निखिल के एड्रेस में डाल देना सुरगांव जोशी', {...conversation, customerName:'निखिल'});
 assert.deepEqual(followUp.customer,{address:'सुरगांव जोशी'});
 assert.equal(followUp.productText,'');
});

test('named fields can precede the order, and details from another customer require review', () => {
 const conversation = {isProduct: (phrase: string) => phrase === 'चावल'};
 const reordered = partitionTranscript('निखिल का address है सुरगांव जोशी निखिल का फोन नंबर है 9876543210 और 1 kg चावल', conversation);
 assert.deepEqual(reordered.customer,{name:'निखिल',phone:'9876543210',address:'सुरगांव जोशी'});
 assert.equal(reordered.productText,'1 kg चावल');
 const runOn = partitionTranscript('उसका पता मकान 22 कोलार रोड 1 kg चावल',conversation);
 assert.deepEqual(runOn.customer,{address:'मकान 22 कोलार रोड'});
 assert.equal(runOn.productText,'1 kg चावल');
 const conflict = partitionTranscript('राहुल का फोन 9876543210 और निखिल का पता सुरगांव जोशी',conversation);
 assert.deepEqual(conflict.customer,{});
 assert.equal(conflict.customerUnclear,true);
 assert.equal(conflict.productText,'');
 const anotherCustomer = partitionTranscript('राहुल का नंबर 9876543210',{...conversation,customerName:'निखिल'});
 assert.equal(anotherCustomer.customer.phone,undefined);
 assert.equal(anotherCustomer.customerUnclear,true);
 const conflictingSurnames = partitionTranscript('राहुल के नाम से बिल बनाओ और राहुल वर्मा का फोन 9876543210 और राहुल शर्मा का पता इंद्रपुरी भोपाल',conversation);
 assert.deepEqual(conflictingSurnames.customer,{});
 assert.equal(conflictingSurnames.customerUnclear,true);
 const anotherDraft = partitionTranscript('राहुल के नाम से बिल बनाना है और राहुल का फोन नंबर है 9876543210', {...conversation, customerName:'निखिल'});
 assert.deepEqual(anotherDraft.customer,{});
 assert.equal(anotherDraft.customerUnclear,true);
});
