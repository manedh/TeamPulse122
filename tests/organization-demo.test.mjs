import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {backend} from './helpers/backend.mjs';

const storage=new Map();
globalThis.sessionStorage={
 getItem:key=>storage.get(key)||null,
 setItem:(key,value)=>storage.set(key,String(value)),
 removeItem:key=>storage.delete(key)
};

const demo=await import('../src/data/organizationDemo.js');
const client=await import('../src/data/client.js');

test('organization registration creates a mock profile without retaining passwords',async()=>{
 const session=demo.registerDemoOrganization(null,{
  name:'Northwind Studio',email:'hello@northwind.example',contactPerson:'Sam Lee',
  contactNumber:'+1 555 0100',industry:'Design',address:'Remote',
  logo:'data:image/png;base64,AA==',adminName:'Sam Lee',adminEmail:'sam@northwind.example',
  password:'must-not-be-saved',confirmPassword:'must-not-be-saved'
 });
 assert.equal(session.activeOrganizationId,'northwind-studio');
 const organization=session.organizations.find(item=>item.id===session.activeOrganizationId);
 assert.equal(organization.logo,'data:image/png;base64,AA==');
 assert.equal('password' in organization,false);
 demo.saveDemoSession(session);
 assert.equal(storage.get(demo.demoSessionStorageKey).includes('must-not-be-saved'),false);
 demo.activateDemoWorkspace(session);
 const response=await client.request('bootstrap');
 assert.equal(response.user.name,'Sam Lee');
 assert.equal(response.db.projects.length,2);
 assert.equal(response.db.tasks.length,3);
});

test('demo workspaces isolate data by organization and restore it when switching back',async()=>{
 const initial=demo.createDemoSession();
 const gritznova=demo.selectDemoOrganization(initial,'gritznova');
 const original=(await client.request('bootstrap')).db;
 const selectedTask=original.tasks[0];
 await client.request('taskStatus',{id:selectedTask.id,status:'Completed'});
 const abc=demo.selectDemoOrganization(gritznova,'abc-technologies');
 const other=(await client.request('bootstrap')).db;
 assert.notEqual(other.employees[0].id,original.employees[0].id);
 assert.notEqual(other.projects[0].name,original.projects[0].name);
 const back=demo.selectDemoOrganization(abc,'gritznova');
 const restored=(await client.request('bootstrap')).db;
 assert.equal(restored.tasks.find(task=>task.id===selectedTask.id).status,'Completed');
 assert.equal(demo.getDemoWorkspace(back).organization.name,'GRITZNOVA');
});

test('organization Admin can manage local demo invitations without sending email',async()=>{
 const session=demo.createDemoSession(demo.getSampleOrganizations(),'gritznova');
 demo.activateDemoWorkspace(session);
 const invitation={employeeName:'Invited Teammate',email:'invitee@example.test',department:'Software Developer',designation:'Engineer',role:'Employee'};
 const created=await client.request('inviteEmployee',invitation);
 assert.equal(created.invitation.status,'Invited');
 assert.equal(created.invitation.organizationId,'gritznova');
 assert.equal('tokenHash' in created.invitation,false);
 assert.equal((await client.request('listInvitations')).invitations.length,1);

 const resent=await client.request('resendInvitation',{id:created.invitation.id});
 assert.equal(resent.invitation.status,'Invited');
 const cancelled=await client.request('cancelInvitation',{id:created.invitation.id});
 assert.equal(cancelled.invitation.status,'Cancelled');

 const otherOrganization=demo.selectDemoOrganization(session,'abc-technologies');
 assert.equal((await client.request('listInvitations')).invitations.length,0);
 demo.selectDemoOrganization(otherOrganization,'gritznova');
 assert.equal((await client.request('listInvitations')).invitations.length,1);
});

test('unsupported demo actions fail explicitly and do not call the real API',async()=>{
 demo.activateDemoWorkspace(demo.createDemoSession(demo.getSampleOrganizations(),'gritznova'));
 await assert.rejects(client.request('unknownBackendAction'),/does not support/);
 demo.deactivateDemoWorkspace();
});

test('disabling demo mode preserves the normal authenticated API request path',async()=>{
 demo.deactivateDemoWorkspace();
 const previousFetch=globalThis.fetch,previousWindow=globalThis.window;
 let sentBody;
 globalThis.window={};
 globalThis.fetch=async(url,options)=>{
  sentBody={url,body:JSON.parse(options.body)};
  return {json:async()=>({ok:true,data:{source:'existing-api'}})};
 };
 client.setSession('original-session');
 try{
  assert.deepEqual(await client.request('bootstrap'),{source:'existing-api'});
  assert.equal(sentBody.url,'/api/teampulse');
  assert.equal(sentBody.body.token,'original-session');
  for(const action of ['registerOrganization','verifyOrganizationOtp','resendOrganizationOtp','checkAccount','register','login','requestPasswordReset','verifyPasswordReset','resetPassword','getInvitation','acceptInvitation','platformLogin']){
   await client.request(action,{});assert.equal(sentBody.body.action,action);assert.equal('token' in sentBody.body,false);assert.equal('platformToken' in sentBody.body,false);
  }
 }finally{
  client.setSession('');
  globalThis.fetch=previousFetch;
  if(previousWindow===undefined)delete globalThis.window;
  else globalThis.window=previousWindow;
 }
});

test('unknown backend actions return the configured backend guidance',async()=>{
 demo.deactivateDemoWorkspace();
 const previousFetch=globalThis.fetch,previousWindow=globalThis.window;
 globalThis.window={};globalThis.fetch=async()=>({json:async()=>({ok:false,code:'UNKNOWN_ACTION',error:'The configured Apps Script backend does not recognise this action. Check the backend URL and deployment version.'})});
 try{await assert.rejects(client.request('unknownBackendAction'),/Check the backend URL and deployment version/);}
 finally{globalThis.fetch=previousFetch;if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;}
});

test('registration mail failures are surfaced to the caller and public request sends no stored token',async()=>{
 const previousFetch=globalThis.fetch,previousWindow=globalThis.window,b=backend();let sentBody;b.ctx.setupMaster();b.ctx.MailApp={getRemainingDailyQuota:()=>10,sendEmail:()=>{throw Error('Service invoked too many times for one day. private OTP 123456 private password private token');}};
 globalThis.window={};globalThis.fetch=async(_url,options)=>{sentBody=JSON.parse(options.body);return {json:async()=>b.ctx.api(sentBody)};};
 client.setSession('stale-tenant-session');
 try{
  await assert.rejects(client.request('registerOrganization',{name:'New Example Co',industry:'Technology',size:'11-50',email:'company@example.test',phone:'',address:'10 Main Street',country:'India',timezone:'Asia/Kolkata',adminName:'Taylor Admin',adminDesignation:'Director',adminEmail:'owner@example.test',password:'registration-pass-1',confirmPassword:'registration-pass-1',termsAccepted:true}),error=>error.message.includes('email sending limit has been reached')&&error.code==='MAIL_QUOTA');
  assert.equal('token' in sentBody,false);assert.equal('platformToken' in sentBody,false);assert.equal(b.masterSheets.Organizations.length,2);assert.equal(b.emails.length,0);
  const ui=await readFile('src/pages/OrganizationRegistration.jsx','utf8');assert.match(ui,/code:error\.code\|\|'UNKNOWN'/);assert.match(ui,/Reference: \{errors\.code\}/);assert.match(ui,/result\?\.sent===false&&!Number\(result\.retryAfterSeconds\)\)\{const error=Error/);assert.match(ui,/Resend code in \{seconds\}s/);assert.match(ui,/disabled=\{busy\|\|resendCooldown>0\}/);
 }
 finally{client.setSession('');globalThis.fetch=previousFetch;if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;}
});

test('unauthenticated responses clear only the matching session type',async()=>{
 const previousFetch=globalThis.fetch,previousWindow=globalThis.window;
 globalThis.window={};globalThis.fetch=async()=>({json:async()=>({ok:false,code:'UNAUTHENTICATED',error:'Your session has expired. Please log in again.'})});
 client.setSession('tenant-session');client.setPlatformSession('platform-session');
 try{
  await assert.rejects(client.request('platformSession'),/session has expired/);
  assert.equal(client.hasPlatformSession(),false);assert.equal(client.hasSession(),true);
  await assert.rejects(client.request('bootstrap'),/session has expired/);
  assert.equal(client.hasSession(),false);
 }finally{client.setSession('');client.setPlatformSession('');globalThis.fetch=previousFetch;if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;}
});
