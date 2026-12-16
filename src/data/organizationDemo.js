import {setDemoRequestHandler,today} from './client.js';
import {indiaDate} from '../utils/attendance.js';

const storageKey='teampulse-organization-demo-v2';
const legacyStorageKey='teampulse-organization-demo';
const storageVersion=2;
const organizationFields=[
 'id','name','email','contactPerson','contactNumber','industry','address','country','timezone',
 'logo','brandColor','primaryColor','secondaryColor','accentColor','themeMode','theme','status','statusReason','statusHistory','plan','createdAt','employeeCount',
 'employeeLimit','expiresAt','adminName','adminEmail','officeStartTime','gracePeriodMinutes','meetings'
];
const meetingFields=[
 'id','organizationId','title','description','time','daysOfWeek','timeZone','url','enabled','departments','invitedEmployeeIds','urgent','createdBy','place'
];
const logo=(initials,color)=>`data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="${color}"/><text x="48" y="58" text-anchor="middle" font-family="Arial,sans-serif" font-size="31" font-weight="700" fill="#fff">${initials}</text></svg>`)}`;
const originalMeetings=[
 {key:'morning',title:'Morning meeting',time:'10:30',daysOfWeek:[1,2,3,4,5],timeZone:'Asia/Kolkata',url:'https://meet.google.com/qzq-pprw-gbh',description:'Align on priorities. Set the day in motion.',eyebrow:'START TOGETHER',enabled:true,departments:[],invitedEmployeeIds:[],urgent:false},
 {key:'eod',title:'EOD meeting',time:'18:30',daysOfWeek:[1,2,3,4,5],timeZone:'Asia/Kolkata',url:'https://meet.google.com/meet/eed-ahct-hqz?hs=224',description:'Share progress. Close the day with clarity.',eyebrow:'WRAP UP TOGETHER',enabled:true,departments:[],invitedEmployeeIds:[],urgent:false}
];
function seedMeetingsFor(organizationId){
 return originalMeetings.map(({key,...meeting})=>({...meeting,id:`${organizationId}-${key}`,organizationId}));
}
const samples=[
 {id:'gritznova',name:'GRITZNOVA',email:'hello@gritznova.example',contactPerson:'Aarav Mehta',contactNumber:'+91 98765 43210',industry:'Technology',address:'Bengaluru, Karnataka',logo:logo('GN','#5026a8'),brandColor:'#5026a8',status:'Active',plan:'Team',createdAt:'2026-01-03T08:00:00.000Z',employeeCount:18},
 {id:'sawai-associates',name:'Sawai Associates',email:'hello@sawai.example',contactPerson:'Sawai Admin',contactNumber:'+91 98765 00000',industry:'Professional Services',address:'India',logo:logo('SA','#2563a6'),brandColor:'#2563a6',status:'Active',plan:'Business',createdAt:'2025-11-18T08:00:00.000Z',employeeCount:42,meetings:seedMeetingsFor('sawai-associates')},
 {id:'abc-technologies',name:'ABC Technologies',email:'hello@abc.example',contactPerson:'Riya Shah',contactNumber:'+91 98765 11111',industry:'Technology',address:'Pune, Maharashtra',logo:logo('ABC','#147d83'),brandColor:'#147d83',status:'Active',plan:'Starter',createdAt:'2026-01-10T08:00:00.000Z',employeeCount:9},
 {id:'xyz-solutions',name:'XYZ Solutions',email:'hello@xyz.example',contactPerson:'Kabir Rao',contactNumber:'+91 98765 22222',industry:'Consulting',address:'Mumbai, Maharashtra',logo:logo('XYZ','#c05535'),brandColor:'#c05535',status:'Active',plan:'Team',createdAt:'2026-01-12T08:00:00.000Z',employeeCount:12}
];

let activeSession=null;
let demoDataByOrganization=new Map();

const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
function persistedOrganization(organization){
 const result=Object.fromEntries(organizationFields
  .filter(field=>Object.hasOwn(organization,field))
  .map(field=>[field,field==='meetings'&&Array.isArray(organization.meetings)
   ?organization.meetings.map(meeting=>Object.fromEntries(Object.entries(meeting).filter(([key])=>meetingFields.includes(key))))
   :clone(organization[field])]));
 return result;
}
const shiftedDay=(day,offset)=>{
 const [year,month,date]=day.split('-').map(Number);
 return new Date(Date.UTC(year,month-1,date+offset)).toISOString().slice(0,10);
};
const safeId=value=>String(value||'organization').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'organization';

export function getSampleOrganizations(){return clone(samples);}

export function getSeededMeetings(organizationId){
 return ['sawai-associates','teampulse-default'].includes(organizationId)?seedMeetingsFor(organizationId):[];
}

export function createDemoSession(organizations=samples,activeOrganizationId=null){
 return {version:storageVersion,organizations:organizations.map(persistedOrganization),activeOrganizationId};
}

export function readDemoSession(){
 let sourceKey=storageKey;
 let raw=sessionStorage.getItem(storageKey);
 if(!raw){
  sourceKey=legacyStorageKey;
  raw=sessionStorage.getItem(legacyStorageKey);
 }
 if(!raw)return null;
 let value;
 try{value=JSON.parse(raw);}catch{return null;}
 if(![1,storageVersion].includes(value?.version)||!Array.isArray(value.organizations))return null;
 const organizations=value.organizations
  .filter(org=>org&&typeof org.id==='string'&&typeof org.name==='string')
  .map(persistedOrganization);
 if(!organizations.length)return null;
 const activeOrganizationId=organizations.some(org=>org.id===value.activeOrganizationId)?value.activeOrganizationId:null;
 const session={version:storageVersion,organizations,activeOrganizationId};
 if(value.version!==storageVersion||sourceKey!==storageKey){
  saveDemoSession(session);
  sessionStorage.removeItem(legacyStorageKey);
 }
 return session;
}

export function saveDemoSession(session){
 sessionStorage.setItem(storageKey,JSON.stringify(createDemoSession(session.organizations,session.activeOrganizationId)));
}

export function clearDemoSession(){
 sessionStorage.removeItem(storageKey);
 sessionStorage.removeItem(legacyStorageKey);
}

function currentOrganization(session=activeSession){
 return session?.organizations.find(org=>org.id===session.activeOrganizationId)||null;
}

function makeWorkspace(org){
 const prefix=safeId(org.id);
 const employees=[
  {id:`${prefix}-admin`,employeeCode:`${prefix.toUpperCase()}-001`,name:org.adminName||org.contactPerson||'Workspace Admin',email:org.adminEmail||org.email,phone:org.contactNumber||'',role:'Admin',status:'Active',department:'Management',designation:'Organization Admin',joiningDate:today(),dateOfBirth:''},
  {id:`${prefix}-lead`,employeeCode:`${prefix.toUpperCase()}-002`,name:'Neha Kapoor',email:`neha@${prefix}.example`,role:'Team Leader',status:'Active',department:'Software Developer',designation:'Engineering Lead',joiningDate:shiftedDay(today(),-150),reportingManagerId:`${prefix}-admin`,dateOfBirth:''},
  {id:`${prefix}-employee`,employeeCode:`${prefix.toUpperCase()}-003`,name:'Dev Patel',email:`dev@${prefix}.example`,role:'Employee',status:'Active',department:'Web Development',designation:'Software Developer',joiningDate:shiftedDay(today(),-90),reportingManagerId:`${prefix}-lead`,dateOfBirth:''},
  {id:`${prefix}-hr`,employeeCode:`${prefix.toUpperCase()}-004`,name:'Mira Joshi',email:`mira@${prefix}.example`,role:'HR',status:'Active',department:'HR',designation:'People Partner',joiningDate:shiftedDay(today(),-60),reportingManagerId:`${prefix}-admin`,dateOfBirth:''}
 ];
 const projectId=`${prefix}-project-1`;
 const secondProjectId=`${prefix}-project-2`;
 const projects=[
  {id:projectId,name:`${org.name} workspace rollout`,description:'Coordinate the team workspace launch and internal onboarding.',owner:employees[1].id,department:'Software Developer',due:shiftedDay(today(),21),status:'In progress'},
  {id:secondProjectId,name:'Quarterly planning',description:'Prepare team priorities, ownership and delivery milestones.',owner:employees[0].id,department:'Operations',due:shiftedDay(today(),35),status:'Planning'}
 ];
 const tasks=[
  {id:`${prefix}-task-1`,title:'Complete workspace onboarding',description:'Review the workspace checklist and share any blockers.',projectId,assignee:employees[2].id,priority:'High',due:shiftedDay(today(),3),status:'In progress'},
  {id:`${prefix}-task-2`,title:'Prepare weekly team update',description:'Collect progress and upcoming priorities from the team.',projectId,assignee:employees[1].id,priority:'Medium',due:shiftedDay(today(),5),status:'To do'},
  {id:`${prefix}-task-3`,title:'Confirm quarterly milestones',description:'Align the first milestone with the project owners.',projectId:secondProjectId,assignee:employees[0].id,priority:'Low',due:shiftedDay(today(),10),status:'To do'}
 ];
 const notice={id:`${prefix}-announcement-1`,title:`Welcome to ${org.name}`,message:'This is a local TeamPulse organization demo. Workspace changes are kept in this browser session.',createdAt:new Date().toISOString(),authorId:employees[0].id};
 const announcements=[notice];
 const attendance=[
  {id:`${prefix}-attendance-1`,employeeId:employees[1].id,date:today(),checkIn:new Date(Date.now()-2*60*60*1000).toISOString(),checkOut:null,workMode:'Work from office',lateMinutes:0,lateReason:'',officeTimeUsed:org.officeStartTime||'09:30'},
  {id:`${prefix}-attendance-2`,employeeId:employees[2].id,date:shiftedDay(today(),-1),checkIn:`${shiftedDay(today(),-1)}T03:25:00.000Z`,checkOut:`${shiftedDay(today(),-1)}T11:40:00.000Z`,workMode:'Work from home',lateMinutes:0,lateReason:'',officeTimeUsed:org.officeStartTime||'09:30'}
 ];
 const leaves=[
  {id:`${prefix}-leave-1`,employeeId:employees[2].id,employeeName:employees[2].name,type:'Casual leave',start:shiftedDay(today(),7),end:shiftedDay(today(),7),duration:'Full day',reason:'Personal appointment',status:'Pending',appliedDate:today(),approverId:employees[0].id},
  {id:`${prefix}-leave-2`,employeeId:employees[1].id,employeeName:employees[1].name,type:'Sick leave',start:shiftedDay(today(),-12),end:shiftedDay(today(),-12),duration:'Full day',reason:'Recovery day',status:'Approved',appliedDate:shiftedDay(today(),-14),approverId:employees[0].id}
 ];
 const worklogs=[
  {id:`${prefix}-report-1`,revision:1,employeeId:employees[0].id,date:today(),projectId,projectName:projects[0].name,todayWork:'Aligned the team on the onboarding plan and delivery milestones.',doneToday:'Confirmed project owners and reviewed the first milestones.',outputLinks:'',issues:'',pendingWork:'Check progress with the project team.',status:'In Progress',remarks:'Local demo entry.'},
  {id:`${prefix}-report-2`,revision:1,employeeId:employees[2].id,date:today(),projectId,projectName:projects[0].name,todayWork:'Reviewed the onboarding checklist and confirmed the first delivery items.',doneToday:'Workspace checklist reviewed; initial task owners confirmed.',outputLinks:'',issues:'',pendingWork:'Follow up on the remaining onboarding notes.',status:'In Progress',remarks:'Local demo entry.'}
 ];
 const employeeDirectory=employees.map(({id,name,role,status,department,designation,photo})=>({id,name,role,status,department,designation,photo}));
 return {
  teamPresence:employeeDirectory,employees,employeeDirectory,taskAssignees:employeeDirectory,
  projects,tasks,attendance,worklogs,leaves,announcements,messages:[],reportComments:[],invitations:[],
  notifications:[{id:`${prefix}-notification-1`,message:`Welcome to ${org.name}'s TeamPulse workspace.`,time:new Date().toISOString(),read:true,page:'Announcements',collection:'announcements',record:notice}],
  leavePolicy:{workingDays:[1,2,3,4,5],holidays:[]},officeAttendance:{officeStartTime:org.officeStartTime||'09:30',gracePeriodMinutes:Number.isInteger(org.gracePeriodMinutes)?org.gracePeriodMinutes:15},departmentAssignments:[],
  preferences:{}
 };
}

export function getDemoWorkspace(session){
 const org=currentOrganization(session);
 if(!org)return null;
 if(!demoDataByOrganization.has(org.id))demoDataByOrganization.set(org.id,makeWorkspace(org));
 const db=demoDataByOrganization.get(org.id);
 const user=db.employees.find(employee=>employee.role==='Admin')||db.employees[0];
 return {organization:org,db:clone(db),user:clone(user)};
}

function list(session=activeSession){
 const org=currentOrganization(session);
 if(!org)throw new Error('Choose an organization before opening its demo workspace.');
 if(!demoDataByOrganization.has(org.id))demoDataByOrganization.set(org.id,makeWorkspace(org));
 return {org,db:demoDataByOrganization.get(org.id)};
}

function directory(db){
 return db.employees.filter(person=>person.status!=='Deleted').map(({id,name,role,status,department,designation,photo})=>({id,name,role,status,department,designation,photo}));
}

function reportSnapshot(db,payload={}){
 const day=today(),month=payload.month||day.slice(0,7);
 const reports=db.worklogs.filter(row=>row.date.startsWith(month)&&(!payload.employeeId||row.employeeId===payload.employeeId));
 const people=db.employees.filter(person=>person.status==='Active').map(({id,name})=>({id,name}));
 const missingToday=people.filter(person=>!db.worklogs.some(row=>row.employeeId===person.id&&row.date===day));
 return {reports:clone(reports),people,projects:clone(db.projects),comments:clone(db.reportComments),day,missingToday,missingDays:[],canReview:true,sheetSync:{ok:true,name:`${month} demo report`}};
}

function notificationSnapshot(db,user){
 const items=clone(db.notifications).filter(item=>!item.recipientId||item.recipientId===user?.id);
 return {items,unread:items.filter(item=>!item.read).length,nextCursor:null};
}

function messageSnapshot(db){
 return {messages:clone(db.messages),people:directory(db),directoryVersion:1};
}

function updateDirectory(db){
 db.employeeDirectory=directory(db);
 db.taskAssignees=db.employeeDirectory;
 db.teamPresence=db.employeeDirectory;
}

function addRecord(db,collection,record){
 const allowed=['employees','projects','tasks','leaves','announcements','attendance'];
 if(!allowed.includes(collection))throw new Error(`The demo workspace does not support creating ${collection||'this record'}.`);
 const rows=db[collection];
 const saved={...record,id:record.id||`${safeId(collection)}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`};
 if(collection==='employees'){
  saved.status=saved.status||'Active';
  saved.employeeCode=saved.employeeCode||saved.id.toUpperCase();
 }
 rows.push(saved);
 if(collection==='employees')updateDirectory(db);
 return saved;
}

function mutateRecord(db,action,payload){
 const collection=payload.collection;
 const rows=db[collection];
 if(!Array.isArray(rows))throw new Error(`The demo workspace does not support ${collection||'this'} records.`);
 if(action==='deleteRecord'){
  const index=rows.findIndex(row=>String(row.id)===String(payload.id));
  if(index<0)throw new Error('That demo record no longer exists.');
  rows.splice(index,1);
  if(collection==='employees')updateDirectory(db);
  return;
 }
 const record=payload.record||{};
 const index=rows.findIndex(row=>String(row.id)===String(payload.id||record.id));
 if(index<0)throw new Error('That demo record no longer exists.');
 rows[index]={...rows[index],...record};
 if(collection==='employees')updateDirectory(db);
}

function handleDemoRequest(action,payload={}){
 const {org,db}=list();
 const user=db.employees.find(employee=>employee.role==='Admin')||db.employees[0];
 if(action==='bootstrap')return {db:clone(db),user:clone(user),attendanceLocationVersion:1};
 if(action==='listInvitations')return {invitations:clone(db.invitations||[])};
 if(action==='inviteEmployee'||action==='resendInvitation'||action==='cancelInvitation'||action==='deleteInvitation'){
  if(!['Admin','HR'].includes(user.role))throw new Error('Only HR or an organization Admin can manage invitations.');
  db.invitations=db.invitations||[];
  if(action==='inviteEmployee'){
   const employeeName=String(payload.employeeName||'').trim();
   const email=String(payload.email||'').trim().toLowerCase();
   const department=String(payload.department||'').trim();
   const designation=String(payload.designation||'').trim();
   const role=String(payload.role||'').trim();
   if(employeeName.length<2||employeeName.length>150||!/^.+@[^.\s]+(?:\.[^.\s]+)+$/.test(email)||email.length>254||!department||designation.length<2||designation.length>150){
    throw new Error('Enter a valid name, email, department, and designation.');
   }
   if(!['Employee','Team Leader','HR','Admin'].includes(role)||user.role==='HR'&&!['Employee','Team Leader'].includes(role)){
    throw new Error('You do not have permission to invite that role.');
   }
   if(db.employees.some(employee=>employee.status==='Active'&&String(employee.email||'').trim().toLowerCase()===email)){
    throw new Error('This email address cannot be invited.');
   }
   if(db.invitations.some(invitation=>invitation.status==='Invited'&&invitation.email===email)){
    throw new Error('An invitation is already pending for this email.');
   }
   const created=new Date().toISOString();
   const invitation={
    id:globalThis.crypto?.randomUUID?.()||`demo-invitation-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
    employeeName,email,department,designation,role,status:'Invited',
    invitedBy:user.id,invitedByName:user.name,created,
    expires:new Date(Date.now()+7*86400000).toISOString(),organizationId:org.id
   };
   db.invitations.push(invitation);
   return {invitation:clone(invitation)};
  }
  const invitation=db.invitations.find(item=>String(item.id)===String(payload.id));
  if(!invitation)throw new Error('That demo invitation no longer exists.');
  if(action==='deleteInvitation'){
   if(!['Cancelled','Expired'].includes(invitation.status))throw new Error('Only cancelled or expired demo invitations can be deleted.');
   db.invitations.splice(db.invitations.indexOf(invitation),1);
   return {success:true,id:invitation.id};
  }
  if(action==='cancelInvitation'){
   if(invitation.status!=='Invited')throw new Error('Only pending demo invitations can be cancelled.');
   invitation.status=Date.parse(invitation.expires)<=Date.now()?'Expired':'Cancelled';
  }else{
   if(!['Invited','Expired'].includes(invitation.status))throw new Error('That demo invitation cannot be resent.');
   invitation.status='Invited';
   invitation.created=new Date().toISOString();
   invitation.expires=new Date(Date.now()+7*86400000).toISOString();
  }
  return {invitation:clone(invitation)};
 }
 if(action==='saveOfficeAttendanceSettings'){if(!['Admin','HR'].includes(user.role))throw new Error('Only Admin and HR can change office timing.');const start=String(payload.officeStartTime||''),grace=Number(payload.gracePeriodMinutes);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!Number.isInteger(grace)||grace<0||grace>240)throw new Error('Enter valid office attendance settings.');db.officeAttendance={officeStartTime:start,gracePeriodMinutes:grace};return clone(db.officeAttendance);}
 if(action==='attendanceSnapshot')return {attendance:clone(db.attendance),teamPresence:clone(db.teamPresence),employeeDirectory:clone(db.employeeDirectory),events:[],syncedAt:new Date().toISOString()};
 if(action==='messageSnapshot')return messageSnapshot(db);
 if(action==='sendMessage'){
  if(!payload.recipientId||!String(payload.body||'').trim())throw new Error('Choose a teammate and enter a message.');
  db.messages.push({id:`demo-message-${Date.now()}`,senderId:user.id,recipientId:payload.recipientId,body:String(payload.body).trim(),created:new Date().toISOString(),readAt:null});
  return messageSnapshot(db);
 }
 if(action==='sendBirthdayWish'){
  if(!['Admin','HR'].includes(user.role))throw new Error('Only Admin and HR can send birthday wishes.');
  if(!payload||Object.keys(payload).some(key=>!['employeeId','body'].includes(key)))throw new Error('Invalid birthday wish.');
  const recipient=db.employees.find(person=>person.id===payload.employeeId&&person.status==='Active');
  if(!recipient)throw new Error('This employee is unavailable.');
  const body=String(payload.body||'').trim(),day=today();if(body.length<5||body.length>2000)throw new Error('Enter a birthday wish between 5 and 2000 characters.');
  const year=Number(day.slice(0,4)),month=Number(day.slice(5,7)),date=Number(day.slice(8,10)),leap=year%4===0&&(year%100!==0||year%400===0),birthdayMatches=/^\d{4}-\d{2}-\d{2}$/.test(recipient.dateOfBirth||'')&&recipient.dateOfBirth.slice(5)===day.slice(5)||recipient.dateOfBirth?.slice(5)==='02-29'&&month===2&&date===28&&!leap;
  if(!birthdayMatches)throw new Error('Birthday wishes can only be sent on the employee birthday.');
  if(db.messages.some(message=>message._birthdayWish&&message.senderId===user.id&&message.recipientId===recipient.id&&indiaDate(message.created)===day))throw new Error('You have already sent this employee a birthday wish today.');
  const message={id:`demo-message-${Date.now()}`,senderId:user.id,recipientId:recipient.id,body,created:new Date().toISOString(),readAt:null,_birthdayWish:true};db.messages.push(message);
  const notice={id:`demo-birthday-wish-${message.id}`,recipientId:recipient.id,message:`Birthday wishes from ${user.name}`,time:message.created,read:false,page:'Messages',collection:'messages',record:clone(message)};db.notifications.push(notice);return {sent:true,message:clone(message)};
 }
 if(action==='notificationSnapshot')return notificationSnapshot(db,user);
 if(action==='notificationRead'||action==='notificationDismiss'){
  const ids=new Set((payload.ids||[]).map(String));
  if(payload.all)for(const item of db.notifications)ids.add(String(item.id));
  if(action==='notificationRead')db.notifications=db.notifications.map(item=>ids.has(String(item.id))?{...item,read:true}:item);
  else db.notifications=db.notifications.filter(item=>!ids.has(String(item.id)));
  return notificationSnapshot(db,user);
 }
 if(action==='notificationOpen'){
  const item=db.notifications.find(notification=>String(notification.id)===String(payload.id));
  if(!item)throw new Error('That demo notification is no longer available.');
  return {collection:item.collection,record:clone(item.record)};
 }
 if(action==='leaveReport')return {records:clone(db.leaves),employees:db.employees.filter(person=>person.status!=='Deleted').map(({id,name})=>({id,name})),leavePolicy:clone(db.leavePolicy)};
 if(action==='reportSnapshot')return reportSnapshot(db,payload);
 if(action==='dailyReportHistory')return {history:[]};
 if(action==='saveDailyReport'){
  const record=payload.record||{};
  const existing=db.worklogs.find(row=>String(row.id)===String(payload.id||''));
  const project=db.projects.find(item=>item.id===record.projectId);
  if(!project)throw new Error('Select a project available in this organization.');
  const saved={...existing,...record,id:existing?.id||`demo-report-${Date.now()}`,revision:(existing?.revision||0)+1,employeeId:user.id,projectName:project.name,date:record.date||today()};
  if(existing)Object.assign(existing,saved);else db.worklogs.push(saved);
  return reportSnapshot(db,{month:payload.month||saved.date.slice(0,7),employeeId:payload.employeeId||user.id});
 }
 if(action==='commentDailyReport'){
  if(!db.worklogs.some(row=>String(row.id)===String(payload.id)))throw new Error('That demo report no longer exists.');
  db.reportComments.push({id:`demo-comment-${Date.now()}`,reportId:payload.id,actor:user.id,actorName:user.name,body:String(payload.body||'').trim(),created:new Date().toISOString()});
  return reportSnapshot(db,payload);
 }
 if(action==='rebuildReportSheet')return reportSnapshot(db,payload);
 if(action==='employeeDeletionPreview'){
  const employee=db.employees.find(person=>String(person.id)===String(payload.id));
  if(!employee)throw new Error('That demo employee no longer exists.');
  const tasks=db.tasks.filter(task=>task.assignee===employee.id).length;
  const projects=db.projects.filter(project=>project.owner===employee.id).length;
  return {employee:clone(employee),counts:{credentials:0,sessions:0,tasks,projects},canDelete:employee.id!==user.id&&tasks===0&&projects===0};
 }
 if(action==='attendance'){
  const day=today();
  let record=db.attendance.find(item=>item.employeeId===user.id&&item.date===day);
  const now=new Date().toISOString();
  if(payload.kind==='in'){const policy=db.officeAttendance||{officeStartTime:'09:30',gracePeriodMinutes:15};const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(now)),[hour,minute]=clock.split(':').map(Number),[startHour,startMinute]=policy.officeStartTime.split(':').map(Number),lateMinutes=Math.max(0,hour*60+minute-(startHour*60+startMinute+policy.gracePeriodMinutes)),reason=String(payload.lateReason||'').trim();if(lateMinutes>0&&(reason.length<5||reason.length>200)){const error=new Error('A late reason between 5 and 200 characters is required.');error.code='LATE_REASON_REQUIRED';error.details={lateMinutes};throw error;}if(!record){record={id:`demo-attendance-${Date.now()}`,employeeId:user.id,date:day,checkIn:null,checkOut:null,workMode:payload.workMode||'Work from office'};db.attendance.push(record);}record.checkIn=now;record.checkOut=null;record.workMode=payload.workMode||record.workMode;record.lateMinutes=lateMinutes;record.lateReason=lateMinutes?reason:'';record.officeTimeUsed=policy.officeStartTime;}
  else if(payload.kind==='out'){if(!record||!record.checkIn||record.checkOut)throw new Error('No open punch-in for your account today.');record.checkOut=now;}
  else throw new Error('Choose punch in or punch out.');
  return {attendance:clone(record),closedAttendanceIds:[],event:{id:`${record.id}:${payload.kind==='in'?'punchIn':'punchOut'}`,employeeId:user.id,action:payload.kind==='in'?'punchIn':'punchOut',created:now,location:null}};
 }
 if(action==='create'){
  addRecord(db,payload.collection,payload.record||{});
  return {db:clone(db)};
 }
 if(action==='updateRecord'||action==='deleteRecord'){
  mutateRecord(db,action,payload);
  return {db:clone(db)};
 }
 if(action==='taskStatus'){
  const task=db.tasks.find(item=>String(item.id)===String(payload.id));
  if(!task)throw new Error('That demo task no longer exists.');
  task.status=payload.status;
  return {db:clone(db)};
 }
 if(action==='updateProfile'){
  Object.assign(user,payload);
  const employee=db.employees.find(person=>person.id===user.id);
  if(employee)Object.assign(employee,payload);
  updateDirectory(db);
  return {db:clone(db),user:clone(user)};
 }
 if(action==='updateWorkDetails'){
  const employee=db.employees.find(person=>String(person.id)===String(payload.id));
  if(!employee)throw new Error('That demo employee no longer exists.');
  Object.assign(employee,payload.record||{});
  updateDirectory(db);
  return {db:clone(db),user:clone(user)};
 }
 if(action==='deleteEmployeeAccount'||action==='deleteEmployee'){
  const employee=db.employees.find(person=>String(person.id)===String(payload.id));
  if(!employee||employee.id===user.id)throw new Error('That demo employee cannot be deleted.');
  employee.status='Deleted';
  updateDirectory(db);
  return {db:clone(db)};
 }
 if(action==='editLeave'){
  const leave=db.leaves.find(item=>String(item.id)===String(payload.id));
  if(!leave)throw new Error('That demo leave request no longer exists.');
  Object.assign(leave,payload);
  return {db:clone(db)};
 }
 if(action==='deleteLeave'||action==='deleteAnnouncement'||action==='deleteProject'){
  const collection=action==='deleteLeave'?'leaves':action==='deleteAnnouncement'?'announcements':'projects';
  const index=db[collection].findIndex(item=>String(item.id)===String(payload.id));
  if(index<0)throw new Error('That demo record no longer exists.');
  db[collection].splice(index,1);
  return {db:clone(db)};
 }
 if(action==='createAttendance'){
  addRecord(db,'attendance',payload.record||{});
  return {db:clone(db)};
 }
 if(action==='saveLeavePolicy'){
  db.leavePolicy=clone(payload.record||payload);
  return {db:clone(db)};
 }
 if(action==='assignDepartments'){
  db.departmentAssignments=clone(payload.assignments||payload.records||[]);
  return {db:clone(db)};
 }
 if(['setInitialPassword','changePassword','sessionActivity','logout'].includes(action))return {ok:true};
 throw new Error(`The ${org.name} demo does not support the "${action}" action yet.`);
}

export function activateDemoWorkspace(session){
 activeSession=clone(session);
 setDemoRequestHandler(handleDemoRequest);
}

export function deactivateDemoWorkspace(){
 activeSession=null;
 demoDataByOrganization=new Map();
 setDemoRequestHandler(null);
}

export function selectDemoOrganization(session,organizationId){
 if(!session?.organizations.some(org=>org.id===organizationId))throw new Error('Choose an available demo organization.');
 const next={...session,activeOrganizationId:organizationId};
 saveDemoSession(next);
 activateDemoWorkspace(next);
 return next;
}

export function registerDemoOrganization(session,details){
 const organizations=clone(session?.organizations||samples);
 const name=String(details.name||'').trim();
 const email=String(details.email||'').trim().toLowerCase();
 if(!name||!email)throw new Error('Organization name and company email are required.');
 const existing=organizations.find(org=>org.name.trim().toLowerCase()===name.toLowerCase()||org.email?.trim().toLowerCase()===email);
 let id=existing?.id||safeId(name);
 if(!existing){
  let suffix=2;
  while(organizations.some(org=>org.id===id))id=`${safeId(name)}-${suffix++}`;
 }
 const organization={
  ...existing,id,name,email,
  contactPerson:String(details.contactPerson||'').trim(),
  contactNumber:String(details.contactNumber||'').trim(),
  industry:String(details.industry||'').trim(),
  address:String(details.address||'').trim(),
  country:String(details.country||'').trim(),
  timezone:String(details.timezone||'').trim(),
  logo:details.logo||null,
  themeMode:['AUTO','MANUAL','DEFAULT'].includes(String(details.themeMode||'').toUpperCase())?String(details.themeMode).toUpperCase():'AUTO',
  adminName:String(details.adminName||'').trim(),
  adminEmail:String(details.adminEmail||'').trim().toLowerCase()
 };
 const nextOrganizations=existing?organizations.map(org=>org.id===existing.id?organization:org):[...organizations,organization];
 return createDemoSession(nextOrganizations,id);
}

export const demoSessionStorageKey=storageKey;
