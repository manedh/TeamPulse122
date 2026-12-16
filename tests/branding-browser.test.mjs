import assert from 'node:assert/strict';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {createServer} from 'vite';

const execFile=promisify(execFileCallback);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const browserCandidates=[
 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const browser=browserCandidates.find(candidate=>fs.existsSync(candidate));
function asRgb(value){
 const hex=String(value).trim().replace(/^#/,'');assert.match(hex,/^[0-9a-f]{6}$/i);
 return `rgb(${parseInt(hex.slice(0,2),16)}, ${parseInt(hex.slice(2,4),16)}, ${parseInt(hex.slice(4,6),16)})`;
}

async function runBrowser(server,saveMode){
 const profile=await fs.promises.mkdtemp(path.join(os.tmpdir(),'teampulse-branding-browser-'));
 try{
  const address=server.httpServer.address(),url=`http://127.0.0.1:${address.port}/tests/fixtures/branding-browser.html?save=${saveMode}`;
  const {stdout,stderr}=await execFile(browser,[
   '--headless','--disable-gpu','--disable-extensions','--no-first-run','--no-default-browser-check','--disable-background-networking','--enable-logging=stderr','--timeout=20000','--virtual-time-budget=20000',
   '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND,MAP fonts.gstatic.com ~NOTFOUND',
   `--user-data-dir=${profile}`,'--dump-dom',url
  ],{timeout:60000,maxBuffer:8*1024*1024,windowsHide:true});
  const encoded=stdout.match(/<body[^>]*data-test-result="([A-Za-z0-9+/=]+)"/i)?.[1];
  assert.ok(encoded,`browser fixture returned its result attribute. Browser output: ${stdout.slice(-1500)} Browser logs: ${stderr.slice(-1500)}`);
  return JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));
 }finally{await fs.promises.rm(profile,{recursive:true,force:true});}
}

test('real Overview and branding UI handle pending Meet links, logo extraction, saved theme and dark mode',{
 skip:!browser&&'Headless Edge or Chrome is not installed in this environment'
},async()=>{
 const server=await createServer({
  configFile:false,envDir:false,root,mode:'development',
  resolve:{alias:{'@organization-api':path.join(root,'src/data/organizationApi.real.js')}},
  server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false},appType:'mpa',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','lucide-react']}
 });
 try{
  await server.listen();
  const success=await runBrowser(server,'success');
  assert.equal(success.ok,true,JSON.stringify(success));
  assert.deepEqual(success.checks.dashboardCards,['Morning meeting','EOD meeting']);
  assert.equal(success.checks.pendingStatuses,2);assert.equal(success.checks.pendingJoins,0);
  assert.equal(success.checks.mode,'AUTO');assert.match(success.checks.autoPrimary,/^#[0-9a-f]{6}$/i);assert.match(success.checks.autoSecondary,/^#[0-9a-f]{6}$/i);
  assert.notEqual(success.checks.autoSecondary.toLowerCase(),'#0b1f44','red and black logo was used to derive a distinct dark palette');
  assert.equal(success.checks.savePayload.themeMode,'AUTO');assert.match(success.checks.successMessage,/Branding saved successfully/);
  assert.equal(success.checks.joinHrefs.length,2);assert.ok(success.checks.joinHrefs.every(url=>url.startsWith('https://meet.google.com/')));
  for(const mode of ['light','dark']){
   assert.equal(success.checks[mode].accent,asRgb(success.checks[mode].accentToken),`${mode} Dashboard icons use the organization accent`);
   assert.equal(success.checks[mode].meetingBorder,asRgb(success.checks[mode].meetingBorderToken),`${mode} meeting card uses the organization palette`);
   assert.ok(success.checks[mode].organizationText>=4.5,`${mode} organization name remains readable in the header`);
  }

  const failure=await runBrowser(server,'fail');
  assert.equal(failure.ok,true,JSON.stringify(failure));
  assert.match(failure.checks.failureMessage,/Unable to save branding: TEST_SAVE_REJECTED/);
  assert.equal(failure.checks.saveButtonRestored,true,'a failed save restores the usable button');
  assert.equal(failure.checks.savePayload.themeMode,'AUTO');
 }finally{await server.close();}
});
