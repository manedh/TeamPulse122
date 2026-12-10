import {test} from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {backend} from './helpers/backend.mjs';

const employee={employeeName:'Invited Teammate',email:'invitee@example.test',department:'Software Developer',designation:'Engineer',role:'Employee'};
const password='Invited teammate password 2026!';
const headers=b=>b.sheets.invitations[0];
const row=(b,id)=>b.sheets.invitations.slice(1).find(item=>item[headers(b).indexOf('id')]===id);
const value=(b,item,key)=>item[headers(b).indexOf(key)];

function setup(email='admin@company.test'){
 const b=backend(email),mail=[];
 b.ctx.MailApp={getRemainingDailyQuota:()=>100,sendEmail:message=>mail.push(message)};
 b.ctx.ScriptApp={getService:()=>({getUrl:()=> 'https://script.google.com/macros/s/test-deployment/exec'})};
 return {b,mail};
}

function invite(b,record=employee,token=b.token){return b.call('inviteEmployee',record,token);}
function emailedToken(message){
 const match=(message.htmlBody||'').match(/(?:[?&]|&amp;)token=([a-f0-9]{64,})/);
 assert.ok(match,'invitation email should contain the one-time token in its query');
 return match[1];
}

test('only Admin can invite HR or Admin; Employee cannot invite anyone',()=>{
 const hr=setup('h@company.test');
 assert.equal(invite(hr.b,{...employee,role:'HR'}).ok,false);
 assert.equal(invite(hr.b,{...employee,role:'Admin'}).ok,false);
 assert.equal(hr.mail.length,0);

 const employeeUser=setup('e@company.test');
 assert.equal(invite(employeeUser.b).ok,false);
 assert.equal(employeeUser.mail.length,0);

 const admin=setup();
 assert.equal(invite(admin.b,{...employee,role:'HR'}).ok,true);
 assert.equal(invite(admin.b,{...employee,email:'another@example.test',role:'Admin'}).ok,true);
});

test('invitation token is stored only as a hash and can be accepted only once',()=>{
 const {b,mail}=setup(),created=invite(b);
 assert.equal(created.ok,true);
 assert.equal(mail.length,1);
 const token=emailedToken(mail[0]),record=row(b,created.data.invitation.id);
 assert.equal(token.length,96);
 assert.equal(value(b,record,'tokenHash').length,64);
 assert.notEqual(value(b,record,'tokenHash'),token);
 assert.equal(JSON.stringify(b.sheets).includes(token),false);

 const accepted=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password},'');
 assert.equal(accepted.ok,true);
 assert.equal(accepted.data.user.email,employee.email);
 assert.equal(accepted.data.user.status,'Active');
 assert.equal(b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password},'').ok,false);
 const credential=b.sheets.credentials.find(item=>item[b.sheets.credentials[0].indexOf('email')]===employee.email);
 assert.match(credential[b.sheets.credentials[0].indexOf('passwordHash')],/^\$2b\$12\$/);
 assert.equal(bcrypt.compareSync(password,credential[b.sheets.credentials[0].indexOf('passwordHash')]),true);
 assert.equal(value(b,row(b,created.data.invitation.id),'status'),'Accepted');
});

test('expired, cancelled, forged, and reused invitation tokens are rejected generically',()=>{
 for(const state of ['expired','cancelled','forged','reused']){
  const {b,mail}=setup();
  const created=invite(b);
  assert.equal(created.ok,true);
  let token=emailedToken(mail[0]);
  const invitation=row(b,created.data.invitation.id);
  if(state==='expired')invitation[headers(b).indexOf('expires')]=new Date(Date.now()-1).toISOString();
  if(state==='cancelled')assert.equal(b.call('cancelInvitation',{id:created.data.invitation.id}).ok,true);
  if(state==='forged')token=token.slice(0,-1)+(token.endsWith('0')?'1':'0');
  if(state==='reused')assert.equal(b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password},'').ok,true);
  const result=b.call('getInvitation',{token},'');
  assert.equal(result.ok,false,state);
  assert.match(result.error,/invalid or expired/i,state);
  const accepted=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password},'');
  assert.equal(accepted.ok,false,state);
  assert.match(accepted.error,/invalid or expired/i,state);
 }
});

test('resending replaces the token and invalidates the previously emailed link',()=>{
 const {b,mail}=setup(),created=invite(b);
 const oldToken=emailedToken(mail[0]),id=created.data.invitation.id;
 const resent=b.call('resendInvitation',{id});
 assert.equal(resent.ok,true);
 assert.equal(mail.length,2);
 const newToken=emailedToken(mail[1]);
 assert.notEqual(newToken,oldToken);
 assert.equal(b.call('getInvitation',{token:oldToken},'').ok,false);
 assert.equal(b.call('getInvitation',{token:newToken},'').ok,true);
 assert.equal(value(b,row(b,id),'status'),'Invited');
});

test('invitation email uses the company template and contains no password',()=>{
 const {b,mail}=setup(),before=Date.now(),created=invite(b);
 const invitation=created.data.invitation,message=mail[0],expires=Date.parse(invitation.expires);
 assert.equal(message.subject,'Invitation to join TeamPulse - Sawai Associates');
 assert.equal(message.to,employee.email);
 assert.match(message.htmlBody,/Hello Invited Teammate/);
 assert.match(message.htmlBody,/a invited you to join Sawai Associates/);
 assert.match(message.htmlBody,/Accept invitation and join TeamPulse/);
 assert.match(message.htmlBody,/expires in 7 days/i);
 assert.match(message.body,/ignore this email if it was not meant for you/i);
 assert.match(message.htmlBody,/background:#fdf2f8/);
 assert.equal(message.name,'TeamPulse');
 assert.ok(expires>=before+7*86400000-1000&&expires<=before+7*86400000+1000);
 assert.equal(message.body.includes(password),false);
 assert.doesNotMatch(message.body+' '+message.htmlBody,/\b(?:OTP|verification code|password)\b/i);
 assert.equal(JSON.stringify(b.sheets.audit).includes(emailedToken(message)),false);
});

test('active employee email is rejected without disclosing whether an account exists',()=>{
 const {b}=setup();
 const result=invite(b,{...employee,email:'e@company.test'});
 assert.equal(result.ok,false);
 assert.match(result.error,/email address cannot be invited/i);
 assert.equal(b.sheets.invitations.length,1);
});

test('bootstrap never exposes invitation records or token hashes',()=>{
 const {b}=setup();
 assert.equal(invite(b).ok,true);
 const response=b.call('bootstrap');
 assert.equal(response.ok,true);
 assert.equal(response.data.db.invitations,undefined);
 assert.equal(JSON.stringify(response).includes(value(b,b.sheets.invitations[1],'tokenHash')),false);
});

test('pending email uniqueness and per-user/per-email rate limits are enforced',()=>{
 const {b}=setup();
 assert.equal(invite(b).ok,true);
 assert.equal(invite(b).ok,false);
 const distinctEmails=Array.from({length:11},(_,index)=>({...employee,email:`invitee-${index}@example.test`}));
 for(const record of distinctEmails)assert.equal(invite(b,record).ok,true);
 assert.ok(Object.keys(b.properties).some(key=>key.startsWith('INVITATION_RATE_USER_invite_')));
 assert.ok(Object.keys(b.properties).some(key=>key.startsWith('INVITATION_RATE_EMAIL_invite_')));
 assert.equal(Object.keys(b.properties).some(key=>key==='INVITATION_RATE_GLOBAL'),false);
});

test('email quota and transport failures return safe codes, log safely, and remain resendable',()=>{
 for(const failure of ['quota','permission','recipient','transport']){
  const {b,mail}=setup();
  if(failure==='quota')b.ctx.MailApp.getRemainingDailyQuota=()=>0;
  else b.ctx.MailApp.sendEmail=()=>{throw Error(failure==='permission'?'You do not have permission to send mail.':failure==='recipient'?'Invalid recipient address invitee@example.test':'mail transport unavailable token='+('a'.repeat(96)));};
  let generatedToken='';const originalToken=b.ctx.invitationToken_;b.ctx.invitationToken_=()=>{generatedToken=originalToken();return generatedToken;};
  const result=invite(b);
  assert.equal(result.ok,false);
  assert.match(result.error,/email/i);
  assert.equal(result.code,failure==='quota'?'INVITATION_QUOTA':failure==='permission'?'INVITATION_MAIL_PERMISSION':failure==='recipient'?'INVITATION_RECIPIENT_INVALID':'INVITATION_EMAIL_FAILED');
  assert.match(b.consoleErrors.join('\n'),new RegExp('code='+result.code+' exception=Error message='));
  const logs=b.consoleErrors.join('\n');for(const secret of [employee.email,generatedToken,value(b,b.sheets.invitations[1],'id')])assert.equal(logs.includes(secret),false,`invitation log must not include ${secret}`);
  assert.equal(b.sheets.invitations.length,2);
  assert.equal(value(b,b.sheets.invitations[1],'status'),'Invited');
  assert.equal(value(b,b.sheets.invitations[1],'tokenHash').length,64);
  b.ctx.MailApp.getRemainingDailyQuota=()=>100;
  b.ctx.MailApp.sendEmail=message=>mail.push(message);
  assert.equal(b.call('resendInvitation',{id:value(b,b.sheets.invitations[1],'id')}).ok,true);
  assert.equal(mail.length,1);
 }
});

test('invitation storage failure returns a safe Reference code and sends no mail',()=>{
 const {b,mail}=setup(),append=b.ctx.appendRaw_;b.ctx.appendRaw_=(collection,value)=>{if(collection==='invitations')throw Error('write failed for owner@example.test invitation-123456789012345678901234');return append(collection,value);};
 const result=invite(b);assert.equal(result.ok,false);assert.equal(result.code,'INVITATION_STORAGE_FAILED');assert.match(result.error,/could not be saved or updated/i);assert.equal(mail.length,0);
 const logs=b.consoleErrors.join('\n');assert.match(logs,/code=INVITATION_STORAGE_FAILED exception=Error message=/);assert.equal(logs.includes('owner@example.test'),false);assert.equal(logs.includes('invitation-123456789012345678901234'),false);
});

test('admin invitation and acceptance errors render their Reference code',async()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const [employees,accept]=await Promise.all([readFile(path.join(root,'src/pages/Employees.jsx'),'utf8'),readFile(path.join(root,'src/pages/AcceptInvitation.jsx'),'utf8')]);
 assert.match(employees,/Reference: \{code\}/);assert.match(accept,/Reference: \{code\}/);
});

test('accepting creates an active employee who can log in and punch in and out',()=>{
 const {b,mail}=setup(),created=invite(b);
 const token=emailedToken(mail[0]);
 const accepted=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password},'');
 assert.equal(accepted.ok,true);
 assert.equal(accepted.data.user.status,'Active');
 assert.ok(accepted.data.token);
 const login=b.call('login',{email:employee.email,password},'');
 assert.equal(login.ok,true);
 assert.equal(login.data.user.status,'Active');
 const punchIn=b.call('attendance',{kind:'in'},login.data.token);
 assert.equal(punchIn.ok,true);
 const punchOut=b.call('attendance',{kind:'out'},login.data.token);
 assert.equal(punchOut.ok,true);
 assert.ok(punchOut.data.db.attendance.some(item=>item.employeeId===accepted.data.user.id&&item.checkOut));
 assert.equal(value(b,row(b,created.data.invitation.id),'status'),'Accepted');
});

test('setup adds the invitations sheet idempotently without changing existing account sheets',()=>{
 const {b}=setup(),before=JSON.stringify(['employees','credentials','sessions','passwordResets'].map(key=>b.sheets[key]));
 delete b.sheets.invitations;
 vmSetup(b);
 assert.equal(Array.from(b.sheets.invitations[0]).join('|'),['id','employeeName','email','department','designation','role','tokenHash','expires','status','invitedBy','created','acceptedAt','organizationId'].join('|'));
 const created=JSON.stringify(['employees','credentials','sessions','passwordResets'].map(key=>b.sheets[key]));
 assert.equal(created,before);
 vmSetup(b);
 assert.equal(b.sheets.invitations.length,1);
 assert.equal(JSON.stringify(['employees','credentials','sessions','passwordResets'].map(key=>b.sheets[key])),before);
});

function vmSetup(b){return b.ctx.setup();}
