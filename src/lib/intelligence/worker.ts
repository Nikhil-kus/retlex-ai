import { createAnalyzer, type CatalogueProduct, type BillContext } from './nlu';
import type { Memory, Provider } from './memory';
export type WorkerInput = {kind:'init';catalogue:CatalogueProduct[]} | {kind:'analyze';id:string;transcript:string;provider:Provider;memory:Memory;correction:boolean;context:BillContext};
let analyze:ReturnType<typeof createAnalyzer>|undefined;
const worker=globalThis as unknown as {onmessage:(event:MessageEvent<WorkerInput>)=>void;postMessage:(value:unknown)=>void};
worker.onmessage=({data})=>{
  try {
    if(data.kind==='init'){analyze=createAnalyzer(data.catalogue);return;}
    if(analyze)worker.postMessage({id:data.id,result:analyze(data.transcript,data.provider,data.memory,data.correction,data.context)});
  }catch{if(data.kind==='analyze')worker.postMessage({id:data.id,error:true});}
};
