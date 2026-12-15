import { build } from 'esbuild';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const scratch=mkdtempSync(join(tmpdir(),'retlex-intelligence-browser-'));
await build({entryPoints:['src/lib/intelligence/worker.ts'],bundle:true,minify:true,platform:'browser',outfile:join(scratch,'worker.js')});
await build({entryPoints:['scripts/intelligence-browser/check.ts'],bundle:true,minify:true,platform:'browser',outfile:join(scratch,'check.js')});
if(process.argv.includes('--file')){
 const safe=s=>s.replace(/<\/script/gi,'<\\/script');
 const html='<!doctype html><html><head><title>RUNNING</title></head><body><pre>RUNNING</pre><script id="worker-source" type="text/plain">'+safe(readFileSync(join(scratch,'worker.js'),'utf8'))+'</script><script>'+safe(readFileSync(join(scratch,'check.js'),'utf8'))+'</script></body></html>';
 const output=join(process.cwd(),'intelligence-browser-smoke.html');writeFileSync(output,html);console.log(output);process.exit(0);
}
const server=createServer((req,res)=>{
 if(req.url==='/worker.js'||req.url==='/check.js'){res.setHeader('Content-Type','application/javascript');res.end(readFileSync(join(scratch,req.url.slice(1))));}
 else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><title>RUNNING</title></head><body><pre>RUNNING</pre><script src="/check.js"></script></body></html>');}
});
await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve);});
if(process.argv.includes('--serve')){
 console.log('Local browser check: http://127.0.0.1:'+server.address().port);
}else try{
 const chrome=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
 if(!chrome)throw new Error('Browser executable not found');
 const url='http://127.0.0.1:'+server.address().port;
 const proc=spawn(chrome,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--user-data-dir='+join(scratch,'profile'),'--dump-dom','--virtual-time-budget=15000',url],{windowsHide:true});
 let out='',err='';proc.stdout.on('data',d=>out+=d);proc.stderr.on('data',d=>err+=d);
 const timer=setTimeout(()=>proc.kill(),25000);
 await new Promise((resolve,reject)=>{proc.on('error',reject);proc.on('close',resolve);});clearTimeout(timer);
 console.log('Worker bundled bytes:',statSync(join(scratch,'worker.js')).size);
 console.log(out);if(!out.includes('<title>PASS</title>')){console.error(err.slice(-2000));process.exitCode=1;}
}finally{server.close();}
