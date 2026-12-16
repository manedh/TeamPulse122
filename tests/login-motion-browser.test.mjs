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

async function checkViewport(server,width,reducedMotion=false){
 const profile=await fs.promises.mkdtemp(path.join(os.tmpdir(),'teampulse-login-motion-'));
 try{
  const address=server.httpServer.address(),url=`http://127.0.0.1:${address.port}/tests/fixtures/login-motion.html`;
  const args=['--headless','--disable-gpu','--disable-extensions','--no-first-run','--no-default-browser-check','--disable-background-networking','--enable-logging=stderr','--timeout=20000','--virtual-time-budget=20000',`--window-size=${width},900`,'--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND,MAP fonts.gstatic.com ~NOTFOUND',`--user-data-dir=${profile}`];
  if(reducedMotion)args.push('--force-prefers-reduced-motion=reduce');args.push('--dump-dom',url);
  const {stdout,stderr}=await execFile(browser,args,{timeout:60000,maxBuffer:8*1024*1024,windowsHide:true});
  const encoded=stdout.match(/<body[^>]*data-test-result="([A-Za-z0-9+/=]+)"/i)?.[1];assert.ok(encoded,`login browser fixture returned its result. ${stdout.slice(-1200)} ${stderr.slice(-800)}`);
  return JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));
 }finally{await fs.promises.rm(profile,{recursive:true,force:true});}
}

test('existing login flow and company registration link remain usable with responsive, reduced-motion-safe enhancement',{
 skip:!browser&&'Headless Edge or Chrome is not installed in this environment'
},async()=>{
 const server=await createServer({configFile:false,envDir:false,root,mode:'development',resolve:{alias:{'@organization-api':path.join(root,'src/data/organizationApi.real.js')}},server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false},appType:'mpa',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','lucide-react']}});
 try{
  await server.listen();const desktop=await checkViewport(server,1280),mobile=await checkViewport(server,390,true);
  assert.equal(desktop.ok,true,JSON.stringify(desktop));assert.equal(desktop.loginTransition,true);assert.equal(desktop.accountRegistration,true);assert.equal(desktop.companyRegistrationHref,'/register-company');assert.equal(desktop.characterLoaded,true);assert.equal(desktop.characterAnimation,'auth-character-float');assert.equal(desktop.noCharacterTextOverlap,true);
  assert.equal(mobile.ok,true,JSON.stringify(mobile));assert.equal(mobile.storyHidden,true);assert.equal(mobile.loginVisible,true);assert.equal(mobile.noHorizontalOverflow,true);assert.equal(mobile.reducedMotion,true);assert.equal(mobile.loginAnimation,'none');
 }finally{await server.close();}
});
