import assert from 'node:assert/strict';
import {test} from 'node:test';
import {NextRequest} from 'next/server';
import {proxy} from './proxy';

test('only the v2 preview forwards authenticated shop reads to the existing Retlex API',async({mock})=>{
  const env=[process.env.VERCEL_ENV,process.env.VERCEL_GIT_COMMIT_REF];
  const calls:{url:string;init:RequestInit|undefined}[]=[];
  mock.method(globalThis,'fetch',async(url:URL,init?:RequestInit)=>{
    calls.push({url:url.href,init});
    return Response.json({error:'Shop access denied.'},{status:403});
  });
  const req=(path:string,method='GET',authenticated=true)=>new NextRequest('https://preview.test'+path,
    {method,headers:authenticated?{Authorization:'Bearer abc.def.ghi',Cookie:'should-not-forward=1'}:{}});
  try{
    process.env.VERCEL_ENV='production';
    process.env.VERCEL_GIT_COMMIT_REF='retlex-intelligence-v2';
    assert.equal((await proxy(req('/api/shops'))).headers.get('x-middleware-next'),'1');
    process.env.VERCEL_ENV='preview';
    process.env.VERCEL_GIT_COMMIT_REF='another-preview';
    assert.equal((await proxy(req('/api/shops'))).headers.get('x-middleware-next'),'1');
    process.env.VERCEL_GIT_COMMIT_REF='retlex-intelligence-v2';
    assert.equal((await proxy(req('/api/shops','GET',false))).status,401);
    assert.equal((await proxy(req('/api/shops','POST'))).status,405);
    assert.equal((await proxy(req('/api/bills','POST'))).status,405);
    assert.equal((await proxy(req('/api/products/bulk-delete','POST'))).status,405);
    assert.equal((await proxy(req('/api/shops/other/logo'))).headers.get('x-middleware-next'),'1');
    assert.deepEqual(calls,[]);
    const response=await proxy(req('/api/products?shopId=existing-shop'));
    assert.equal(response.status,403);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(calls[0].url,'https://retlex.shop/api/products?shopId=existing-shop');
    assert.deepEqual(calls[0].init?.headers,{Authorization:'Bearer abc.def.ghi',Accept:'application/json'});
    assert.equal(calls[0].init?.redirect,'manual');
  }finally{
    for(const [index,key] of ['VERCEL_ENV','VERCEL_GIT_COMMIT_REF'].entries()){
      const original=env[index];
      if(original===undefined)delete process.env[key];else process.env[key]=original;
    }
  }
});
