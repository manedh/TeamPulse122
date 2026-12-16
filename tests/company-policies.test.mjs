import test from 'node:test';
import assert from 'node:assert/strict';
import {backend} from './helpers/backend.mjs';

test('Admin and HR can draft and publish company policies with audited actions',()=>{
 for(const email of ['admin@company.test','h@company.test']){
  const b=backend(email),draft=b.call('savePolicy',{key:'privacy',sections:[{heading:'[Heading]',text:'[Company approved text.]'}]});
  assert.equal(draft.ok,true);assert.equal(draft.data.policies[0].status,'Draft');
  const id=draft.data.policies[0].id,published=b.call('publishPolicy',{policyId:id});
  assert.equal(published.ok,true);assert.equal(published.data.policies[0].status,'Published');
  assert.deepEqual(b.sheets.audit.slice(-2).map(row=>row[2]),['savePolicyDraft','publishPolicy']);
 }
});

test('employees see published policies only, acknowledge by version, and cannot manage them',()=>{
 const admin=backend();
 const draft=admin.call('savePolicy',{key:'terms',sections:[{heading:'[Terms]',text:'<script>not HTML</script>'}]});
 const id=draft.data.policies[0].id;
 assert.equal(backend('e@company.test').call('policySnapshot').data.policies.length,0);
 admin.call('publishPolicy',{policyId:id});
 const employee=backend('e@company.test');employee.tenantSheets.sheet=admin.sheets;admin.sheets.sessions.push(employee.sheets.sessions[1]);
 const visible=employee.call('policySnapshot');assert.equal(visible.data.policies[0].sections[0].text,'<script>not HTML</script>');
 assert.equal(employee.call('acknowledgePolicy',{policyId:id,version:1}).ok,true);
 assert.equal(employee.call('policySnapshot').data.policies[0].acknowledged,true);
 assert.equal(employee.call('publishPolicy',{policyId:id}).ok,false);
 assert.equal(employee.call('savePolicy',{key:'terms',organizationId:'other-org',sections:[{heading:'x',text:'y'}]}).ok,false);
});

test('a new published policy version requires a new acknowledgement',()=>{
 const b=backend(),first=b.call('savePolicy',{key:'security',sections:[{heading:'One',text:'Version one'}]}),firstId=first.data.policies[0].id;
 b.call('publishPolicy',{policyId:firstId});
 const employee=backend('e@company.test');employee.tenantSheets.sheet=b.sheets;b.sheets.sessions.push(employee.sheets.sessions[1]);employee.call('acknowledgePolicy',{policyId:firstId,version:1});
 const second=b.call('savePolicy',{key:'security',sections:[{heading:'Two',text:'Version two'}]});
 b.call('publishPolicy',{policyId:second.data.policies[0].id});
 const snapshot=employee.call('policySnapshot').data.policies[0];
 assert.equal(snapshot.version,2);assert.equal(snapshot.acknowledged,false);
});
