'use client';
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { useIntelligence } from './use-intelligence';
import { enableIntelligenceV2, type Flags } from './memory';
import type { Span } from './coordinator';
export type IntelligenceTrace={transcript:string;provider:string;productText:string;spans:Span[];primary:{name:string;productId?:string|null;quantity?:number;unit?:string;review:boolean}[];applied:string[];conflicts:string[];primaryMs:number;coordinatorMs:number};
export function IntelligenceControls({engine,busy=false,trace}:{engine:ReturnType<typeof useIntelligence>;busy?:boolean;trace?:IntelligenceTrace|null}) {
  const [message,setMessage]=useState('');
  const enableV2 = <button type="button" disabled={busy} onClick={()=>engine.changeFlags(enableIntelligenceV2(engine.flags))}
    className="rounded-md bg-indigo-600 px-3 py-2 font-semibold text-white disabled:opacity-50">Enable Intelligence v2</button>;
  if(!engine.flags.enabled)return <div className="rounded-lg border border-slate-200 bg-white p-2 text-slate-900">
    <p className="font-semibold">Retlex Intelligence v2</p>
    <p className="my-1 text-slate-600">Try customer draft details and product suggestions from speech. Review the draft before saving.</p>
    {enableV2}
  </div>;
  const toggle=(key:keyof Flags)=>engine.changeFlags({...engine.flags,[key]:!engine.flags[key]});
  const controls:Array<[keyof Flags,string]>=[['shadow','Shadow only'],['learning','Learn after saved bills'],['correction','Learned speech corrections'],['nlu','Local language analysis'],['assistance','Show suggestions'],['contextual','Contextual model (v2)'],['knowledge','Indian product knowledge'],['customerExtraction','Customer draft extraction'],['productCoordination','Coordinate product instructions']];
  return <details className="text-xs mx-3 my-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-800">
    <summary className="cursor-pointer font-semibold text-slate-900">Retlex Intelligence • {engine.flags.contextual ? 'v2' : 'v1'} {engine.flags.shadow?'(shadow)':'(on)'} {engine.scope?'':'(sign in required)'}</summary>
    {!engine.flags.contextual && <div className="mt-2">{enableV2}</div>}
    <div className="flex flex-wrap gap-2 py-2">
      {controls.map(([key,label])=><label key={key}><input type="checkbox" disabled={busy} checked={engine.flags[key]} onChange={()=>toggle(key)}/> {label}</label>)}
      <span>Automatic billing: locked off</span>
      <span>Local analyses: {engine.metrics.completed}; last: {engine.metrics.lastMs.toFixed(1)} ms (worker compute); {engine.workerStatus}</span>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!engine.scope} onClick={()=>void engine.export().then(json=>{
        const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='retlex-intelligence-memory-v1.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }).catch(()=>setMessage('Export failed.'))}>Export memory</button>
      <label>Import memory <input type="file" disabled={!engine.scope} accept="application/json,.json" className="max-w-40" onChange={e=>{
        const file=e.target.files?.[0];if(!file||file.size>500000){setMessage('Choose a memory file under 500 KB.');return;}
        void file.text().then(json=>engine.import(json)).then(()=>setMessage('Imported.')).catch(()=>setMessage('Import failed: check shop, account and schema.'));
      }}/></label>
      <button type="button" disabled={!engine.scope} onClick={()=>{if(window.confirm('Reset learning for this shop and account only?'))void engine.reset().then(()=>setMessage('Memory reset.')).catch(()=>setMessage('Reset failed.'));}}>Reset memory</button>
      <button type="button" disabled={busy} onClick={()=>engine.changeFlags({...engine.flags,enabled:false})} className="font-semibold text-indigo-700">Turn off Intelligence</button>
    </div>
    <label className="block mt-2"><input type="checkbox" checked={engine.debug} onChange={()=>engine.setDebug(!engine.debug)}/> Developer debug (temporary, local)</label>
    {engine.debug && <div className="max-h-56 overflow-y-auto rounded bg-slate-100 p-2 break-words">
      <p>Worker/model: {engine.workerStatus}</p>
      {trace&&<><p>Original ({trace.provider}): {trace.transcript}</p><p>Product input: {trace.productText||'(none)'}</p>
        <p>Classified spans: {trace.spans.map(s=>s.kind+': '+(s.value||trace.transcript.slice(s.start,s.end))+' (explicit)').join(' / ')||'none'}</p>
        <p>Primary cards: {trace.primary.map(c=>c.name+' x '+c.quantity+' '+c.unit+(c.review?' (review)':'')).join(' / ')||'none'}</p>
        <p>Coordinator: populated {trace.applied.join(', ')||'none'}; preserved/uncertain {trace.conflicts.join(', ')||'none'}; {trace.primaryMs.toFixed(1)} ms primary; {trace.coordinatorMs.toFixed(1)} ms coordination</p></>}
      {engine.lastAnalysis?.contextualError&&<p>{engine.lastAnalysis.contextualError}</p>}
      {engine.lastAnalysis?.contextual&&<div>
        <p>Model {engine.lastAnalysis.contextual.modelVersion}, {engine.lastAnalysis.contextual.ms.toFixed(1)} ms inference, {engine.lastAnalysis.contextual.totalMs.toFixed(1)} ms with catalogue.</p>
        {engine.lastAnalysis.contextual.candidateDecisions?.length ? <p>
          Candidate analysis {engine.lastAnalysis.contextual.candidateAnalysisMs?.toFixed(1)} ms · {engine.lastAnalysis.contextual.candidateDecisions.map(d=>
            trace?.transcript.slice(d.start,d.end)+' '+d.role+' '+Math.round(d.confidence*100)+'% · '+d.reason).join(' / ')}
        </p> : null}
        <p>Contextual intents {engine.lastAnalysis.contextual.intents.map(i=>i.name+' '+Math.round(i.confidence*100)+'%').join(', ')}</p>
        <p>Contextual spans {engine.lastAnalysis.contextual.spans.map(s=>s.tag+' '+s.text+' '+Math.round(s.confidence*100)+'%').join(' / ')}</p>
        <p>Product evidence {engine.lastAnalysis.contextual.products.map(p=>p.text+' → '+p.candidates.map(c=>c.name+' ('+c.evidence+')').join(', ')).join(' / ')}</p>
      </div>}
      {engine.lastAnalysis&&<><p>NLU intent: {engine.lastAnalysis.intent.intent}; classifier margin {engine.lastAnalysis.intent.margin.toFixed(2)}; {engine.lastAnalysis.ms.toFixed(1)} ms</p><p>NLU entities: {JSON.stringify(engine.lastAnalysis.customer)}</p><p>Learned candidates: {engine.lastAnalysis.products.flatMap(p=>p.candidates.filter(c=>c.source==='learned').map(c=>c.name)).join(', ')||'none'}</p></>}
    </div>}
    {message&&<p role="status">{message}</p>}
  </details>;
}
export function IntelligencePreview({engine,revision}:{engine:ReturnType<typeof useIntelligence>;revision:string}){
  if(!engine.flags.enabled||engine.flags.shadow||!engine.flags.assistance||engine.preview?.key!==revision)return null;
  const a=engine.preview.analysis;
  const products=a.products.filter(p=>!engine.flags.contextual||p.kind!=='add'||p.candidates.length>0);
  if(!products.length&&!a.contextual?.products.some(p=>p.candidates.length)&&!Object.keys(a.customer).length&&!a.payment&&a.discount===undefined)return null;
  return <details className="group mt-2 rounded-xl border border-slate-200 bg-white">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm marker:content-none [&::-webkit-details-marker]:hidden">
      <span className="font-semibold text-slate-900">Intelligence suggestions</span>
      <span className="ml-auto shrink-0 text-xs text-slate-600">Review only</span>
      <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-slate-500 group-open:rotate-180" />
    </summary>
    <div className="space-y-1 break-words border-t border-slate-100 px-3 py-2 text-xs leading-5 text-slate-800">
      {a.conflict&&<p className="text-amber-800">Check suggestions against the current bill before applying changes.</p>}
      {products.map((p,i)=><p key={i}>{p.kind}: {p.quantity} {p.unit} • {p.candidates.map(c=>c.name).join(' / ')||p.spoken}</p>)}
      {a.contextual?.products.filter(p=>p.candidates.length).map((p,i)=><p key={'v2-'+i}>Contextual match {p.text} · {p.candidates.slice(0,3).map(c=>c.name).join(' / ')}</p>)}
      {a.customer.name&&<p>Customer: {a.customer.name}</p>}
      {a.customer.phone&&<p>Mobile: {a.customer.phone}</p>}
      {a.customer.address&&<p>Address: {a.customer.address}</p>}
      {a.discount!==undefined&&<p>Discount: ₹{a.discount}</p>}
      {a.payment&&<p>Payment: {a.payment.method}{a.payment.received!==undefined?' ₹'+a.payment.received:''}{a.payment.balanceCredit?' / balance credit':''}</p>}
    </div>
  </details>;
}
