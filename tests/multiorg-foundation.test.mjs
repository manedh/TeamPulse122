import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import vm from 'node:vm';
import bcrypt from 'bcryptjs';
import {backend,password} from './helpers/backend.mjs';

function seedUser(b,sheet,email,id,token){
 const employeeHeaders=sheet.employees[0];sheet.employees.push(employeeHeaders.map(key=>({id,name:'Tenant Admin',email,role:'Admin',department:'Management',designation:'Administrator',status:'Active',created:new Date().toISOString()}[key]??'')));
 const credentialHeaders=sheet.credentials[0];sheet.credentials.push(credentialHeaders.map(key=>({id:'cred-'+id,employeeId:id,email,passwordHash:bcrypt.hashSync(password,12),failedAttempts:0,lockedUntil:'',created:new Date().toISOString()}[key]??'')));
 const tokenHash=b.digest(token),expires='2099-01-01T00:00:00.000Z';
 sheet.sessions.push(sheet.sessions[0].map(key=>({id:'session-'+id,employeeId:id,tokenHash,expires,revoked:'',created:new Date().toISOString()}[key]??'')));
 b.addOrgUser(email,'org-'+id);
 b.masterSheets.TenantSessions.push([tokenHash,'org-'+id,expires,new Date().toISOString(),'session']);
}

test('setupMaster creates all tabs idempotently and rejects blank or mismatched spreadsheet IDs',()=>{
 const b=backend();
 const first=b.ctx.setupMaster(),before=Object.fromEntries(Object.entries(b.masterSheets).map(([key,rows])=>[key,rows.length]));
 const second=b.ctx.setupMaster();
 assert.deepEqual(Array.from(first.tabs),['Organizations','OrgUsers','PlatformAdmins','PlatformAudit','TenantSessions','PlatformSessions','RegistrationRecords','OrganizationPlans']);
 assert.deepEqual(Array.from(second.tabs),Array.from(first.tabs));
 assert.deepEqual(Object.fromEntries(Object.entries(b.masterSheets).map(([key,rows])=>[key,rows.length])),before);
 b.masterSheets.RegistrationRecords[0]=b.masterSheets.RegistrationRecords[0].slice(0,-1);b.ctx.setupMaster();assert.deepEqual(b.masterSheets.RegistrationRecords[0],Array.from(b.masterSchemas.RegistrationRecords));
 b.properties.MASTER_SPREADSHEET_ID='';assert.throws(()=>b.ctx.setupMaster(),/MASTER_SPREADSHEET_ID/);
 b.properties.MASTER_SPREADSHEET_ID='sheet';assert.throws(()=>b.ctx.setupMaster(),/different from SPREADSHEET_ID/);
 b.properties.MASTER_SPREADSHEET_ID='master';b.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'test-script',masterSpreadsheetId:'wrong-master',organizationSpreadsheetIds:['sheet']});assert.throws(()=>b.ctx.setupMaster(),/does not match the TEST allowlist/);delete b.properties.TEST_RESOURCE_ALLOWLIST;
 b.properties.MASTER_SPREADSHEET_ID='master';b.masterSheets.OrgUsers[0]=['email','wrong','createdAt'];assert.throws(()=>b.ctx.setupMaster(),/Incompatible headers/);
});

test('two organizations stay isolated when requests include forged organization IDs',()=>{
 const b=backend(),tenantTwo=b.addOrganization('org-b','sheet-b','Other Company'),tokenTwo='tenant-two-session-token-012345678901234567890123';
 seedUser(b,tenantTwo,'admin@other.test','b',tokenTwo);
 tenantTwo.announcements.push(['private-announcement','Private to org B','Only B','2026-10-14T00:00:00.000Z']);
 const beforeA=JSON.stringify(b.sheets),beforeB=JSON.stringify(tenantTwo);
 const response=b.ctx.api({action:'bootstrap',token:tokenTwo,organizationId:'org-1',payload:{organizationId:'org-1'}});
 assert.equal(response.ok,true,response.error);
 assert.ok(response.data.db.announcements.some(row=>row.id==='private-announcement'));
 assert.equal(JSON.stringify(b.sheets),beforeA);
 assert.equal(JSON.stringify(tenantTwo),beforeB);
 const write=b.ctx.api({action:'create',token:tokenTwo,organizationId:'org-1',payload:{organizationId:'org-1',collection:'announcements',record:{title:'B only',message:'Tenant B'}}});
 assert.equal(write.ok,true,write.error);
 assert.ok(tenantTwo.announcements.some(row=>row[1]==='B only'));
 assert.equal(b.sheets.announcements.some(row=>row[1]==='B only'),false);
 const responseA=b.ctx.api({action:'bootstrap',token:b.token,organizationId:'org-b',payload:{organizationId:'org-b'}});
 assert.equal(responseA.ok,true,responseA.error);assert.equal(responseA.data.db.announcements.some(row=>row.id==='private-announcement'),false);
 const writeA=b.ctx.api({action:'create',token:b.token,organizationId:'org-b',payload:{organizationId:'org-b',collection:'announcements',record:{title:'A only',message:'Tenant A'}}});
 assert.equal(writeA.ok,true,writeA.error);assert.ok(b.sheets.announcements.some(row=>row[1]==='A only'));assert.equal(tenantTwo.announcements.some(row=>row[1]==='A only'),false);
 const unknown=b.call('login',{email:'unknown@nowhere.test',password:'Any long password 2026!'},'');assert.equal(unknown.ok,false);assert.equal(unknown.error,'Email or password is incorrect.');
});

test('TEST tenant access fails closed when its spreadsheet ID is absent from the allowlist',()=>{
 const b=backend();b.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'test-script',masterSpreadsheetId:'master',organizationSpreadsheetIds:['sheet-b']});
 const result=b.call('bootstrap');assert.equal(result.ok,false);assert.match(result.error,/TEST allowlist/);assert.equal(b.openIds.includes('sheet'),false);
});

test('organization #1 retains its existing login, data, and tenant spreadsheet writes',()=>{
 const b=backend('e@company.test'),before=b.sheets.worklogs.length;
 const bootstrap=b.call('bootstrap');assert.equal(bootstrap.ok,true);assert.equal(bootstrap.data.user.email,'e@company.test');assert.ok(bootstrap.data.db.tasks.some(row=>row.id==='t'));
 const write=b.call('create',{collection:'worklogs',record:{date:'2026-10-14',summary:'Legacy tenant write',hours:'1',blockers:''}});
 assert.equal(write.ok,true,write.error);assert.equal(b.sheets.worklogs.length,before+1);assert.equal(write.data.db.worklogs.at(-1).summary,'Legacy tenant write');
 assert.equal(b.masterSheets.OrgUsers.some(row=>row[0]==='e@company.test'&&row[1]==='org-1'),true);
});

test('spreadsheet access fails without a trusted context and request context and caches clear after calls',()=>{
 const b=backend();
 assert.throws(()=>b.ctx.spreadsheet_(),/Organization context is missing/);
 const response=b.call('bootstrap');assert.equal(response.ok,true,response.error);
 assert.equal(vm.runInContext('requestOrganization_',b.ctx),null);assert.equal(vm.runInContext('requestBook_',b.ctx),null);assert.equal(vm.runInContext('requestRows_',b.ctx),null);
 b.ctx.withOrganizationContext_({id:'org-1',spreadsheetId:'sheet'},()=>{b.ctx.rows_('employees');assert.deepEqual(Array.from(vm.runInContext('Object.keys(requestRows_)',b.ctx)),['org-1:employees']);});
 assert.equal(vm.runInContext('requestOrganization_',b.ctx),null);assert.equal(vm.runInContext('requestRows_',b.ctx),null);
});

test('existing company migration dry run reports exact rows and writes nothing',()=>{
 const b=backend(),orgs=b.masterSheets.Organizations,users=b.masterSheets.OrgUsers;
 orgs.splice(1);users.splice(1);b.masterSheets.TenantSessions.splice(1);
 const masterBefore=JSON.stringify(b.masterSheets),tenantBefore=JSON.stringify(b.sheets);
 const report=b.ctx.migrateExistingCompanyToOrg1();
 assert.equal(report.dryRun,true);assert.equal(report.blocked,false);assert.equal(report.writeCount,7);
 assert.equal(report.organizationRows[0].organizationId,'org-1');
 assert.equal(report.organizationRows[0].spreadsheetId,'sheet');
 assert.equal(report.userRows.length,5);
 assert.equal(report.tenantSessionRows.length,1);
 assert.equal(report.tenantRowsMoved,0);assert.equal(report.tenantRowsModified,0);
 assert.equal(JSON.stringify(b.masterSheets),masterBefore);assert.equal(JSON.stringify(b.sheets),tenantBefore);
});

test('migration dry run blocks duplicate tenant emails and reports conflicts without writes',()=>{
 const b=backend(),orgs=b.masterSheets.Organizations,users=b.masterSheets.OrgUsers;
 orgs.splice(1);users.splice(1);
 b.sheets.employees.push([...b.sheets.employees[1]]);
 const before=JSON.stringify(b.masterSheets);
 const report=b.ctx.migrateDryRun();
 assert.equal(report.blocked,true);assert.ok(report.duplicates.some(item=>item.email==='admin@company.test'));
 assert.equal(report.writeCount,0);assert.deepEqual(Array.from(report.organizationRows),[]);assert.equal(JSON.stringify(b.masterSheets),before);
 assert.throws(()=>b.ctx.migrateApply(),/Run migrateDryRun/);
});

test('migrateApply requires an unexpired successful dry run for the same spreadsheet IDs',()=>{
 const b=backend(),orgs=b.masterSheets.Organizations,users=b.masterSheets.OrgUsers;orgs.splice(1);users.splice(1);b.masterSheets.TenantSessions.splice(1);
 assert.throws(()=>b.ctx.migrateApply(),/Run migrateDryRun/);
 const dry=b.ctx.migrateDryRun();assert.equal(dry.blocked,false);assert.ok(b.scriptCacheValues.size>0);
 b.properties.SPREADSHEET_ID='different-test-tenant';assert.throws(()=>b.ctx.migrateApply(),/successful dry run for these spreadsheet IDs/);
 b.properties.SPREADSHEET_ID='sheet';vm.runInContext(`Date.now=()=>${Date.now()+30*60*1000+1}`,b.ctx);
 assert.throws(()=>b.ctx.migrateApply(),/successful dry run for these spreadsheet IDs/);
});

test('migrateApply writes only Master rows after a fresh matching dry run',()=>{
 const b=backend(),orgs=b.masterSheets.Organizations,users=b.masterSheets.OrgUsers;orgs.splice(1);users.splice(1);b.masterSheets.TenantSessions.splice(1);
 const tenantBefore=JSON.stringify(b.sheets);assert.equal(b.ctx.migrateDryRun().writeCount,7);
 const applied=b.ctx.migrateApply();assert.equal(applied.dryRun,false);assert.equal(applied.writeCount,7);
 assert.equal(b.masterSheets.Organizations.length,2);assert.equal(b.masterSheets.OrgUsers.length,6);assert.equal(b.masterSheets.TenantSessions.length,2);
 assert.equal(JSON.stringify(b.sheets),tenantBefore);assert.throws(()=>b.ctx.migrateApply(),/Run migrateDryRun/);
});

test('platform admin provisioning stores only a salted hash and deletes the temporary property',()=>{
 const b=backend(),temporaryPassword='Temporary '+crypto.randomBytes(18).toString('hex')+'!';b.properties.PLATFORM_ADMIN_EMAIL='owner@example.test';b.properties.PLATFORM_ADMIN_INITIAL_PASSWORD=temporaryPassword;
 const result=b.ctx.provisionPlatformAdminRun(),row=b.masterSheets.PlatformAdmins[1];
 assert.equal(result.created,true);assert.equal(row[1],'owner@example.test');assert.match(row[2],/^\$2b\$12\$/);
 assert.equal(bcrypt.compareSync(temporaryPassword,row[2]),true);
 assert.equal(Object.hasOwn(b.properties,'PLATFORM_ADMIN_INITIAL_PASSWORD'),false);
 assert.equal(JSON.stringify(row).includes(temporaryPassword),false);assert.equal(JSON.stringify(result).includes(temporaryPassword),false);
 assert.equal(b.consoleErrors.join('\n').includes(temporaryPassword),false);
});

test('Platform Admin temporary password is deleted when the sheet write fails',()=>{
 const b=backend(),temporaryPassword='Temporary '+crypto.randomBytes(18).toString('hex')+'!';b.properties.PLATFORM_ADMIN_EMAIL='owner@example.test';b.properties.PLATFORM_ADMIN_INITIAL_PASSWORD=temporaryPassword;
 b.masterSheets.PlatformAdmins.push=()=>{throw Error('simulated sheet failure');};
 assert.throws(()=>b.ctx.provisionPlatformAdminRun(),/simulated sheet failure/);
 assert.equal(Object.hasOwn(b.properties,'PLATFORM_ADMIN_INITIAL_PASSWORD'),false);assert.equal(b.consoleErrors.join('\n').includes(temporaryPassword),false);
});

test('scheduled work continues after one organization fails',()=>{
 const b=backend(),tenantTwo=b.addOrganization('org-b','sheet-b');seedUser(b,tenantTwo,'admin@other.test','b','tenant-two-session-token-012345678901234567890123');
 const processed=[];b.ctx.processNotificationScheduleForCurrentOrganization_=()=>{const id=vm.runInContext('requestOrganization_.id',b.ctx);processed.push(id);if(id==='org-b')throw Error('simulated error');return {processed:true};};
 const result=b.ctx.processNotificationSchedule_();
 assert.equal(result.organizationsProcessed,1);assert.deepEqual(Array.from(result.organizationsFailed),['org-b']);assert.deepEqual(processed,['org-1','org-b']);
 assert.equal(vm.runInContext('requestOrganization_',b.ctx),null);assert.equal(vm.runInContext('requestBook_',b.ctx),null);assert.equal(vm.runInContext('requestRows_',b.ctx),null);
});

test('deployment bundler includes the Master Apps Script source',()=>{
 const bundler=fs.readFileSync('scripts/create-deployment.mjs','utf8');
 assert.match(bundler,/\['Bcrypt\.gs','Master\.gs','Platform\.gs','Code\.gs','Auth\.gs'\]/);
});
