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
 const result=register(b,{adminEmail:'taken@example.test'});assert.equal(result.ok,false);assert.equal(result.code,'REGISTRATION_CONFLICT');assert.match(result.error,/could not start verification/);assert.equal(b.emails.length,0);
 for(let i=0;i<10;i++)assert.doesNotThrow(()=>b.ctx.limitAuth_('testLimit','one@example.test'));
 assert.throws(()=>b.ctx.limitAuth_('testLimit','one@example.test'),/Too many requests/);
 assert.doesNotThrow(()=>b.ctx.limitAuth_('testLimit','two@example.test'));
});

test('mail service failures return a clear error, log only a safe reason, and create no Pending organization',()=>{
 const b=backend();b.ctx.setupMaster();b.ctx.MailApp={getRemainingDailyQuota:()=>10,sendEmail:()=>{throw Error('Service invoked too many times for one day: email. password=private-value token=private-value OTP=123456');}};
 const response=register(b);assert.equal(response.ok,false);assert.equal(response.code,'MAIL_QUOTA');assert.match(response.error,/email sending limit has been reached/);
 assert.equal(b.masterSheets.Organizations.length,2);assert.equal(b.emails.length,0);
 const headers=b.masterSheets.RegistrationRecords[0],record=b.masterSheets.RegistrationRecords[1];assert.equal(record[headers.indexOf('state')],'OTP_SEND_FAILED');assert.equal(record[headers.indexOf('otpHash')],'');
 const logs=b.consoleErrors.join('\n');assert.match(logs,/code=MAIL_QUOTA exception=Error message=/);for(const secret of ['private-value','123456','owner@example.test'])assert.equal(logs.includes(secret),false);
});

test('mail failures are categorized without logging provider details',()=>{
 const b=backend();
 for(const [reason,code] of [['You do not have permission to send mail.','MAIL_PERMISSION'],['Invalid recipient address.','RECIPIENT_INVALID']]){const failure=b.ctx.registrationMailFailure_(Error(reason));assert.equal(failure.code,code);assert.match(failure.message,/email|mail|address/i);}
 assert.equal(b.consoleErrors.join('\n').includes('Invalid recipient address'),false);assert.equal(b.consoleErrors.join('\n').includes('permission to send'),false);
});

test('registration failures return distinct safe codes for mail, registry, configuration, allowlist, lock and OTP failures',()=>{
 const mailCases=[['Service invoked too many times for one day.','MAIL_QUOTA'],['You do not have permission to send mail.','MAIL_PERMISSION'],['Invalid recipient address.','RECIPIENT_INVALID'],['Temporary provider outage.','MAIL_SEND_FAILED']];
 for(const [message,code] of mailCases){const b=backend();b.ctx.setupMaster();b.ctx.MailApp={getRemainingDailyQuota:()=>10,sendEmail:()=>{throw Error(message);}};const result=register(b);assert.equal(result.ok,false);assert.equal(result.code,code);assert.match(result.error,/^[^@\n]+$/);assert.equal(b.masterSheets.Organizations.length,2);assert.match(b.consoleErrors.join('\n'),new RegExp('code='+code+' exception=Error message='));}
 const config=backend();config.ctx.setupMaster();delete config.properties.MASTER_SPREADSHEET_ID;assert.equal(register(config).code,'CONFIG_MISSING');
 const allowlist=backend();allowlist.ctx.setupMaster();allowlist.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'other-test-script',masterSpreadsheetId:'master',organizationSpreadsheetIds:['tenant-test']});assert.equal(register(allowlist).code,'ALLOWLIST_BLOCKED');
 const notReady=backend();delete notReady.masterSheets.RegistrationRecords;assert.equal(register(notReady).code,'REGISTRY_NOT_READY');
 const read=backend();read.ctx.setupMaster();read.ctx.masterRows_=()=>{throw Error('registry unavailable');};assert.equal(register(read).code,'REGISTRY_READ_FAILED');
 const write=backend();write.ctx.setupMaster();write.ctx.appendMasterRecord_=()=>{throw Error('sheet write unavailable');};assert.equal(register(write).code,'REGISTRY_WRITE_FAILED');
 const lock=backend();lock.ctx.LockService={getScriptLock:()=>({waitLock(){throw Error('Lock timed out.');},hasLock:()=>false,releaseLock(){}})};assert.equal(register(lock).code,'LOCK_TIMEOUT');
 const otp=backend();otp.ctx.setupMaster();otp.ctx.otpCode_=()=>{throw Error('random source failed');};assert.equal(register(otp).code,'OTP_GENERATION_FAILED');
 const collision=backend();collision.ctx.setupMaster();collision.masterSheets.OrgUsers.push(['taken@example.test','org-1',new Date().toISOString()]);assert.equal(register(collision,{adminEmail:'taken@example.test'}).code,'REGISTRATION_CONFLICT');
 const invalid=backend();invalid.ctx.setupMaster();assert.equal(register(invalid,{adminEmail:'not-an-email'}).code,'RECIPIENT_INVALID');
 const rate=backend();rate.ctx.setupMaster();for(let index=0;index<10;index++)rate.ctx.limitAuth_('registerOrganization','owner@example.test');assert.equal(register(rate).code,'RATE_LIMITED');
 const verified=backend();verified.ctx.setupMaster();register(verified);assert.equal(verified.call('verifyOrganizationOtp',{email:'owner@example.test',otp:otpFrom(verified)},'').ok,true);assert.equal(register(verified).code,'REGISTRATION_ALREADY_VERIFIED');
 const noPending=backend();noPending.ctx.setupMaster();assert.equal(noPending.call('resendOrganizationOtp',{email:'owner@example.test'},'').code,'REGISTRATION_NOT_ELIGIBLE');
 const schema=backend();schema.ctx.setupMaster();schema.masterSheets.RegistrationRecords[0][0]='wrong';assert.equal(register(schema).code,'REGISTRY_SCHEMA_MISMATCH');
 const unknown=backend();unknown.ctx.registerOrganization_=()=>{throw Error('unexpected internal failure');};assert.equal(register(unknown).code,'UNKNOWN');
});

test('a later registration attempt resends an OTP for the same unfinished registration',()=>{
 const b=backend();b.ctx.setupMaster();const first=register(b);assert.equal(first.ok,true);assert.equal(first.data.sent,true);assert.equal(b.emails.length,1);
 const headers=b.masterSheets.RegistrationRecords[0],record=b.masterSheets.RegistrationRecords[1],previousHash=record[headers.indexOf('otpHash')];record[headers.indexOf('otpSentAt')]=new Date(Date.now()-61_000).toISOString();
 const second=register(b);assert.equal(second.ok,true,second.error);assert.equal(second.data.sent,true);assert.equal(b.emails.length,2);assert.notEqual(record[headers.indexOf('otpHash')],previousHash);assert.equal(b.masterSheets.Organizations.length,2);
});

test('registration reports the resend limit instead of pretending to send another code',()=>{
 const b=backend();b.ctx.setupMaster();register(b);const headers=b.masterSheets.RegistrationRecords[0],record=b.masterSheets.RegistrationRecords[1];record[headers.indexOf('otpSentAt')]=new Date(Date.now()-61_000).toISOString();record[headers.indexOf('resendCount')]=5;
 const retry=register(b);assert.equal(retry.ok,false);assert.equal(retry.code,'OTP_RESEND_LIMIT');assert.equal(b.emails.length,1);
});

test('logo server validation accepts supported signatures, rejects spoofed SVG, and bounds requests',()=>{
 const b=backend();b.ctx.setupMaster();
 const png=Buffer.from([137,80,78,71,13,10,26,10]).toString('base64');
 assert.equal(register(b,{logo:'data:image/png;base64,'+png}).ok,true);
 const spoofed=register(b,{adminEmail:'other@example.test',logo:'data:image/png;base64,'+Buffer.from('<svg>').toString('base64')});assert.equal(spoofed.code,'INVALID_REGISTRATION');assert.match(spoofed.error,/check the registration details/i);
 const oversized=register(b,{adminEmail:'big@example.test',logo:'data:image/webp;base64,'+'A'.repeat(29000)});assert.equal(oversized.code,'INVALID_REGISTRATION');assert.match(oversized.error,/check the registration details/i);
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
 for(let index=0;index<5;index++)assert.equal(b.callPlatform('platformLogin',{email:adminEmail,password:'wrong-password-123'},'').error,'Invalid email or password');
 assert.match(b.callPlatform('platformLogin',{email:adminEmail,password},'').error,/Too many failed attempts/);
 const companyUser=backend();companyUser.ctx.setupMaster();companyUser.masterSheets.OrgUsers.push(['employee@example.test','org-demo']);
 assert.equal(companyUser.callPlatform('platformLogin',{email:'employee@example.test',password:'employee-password-1'},'').error,'Invalid email or password');
 assert.equal(companyUser.callPlatform('platformLogin',{email:'company-admin@example.test',password:'company-password-1'},'').error,'Invalid email or password');
 const fresh=backend(),token=platform(fresh),session=fresh.masterSheets.PlatformSessions[1];session[2]='2000-01-01T00:00:00.000Z';
 assert.equal(fresh.callPlatform('listOrganizations',{},token).ok,false);
});

test('approval creates one spreadsheet in the managed folder, moves the existing hash, and is idempotent',async()=>{
 const b=backend(),token=platform(b),{id,admin}=await registerAndVerify(b);
 const pendingLogin=b.call('login',{email:admin,password:'registration-pass-1'},'');assert.equal(pendingLogin.ok,false);
 const first=b.callPlatform('approveOrganization',{id},token);assert.equal(first.ok,true,first.error);
 const spreadsheetId=b.masterSheets.Organizations.at(-1)[10];assert.ok(spreadsheetId);
 const second=b.callPlatform('approveOrganization',{id},token);assert.equal(second.ok,true,second.error);
 const owned=[...b.driveFiles.values()].filter(file=>file.mime==='application/vnd.google-apps.spreadsheet'&&file.name==='New Example Co');assert.equal(owned.length,1);
 assert.equal(b.masterSheets.Organizations.at(-1)[9],'Active');assert.equal(b.masterSheets.OrgUsers.at(-1)[0],admin);
 const registration=b.masterSheets.RegistrationRecords[1];assert.equal(registration[25],'Active');assert.ok(registration[29]);
 assert.ok(b.driveFiles.get(spreadsheetId).parents.has(registration[29]));
 const tenant=b.tenantSheets[spreadsheetId],headers=Array.from(b.schemas.employees);assert.equal(tenant.employees.length,2);assert.deepEqual(tenant.employees[0],headers);
 const credentials=tenant.credentials;assert.equal(credentials.length,2);assert.equal(credentials[1][3],b.masterSheets.RegistrationRecords[1][13]);
 assert.equal(b.emails.filter(message=>message.subject.includes('approval')).length,1);
});

test('provisioning retry preserves an existing spreadsheet title and ID',async()=>{
 const b=backend(),token=platform(b),{id}=await registerAndVerify(b),original=b.ctx.provisioningStateStep_.bind(b.ctx);let interrupted=false;
 b.ctx.provisioningStateStep_=(record,step,changes,writer)=>{const saved=original(record,step,changes,writer);if(step==='SpreadsheetCreated'&&!interrupted){interrupted=true;throw Error('simulated interruption after spreadsheet ID was saved');}return saved;};
 const first=b.callPlatform('approveOrganization',{id},token);assert.equal(first.ok,false);assert.equal(first.code,'PROVISION_REGISTRY_UPDATE_FAILED');
 b.ctx.provisioningStateStep_=original;
 const registration=b.masterSheets.RegistrationRecords.find(row=>row[0]===id),spreadsheetId=registration[26],file=b.driveFiles.get(spreadsheetId);assert.ok(spreadsheetId);assert.equal(file.name,'New Example Co');
 file.name='TeamPulse - New Example Co';
 const retried=b.callPlatform('approveOrganization',{id},token);assert.equal(retried.ok,true,retried.error);
 assert.equal(b.masterSheets.Organizations.find(row=>row[0]===id)[10],spreadsheetId);
 assert.equal(b.driveFiles.get(spreadsheetId).name,'TeamPulse - New Example Co');
 assert.equal([...b.driveFiles.values()].filter(item=>item.mime==='application/vnd.google-apps.spreadsheet').length,1);
});

test('approval resumes after interruption at every persisted provisioning state',async()=>{
 const steps=['Reserved','FolderCreated','SpreadsheetCreated','FolderVerified','SetupDone','AdminCreated','OrgUsersWritten','Active'];
 for(const target of steps){
  const b=backend(),token=platform(b),{id,admin}=await registerAndVerify(b),original=b.ctx.provisioningStateStep_.bind(b.ctx);let interrupted=false;
  b.ctx.provisioningStateStep_=(record,step,changes,writer)=>{const saved=original(record,step,changes,writer);if(step===target&&!interrupted){interrupted=true;throw Error('simulated interruption after '+step);}return saved;};
  const first=b.callPlatform('approveOrganization',{id},token);assert.equal(interrupted,true,target);assert.equal(first.ok,false,target);assert.equal(first.code,'PROVISION_REGISTRY_UPDATE_FAILED',target);
  const retry=b.callPlatform('approveOrganization',{id},token);assert.equal(retry.ok,true,target+': '+retry.error);
  const org=b.masterSheets.Organizations.find(row=>row[0]===id),registration=b.masterSheets.RegistrationRecords.find(row=>row[0]===id),spreadsheetId=registration[26],tenant=b.tenantSheets[spreadsheetId];
  assert.equal(org[9],'Active',target);assert.equal(registration[25],'Active',target);assert.ok(registration[29],target);
  assert.equal([...b.driveFiles.values()].filter(file=>file.mime==='application/vnd.google-apps.spreadsheet'&&file.name==='New Example Co').length,1,target);
  assert.equal(tenant.employees.filter(row=>row[2]===admin).length,1,target);assert.equal(tenant.credentials.filter(row=>row[2]===admin).length,1,target);
  assert.equal(b.masterSheets.OrgUsers.filter(row=>row[0]===admin).length,1,target);
 }
});

test('Drive provisioning uses saved file IDs, Advanced Drive, and the drive.file manifest scope',async()=>{
 const source=await readFile(path.join(root,'apps-script/Platform.gs'),'utf8'),manifest=JSON.parse(await readFile(path.join(root,'apps-script/appsscript.json'),'utf8'));
 assert.match(source,/Drive\.Files\.create/);assert.match(source,/Drive\.Files\.get/);assert.match(source,/Drive\.Files\.update/);
 assert.doesNotMatch(source,/getFilesByName|getFoldersByName|DriveApp/);
 assert.match(source,/appProperties has \{ key='teamPulseProvisioningKey'/);assert.match(source,/Drive\.Files\.create\(\{name:record\.companyName,mimeType:DRIVE_SHEET_MIME_/);
 assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive.file'));
 assert.ok(!manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive'));
 assert.ok(manifest.dependencies.enabledAdvancedServices.some(service=>service.userSymbol==='Drive'&&service.serviceId==='drive'&&service.version==='v3'));
});

test('failed tenant setup remains Pending and a retry reuses its only created spreadsheet',async()=>{
 const b=backend(),token=platform(b),{id}=await registerAndVerify(b);
 const originalAppend=b.ctx.append_;let fail=true;b.ctx.append_=(collection,row)=>{if(collection==='credentials'&&fail){fail=false;throw Error('simulated interruption');}return originalAppend(collection,row);};
 const first=b.callPlatform('approveOrganization',{id},token);assert.equal(first.ok,false);assert.equal(first.code,'PROVISION_ADMIN_WRITE_FAILED');assert.equal(b.masterSheets.Organizations.at(-1)[9],'Pending');
 const spreadsheetId=b.masterSheets.Organizations.at(-1)[10];assert.ok(spreadsheetId);
 b.ctx.append_=originalAppend;
 const retry=b.callPlatform('approveOrganization',{id},token);assert.equal(retry.ok,true,retry.error);
 assert.equal([...b.driveFiles.values()].filter(file=>file.name==='New Example Co').length,1);
 assert.equal(b.masterSheets.Organizations.at(-1)[9],'Active');
});

test('retry recovers a spreadsheet created before its registry ID could be saved',async()=>{
 const b=backend(),token=platform(b),{id,admin}=await registerAndVerify(b),originalCreate=b.ctx.Drive.Files.create;let interrupted=false;
 b.ctx.Drive.Files.create=(resource,...args)=>{const created=originalCreate(resource,...args);if(resource.mimeType==='application/vnd.google-apps.spreadsheet'&&!interrupted){interrupted=true;throw Error('simulated response interruption after file creation');}return created;};
 const failed=b.callPlatform('approveOrganization',{id},token);assert.equal(failed.ok,false);assert.equal(failed.code,'PROVISION_SHEET_CREATE_FAILED');assert.equal(b.masterSheets.RegistrationRecords.find(row=>row[0]===id)[26],'');
 b.ctx.Drive.Files.create=originalCreate;const retried=b.callPlatform('approveOrganization',{id},token);assert.equal(retried.ok,true,retried.error);
 assert.equal([...b.driveFiles.values()].filter(file=>file.mime==='application/vnd.google-apps.spreadsheet'&&file.name==='New Example Co').length,1);
 assert.equal(b.masterSheets.OrgUsers.filter(row=>row[0]===admin).length,1);assert.equal(b.tenantSheets[b.masterSheets.Organizations.find(row=>row[0]===id)[10]].credentials.filter(row=>row[2]===admin).length,1);
});

test('provisioning classifies Drive authorization narrowly and separates Drive failures',async()=>{
 const setup=async()=>{const b=backend(),token=platform(b),{id}=await registerAndVerify(b);return {b,token,id};};
 for(const [message,code] of [['Drive permission denied.','PROVISION_DRIVE_PERMISSION'],['Service invoked too many times for one day.','PROVISION_QUOTA'],['File not found: folder-1','PROVISION_DRIVE_FILE_NOT_FOUND'],['Invalid argument: parents','PROVISION_DRIVE_INVALID_REQUEST'],['Drive.Files.create is not a function','PROVISION_DRIVE_API_MISMATCH'],['Authorization flow completed.','PROVISION_DRIVE_FOLDER_FAILED']]){
  const {b,token,id}=await setup(),create=b.ctx.Drive.Files.create;b.ctx.Drive.Files.create=(resource,...args)=>{if(resource.mimeType==='application/vnd.google-apps.folder')throw Error(message);return create(resource,...args);};
  const result=b.callPlatform('approveOrganization',{id},token);assert.equal(result.ok,false);assert.equal(result.code,code);assert.match(b.consoleErrors.join('\n'),new RegExp('code='+code+'(?: step=[A-Za-z0-9_.-]+)? exception=Error message='));
 }
 const forbidden=await setup(),create=forbidden.b.ctx.Drive.Files.create;forbidden.b.ctx.Drive.Files.create=(resource,...args)=>{if(resource.mimeType==='application/vnd.google-apps.folder'){const error=Error('Request rejected');error.status=403;throw error;}return create(resource,...args);};assert.equal(forbidden.b.callPlatform('approveOrganization',{id:forbidden.id},forbidden.token).code,'PROVISION_DRIVE_PERMISSION');
 const rateLimited=await setup(),rateCreate=rateLimited.b.ctx.Drive.Files.create;rateLimited.b.ctx.Drive.Files.create=(resource,...args)=>{if(resource.mimeType==='application/vnd.google-apps.folder'){const error=Error('Request rejected');error.status=403;error.reason='userRateLimitExceeded';throw error;}return rateCreate(resource,...args);};assert.equal(rateLimited.b.callPlatform('approveOrganization',{id:rateLimited.id},rateLimited.token).code,'PROVISION_QUOTA');
 const tabs=await setup(),originalSetup=tabs.b.ctx.setupForCurrentOrganization_;tabs.b.ctx.setupForCurrentOrganization_=()=>{throw Error('simulated tab/header setup failure');};
 assert.equal(tabs.b.callPlatform('approveOrganization',{id:tabs.id},tabs.token).code,'PROVISION_TABS_FAILED');tabs.b.ctx.setupForCurrentOrganization_=originalSetup;
 const registry=await setup(),originalStep=registry.b.ctx.provisioningStateStep_.bind(registry.b.ctx);let failedRegistryWrite=false;registry.b.ctx.provisioningStateStep_=(record,step,changes,writer)=>{if(step==='Active'&&!failedRegistryWrite){failedRegistryWrite=true;throw Error('simulated status registry write failure');}return originalStep(record,step,changes,writer);};
 assert.equal(registry.b.callPlatform('approveOrganization',{id:registry.id},registry.token).code,'PROVISION_REGISTRY_UPDATE_FAILED');const partial=registry.b.callPlatform('getOrganization',{id:registry.id},registry.token);assert.equal(partial.data.status,'Active');assert.equal(partial.data.provisioningError,'PROVISION_REGISTRY_UPDATE_FAILED');registry.b.ctx.provisioningStateStep_=originalStep;assert.equal(registry.b.callPlatform('approveOrganization',{id:registry.id},registry.token).ok,true);
 const lock=await setup();lock.b.ctx.LockService={getScriptLock:()=>({waitLock(){throw Error('Lock timed out.');},hasLock:()=>false,releaseLock(){}})};assert.equal(lock.b.callPlatform('approveOrganization',{id:lock.id},lock.token).code,'LOCK_TIMEOUT');
});

test('editor Drive diagnostic exercises temporary Drive operations, sanitizes logs and cleans up without Master writes',()=>{
 const b=backend(),masterBefore=JSON.stringify(b.masterSheets),fileCount=b.driveFiles.size,folderCount=b.driveFolders.size;
 const result=b.ctx.diagnoseProvisioningDrive();assert.equal(result.ok,true);assert.equal(JSON.stringify(b.masterSheets),masterBefore);assert.equal(b.driveFiles.size,fileCount);assert.equal(b.driveFolders.size,folderCount);
 const logs=b.consoleLogs.join('\n');for(const step of ['create_temporary_folder','get_temporary_folder','create_temporary_spreadsheet','find_temporary_spreadsheet_by_app_property','get_temporary_spreadsheet','move_and_verify_temporary_spreadsheet','delete_temporary_spreadsheet','delete_temporary_folder'])assert.match(logs,new RegExp('PASS step='+step));
 const failed=backend(),originalUpdate=failed.ctx.Drive.Files.update;failed.ctx.Drive.Files.update=()=>{throw Error('Request failed for diagnostic-file-123456789012345678901234 owner@example.test');};const failure=failed.ctx.diagnoseProvisioningDrive();assert.equal(failure.ok,false);assert.equal(failed.driveFiles.size,0);assert.equal(failed.driveFolders.size,1);assert.match(failed.consoleErrors.join('\n'),/FAIL step=move_and_verify_temporary_spreadsheet exception=Error message=/);assert.equal(failed.consoleErrors.join('\n').includes('owner@example.test'),false);assert.equal(failed.consoleErrors.join('\n').includes('diagnostic-file-123456789012345678901234'),false);failed.ctx.Drive.Files.update=originalUpdate;
});

test('provisioning reports registry configuration/read/schema, folder, Drive verification and OrgUsers failures',async()=>{
 const setup=async()=>{const b=backend(),token=platform(b),{id}=await registerAndVerify(b);return {b,token,id};};
 const config=await setup();delete config.b.properties.MASTER_SPREADSHEET_ID;assert.equal(config.b.callPlatform('approveOrganization',{id:config.id},config.token).code,'CONFIG_MISSING');
 const allowlist=await setup();allowlist.b.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'other',masterSpreadsheetId:'master',organizationSpreadsheetIds:['sheet']});assert.equal(allowlist.b.callPlatform('approveOrganization',{id:allowlist.id},allowlist.token).code,'ALLOWLIST_BLOCKED');
 const schema=await setup();schema.b.masterSheets.Organizations[0][0]='broken';assert.equal(schema.b.callPlatform('approveOrganization',{id:schema.id},schema.token).code,'REGISTRY_SCHEMA_MISMATCH');
 const read=await setup(),replace=read.b.ctx.replaceMasterRecord_.bind(read.b.ctx);read.b.ctx.replaceMasterRecord_=(name,key,value)=>{if(name==='RegistrationRecords')throw Error('simulated registry read failure');return replace(name,key,value);};assert.equal(read.b.callPlatform('approveOrganization',{id:read.id},read.token).code,'REGISTRY_READ_FAILED');
 const folder=await setup(),create=folder.b.ctx.Drive.Files.create;folder.b.ctx.Drive.Files.create=(resource,...args)=>{if(resource.mimeType==='application/vnd.google-apps.folder')throw Error('simulated folder create failure');return create(resource,...args);};assert.equal(folder.b.callPlatform('approveOrganization',{id:folder.id},folder.token).code,'PROVISION_DRIVE_FOLDER_FAILED');assert.match(folder.b.consoleErrors.join('\n'),/code=PROVISION_DRIVE_FOLDER_FAILED step=create_and_validate_organizations_folder exception=Error message=/);
 const folderShape=await setup(),createFolder=folderShape.b.ctx.Drive.Files.create;folderShape.b.ctx.Drive.Files.create=(resource,...args)=>{const created=createFolder(resource,...args);return resource.mimeType==='application/vnd.google-apps.folder'?{...created,mimeType:'wrong/type'}:created;};assert.equal(folderShape.b.callPlatform('approveOrganization',{id:folderShape.id},folderShape.token).code,'PROVISION_DRIVE_FOLDER_FAILED');assert.match(folderShape.b.consoleErrors.join('\n'),/step=create_and_validate_organizations_folder/);
 const verify=await setup(),update=verify.b.ctx.Drive.Files.update;verify.b.ctx.Drive.Files.update=()=>{throw Error('simulated drive verification failure');};assert.equal(verify.b.callPlatform('approveOrganization',{id:verify.id},verify.token).code,'PROVISION_DRIVE_VERIFY_FAILED');
 const orgUser=await setup();orgUser.b.ctx.ensureOrganizationUser_=()=>{throw Error('simulated OrgUsers write failure');};assert.equal(orgUser.b.callPlatform('approveOrganization',{id:orgUser.id},orgUser.token).code,'PROVISION_ORG_USER_WRITE_FAILED');
 const logs=[...config.b.consoleErrors,...allowlist.b.consoleErrors,...schema.b.consoleErrors,...read.b.consoleErrors,...folder.b.consoleErrors,...verify.b.consoleErrors,...orgUser.b.consoleErrors].join('\n');for(const secret of ['owner@example.test','registration-pass-1',config.token,config.id])assert.equal(logs.includes(secret),false,`provisioning log must not contain ${secret}`);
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
