'use client';
import {useEffect,useState} from 'react';
import BillingWorkspace from '@/components/pages/BillingWorkspace';
import {catalogue} from '@/lib/intelligence/fixtures';
import {defaults,flagKey,scopeKey,emptyMemory,learn,preferenceScores} from '@/lib/intelligence/memory';
import {resetMemory,loadMemory,updateMemory} from '@/lib/intelligence/storage';
let queued='';
class SimulatedSpeech {
 lang='hi-IN'; continuous=true;interimResults=true;maxAlternatives=1;
 onresult?: (e:any)=>void;onend?:()=>void;onstart?:()=>void;
 start(){this.onstart?.();setTimeout(()=>this.onresult?.({results:[{0:{transcript:queued,confidence:.98},isFinal:true}]}),40);}
 stop(){this.onend?.();}
 abort(){this.onend?.();}
}
const store={id:'synthetic-preview-shop',name:'Synthetic test shop',mobile:'',address:'',qrCodeId:'fixture',businessType:{name:'Kirana'}};
const fixture={catalogue:catalogue.map(x=>({...x,stockQuantity:100,baseQuantity:x.baseQuantity||1,category:'Grocery',costPrice:1}))};
const cases=[
 {label:'Simple product',text:'Do kilo chawal',expected:{},items:[['rice',2,'kg']]},
 {label:'Name only',text:'Rahul Sharma ke naam se bill bana do',expected:{name:'Rahul Sharma'},items:[]},
 {label:'Address only',text:'Address Indrapuri Bhopal hai',expected:{address:'Indrapuri Bhopal'},items:[]},
 {label:'Mobile only',text:'Mobile number 9876543210 hai',expected:{phone:'9876543210'},items:[]},
 {label:'Mixed name, two products',text:'Bhaiya Rahul ke naam se bill bana do aur do kilo chawal aur ek kilo cheeni laga do',expected:{name:'Rahul'},items:[['rice',2,'kg'],['sugar',1,'kg']]},
 {label:'Filler only',text:'Arey bhaiya, haan theek hai',expected:{},items:[]},
 {label:'Genuine unknown',text:'Zorbix special',expected:{},items:[[null,1,'pc']]},
 {label:'Name, address and mobile',text:'Rahul Sharma ke naam se bill bana do aur address Indrapuri Bhopal hai aur mobile number 9876543210 hai',expected:{name:'Rahul Sharma',address:'Indrapuri Bhopal',phone:'9876543210'},items:[]},
];
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const snapshot=()=>{const raw=document.querySelector('#fixture-state')?.textContent;return raw?JSON.parse(raw):null;};
const waitFor=async(fn:()=>boolean,timeout=10000)=>{const start=performance.now();while(performance.now()-start<timeout){if(fn())return;await pause(25);}throw new Error('Timed out waiting for actual billing state');};
export default function ConversationLab(){
 const [key,setKey]=useState(0),[ready,setReady]=useState(false),[results,setResults]=useState<string[]>([]),[busy,setBusy]=useState(false);
 useEffect(()=>{
   Object.defineProperty(window,'SpeechRecognition',{configurable:true,writable:true,value:SimulatedSpeech});
   localStorage.setItem(flagKey,JSON.stringify({...defaults,enabled:true,shadow:false,assistance:true}));
   setReady(true);
 },[]);
 const run=async()=>{
   setBusy(true);setResults([]);const rows:string[]=[];
   for(const [index,c] of cases.entries()){
     try{
       queued=c.text;
       setKey(index+1);
       await pause(180);
       await waitFor(()=>Boolean(snapshot()?.enabled&&snapshot()?.scope));
       const button=document.querySelector<HTMLButtonElement>('#lab-workspace button[aria-pressed][aria-describedby]');
       if(!button)throw new Error('Primary mic button missing');
       const start=performance.now();
       button.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
       await pause(100);
       button.dispatchEvent(new KeyboardEvent('keyup',{key:' ',bubbles:true,cancelable:true}));
       await waitFor(()=>snapshot()?.metrics.completed>=1);
       const state=snapshot();const actual=state.review.map((x:any)=>[x.id??null,x.qty,x.unit]);
       if(JSON.stringify(actual)!==JSON.stringify(c.items))throw new Error('Expected cards '+JSON.stringify(c.items)+' got '+JSON.stringify(actual));
       for(const [field,value] of Object.entries(c.expected)){
         if(state.customer[field]!==value)throw new Error('Wrong draft field '+field+': '+state.customer[field]);
         const label=field==='name'?'Draft customer name':field==='phone'?'Draft mobile number':'Draft customer address';
         const input=document.querySelector<HTMLInputElement>('[aria-label="'+label+'"]');
         if(input?.value!==value)throw new Error('Draft field not rendered: '+field);
       }
       rows.push('PASS '+c.label+' — worker '+state.metrics.lastMs.toFixed(1)+' ms, transcript to verified UI '+(performance.now()-start).toFixed(1)+' ms');
     }catch(e){rows.push('FAIL '+c.label+': '+(e instanceof Error?e.message:String(e)));}
     setResults([...rows]);
   }
   try {
     const scope=scopeKey({shopId:'synthetic-storage',userId:'fixture-user'}),other=scopeKey({shopId:'synthetic-storage',userId:'other'});
     await resetMemory(scope);await resetMemory(other);
     const ids=new Set(['p5']);
     for(let i=1;i<=2;i++)await updateMemory(scope,m=>learn(m,'receipt-'+i,[{eventId:'event-'+i,scope,provider:'browser',word:'parle g',productId:'p5',method:'selection',candidateIds:[]}],ids));
     const loaded=await loadMemory(scope);
     if(!preferenceScores(loaded,'browser','parle g').has('p5')||(await loadMemory(other)).preferences.length)throw new Error('Memory ranking or account isolation failed');
     await resetMemory(scope);await resetMemory(other);
     rows.push('PASS real IndexedDB reopen, repeated preference ranking, account isolation');
   } catch(e){rows.push('FAIL IndexedDB: '+String(e));}
   setResults([...rows]);setBusy(false);
 };
 return <main className="h-screen w-full flex flex-col overflow-hidden"><section className="shrink-0 p-2 border-b bg-white text-xs">
   <h1 className="font-bold">Conversation browser lab — synthetic only, no production reads/saves</h1>
   <button disabled={!ready||busy} onClick={()=>void run()} className="rounded bg-indigo-600 text-white p-2">Run 8 live component checks</button>
   <pre id="lab-results" className="max-h-44 overflow-auto whitespace-pre-wrap">{results.join('\n')||'Ready'}</pre>
 </section><div id="lab-workspace" className="flex-1 min-h-0 overflow-hidden">{ready&&<BillingWorkspace key={key} initialShop={store} testFixture={fixture}/>}</div></main>;
}
