import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {getSuperAdminAllowedStatuses,serializePlatformAuditCsv,validateSuperAdminStatusChange} from '../src/utils/superAdmin.js';

const storage=new Map();
globalThis.sessionStorage={
 getItem:key=>storage.get(key)||null,
 setItem:(key,value)=>storage.set(key,String(value)),
 removeItem:key=>storage.delete(key)
};
const {
 changeSuperAdminOrganizationStatus,listPlatformAuditLog,listSuperAdminOrganizations,registerOrganization,updateSuperAdminPlan
}=await import('../src/data/organizationApi.js');

test('platform-admin status transitions and required reasons are validated',()=>{
 assert.deepEqual(getSuperAdminAllowedStatuses('Pending'),['Active','Rejected']);
 assert.deepEqual(getSuperAdminAllowedStatuses('Active'),['Suspended']);
 assert.deepEqual(getSuperAdminAllowedStatuses('Suspended'),['Active']);
 assert.deepEqual(getSuperAdminAllowedStatuses('Rejected'),[]);
 assert.equal(validateSuperAdminStatusChange('Pending','Active'),'');
 assert.match(validateSuperAdminStatusChange('Pending','Rejected','too short'),/at least 10/);
 assert.match(validateSuperAdminStatusChange('Active','Suspended','   '),/at least 10/);
 assert.equal(validateSuperAdminStatusChange('Active','Suspended','Security review required'),'');
 assert.equal(validateSuperAdminStatusChange('Suspended','Active'),'');
 assert.match(validateSuperAdminStatusChange('Rejected','Suspended','Long enough reason'),/Cannot change/);
});

test('platform audit CSV neutralizes formula-leading cells and escapes quotes',()=>{
 const csv=serializePlatformAuditCsv([{
  actor:'=HYPERLINK("https://example.test","open")',
  action:'+cmd',
  target:'-1',
  reason:'@SUM(A1:A2)',
  time:'2026-12-07T10:00:00.000Z'
 }]);
 assert.match(csv,/"'=HYPERLINK\(""https:\/\/example\.test"",""open""\)"/);
 assert.match(csv,/"'\+cmd"/);
 assert.match(csv,/"'-1"/);
 assert.match(csv,/"'@SUM\(A1:A2\)"/);
 assert.match(csv,/"2026-12-07T10:00:00.000Z"/);
});

test('Super Admin organization data is an allowlisted, count-only view',async()=>{
 const organizations=await listSuperAdminOrganizations();
 assert.ok(organizations.length>0);
 for(const organization of organizations){
  for(const key of ['employees','employeeDirectory','attendance','leaves','tasks','messages','documents']){
   assert.equal(Object.hasOwn(organization,key),false,`private field ${key} is excluded`);
  }
  assert.equal(typeof organization.employeeCount,'number');
  for(const entry of organization.statusHistory){
   assert.deepEqual(Object.keys(entry).sort(),['actor','reason','status','time']);
  }
 }
 const page=fs.readFileSync('src/pages/SuperAdmin.jsx','utf8');
 assert.doesNotMatch(page,/\b(employeeDirectory|attendance|leaveRequests|tasks|messages|documents)\b/);
 assert.match(page,/Private company records are hidden/);
 assert.match(page,/backend must enforce platform-admin authorization/);
 assert.match(page,/Reference: \{errorCode\}/);
 assert.match(page,/setErrorCode\(failure\.code\|\|'UNKNOWN'\)/);
 assert.match(page,/Retry provisioning/);
 assert.match(page,/retrySuperAdminOrganizationProvisioning\(pendingAction\.org\.id\)/);
});

test('status changes, plan controls and audit history persist through the mock API',async()=>{
 storage.clear();
 const pending=await registerOrganization({
  name:'Platform Review Company',email:'review@example.test',adminName:'Sam Review',adminEmail:'sam@example.test'
 });
 await assert.rejects(changeSuperAdminOrganizationStatus(pending.id,'Rejected','too short'),/at least 10/);
 const rejected=await changeSuperAdminOrganizationStatus(pending.id,'Rejected','Incomplete registration details');
 assert.equal(rejected.status,'Rejected');
 assert.equal(rejected.statusHistory.at(-1).actor,'Platform Admin');
 assert.equal(rejected.statusHistory.at(-1).reason,'Incomplete registration details');
 await assert.rejects(changeSuperAdminOrganizationStatus(pending.id,'Suspended','Long enough reason'),/Cannot change/);
 const approved=await registerOrganization({
  name:'Platform Approval Company',email:'approval@example.test',adminName:'Alex Approver',adminEmail:'alex@example.test'
 });
 const activated=await changeSuperAdminOrganizationStatus(approved.id,'Active');
 assert.equal(activated.status,'Active');
 const planned=await updateSuperAdminPlan(approved.id,{plan:'Pro',employeeLimit:25,expiresAt:'2027-12-31',reason:'Approved capacity'});
 assert.equal(planned.plan,'Pro');
 assert.equal(planned.employeeLimit,25);
 assert.equal(planned.expiresAt,'2027-12-31');
 await assert.rejects(updateSuperAdminPlan(approved.id,{plan:'Enterprise',employeeLimit:25}),/Free or Pro/);
 await assert.rejects(updateSuperAdminPlan(approved.id,{plan:'Free',employeeLimit:'',expiresAt:''}),/required/);
 const audit=await listPlatformAuditLog();
 assert.deepEqual(audit.map(row=>row.action),['Plan controls updated','Approved','Rejected']);
 assert.equal(audit[0].actor,'Platform Admin');
 assert.equal(audit[0].target,'Platform Approval Company');
 assert.equal(audit[0].reason,'Approved capacity');
});
