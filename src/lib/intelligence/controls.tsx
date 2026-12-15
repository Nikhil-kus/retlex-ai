'use client';
import { useState } from 'react';
import type { useIntelligence } from './use-intelligence';
import type { Flags } from './memory';
export function IntelligenceControls({engine,busy=false}:{engine:ReturnType<typeof useIntelligence>;busy?:boolean}) {
  const [message,setMessage]=useState('');
  if(!engine.flags.enabled)return <div className="rounded-lg border border-slate-200 bg-white p-2">
    <p className="font-semibold">Retlex Intelligence (experimental)</p>
    <p className="my-1 text-slate-600">Local review-only suggestions and learning from confirmed bills. Existing voice recognition stays unchanged.</p>
    <button type="button" disabled={busy} onClick={()=>engine.changeFlags({...engine.flags,enabled:true,shadow:false,assistance:true,automatic:false})}
      className="rounded-md bg-indigo-600 px-3 py-2 font-semibold text-white disabled:opacity-50">Enable Intelligence test</button>
  </div>;
  const toggle=(key:keyof Flags)=>engine.changeFlags({...engine.flags,[key]:!engine.flags[key]});
  const controls:Array<[keyof Flags,string]>=[['shadow','Shadow only'],['learning','Learn after saved bills'],['correction','Learned speech corrections'],['nlu','Local language analysis'],['assistance','Show suggestions']];
  return <details className="text-xs mx-3 my-1 rounded-lg border border-slate-200 px-2 py-1">
    <summary className="cursor-pointer font-semibold">Retlex Intelligence • {engine.flags.shadow?'Shadow':'Experimental assistance'} {engine.scope?'':'(sign in required)'}</summary>
    <div className="flex flex-wrap gap-2 py-2">
      {controls.map(([key,label])=><label key={key}><input type="checkbox" disabled={busy} checked={engine.flags[key]} onChange={()=>toggle(key)}/> {label}</label>)}
      <span>Automatic billing: locked off</span>
      <span>Local analyses: {engine.metrics.completed}; last: {engine.metrics.lastMs.toFixed(1)} ms (worker compute)</span>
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
      <button type="button" disabled={busy} onClick={()=>engine.changeFlags({...engine.flags,enabled:false})} className="font-semibold text-indigo-700">Disable engine</button>
    </div>
    {message&&<p role="status">{message}</p>}
  </details>;
}
export function IntelligencePreview({engine,revision}:{engine:ReturnType<typeof useIntelligence>;revision:string}){
  if(!engine.flags.enabled||engine.flags.shadow||!engine.flags.assistance||engine.preview?.key!==revision)return null;
  const a=engine.preview.analysis;
  if(!a.products.length&&!Object.keys(a.customer).length&&!a.payment&&a.discount===undefined)return null;
  return <div className="mx-4 my-1 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs">
    <p className="font-semibold">Intelligence suggestions — review only</p>
    {a.conflict&&<p className="text-amber-800">Check against the current bill. No changes have been applied.</p>}
    {a.products.map((p,i)=><p key={i}>{p.kind}: {p.quantity} {p.unit} • {p.candidates.map(c=>c.name).join(' / ')||p.spoken}</p>)}
    {a.customer.name&&<p>Customer: {a.customer.name}</p>}
    {a.customer.phone&&<p>Mobile: {a.customer.phone}</p>}
    {a.customer.address&&<p>Address: {a.customer.address}</p>}
    {a.discount!==undefined&&<p>Discount: ₹{a.discount}</p>}
    {a.payment&&<p>Payment: {a.payment.method}{a.payment.received!==undefined?' ₹'+a.payment.received:''}{a.payment.balanceCredit?' / balance credit':''}</p>}
  </div>;
}
