import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backend,password} from './helpers/backend.mjs';

const login=(b,id)=>b.call('login',{email:(id==='a'?'admin':id)+'@company.test',password},'').data.token;
const clock=(b,stamp)=>{b.ctx.Utilities.formatDate=(value,zone,pattern)=>{assert.equal(zone,'Asia/Kolkata');const local=new Date(new Date(stamp).getTime()+330*60000).toISOString();return pattern==='HH:mm'?local.slice(11,16):pattern==='yyyy-MM-dd'?local.slice(0,10):'2026';};};
const setField=(b,id,field,value,sheet=b.sheets)=>{const headers=sheet.employees[0],row=sheet.employees.find(item=>item[0]===id);row[headers.indexOf(field)]=value;};

test('Admin and HR birthday wishes reach the employee messages and notification inbox once per sender/day',()=>{
 const b=backend('h@company.test');clock(b,'2026-10-14T07:00:00Z');setField(b,'e','dateOfBirth','1994-10-14');
 const sent=b.call('sendBirthdayWish',{employeeId:'e',body:'Happy Birthday Dev! 🎉'});assert.equal(sent.ok,true,sent.error);
 const employee=login(b,'e'),messages=b.call('messageSnapshot',{},employee).data.messages;assert.equal(messages.length,1);assert.match(messages[0].body,/Happy Birthday Dev/);
 const inbox=b.call('notificationSnapshot',{},employee).data;assert.equal(inbox.unread,1);assert.equal(inbox.items[0].collection,'messages');assert.match(inbox.items[0].message,/Birthday wishes/);
 const repeated=b.call('sendBirthdayWish',{employeeId:'e',body:'Another birthday wish!'});assert.equal(repeated.ok,false);assert.match(repeated.error,/already sent/);
});

test('birthday wishes reject non-birthdays, invalid text and employee senders',()=>{
 const b=backend('h@company.test');clock(b,'2026-10-14T07:00:00Z');setField(b,'e','dateOfBirth','1994-10-15');
 assert.equal(b.call('sendBirthdayWish',{employeeId:'e',body:'Happy Birthday Dev!'}).ok,false);
 setField(b,'e','dateOfBirth','1994-10-14');assert.equal(b.call('sendBirthdayWish',{employeeId:'e',body:'no'}).ok,false);
 assert.equal(b.call('sendBirthdayWish',{employeeId:'e',body:'Happy Birthday Dev!'},login(b,'e')).ok,false);
 assert.equal(b.sheets.messages.length,1);
});

test('birthday wishes cannot cross organization boundaries',()=>{
 const b=backend('h@company.test'),second=b.addOrganization('org-b','sheet-b','Other Company'),token='other-tenant-hr-token-012345678901234567890123456789';
 const headers=second.employees[0];second.employees.push(headers.map(key=>({id:'other-bday',name:'Other Employee',email:'other@company.test',role:'Employee',status:'Active',dateOfBirth:'1990-10-14'}[key]??'')));
 second.employees.push(headers.map(key=>({id:'hr-b',name:'Other HR',email:'hrb@other.test',role:'HR',status:'Active'}[key]??'')));
 const credentials=second.credentials[0];second.credentials.push(credentials.map(key=>({id:'other-cred',employeeId:'hr-b',email:'hrb@other.test',passwordHash:b.sheets.credentials.find(row=>row[1]==='h')[3],failedAttempts:0}[key]??'')));
 const session=b.digest(token);second.sessions.push(second.sessions[0].map(key=>({id:'other-session',employeeId:'hr-b',tokenHash:session,expires:'2099-01-01T00:00:00Z',revoked:'',created:new Date().toISOString()}[key]??'')));
 b.addOrgUser('hrb@other.test','org-b');b.masterSheets.TenantSessions.push([session,'org-b','2099-01-01T00:00:00Z',new Date().toISOString(),'session']);
 clock(b,'2026-10-14T07:00:00Z');setField(b,'e','dateOfBirth','1990-10-14');
 assert.equal(b.call('sendBirthdayWish',{employeeId:'other-bday',body:'Happy Birthday!'}).ok,false);
 const other=b.ctx.api({action:'sendBirthdayWish',token,payload:{employeeId:'e',body:'Happy Birthday!'}});assert.equal(other.ok,false);assert.equal(second.messages.length,1);
});

test('February 29 birthdays accept leap-day wishes and follow the existing February 28 celebration in non-leap years',()=>{
 const b=backend('admin@company.test');clock(b,'2024-02-29T05:00:00Z');setField(b,'e','dateOfBirth','1992-02-29');
 assert.equal(b.call('sendBirthdayWish',{employeeId:'e',body:'Happy Birthday!'}).ok,true);
 const c=backend('admin@company.test');clock(c,'2025-02-28T05:00:00Z');setField(c,'e','dateOfBirth','1992-02-29');
 assert.equal(c.call('sendBirthdayWish',{employeeId:'e',body:'Happy Birthday!'}).ok,true);
});
