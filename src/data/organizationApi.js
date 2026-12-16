import {
 activateDemoWorkspace,deactivateDemoWorkspace,createDemoSession,getDemoWorkspace,
 clearDemoSession,getSampleOrganizations,getSeededMeetings,readDemoSession,registerDemoOrganization,saveDemoSession,
 selectDemoOrganization
} from './organizationDemo.js';
import {isCoreOrganizationMeeting,validateMeeting} from '../utils/meetings.js';
import {validateSuperAdminStatusChange} from '../utils/superAdmin.js';
import {request,setPlatformSession} from './client.js';

const demoBuild=typeof import.meta.env==='undefined'||import.meta.env.MODE==='demo';

const transitions={
 Pending:new Set(['Active','Rejected']),
 Active:new Set(['Suspended']),
 Suspended:new Set(['Active']),
 Rejected:new Set([])
};
const mockAuditRows=[
 {id:'audit-1',actor:'Platform Admin',action:'Organization approved',target:'Sawai Associates',time:'2026-01-08T09:30:00.000Z'},
 {id:'audit-2',actor:'Workspace Admin',action:'Brand profile updated',target:'Sawai Associates',time:'2026-01-11T11:15:00.000Z'},
 {id:'audit-3',actor:'Platform Admin',action:'Organization registered',target:'GRITZNOVA',time:'2026-01-15T08:00:00.000Z'}
];
const clone=value=>JSON.parse(JSON.stringify(value));
const initialOrganizations=()=>getSampleOrganizations();
const platformAuditStorageKey='teampulse-platform-audit-v1';
const legacyPlatformAuditStorageKey='teampulse-platform-audit';
function persistOrganizations(organizations,activeOrganizationId=null){
 const current=readDemoSession();
 const active=organizations.some(org=>org.id===activeOrganizationId)?activeOrganizationId:
  organizations.some(org=>org.id===current?.activeOrganizationId)?current.activeOrganizationId:null;
 const session=createDemoSession(organizations,active);
 saveDemoSession(session);
 return session;
}
function withDefaults(organization){
 return {
  status:'Active',plan:'Team',createdAt:'2026-01-01T00:00:00.000Z',timezone:'Asia/Kolkata',
  employeeCount:4,...organization,
  meetings:organization.meetings===undefined?getSeededMeetings(organization.id):organization.meetings
 };
}
export async function listOrganizations(){
 if(!demoBuild)return [];
 const session=readDemoSession();
 return clone((session?.organizations?.length?session.organizations:initialOrganizations()).map(withDefaults));
}
export async function getOrganization(id){
 if(!demoBuild)return request('getOrganization',{id});
 return (await listOrganizations()).find(organization=>organization.id===id)||
  (id==='teampulse-default'?withDefaults({id,name:'TeamPulse',email:''}):null);
}
export function getOrganizationSession(){
 return readDemoSession();
}
export function clearOrganizationSession(){
 const session=readDemoSession();
 if(session)saveDemoSession(createDemoSession(session.organizations,null));
 deactivateDemoWorkspace();
}
export async function resetDemoData(){
 clearDemoSession();
 sessionStorage.removeItem(platformAuditStorageKey);
 sessionStorage.removeItem(legacyPlatformAuditStorageKey);
 deactivateDemoWorkspace();
 return listOrganizations();
}
export async function registerOrganization(details){
 if(!demoBuild)return request('registerOrganization',details);
 const organizations=await listOrganizations();
 const normalizedName=String(details.name||'').trim().toLowerCase();
 const normalizedEmail=String(details.email||'').trim().toLowerCase();
 if(organizations.some(item=>item.name.trim().toLowerCase()===normalizedName||item.email?.trim().toLowerCase()===normalizedEmail)){
  throw new Error('An organization with that name or company email already exists.');
 }
 const updated=registerDemoOrganization(createDemoSession(organizations),details);
 const organization=updated.organizations.find(item=>item.id===updated.activeOrganizationId);
 if(!organization)throw new Error('The organization registration could not be completed.');
 organization.status='Pending';
 organization.plan='Starter';
 organization.createdAt=new Date().toISOString();
 organization.employeeCount=0;
 saveDemoSession(createDemoSession(updated.organizations,null));
 return clone(organization);
}
export async function updateOrganization(id,changes){
 const organizations=await listOrganizations();
 const index=organizations.findIndex(organization=>organization.id===id);
 if(index<0&&id==='teampulse-default'){
  const created=withDefaults({id,name:'TeamPulse',email:'',...changes});
  persistOrganizations([created,...organizations]);
  return clone(created);
 }
 if(index<0)throw new Error('Organization not found.');
 organizations[index]={...organizations[index],...changes,id,status:organizations[index].status};
 persistOrganizations(organizations);
 return clone(organizations[index]);
}
export async function listMeetings(organizationId){
 if(!organizationId)throw new Error('Choose an organization to list meetings.');
 const organization=await getOrganization(organizationId);
 if(!organization&&organizationId==='teampulse-default')return [];
 if(!organization)throw new Error('Organization not found.');
 return clone((organization.meetings||[]).filter(meeting=>meeting.organizationId===organizationId));
}
export async function saveMeeting(organizationId,meeting){
 if(!organizationId)throw new Error('Choose an organization to save a meeting.');
 const validationError=validateMeeting(meeting);
 if(validationError)throw new Error(validationError);
 let organization=await getOrganization(organizationId);
 if(!organization&&organizationId==='teampulse-default'){
  organization=await updateOrganization(organizationId,{name:'TeamPulse',timezone:'Asia/Kolkata'});
 }
 if(!organization)throw new Error('Organization not found.');
 const meetings=organization.meetings||[];
 const existing=meeting.id&&meetings.find(item=>item.id===meeting.id);
 if(meeting.id&&!existing)throw new Error('Meeting not found in this organization.');
 const saved={
  ...meeting,
  id:existing?.id||globalThis.crypto?.randomUUID?.()||`meeting-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
  organizationId,
  enabled:meeting.enabled!==false,
  title:String(meeting.title).trim(),
  description:String(meeting.description||'').trim(),
  timeZone:String(meeting.timeZone).trim(),
  url:String(meeting.url).trim(),
  daysOfWeek:[...new Set(meeting.daysOfWeek.map(Number))].sort((a,b)=>a-b),
  departments:isCoreOrganizationMeeting({...meeting,id:existing?.id||meeting.id})?[]:[...new Set((meeting.departments||[]).map(value=>value.trim()).filter(Boolean))]
 };
 await updateOrganization(organizationId,{meetings:existing?meetings.map(item=>item.id===existing.id?saved:item):[...meetings,saved]});
 return clone(saved);
}
export async function deleteMeeting(organizationId,meetingId){
 if(!organizationId||!meetingId)throw new Error('Choose a meeting to delete.');
 const organization=await getOrganization(organizationId);
 if(!organization)throw new Error('Organization not found.');
 const meetings=organization.meetings||[];
 if(!meetings.some(meeting=>meeting.organizationId===organizationId&&meeting.id===meetingId)){
  throw new Error('Meeting not found in this organization.');
 }
 const meeting=meetings.find(item=>item.organizationId===organizationId&&item.id===meetingId);
 if(isCoreOrganizationMeeting(meeting))throw new Error('Morning and EOD meetings are required and cannot be deleted.');
 await updateOrganization(organizationId,{
  meetings:meetings.filter(meeting=>meeting.organizationId!==organizationId||meeting.id!==meetingId)
 });
 return {id:meetingId,organizationId};
}
export async function setOrganizationStatus(id,status,reason=''){
 if(!['Pending','Active','Suspended','Rejected'].includes(status)){
  throw new Error('Choose a supported organization status.');
 }
 const organizations=await listOrganizations();
 const organization=organizations.find(item=>item.id===id);
 if(!organization)throw new Error('Organization not found.');
 if(!transitions[organization.status]?.has(status))throw new Error(`Cannot change an organization from ${organization.status} to ${status}.`);
 let meetings=organization.meetings;
 if(status==='Active'&&(!Array.isArray(meetings)||meetings.length===0)){
  const safeId=String(id).toLowerCase().replace(/[^a-z0-9]+/g,'').slice(0,8)||'team';
  meetings=[
   {id:`${id}-morning`,organizationId:id,title:'Morning meeting',description:'Align on priorities. Set the day in motion.',time:'10:30',daysOfWeek:[1,2,3,4,5],timeZone:organization.timezone||'Asia/Kolkata',url:`https://meet.google.com/${safeId}-morn`,enabled:true,departments:[]},
   {id:`${id}-eod`,organizationId:id,title:'EOD meeting',description:'Share progress. Close the day with clarity.',time:'18:30',daysOfWeek:[1,2,3,4,5],timeZone:organization.timezone||'Asia/Kolkata',url:`https://meet.google.com/${safeId}-eod`,enabled:true,departments:[]}
  ];
 }
 const updated={...organization,status,statusReason:String(reason||'').trim(),...(meetings!==undefined?{meetings}: {})};
 persistOrganizations(organizations.map(item=>item.id===id?updated:item));
 return clone(updated);
}
export async function setActiveOrganization(id){
 const organization=await getOrganization(id);
 if(!organization)throw new Error('Organization not found.');
 if(organization.status!=='Active')throw new Error('Only active organizations can open the workspace.');
 const session=readDemoSession()||createDemoSession(await listOrganizations());
 return selectDemoOrganization(session,id);
}
export function getOrganizationWorkspace(session){
 return getDemoWorkspace(session);
}
export async function openOrganizationWorkspace(session){
 activateDemoWorkspace(session);
 return getDemoWorkspace(session);
}
export function closeOrganizationWorkspace(){
 deactivateDemoWorkspace();
}
export async function getAuditLog(){
 return clone(mockAuditRows);
}
export async function getSuperAdminRole(){
 if(demoBuild)return {role:'Super Admin',mock:true};
 try{return await request('platformSession');}catch{return null;}
}
export async function platformAdminLogin(email,password){
 if(demoBuild)return {role:'Super Admin',mock:true};
 const session=await request('platformLogin',{email,password});setPlatformSession(session.token);return session.admin;
}
export async function platformAdminLogout(){
 if(demoBuild)return;
 try{await request('platformLogout');}finally{setPlatformSession('');}
}
export async function verifyOrganizationOtp(email,otp){
 if(demoBuild)return {verified:true,status:'Pending'};
 return request('verifyOrganizationOtp',{email,otp});
}
export async function resendOrganizationOtp(email){
 if(demoBuild)return {sent:true};
 return request('resendOrganizationOtp',{email});
}

function platformOrganizationView(organization){
 const initialHistory=[{
  status:organization.status,
  actor:organization.status==='Pending'?'Organization registration':'System',
  time:organization.createdAt,
  reason:organization.statusReason||(organization.status==='Pending'?'Registration awaiting review.':'Initial mock organization status.')
 }];
 const statusHistory=Array.isArray(organization.statusHistory)
  ?organization.statusHistory.map(entry=>({
   status:String(entry.status||''),actor:String(entry.actor||''),time:String(entry.time||''),reason:String(entry.reason||'')
  }))
  :initialHistory;
 return {
  id:organization.id,
  name:organization.name,
  email:organization.email||'',
  status:organization.status,
  plan:organization.plan,
  employeeCount:Number(organization.employeeCount)||0,
  createdAt:organization.createdAt,
  logo:organization.logo||'',
  adminName:organization.adminName||organization.contactPerson||'',
  adminEmail:organization.adminEmail||organization.email||'',
  industry:organization.industry||'',
  contactNumber:organization.contactNumber||'',
  address:organization.address||'',
  country:organization.country||'',
  employeeLimit:organization.employeeLimit??'',
  expiresAt:organization.expiresAt||'',
  statusReason:organization.statusReason||'',
  statusHistory
 };
}

function readPlatformAudit(){
 let raw=sessionStorage.getItem(platformAuditStorageKey);
 const migrating=!raw;
 if(migrating)raw=sessionStorage.getItem(legacyPlatformAuditStorageKey);
 if(!raw)return [];
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows))throw new Error('Platform audit log data is invalid.');
 if(migrating)sessionStorage.setItem(platformAuditStorageKey,JSON.stringify(rows));
 return rows;
}

function appendPlatformAudit({organization,action,reason='',time=new Date().toISOString()}){
 const rows=readPlatformAudit();
 const entry={
  id:globalThis.crypto?.randomUUID?.()||`platform-audit-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
  actor:'Platform Admin',
  action,
  target:organization.name,
  organizationId:organization.id,
  reason:String(reason||''),
  time
 };
 sessionStorage.setItem(platformAuditStorageKey,JSON.stringify([...rows,entry]));
 return entry;
}

export async function listSuperAdminOrganizations(){
 if(!demoBuild)return request('listOrganizations');
 return (await listOrganizations()).map(platformOrganizationView);
}

export async function listPlatformAuditLog(){
 if(!demoBuild)return request('listPlatformAudit');
 return clone(readPlatformAudit().slice().reverse().sort((left,right)=>right.time.localeCompare(left.time)));
}

export async function changeSuperAdminOrganizationStatus(organizationId,nextStatus,reason='',currentStatus=''){
 if(!demoBuild){
  const current=currentStatus?null:await request('getOrganization',{id:organizationId});
  const action=nextStatus==='Active'?(currentStatus==='Pending'||current?.status==='Pending'?'approveOrganization':'activateOrganization'):nextStatus==='Rejected'?'rejectOrganization':'suspendOrganization';
  const normalized=String(reason||'').trim();
  if(['Rejected','Suspended'].includes(nextStatus)&&normalized.length<10)throw new Error(`${nextStatus} reason must contain at least 10 non-space characters.`);
  if(normalized.length>500)throw new Error('Reason must be 500 characters or fewer.');
  return request(action,{id:organizationId,reason:normalized});
 }
 const organizations=await listOrganizations();
 const index=organizations.findIndex(organization=>organization.id===organizationId);
 if(index<0)throw new Error('Organization not found.');
 const current=organizations[index];
 const normalizedReason=String(reason||'').trim();
 const validationError=validateSuperAdminStatusChange(current.status,nextStatus,normalizedReason);
 if(validationError)throw new Error(validationError);
 if(normalizedReason.length>500)throw new Error('Reason must be 500 characters or fewer.');
 const time=new Date().toISOString();
 const history=Array.isArray(current.statusHistory)?current.statusHistory:platformOrganizationView(current).statusHistory;
 const actionReason=normalizedReason||(nextStatus==='Active'?
  (current.status==='Pending'?'Registration approved.':'Organization reactivated.'):
  `Organization ${nextStatus.toLowerCase()}.`);
 const updated={
  ...current,status:nextStatus,statusReason:actionReason,
  statusHistory:[...history,{status:nextStatus,actor:'Platform Admin',time,reason:actionReason}]
 };
 organizations[index]=updated;
 persistOrganizations(organizations);
 const action=nextStatus==='Active'?(current.status==='Pending'?'Approved':'Activated'):nextStatus;
 appendPlatformAudit({organization:updated,action,reason:actionReason,time});
 return platformOrganizationView(updated);
}

export async function retrySuperAdminOrganizationProvisioning(organizationId){
 if(!demoBuild)return request('approveOrganization',{id:organizationId});
 const organization=await getOrganization(organizationId);
 if(!organization)throw new Error('Organization not found.');
 return clone(organization);
}

export async function updateSuperAdminPlan(organizationId,{plan,employeeLimit,expiresAt='',reason=''}={}){
 if(!['Free','Pro'].includes(plan))throw new Error('Choose a Free or Pro plan.');
 if(employeeLimit===''||employeeLimit===null||employeeLimit===undefined)throw new Error('Employee limit is required.');
 const limit=Number(employeeLimit);
 if(!Number.isSafeInteger(limit)||limit<0)throw new Error('Employee limit must be a non-negative whole number.');
 if(!demoBuild)return request('updateOrganizationPlan',{id:organizationId,plan,employeeLimit:limit,expiresAt,reason});
 const expiry=String(expiresAt||'').trim();
 if(expiry){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(expiry))throw new Error('Enter a valid expiry date.');
  const parsedExpiry=new Date(`${expiry}T00:00:00.000Z`);
  if(Number.isNaN(parsedExpiry.getTime())||parsedExpiry.toISOString().slice(0,10)!==expiry)throw new Error('Enter a valid expiry date.');
 }
 const organizations=await listOrganizations();
 const index=organizations.findIndex(organization=>organization.id===organizationId);
 if(index<0)throw new Error('Organization not found.');
 const normalizedReason=String(reason||'').trim();
 if(normalizedReason.length>500)throw new Error('Reason must be 500 characters or fewer.');
 const updated={
  ...organizations[index],plan,employeeLimit:limit,expiresAt:expiry,
  statusHistory:organizations[index].statusHistory
 };
 organizations[index]=updated;
 persistOrganizations(organizations);
 appendPlatformAudit({
  organization:updated,action:'Plan controls updated',
  reason:normalizedReason||'Plan, employee limit, and expiry updated.'
 });
 return platformOrganizationView(updated);
}
