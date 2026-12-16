import test from 'node:test';
import assert from 'node:assert/strict';
import {backend} from './helpers/backend.mjs';

test('tenant attendance settings enforce grace, required late reason, immutable office time, and organization isolation',()=>{
 const b=backend();
 let clock='09:45';
 const defaultFormatter=b.ctx.Utilities.formatDate;
 b.ctx.Utilities.formatDate=(_date,_zone,pattern)=>pattern==='HH:mm'?clock:pattern==='yyyy-MM-dd'?'2026-10-14':defaultFormatter(_date,_zone,pattern);
 assert.deepEqual(JSON.parse(JSON.stringify(b.call('bootstrap').data.db.officeAttendance)),{officeStartTime:'09:30',gracePeriodMinutes:15});
 const onTime=b.call('attendance',{kind:'in',compact:true});
 assert.equal(onTime.ok,true);assert.equal(onTime.data.attendance.lateMinutes,0);assert.equal(onTime.data.attendance.officeTimeUsed,'09:30');
 b.call('attendance',{kind:'out',compact:true});
 clock='09:46';const before=b.sheets.attendance.length;
 const missing=b.call('attendance',{kind:'in',compact:true});
 assert.equal(missing.ok,false);assert.equal(missing.code,'LATE_REASON_REQUIRED');assert.equal(missing.details.lateMinutes,1);assert.equal(b.sheets.attendance.length,before);
 const late=b.call('attendance',{kind:'in',lateReason:'Traffic delay',compact:true});
 assert.equal(late.ok,true);assert.equal(late.data.attendance.lateMinutes,1);assert.equal(late.data.attendance.lateReason,'Traffic delay');
 b.call('attendance',{kind:'out',compact:true});
 assert.equal(b.call('saveOfficeAttendanceSettings',{officeStartTime:'09:00',gracePeriodMinutes:15}).ok,true);
 clock='09:20';const changed=b.call('attendance',{kind:'in',lateReason:'Public transport delay',compact:true});
 assert.equal(changed.ok,true);assert.equal(changed.data.attendance.lateMinutes,5);assert.equal(changed.data.attendance.officeTimeUsed,'09:00');
 const old=b.call('attendanceSnapshot').data.attendance.find(row=>row.id===onTime.data.attendance.id);
 assert.equal(old.lateMinutes,0);assert.equal(old.officeTimeUsed,'09:30');

 const second=b.addOrganization('org-2','sheet-2');
 const employee={id:'a2',name:'second-admin',email:'second-admin@company.test',role:'Admin',status:'Active'};
 second.employees.push(b.schemas.employees.map(key=>employee[key]??''));
 const firstCredential=b.sheets.credentials[1].slice();firstCredential[0]='c-a2';firstCredential[1]='a2';firstCredential[2]=employee.email;second.credentials.push(firstCredential);
 const token='test-token-second-organization-session-with-more-than-forty-characters';
 second.sessions.push(b.schemas.sessions.map(key=>({id:'session-2',employeeId:'a2',tokenHash:b.digest(token),expires:'2099-01-01T00:00:00.000Z',revoked:'',created:new Date().toISOString()})[key]??''));
 b.masterSheets.OrgUsers.push([employee.email,'org-2',new Date().toISOString()]);
 b.masterSheets.TenantSessions.push([b.digest(token),'org-2','2099-01-01T00:00:00.000Z',new Date().toISOString(),'session']);
 const token2=token;
 assert.equal(b.call('saveOfficeAttendanceSettings',{officeStartTime:'10:00',gracePeriodMinutes:5},token2).ok,true);
 clock='10:06';const secondLate=b.call('attendance',{kind:'in',lateReason:'Bus delay',compact:true},token2);
 assert.equal(secondLate.ok,true);assert.equal(secondLate.data.attendance.lateMinutes,1);assert.equal(secondLate.data.attendance.officeTimeUsed,'10:00');
 const firstPolicy=b.call('bootstrap').data.db.officeAttendance;
 assert.deepEqual(JSON.parse(JSON.stringify(firstPolicy)),{officeStartTime:'09:00',gracePeriodMinutes:15});
});

test('employees can read their own late reason while team and other-employee reasons are redacted',()=>{
 const b=backend('e@company.test');
 b.sheets.attendance.push(b.schemas.attendance.map(key=>({id:'own',employeeId:'e',date:'2026-10-14',checkIn:'2026-10-14T04:30:00Z',lateMinutes:1,lateReason:'My delay',officeTimeUsed:'09:30'}[key]??'')));
 b.sheets.attendance.push(b.schemas.attendance.map(key=>({id:'other',employeeId:'x',date:'2026-10-14',checkIn:'2026-10-14T04:30:00Z',lateMinutes:2,lateReason:'Private reason',officeTimeUsed:'09:30'}[key]??'')));
 assert.equal(b.call('saveOfficeAttendanceSettings',{officeStartTime:'08:30',gracePeriodMinutes:0}).ok,false);
 const result=b.call('bootstrap').data.db.attendance;
 assert.equal(result.length,1);assert.equal(result[0].lateReason,'My delay');
});

