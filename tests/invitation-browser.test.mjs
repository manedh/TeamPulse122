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

async function runBrowser(server){
 const profile=await fs.promises.mkdtemp(path.join(os.tmpdir(),'teampulse-invitation-browser-'));
 try{
  const address=server.httpServer.address(),token='a'.repeat(96),url=`http://127.0.0.1:${address.port}/accept-invitation?token=${token}`;
  const {stdout,stderr}=await execFile(browser,[
   '--headless','--disable-gpu','--disable-extensions','--no-first-run','--no-default-browser-check','--disable-background-networking','--enable-logging=stderr','--timeout=20000','--virtual-time-budget=20000',
   '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND,MAP fonts.gstatic.com ~NOTFOUND',
   `--user-data-dir=${profile}`,'--dump-dom',url
  ],{timeout:60000,maxBuffer:8*1024*1024,windowsHide:true});
  const encoded=stdout.match(/<body[^>]*data-invitation-browser-result="([A-Za-z0-9+/=]+)"/i)?.[1];
  assert.ok(encoded,`browser did not finish the invitation flow. Browser output: ${stdout.slice(-1800)} Browser logs: ${stderr.slice(-1200)}`);
  return JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));
 }finally{await fs.promises.rm(profile,{recursive:true,force:true});}
}

test('real invitation acceptance redirects to login, then reaches the organization dashboard',{
 skip:!browser&&'Headless Edge or Chrome is not installed in this environment'
},async()=>{
 const browserMock=`<script>
  (()=>{
   const key='teampulse-invitation-browser-state';
   const read=()=>{try{return JSON.parse(sessionStorage.getItem(key)||'{}')}catch{return {}}};
   window.fetch=async(_url,options={})=>{
    const request=JSON.parse(options.body||'{}'),state=read(),action=request.action,payload=request.payload||{};
    state.calls=state.calls||[];state.calls.push({action,payload});
    const emptyDb={teamPresence:[],employees:[],projects:[],tasks:[],attendance:[],worklogs:[],leaves:[],announcements:[]};let data={};
    if(action==='getInvitation')data={companyName:'Invitation Test Org',logo:'',employeeName:'Invited Employee',email:'invitee@example.test',designation:'Analyst'};
    if(action==='acceptInvitation'){state.accepted=true;state.acceptPayload=payload;state.acceptResponseHadToken=false;data={user:{id:'invitee-1',name:'Invited Employee',email:'invitee@example.test',role:'Employee',status:'Active'},db:emptyDb,branding:{name:'Invitation Test Org',logo:''}};}
    if(action==='checkAccount')data={exists:true};
    if(action==='login'){state.loggedInAfterAcceptance=state.accepted===true;data={token:'browser-login-session-token',user:{id:'invitee-1',name:'Invited Employee',email:'invitee@example.test',role:'Employee',status:'Active'}};}
    if(action==='bootstrap')data={user:{id:'invitee-1',name:'Invited Employee',email:'invitee@example.test',role:'Employee',status:'Active'},db:emptyDb,branding:{name:'Invitation Test Org',logo:''},attendanceLocationVersion:1};
    if(action==='attendanceSnapshot')data={attendance:[],events:[],teamPresence:[],syncedAt:new Date().toISOString()};
    if(action==='messageSnapshot')data={messages:[],people:[]};
    if(action==='notificationSnapshot')data={items:[],unread:0,nextCursor:null,popups:[]};
    if(action==='listMeetings')data=[];
    sessionStorage.setItem(key,JSON.stringify(state));
    return new Response(JSON.stringify({ok:true,data}),{headers:{'Content-Type':'application/json'}});
   };
  })();
 </script>`;
 const injection=`${browserMock}<script type="module" src="/src/main.jsx"></script><script type="module" src="/tests/fixtures/invitation-browser.js"></script>`;
 const server=await createServer({
  configFile:false,envDir:false,root,mode:'development',appType:'spa',
  resolve:{alias:{'@organization-api':path.join(root,'src/data/organizationApi.real.js')}},
  plugins:[{name:'invitation-browser-test-fixture',transformIndexHtml(html){return html.replace('<script type="module" src="/src/main.jsx"></script>',injection);}}],
  css:{postcss:{plugins:[]}},
  server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false},
  optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','lucide-react']}
 });
 try{await server.listen();const result=await runBrowser(server);assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.checks.acceptanceTokenPresent,true);assert.equal(result.checks.acceptanceResponseHadToken,false);
  assert.equal(result.checks.redirectPath,'/');assert.equal(result.checks.redirectQuery,'?email=invitee%40example.test');assert.equal(result.checks.redirectHash,'');
  assert.equal(result.checks.loginVisible,true);assert.equal(result.checks.sessionBeforeLogin,false);
  assert.equal(result.checks.loginAfterAcceptance,true);assert.equal(result.checks.dashboardVisible,true);
  assert.deepEqual(result.actions.filter(action=>['getInvitation','acceptInvitation','checkAccount','login'].includes(action)),['getInvitation','acceptInvitation','login']);
 }finally{await server.close();}
});
