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

test('Admin and HR can permanently delete only cancelled or expired invitations',()=>{
 for(const email of ['admin@company.test','h@company.test']){
  const {b}=setup(email),created=invite(b,{...employee,email:'remove-'+email});assert.equal(created.ok,true);
  const id=created.data.invitation.id;
  assert.equal(b.call('deleteInvitation',{id}).ok,false,'pending invitation is protected');
  assert.equal(b.call('cancelInvitation',{id}).ok,true);
  const deleted=b.call('deleteInvitation',{id});assert.equal(deleted.ok,true,deleted.error);assert.equal(deleted.data.success,true);assert.equal(row(b,id),undefined);
  assert.ok(b.sheets.audit.slice(1).some(item=>item[b.sheets.audit[0].indexOf('action')]==='deleteInvitation'&&item[b.sheets.audit[0].indexOf('target')]===id));
 }
});

test('deletion refuses accepted invitations and is forbidden to non-managers',()=>{
 const {b,mail}=setup(),created=invite(b),id=created.data.invitation.id,token=emailedToken(mail[0]);
 assert.equal(b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'').ok,true);
 assert.equal(b.call('deleteInvitation',{id}).ok,false,'accepted invitation is protected');
 const employeeViewer=setup('e@company.test');
 assert.equal(employeeViewer.b.call('deleteInvitation',{id}).ok,false,'employee cannot delete invitations');
});

test('expired invitations can be deleted and UI exposes the action only for cancelled or expired status',async()=>{
 const {b}=setup(),id='expired-delete-test';
 b.sheets.invitations.push(b.schemas.invitations.map(key=>({id,employeeName:'Expired',email:'expired@example.test',role:'Employee',status:'Expired'}[key]||'')));
 assert.equal(b.call('deleteInvitation',{id}).ok,true);
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),employees=await readFile(path.join(root,'src/pages/Employees.jsx'),'utf8');
 assert.match(employees,/\['Cancelled','Expired'\]\.includes\(invitation\.status\).*deleteInvitation/s);
 assert.match(employees,/window\.confirm\('Delete this invitation permanently\?'\)/);
});

test('invitation links use the allowed frontend URL for localhost and the production Vercel app',()=>{
 for(const origin of ['http://localhost:5173','https://teampulse-multiple-org.vercel.app']){
  const {b,mail}=setup();b.properties.INVITATION_BASE_URL='https://script.google.com/macros/s/fallback/exec';
  const result=invite(b,{...employee,invitationBaseUrl:origin});assert.equal(result.ok,true);
  const link=mail[0].body.match(/Accept invitation and join TeamPulse: (\S+)/)?.[1];assert.ok(link);
  const parsed=new URL(link);assert.equal(parsed.origin,origin);assert.equal(parsed.pathname,'/accept-invitation');
  assert.equal(parsed.searchParams.get('token'),emailedToken(mail[0]));assert.equal(parsed.searchParams.has('page'),false);
  assert.equal(JSON.stringify(b.sheets.invitations).includes(origin),false,'frontend origin is not stored in invitation data');
 }
});

test('untrusted invitation origins fall back to the Apps Script route and resend uses the current allowed origin',()=>{
 const {b:resolver}=setup();
 for(const origin of ['https://attacker.example','https://teampulse-multiple-org.vercel.app.attacker.example','https://teampulse-multiple-org.vercel.app/path','http://localhost:0','http://localhost:65536'])assert.equal(resolver.ctx.invitationFrontendBase_(origin),'');
 const {b,mail}=setup(),created=invite(b,{...employee,invitationBaseUrl:'https://attacker.example'});
 assert.equal(created.ok,true);assert.match(mail[0].body,/https:\/\/script\.google\.com\/macros\/s\/test-deployment\/exec\?page=accept-invitation&token=/);
 const resend=b.call('resendInvitation',{id:created.data.invitation.id,invitationBaseUrl:'https://teampulse-multiple-org.vercel.app'});
 assert.equal(resend.ok,true);assert.equal(mail.length,2);
 const link=mail[1].body.match(/Accept invitation and join TeamPulse: (\S+)/)?.[1];assert.ok(link);
 assert.equal(new URL(link).href.startsWith('https://teampulse-multiple-org.vercel.app/accept-invitation?token='),true);
 assert.equal(b.call('cancelInvitation',{id:created.data.invitation.id,invitationBaseUrl:'https://teampulse-multiple-org.vercel.app'}).ok,false,'cancel does not accept URL fields');
});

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

 const accepted=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'');
 assert.equal(accepted.ok,true);
 assert.equal(accepted.data.user.email,employee.email);
 assert.equal(accepted.data.user.status,'Active');
 assert.equal(b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'').ok,false);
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
  if(state==='reused')assert.equal(b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'').ok,true);
  const result=b.call('getInvitation',{token},'');
  assert.equal(result.ok,false,state);
  assert.match(result.error,/invalid or expired/i,state);
  const accepted=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'');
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
 const sessionsBefore=b.sheets.sessions.length,tenantSessionsBefore=b.masterSheets.TenantSessions.length;
 const accepted=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'');
 assert.equal(accepted.ok,true);
 assert.equal(accepted.data.user.status,'Active');
 assert.equal(Object.hasOwn(accepted.data,'token'),false,'acceptance requires the new employee to sign in normally');
 assert.equal(b.sheets.sessions.length,sessionsBefore,'acceptance does not create a login session');
 assert.equal(b.masterSheets.TenantSessions.length,tenantSessionsBefore,'acceptance does not index an implicit login session');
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

test('acceptance rolls back every committed write after storage failures and allows one safe retry',()=>{
 for(const operation of ['OrgUsers mapping','employee creation','credential creation','invitation status update','audit write']){
  const {b,mail}=setup(),email=`rollback-${operation.replace(/\W+/g,'-').toLowerCase()}@example.test`;
  const created=b.call('inviteEmployee',{...employee,email},b.token);assert.equal(created.ok,true);
  const token=emailedToken(mail[0]),invitationId=created.data.invitation.id,originalInvitation=row(b,invitationId),originalHash=value(b,originalInvitation,'tokenHash');
  const append=b.ctx.appendRaw_,update=b.ctx.updateRaw_,ensure=b.ctx.ensureOrganizationUser_;let injected=false;
  if(operation==='OrgUsers mapping')b.ctx.ensureOrganizationUser_=function(...args){const result=ensure(...args);if(!injected){injected=true;throw Error('simulated commit acknowledgement failure');}return result;};
  if(['employee creation','credential creation','audit write'].includes(operation))b.ctx.appendRaw_=function(key,record){const result=append(key,record),match=operation==='employee creation'?key==='employees'&&record.email===email:operation==='credential creation'?key==='credentials'&&record.email===email:key==='audit'&&record.action==='acceptInvitation';if(match&&!injected){injected=true;throw Error('simulated commit acknowledgement failure');}return result;};
  if(operation==='invitation status update')b.ctx.updateRaw_=function(key,record){const result=update(key,record);if(key==='invitations'&&record.id===invitationId&&!injected){injected=true;throw Error('simulated commit acknowledgement failure');}return result;};
  const failed=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'');
  b.ctx.appendRaw_=append;b.ctx.updateRaw_=update;b.ctx.ensureOrganizationUser_=ensure;
  assert.equal(injected,true,operation);assert.equal(failed.ok,false,operation);assert.equal(failed.code,'INVITATION_STORAGE_FAILED',operation);
  assert.equal(b.sheets.employees.slice(1).filter(record=>record[b.sheets.employees[0].indexOf('email')]===email).length,0,operation);
  assert.equal(b.sheets.credentials.slice(1).filter(record=>record[b.sheets.credentials[0].indexOf('email')]===email).length,0,operation);
  assert.equal(b.masterSheets.OrgUsers.slice(1).filter(record=>record[0]===email).length,0,operation);
  assert.equal(b.sheets.audit.slice(1).filter(record=>record[b.sheets.audit[0].indexOf('action')]==='acceptInvitation').length,0,operation);
  assert.equal(value(b,row(b,invitationId),'status'),'Invited',operation);assert.equal(value(b,row(b,invitationId),'tokenHash'),originalHash,operation);
  const retry=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'');assert.equal(retry.ok,true,retry.error);
  const employees=b.sheets.employees.slice(1).filter(record=>record[b.sheets.employees[0].indexOf('email')]===email),credentials=b.sheets.credentials.slice(1).filter(record=>record[b.sheets.credentials[0].indexOf('email')]===email);
  assert.equal(employees.length,1,operation);assert.equal(credentials.length,1,operation);assert.equal(credentials[0][b.sheets.credentials[0].indexOf('employeeId')],employees[0][b.sheets.employees[0].indexOf('id')],operation);
  assert.equal(b.masterSheets.OrgUsers.slice(1).filter(record=>record[0]===email).length,1,operation);assert.equal(value(b,row(b,invitationId),'status'),'Accepted',operation);
  assert.equal(b.sheets.audit.slice(1).filter(record=>record[b.sheets.audit[0].indexOf('action')]==='acceptInvitation').length,1,operation);
 }
});

test('acceptance rollback preserves an organization mapping that existed before the attempt',()=>{
 const {b,mail}=setup(),email='mapped-invitee@example.test';b.addOrgUser(email,'org-1');
 const created=b.call('inviteEmployee',{...employee,email},b.token),token=emailedToken(mail[0]),append=b.ctx.appendRaw_;let failed=false;
 b.ctx.appendRaw_=function(key,record){const result=append(key,record);if(key==='employees'&&!failed){failed=true;throw Error('simulated commit acknowledgement failure');}return result;};
 const rejected=b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'');b.ctx.appendRaw_=append;
 assert.equal(rejected.ok,false);assert.equal(rejected.code,'INVITATION_STORAGE_FAILED');
 assert.equal(b.masterSheets.OrgUsers.slice(1).filter(record=>record[0]===email&&record[1]==='org-1').length,1);
 assert.equal(b.call('acceptInvitation',{token,newPassword:password,confirmPassword:password,employeeName:employee.employeeName,designation:employee.designation,dateOfBirth:'1990-06-15'},'').ok,true);
 assert.equal(b.masterSheets.OrgUsers.slice(1).filter(record=>record[0]===email&&record[1]==='org-1').length,1);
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
