import { createAnalyzer, type CatalogueProduct, type BillContext } from './nlu';
import type { Memory, Provider } from './memory';
import type { CandidateTarget } from './v2/candidate-disposition';

export type WorkerInput = {kind:'init'; catalogue:CatalogueProduct[]} | {
  kind:'analyze'; id:string; transcript:string; provider:Provider; memory:Memory; correction:boolean;
  context:BillContext; contextual?:boolean; knowledge?:boolean; targets?:CandidateTarget[];
};
let analyze:ReturnType<typeof createAnalyzer>|undefined;
let catalogue:CatalogueProduct[]=[];
let contextual:Promise<ReturnType<typeof import('./v2/analyzer').createContextualAnalyzer>>|undefined;
const worker=globalThis as unknown as {onmessage:(event:MessageEvent<WorkerInput>)=>void; postMessage:(value:unknown)=>void};

worker.onmessage=({data})=>{
  if(data.kind==='init'){
    catalogue=data.catalogue;
    analyze=createAnalyzer(catalogue);
    contextual=undefined;
    return;
  }
  const baseline=analyze;
  if(!baseline){worker.postMessage({id:data.id,error:true});return;}
  void (async()=>{
    try{
      const result=baseline(data.transcript,data.provider,data.memory,data.correction,data.context,Boolean(data.contextual));
      if(data.contextual){
        try{
          const currentCatalogue=catalogue;
          contextual??=import('./v2/analyzer').then(module=>module.createContextualAnalyzer(currentCatalogue));
          const infer=await contextual;
          result.contextual=await infer({text:data.transcript,provider:data.provider,phase:'final',
            billId:data.context.billId,utteranceId:data.context.utteranceId},data.memory,Boolean(data.knowledge),data.correction,data.targets);
        }catch{
          contextual=undefined;
          result.contextualError='Contextual model unavailable';
        }
      }
      worker.postMessage({id:data.id,result});
    }catch{worker.postMessage({id:data.id,error:true});}
  })();
};
