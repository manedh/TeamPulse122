import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import bcrypt from 'bcryptjs';
import {backend} from './helpers/backend.mjs';

function configureTestAllowlist(b){
 b.properties.MASTER_SPREADSHEET_ID='test-master-sheet';
 b.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'test-script',masterSpreadsheetId:'test-master-sheet',organizationSpreadsheetIds:['org-one-test-sheet','org-two-test-sheet']});
 b.ctx.ScriptApp={getScriptId:()=> 'test-script'};
}

test('organization request context opens only the configured TEST spreadsheet and always clears',()=>{
 const b=backend();configureTestAllowlist(b);let opened='';
 b.ctx.SpreadsheetApp.openById=id=>{opened=id;return {id};};
 assert.throws(()=>b.ctx.withOrganizationContext_({id:'org-one',spreadsheetId:'live-sheet'},()=>{}),/TEST allowlist/);
 assert.equal(opened,'');
 assert.throws(()=>b.ctx.withOrganizationContext_({id:'org-one',spreadsheetId:'org-one-test-sheet'},()=>{
  b.ctx.spreadsheet_();throw Error('simulated failure');
 }),/simulated failure/);
 assert.equal(opened,'org-one-test-sheet');
 assert.equal(vm.runInContext('requestOrganization_',b.ctx),null);
 assert.equal(vm.runInContext('requestBook_',b.ctx),null);
});

test('scheduled work isolates organization failures and continues to the next TEST organization',()=>{
 const b=backend();configureTestAllowlist(b);const processed=[];
 b.ctx.activeOrganizations_=()=>[
  {id:'org-one',spreadsheetId:'org-one-test-sheet'},
  {id:'org-bad',spreadsheetId:'org-two-test-sheet'},
  {id:'org-two',spreadsheetId:'org-two-test-sheet'}
 ];
 b.ctx.testResourceAllowlist_=()=>({organizationSpreadsheetIds:['org-one-test-sheet','org-two-test-sheet']});
 b.ctx.processNotificationScheduleForCurrentOrganization_=()=>{
  const id=vmOrganizationId(b);
  processed.push(id);
  if(id==='org-bad')throw Error('simulated organization failure');
  return {processed:true};
 };
 const result=b.ctx.processNotificationSchedule_();
 assert.equal(result.organizationsProcessed,2);
 assert.deepEqual(Array.from(result.organizationsFailed),['org-bad']);
 assert.deepEqual(processed,['org-one','org-bad','org-two']);
 assert.equal(vm.runInContext('requestOrganization_',b.ctx),null);
});

function vmOrganizationId(b){return vm.runInContext('requestOrganization_.id',b.ctx);}

test('platform-admin dry run reports planned fields without returning the temporary password',()=>{
 const b=backend();configureTestAllowlist(b);
 b.properties.PLATFORM_ADMIN_EMAIL='owner@example.test';
 b.properties.PLATFORM_ADMIN_INITIAL_PASSWORD='Temporary test password 2026!';
 b.sheets.PlatformAdmins=[['id','email','passwordHash','status','createdAt','lastLogin']];
 const report=b.ctx.previewPlatformAdminProvisioning_();
 assert.equal(report.dryRun,true);
 assert.equal(report.masterSpreadsheetId,'test-master-sheet');
 assert.equal(report.plannedWrites,1);
 assert.equal(report.passwordIncluded,false);
 assert.equal(JSON.stringify(report).includes(b.properties.PLATFORM_ADMIN_INITIAL_PASSWORD),false);
 assert.equal(b.sheets.PlatformAdmins.length,1);
 assert.ok(b.properties.PLATFORM_ADMIN_INITIAL_PASSWORD);
});

test('platform-admin provisioning stores only a salted password hash then deletes the temporary property',()=>{
 const b=backend();configureTestAllowlist(b);
 b.properties.PLATFORM_ADMIN_EMAIL='owner@example.test';
 b.properties.PLATFORM_ADMIN_INITIAL_PASSWORD='Temporary test password 2026!';
 b.sheets.PlatformAdmins=[['id','email','passwordHash','status','createdAt','lastLogin']];
 const result=b.ctx.provisionPlatformAdmin_();
 const row=b.sheets.PlatformAdmins[1];
 assert.equal(result.created,true);
 assert.equal(row[1],'owner@example.test');
 assert.match(row[2],/^\$2b\$12\$/);
 assert.notEqual(row[2],'Temporary test password 2026!');
 assert.equal(bcrypt.compareSync('Temporary test password 2026!',row[2]),true);
 assert.equal(Object.hasOwn(b.properties,'PLATFORM_ADMIN_INITIAL_PASSWORD'),false);
});
