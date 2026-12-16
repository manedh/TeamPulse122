import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
 getMeetingEmptyState,getMeetingsForToday,isValidMeetingUrl,isMeetingLinkPending,meetingCode,validateMeeting
} from '../src/utils/meetings.js';

const storage=new Map();
globalThis.sessionStorage={
 getItem:key=>storage.get(key)||null,
 setItem:(key,value)=>storage.set(key,String(value)),
 removeItem:key=>storage.delete(key)
};
const organizations=await import('../src/data/organizationApi.js');

const meeting={
 title:'Weekly team sync',time:'08:00',daysOfWeek:[1],timeZone:'Asia/Kolkata',
 url:'https://meet.google.com/team-sync',departments:[],enabled:true
};
const monday=new Date('2026-07-06T12:00:00.000Z');

test('meeting URLs require HTTPS and an approved meeting host',()=>{
 for(const url of [
  'https://meet.google.com/abc',
  'https://us02web.zoom.us/j/123',
  'https://teams.microsoft.com/l/meetup-join/123'
 ])assert.equal(isValidMeetingUrl(url),true);
 for(const url of [
  'http://meet.google.com/abc',
  'https://meet.google.com.attacker.example/abc',
  'https://zoom.us.attacker.example/j/123',
  'javascript:alert(1)'
 ])assert.equal(isValidMeetingUrl(url),false);
 assert.match(validateMeeting({...meeting,url:'http://meet.google.com/abc'}),/HTTPS URL/);
 assert.equal(meetingCode('https://meet.google.com/qzq-pprw-gbh'),'qzq-pprw-gbh');
 assert.equal(meetingCode('https://meet.google.com/meet/eed-ahct-hqz?hs=224'),'eed-ahct-hqz');
});

test('meeting times convert from their schedule zone to the organization zone',()=>{
 const [today]=getMeetingsForToday([meeting],{
  now:monday,organizationTimeZone:'Europe/London',workingDays:[1,2,3,4,5]
 });
 assert.equal(today.displayTime,'03:30');
 assert.ok(today.displayTimeZone);
});

test('meeting day and organization workday/holiday filters are applied',()=>{
 assert.deepEqual(getMeetingsForToday([{...meeting,daysOfWeek:[2]}],{
  now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5]
 }),[]);
 assert.deepEqual(getMeetingsForToday([meeting],{
  now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5],holidays:['2026-07-06']
 }),[]);
 assert.deepEqual(getMeetingsForToday([meeting],{
  now:new Date('2026-07-05T12:00:00.000Z'),organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5]
 }),[]);
 assert.deepEqual(getMeetingsForToday([{...meeting,url:'http://meet.google.com/invalid'}],{
  now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5]
 }),[]);
 assert.deepEqual(getMeetingsForToday([{...meeting,enabled:false}],{
  now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5]
 }),[]);
});

test('meeting department visibility hides meetings from other departments',()=>{
 assert.deepEqual(getMeetingsForToday([{...meeting,departments:['Engineering']}],{
  now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5],department:'Sales'
 }),[]);
 assert.equal(getMeetingsForToday([{...meeting,departments:['Engineering']}],{
  now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5],department:'Sales',canSeeAll:true
 }).length,1);
});

test('Morning and EOD meetings stay visible to every department and do not require manual links',()=>{
 for(const key of ['morning','eod']){
  const required={...meeting,key,id:`org-${key}`,url:'https://meet.google.com/org-'+key,departments:['Engineering']};
  assert.equal(validateMeeting({...required,url:''}),'',`${key} can rely on its provisioned Meet URL`);
  const visible=getMeetingsForToday([required],{now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5],department:'Sales'});
  assert.equal(visible.length,1,`${key} is not hidden by a department list`);
 }
});

test('default meetings with an incomplete Meet link remain visible with pending state',()=>{
 const pending={...meeting,key:'morning',id:'org-morning',url:'',provisioningStatus:'PENDING_CONFERENCE',departments:['Engineering']};
 assert.equal(isMeetingLinkPending(pending),true);
 const visible=getMeetingsForToday([pending],{now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5],department:'Sales'});
 assert.equal(visible.length,1);
 assert.equal(visible[0].linkPending,true);
 assert.equal(isMeetingLinkPending({...pending,enabled:false}),false);
 assert.deepEqual(getMeetingsForToday([{...pending,key:'custom',id:'custom-1'}],{now:monday,organizationTimeZone:'Asia/Kolkata',workingDays:[1,2,3,4,5]}),[]);
});

test('empty meeting state offers management only to Admin/HR',()=>{
 assert.deepEqual(getMeetingEmptyState(false),{message:'No meetings set up yet.',action:null});
 assert.deepEqual(getMeetingEmptyState(true),{message:'No meetings set up yet.',action:'Add meeting'});
 assert.deepEqual(getMeetingEmptyState(true,true),{message:'No meetings scheduled for today.',action:null});
});

test('existing organizations retain the exact original recurring meetings',async()=>{
 for(const organizationId of ['sawai-associates','teampulse-default']){
  const seeded=await organizations.listMeetings(organizationId);
  assert.deepEqual(seeded.map(item=>({
   title:item.title,time:item.time,timeZone:item.timeZone,daysOfWeek:item.daysOfWeek,description:item.description,url:item.url,enabled:item.enabled,organizationId:item.organizationId
  })),[
   {title:'Morning meeting',time:'10:30',timeZone:'Asia/Kolkata',daysOfWeek:[1,2,3,4,5],description:'Align on priorities. Set the day in motion.',url:'https://meet.google.com/qzq-pprw-gbh',enabled:true,organizationId},
   {title:'EOD meeting',time:'18:30',timeZone:'Asia/Kolkata',daysOfWeek:[1,2,3,4,5],description:'Share progress. Close the day with clarity.',url:'https://meet.google.com/meet/eed-ahct-hqz?hs=224',enabled:true,organizationId}
  ]);
 }
});

test('new organizations start without meetings and CRUD remains organization-scoped',async()=>{
 const registered=await organizations.registerOrganization({name:'Meetings Demo',email:'meetings@example.test',timezone:'Europe/London'});
 assert.deepEqual(await organizations.listMeetings(registered.id),[]);
 const saved=await organizations.saveMeeting('sawai-associates',meeting);
 assert.equal(saved.organizationId,'sawai-associates');
 assert.equal((await organizations.listMeetings('sawai-associates')).length,3);
 assert.deepEqual(await organizations.listMeetings('gritznova'),[]);
 const updated=await organizations.saveMeeting('sawai-associates',{...saved,title:'Updated sync'});
 assert.equal(updated.id,saved.id);
 assert.equal((await organizations.listMeetings('sawai-associates')).find(item=>item.id===saved.id).title,'Updated sync');
 await assert.rejects(organizations.saveMeeting('gritznova',saved),/Meeting not found in this organization/);
 await organizations.deleteMeeting('sawai-associates',saved.id);
 assert.equal((await organizations.listMeetings('sawai-associates')).length,2);
 await assert.rejects(organizations.deleteMeeting('teampulse-default','teampulse-default-morning'),/cannot be deleted/);
 const remaining=await organizations.listMeetings('teampulse-default');
 assert.equal(remaining.length,2);
 assert.deepEqual(remaining.map(item=>item.title),['Morning meeting','EOD meeting']);
 assert.equal((await organizations.listMeetings('teampulse-default')).length,2);
});
