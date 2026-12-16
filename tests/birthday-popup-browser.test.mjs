import assert from 'node:assert/strict';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {createServer} from 'vite';

const execFile=promisify(execFileCallback),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const browser=['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(candidate=>fs.existsSync(candidate));

test('employee birthday popup shows the first name and company once per IST day without age and respects reduced motion',{
 skip:!browser&&'Headless Edge or Chrome is not installed in this environment'
},async()=>{
 const server=await createServer({configFile:false,envDir:false,root,mode:'development',resolve:{alias:{'@organization-api':path.join(root,'src/data/organizationApi.real.js')}},server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false},appType:'mpa',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','lucide-react']}});
 const profile=await fs.promises.mkdtemp(path.join(os.tmpdir(),'teampulse-birthday-browser-'));
 try{
  await server.listen();const address=server.httpServer.address(),url=`http://127.0.0.1:${address.port}/tests/fixtures/birthday-popup.html`;
  const {stdout,stderr}=await execFile(browser,['--headless','--disable-gpu','--disable-extensions','--no-first-run','--no-default-browser-check','--disable-background-networking','--enable-logging=stderr','--timeout=20000','--virtual-time-budget=20000','--force-prefers-reduced-motion=reduce','--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND,MAP fonts.gstatic.com ~NOTFOUND',`--user-data-dir=${profile}`,'--dump-dom',url],{timeout:60000,maxBuffer:8*1024*1024,windowsHide:true});
  const encoded=stdout.match(/<body[^>]*data-test-result="([A-Za-z0-9+/=]+)"/i)?.[1];assert.ok(encoded,`browser fixture returned a result. ${stdout.slice(-1200)} ${stderr.slice(-800)}`);
  const result=JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.staysDismissed,true);assert.equal(result.dateHidden,true);
 }finally{await server.close();await fs.promises.rm(profile,{recursive:true,force:true});}
});
