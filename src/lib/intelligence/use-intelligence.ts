'use client';
import { useEffect,useRef,useState } from 'react';
import { defaults,flagKey,readFlags,enableIntelligenceV2,scopeKey,emptyMemory,safeWord,learn,preferenceScores,rankExisting,evidenceKey,finalEvidence,type Provider,type Flags,type EvidenceCard } from './memory';
import type { Analysis,CatalogueProduct,BillContext } from './nlu';
import type { WorkerInput } from './worker';
import type { CandidateTarget } from './v2/candidate-disposition';
import { learnedReviewCandidates } from './v2/catalogue-reconciliation';
import { canCorrectProductByVoice } from '../voice-review';
import { loadMemory,updateMemory,resetMemory,exportMemory,importMemory } from './storage';

type Card=EvidenceCard & {name?:string;confidence?:string;matchReason?:string;needsMatchReview?:boolean;parsedQty?:number;parsedUnit?:string;spokenWord?:string;sourceRawText?:string;requestedPrice?:number;packSize?:unknown;saleForm?:string;matchCandidates?:{id:string}[];matchCandidateDetails?:import('../voice-product-matcher').VoiceCandidate<{id:string}>[];[providerKey]?:Provider};
const providerKey:unique symbol=Symbol('retlex.intelligence.provider');
type Suggestions<T>={brandVariants:T[];sizeVariants:T[]};
export function useIntelligence(shopId:string,catalogue:CatalogueProduct[]) {
  const [flags,setFlags]=useState<Flags>(defaults);
  const [account,setAccount]=useState<string|null>(null);
  const [preview,setPreview]=useState<{key:string;analysis:Analysis}|null>(null);
  const scope=account?scopeKey({shopId,userId:account}):'';
  const live=useRef({scope:'',flags:defaults,memory:emptyMemory('')});
  const worker=useRef<Worker|null>(null);
  const pending=useRef<{id:string;key:string;timer:ReturnType<typeof setTimeout>;applyContext?:(analysis:Analysis)=>void}|null>(null);
  const indexed=useRef<CatalogueProduct[]|null>(null);
  const [memoryVersion,setMemoryVersion]=useState(0);
  const billId=useRef('');
  const [workerStatus,setWorkerStatus]=useState('idle');
  const [debug,setDebug]=useState(false);
  const [lastAnalysis,setLastAnalysis]=useState<Analysis|null>(null);
  const [metrics,setMetrics]=useState<{completed:number;lastMs:number}>({completed:0,lastMs:0});
  const clear=()=>{
    if(pending.current)clearTimeout(pending.current.timer);
    pending.current=null;
  };
  useEffect(()=>{
    try{
      const selected=new URLSearchParams(window.location.search).get('retlexIntelligence');
      let settings=readFlags(localStorage);
      if(selected==='v2-assist'||selected==='v2-shadow'){
        settings=enableIntelligenceV2(settings, selected==='v2-shadow');
      }else if(selected==='shadow'||selected==='assist'||selected==='off'){
        settings={...settings,enabled:selected!=='off',shadow:selected!=='assist',assistance:selected==='assist'};
      }
      setFlags(settings);
      if(selected) localStorage.setItem(flagKey,JSON.stringify(settings));
    }catch{}
  },[]);
  useEffect(()=>{
    if(!flags.enabled){setAccount(null);return;}
    let disposed=false, unsubscribe:(()=>void)|undefined;
    void Promise.all([import('firebase/auth'),import('../firebase')]).then(([auth,{db}])=>{
      if(disposed)return;
      unsubscribe=auth.onAuthStateChanged(auth.getAuth(db.app),user=>{
        live.current.scope='';live.current.memory=emptyMemory('');clear();worker.current?.terminate();worker.current=null;indexed.current=null;setPreview(null);setLastAnalysis(null);setWorkerStatus('idle');
        setAccount(user?.uid||null);
      });
    }).catch(()=>{});
    return()=>{disposed=true;unsubscribe?.();};
  },[flags.enabled]);
  useEffect(()=>{
    live.current={scope,flags,memory:emptyMemory(scope)};
    clear();worker.current?.terminate();worker.current=null;indexed.current=null;setPreview(null);setLastAnalysis(null);setWorkerStatus('idle');
    if(!scope||!flags.enabled)return;
    let canceled=false;
    void loadMemory(scope).then(memory=>{if(!canceled&&live.current.scope===scope){live.current.memory=memory;setMemoryVersion(v=>v+1);}}).catch(()=>{});
    return()=>{canceled=true;live.current.scope='';clear();worker.current?.terminate();worker.current=null;indexed.current=null;};
  },[scope,flags]);
  const observe=(transcript:string,provider:Provider,key:string,items:BillContext['items'],applyContext?:(analysis:Analysis)=>void,targets?:CandidateTarget[])=>{
    const current=live.current;
    clear();setPreview(null);
    if(!current.flags.enabled||!current.flags.nlu||!transcript.trim())return;
    if(transcript.length>2000){setWorkerStatus('utterance too long; original recognition preserved');return;}
    setWorkerStatus('analyzing');setLastAnalysis(null);
    const id=crypto.randomUUID();
    if(!billId.current)billId.current=crypto.randomUUID();
    const context:BillContext={billId:billId.current,utteranceId:id,items:items.slice(-100)};
    // Worker construction and catalogue projection happen outside original speech callbacks.
    const timer=setTimeout(()=>{
      if(live.current.scope===current.scope&&pending.current?.id===id){clear();worker.current?.terminate();worker.current=null;indexed.current=null;setWorkerStatus('worker timeout');}
    },current.flags.contextual ? 5000 : 2000);
    pending.current={id,key,timer,applyContext};
    setTimeout(()=>{
      if(pending.current?.id!==id||live.current.scope!==current.scope)return;
      try{
        if(!worker.current){
          const w=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
          worker.current=w;
          w.onmessage=({data}:MessageEvent<{id:string;result?:Analysis}>)=>{
            if(pending.current?.id!==data.id||live.current.scope!==current.scope)return;
            const {key:resultKey,applyContext:apply}=pending.current;clear();
            if(data.result){setMetrics(m=>({completed:m.completed+1,lastMs:data.result!.ms}));setLastAnalysis(data.result);setWorkerStatus('ready');}else setWorkerStatus('worker/model error');
            if(data.result&&live.current.flags.assistance&&!live.current.flags.shadow){
              setPreview({key:resultKey,analysis:data.result});
              if(live.current.flags.contextual && data.result.contextual) apply?.(data.result);
            }
          };
          w.onerror=()=>{setWorkerStatus('worker initialization error');clear();w.terminate();if(worker.current===w){worker.current=null;indexed.current=null;}};
        }
        if(indexed.current!==catalogue){
          const init:WorkerInput={kind:'init',catalogue:catalogue.slice(0,10000).map(p=>({id:p.id,name:p.name,localName:p.localName,localAliases:p.localAliases,baseUnit:p.baseUnit,baseQuantity:p.baseQuantity,packetWeight:p.packetWeight,packetUnit:p.packetUnit,price:p.price,category:p.category,stockQuantity:p.stockQuantity}))};
          worker.current.postMessage(init);indexed.current=catalogue;
        }
        const request:WorkerInput={kind:'analyze',id,transcript,provider,memory:live.current.memory,correction:current.flags.correction,context,contextual:current.flags.contextual,knowledge:current.flags.knowledge,targets};
        worker.current.postMessage(request);
      }catch{setWorkerStatus('worker dispatch error');clear();worker.current?.terminate();worker.current=null;indexed.current=null;}
    },0);
  };
  const markProvider=<T extends Card>(card:T,provider:Provider):T=>live.current.flags.enabled?{...card,[providerKey]:provider}:card;
  const mark=<T extends Card>(original:Card,chosen:T,method:'selection'|'hold'|'fallback',corrected?:string,provider:Provider='browser'):T=>{
    try{
      const current=live.current;
      if(!current.scope||!current.flags.enabled||!current.flags.learning||!chosen.productId)return chosen;
      const prior=original[evidenceKey], word=safeWord(prior?.word||original.spokenWord);
      if(!word)return chosen;
      return {...chosen,[providerKey]:original[providerKey]||provider,[evidenceKey]:{
        eventId:crypto.randomUUID(),scope:current.scope,provider:prior?.provider||original[providerKey]||provider,word,productId:chosen.productId,
        method:method==='selection' ? (prior?.method || (canCorrectProductByVoice(original) ? 'selection-correction' : 'selection')) : method,corrected:safeWord(corrected)||prior?.corrected,
        candidateIds:(original.matchCandidates||original.matchCandidateDetails?.map(c=>c.product)||[]).slice(0,12).map(c=>c.id),
        quantity:chosen.quantity,unit:chosen.unit,
      }};
    }catch{return chosen;}
  };
  const rank=(item:Card,suggestions:Suggestions<CatalogueProduct>,provider:Provider):Suggestions<CatalogueProduct>=>{
    try{
      const current=live.current;
      if(!current.scope||!current.flags.enabled||current.flags.shadow||!current.flags.assistance||!current.flags.learning)return suggestions;
      const explicit=Boolean(item.requestedPrice!==undefined||item.packSize||item.saleForm||/\b(?:bada|bade|chhota|small|large|family|jumbo|big)\b|बड़ा|छोटा|बड़े/u.test(item.sourceRawText||''));
      const recognitionProvider=item[providerKey]||provider;
      const word=item.spokenWord||'';
      const scores=preferenceScores(current.memory,recognitionProvider,word);
      const brandVariants=rankExisting(suggestions.brandVariants,scores,explicit);
      const sizeVariants=rankExisting(suggestions.sizeVariants,scores,explicit);
      if(explicit||!current.flags.contextual||!current.flags.correction||item.productId||!item.needsMatchReview){
        return {brandVariants,sizeVariants};
      }
      const confirmed=preferenceScores(current.memory,recognitionProvider,word,true);
      const learned=learnedReviewCandidates(catalogue,confirmed,[...brandVariants,...sizeVariants],
        item.parsedQty??item.quantity??1,item.parsedUnit??item.unit??'pc');
      return {brandVariants:[...learned,...brandVariants].slice(0,8),sizeVariants};
    }catch{return suggestions;}
  };
  // Capture before asynchronous save and verify scope again when receipt arrives.
  const capture=(cards:EvidenceCard[])=>{
    const current=live.current;
    if(!current.scope||!current.flags.enabled||!current.flags.learning)return null;
    return {scope:current.scope,evidence:finalEvidence(cards,current.scope),catalogue:new Set(catalogue.map(p=>p.id))};
  };
  const commit=(receiptId:string,captured:ReturnType<typeof capture>)=>{
    billId.current='';clear();setPreview(null);
    if(!captured||!captured.evidence.length||live.current.scope!==captured.scope||!live.current.flags.learning)return;
    void updateMemory(captured.scope,memory=>learn(memory,receiptId,captured.evidence,captured.catalogue)).then(memory=>{
      if(live.current.scope===captured.scope){live.current.memory=memory;setMemoryVersion(v=>v+1);}
    }).catch(()=>{});
  };
  const changeFlags=(next:Flags)=>{const safe={...next,automatic:false};live.current.flags=safe;setFlags(safe);try{localStorage.setItem(flagKey,JSON.stringify(safe));}catch{}};
  return {flags,scope,preview,metrics,workerStatus,debug,setDebug,lastAnalysis,isAssistanceEnabled:()=>live.current.flags.enabled&&live.current.flags.nlu&&live.current.flags.assistance&&!live.current.flags.shadow,observe,mark,markProvider,rank,capture,commit,memoryVersion,changeFlags,
    reset:async()=>{if(scope){const memory=await resetMemory(scope);if(live.current.scope===scope){live.current.memory=memory;setMemoryVersion(v=>v+1);}}},
    export:()=>scope?exportMemory(scope):Promise.reject(new Error('Sign in first')),
    import:async(json:string)=>{if(scope){const memory=await importMemory(scope,json);if(live.current.scope===scope){live.current.memory=memory;setMemoryVersion(v=>v+1);}}},
  };
}
