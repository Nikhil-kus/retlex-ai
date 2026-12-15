import type { Memory } from './memory';
import { emptyMemory, validateMemory } from './memory';
const DB = 'retlex-intelligence-v1';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open(DB,1);
    req.onupgradeneeded = () => { if(!req.result.objectStoreNames.contains('memory')) req.result.createObjectStore('memory'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Memory unavailable'));
  });
}
export async function loadMemory(scope:string):Promise<Memory> {
  const db=await open();
  try { return await new Promise((resolve,reject) => {
    const req=db.transaction('memory','readonly').objectStore('memory').get(scope);
    req.onsuccess=()=>resolve(validateMemory(req.result,scope)); req.onerror=()=>reject(req.error);
  }); } finally { db.close(); }
}
// Atomic read-modify-write prevents cross-tab lost updates.
export async function updateMemory(scope:string, transform:(memory:Memory)=>Memory):Promise<Memory> {
  const db=await open();
  try { return await new Promise((resolve,reject) => {
    const tx=db.transaction('memory','readwrite'), store=tx.objectStore('memory'), req=store.get(scope);
    let next=emptyMemory(scope);
    req.onsuccess=()=>{ try { next=validateMemory(transform(validateMemory(req.result,scope)),scope); store.put(next,scope); } catch { tx.abort(); } };
    tx.oncomplete=()=>resolve(next); tx.onerror=tx.onabort=()=>reject(tx.error || new Error('Memory update aborted'));
  }); } finally { db.close(); }
}
export const resetMemory=(scope:string)=>updateMemory(scope,()=>emptyMemory(scope));
export const exportMemory=(scope:string)=>loadMemory(scope).then(m=>JSON.stringify(m));
export function importMemory(scope:string,json:string) {
  if(json.length>500000) return Promise.reject(new Error('Import too large'));
  const raw=JSON.parse(json);
  if(raw?.version!==1 || raw.scope!==scope) return Promise.reject(new Error('Different shop/account or schema'));
  return updateMemory(scope,()=>validateMemory(raw,scope));
}
