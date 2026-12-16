import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import vm from 'node:vm';
import {backend,password} from './helpers/backend.mjs';

const platformEmail='platform-meetings@example.test';
function platform(b){
 b.ctx.setupMaster();
 b.masterSheets.PlatformAdmins.push(['platform-admin',platformEmail,bcrypt.hashSync(password,12),'Active',new Date().toISOString(),'']);
 const login=b.callPlatform('platformLogin',{email:platformEmail,password});assert.equal(login.ok,true,login.error);return login.data.token;
}
function registrationOtp(b){return (b.emails.at(-1)?.body||'').match(/\b\d{6}\b/)?.[0];}
async function registerAndVerify(b,{name,companyEmail,adminEmail}){
 const submitted=b.call('registerOrganization',{name,industry:'Technology',size:'11-50',email:companyEmail,phone:'+1 555 555 0100',address:'10 Main Street',country:'India',timezone:'Asia/Kolkata',adminName:'Workspace Admin',adminDesignation:'Director',adminEmail,password:'registration-pass-1',confirmPassword:'registration-pass-1',termsAccepted:true},'');
 assert.equal(submitted.ok,true,submitted.error);
 const verified=b.call('verifyOrganizationOtp',{email:adminEmail,otp:registrationOtp(b)},'');assert.equal(verified.ok,true,verified.error);
 return {id:b.masterSheets.Organizations.at(-1)[0],adminEmail};
}
function organizationTenant(b,id){
 const organization=b.masterSheets.Organizations.find(row=>row[0]===id);assert.ok(organization,`organization ${id} exists`);return b.tenantSheets[organization[10]];
}
function provisionForOrganization(b,id,forceSync=false){
 const organization=b.masterSheets.Organizations.find(row=>row[0]===id);assert.ok(organization,`organization ${id} exists`);
 return b.ctx.withOrganizationContext_({id,spreadsheetId:organization[10]},()=>b.ctx.provisionOrganizationMeetings_(forceSync));
}
function objectRows(headers,rows){return rows.map(row=>Object.fromEntries(headers.map((field,index)=>[field,row[index]])));}
function installCalendarMock(b){
 const events=new Map(),calendars=new Map(),control={failAfterCalendarCreate:false},calls={calendarInsert:[],calendarList:[],insert:[],get:[],patch:[],remove:[]};let linkNumber=0,calendarNumber=0;
 const clone=value=>JSON.parse(JSON.stringify(value));
 const key=(calendarId,eventId)=>`${calendarId}:${eventId}`;
 b.ctx.Calendar={CalendarList:{
  list(options){calls.calendarList.push(clone(options));return {items:[...calendars.values()].map(clone),nextPageToken:''};}
 },Calendars:{
  insert(resource){
   calls.calendarInsert.push(clone(resource));const id=`created-calendar-${++calendarNumber}`,calendar={...clone(resource),id,accessRole:'owner'};calendars.set(id,calendar);
   if(control.failAfterCalendarCreate){control.failAfterCalendarCreate=false;throw Error('simulated response loss after calendar creation');}
   return clone(calendar);
  }
 },Events:{
  insert(resource,calendarId,options){
   calls.insert.push({resource:clone(resource),calendarId,options:clone(options)});
   const link=`https://meet.google.com/test-${++linkNumber}-code`,event={...clone(resource),hangoutLink:link,organizer:{email:calendars.has(calendarId)?'deployment-owner@example.test':calendarId},conferenceData:{createRequest:{requestId:resource.conferenceData.createRequest.requestId,status:{statusCode:'success'}},entryPoints:[{entryPointType:'video',uri:link}]}};
   events.set(key(calendarId,event.id),event);return clone(event);
  },
  get(calendarId,eventId){
   calls.get.push({calendarId,eventId});const event=events.get(key(calendarId,eventId));if(!event)throw Error('Not Found');return clone(event);
  },
  patch(resource,calendarId,eventId,options){
   calls.patch.push({resource:clone(resource),calendarId,eventId,options:clone(options)});
   const event=events.get(key(calendarId,eventId));if(!event)throw Error('Not Found');
   const updated={...event,...clone(resource),id:eventId,organizer:event.organizer};
   if(resource.conferenceData&&!updated.hangoutLink){const link=`https://meet.google.com/test-${++linkNumber}-code`;updated.hangoutLink=link;updated.conferenceData={...clone(resource.conferenceData),entryPoints:[{entryPointType:'video',uri:link}]};}
   events.set(key(calendarId,eventId),updated);return clone(updated);
  },
  remove(calendarId,eventId,options){calls.remove.push({calendarId,eventId,options});if(!events.has(key(calendarId,eventId)))throw Error('Not Found 404');events.delete(key(calendarId,eventId));}
 }};
 return {events,calendars,calls,control,api:b.ctx.Calendar};
}
function fixCalendarTime(b){
 const fixed=Date.parse('2026-07-06T12:00:00.000Z');
 b.ctx.fixedMeetingNow=fixed;
 vm.runInContext(`const NativeDate=Date; Date=class extends NativeDate { constructor(...args){super(...(args.length?args:[${fixed}]));} static now(){return ${fixed};} };`,b.ctx);
 b.ctx.Utilities.formatDate=(value,timeZone,pattern)=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(value).map(part=>[part.type,part.value]));
  const date=`${parts.year}-${parts.month}-${parts.day}`;return pattern==='yyyy-MM-dd'?date:`${date} ${parts.hour}:${parts.minute}`;
 };
}

test('organization approval creates two distinct private Meet events on its configured organizer calendar',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Meetings One',companyEmail:'one-company@example.test',adminEmail:'one-admin@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'one-admin-calendar@example.test'});fixCalendarTime(b);
 const approval=b.callPlatform('approveOrganization',{id:org.id},platformToken);assert.equal(approval.ok,true,approval.error);
 assert.equal(calendar.calls.insert.length,2,JSON.stringify({approval,map:b.properties.MEETING_CALENDAR_IDS,errors:b.consoleErrors,meetingRows:Object.fromEntries(Object.entries(b.tenantSheets).map(([id,sheets])=>[id,sheets.meetings]))}));
 const stored=b.tenantSheets[b.masterSheets.Organizations.find(row=>row[0]===org.id)[10]].meetings;
 assert.deepEqual(stored[0],Array.from(b.schemas.meetings));
 const configs=stored.slice(1).map((row,index)=>Object.fromEntries(b.schemas.meetings.map((field,column)=>[field,row[column]])));
 assert.deepEqual(configs.map(row=>row.title),['Morning meeting','EOD meeting']);
 assert.ok(configs.every(row=>row.url.startsWith('https://meet.google.com/')));
 assert.notEqual(configs[0].url,configs[1].url);
 assert.ok(configs.every(row=>row.provisioningStatus==='ACTIVE'));
 assert.ok(configs.every(row=>row.organizerCalendarId==='one-admin-calendar@example.test'));
 for(const call of calendar.calls.insert){
  assert.equal(call.calendarId,'one-admin-calendar@example.test');assert.equal(call.options.conferenceDataVersion,1);assert.equal(call.options.sendUpdates,'all');
  assert.equal(call.resource.visibility,'private');assert.equal(call.resource.guestsCanModify,false);assert.equal(call.resource.guestsCanInviteOthers,false);assert.equal(call.resource.guestsCanSeeOtherGuests,false);
  assert.equal(call.resource.conferenceData.createRequest.conferenceSolutionKey.type,'hangoutsMeet');
  assert.deepEqual(Array.from(call.resource.recurrence),['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR']);
  assert.deepEqual(JSON.parse(JSON.stringify(call.resource.attendees)),[{email:'one-admin@example.test'}]);
 }
 const startTimes=calendar.calls.insert.map(call=>call.resource.start.dateTime);
 assert.deepEqual(startTimes,['2026-07-07T05:00:00.000Z','2026-07-06T13:00:00.000Z']);
});

test('approval automatically creates separate owner calendars and persists calendar, event and Meet IDs per tenant',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),one=await registerAndVerify(b,{name:'Auto Calendar One',companyEmail:'auto-one@example.test',adminEmail:'auto-one-admin@example.test'}),two=await registerAndVerify(b,{name:'Auto Calendar Two',companyEmail:'auto-two@example.test',adminEmail:'auto-two-admin@example.test'});
 fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:one.id},platformToken).ok,true);
 assert.equal(b.callPlatform('approveOrganization',{id:two.id},platformToken).ok,true);
 assert.equal(calendar.calls.calendarInsert.length,2,'one secondary calendar is created for each approved organization without a script-property map');
 assert.equal(calendar.events.size,4);
 assert.equal(new Set([...calendar.events.values()].map(event=>event.hangoutLink)).size,4,'each recurring meeting has an independent conference URL');
 assert.deepEqual(new Set([...calendar.events.values()].map(event=>event.organizer.email)),new Set(['deployment-owner@example.test']),'the authorized deployment user owns these calendars; the organization is not represented as their owner');
 const tenantCalendars=[];
 for(const organization of [one,two]){
  const tenant=organizationTenant(b,organization.id),meetings=objectRows(b.schemas.meetings,tenant.meetings.slice(1)),settings=objectRows(b.schemas.settings,tenant.settings.slice(1));
  const savedCalendar=settings.find(row=>row.id==='meetingCalendarId')?.value;
  assert.ok(savedCalendar,'calendar ID is saved in the organization settings sheet');tenantCalendars.push(savedCalendar);
  assert.deepEqual(meetings.map(row=>row.title),['Morning meeting','EOD meeting']);
  assert.ok(meetings.every(row=>row.organizerCalendarId===savedCalendar&&row.calendarEventId&&row.url.startsWith('https://meet.google.com/')&&row.provisioningStatus==='ACTIVE'));
  assert.equal(new Set(meetings.map(row=>row.calendarEventId)).size,2);
 }
 assert.equal(new Set(tenantCalendars).size,2);
 assert.ok([...calendar.events.keys()].every(key=>tenantCalendars.includes(key.slice(0,key.lastIndexOf(':')))),'each tenant event is written to that tenant’s saved calendar');
 const beforeEvents=calendar.events.size,beforeCalendars=calendar.calls.calendarInsert.length;
 for(const organization of [one,two])assert.equal(provisionForOrganization(b,organization.id).state,'ACTIVE');
 assert.equal(calendar.events.size,beforeEvents);assert.equal(calendar.calls.calendarInsert.length,beforeCalendars,'scheduled retries reuse persisted IDs without duplicating calendars or events');
});

test('ambiguous calendar-create response is recovered by its marker without inserting a duplicate',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Calendar Recovery',companyEmail:'calendar-recovery@example.test',adminEmail:'calendar-recovery-admin@example.test'});
 calendar.control.failAfterCalendarCreate=true;fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true,'calendar failure does not roll back organization approval');
 assert.equal(calendar.calls.calendarInsert.length,1);assert.equal(calendar.events.size,0);
 const pending=objectRows(b.schemas.meetings,organizationTenant(b,org.id).meetings.slice(1));assert.ok(pending.every(row=>row.provisioningStatus==='RETRY_PENDING'));
 assert.equal(provisionForOrganization(b,org.id).state,'ACTIVE');
 assert.equal(calendar.calls.calendarInsert.length,1,'retry finds the calendar by its stable description marker');assert.equal(calendar.events.size,2);
 const settings=objectRows(b.schemas.settings,organizationTenant(b,org.id).settings.slice(1));assert.equal(settings.find(row=>row.id==='meetingCalendarId')?.value,[...calendar.calendars.keys()][0]);
});

test('existing calendar mappings and meeting settings are preserved and conflicting changes fail closed',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Preserved Meeting Setup',companyEmail:'preserve-company@example.test',adminEmail:'preserve-admin@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'preserved-calendar@example.test'});fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true);
 const before=objectRows(b.schemas.meetings,organizationTenant(b,org.id).meetings.slice(1)).map(row=>({id:row.id,title:row.title,time:row.time,daysOfWeek:row.daysOfWeek,url:row.url,calendarEventId:row.calendarEventId,organizerCalendarId:row.organizerCalendarId}));
 const settings=objectRows(b.schemas.settings,organizationTenant(b,org.id).settings.slice(1));assert.equal(settings.find(row=>row.id==='meetingCalendarId')?.value,'preserved-calendar@example.test');
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'different-calendar@example.test'});
 const conflict=provisionForOrganization(b,org.id);assert.equal(conflict.state,'RETRY_PENDING');
 const after=objectRows(b.schemas.meetings,organizationTenant(b,org.id).meetings.slice(1)).map(row=>({id:row.id,title:row.title,time:row.time,daysOfWeek:row.daysOfWeek,url:row.url,calendarEventId:row.calendarEventId,organizerCalendarId:row.organizerCalendarId}));
 assert.deepEqual(after,before,'configuration, links, and saved calendar mapping are not silently replaced');
 assert.equal(calendar.calls.calendarInsert.length,0);assert.equal(calendar.events.size,2);
});

test('legacy primary-calendar meeting is moved only after its replacement Meet event is ready',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Legacy Meeting Migration',companyEmail:'legacy-meeting-company@example.test',adminEmail:'legacy-meeting-admin@example.test'});
 fixCalendarTime(b);b.ctx.Calendar=undefined;
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true);
 const tenant=organizationTenant(b,org.id),headers=b.schemas.meetings,row=tenant.meetings[1].slice(),legacyId=b.ctx.meetingEventId_('legacy-primary-morning');
 row[headers.indexOf('calendarEventId')]=legacyId;row[headers.indexOf('url')]='https://meet.google.com/legacy-old-link';row[headers.indexOf('provisioningStatus')]='ACTIVE';tenant.meetings[1]=row;
 calendar.events.set(`primary:${legacyId}`,{id:legacyId,hangoutLink:'https://meet.google.com/legacy-old-link',summary:'Morning meeting'});
 b.ctx.Calendar=calendar.api;
 const tenantRecord=b.masterSheets.Organizations.find(item=>item[0]===org.id);
 const result=b.ctx.withOrganizationContext_({id:org.id,spreadsheetId:tenantRecord[10]},()=>b.ctx.provisionOrganizationMeetings_(true));
 assert.equal(result.state,'ACTIVE');assert.equal(calendar.events.has(`primary:${legacyId}`),false,'the legacy primary event is removed after the replacement link is active');
 assert.ok(calendar.events.has(`${[...calendar.calendars.keys()][0]}:${legacyId}`),'the existing event ID is retained during migration');
 const saved=objectRows(headers,tenant.meetings.slice(1)).find(item=>item.key==='morning');
 assert.equal(saved.organizerCalendarId,[...calendar.calendars.keys()][0]);assert.notEqual(saved.url,'https://meet.google.com/legacy-old-link');
});

test('Calendar retries use event IDs and correct argument order without duplicating events',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Idempotent Meetings',companyEmail:'idempotent-company@example.test',adminEmail:'idempotent-admin@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'idempotent-admin-calendar@example.test'});fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true);
 const before=calendar.events.size,beforeGets=calendar.calls.get.length,beforePatches=calendar.calls.patch.length;
 const result=provisionForOrganization(b,org.id);assert.equal(result.state,'ACTIVE');assert.equal(calendar.events.size,before);
 assert.equal(calendar.calls.get.length,beforeGets);assert.equal(calendar.calls.patch.length,beforePatches,'unchanged meetings are not needlessly re-patched on every schedule run');
 const sheetId=b.masterSheets.Organizations.find(row=>row[0]===org.id)[10];
 const forced=b.ctx.withOrganizationContext_({id:org.id,spreadsheetId:sheetId},()=>b.ctx.provisionOrganizationMeetings_(true));assert.equal(forced.state,'ACTIVE');
 assert.equal(calendar.events.size,before);assert.equal(calendar.calls.get.length,beforeGets+2);assert.equal(calendar.calls.patch.length,beforePatches+2);
 for(const call of calendar.calls.get.slice(beforeGets))assert.equal(call.calendarId,'idempotent-admin-calendar@example.test');
 for(const call of calendar.calls.patch.slice(beforePatches)){assert.equal(call.calendarId,'idempotent-admin-calendar@example.test');assert.equal(call.options.sendUpdates,'all');assert.ok(Array.isArray(call.resource.attendees));}
});

test('missing Calendar authorization leaves meetings pending and owner authorization provisions them without a manual map',()=>{
 const b=backend(),calendar=installCalendarMock(b);fixCalendarTime(b);const calendarApi=b.ctx.Calendar;
 b.ctx.withOrganizationContext_({id:'org-1',spreadsheetId:'sheet'},()=>{
  b.ctx.Calendar=undefined;
  const unauthorized=b.ctx.provisionOrganizationMeetings_();assert.equal(unauthorized.state,'PENDING_AUTHORIZATION');
  assert.ok(b.sheets.meetings.slice(1).every(row=>row[12]==='PENDING_AUTHORIZATION'));
 });
 assert.equal(calendar.calls.insert.length,0);
 b.ctx.Calendar=calendarApi;const retry=b.ctx.withOrganizationContext_({id:'org-1',spreadsheetId:'sheet'},()=>b.ctx.provisionOrganizationMeetings_());assert.equal(retry.state,'ACTIVE');
 assert.equal(calendar.calls.calendarInsert.length,1);assert.equal(calendar.calls.insert.length,2);assert.ok(b.sheets.meetings.slice(1).every(row=>row[12]==='ACTIVE'));
});

test('legacy Sheet date cells migrate in the organization timezone and default meetings remain undeletable',()=>{
 const b=backend(),headers=Array.from(b.schemas.meetings);
 b.ctx.Utilities.formatDate=(value,timeZone,pattern)=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(value).map(part=>[part.type,part.value]));
  return pattern==='HH:mm'?`${parts.hour}:${parts.minute}`:`${parts.year}-${parts.month}-${parts.day}`;
 };
 assert.equal(b.call('listMeetings').ok,true);
 const morning=b.sheets.meetings.find(row=>row[0]==='org-1-morning');
 morning[headers.indexOf('time')]=new Date('1899-12-30T05:08:50.000Z');
 morning[headers.indexOf('key')]='';morning[headers.indexOf('departments')]=JSON.stringify(['Engineering']);
 const eod=b.sheets.meetings.find(row=>row[0]==='org-1-eod');eod[headers.indexOf('time')]=new Date('1899-12-30T13:08:50.000Z');
 const listed=b.call('listMeetings');assert.equal(listed.ok,true,listed.error);
 const migrated=listed.data.find(item=>item.id==='org-1-morning');
 assert.equal(migrated.time,'10:30');assert.equal(migrated.key,'morning');assert.deepEqual(Array.from(migrated.departments),[]);assert.equal(migrated.provisioningStatus,'PENDING_AUTHORIZATION');
 assert.equal(eod&&listed.data.find(item=>item.id==='org-1-eod').time,'18:30','EOD retains its organization-local wall time');
 assert.equal(morning[headers.indexOf('time')],'10:30','the old Morning date cell is rewritten as HH:mm text');
 assert.equal(eod[headers.indexOf('time')],'18:30','the old EOD date cell is rewritten as HH:mm text');
 assert.ok(b.formatCalls.some(call=>call.collection==='meetings'&&call.col===5&&call.pattern==='@'));
 const deletion=b.call('deleteMeeting',{id:'org-1-morning'});assert.equal(deletion.ok,false);assert.match(deletion.error,/cannot be deleted/);
});

test('scheduled provisioning retries pending meetings and reuses the same calendar and events',()=>{
 const b=backend(),calendar=installCalendarMock(b);fixCalendarTime(b);
 const calendarApi=b.ctx.Calendar;b.ctx.Calendar=undefined;
 const first=provisionForOrganization(b,'org-1');assert.equal(first.state,'PENDING_AUTHORIZATION');
 b.ctx.Calendar=calendarApi;
 const scheduled=b.ctx.processNotificationSchedule_();assert.deepEqual(Array.from(scheduled.organizationsFailed),[]);
 assert.equal(calendar.calls.calendarInsert.length,1);assert.equal(calendar.calls.insert.length,2);assert.equal(calendar.events.size,2);
 const retried=b.ctx.processNotificationSchedule_();assert.deepEqual(Array.from(retried.organizationsFailed),[]);
 assert.equal(calendar.calls.calendarInsert.length,1);assert.equal(calendar.calls.insert.length,2);assert.equal(calendar.events.size,2);
});

test('Dashboard meeting fetch retries stale pending Meet provisioning and does not duplicate events',()=>{
 const b=backend(),calendar=installCalendarMock(b);fixCalendarTime(b);const calendarApi=b.ctx.Calendar;
 b.ctx.Calendar=undefined;
 assert.equal(provisionForOrganization(b,'org-1').state,'PENDING_AUTHORIZATION');
 const headers=Array.from(b.schemas.meetings),stale=new Date(b.ctx.fixedMeetingNow-6*60*1000).toISOString();
 for(const row of b.sheets.meetings.slice(1)){row[headers.indexOf('lastSyncedAt')]=stale;row[headers.indexOf('provisioningStatus')]='PENDING_AUTHORIZATION';}
 b.ctx.Calendar=calendarApi;
 const first=b.call('listMeetings');assert.equal(first.ok,true,first.error);assert.ok(first.data.every(meeting=>meeting.url.startsWith('https://meet.google.com/')));
 assert.equal(calendar.calls.calendarInsert.length,1);assert.equal(calendar.calls.insert.length,2);assert.equal(calendar.events.size,2);
 const second=b.call('listMeetings');assert.equal(second.ok,true,second.error);
 assert.equal(calendar.calls.calendarInsert.length,1,'the retry reuses the tenant calendar');assert.equal(calendar.calls.insert.length,2,'a fresh Dashboard request does not duplicate recurring events');assert.equal(calendar.events.size,2);
});

test('production meeting API is authenticated, tenant scoped, and supports Admin settings CRUD',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b);
 const one=await registerAndVerify(b,{name:'Tenant One Meetings',companyEmail:'one-company@example.test',adminEmail:'one-owner@example.test'});
 const two=await registerAndVerify(b,{name:'Tenant Two Meetings',companyEmail:'two-company@example.test',adminEmail:'two-owner@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[one.id]:'one-calendar@example.test',[two.id]:'two-calendar@example.test'});fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:one.id},platformToken).ok,true);
 assert.equal(b.callPlatform('approveOrganization',{id:two.id},platformToken).ok,true);
 assert.equal(calendar.events.size,4);
 assert.equal(new Set([...calendar.events.values()].map(event=>event.hangoutLink)).size,4);
 assert.deepEqual(new Set([...calendar.events.values()].map(event=>event.organizer.email)),new Set(['one-calendar@example.test','two-calendar@example.test']));
 for(const event of calendar.events.values()){
  const expectedAdmin=event.organizer.email==='one-calendar@example.test'?one.adminEmail:two.adminEmail;
  assert.deepEqual(event.attendees.map(attendee=>attendee.email),[expectedAdmin],'a tenant calendar event contains only that tenant’s active member addresses');
 }
 const simultaneousMorningEvents=[...calendar.events.values()].filter(event=>event.summary==='Morning meeting');
 assert.equal(simultaneousMorningEvents.length,2);
 assert.equal(new Set(simultaneousMorningEvents.map(event=>event.start.dateTime)).size,1,'separate organizations can hold Morning meetings at the same time');
 assert.equal(new Set(simultaneousMorningEvents.map(event=>event.organizer.email)).size,2,'simultaneous meetings use separate organizer calendars');
 const loginOne=b.call('login',{email:one.adminEmail,password:'registration-pass-1'},'');assert.equal(loginOne.ok,true,loginOne.error);
 const loginTwo=b.call('login',{email:two.adminEmail,password:'registration-pass-1'},'');assert.equal(loginTwo.ok,true,loginTwo.error);
 const forged=b.ctx.api({action:'listMeetings',token:loginOne.data.token,organizationId:two.id,payload:{organizationId:two.id}});
 assert.equal(forged.ok,true,forged.error);assert.ok(forged.data.every(meeting=>meeting.url.includes('meet.google.com')));assert.deepEqual(new Set(forged.data.map(meeting=>meeting.id)),new Set([`${one.id}-morning`,`${one.id}-eod`]),'a forged organization ID cannot switch the authenticated tenant');
 const other=b.call('listMeetings',{organizationId:one.id},loginTwo.data.token);assert.equal(other.ok,true,other.error);assert.deepEqual(new Set(other.data.map(meeting=>meeting.id)),new Set([`${two.id}-morning`,`${two.id}-eod`]),'a second tenant session cannot read the first tenant meeting rows');
 const meeting=b.call('saveMeeting',{meeting:{title:'Project review',description:'',time:'14:00',daysOfWeek:[1,3],timeZone:'Asia/Kolkata',url:'https://meet.google.com/project-review',enabled:true,departments:[]},organizationId:two.id},loginOne.data.token);
 assert.equal(meeting.ok,true,meeting.error);assert.equal(meeting.data.title,'Project review');
 assert.equal(b.call('deleteMeeting',{id:meeting.data.id,organizationId:two.id},loginOne.data.token).ok,true);
 assert.equal(b.call('deleteMeeting',{id:forged.data[0].id},loginOne.data.token).ok,false,'mandatory meetings cannot be deleted');
 assert.equal(b.call('saveMeeting',{meeting:{...meeting.data,id:'org-'+two.id+'-morning',title:'Cross-tenant edit'},organizationId:two.id},loginOne.data.token).ok,false);
 assert.ok(calendar.calls.insert.every(call=>['one-calendar@example.test','two-calendar@example.test'].includes(call.calendarId)));
});

test('HR and employees can join meetings but only the Company Admin can save, enable or delete meeting configurations',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Meeting Role Controls',companyEmail:'meeting-role-company@example.test',adminEmail:'meeting-role-admin@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'meeting-role-calendar@example.test'});fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true);
 const admin=b.call('login',{email:org.adminEmail,password:'registration-pass-1'},'');assert.equal(admin.ok,true,admin.error);
 const hr=b.call('create',{collection:'employees',record:{name:'Meeting HR',email:'meeting-hr@example.test',role:'HR',status:'Active',department:'People',designation:'HR Manager'}},admin.data.token);assert.equal(hr.ok,true,hr.error);
 const hrId=hr.data.db.employees.find(employee=>employee.email==='meeting-hr@example.test').id,hrPassword='Meeting HR Password 2026!';
 assert.equal(b.call('setInitialPassword',{employeeId:hrId,password:hrPassword},admin.data.token).ok,true);
 const hrLogin=b.call('login',{email:'meeting-hr@example.test',password:hrPassword},'');assert.equal(hrLogin.ok,true,hrLogin.error);
 const hrMeetings=b.call('listMeetings',{},hrLogin.data.token);assert.equal(hrMeetings.ok,true,hrMeetings.error);assert.equal(hrMeetings.data.length,2);
 const morning=hrMeetings.data.find(item=>item.key==='morning');
 assert.equal(b.call('saveMeeting',{meeting:{...morning,title:'HR attempted change'}},hrLogin.data.token).ok,false);
 const custom=b.call('saveMeeting',{meeting:{title:'Project review',description:'',time:'14:00',daysOfWeek:[1,3],timeZone:'Asia/Kolkata',url:'https://meet.google.com/role-review',enabled:true,departments:[]}},admin.data.token);
 assert.equal(custom.ok,true,custom.error);
 assert.equal(b.call('deleteMeeting',{id:custom.data.id},hrLogin.data.token).ok,false);
 assert.equal(b.call('saveMeeting',{meeting:{...morning,enabled:false},organizationId:org.id},hrLogin.data.token).ok,false,'HR cannot disable an organization meeting');
});

test('saving a Morning meeting persists settings across refresh and a fresh login',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Meeting Save Persistence',companyEmail:'meeting-save-company@example.test',adminEmail:'meeting-save-admin@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'meeting-save-calendar@example.test'});fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true);
 const login=b.call('login',{email:org.adminEmail,password:'registration-pass-1'},'');assert.equal(login.ok,true,login.error);
 const morning=b.call('listMeetings',{},login.data.token).data.find(item=>item.key==='morning');
 const saved=b.call('saveMeeting',{meeting:{...morning,title:'Updated Morning Stand-up',time:'11:15',enabled:true,departments:['Engineering']}},login.data.token);
 assert.equal(saved.ok,true,saved.error);assert.equal(saved.data.departments.length,0,'Morning remains visible organization-wide');
 const refreshed=b.call('listMeetings',{},login.data.token).data.find(item=>item.id===morning.id);
 assert.equal(refreshed.title,'Updated Morning Stand-up');assert.equal(refreshed.time,'11:15');
 const newLogin=b.call('login',{email:org.adminEmail,password:'registration-pass-1'},'');assert.equal(newLogin.ok,true,newLogin.error);
 const afterLogin=b.call('listMeetings',{},newLogin.data.token).data.find(item=>item.id===morning.id);
 assert.equal(afterLogin.title,'Updated Morning Stand-up');assert.equal(afterLogin.time,'11:15');assert.equal(afterLogin.url,saved.data.url);
 const row=objectRows(b.schemas.meetings,organizationTenant(b,org.id).meetings.slice(1)).find(item=>item.id===morning.id);
 assert.equal(row.title,'Updated Morning Stand-up');assert.equal(row.time,'11:15');assert.ok(row.calendarEventId);assert.ok(row.url.startsWith('https://meet.google.com/'));
 const oldEventId=row.calendarEventId,disabled=b.call('saveMeeting',{meeting:{...afterLogin,enabled:false}},newLogin.data.token);
 assert.equal(disabled.ok,true,disabled.error);assert.equal(disabled.data.enabled,false);assert.equal(disabled.data.url,'');
 assert.ok(calendar.calls.remove.some(call=>call.eventId===oldEventId));assert.equal(calendar.events.size,1,'disabling removes the recurring Calendar event and its guest invitation');
 const disabledRow=objectRows(b.schemas.meetings,organizationTenant(b,org.id).meetings.slice(1)).find(item=>item.id===morning.id);
 assert.equal(disabledRow.provisioningStatus,'DISABLED');assert.equal(disabledRow.calendarEventId,'');
 const enabled=b.call('saveMeeting',{meeting:{...disabled.data,enabled:true}},newLogin.data.token);
 assert.equal(enabled.ok,true,enabled.error);assert.equal(enabled.data.enabled,true);assert.ok(enabled.data.url.startsWith('https://meet.google.com/'));
 const enabledRow=objectRows(b.schemas.meetings,organizationTenant(b,org.id).meetings.slice(1)).find(item=>item.id===morning.id);
 assert.notEqual(enabledRow.calendarEventId,oldEventId,'re-enabling creates a fresh recurring event ID');assert.equal(calendar.events.size,2);
});

test('all active members are invited, new employees sync, and deactivated employees are removed',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Guest Sync Meetings',companyEmail:'guest-company@example.test',adminEmail:'guest-admin@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'guest-calendar@example.test'});fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true);
 const adminLogin=b.call('login',{email:org.adminEmail,password:'registration-pass-1'},'');assert.equal(adminLogin.ok,true,adminLogin.error);
 const created=b.call('create',{collection:'employees',record:{name:'Active Member',email:'active-member@example.test',role:'Employee',department:'Engineering',designation:'Developer'}},adminLogin.data.token);
 assert.equal(created.ok,true,created.error);
 const events=[...calendar.events.values()];assert.equal(events.length,2);assert.ok(events.every(event=>event.attendees.some(attendee=>attendee.email==='active-member@example.test')));
 assert.ok(events.every(event=>!event.attendees.some(attendee=>attendee.email==='guest-company@example.test')));
 const memberId=created.data.db.employees.find(employee=>employee.email==='active-member@example.test').id,memberPassword='Member password 2026!';
 assert.equal(b.call('setInitialPassword',{employeeId:memberId,password:memberPassword},adminLogin.data.token).ok,true);
 const memberLogin=b.call('login',{email:'active-member@example.test',password:memberPassword},'');assert.equal(memberLogin.ok,true,memberLogin.error);
 const memberMeetings=b.call('listMeetings',{organizationId:'forged-other-organization'},memberLogin.data.token);assert.equal(memberMeetings.ok,true,memberMeetings.error);assert.equal(memberMeetings.data.length,2);
 assert.equal(b.call('saveMeeting',{meeting:{title:'Unauthorized',time:'12:00',daysOfWeek:[1],timeZone:'Asia/Kolkata',url:'https://meet.google.com/unauthorized',departments:[]}},memberLogin.data.token).ok,false);
 const inactive=b.call('employeeAccess',{id:memberId,role:'Employee',status:'Inactive'},adminLogin.data.token);
 assert.equal(inactive.ok,true,inactive.error);
 assert.ok([...calendar.events.values()].every(event=>!event.attendees.some(attendee=>attendee.email==='active-member@example.test')));
 assert.equal(b.call('listMeetings',{},memberLogin.data.token).ok,false,'deactivated employees cannot access meetings');
 const activeGuest=calendar.calls.patch.at(-1).resource.attendees;
 assert.ok(activeGuest.some(attendee=>attendee.email==='guest-admin@example.test'));
});

test('TEST meeting migration appends urgency and invitee fields safely and is repeatable',()=>{
 const b=backend(),oldHeaders=Array.from(b.schemas.meetings).slice(0,-3),otherTenant=b.addOrganization('org-2','sheet-2');b.sheets.meetings[0]=[...oldHeaders];otherTenant.meetings[0]=[...oldHeaders];
 b.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'test-script',masterSpreadsheetId:'master',organizationSpreadsheetIds:['sheet','sheet-2']});
 const first=b.ctx.migrateMeetingUrgencySchema();assert.equal(first.migrated,2);assert.deepEqual(b.sheets.meetings[0],Array.from(b.schemas.meetings));assert.deepEqual(otherTenant.meetings[0],Array.from(b.schemas.meetings));
 const second=b.ctx.migrateMeetingUrgencySchema();assert.equal(second.migrated,0);assert.equal(second.organizations[0].status,'already-current');
});

test('meeting invitees are enforced per employee and HR urgency queues an unread urgent notification',async()=>{
 const b=backend(),adminLogin=b.call('login',{email:'admin@company.test',password},'');assert.equal(adminLogin.ok,true,adminLogin.error);
 const created=b.call('saveMeeting',{meeting:{title:'Private review',description:'',time:'14:00',daysOfWeek:[1,2,3,4,5],timeZone:'Asia/Kolkata',url:'https://meet.google.com/private-review',enabled:true,departments:[],invitedEmployeeIds:['e']}},adminLogin.data.token);assert.equal(created.ok,true,created.error);
 const invited=b.call('login',{email:'e@company.test',password},''),notInvited=b.call('login',{email:'x@company.test',password},'');assert.equal(invited.ok,true);assert.equal(notInvited.ok,true);
 assert.ok(b.call('listMeetings',{},invited.data.token).data.some(item=>item.id===created.data.id));assert.ok(!b.call('listMeetings',{},notInvited.data.token).data.some(item=>item.id===created.data.id));
 const hr=b.call('login',{email:'h@company.test',password},'');assert.equal(hr.ok,true,hr.error);const morning=b.call('listMeetings',{},hr.data.token).data.find(item=>item.key==='morning');
 const urgent=b.call('saveMeeting',{meeting:{id:morning.id,urgent:true}},hr.data.token);assert.equal(urgent.ok,true,urgent.error);assert.equal(urgent.data.urgent,true);
 const inbox=b.call('notificationSnapshot',{},invited.data.token);assert.equal(inbox.ok,true,inbox.error);assert.ok(inbox.data.items.some(item=>item.collection==='meetings'&&item.urgent&&item.recordId===morning.id));
 const readAll=b.call('notificationRead',{all:true},invited.data.token);assert.equal(readAll.ok,true,readAll.error);assert.equal(readAll.data.unread,0,'Mark all as read clears the employee unread badge count');
 assert.equal(b.call('saveMeeting',{meeting:{id:created.data.id,urgent:true}},notInvited.data.token).ok,false,'employees cannot mark meetings urgent');
});

test('production adapter reaches the authenticated Apps Script meeting actions without browser organization IDs',async()=>{
 const b=backend(),calendar=installCalendarMock(b),platformToken=platform(b),org=await registerAndVerify(b,{name:'Adapter Meetings',companyEmail:'adapter-company@example.test',adminEmail:'adapter-admin@example.test'});
 b.properties.MEETING_CALENDAR_IDS=JSON.stringify({[org.id]:'adapter-calendar@example.test'});fixCalendarTime(b);
 assert.equal(b.callPlatform('approveOrganization',{id:org.id},platformToken).ok,true);
 const login=b.call('login',{email:org.adminEmail,password:'registration-pass-1'},'');assert.equal(login.ok,true,login.error);
 const storage=new Map([['teampulse-session',login.data.token]]),requests=[];
 globalThis.sessionStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)};
 globalThis.window={};globalThis.fetch=async(_url,options)=>{const body=JSON.parse(options.body);requests.push(body);return {json:async()=>b.ctx.api(body)};};
 const api=await import(`../src/data/organizationApi.real.js?meeting-adapter=${Date.now()}`);
 const meetings=await api.listMeetings('forged-browser-org');assert.equal(meetings.length,2);assert.ok(meetings.every(meeting=>meeting.url.startsWith('https://meet.google.com/')));
 assert.equal(requests.at(-1).action,'listMeetings');assert.equal('organizationId' in requests.at(-1).payload,false);
 const saved=await api.saveMeeting('forged-browser-org',{title:'Production adapter test',description:'',time:'15:00',daysOfWeek:[2,4],timeZone:'Asia/Kolkata',url:'https://meet.google.com/adapter-test',enabled:true,departments:[]});
 assert.equal(saved.title,'Production adapter test');assert.equal(requests.at(-1).action,'saveMeeting');assert.equal('organizationId' in requests.at(-1).payload,false);
 await api.deleteMeeting('forged-browser-org',saved.id);assert.equal(requests.at(-1).action,'deleteMeeting');assert.deepEqual(Object.keys(requests.at(-1).payload),['id']);
 const manifest=JSON.parse(await readFile(new URL('../apps-script/appsscript.json',import.meta.url),'utf8'));
 assert.ok(manifest.dependencies.enabledAdvancedServices.some(service=>service.userSymbol==='Calendar'&&service.serviceId==='calendar'&&service.version==='v3'));
 assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/calendar.events'));
 assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/calendar.calendars'));
 assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/calendar.calendarlist.readonly'));
});

test('employee dashboard renders meeting cards and Admin settings expose the meeting editor',async()=>{
 const overviewPage=await readFile(new URL('../src/pages/Overview.jsx',import.meta.url),'utf8');
 const dashboardComponent=await readFile(new URL('../src/components/OverviewMeetings.jsx',import.meta.url),'utf8');
 const settingsPage=await readFile(new URL('../src/pages/Settings.jsx',import.meta.url),'utf8');
 const settingsComponent=await readFile(new URL('../src/components/OrganizationMeetingsSettings.jsx',import.meta.url),'utf8');
 assert.match(overviewPage,/OverviewMeetings/);assert.match(dashboardComponent,/listMeetings\(organizationId\)/);assert.match(dashboardComponent,/className=\{'panel meetingcard/);
 assert.match(dashboardComponent,/Meet link pending/);
 assert.match(settingsPage,/role==='Admin'&&<OrganizationMeetingsSettings/);assert.match(settingsComponent,/saveMeeting\(organization\.id,draft\)/);
 assert.match(settingsComponent,/meeting\.url\?\s*<a className="meeting-settings-url"/);assert.match(settingsComponent,/!isCoreOrganizationMeeting\(meeting\)&&<button/);
});
