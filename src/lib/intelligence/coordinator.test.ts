import assert from 'node:assert/strict';
import {test} from 'node:test';
import {partitionTranscript,applyEmptyCustomer,type CustomerFields} from './coordinator';
import {createAnalyzer} from './nlu';
import {emptyMemory} from './memory';
import {catalogue} from './fixtures';
import {parseVoiceItems} from '../voice-parser';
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
