import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {test} from 'node:test';
import bcrypt from 'bcryptjs';
import {backend,password} from './helpers/backend.mjs';

const adminEmail='platform@example.test';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const register=(b,overrides={})=>b.call('registerOrganization',{
 name:'New Example Co',industry:'Technology',size:'11-50',email:'company@example.test',phone:'+1 555 555 0100',address:'10 Main Street',country:'India',timezone:'Asia/Kolkata',adminName:'Taylor Admin',adminDesignation:'Director',adminEmail:'owner@example.test',password:'registration-pass-1',confirmPassword:'registration-pass-1',termsAccepted:true,...overrides
},'');
function platform(b){
 b.ctx.setupMaster();
 b.masterSheets.PlatformAdmins.push(['platform-admin',adminEmail,bcrypt.hashSync(password,12),'Active',new Date().toISOString(),'']);
 const login=b.callPlatform('platformLogin',{email:adminEmail,password});
 assert.equal(login.ok,true,login.error);
 return login.data.token;
}
function otpFrom(b){const body=b.emails.at(-1)?.body||'';return body.match(/\b\d{6}\b/)?.[0];}
async function registerAndVerify(b,overrides={}){
 const sent=register(b,overrides);assert.equal(sent.ok,true,sent.error);
 const admin=overrides.adminEmail||'owner@example.test',verified=b.call('verifyOrganizationOtp',{email:admin,otp:otpFrom(b)},'');
 assert.equal(verified.ok,true,verified.error);return {id:b.masterSheets.Organizations.at(-1)[0],admin};
}

test('public registration validates fields, keeps OTP and password private, and creates only a Pending row after email verification',()=>{
 const b=backend();b.ctx.setupMaster();
 const invalid=register(b,{industry:'',termsAccepted:false});assert.equal(invalid.ok,false);
 assert.equal(b.masterSheets.Organizations.length,2);
 const sent=register(b);assert.equal(sent.ok,true);assert.equal(b.masterSheets.Organizations.length,2);
 const record=b.masterSheets.RegistrationRecords[1];assert.ok(record[13]);assert.notEqual(record[13],'registration-pass-1');assert.ok(record[14]);assert.ok(record[15]);assert.ok(record[16]);
 assert.equal(JSON.stringify(b.masterSheets.RegistrationRecords).includes('registration-pass-1'),false);
 const wrong=b.call('verifyOrganizationOtp',{email:'owner@example.test',otp:'000000'},'');assert.equal(wrong.ok,false);
 const correct=b.call('verifyOrganizationOtp',{email:'owner@example.test',otp:otpFrom(b)},'');assert.equal(correct.ok,true,correct.error);
 assert.equal(b.masterSheets.Organizations.at(-1)[9],'Pending');assert.equal(b.masterSheets.Organizations.length,3);
 assert.equal(b.masterSheets.OrgUsers.length,6);
});

test('public registration ignores expired tenant and platform session tokens',()=>{
 const b=backend();b.ctx.setupMaster();
 const base={name:'New Example Co',industry:'Technology',size:'11-50',email:'company@example.test',phone:'+1 555 555 0100',address:'10 Main Street',country:'India',timezone:'Asia/Kolkata',adminName:'Taylor Admin',adminDesignation:'Director',password:'registration-pass-1',confirmPassword:'registration-pass-1',termsAccepted:true};
 for(const [index,session] of ['tenant','platform'].entries()){
  const payload={...base,email:`company${index}@example.test`,adminEmail:`owner${index}@example.test`};
  const sent=b.ctx.api({action:'registerOrganization',payload,...(session==='tenant'?{token:'expired-tenant-token-'+ 'x'.repeat(40)}:{platformToken:'expired-platform-token-'+ 'y'.repeat(40)})});
  assert.equal(sent.ok,true,sent.error);
 }
 assert.equal(b.masterSheets.Organizations.length,2);
 assert.equal(b.masterSheets.RegistrationRecords.length,3);
 const unknown=b.call('unknownBackendAction',{},'expired-tenant-token-'+ 'z'.repeat(40));
 assert.equal(unknown.code,'UNKNOWN_ACTION');
 assert.match(unknown.error,/Check the backend URL and deployment version/);
});

test('email verification expires, caps attempts, and resend is rate limited',()=>{
 const expired=backend();expired.ctx.setupMaster();register(expired);const row=expired.masterSheets.RegistrationRecords[1];row[16]='2000-01-01T00:00:00.000Z';
 assert.match(expired.call('verifyOrganizationOtp',{email:'owner@example.test',otp:otpFrom(expired)},'').error,/invalid or expired/);
 const attempts=backend();attempts.ctx.setupMaster();register(attempts);const code=otpFrom(attempts);
 for(let index=0;index<5;index++)assert.equal(attempts.call('verifyOrganizationOtp',{email:'owner@example.test',otp:code==='000000'?'000001':'000000'},'').ok,false);
 assert.match(attempts.call('verifyOrganizationOtp',{email:'owner@example.test',otp:code},'').error,/Too many incorrect codes/);
 const resend=attempts.call('resendOrganizationOtp',{email:'owner@example.test'},'');assert.equal(resend.ok,true);assert.equal(resend.data.sent,false);assert.ok(resend.data.retryAfterSeconds>0&&resend.data.retryAfterSeconds<=60);
 assert.equal(attempts.emails.length,1,'one-minute resend limit does not send another message immediately');
});

test('email collisions do not claim that a code was sent and auth limits are per email',()=>{
 const b=backend();b.ctx.setupMaster();b.masterSheets.OrgUsers.push(['taken@example.test','org-1',new Date().toISOString()]);
 const result=register(b,{adminEmail:'taken@example.test'});assert.equal(result.ok,true);assert.equal(result.data.sent,false);assert.match(result.data.message,/could not start email verification/);assert.equal(b.emails.length,0);
 for(let i=0;i<10;i++)assert.doesNotThrow(()=>b.ctx.limitAuth_('testLimit','one@example.test'));
 assert.throws(()=>b.ctx.limitAuth_('testLimit','one@example.test'),/Too many requests/);
 assert.doesNotThrow(()=>b.ctx.limitAuth_('testLimit','two@example.test'));
});

test('mail service failures return a clear error, log only a safe reason, and create no Pending organization',()=>{
 const b=backend();b.ctx.setupMaster();b.ctx.MailApp={getRemainingDailyQuota:()=>10,sendEmail:()=>{throw Error('Service invoked too many times for one day: email. password=private-value token=private-value OTP=123456');}};
 const response=register(b);assert.equal(response.ok,false);assert.equal(response.code,'MAIL_QUOTA');assert.match(response.error,/email sending limit has been reached/);
 assert.equal(b.masterSheets.Organizations.length,2);assert.equal(b.emails.length,0);
 const headers=b.masterSheets.RegistrationRecords[0],record=b.masterSheets.RegistrationRecords[1];assert.equal(record[headers.indexOf('state')],'OTP_SEND_FAILED');assert.equal(record[headers.indexOf('otpHash')],'');
 const logs=b.consoleErrors.join('\n');assert.match(logs,/Registration OTP email failed \(MAIL_QUOTA\)/);for(const secret of ['private-value','123456'])assert.equal(logs.includes(secret),false);
});

test('mail failures are categorized without logging provider details',()=>{
 const b=backend();
 for(const [reason,code] of [['You do not have permission to send mail.','MAIL_PERMISSION'],['Invalid recipient address.','MAIL_INVALID_ADDRESS']]){const failure=b.ctx.registrationMailFailure_(Error(reason));assert.equal(failure.code,code);assert.match(failure.message,/email|mail|address/i);}
 assert.equal(b.consoleErrors.join('\n').includes('Invalid recipient address'),false);assert.equal(b.consoleErrors.join('\n').includes('permission to send'),false);
});

test('a later registration attempt resends an OTP for the same unfinished registration',()=>{
 const b=backend();b.ctx.setupMaster();const first=register(b);assert.equal(first.ok,true);assert.equal(first.data.sent,true);assert.equal(b.emails.length,1);
 const headers=b.masterSheets.RegistrationRecords[0],record=b.masterSheets.RegistrationRecords[1],previousHash=record[headers.indexOf('otpHash')];record[headers.indexOf('otpSentAt')]=new Date(Date.now()-61_000).toISOString();
 const second=register(b);assert.equal(second.ok,true,second.error);assert.equal(second.data.sent,true);assert.equal(b.emails.length,2);assert.notEqual(record[headers.indexOf('otpHash')],previousHash);assert.equal(b.masterSheets.Organizations.length,2);
});

test('registration reports the resend limit instead of pretending to send another code',()=>{
 const b=backend();b.ctx.setupMaster();register(b);const headers=b.masterSheets.RegistrationRecords[0],record=b.masterSheets.RegistrationRecords[1];record[headers.indexOf('otpSentAt')]=new Date(Date.now()-61_000).toISOString();record[headers.indexOf('resendCount')]=5;
 const retry=register(b);assert.equal(retry.ok,true);assert.equal(retry.data.sent,false);assert.equal(retry.data.code,'OTP_RESEND_LIMIT');assert.equal(b.emails.length,1);
});

test('logo server validation accepts supported signatures, rejects spoofed SVG, and bounds requests',()=>{
 const b=backend();b.ctx.setupMaster();
 const png=Buffer.from([137,80,78,71,13,10,26,10]).toString('base64');
 assert.equal(register(b,{logo:'data:image/png;base64,'+png}).ok,true);
 const spoofed=register(b,{adminEmail:'other@example.test',logo:'data:image/png;base64,'+Buffer.from('<svg>').toString('base64')});assert.match(spoofed.error,/does not match/);
 const oversized=register(b,{adminEmail:'big@example.test',logo:'data:image/webp;base64,'+'A'.repeat(29000)});assert.match(oversized.error,/32 KB|too large/i);
});

test('platform and tenant sessions are isolated and platform responses expose no tenant rows',()=>{
 const b=backend(),token=platform(b);
 const tenantToken=b.token;
 assert.equal(b.callPlatform('listOrganizations',{},tenantToken).ok,false);
 const listed=b.callPlatform('listOrganizations',{},token);assert.equal(listed.ok,true,listed.error);
 for(const org of listed.data)for(const key of ['employees','attendance','leaves','tasks','messages','documents','credentials','sessions'])assert.equal(Object.hasOwn(org,key),false);
 assert.equal(b.callPlatform('bootstrap',{},token).ok,false);
 assert.equal(b.call('listOrganizations',{},token).ok,false);
 assert.ok(b.masterSheets.PlatformAudit.length>1);
});

test('platform login applies per-email failed-password lockout and expiring sessions',()=>{
 const b=backend();b.ctx.setupMaster();b.masterSheets.PlatformAdmins.push(['platform-admin',adminEmail,bcrypt.hashSync(password,12),'Active',new Date().toISOString(),'']);
 for(let index=0;index<5;index++)assert.match(b.callPlatform('platformLogin',{email:adminEmail,password:'wrong-password-123'},'').error,/incorrect/);
 assert.match(b.callPlatform('platformLogin',{email:adminEmail,password},'').error,/Too many failed attempts/);
 const fresh=backend(),token=platform(fresh),session=fresh.masterSheets.PlatformSessions[1];session[2]='2000-01-01T00:00:00.000Z';
 assert.equal(fresh.callPlatform('listOrganizations',{},token).ok,false);
});

test('approval creates one spreadsheet in the managed folder, moves the existing hash, and is idempotent',async()=>{
 const b=backend(),token=platform(b),{id,admin}=await registerAndVerify(b);
 const pendingLogin=b.call('login',{email:admin,password:'registration-pass-1'},'');assert.equal(pendingLogin.ok,false);
 const first=b.callPlatform('approveOrganization',{id},token);assert.equal(first.ok,true,first.error);
 const spreadsheetId=b.masterSheets.Organizations.at(-1)[10];assert.ok(spreadsheetId);
 const second=b.callPlatform('approveOrganization',{id},token);assert.equal(second.ok,true,second.error);
 const owned=[...b.driveFiles.values()].filter(file=>file.mime==='application/vnd.google-apps.spreadsheet'&&file.name==='TeamPulse - New Example Co');assert.equal(owned.length,1);
 assert.equal(b.masterSheets.Organizations.at(-1)[9],'Active');assert.equal(b.masterSheets.OrgUsers.at(-1)[0],admin);
 const registration=b.masterSheets.RegistrationRecords[1];assert.equal(registration[25],'Active');assert.ok(registration[29]);
 assert.ok(b.driveFiles.get(spreadsheetId).parents.has(registration[29]));
 const tenant=b.tenantSheets[spreadsheetId],headers=Array.from(b.schemas.employees);assert.equal(tenant.employees.length,2);assert.deepEqual(tenant.employees[0],headers);
 const credentials=tenant.credentials;assert.equal(credentials.length,2);assert.equal(credentials[1][3],b.masterSheets.RegistrationRecords[1][13]);
 assert.equal(b.emails.filter(message=>message.subject.includes('approval')).length,1);
});

test('approval resumes after interruption at every persisted provisioning state',async()=>{
 const steps=['Reserved','FolderCreated','SpreadsheetCreated','FolderVerified','SetupDone','AdminCreated','OrgUsersWritten','Active'];
 for(const target of steps){
  const b=backend(),token=platform(b),{id,admin}=await registerAndVerify(b),original=b.ctx.provisioningStateStep_.bind(b.ctx);let interrupted=false;
  b.ctx.provisioningStateStep_=(record,step,changes,writer)=>{const saved=original(record,step,changes,writer);if(step===target&&!interrupted){interrupted=true;throw Error('simulated interruption after '+step);}return saved;};
  const first=b.callPlatform('approveOrganization',{id},token);assert.equal(interrupted,true,target);assert.equal(first.ok,false,target);
  const retry=b.callPlatform('approveOrganization',{id},token);assert.equal(retry.ok,true,target+': '+retry.error);
  const org=b.masterSheets.Organizations.find(row=>row[0]===id),registration=b.masterSheets.RegistrationRecords.find(row=>row[0]===id),spreadsheetId=registration[26],tenant=b.tenantSheets[spreadsheetId];
  assert.equal(org[9],'Active',target);assert.equal(registration[25],'Active',target);assert.ok(registration[29],target);
  assert.equal([...b.driveFiles.values()].filter(file=>file.mime==='application/vnd.google-apps.spreadsheet'&&file.name==='TeamPulse - New Example Co').length,1,target);
  assert.equal(tenant.employees.filter(row=>row[2]===admin).length,1,target);assert.equal(tenant.credentials.filter(row=>row[2]===admin).length,1,target);
  assert.equal(b.masterSheets.OrgUsers.filter(row=>row[0]===admin).length,1,target);
 }
});

test('Drive provisioning uses saved file IDs, Advanced Drive, and the drive.file manifest scope',async()=>{
 const source=await readFile(path.join(root,'apps-script/Platform.gs'),'utf8'),manifest=JSON.parse(await readFile(path.join(root,'apps-script/appsscript.json'),'utf8'));
 assert.match(source,/Drive\.Files\.create/);assert.match(source,/Drive\.Files\.get/);assert.match(source,/Drive\.Files\.update/);
 assert.doesNotMatch(source,/getFilesByName|getFoldersByName|DriveApp/);
 assert.match(source,/SpreadsheetApp\.create\('TeamPulse - '\+record\.companyName\),spreadsheetId=book\.getId\(\);record=provisioningStateStep_\(record,'SpreadsheetCreated'.*registration\);/);
 assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive.file'));
 assert.ok(!manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive'));
 assert.ok(manifest.dependencies.enabledAdvancedServices.some(service=>service.userSymbol==='Drive'&&service.serviceId==='drive'&&service.version==='v3'));
});

test('failed tenant setup remains Pending and a retry reuses its only created spreadsheet',async()=>{
 const b=backend(),token=platform(b),{id}=await registerAndVerify(b);
 const originalAppend=b.ctx.append_;let fail=true;b.ctx.append_=(collection,row)=>{if(collection==='credentials'&&fail){fail=false;throw Error('simulated interruption');}return originalAppend(collection,row);};
 const first=b.callPlatform('approveOrganization',{id},token);assert.equal(first.ok,false);assert.equal(b.masterSheets.Organizations.at(-1)[9],'Pending');
 const spreadsheetId=b.masterSheets.Organizations.at(-1)[10];assert.ok(spreadsheetId);
 b.ctx.append_=originalAppend;
 const retry=b.callPlatform('approveOrganization',{id},token);assert.equal(retry.ok,true,retry.error);
 assert.equal([...b.driveFiles.values()].filter(file=>file.name==='TeamPulse - New Example Co').length,1);
 assert.equal(b.masterSheets.Organizations.at(-1)[9],'Active');
});

test('two newly approved organizations receive isolated tenant data and dynamic TEST allowlist access',async()=>{
 const b=backend(),token=platform(b);
 b.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'test-script',masterSpreadsheetId:'master',organizationSpreadsheetIds:['sheet']});
 const one=await registerAndVerify(b,{name:'Isolated One',email:'one-company@example.test',adminEmail:'one-admin@example.test'});
 const two=await registerAndVerify(b,{name:'Isolated Two',email:'two-company@example.test',adminEmail:'two-admin@example.test'});
 assert.equal(b.callPlatform('approveOrganization',{id:one.id},token).ok,true);
 assert.equal(b.callPlatform('approveOrganization',{id:two.id},token).ok,true);
 const loginOne=b.call('login',{email:one.admin,password:'registration-pass-1'},'');assert.equal(loginOne.ok,true,loginOne.error);
 const loginTwo=b.call('login',{email:two.admin,password:'registration-pass-1'},'');assert.equal(loginTwo.ok,true,loginTwo.error);
 const write=b.call('create',{collection:'announcements',record:{title:'One only',message:'private one'}},loginOne.data.token);assert.equal(write.ok,true,write.error);
 const oneData=b.call('bootstrap',{},loginOne.data.token),twoData=b.call('bootstrap',{},loginTwo.data.token);
 assert.equal(oneData.data.db.announcements.length,1);assert.equal(twoData.data.db.announcements.length,0);
 const record=b.masterSheets.RegistrationRecords.find(row=>row[0]===two.id),spreadsheetId=b.masterSheets.Organizations.find(row=>row[0]===two.id)[10];
 assert.equal(record[25],'Active');assert.ok(record[29]);assert.ok(b.driveFiles.get(spreadsheetId));assert.notEqual(spreadsheetId,'sheet');
});

test('platform state transitions and rejection/suspension reason rules are enforced',async()=>{
 const b=backend(),token=platform(b),{id}=await registerAndVerify(b);
 assert.equal(b.call('login',{email:'owner@example.test',password:'registration-pass-1'},'').ok,false);
 assert.match(b.callPlatform('rejectOrganization',{id,reason:'short'},token).error,/10 non-space/);
 assert.equal(b.callPlatform('rejectOrganization',{id,reason:'Registration details are incomplete'},token).ok,true);
 assert.equal(b.call('login',{email:'owner@example.test',password:'registration-pass-1'},'').ok,false);
 assert.equal(b.callPlatform('activateOrganization',{id},token).ok,false,'Rejected is final');
});

test('suspension invalidates sessions and blocks tenant logins until activation',async()=>{
 const b=backend(),token=platform(b),{id,admin}=await registerAndVerify(b);
 const approved=b.callPlatform('approveOrganization',{id},token);assert.equal(approved.ok,true,approved.error);
 const login=b.call('login',{email:admin,password:'registration-pass-1'},'');assert.equal(login.ok,true,login.error);
 assert.match(b.callPlatform('suspendOrganization',{id,reason:'short'},token).error,/10 non-space/);
 assert.equal(b.callPlatform('suspendOrganization',{id,reason:'Security review required'},token).ok,true);
 const sessionRows=b.masterSheets.TenantSessions.filter(row=>row[1]===id&&row[4]==='session');
 assert.equal(sessionRows.length,1);assert.ok(sessionRows.every(row=>Date.parse(row[2])<Date.now()));
 assert.equal(b.call('bootstrap',{},login.data.token).ok,false);
 assert.equal(b.call('login',{email:admin,password:'registration-pass-1'},'').ok,false);
 assert.equal(b.callPlatform('activateOrganization',{id},token).ok,true);
 assert.equal(b.callPlatform('rejectOrganization',{id,reason:'Valid reason long enough'},token).ok,false);
});
