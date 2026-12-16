/* TeamPulse password authentication and Sheets storage.
 * Set MASTER_SPREADSHEET_ID, ADMIN_EMAIL and (for a new Admin) ADMIN_INITIAL_PASSWORD in Script Properties.
 * TeamPulse — owner-approved public web app; app sessions protect business records.
 * Organization spreadsheet IDs are resolved from the Master Organizations registry. */
const SCHEMA = {
 passwordResets:['id','employeeId','tokenHash','expires','usedAt','createdAt','credentialHash','emailHash','otpHash','attempts','verifiedAt','resetAuthHash','resetAuthExpires','resetAuthUsedAt'],
 invitations:['id','employeeName','email','department','designation','role','tokenHash','expires','status','invitedBy','created','acceptedAt','organizationId'],
 notificationEvents:['id','collection','recordId','record','recipients','created','delivered'],
 notifications:['id','eventId','recipientId','collection','recordId','message','created','readAt','dismissedAt','deliveredAt'],
 dailyReports:['id','employeeId','date','projectId','projectName','todayWork','doneToday','outputLinks','issues','pendingWork','status','remarks','created','updated','revision'],
 reportHistory:['id','reportId','revision','actor','snapshot','created'],
 reportComments:['id','reportId','actor','body','created'],
 settings:['id','value','updated','updatedBy'],
 policies:['id','key','title','version','sections','status','updatedBy','updatedAt','publishedAt','archivedAt'],
 policyAcks:['id','policyId','version','employeeId','acknowledgedAt'],
 employees:['id','name','email','role','department','designation','status','created','joiningDate','phone','photo','employeeCode','reportingManagerId','dateOfBirth'],
 projects:['id','name','department','owner','status','due','description','created'],
 tasks:['id','title','projectId','assignee','priority','status','due','created','description','attachments','managerId'],
 attendance:['id','employeeId','date','checkIn','checkOut','created','workMode','lateMinutes','lateReason','officeTimeUsed'],
 worklogs:['id','employeeId','date','summary','hours','blockers','created'],
 leaves:['id','employeeId','type','start','end','reason','status','reviewer','created','duration','half','totalDays','approverId','rejectionReason','groupId','submittedBy'],
 messages:['id','senderId','recipientId','body','created','readAt'],
 announcements:['id','title','message','created'],
 audit:['id','actor','action','target','created'],
 credentials:['id','employeeId','email','passwordHash','failedAttempts','lockedUntil','created','lastLogin'],
 accessEvents:['id','employeeId','action','status','latitude','longitude','accuracy','created'],
 sessions:['id','employeeId','tokenHash','expires','revoked','created'],
 meetings:['id','key','title','description','time','daysOfWeek','timeZone','url','enabled','departments','calendarEventId','guestEmails','provisioningStatus','lastSyncedAt','provisioningError','organizerCalendarId','invitedEmployeeIds','urgent','createdBy']
};
let requestBook_=null;
let requestRows_=null,notificationActor_=null;
let requestOrganization_=null;
let requestProvisioning_=false;
let apiRequestLock_=null;
const SESSION_IDLE_TIMEOUT_MS=15*60*1000;
const SESSION_MAX_AGE_MS=8*60*60*1000;
function timingMetric_(name,started){
 const duration=Math.max(0,Date.now()-started),line='TeamPulse timing '+name+' '+duration+'ms';
 try{if(typeof Logger!=='undefined'&&Logger&&typeof Logger.log==='function')Logger.log(line);else console.log(line);}catch(_){ }
}
function requestTimingName_(req){
 if(!req)return '';
 if(req.action==='login')return 'login.total';
 if(req.action==='platformLogin')return 'platformLogin.total';
 if(req.action==='bootstrap')return 'firstScreen.server';
 if(req.action==='attendance')return 'attendancePunch.server';
 if(req.action==='create'&&req.payload&&req.payload.collection==='leaves')return 'leaveRequest.server';
 if((req.action==='create'&&req.payload&&req.payload.collection==='tasks')||(req.action==='updateRecord'&&req.payload&&req.payload.collection==='tasks')||req.action==='taskStatus')return 'taskSave.server';
 return '';
}
function invalidateRows_(k){if(requestRows_&&requestOrganization_)delete requestRows_[requestOrganization_.id+':'+k];}
function rows_(k){if(!requestRows_)return rowsUncached_(k);require_(requestOrganization_&&requestOrganization_.id,'Organization context is missing.');const cacheKey=requestOrganization_.id+':'+k;if(!Object.prototype.hasOwnProperty.call(requestRows_,cacheKey))requestRows_[cacheKey]=rowsUncached_(k);return requestRows_[cacheKey].map(row=>({...row}));}
function organizationSettingsCacheKey_(){require_(requestOrganization_&&requestOrganization_.id,'Organization context is missing.');return 'org:'+encodeURIComponent(String(requestOrganization_.id))+':settings:v1';}
function organizationSettings_(){const key=organizationSettingsCacheKey_();let cache=null;try{cache=CacheService.getScriptCache();const cached=cache.get(key);if(cached){const rows=JSON.parse(cached);if(Array.isArray(rows))return rows;}}catch(_){try{cache&&cache.remove(key);}catch(__){ }}const rows=spreadsheet_().getSheetByName('settings')?rows_('settings'):[];try{cache=cache||CacheService.getScriptCache();cache.put(key,JSON.stringify(rows),300);}catch(_){ }return rows;}
function clearOrganizationSettingsCache_(){try{CacheService.getScriptCache().remove(organizationSettingsCacheKey_());}catch(_){ }}
function sendEmailUnlocked_(message){
 const held=!!(apiRequestLock_&&apiRequestLock_.hasLock());if(held){apiRequestLock_.releaseLock();apiRequestLock_=null;}
 try{return MailApp['sendEmail'](message);}finally{if(held){const next=LockService.getScriptLock();next.waitLock(30000);apiRequestLock_=next;}}
}
function spreadsheet_(){require_(requestOrganization_&&requestOrganization_.id&&requestOrganization_.spreadsheetId,'Organization context is missing.');if(requestBook_)return requestBook_;if(requestProvisioning_){const organization=masterRows_('Organizations').find(row=>row.organizationId===requestOrganization_.id),registration=masterRows_('RegistrationRecords').find(row=>row.id===requestOrganization_.id),allowedStates=['FolderVerified','SetupDone','AdminCreated','OrgUsersWritten','Active'];require_(organization&&['Pending','Active'].includes(organization.status)&&organization.spreadsheetId===requestOrganization_.spreadsheetId&&registration&&registration.provisioningKey===organization.organizationId&&registration.spreadsheetId===organization.spreadsheetId&&allowedStates.includes(registration.provisioningState),'Provisioning organization context is invalid.');return requestBook_=SpreadsheetApp.openById(organization.spreadsheetId);}const organization=activeOrganizationById_(requestOrganization_.id);require_(organization.spreadsheetId===requestOrganization_.spreadsheetId,'Organization context does not match the Master registry.');return requestBook_=SpreadsheetApp.openById(organization.spreadsheetId)}
function withOrganizationContext_(organization,callback){
 require_(organization&&typeof organization.id==='string'&&typeof organization.spreadsheetId==='string'&&organization.spreadsheetId,'Invalid organization context.');
 const trusted=activeOrganizationById_(organization.id);require_(trusted.spreadsheetId===organization.spreadsheetId,'Organization context does not match the Master registry.');
 const previous={book:requestBook_,rows:requestRows_,actor:notificationActor_,organization:requestOrganization_};
 requestBook_=null;requestRows_={};notificationActor_=null;requestOrganization_=organization;
 try{return callback();}finally{requestBook_=previous.book;requestRows_=previous.rows;notificationActor_=previous.actor;requestOrganization_=previous.organization;}
}
function setup(){
 setupMaster();
 const properties=PropertiesService.getScriptProperties(),configuredEmail=properties.getProperty('ADMIN_EMAIL');
 require_(typeof configuredEmail==='string'&&configuredEmail.trim(),'Set ADMIN_EMAIL in Script Properties before setup().');
 const email=email_(configuredEmail),organization=organizationForEmail_(email);
 require_(organization,'ADMIN_EMAIL is not mapped to an organization in the Master registry. Check OrgUsers and the organization spreadsheetId in Organizations.');
 return withOrganizationContext_(organization,setupForCurrentOrganization_);
}
function defaultMeetingConfigurations_(timeZone){
 const zone=typeof timeZone==='string'&&timeZone.trim()?timeZone.trim(): 'Asia/Kolkata';
 return [
  {id:'morning',key:'morning',title:'Morning meeting',description:'Align on priorities. Set the day in motion.',time:'10:30',daysOfWeek:[1,2,3,4,5],timeZone:zone,enabled:true},
  {id:'eod',key:'eod',title:'EOD meeting',description:'Share progress. Close the day with clarity.',time:'18:30',daysOfWeek:[1,2,3,4,5],timeZone:zone,enabled:true}
 ];
}
function meetingId_(key){return requestOrganization_.id+'-'+key;}
function isCoreMeeting_(meeting){
 const key=String(meeting&&meeting.key||'').toLowerCase(),id=String(meeting&&meeting.id||'');
 return ['morning','eod'].includes(key)||id===meetingId_('morning')||id===meetingId_('eod');
}
function meetingSpreadsheetTimeZone_(){const book=spreadsheet_();return book.getSpreadsheetTimeZone?book.getSpreadsheetTimeZone():'Asia/Kolkata';}
function meetingOrganizationTimeZone_(){
 const organization=masterRows_('Organizations').find(row=>row.organizationId===requestOrganization_.id)||{};
 const registration=masterRows_('RegistrationRecords').find(row=>row.id===requestOrganization_.id)||{};
 const timeZone=String(organization.timezone||registration.timezone||'Asia/Kolkata');
 return validateMeetingTimeZone_(timeZone)?timeZone:meetingSpreadsheetTimeZone_();
}
function meetingTime_(value,timeZone){
 const zone=validateMeetingTimeZone_(timeZone)?timeZone:meetingOrganizationTimeZone_();
 if(typeof value==='string'){
  const raw=value.trim(),match=/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(raw);
  if(match)return match[1]+':'+match[2];
  if(raw&&/^\d+(?:\.\d+)?$/.test(raw)){const serial=Number(raw);if(Number.isFinite(serial)&&serial>=0&&serial<1){const minutes=Math.round(serial*1440)%1440;return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');}}
  const stamp=Date.parse(raw);if(Number.isFinite(stamp))return Utilities.formatDate(new Date(stamp),zone,'HH:mm');
  return '';
 }
 if(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<1){const minutes=Math.round(value*1440)%1440;return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');}
 if(Object.prototype.toString.call(value)==='[object Date]'&&!isNaN(value.getTime()))return Utilities.formatDate(value,zone,'HH:mm');
 return '';
}
function ensureMeetingSchema_(){
 const book=spreadsheet_();let sheet=book.getSheetByName('meetings');
 if(!sheet){sheet=book.insertSheet('meetings');sheet.appendRow(SCHEMA.meetings);sheet.setFrozenRows(1);return;}
 const headers=sheet.getDataRange().getValues()[0]||[];
 if(!headers.length){sheet.getRange(1,1,1,SCHEMA.meetings.length).setValues([SCHEMA.meetings]);sheet.setFrozenRows(1);invalidateRows_('meetings');return;}
 if(JSON.stringify(headers)===JSON.stringify(SCHEMA.meetings))return;
 if(headers.length===SCHEMA.meetings.length&&JSON.stringify(headers)===JSON.stringify(SCHEMA.meetings))return;
 throw Error('Meeting configuration tab has incompatible columns.');
}
function meetingArray_(value){
 if(Array.isArray(value))return value;
 const raw=String(value||'');if(!raw)return [];
 try{const parsed=JSON.parse(raw);return Array.isArray(parsed)?parsed:[];}catch(_){return raw.split(',').map(item=>item.trim()).filter(Boolean);}
}
function meetingRows_(){return rows_('meetings').map(row=>{const timeZone=validateMeetingTimeZone_(row.timeZone)?row.timeZone:meetingOrganizationTimeZone_();return {...row,time:meetingTime_(row.time,timeZone),daysOfWeek:meetingArray_(row.daysOfWeek).map(Number),departments:meetingArray_(row.departments).map(String),invitedEmployeeIds:meetingArray_(row.invitedEmployeeIds).map(String),urgent:row.urgent===true||String(row.urgent).toLowerCase()==='true'};});}
function meetingStoredRow_(meeting){return {...meeting,time:meetingTime_(meeting.time,meeting.timeZone),daysOfWeek:JSON.stringify(meetingArray_(meeting.daysOfWeek)),departments:JSON.stringify(meetingArray_(meeting.departments)),invitedEmployeeIds:JSON.stringify(meetingArray_(meeting.invitedEmployeeIds))};}
function writeMeeting_(meeting,existing){
 const sheet=spreadsheet_().getSheetByName('meetings'),record=meetingStoredRow_(meeting);let rowNumber;
 if(existing){const ids=sheet.getRange(1,1,sheet.getLastRow(),1).getValues(),index=ids.findIndex(row=>row[0]===record.id);require_(index>0,'Record not found.');rowNumber=index+1;}
 else rowNumber=sheet.getLastRow()+1;
 const timeCell=sheet.getRange(rowNumber,5,1,1);if(typeof timeCell.setNumberFormat==='function')timeCell.setNumberFormat('@');
 const values=SCHEMA.meetings.map(field=>cell_(record[field]??''));
 sheet.getRange(rowNumber,1,1,SCHEMA.meetings.length).setValues([values]);invalidateRows_('meetings');
}
function appendMeeting_(meeting){writeMeeting_(meeting,false);}
function updateMeeting_(meeting){writeMeeting_(meeting,true);}
function meetingPublicView_(meeting){return {id:meeting.id,key:meeting.key||'',title:meeting.title,description:meeting.description||'',time:meetingTime_(meeting.time),daysOfWeek:meetingArray_(meeting.daysOfWeek).map(Number),timeZone:meeting.timeZone,url:meeting.url||'',enabled:meeting.enabled===true,departments:meetingArray_(meeting.departments).map(String),invitedEmployeeIds:meetingArray_(meeting.invitedEmployeeIds).map(String),urgent:meeting.urgent===true||String(meeting.urgent).toLowerCase()==='true',createdBy:String(meeting.createdBy||''),provisioningStatus:String(meeting.provisioningStatus||'PENDING')};}
function validateMeetingUrl_(value){
 if(!value)return true;
 const match=/^https:\/\/([^\/@?#:]+)(?::\d+)?(?:[/?#]|$)/i.exec(String(value));if(!match)return false;
 const host=match[1].toLowerCase().replace(/\.$/,'');return host==='meet.google.com'||host==='zoom.us'||host.endsWith('.zoom.us')||host==='teams.microsoft.com'||host.endsWith('.teams.microsoft.com');
}
function validateMeetingTimeZone_(value){try{Utilities.formatDate(new Date(),String(value),'yyyy-MM-dd');return true;}catch(_){return false;}}
function meetingsAction_(user,action,payload){
 if(action!=='listMeetings')require_(['Admin','HR'].includes(user.role),'Only Admin and HR can manage meetings.');
 ensureMeetingConfigurations_();
 const meetings=meetingRows_();
 if(action==='listMeetings'){
  if(meetingProvisioningRetryDue_(meetings))retryOrganizationMeetings_();
  return meetingRows_().filter(meeting=>['Admin','HR'].includes(user.role)?(isCoreMeeting_(meeting)||meeting.createdBy===user.id||meetingArray_(meeting.invitedEmployeeIds).includes(user.id)):meetingArray_(meeting.invitedEmployeeIds).includes(user.id)).map(meetingPublicView_);
 }
 if(action==='saveMeeting'){
  const input=payload&&payload.meeting;require_(input&&typeof input==='object'&&!Array.isArray(input),'Meeting details are required.');
  if(user.role==='HR'){
   require_(Object.keys(input).every(key=>['id','urgent'].includes(key))&&typeof input.id==='string'&&typeof input.urgent==='boolean','HR can only mark a meeting urgent.');
   const target=meetings.find(meeting=>meeting.id===input.id);require_(target&&(['Admin','HR'].includes(user.role)&& (isCoreMeeting_(target)||target.createdBy===user.id||meetingArray_(target.invitedEmployeeIds).includes(user.id))),'Meeting not found in this organization.');
   const changed={...target,urgent:input.urgent};updateMeeting_(changed);if(input.urgent&&!target.urgent)queueMeetingUrgent_(changed,meetingArray_(target.invitedEmployeeIds));return meetingPublicView_(changed);
  }
  const allowed=['id','key','title','description','time','timeZone','daysOfWeek','url','enabled','departments','provisioningStatus','invitedEmployeeIds','urgent','createdBy'];require_(Object.keys(input).every(key=>allowed.includes(key)),'Invalid meeting details.');
  const existing=input.id?meetings.find(meeting=>meeting.id===input.id):null;require_(!input.id||existing,'Meeting not found in this organization.');
  const key=existing?(existing.key|| (existing.id===meetingId_('morning')?'morning':existing.id===meetingId_('eod')?'eod':'')):'';require_(!input.key||input.key===key,'Meeting key cannot be changed.');
  const title=String(input.title||'').trim(),description=String(input.description||'').trim(),time=String(input.time||''),timeZone=String(input.timeZone||'').trim(),url=String(input.url||'').trim();
  require_(title&&title.length<=100,'Enter a meeting title of 1 to 100 characters.');require_(description.length<=240,'Meeting description must be 240 characters or fewer.');
  require_(/^([01]\d|2[0-3]):[0-5]\d$/.test(time),'Enter a valid meeting time.');require_(validateMeetingTimeZone_(timeZone),'Enter a valid IANA time zone.');
  require_(Array.isArray(input.daysOfWeek)&&input.daysOfWeek.length>0&&input.daysOfWeek.every(day=>Number.isInteger(Number(day))&&Number(day)>=0&&Number(day)<=6),'Choose at least one valid meeting day.');
  require_(input.departments===undefined||Array.isArray(input.departments)&&input.departments.every(value=>typeof value==='string'&&value.trim().length<=80),'Choose valid department visibility.');
  require_(input.invitedEmployeeIds===undefined||Array.isArray(input.invitedEmployeeIds)&&input.invitedEmployeeIds.length<=500&&input.invitedEmployeeIds.every(id=>typeof id==='string'&&rows_('employees').some(e=>e.id===id&&e.status==='Active')),'Choose active meeting invitees.');
  require_(input.urgent===undefined||typeof input.urgent==='boolean','Invalid urgent setting.');
  require_(validateMeetingUrl_(url),'Use an HTTPS URL from meet.google.com, zoom.us, or teams.microsoft.com.');require_(url||['morning','eod'].includes(key),'Enter a meeting URL.');
  const departments=['morning','eod'].includes(key)?[]:[...new Set((input.departments||[]).map(value=>value.trim()).filter(Boolean))];
  const now=new Date().toISOString(),invitees=['morning','eod'].includes(key)?rows_('employees').filter(e=>e.status==='Active').map(e=>e.id):[...new Set((input.invitedEmployeeIds||existing&&meetingArray_(existing.invitedEmployeeIds)||rows_('employees').filter(e=>e.status==='Active').map(e=>e.id)).map(String))],urgent=input.urgent===true,record={...(existing||{}),id:existing?existing.id:'meeting-'+Utilities.getUuid(),key,title,description,time,daysOfWeek:[...new Set(input.daysOfWeek.map(Number))].sort((a,b)=>a-b),timeZone,url,enabled:input.enabled!==false,departments,invitedEmployeeIds:invitees,urgent,createdBy:existing&&existing.createdBy||user.id};
  if(existing){updateMeeting_(record);if(urgent&&!existing.urgent)queueMeetingUrgent_(record,invitees);}else appendMeeting_({...record,calendarEventId:'',guestEmails:'',provisioningStatus:'MANUAL',lastSyncedAt:now,provisioningError:'',organizerCalendarId:''});
  if(['morning','eod'].includes(key))retryOrganizationMeetings_(true);
  return meetingPublicView_(meetingRows_().find(meeting=>meeting.id===record.id));
 }
 if(action==='deleteMeeting'){
  require_(user.role==='Admin','Only the Company Admin can delete meetings.');
  const id=String(payload&&payload.id||''),meeting=meetings.find(item=>item.id===id);require_(meeting,'Meeting not found in this organization.');
  require_(!isCoreMeeting_(meeting),'Morning and EOD meetings are required and cannot be deleted.');
  if(meeting.calendarEventId&&meeting.organizerCalendarId&&typeof Calendar==='object'&&Calendar.Events&&typeof Calendar.Events.remove==='function')Calendar.Events.remove(meeting.organizerCalendarId,meeting.calendarEventId,{sendUpdates:'all'});
  deleteRowById_('meetings',id);return {id};
 }
 throw Error('Unknown meeting action.');
}
function queueMeetingUrgent_(meeting,recipients){try{ensureNotificationSheets_();const record={...meeting,_urgent:true},id=digest_('meetings:'+meeting.id+':urgent:'+Date.now()),audience=[...new Set(recipients)].filter(id=>id!==notificationActor_);if(!audience.length)return;appendRaw_('notificationEvents',{id,collection:'meetings',recordId:meeting.id,record:JSON.stringify(record),recipients:JSON.stringify(audience),created:new Date().toISOString(),delivered:''});}catch(error){console.error('Urgent meeting notification queue failed.');}}
function meetingProvisioningRetryDue_(meetings){
 const now=Date.now(),retryAfter=5*60*1000;
 return meetings.some(meeting=>isCoreMeeting_(meeting)&&meeting.enabled===true&&(!meeting.url||!validateMeetingUrl_(meeting.url))&&(!Number.isFinite(Date.parse(meeting.lastSyncedAt))||now-Date.parse(meeting.lastSyncedAt)>=retryAfter));
}
function ensureMeetingConfigurations_(){
 require_(requestOrganization_&&requestOrganization_.id,'Organization context is missing.');
 ensureMeetingSchema_();
 let existing;
 try{existing=meetingRows_();}catch(_){existing=[];}
 const registration=masterRows_('RegistrationRecords').find(row=>row.id===requestOrganization_.id)||{};
 const organization=masterRows_('Organizations').find(row=>row.organizationId===requestOrganization_.id)||{};
 const timeZone=String(organization.timezone||registration.timezone||'Asia/Kolkata');
 let changed=false;
 const rawRows=rows_('meetings');
 for(const row of existing){
  const raw=rawRows.find(item=>item.id===row.id);
  if(raw&&meetingTime_(raw.time,validateMeetingTimeZone_(raw.timeZone)?raw.timeZone:timeZone)&&raw.time!==row.time){updateMeeting_(row);changed=true;}
 }
 for(const defaults of defaultMeetingConfigurations_(timeZone)){
  const id=meetingId_(defaults.key),found=existing.find(row=>row.id===id);
  if(!found){
   appendMeeting_({...defaults,id,url:'',departments:[],invitedEmployeeIds:rows_('employees').filter(e=>e.status==='Active').map(e=>e.id),urgent:false,createdBy:'',calendarEventId:'',guestEmails:'',provisioningStatus:'PENDING',lastSyncedAt:'',provisioningError:'',organizerCalendarId:''});
   changed=true;
  }else{
   const migrated={...found,key:defaults.key,title:found.title||defaults.title,description:found.description||defaults.description,time:meetingTime_(found.time)||defaults.time,daysOfWeek:found.daysOfWeek.length?found.daysOfWeek:defaults.daysOfWeek,timeZone:validateMeetingTimeZone_(found.timeZone)?found.timeZone:defaults.timeZone,enabled:found.enabled===undefined||found.enabled===''?true:found.enabled===true||String(found.enabled).toLowerCase()==='true',departments:[],url:found.url||'',invitedEmployeeIds:rows_('employees').filter(e=>e.status==='Active').map(e=>e.id),urgent:found.urgent===true||String(found.urgent).toLowerCase()==='true',createdBy:found.createdBy||'',calendarEventId:found.calendarEventId||'',guestEmails:found.guestEmails||'',provisioningStatus:found.provisioningStatus|| (found.url?'ACTIVE':'PENDING'),lastSyncedAt:found.lastSyncedAt||'',provisioningError:found.provisioningError||'',organizerCalendarId:found.organizerCalendarId||''};
   if(['key','title','description','time','daysOfWeek','timeZone','enabled','departments','url','invitedEmployeeIds','urgent','createdBy','calendarEventId','guestEmails','provisioningStatus','lastSyncedAt','provisioningError','organizerCalendarId'].some(field=>JSON.stringify(found[field])!==JSON.stringify(migrated[field]))){updateMeeting_(migrated);changed=true;}
  }
 }
 if(changed)invalidateRows_('meetings');
 return meetingRows_().filter(row=>row.id===meetingId_('morning')||row.id===meetingId_('eod'));
}
function googleCalendarAuthorized_(createCalendar){
 try{return typeof Calendar==='object'&&typeof Calendar.Events==='object'&&typeof Calendar.Events.insert==='function'&&(!createCalendar||typeof Calendar.CalendarList==='object'&&typeof Calendar.CalendarList.list==='function'&&typeof Calendar.Calendars==='object'&&typeof Calendar.Calendars.insert==='function');}catch(_){return false;}
}
function meetingCalendarIds_(){
 const raw=PropertiesService.getScriptProperties().getProperty('MEETING_CALENDAR_IDS');
 if(!raw)return {};
 let mapping;try{mapping=JSON.parse(raw);}catch(_){throw Error('MEETING_CALENDAR_IDS must be valid JSON.');}
 require_(mapping&&typeof mapping==='object'&&!Array.isArray(mapping),'MEETING_CALENDAR_IDS must be a JSON object.');
 const ids=[];
 Object.keys(mapping).forEach(id=>{
  require_(typeof id==='string'&&id.length<=200&&typeof mapping[id]==='string'&&mapping[id].trim().length>0&&mapping[id].trim().length<=254,'Each organization needs a valid organizer calendar ID.');
  const calendarId=mapping[id].trim();require_(calendarId.toLowerCase()!=='primary','Each organization must use its own authorized organizer calendar.');ids.push(calendarId.toLowerCase());
 });
 require_(new Set(ids).size===ids.length,'Each organization must use a different organizer calendar.');
 return mapping;
}
function meetingCalendarId_(organizationId){return String(meetingCalendarIds_()[organizationId]||'').trim();}
function meetingCalendarSetting_(){return rows_('settings').find(row=>row.id==='meetingCalendarId')||null;}
function meetingCalendarProvisioningSetting_(){
 const setting=rows_('settings').find(row=>row.id==='meetingCalendarProvisioning');if(!setting)return null;
 try{return JSON.parse(setting.value);}catch(_){return null;}
}
function meetingCalendarMarker_(){
 const value='TeamPulse organization meeting calendar v1:'+requestOrganization_.id,bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value,Utilities.Charset.UTF_8);
 return 'TeamPulse-managed-meeting-calendar:'+bytes.map(byte=>((Number(byte)+256)%256).toString(16).padStart(2,'0')).join('');
}
function meetingCalendarName_(){
 const organization=masterRows_('Organizations').find(row=>row.organizationId===requestOrganization_.id)||{};
 const registration=masterRows_('RegistrationRecords').find(row=>row.id===requestOrganization_.id)||{};
 const name=String(organization.name||organization.companyName||registration.companyName||'Organization').trim().slice(0,80);
 return 'TeamPulse Meetings - '+name;
}
function meetingCalendarFromList_(marker){
 let pageToken='',found=null;
 do{
  const options={maxResults:250,showHidden:true};if(pageToken)options.pageToken=pageToken;
  const page=Calendar.CalendarList.list(options);
  for(const item of page.items||[]){
   if(item.description!==marker||item.deleted===true)continue;
   require_(item.accessRole==='owner','The TeamPulse meeting calendar marker belongs to a calendar this account does not own.');
   require_(!found||found.id===item.id,'Multiple calendars match this organization provisioning marker.');
   found=item;
  }
  pageToken=page.nextPageToken||'';
 }while(pageToken);
 return found;
}
function existingMeetingCalendarId_(meetings){
 const saved=String((meetingCalendarSetting_()||{}).value||'').trim();
 const rowIds=[...new Set(meetings.map(meeting=>String(meeting.organizerCalendarId||'').trim()).filter(Boolean))];
 require_(rowIds.length<=1,'Morning and EOD meetings have different saved calendar IDs. Reconcile them before provisioning.');
 const mapped=meetingCalendarId_(requestOrganization_.id),ids=[saved,rowIds[0]||'',mapped].filter(Boolean);
 require_(new Set(ids).size<=1,'The saved organization calendar conflicts with its preserved organizer mapping.');
 const id=ids[0]||'';require_(!id||id.toLowerCase()!=='primary','The organization meeting calendar cannot be primary.');
 if(id&&!saved)saveSheetSetting_('meetingCalendarId',id,'meeting-provisioning-migration');
 return id;
}
function ensureOrganizationMeetingCalendar_(meetings){
 const existing=existingMeetingCalendarId_(meetings);if(existing)return existing;
 require_(googleCalendarAuthorized_(true),'Google Calendar calendar-creation authorization is unavailable.');
 const marker=meetingCalendarMarker_(),match=meetingCalendarFromList_(marker);
 if(match&&match.id){saveSheetSetting_('meetingCalendarId',match.id,'meeting-provisioning-recovery');saveSheetSetting_('meetingCalendarProvisioning',JSON.stringify({state:'ACTIVE',marker,calendarId:match.id,recoveredAt:new Date().toISOString()}),'meeting-provisioning-recovery');return match.id;}
 const prior=meetingCalendarProvisioningSetting_();
 require_(!prior||prior.marker!==marker||prior.state!=='CREATING','Calendar creation outcome is uncertain. Calendar lookup will retry without creating a duplicate.');
 saveSheetSetting_('meetingCalendarProvisioning',JSON.stringify({state:'CREATING',marker,startedAt:new Date().toISOString()}),'meeting-provisioning');
 let created;
 try{created=Calendar.Calendars.insert({summary:meetingCalendarName_(),description:marker,timeZone:String(meetings[0]?.timeZone||'Asia/Kolkata')});}
 catch(error){
  const code=Number(error&&error.code||error&&error.details&&error.details.code),detail=String(error&&error.message||error||'').toLowerCase();
  if(Number.isInteger(code)&&code>=400&&code<500||/authorization|permission|forbidden|unauthorized|insufficient|invalid argument/.test(detail))saveSheetSetting_('meetingCalendarProvisioning',JSON.stringify({state:'RETRY_CREATE',marker,lastErrorAt:new Date().toISOString()}),'meeting-provisioning');
  throw error;
 }
 require_(created&&typeof created.id==='string'&&created.id.trim(),'Google Calendar did not return the created calendar ID.');
 saveSheetSetting_('meetingCalendarId',created.id.trim(),'meeting-provisioning');
 saveSheetSetting_('meetingCalendarProvisioning',JSON.stringify({state:'ACTIVE',marker,calendarId:created.id.trim(),createdAt:new Date().toISOString()}),'meeting-provisioning');
 return created.id.trim();
}
function meetingLocalDate_(date,timeZone){return Utilities.formatDate(date,timeZone,'yyyy-MM-dd');}
function meetingZonedInstant_(date,time,timeZone){
 const target=Date.parse(date+'T'+time+':00Z');let candidate=target;
 if(!Number.isFinite(target))return null;
 for(let attempt=0;attempt<6;attempt++){
  const local=Utilities.formatDate(new Date(candidate),timeZone,'yyyy-MM-dd HH:mm');
  const actual=Date.parse(local.replace(' ','T')+':00Z');if(!Number.isFinite(actual))return null;
  const difference=target-actual;if(difference===0)return new Date(candidate);candidate+=difference;
 }
 return null;
}
function meetingNextOccurrence_(time,timeZone,daysOfWeek){
 require_(/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time||'')),'Meeting time is invalid.');
 require_(typeof timeZone==='string'&&timeZone.trim(),'Meeting time zone is invalid.');
 const days=meetingArray_(daysOfWeek).map(Number).filter(day=>Number.isInteger(day)&&day>=0&&day<=6);require_(days.length,'Meeting days are invalid.');
 const now=new Date(),today=meetingLocalDate_(now,timeZone),parts=today.split('-').map(Number);
 for(let offset=0;offset<=14;offset++){
  const localDate=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]+offset)).toISOString().slice(0,10);
  if(!days.includes(new Date(Date.UTC(...localDate.split('-').map((part,index)=>index===1?Number(part)-1:Number(part)))).getUTCDay()))continue;
  const instant=meetingZonedInstant_(localDate,String(time),timeZone);if(instant&&instant>now)return instant.toISOString();
 }
 throw Error('No future meeting occurrence could be calculated.');
}
function meetingRecurrence_(daysOfWeek){
 const names=['SU','MO','TU','WE','TH','FR','SA'];
 const days=[...new Set(meetingArray_(daysOfWeek).map(Number))].filter(day=>Number.isInteger(day)&&day>=0&&day<=6).sort((a,b)=>a-b);
 require_(days.length,'Meeting days are invalid.');return ['RRULE:FREQ=WEEKLY;BYDAY='+days.map(day=>names[day]).join(',')];
}
function meetingEventId_(meetingId){
 const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(meetingId),Utilities.Charset.UTF_8),alphabet='0123456789abcdefghijklmnopqrstuv';let buffer=0,bits=0,result='tp';
 bytes.forEach(byte=>{buffer=(buffer<<8)|((Number(byte)+256)%256);bits+=8;while(bits>=5){bits-=5;result+=alphabet[(buffer>>bits)&31];}});
 if(bits>0)result+=alphabet[(buffer<<(5-bits))&31];return result;
}
function meetingGuestEmails_(){
 const emails=[];
 for(const employee of rows_('employees')){
  if(employee.status==='Active'&&employee.email)emails.push(employee.email);
 }
 const unique=new Map();
 for(const value of emails){
  try{const email=email_(value);if(email&&!unique.has(email))unique.set(email,{email});}catch(_){}
 }
 return [...unique.values()];
}
function meetingProvisioningError_(error){
 const detail=String(error&&error.message||error||'').toLowerCase();
 if(/authorization|permission|forbidden|unauthorized|insufficient/.test(detail))return 'Google Calendar authorization failed.';
 if(/calendar.*not found|not found.*calendar|unknown calendar/.test(detail))return 'The organization organizer calendar is unavailable.';
 return 'Google Calendar provisioning is pending retry.';
}
function meetingProvisioningState_(error){return /authorization|permission|forbidden|unauthorized|insufficient/i.test(String(error&&error.message||error||''))?'PENDING_AUTHORIZATION':'RETRY_PENDING';}
function markMeetingsProvisioning_(meetings,state,error){
 const message=meetingProvisioningError_(error),now=new Date().toISOString();
 meetings.filter(meeting=>meeting.id===meetingId_('morning')||meeting.id===meetingId_('eod')).forEach(meeting=>updateMeeting_({...meeting,provisioningStatus:state,provisioningError:message,lastSyncedAt:now}));
}
function provisionOrganizationMeetings_(forceSync){
 ensureMeetingConfigurations_();
 const meetings=meetingRows_();let configuredCalendarId='';
 try{configuredCalendarId=existingMeetingCalendarId_(meetings);}catch(error){const state=meetingProvisioningState_(error);markMeetingsProvisioning_(meetings,state,error);return {state,meetings:[]};}
 if(!googleCalendarAuthorized_(!configuredCalendarId)){
  const error=Error('Google Calendar authorization is unavailable.'),state='PENDING_AUTHORIZATION';markMeetingsProvisioning_(meetings,state,error);return {state,meetings:[]};
 }
 try{configuredCalendarId=ensureOrganizationMeetingCalendar_(meetings);}catch(error){const state=meetingProvisioningState_(error);markMeetingsProvisioning_(meetings,state,error);return {state,meetings:[]};}
 const guests=meetingGuestEmails_(),guestEmails=guests.map(item=>item.email).join(','),created=[];let synchronized=0;
 for(let meeting of meetings){
  if(meeting.id!==meetingId_('morning')&&meeting.id!==meetingId_('eod'))continue;
  if(!forceSync&&meeting.provisioningStatus==='ACTIVE'&&meeting.calendarEventId&&meeting.url&&meeting.organizerCalendarId===configuredCalendarId&&meeting.guestEmails===guestEmails){synchronized++;continue;}
  try{
   const calendarId=meeting.organizerCalendarId||configuredCalendarId;
   require_(calendarId===configuredCalendarId,'The meeting organizer calendar changed; reconcile its existing event before retrying.');
   if(meeting.enabled!==true){
    if(meeting.calendarEventId)try{Calendar.Events.remove(calendarId,meeting.calendarEventId,{sendUpdates:'all'});}catch(error){if(!/not found|404|410/i.test(String(error&&error.message||error)))throw error;}
    const disabled={...meeting,calendarEventId:'',organizerCalendarId:calendarId,url:'',guestEmails:'',provisioningStatus:'DISABLED',lastSyncedAt:new Date().toISOString(),provisioningError:''};
    updateMeeting_(disabled);created.push(disabled);synchronized++;continue;
   }
   const legacyPrimaryEvent=Boolean(meeting.calendarEventId&&!meeting.organizerCalendarId);
   const start=meetingNextOccurrence_(meeting.time,meeting.timeZone,meeting.daysOfWeek);
   const endDate=new Date(start);
   if(!isNaN(endDate.getTime()))endDate.setMinutes(endDate.getMinutes()+60);
   const end=endDate.toISOString(),eventId=meeting.calendarEventId||meetingEventId_(meeting.id+':'+Utilities.getUuid()),recurrence=meetingRecurrence_(meeting.daysOfWeek);
   if(!meeting.calendarEventId){meeting={...meeting,calendarEventId:eventId,organizerCalendarId:calendarId};updateMeeting_(meeting);}
   const resource={id:eventId,summary:meeting.title,description:meeting.description+' TeamPulse organization: '+requestOrganization_.id,start:{dateTime:start,timeZone:meeting.timeZone},end:{dateTime:end,timeZone:meeting.timeZone},recurrence,attendees:guests,visibility:'private',guestsCanModify:false,guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false,conferenceData:{createRequest:{requestId:Utilities.getUuid(),conferenceSolutionKey:{type:'hangoutsMeet'}}}};
   let event=null;
   if(meeting.calendarEventId){
    require_(meeting.organizerCalendarId===configuredCalendarId||legacyPrimaryEvent,'The saved meeting has no matching organizer calendar.');
    try{event=Calendar.Events.get(calendarId,meeting.calendarEventId);}catch(error){if(!/not found|404/i.test(String(error&&error.message||error)))throw error;}
   }
   if(!event){
    try{event=Calendar.Events.insert(resource,calendarId,{conferenceDataVersion:1,sendUpdates:'all'});}
    catch(insertError){try{event=Calendar.Events.get(calendarId,eventId);}catch(_){throw insertError;}}
   }else{
    const conference=event.conferenceData||{},status=conference.createRequest&&conference.createRequest.status&&conference.createRequest.status.statusCode,hasVideo=(conference.entryPoints||[]).some(entry=>entry.entryPointType==='video'&&entry.uri);
    const patch={summary:resource.summary,description:resource.description,attendees:guests,start:resource.start,end:resource.end,recurrence:resource.recurrence,visibility:resource.visibility,guestsCanModify:false,guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false};
    if(!event.hangoutLink&&!hasVideo&&status!=='pending')patch.conferenceData=resource.conferenceData;
    event=Calendar.Events.patch(patch,calendarId,event.id||eventId,{conferenceDataVersion:1,sendUpdates:'all'});
   }
   const videoEntry=(event&&event.conferenceData&&event.conferenceData.entryPoints||[]).find(entry=>entry.entryPointType==='video'&&/^https:\/\/meet\.google\.com\//i.test(String(entry.uri||'')));
   const url=event&&/^https:\/\/meet\.google\.com\//i.test(String(event.hangoutLink||''))?event.hangoutLink:videoEntry&&videoEntry.uri||'';
   if(legacyPrimaryEvent&&url)try{Calendar.Events.remove('primary',event&&event.id||eventId,{sendUpdates:'all'});}catch(error){if(!/not found|404|410/i.test(String(error&&error.message||error)))throw error;}
   const updated={...meeting,calendarEventId:event&&event.id||eventId,organizerCalendarId:legacyPrimaryEvent&&!url?'':calendarId,url,guestEmails,provisioningStatus:url?'ACTIVE':'PENDING_CONFERENCE',lastSyncedAt:new Date().toISOString(),provisioningError:url?'':'Google Meet conference generation is pending.'};
   updateMeeting_(updated);created.push(updated);if(url)synchronized++;
  }catch(error){
   updateMeeting_({...meeting,provisioningStatus:'RETRY_PENDING',provisioningError:meetingProvisioningError_(error),lastSyncedAt:new Date().toISOString()});
  }
 }
 invalidateRows_('meetings');
 return {state:synchronized===2?'ACTIVE':'RETRY_PENDING',meetings:created};
}
function retryOrganizationMeetings_(forceSync){
 try{return provisionOrganizationMeetings_(forceSync===true);}catch(error){console.error('Meeting provisioning retry unavailable: '+meetingProvisioningError_(error));return {state:'RETRY_PENDING',meetings:[]};}
}
function retryAllOrganizationMeetings_(){
 const lock=LockService.getScriptLock();lock.waitLock(30000);requestBook_=null;requestRows_={};notificationActor_=null;
 try{
  const organizations=activeOrganizations_(),results=[];
  for(const organization of organizations){
   try{results.push(withOrganizationContext_(organization,()=>{const result=provisionOrganizationMeetings_();return {organizationId:organization.id,state:result.state,meetingsProcessed:result.meetings.length};}));}
   catch(_){results.push({organizationId:organization.id,state:'RETRY_PENDING',meetings:[]});}
  }
  return {organizationsProcessed:results.length,results};
 }finally{requestBook_=null;requestRows_=null;notificationActor_=null;requestOrganization_=null;lock.releaseLock();}
}
function setupForCurrentOrganization_(provisioningAdmin,lockAlreadyHeld,deferProvisioningAdmin){
 const lock=LockService.getScriptLock();if(!lockAlreadyHeld)lock.waitLock(15000);
 try{
 const props=PropertiesService.getScriptProperties();if(!provisioningAdmin)require_(props.getProperty('ADMIN_EMAIL'),'Set ADMIN_EMAIL in Script Properties before setup.');const email=email_(provisioningAdmin?provisioningAdmin.email:props.getProperty('ADMIN_EMAIL'));const book=spreadsheet_();
 if(!provisioningAdmin&&(!book.getSheetByName('credentials')||!rows_('credentials').some(c=>c.email===email)))password_(props.getProperty('ADMIN_INITIAL_PASSWORD'));
  const createdTabs=[];
  Object.keys(SCHEMA).forEach(k=>{let sheet=book.getSheetByName(k);if(!sheet){sheet=book.insertSheet(k);sheet.appendRow(SCHEMA[k]);sheet.setFrozenRows(1);createdTabs.push(k);}else if(sheet.getLastRow()===0){sheet.getRange(1,1,1,SCHEMA[k].length).setValues([SCHEMA[k]]);sheet.setFrozenRows(1);createdTabs.push(k+' (headers)');}else if(provisioningAdmin){if(k==='meetings')ensureMeetingSchema_();const headers=sheet.getDataRange().getValues()[0]||[];require_(JSON.stringify(headers.slice(0,SCHEMA[k].length))===JSON.stringify(SCHEMA[k]),'Organization tab '+k+' has incompatible headers.');}});
 if(provisioningAdmin){
  const logo=provisioningAdmin&&provisioningAdmin.logoMime&&provisioningAdmin.logoBase64?`data:${provisioningAdmin.logoMime};base64,${provisioningAdmin.logoBase64}`:'';
  const brandingTheme=organizationTheme_({},new Date().toISOString(),'provisioning');
  saveSheetSetting_('organizationBranding',JSON.stringify({name:String(provisioningAdmin&&provisioningAdmin.companyName||'').trim(),logo,theme:brandingTheme}), 'provisioning');
  ensureMeetingConfigurations_();
  if(deferProvisioningAdmin){console.log('Setup complete. Tabs created: '+(createdTabs.join(', ')||'none (all required tabs already exist).'));return;}
  const profiles=rows_('employees').filter(row=>String(row.email).toLowerCase()===email),credentials=rows_('credentials').filter(row=>String(row.email).toLowerCase()===email);
  require_(profiles.length<=1&&credentials.length<=1,'Registration Admin account is duplicated.');
  let admin=profiles[0];if(!admin){admin={id:Utilities.getUuid(),name:provisioningAdmin.adminName,email,role:'Admin',department:'Management',designation:provisioningAdmin.adminDesignation,status:'Active',created:new Date().toISOString(),joiningDate:Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'),phone:provisioningAdmin.phone||'',photo:'',employeeCode:'',reportingManagerId:''};append_('employees',admin);}else require_(admin.role==='Admin'&&admin.status==='Active','Existing registration Admin profile is incompatible.');
  if(!credentials.length)append_('credentials',{id:Utilities.getUuid(),employeeId:admin.id,email,passwordHash:provisioningAdmin.passwordHash,failedAttempts:0,lockedUntil:'',created:new Date().toISOString(),lastLogin:''});else require_(credentials[0].employeeId===admin.id&&credentials[0].passwordHash===provisioningAdmin.passwordHash,'Existing registration Admin credential conflicts.');
  return;
 }
  ensureMeetingConfigurations_();
  const legacyPolicy=props.getProperty('LEAVE_POLICY');if(legacyPolicy&&!rows_('settings').some(row=>row.id==='leavePolicy')){JSON.parse(legacyPolicy);saveSheetSetting_('leavePolicy',legacyPolicy,'setup');}
 const employees=rows_('employees');const credentials=rows_('credentials');
 const matches=credentials.filter(c=>String(c.email).trim().toLowerCase()===email);
 require_(matches.length<=1,'Multiple Admin credentials found. Resolve duplicate rows before setup.');
 const credential=matches[0];
 const profiles=employees.filter(e=>String(e.email).trim().toLowerCase()===email);
 require_(profiles.length<=1,'Multiple Admin profiles found. Resolve duplicate rows before setup.');
 let admin=profiles[0];
 // Only owner-run setup repairs this link; login must never grant roles or recreate profiles.
 if(credential){
 require_(typeof credential.employeeId==='string'&&credential.employeeId.trim().length>0,'Admin credential has no employeeId. Restore it from backup.');
 const linked=employees.find(e=>e.id===credential.employeeId);
 require_(!linked||(admin&&linked.id===admin.id),'Admin credential points to another employee. Restore the correct link from backup.');
 require_(!credentials.some(c=>c!==credential&&c.employeeId===(admin?admin.id:credential.employeeId)),'Another credential uses the Admin profile. Resolve the conflict before setup.');
 }
 if(admin)require_(admin.role==='Admin'&&admin.status==='Active','ADMIN_EMAIL must belong to an active Admin.');
 if(!admin){admin={id:credential?credential.employeeId:Utilities.getUuid(),name:'Workspace Admin',email,role:'Admin',department:'Management',designation:'Administrator',status:'Active',created:new Date().toISOString()};append_('employees',admin);}
 if(credential){
 if(credential.employeeId!==admin.id||credential.email!==email){credential.employeeId=admin.id;credential.email=email;update_('credentials',credential);}
 }else{
 const password=props.getProperty('ADMIN_INITIAL_PASSWORD');password_(password);append_('credentials',{id:Utilities.getUuid(),employeeId:admin.id,email,passwordHash:hashPassword_(password),failedAttempts:0,lockedUntil:'',created:new Date().toISOString(),lastLogin:''});props.deleteProperty('ADMIN_INITIAL_PASSWORD');
 }
 console.log('Setup complete. Tabs created: '+(createdTabs.join(', ')||'none (all required tabs already exist).'));
 }finally{if(!lockAlreadyHeld)lock.releaseLock();}
}
function doGet(e){
 const params=e&&e.parameter||{},page=typeof params.page==='string'&&params.page==='accept-invitation'?'accept-invitation':'',token=typeof params.token==='string'&&params.token.length<=200?params.token:'';
 let loginUrl='';try{loginUrl=ScriptApp.getService().getUrl()||'';}catch(_){ }
 const bootstrap=HtmlService.createTemplateFromFile('InvitationBootstrap');
 bootstrap.invitationBootstrap=JSON.stringify({page,token,loginUrl}).replace(/[<>&\u2028\u2029]/g,char=>({'<':'\\u003c','>':'\\u003e','&':'\\u0026','\u2028':'\\u2028','\u2029':'\\u2029'}[char]));
 const html=HtmlService.createHtmlOutputFromFile('Index').getContent(),bootstrapHtml=bootstrap.evaluate().getContent(),marker='</body>',position=html.lastIndexOf(marker);
 const output=position<0?html+bootstrapHtml:html.slice(0,position)+bootstrapHtml+html.slice(position);
 return HtmlService.createHtmlOutput(output).setTitle('TeamPulse').addMetaTag('referrer','no-referrer');
}
function rowsUncached_(k){const sheet=spreadsheet_().getSheetByName(k);if(!sheet)throw Error("Organization spreadsheet is missing required tab '"+k+"'. Run setup() for this organization.");if(k==='tasks')return readTasks_(sheet);if(k==='leaves')return readLeaves_(sheet);const data=sheet.getDataRange().getValues();if(k==='employees'){const headers=data[0]||[];require_(JSON.stringify(headers.slice(0,8))===JSON.stringify(SCHEMA.employees.slice(0,8)),'Unexpected columns in employees');for(let i=8;i<SCHEMA.employees.length;i++){if(headers[i]===undefined||headers[i]===''){sheet.getRange(1,i+1,1,1).setValues([[SCHEMA.employees[i]]]);headers[i]=SCHEMA.employees[i];}}data[0]=headers;}if(JSON.stringify((data[0]||[]).slice(0,SCHEMA[k].length))!==JSON.stringify(SCHEMA[k]))throw Error('Unexpected columns in '+k);return data.slice(1).filter(r=>r[0]).map(r=>Object.fromEntries(SCHEMA[k].map((h,i)=>[h,sheetValue_(h,r[i])])))}
function cell_(v){return typeof v==='string'&&/^[=+\-@]/.test(v)?"'"+v:v}
function appendRaw_(k,r){invalidateRows_(k);if(k==='tasks')return writeTaskRow_(r,false);if(k==='leaves')return writeLeaveRow_(r,false);const s=spreadsheet_().getSheetByName(k),row=s.getLastRow()+1;if(k==='employees')s.getRange(row,SCHEMA.employees.length,1,1).setNumberFormat('@');s.getRange(row,1,1,SCHEMA[k].length).setValues([SCHEMA[k].map(h=>cell_(r[h]??''))]);}
function updateRaw_(k,r){invalidateRows_(k);if(k==='tasks')return writeTaskRow_(r,true);if(k==='leaves')return writeLeaveRow_(r,true);const s=spreadsheet_().getSheetByName(k);const ids=s.getRange(1,1,s.getLastRow(),1).getValues();const i=ids.findIndex(row=>row[0]===r.id);if(i<1)throw Error('Record not found.');if(k==='employees')s.getRange(i+1,SCHEMA.employees.length,1,1).setNumberFormat('@');s.getRange(i+1,1,1,SCHEMA[k].length).setValues([SCHEMA[k].map(h=>cell_(r[h]??''))]);}
function require_(condition,message){if(!condition)throw Error(message||'Permission denied.')}
function currentUser_(token){
 if(typeof token!=='string'||token.length<40||token.length>200)throw authError_();
 const now=Date.now();const session=rows_('sessions').find(x=>x.tokenHash===digest_(token)&&!x.revoked&&Date.parse(x.expires)>now&&Number.isFinite(Date.parse(x.created))&&Date.parse(x.created)+SESSION_MAX_AGE_MS>now);
 if(!session)throw authError_();
 const u=rows_('employees').find(e=>e.id===session.employeeId&&e.status==='Active');if(!u)throw authError_();return u;
}
function touchSession_(token){
 if(typeof token!=='string'||token.length<40||token.length>200)throw authError_();
 const now=Date.now(),session=rows_('sessions').find(x=>x.tokenHash===digest_(token)&&!x.revoked&&Date.parse(x.expires)>now&&Number.isFinite(Date.parse(x.created))&&Date.parse(x.created)+SESSION_MAX_AGE_MS>now);
 if(!session)throw authError_();
 session.expires=new Date(Math.min(now+SESSION_IDLE_TIMEOUT_MS,Date.parse(session.created)+SESSION_MAX_AGE_MS)).toISOString();update_('sessions',session);refreshTenantSession_(session.tokenHash,session.expires);
}

// Public team summary: never exposes sessions, contact details, locations or raw punches.
function teamPresence_(employees,attendance){
 const now=Date.now(),day=Utilities.formatDate(new Date(now),'Asia/Kolkata','yyyy-MM-dd');

 return employees.filter(e=>e.status!=='Deleted').map(e=>{
  const working=e.status==='Active'&&attendance.some(a=>String(a.employeeId)===String(e.id)&&a.date===day&&Number.isFinite(Date.parse(a.checkIn))&&Date.parse(a.checkIn)<=now&&!a.checkOut);
  return {id:e.id,name:e.name,photo:e.photo||'',role:e.role,department:e.department,designation:e.designation,status:e.status,working,workedMinutes:shiftMinutes(attendance,e.id,day,now),day};
 });
}

function teamDepartmentKey_(value){const aliases={"ai ml developer":"ai ml developer","ai ml":"ai ml developer","al ml":"ai ml developer","al ml developer":"ai ml developer","ai ml engineer":"ai ml developer","ai developer":"ai ml developer","ml developer":"ai ml developer","machine learning":"ai ml developer","machine learning engineer":"ai ml developer","artificial intelligence":"ai ml developer","artificial intelligence and machine learning":"ai ml developer","software developer":"software developer","software development":"software developer","software engineer":"software developer","software engineering":"software developer","software":"software developer","hr":"hr","human resources":"hr","human resource":"hr","human resource management":"hr","hr department":"hr","hr executive":"hr","hr manager":"hr","hr recruiter":"hr","recruiter":"hr","web development":"web development","web developer":"web development","frontend developer":"web development","front end developer":"web development","backend developer":"web development","back end developer":"web development","full stack developer":"web development","fullstack developer":"web development","mobile app development":"mobile app development","mobile developer":"mobile app development","mobile app developer":"mobile app development","android developer":"mobile app development","ios developer":"mobile app development","flutter developer":"mobile app development","react native developer":"mobile app development","data science":"data science","data scientist":"data science","data analyst":"data science","data analytics":"data science","data engineer":"data science","quality assurance testing":"quality assurance testing","qa":"quality assurance testing","quality assurance":"quality assurance testing","testing":"quality assurance testing","qa engineer":"quality assurance testing","software tester":"quality assurance testing","test engineer":"quality assurance testing","qa tester":"quality assurance testing","devops cloud":"devops cloud","devops":"devops cloud","cloud":"devops cloud","devops engineer":"devops cloud","cloud engineer":"devops cloud","cloud computing":"devops cloud","ui ux design":"ui ux design","ui ux":"ui ux design","ui ux designer":"ui ux design","ui designer":"ui ux design","ux designer":"ui ux design","ui ux developer":"ui ux design","product designer":"ui ux design","it support":"it support","technical support":"it support","it support engineer":"it support","technical support engineer":"it support","help desk":"it support","sales and marketing":"sales and marketing","sales":"sales and marketing","marketing":"sales and marketing","digital marketing":"sales and marketing","sales executive":"sales and marketing","marketing executive":"sales and marketing","business development":"sales and marketing","finance and accounts":"finance and accounts","finance":"finance and accounts","accounts":"finance and accounts","accounting":"finance and accounts","accountant":"finance and accounts","finance and accounting":"finance and accounts","operations":"operations","operation":"operations","operations executive":"operations","operations manager":"operations","management":"management","manager":"management","administrator":"management","administration":"management","others":"others","other":"others","other department":"others"};const key=String(value||'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();return aliases[key]||key;}
function directoryPeople_(employees,u){if(['Admin','HR'].includes(u.role))return employees;const department=teamDepartmentKey_(u.department);return employees.filter(e=>String(e.id)===String(u.id)||department&&teamDepartmentKey_(e.department)===department);}
function employeeDirectory_(employees){return employees.filter(e=>e.status!=='Deleted').map(e=>({id:e.id,name:e.name,photo:e.photo||'',role:e.role,department:e.department,designation:e.designation,status:e.status}));}
function state_(u){requestRows_={};const db={};Object.keys(SCHEMA).filter(k=>!['audit','credentials','sessions','accessEvents','messages','settings','dailyReports','reportHistory','reportComments','notificationEvents','notifications','passwordResets','invitations'].includes(k)).forEach(k=>db[k]=rows_(k));const directoryPeople=directoryPeople_(db.employees,u);db.employeeDirectory=employeeDirectory_(directoryPeople);db.workReportReminder=workReportReminder_(u);db.leavePolicy=leavePolicy_();db.officeAttendance=officeAttendanceSettings_();db.leaveRequestMembers=['Team Leader','Admin'].includes(u.role)?groupLeaveMembers_(u).map(e=>({id:e.id,name:e.name})):[];db.teamPresence=teamPresence_(directoryPeople,db.attendance);const creators=new Map(rows_('audit').filter(event=>event.action==='create').map(event=>[event.target,event.actor]));db.announcements=db.announcements.map(announcement=>{const creatorId=creators.get(announcement.id);const creator=db.employees.find(employee=>employee.id===creatorId);return {...announcement,createdBy:creatorId||'',createdByName:creator?creator.name:''};});const admin=['Admin','HR'].includes(u.role);db.taskAssignees=admin||u.role==='Team Leader'?db.employees.filter(employee=>employee.status==='Active').map(employee=>({id:employee.id,name:employee.name})):[];if(!admin){if(u.role==='Team Leader'){db.projects=db.projects.filter(p=>p.owner===u.id);db.tasks=db.tasks.filter(t=>db.projects.some(p=>p.id===t.projectId)||!t.projectId&&(t.managerId===u.id||t.assignee===u.id));const people=new Set([u.id,...db.tasks.map(t=>t.assignee)]);db.employees=db.employees.filter(e=>people.has(e.id));db.attendance=redactAttendanceReasons_(db.attendance.filter(a=>people.has(a.employeeId)),u);db.worklogs=db.worklogs.filter(w=>people.has(w.employeeId))}else{db.tasks=db.tasks.filter(t=>t.assignee===u.id);db.projects=db.projects.filter(p=>db.tasks.some(t=>t.projectId===p.id));db.employees=db.employees.filter(e=>e.id===u.id);db.attendance=redactAttendanceReasons_(db.attendance.filter(a=>a.employeeId===u.id),u);db.worklogs=db.worklogs.filter(w=>w.employeeId===u.id)}db.leaves=db.leaves.filter(l=>l.employeeId===u.id||l.approverId===u.id||l.submittedBy===u.id)}if(!admin)db.employees=db.employees.map(employee=>employee.id===u.id?employee:(()=>{const copy={...employee};delete copy.dateOfBirth;return copy;})());return db}
function reportLeaveStatus_(status){const value=String(status||'').trim();return ['Approved','Pending','Rejected'].find(known=>known.toLowerCase()===value.toLowerCase())||value;}
function leaveReport_(u){
 const employees=rows_('employees'),policy=leavePolicy_();let permitted;
 if(['Admin','HR'].includes(u.role))permitted=new Set(employees.map(employee=>String(employee.id)));
 else if(u.role==='Team Leader'){
  const projects=rows_('projects').filter(project=>project.owner===u.id);
  const tasks=rows_('tasks').filter(task=>projects.some(project=>project.id===task.projectId)||!task.projectId&&(task.managerId===u.id||task.assignee===u.id));
  permitted=new Set([u.id,...tasks.map(task=>task.assignee)].filter(Boolean).map(String));
 }else if(u.role==='Employee')permitted=new Set([String(u.id)]);
 else throw Error('You are not allowed to view leave reports.');
 const byId=new Map(employees.map(employee=>[String(employee.id),employee]));
 const records=rows_('leaves').filter(leave=>permitted.has(String(leave.employeeId))).map(leave=>({...leave,status:reportLeaveStatus_(leave.status),employeeName:byId.get(String(leave.employeeId))?.name||'Unknown employee'}));
 const reportEmployees=employees.filter(employee=>employee.status!=='Deleted'&&permitted.has(String(employee.id))).map(employee=>({id:String(employee.id),name:employee.name||'Unknown employee'}));
 return {records,employees:reportEmployees,leavePolicy:policy};
}
function validate_(k,r,u,excludeId){const required={employees:['name','email','role','department','designation'],projects:['name','department','owner','due','status','description'],tasks:['title','description','assignee','priority','status'],worklogs:['date','summary','hours'],leaves:['type','start','end','reason'],announcements:['title','message']};if(k==='tasks'){r.projectId=r.projectId||'';r.due=r.due||'';r.status=r.status==='Done'?'Completed':r.status||'To do';r.attachments=r.attachments||'[]';}required[k].forEach(f=>require_(String(r[f]??'').trim(),'Missing '+f));Object.entries(r).forEach(([key,value])=>require_(typeof value==='string'&&value.length<=(k==='tasks'&&key==='attachments'?22000:k==='tasks'&&key==='description'?4000:1000),'Invalid field value.'));['date','due','start','end','joiningDate','dateOfBirth'].filter(f=>r[f]).forEach(f=>require_(/^\d{4}-\d{2}-\d{2}$/.test(r[f])&&!isNaN(Date.parse(r[f]))&&new Date(r[f]).toISOString().slice(0,10)===r[f],'Invalid date.'));if(k==='employees'){require_(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email),'Invalid email.');r.email=r.email.toLowerCase();require_(['Admin','HR','Team Leader','Employee'].includes(r.role),'Invalid role.');require_(!rows_('employees').some(e=>e.email.toLowerCase()===r.email),'Email already exists.');require_(u.role==='Admin'||!['Admin','HR'].includes(r.role),'Only Admin can create privileged accounts.');r.status='Active'}if(k==='projects'){require_(rows_('employees').some(e=>e.id===r.owner&&['Admin','Team Leader'].includes(e.role)),'Invalid project owner.');require_(['Planning','In progress','Completed'].includes(r.status),'Invalid project status.');require_(u.role!=='Team Leader'||r.owner===u.id,'You can only create your own projects.')}if(k==='tasks'){if(r.projectId){const project=rows_('projects').find(project=>project.id===r.projectId);require_(project,'Project not found.');require_(['Admin','HR'].includes(u.role)||project.owner===u.id,'You can only use your own projects.');}require_(rows_('employees').some(employee=>employee.id===r.assignee&&employee.status==='Active'),'Invalid assignee.');require_(['Low','Medium','High','Urgent'].includes(r.priority)&&['To do','In progress','Blocked','In review','Completed'].includes(r.status),'Invalid task values.');r.attachments=validateTaskLinks_(r.attachments);}if(k==='worklogs'){require_(Number(r.hours)>0&&Number(r.hours)<=24,'Hours must be between 0 and 24.');require_(r.date<=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'),'Work logs cannot be in the future.');r.employeeId=u.id}if(k==='leaves')validateLeave_(r,u,excludeId);}
// Risk: ScriptLock is project-wide, so API actions that acquire it serialize requests across every organization.
function resolvePublicTokenOrganization_(req) {
 const token=String(req.payload&&(req.payload.token||req.payload.resetAuthorization)||'');require_(token.length>=40&&token.length<=200,'Invalid invitation.');
 const wanted=digest_(token),organizations=activeOrganizations_(),matches=[];
 organizations.forEach(organization=>withOrganizationContext_(organization,()=>{
  if(req.action==='getInvitation'||req.action==='acceptInvitation'){
   if(rows_('invitations').some(row=>row.status==='Invited'&&row.tokenHash===wanted))matches.push(organization.id);
  } else {
   const secret=resetConfig_(),hash=recoveryHash_('reset authorization',token,secret);
   if(rows_('passwordResets').some(row=>row.resetAuthHash===hash&&!row.resetAuthUsedAt&&Date.parse(row.resetAuthExpires)>Date.now()))matches.push(organization.id);
  }
 }));
 if(matches.length!==1){if(req.action==='getInvitation'||req.action==='acceptInvitation')throw invitationError_();throw resetOtpError_();}return activeOrganizationById_(matches[0]);
}
function resolveOrganizationForRequest_(req) {
 const emailActions=['checkAccount','organizationLoginBrand','register','login','requestPasswordReset','verifyPasswordReset'];
 if(emailActions.includes(req.action)){
  const organization=organizationForEmail_(req.payload&&req.payload.email);
  if(organization||!['checkAccount','organizationLoginBrand','register'].includes(req.action))return organization;
  const active=activeOrganizations_();require_(active.length===1,'Organization context is missing.');return active[0];
 }
 if(['getInvitation','acceptInvitation','resetPassword'].includes(req.action))return resolvePublicTokenOrganization_(req);
 return organizationForSession_(req.token);
}
function unknownPasswordResetRequest_(payload){
 const started=Date.now(),message=resetRequestMessage_;
 try{require_(payload&&typeof payload==='object'&&!Array.isArray(payload)&&Object.keys(payload).every(key=>key==='email'),'Invalid reset request.');const email=email_(payload.email),now=Date.now();resetConfig_();resetBucket_('RESET_REQUEST_GLOBAL',20,900000,now);resetBucket_('RESET_EMAIL_'+digest_(email),5,3600000,now);return {ok:true,data:{message}};}
 catch(error){return {ok:false,code:error.code,error:error.message||'Unable to complete request.',details:error.details||null};}
 finally{const remaining=2500-(Date.now()-started);if(remaining>0)Utilities.sleep(remaining);}
}
function unknownLogin_(payload){
 const email=email_(payload&&payload.email);limitAuth_('login',email);require_(payload&&typeof payload.password==='string'&&payload.password.length>0&&!bcrypt.truncates(payload.password),'Enter your password.');
 const started=Date.now();bcrypt.compareSync(payload.password,'$2b$12$LQv3c1yqBWVHxkd0LHAkCOYHVEfFQRH7V6M4K8E9Q0fR4/46.dJLS');timingMetric_('login.bcryptCheck',started);throw Error('Email or password is incorrect.');
}
const PUBLIC_ORGANIZATION_ACTIONS_=['registerOrganization','verifyOrganizationOtp','resendOrganizationOtp'];
const PLATFORM_ACTIONS_=['platformLogin','platformSession','platformLogout','listOrganizations','getOrganization','approveOrganization','rejectOrganization','suspendOrganization','activateOrganization','updateOrganizationPlan','listPlatformAudit'];
const PLATFORM_READ_ACTIONS_=['platformLogin','platformSession','listOrganizations','getOrganization','listPlatformAudit'];
const API_READ_ACTIONS_=new Set(['checkAccount','organizationLoginBrand','login','bootstrap','sessionActivity','attendanceSnapshot','accessHistory','leaveReport','reportSnapshot','dailyReportHistory','policySnapshot']);
const SUPPORTED_ACTIONS_=new Set(['acceptInvitation','accessHistory','acknowledgePolicy','archivePolicy','assignDepartments','attendance','attendanceSnapshot','bootstrap','cancelInvitation','changePassword','checkAccount','commentDailyReport','create','createAttendance','createGroupLeave','dailyReportHistory','deleteAnnouncement','deleteEmployee','deleteEmployeeAccount','deleteInvitation','deleteLeave','deleteMeeting','deleteProject','deleteRecord','editLeave','employeeAccess','employeeDeletionPreview','getInvitation','inviteEmployee','leaveDecision','leaveReport','listInvitations','listMeetings','login','logout','messageSnapshot','notificationDismiss','notificationOpen','notificationRead','notificationSnapshot','organizationLoginBrand','policySnapshot','publishPolicy','rebuildReportSheet','register','registerOrganization','reportSnapshot','requestPasswordReset','resendInvitation','resendOrganizationOtp','resetPassword','saveDailyReport','saveLeavePolicy','saveOfficeAttendanceSettings','saveMeeting','saveOrganizationBranding','savePolicy','sendBirthdayWish','sendMessage','sessionActivity','setInitialPassword','taskStatus','updateProfile','updateRecord','updateWorkDetails','verifyOrganizationOtp','verifyPasswordReset',...PLATFORM_ACTIONS_]);
function unknownActionError_(){const error=new Error('The configured Apps Script backend does not recognise this action. Check the backend URL and deployment version.');error.code='UNKNOWN_ACTION';return error;}
function api(req){
 const requestStarted=Date.now(),metric=requestTimingName_(req);requestBook_=null;requestRows_={};notificationActor_=null;requestOrganization_=null;requestProvisioning_=false;apiRequestLock_=null;let lock=null;
 try{
  require_(req&&typeof req.action==='string','Invalid request.');
  require_(Utilities.newBlob(JSON.stringify(req)).getBytes().length<=32768,'Request exceeds 32 KB. Remove the logo and continue without it.');
   if(!SUPPORTED_ACTIONS_.has(req.action))throw unknownActionError_();
  const payload=req.payload||{};
  if(PUBLIC_ORGANIZATION_ACTIONS_.includes(req.action)||PLATFORM_ACTIONS_.includes(req.action)){
   if(!PLATFORM_READ_ACTIONS_.includes(req.action)){lock=LockService.getScriptLock();try{lock.waitLock(30000);apiRequestLock_=lock;}catch(lockError){if(req.action==='registerOrganization'||req.action==='resendOrganizationOtp')throw registrationError_(lockError,'LOCK_TIMEOUT');if(req.action==='approveOrganization')throw provisioningError_(lockError,'LOCK_TIMEOUT');throw lockError;}}
   if(req.action==='registerOrganization')return {ok:true,data:registerOrganization_(payload)};
   if(req.action==='verifyOrganizationOtp')return {ok:true,data:verifyOrganizationOtp_(payload)};
   if(req.action==='resendOrganizationOtp')return {ok:true,data:resendOrganizationOtp_(payload)};
   return {ok:true,data:platformAction_(req.action,payload,req.platformToken)};
  }
  const lookupStarted=Date.now(),organization=resolveOrganizationForRequest_(req);if(req.action==='login')timingMetric_('login.masterLookup',lookupStarted);if(req.action==='sessionActivity'||req.action==='bootstrap')timingMetric_('session.organizationLookup',lookupStarted);
  if(!organization&&req.action==='requestPasswordReset')return unknownPasswordResetRequest_(payload);
  if(!organization&&req.action==='verifyPasswordReset')throw resetOtpError_();
  if(!organization&&req.action==='login')unknownLogin_(payload);
  require_(organization,'Organization context is missing.');
  return withOrganizationContext_(organization,()=>apiScoped_(req));
 }catch(error){if(req&&['registerOrganization','resendOrganizationOtp'].includes(req.action)){const failure=registrationError_(error,'UNKNOWN');logRegistrationFailure_(failure.code,failure);return {ok:false,code:failure.code,error:failure.message};}if(req&&req.action==='approveOrganization'){if(error&&error.code==='UNAUTHENTICATED')return {ok:false,code:error.code,error:error.message};const failure=provisioningError_(error,'UNKNOWN');logProvisioningFailure_(failure.code,failure);return {ok:false,code:failure.code,error:failure.message};}if(req&&['listInvitations','inviteEmployee','resendInvitation','cancelInvitation','deleteInvitation','getInvitation','acceptInvitation'].includes(req.action)){const failure=invitationFailure_(error);logInvitationFailure_(failure);return {ok:false,code:failure.code,error:failure.message};}console.error('TeamPulse API request failed.');return {ok:false,code:error.code,error:error.message||'Unable to complete request.',details:error.details||null};}
 finally{if(metric)timingMetric_(metric,requestStarted);requestBook_=null;requestRows_=null;notificationActor_=null;requestOrganization_=null;requestProvisioning_=false;if(apiRequestLock_&&apiRequestLock_.hasLock())apiRequestLock_.releaseLock();apiRequestLock_=null;}
}
// API actions acquire a project-wide ScriptLock; requests across all organizations are serialized.
function invitationApiResult_(callback){try{return {ok:true,data:callback()};}catch(error){const failure=invitationFailure_(error);logInvitationFailure_(failure);return {ok:false,code:failure.code,error:failure.message};}}
function apiScoped_(req){requestBook_=null;requestRows_={};notificationActor_=null;let lock=null;const actionStarted=Date.now();try{require_(req&&typeof req.action==='string','Invalid request.');const p=req.payload||{},readOnly=API_READ_ACTIONS_.has(req.action)||req.action==='messageSnapshot'&&!p.peerId;if(!readOnly){lock=LockService.getScriptLock();lock.waitLock(30000);apiRequestLock_=lock;}
 if(req.action==='checkAccount'){const email=email_(p.email);limitAuth_('checkAccount',email);return {ok:true,data:{continue:true}};}
 if(req.action==='organizationLoginBrand'){const email=email_(p.email);limitAuth_('checkAccount',email);return {ok:true,data:{branding:organizationForEmail_(email)?tenantBranding_():null}};}
 if(req.action==='requestPasswordReset')return {ok:true,data:requestPasswordReset_(p)};
 if(req.action==='verifyPasswordReset')return {ok:true,data:verifyPasswordReset_(p)};
 if(req.action==='resetPassword')return {ok:true,data:resetPassword_(p)};
 if(req.action==='getInvitation')return invitationApiResult_(()=>getInvitation_(p));
 if(req.action==='acceptInvitation')return invitationApiResult_(()=>{const result=acceptInvitation_(p);try{retryOrganizationMeetings_();}catch(_){ }return result;});
 if(['register','login'].includes(req.action))return {ok:true,data:authentication_(req.action,p)};
 if(req.action==='sessionActivity'){touchSession_(req.token);return {ok:true,data:{}};}
 if(['listInvitations','inviteEmployee','resendInvitation','cancelInvitation','deleteInvitation'].includes(req.action))return invitationApiResult_(()=>{const invitationUser=currentUser_(req.token);notificationActor_=invitationUser.id;if(req.action==='listInvitations')return listInvitations_(invitationUser);if(req.action==='inviteEmployee')return inviteEmployee_(invitationUser,p);if(req.action==='resendInvitation')return resendInvitation_(invitationUser,p);if(req.action==='cancelInvitation')return cancelInvitation_(invitationUser,p);return deleteInvitation_(invitationUser,p);});
 const u=currentUser_(req.token);notificationActor_=u.id;
 if(['policySnapshot','savePolicy','publishPolicy','archivePolicy','acknowledgePolicy'].includes(req.action))return {ok:true,data:policiesAction_(u,req.action,p)};
 if(['listMeetings','saveMeeting','deleteMeeting'].includes(req.action))return {ok:true,data:meetingsAction_(u,req.action,p)};
 if(req.action==='saveOrganizationBranding')return {ok:true,data:saveOrganizationBranding_(u,p)};
 if(req.action==='saveOfficeAttendanceSettings')return {ok:true,data:saveOfficeAttendanceSettings_(u,p)};
 if(['notificationSnapshot','notificationRead','notificationDismiss','notificationOpen'].includes(req.action))return {ok:true,data:notificationsAction_(u,req.action,p)};
 if(['reportSnapshot','saveDailyReport','commentDailyReport','dailyReportHistory','rebuildReportSheet'].includes(req.action))return {ok:true,data:dailyReportsAction_(u,req.action,p)};
 if(req.action==='leaveReport')return {ok:true,data:leaveReport_(u)};
 if(req.action==='logout'){rows_('sessions').filter(x=>x.tokenHash===digest_(req.token)).forEach(x=>{x.revoked=new Date().toISOString();update_('sessions',x);expireTenantSession_(x.tokenHash);});audit_(u.id,'logout',u.id);return {ok:true,data:{}};}
 if(req.action==='setInitialPassword'){setInitialPassword_(u,p);return {ok:true,data:{}};}
 if(req.action==='sendBirthdayWish')return {ok:true,data:sendBirthdayWish_(u,p)};
 if(['messageSnapshot','sendMessage'].includes(req.action))return {ok:true,data:messagesAction_(u,req.action,p)};
 if(req.action==='attendanceSnapshot')return {ok:true,data:attendanceSnapshot_(u)};
 if(req.action==='accessHistory'){return {ok:true,data:{events:(spreadsheet_().getSheetByName('accessEvents')?rows_('accessEvents'):[]).filter(e=>['punchIn','punchOut'].includes(e.action)&&(['Admin','HR'].includes(u.role)||e.employeeId===u.id)).slice(-200).reverse()}};}
 if(req.action==='updateProfile'){
 require_(Object.keys(p).every(k=>['name','phone','photo'].includes(k)),'Only personal details can be edited here.');
 require_(typeof p.name==='string'&&p.name.trim().length>0&&p.name.trim().length<=100,'Enter a name between 1 and 100 characters.');
 const profile=rows_('employees').find(e=>e.id===u.id);require_(profile,'Account not found.');
 if(p.phone!==undefined){require_(typeof p.phone==='string'&&(!p.phone||/^[+0-9 ()-]{7,25}$/.test(p.phone)),'Enter a valid phone number.');profile.phone=p.phone;}
 if(p.photo!==undefined){require_(typeof p.photo==='string'&&p.photo.length<=45000&&(!p.photo||/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.photo)),'Choose a valid profile photo.');profile.photo=p.photo;}
 if(p.dateOfBirth!==undefined){require_(typeof p.dateOfBirth==='string'&&(!p.dateOfBirth||/^\d{4}-\d{2}-\d{2}$/.test(p.dateOfBirth)&&!isNaN(Date.parse(p.dateOfBirth))&&new Date(p.dateOfBirth+'T00:00:00Z').toISOString().slice(0,10)===p.dateOfBirth),'Enter a valid date of birth.');if(p.dateOfBirth){const today=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd');require_(p.dateOfBirth<=today,'Date of birth cannot be in the future.');profile.dateOfBirth=p.dateOfBirth;}}
 profile.name=p.name.trim();update_('employees',profile);audit_(u.id,'updateProfile',u.id);return {ok:true,data:{user:publicUser_(profile),db:state_(profile)}};
 }
 if(req.action==='updateWorkDetails'){
 require_(['Admin','HR'].includes(u.role),'Only Admin and HR can update work details.');const employee=rows_('employees').find(e=>e.id===p.id&&e.status!=='Deleted');require_(employee,'Employee not found.');require_(u.role==='Admin'||employee.id===u.id||!['Admin','HR'].includes(employee.role),'Only Admin can update another privileged account.');
 require_(p.record&&Object.keys(p.record).every(k=>['employeeCode','email','designation','department','reportingManagerId','joiningDate','dateOfBirth'].includes(k)),'Invalid work details.');
 const record=p.record;for(const key of ['employeeCode','email','designation','department','reportingManagerId','joiningDate'])require_(typeof record[key]==='string'&&record[key].length<=254,'Invalid '+key+'.');
 record.email=email_(record.email);require_(!rows_('employees').some(e=>e.id!==employee.id&&e.email.toLowerCase()===record.email),'Email already exists.');require_(!record.employeeCode||!rows_('employees').some(e=>e.id!==employee.id&&e.employeeCode===record.employeeCode),'Employee ID already exists.');
 require_(!record.joiningDate||/^\d{4}-\d{2}-\d{2}$/.test(record.joiningDate)&&!isNaN(Date.parse(record.joiningDate))&&new Date(record.joiningDate).toISOString().slice(0,10)===record.joiningDate,'Enter a valid joining date.');
 require_(record.dateOfBirth===undefined||!record.dateOfBirth||/^\d{4}-\d{2}-\d{2}$/.test(record.dateOfBirth)&&!isNaN(Date.parse(record.dateOfBirth))&&new Date(record.dateOfBirth+'T00:00:00Z').toISOString().slice(0,10)===record.dateOfBirth&&record.dateOfBirth<=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'),'Enter a valid date of birth.');
 require_(!record.reportingManagerId||rows_('employees').some(e=>e.id===record.reportingManagerId&&e.id!==employee.id&&e.status==='Active'),'Choose an active reporting manager.');require_(record.designation.trim()&&record.department.trim(),'Designation and department are required.');
 const credentials=rows_('credentials');require_(!credentials.some(c=>c.employeeId!==employee.id&&c.email===record.email),'Email already has credentials.');credentials.filter(c=>c.employeeId===employee.id).forEach(c=>update_('credentials',{...c,email:record.email}));update_('employees',{...employee,...record});try{retryOrganizationMeetings_();}catch(_){ }audit_(u.id,'updateWorkDetails',employee.id);const fresh=rows_('employees').find(e=>e.id===u.id);return {ok:true,data:{user:publicUser_(fresh),db:state_(fresh)}};
 }
 if(req.action==='changePassword'){changePassword_(u,p);return {ok:true,data:{}};}
 if(req.action==='employeeDeletionPreview')return {ok:true,data:employeeDeletionPreview_(u,p)};
 if(req.action==='deleteEmployeeAccount'){const data=deleteEmployeeAccount_(u,p);try{retryOrganizationMeetings_();}catch(_){ }return {ok:true,data};}
 if(req.action==='createGroupLeave')return {ok:true,data:createGroupLeave_(u,p)};
 if(req.action==='saveLeavePolicy')return {ok:true,data:saveLeavePolicy_(u,p)};
 if(req.action==='assignDepartments')return {ok:true,data:assignDepartments_(u,p)};
 if(['updateRecord','deleteRecord','createAttendance'].includes(req.action))return {ok:true,data:mutateRecord_(u,req.action,p)};
 const admin=['Admin','HR'].includes(u.role);const lead=admin||u.role==='Team Leader';if(req.action==='bootstrap'){const firstScreenStarted=Date.now(),data={db:state_(u),user:u,branding:tenantBranding_(),attendanceLocationVersion:1};timingMetric_('firstScreen.dataLoad',firstScreenStarted);return {ok:true,data};}let target='';if(req.action==='employeeAccess'){
 require_(admin);const e=rows_('employees').find(x=>x.id===p.id);require_(e&&e.status!=='Deleted','Employee not found.');require_(e.id!==u.id,'Ask another administrator to change your own role or access.');
 require_(['Active','Pending','Inactive'].includes(p.status)&&['Admin','HR','Team Leader','Employee'].includes(p.role),'Invalid access settings.');
 require_(u.role==='Admin'||(!['Admin','HR'].includes(e.role)&&!['Admin','HR'].includes(p.role)),'Only Admin can change privileged access.');
 require_(e.role!=='Admin'||(p.role==='Admin'&&p.status==='Active')||rows_('employees').some(x=>x.id!==e.id&&x.role==='Admin'&&x.status==='Active'),'Keep at least one active Admin.');
 e.role=p.role;e.status=p.status; update_('employees',e);if(e.status!=='Active')revokeSessions_(e.id);target=e.id;try{retryOrganizationMeetings_();}catch(_){}
 }else if(req.action==='deleteEmployee'){require_(admin,'Only Admin and HR can delete employees.');const employee=rows_('employees').find(e=>e.id===p.id&&e.status!=='Deleted');require_(employee,'Employee not found.');require_(employee.id!==u.id,'You cannot delete your own account.');require_(u.role==='Admin'||!['Admin','HR'].includes(employee.role),'Only Admin can delete privileged accounts.');require_(employee.role!=='Admin'||rows_('employees').some(e=>e.id!==employee.id&&e.role==='Admin'&&e.status==='Active'),'Keep at least one active Admin.');revokeSessions_(employee.id);employee.status='Deleted';update_('employees',employee);try{retryOrganizationMeetings_();}catch(_){ }target=employee.id}else if(req.action==='deleteProject'){require_(admin,'Only Admin and HR can delete projects.');require_(typeof p.id==='string'&&p.id.length>0,'Project ID is required.');require_(rows_('projects').some(project=>project.id===p.id),'Project not found.');const linked=new Set(rows_('tasks').filter(task=>task.projectId===p.id).map(task=>task.id));const taskSheet=spreadsheet_().getSheetByName('tasks');const taskIds=taskSheet.getRange(1,1,taskSheet.getLastRow(),1).getValues();for(let index=taskIds.length-1;index>0;index--)if(linked.has(taskIds[index][0]))taskSheet.deleteRow(index+1);const sheet=spreadsheet_().getSheetByName('projects');const ids=sheet.getRange(1,1,sheet.getLastRow(),1).getValues();const index=ids.findIndex(row=>row[0]===p.id);require_(index>0,'Project not found.');sheet.deleteRow(index+1);target=p.id}else if(req.action==='deleteAnnouncement'){require_(admin,'Only Admin and HR can delete announcements.');require_(typeof p.id==='string'&&p.id.length>0,'Announcement ID is required.');require_(rows_('announcements').some(a=>a.id===p.id),'Announcement not found.');const sheet=spreadsheet_().getSheetByName('announcements');const ids=sheet.getRange(1,1,sheet.getLastRow(),1).getValues();const index=ids.findIndex(row=>row[0]===p.id);require_(index>0,'Announcement not found.');sheet.deleteRow(index+1);target=p.id}else if(req.action==='create'){const k=p.collection;require_(['employees','projects','tasks','worklogs','leaves','announcements'].includes(k),'Unknown collection.');require_(['employees','announcements'].includes(k)?admin:['projects','tasks'].includes(k)?lead:true);require_(p.record&&typeof p.record==='object','Invalid record.');const r={};SCHEMA[k].filter(f=>!['id','created','employeeId','reviewer','managerId','totalDays','approverId','rejectionReason','groupId','submittedBy'].includes(f)).forEach(f=>{if(p.record[f]!==undefined)r[f]=p.record[f]});validate_(k,r,u);r.id=Utilities.getUuid();r.created=new Date().toISOString();if(k==='tasks')r.managerId=u.id; if(k==='employees')ensureOrganizationUser_(r.email,requestOrganization_.id);append_(k,r);if(k==='employees')try{retryOrganizationMeetings_();}catch(_){ }if(k==='leaves')notifyLeaveAdmins_(u,r);target=r.id}else if(req.action==='taskStatus'){const t=rows_('tasks').find(t=>t.id===p.id);require_(t,'Task not found.');require_(t.assignee===u.id||canManageTask_(u,t));const status=p.status==='Done'?'Completed':p.status;require_(['To do','In progress','Blocked','In review','Completed'].includes(status),'Invalid status.');t.status=status;update_('tasks',t);target=t.id}else if(['editLeave','deleteLeave'].includes(req.action)){
 const leave=rows_('leaves').find(row=>row.id===p.id);require_(leave,'Leave request not found.');require_(leave.employeeId===u.id,'You can only change your own leave requests.');require_(leave.status==='Pending','Only pending leave requests can be edited or deleted.');
 if(req.action==='editLeave'){require_(p.record&&typeof p.record==='object','Invalid leave details.');require_(Object.keys(p.record).every(key=>['type','start','end','reason','duration','half'].includes(key)),'Only leave details can be edited.');const record={type:p.record.type,start:p.record.start,end:p.record.end,reason:p.record.reason,duration:p.record.duration||'Full day',half:p.record.half||''};validate_('leaves',record,u,leave.id);update_('leaves',{...leave,...record});}
 else{const sheet=spreadsheet_().getSheetByName('leaves');const ids=sheet.getRange(1,1,sheet.getLastRow(),1).getValues();const index=ids.findIndex(row=>row[0]===leave.id);require_(index>0,'Leave request not found.');sheet.deleteRow(index+1);}
 target=leave.id;
 }else if(req.action==='leaveDecision'){
 const l=rows_('leaves').find(l=>l.id===p.id);require_(l&&l.status==='Pending','Leave is missing or already reviewed.');require_(l.employeeId!==u.id&&l.submittedBy!==u.id,'You cannot review your own leave or a group request you submitted.');require_(admin||l.approverId===u.id,'Only Admin, HR or the designated approver can review this request.');require_(['Approved','Rejected'].includes(p.status),'Invalid decision.');
 require_(p.status!=='Rejected'||typeof p.rejectionReason==='string','A rejection reason is required.');const rejectionReason=p.status==='Rejected'?p.rejectionReason.trim():'';require_(p.status!=='Rejected'||rejectionReason.length>0&&rejectionReason.length<=1000,'A rejection reason between 1 and 1000 characters is required.');l.status=p.status;l.reviewer=u.id;l.rejectionReason=rejectionReason;update_('leaves',l);target=l.id}else if(req.action==='attendance'){if(p.requireLocation===true)require_(validLocation_(p.location),'A valid current location is required. Allow location and try again.');const closedAttendanceIds=[];const date=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd');const matches=rows_('attendance').filter(a=>String(a.employeeId)===String(u.id)&&a.date===date);let a=(p.kind==='out'&&p.attendanceId?matches.find(a=>String(a.id)===String(p.attendanceId)):null)||matches.find(a=>a.checkIn&&!a.checkOut)||matches[0];require_(['in','out'].includes(p.kind),'Invalid attendance action.');if(p.kind==='in'){require_(p.workMode===undefined||['Work from home','Work from office'].includes(p.workMode),'Choose a valid work mode.');require_(!matches.some(row=>row.checkIn&&!row.checkOut),'Punch out your open attendance before punching in again.');const office=officeAttendanceSettings_(),now=new Date(),officeTimeUsed=office.officeStartTime,cutoff=Number(officeTimeUsed.slice(0,2))*60+Number(officeTimeUsed.slice(3))+office.gracePeriodMinutes,clock=Utilities.formatDate(now,'Asia/Kolkata','HH:mm'),minute=Number(clock.slice(0,2))*60+Number(clock.slice(3)),lateMinutes=Math.max(0,minute-cutoff),lateReason=String(p.lateReason||'').trim();if(lateMinutes>0){if(lateReason.length<5||lateReason.length>200){const error=new Error('A late reason between 5 and 200 characters is required.');error.code='LATE_REASON_REQUIRED';error.details={lateMinutes};throw error;}}a={id:Utilities.getUuid(),employeeId:u.id,date,workMode:p.workMode||'',checkIn:now.toISOString(),checkOut:'',created:now.toISOString(),lateMinutes,lateReason:lateMinutes?lateReason:'',officeTimeUsed};append_('attendance',a)}else{require_(a&&a.checkIn&&!a.checkOut,'No open punch-in for your account today. Attendance shown for other employees cannot be punched out by you.');a.checkOut=new Date().toISOString();update_('attendance',a);closedAttendanceIds.push(a.id);matches.filter(other=>other.id!==a.id&&other.checkIn&&!other.checkOut).forEach(other=>{other.checkOut=a.checkOut;update_('attendance',other);closedAttendanceIds.push(other.id);})}const event=accessEvent_(u,p.kind==='in'?'punchIn':'punchOut',p.location,a.id);target=a.id;if(p.compact===true){audit_(u.id,'attendance',a.id);return {ok:true,data:{attendance:a,event,closedAttendanceIds}};}}else throw Error('Unknown action.');append_('audit',{id:Utilities.getUuid(),actor:u.id,action:req.action,target,created:new Date().toISOString()});return {ok:true,data:{db:state_(u)}}  }catch(e){console.error('TeamPulse API request failed.');return {ok:false,code:e.code,error:e.message||'Unable to complete request.',details:e.details||null}}finally{requestBook_=null;requestRows_=null;notificationActor_=null;if(apiRequestLock_&&apiRequestLock_.hasLock())apiRequestLock_.releaseLock();apiRequestLock_=null}}


function doPost(e){let r;try{const text=e&&e.postData&&e.postData.contents;require_(typeof text==='string'&&Utilities.newBlob(text).getBytes().length<=32768,'Invalid request.');r=api(JSON.parse(text));}catch{r={ok:false,error:'Invalid request.'};}return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);}

// Sheets auto-converts yyyy-MM-dd text into Date cells. Keep calendar dates separate from timestamps.
function sheetValue_(field,value){
 if(['date','due','start','end','joiningDate','dateOfBirth'].includes(field)&&typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&!isNaN(Date.parse(value)))return Utilities.formatDate(new Date(value),'Asia/Kolkata','yyyy-MM-dd');
 if(['daysOfWeek','departments'].includes(field))return meetingArray_(value);
 if(Object.prototype.toString.call(value)==='[object Date]'){
 if(['date','due','start','end','joiningDate','dateOfBirth'].includes(field)){const book=spreadsheet_();const zone=book.getSpreadsheetTimeZone?book.getSpreadsheetTimeZone():'Asia/Kolkata';return Utilities.formatDate(value,zone,'yyyy-MM-dd');}
 return value.toISOString();
 }
 return value;
}

function redactAttendanceReasons_(rows,u){return ['Admin','HR'].includes(u.role)?rows:rows.map(row=>String(row.employeeId)===String(u.id)?row:{...row,lateReason:''});}
function attendanceSnapshot_(u){
 const admin=['Admin','HR'].includes(u.role);const people=new Set([String(u.id)]);
 if(u.role==='Team Leader'){const projects=rows_('projects').filter(p=>p.owner===u.id);rows_('tasks').filter(t=>projects.some(p=>p.id===t.projectId)||!t.projectId&&t.managerId===u.id).forEach(t=>people.add(String(t.assignee)));}
 const allAttendance=rows_('attendance');const attendance=redactAttendanceReasons_(allAttendance.filter(a=>admin||people.has(String(a.employeeId))),u);
 const events=(spreadsheet_().getSheetByName('accessEvents')?rows_('accessEvents'):[]).filter(e=>['punchIn','punchOut'].includes(e.action)&&(admin||String(e.employeeId)===String(u.id))).reverse();
 const employees=directoryPeople_(rows_('employees'),u);return {attendance,events,employeeDirectory:employeeDirectory_(employees),teamPresence:teamPresence_(employees,allAttendance),syncedAt:new Date().toISOString()};
}
// Module edits are validated and written under api()'s script lock.
function deleteRowById_(collection,id){
 const sheet=spreadsheet_().getSheetByName(collection);const ids=sheet.getRange(1,1,sheet.getLastRow(),1).getValues();const index=ids.findIndex(row=>row[0]===id);require_(index>0,'Record not found.');sheet.deleteRow(index+1);invalidateRows_(collection);
}
function validateAttendanceCorrection_(record,id){
 require_(typeof record.employeeId==='string'&&rows_('employees').some(e=>e.id===record.employeeId&&e.status!=='Deleted'),'Employee not found.');
 require_(typeof record.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(record.date)&&!isNaN(Date.parse(record.date))&&new Date(record.date).toISOString().slice(0,10)===record.date,'Invalid attendance date.');
 for(const key of ['checkIn','checkOut'])require_(typeof record[key]==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(record[key])&&!isNaN(Date.parse(record[key])),'Enter valid punch in and punch out times.');
 const start=Date.parse(record.checkIn),end=Date.parse(record.checkOut);require_(end>start,'Punch out must be after punch in.');require_(start<=Date.now()&&end<=Date.now(),'Attendance times cannot be in the future.');
 require_(Utilities.formatDate(new Date(start),'Asia/Kolkata','yyyy-MM-dd')===record.date,'Attendance date must match the punch in date in IST.');
 require_(!rows_('attendance').some(row=>row.id!==id&&row.employeeId===record.employeeId&&Date.parse(row.checkIn)<end&&(!row.checkOut||Date.parse(row.checkOut)>start)),'Attendance overlaps an existing session.');
 record.checkIn=new Date(start).toISOString();record.checkOut=new Date(end).toISOString();
}
function mutateRecord_(u,action,p){
 const admin=['Admin','HR'].includes(u.role);const collection=action==='createAttendance'?'attendance':p.collection;
 const allowed={employees:['name','email','department','designation','dateOfBirth'],projects:['name','description','department','owner','due','status'],tasks:['title','description','projectId','assignee','priority','due','status','attachments'],worklogs:['date','summary','hours','blockers'],announcements:['title','message'],attendance:['employeeId','date','checkIn','checkOut']};
 require_(Object.prototype.hasOwnProperty.call(allowed,collection),'This module does not support this action.');
 const existing=action==='createAttendance'?null:rows_(collection).find(row=>row.id===p.id);require_(action==='createAttendance'||existing,'Record not found.');
 if(collection==='employees')require_(admin&&existing.status!=='Deleted'&&(u.role==='Admin'||existing.id===u.id||!['Admin','HR'].includes(existing.role)),'You cannot edit this employee.');
 if(collection==='projects')require_(admin||(u.role==='Team Leader'&&existing.owner===u.id),'You cannot edit this project.');
 if(collection==='tasks')require_(canManageTask_(u,existing),'Only the project owner, Admin or HR can manage task details.');
 if(collection==='worklogs')require_(admin||existing.employeeId===u.id,'You can only manage your own work logs.');
 if(collection==='announcements'||collection==='attendance')require_(admin,'Only Admin and HR can manage these records.');
 let target=existing&&existing.id;
 if(action==='deleteRecord'){
  require_(['tasks','worklogs','attendance'].includes(collection),'Use the module-specific delete action.');deleteRowById_(collection,existing.id);
 }else{
  require_(p.record&&typeof p.record==='object'&&!Array.isArray(p.record),'Invalid record.');require_(Object.keys(p.record).every(key=>allowed[collection].includes(key)),'Only editable fields can be changed.');
  const record={};for(const key of allowed[collection])record[key]=p.record[key]===undefined?(existing?existing[key]:''):p.record[key];
  if(collection==='worklogs'&&typeof record.hours==='number')record.hours=String(record.hours);Object.entries(record).forEach(([key,value])=>require_(typeof value==='string'&&value.length<=(collection==='tasks'&&key==='attachments'?22000:collection==='tasks'&&key==='description'?4000:1000),'Invalid field value.'));
  if(collection==='employees'){
   require_(u.role==='Admin'||!['email','department','designation'].some(key=>record[key]!==existing[key]),'Only Admin can update work details.');
   for(const key of ['name','email','department','designation']){record[key]=record[key].trim();require_(record[key].length>=2&&record[key].length<=150,'Enter a valid '+key+'.');}
   record.dateOfBirth=String(record.dateOfBirth||'').trim();require_(!record.dateOfBirth||/^\d{4}-\d{2}-\d{2}$/.test(record.dateOfBirth)&&!isNaN(Date.parse(record.dateOfBirth))&&new Date(record.dateOfBirth+'T00:00:00Z').toISOString().slice(0,10)===record.dateOfBirth&&record.dateOfBirth<=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'),'Enter a valid date of birth.');
   record.email=email_(record.email);require_(!rows_('employees').some(employee=>employee.id!==existing.id&&employee.email.toLowerCase()===record.email),'Email already exists.');
   const credentials=rows_('credentials');require_(!credentials.some(credential=>credential.employeeId!==existing.id&&credential.email===record.email),'Email already has credentials.');
   credentials.filter(credential=>credential.employeeId===existing.id).forEach(credential=>{if(credential.email!==record.email){credential.email=record.email;update_('credentials',credential);}});
  }else if(collection==='attendance')validateAttendanceCorrection_(record,existing&&existing.id);
  else validate_(collection,record,collection==='worklogs'?{...u,id:existing.employeeId}:u,existing.id);
  if(action==='createAttendance'){
   target=Utilities.getUuid();append_('attendance',{...record,id:target,created:new Date().toISOString()});
  }else {if(collection==='employees')ensureOrganizationUser_(record.email,requestOrganization_.id);update_(collection,{...existing,...record,...(collection==='tasks'?{managerId:!record.projectId&&(existing.projectId||!existing.managerId)?u.id:existing.managerId}:{})});}
 }
 audit_(u.id,action+':'+collection,target);
 const fresh=rows_('employees').find(employee=>employee.id===u.id);return {db:state_(fresh),user:publicUser_(fresh)};
}
function departmentOptions_(){return ['AI/ML Developer','Software Developer','HR','Web Development','Mobile App Development','Data Science','Quality Assurance / Testing','DevOps / Cloud','UI/UX Design','IT Support','Sales & Marketing','Finance & Accounts','Operations','Management','Others'];}
function assignDepartments_(u,p){
 require_(['Admin','HR'].includes(u.role),'Only Admin and HR can assign departments.');
 require_(Array.isArray(p.assignments)&&p.assignments.length>0&&p.assignments.length<=100,'Select between 1 and 100 department assignments.');
 const options=departmentOptions_(),seen=new Set(),tables={employees:rows_('employees'),projects:rows_('projects')};
 const changes=p.assignments.map(assignment=>{
  require_(assignment&&typeof assignment==='object'&&!Array.isArray(assignment)&&Object.keys(assignment).every(key=>['collection','id','previousDepartment','department'].includes(key)),'Invalid department assignment.');
  require_(['employees','projects'].includes(assignment.collection)&&typeof assignment.id==='string'&&typeof assignment.previousDepartment==='string','Invalid department record.');
  require_(options.includes(assignment.department),'Choose a department from the dropdown.');
  const key=assignment.collection+':'+assignment.id;require_(!seen.has(key),'A record can only be assigned once per batch.');seen.add(key);
  const row=tables[assignment.collection].find(record=>record.id===assignment.id);require_(row,'Department record not found. Refresh and try again.');
  if(assignment.collection==='employees')require_(['Admin','HR'].includes(u.role)&&row.status!=='Deleted'&&(u.role==='Admin'||row.id===u.id||!['Admin','HR'].includes(row.role)),'You cannot assign this employee’s department.');
  require_(String(row.department||'')===assignment.previousDepartment,'A department changed since it was reviewed. Refresh and compare the latest values.');
  return {collection:assignment.collection,row,department:assignment.department};
 }).filter(change=>change.row.department!==change.department);
 for(const change of changes){update_(change.collection,{...change.row,department:change.department});audit_(u.id,'assignDepartment:'+change.collection,change.row.id);}
 const fresh=rows_('employees').find(employee=>employee.id===u.id);return {updated:changes.length,db:state_(fresh),user:publicUser_(fresh)};
}
// Task extension columns are appended without moving legacy columns or unrelated Sheet data.
function taskLayout_(sheet,write){
 const base=SCHEMA.tasks.slice(0,8);let headers=sheet.getDataRange().getValues()[0]||[];
 require_(JSON.stringify(headers.slice(0,8))===JSON.stringify(base),'Unexpected columns in tasks');
 for(const name of SCHEMA.tasks.slice(8)){
  require_(headers.filter(header=>header===name).length<=1,'Duplicate task column '+name);
  if(write&&!headers.includes(name)){const column=headers.length+1;if(sheet.getMaxColumns&&column>sheet.getMaxColumns())sheet.insertColumnsAfter(sheet.getMaxColumns(),column-sheet.getMaxColumns());sheet.getRange(1,column,1,1).setValues([[name]]);headers=[...headers,name];}
 }
 return headers;
}
function readTasks_(sheet){const data=sheet.getDataRange().getValues(),headers=taskLayout_(sheet,false);return data.slice(1).filter(row=>row[0]).map(row=>{const task=Object.fromEntries(SCHEMA.tasks.map(name=>[name,headers.includes(name)?sheetValue_(name,row[headers.indexOf(name)]??''):'']));if(task.status==='Done')task.status='Completed';return task;});}
function writeTaskRow_(record,existing){
 const sheet=spreadsheet_().getSheetByName('tasks'),headers=taskLayout_(sheet,true);
 if(!existing){sheet.appendRow(headers.map(name=>SCHEMA.tasks.includes(name)?cell_(record[name]??''):''));return;}
 const ids=sheet.getRange(1,1,sheet.getLastRow(),1).getValues();const index=ids.findIndex(row=>row[0]===record.id);require_(index>0,'Record not found.');
 sheet.getRange(index+1,1,1,8).setValues([SCHEMA.tasks.slice(0,8).map(name=>cell_(record[name]??''))]);
 for(const name of SCHEMA.tasks.slice(8))sheet.getRange(index+1,headers.indexOf(name)+1,1,1).setValues([[cell_(record[name]??'')]]);
}
function canManageTask_(u,task){return ['Admin','HR'].includes(u.role)||(u.role==='Team Leader'&&(task.projectId?rows_('projects').some(project=>project.id===task.projectId&&project.owner===u.id):task.managerId===u.id));}
function validateTaskLinks_(value){
 let items;try{items=JSON.parse(value||'[]');}catch{throw Error('Invalid attachment links.');}
 require_(Array.isArray(items)&&items.length<=10,'Add up to 10 links per task.');
 for(const item of items)require_(item&&item.type==='link'&&Object.keys(item).every(key=>['type','url','name'].includes(key))&&typeof item.url==='string'&&item.url.length<=2000&&/^https?:\/\/[^\s<>"'\\]+$/i.test(item.url),'Enter valid http:// or https:// links. File uploads require workspace storage approval.');
 return JSON.stringify(items.map(item=>({type:'link',url:item.url})));
}
function employeeAccountDeletion_(u,id){
 require_(['Admin','HR'].includes(u.role),'Only Admin and HR can delete employees.');const people=rows_('employees'),employee=people.find(row=>row.id===id);require_(employee,'Employee not found.');require_(employee.id!==u.id,'You cannot delete your own account.');require_(u.role==='Admin'||!['Admin','HR'].includes(employee.role),'Only Admin can delete privileged accounts.');require_(employee.role!=='Admin'||people.some(row=>row.id!==employee.id&&row.role==='Admin'&&row.status==='Active'),'Keep at least one active Admin.');
 const counts={credentials:rows_('credentials').filter(row=>row.employeeId===id).length,sessions:rows_('sessions').filter(row=>row.employeeId===id).length,tasks:rows_('tasks').filter(row=>row.assignee===id||!row.projectId&&row.managerId===id).length,projects:rows_('projects').filter(row=>row.owner===id).length};
 return {employee,counts};
}
function employeeDeletionPreview_(u,p){const {employee,counts}=employeeAccountDeletion_(u,p.id);return {employee:{id:employee.id,name:employee.name,email:employee.email},counts,canDelete:!counts.tasks&&!counts.projects};}
function deleteEmployeeAccount_(u,p){
 require_(p.confirmPermanent===true,'Confirm permanent account deletion.');const {employee,counts}=employeeAccountDeletion_(u,p.id);require_(!counts.tasks&&!counts.projects,'Reassign this employee’s tasks and owned projects before deleting the account.');
 update_('employees',{...employee,status:'Inactive'});
 for(const collection of ['sessions','credentials']){const ids=new Set(rows_(collection).filter(row=>row.employeeId===employee.id).map(row=>row.id));const sheet=spreadsheet_().getSheetByName(collection),values=sheet.getRange(1,1,sheet.getLastRow(),1).getValues();for(let index=values.length-1;index>0;index--)if(ids.has(values[index][0]))sheet.deleteRow(index+1);}
 deleteRowById_('employees',employee.id);audit_(u.id,'deleteEmployeeAccount',employee.id);return {db:state_(u)};
}

function leaveLayout_(sheet,write){
 const base=SCHEMA.leaves.slice(0,9);let headers=sheet.getDataRange().getValues()[0]||[];
 require_(JSON.stringify(headers.slice(0,9))===JSON.stringify(base),'Unexpected columns in leaves');
 for(const name of SCHEMA.leaves.slice(9)){
  require_(headers.filter(header=>header===name).length<=1,'Duplicate leave column '+name);
  if(write&&!headers.includes(name)){const column=headers.length+1;if(sheet.getMaxColumns&&column>sheet.getMaxColumns())sheet.insertColumnsAfter(sheet.getMaxColumns(),column-sheet.getMaxColumns());sheet.getRange(1,column,1,1).setValues([[name]]);headers=[...headers,name];}
 }
 return headers;
}
function readLeaves_(sheet){const data=sheet.getDataRange().getValues(),headers=leaveLayout_(sheet,false);return data.slice(1).filter(row=>row[0]).map(row=>{const task=Object.fromEntries(SCHEMA.leaves.map(name=>[name,headers.includes(name)?sheetValue_(name,row[headers.indexOf(name)]??''):'']));return task;});}
function writeLeaveRow_(record,existing){
 const sheet=spreadsheet_().getSheetByName('leaves'),headers=leaveLayout_(sheet,true);
 if(!existing){sheet.appendRow(headers.map(name=>SCHEMA.leaves.includes(name)?cell_(record[name]??''):''));return;}
 const ids=sheet.getRange(1,1,sheet.getLastRow(),1).getValues();const index=ids.findIndex(row=>row[0]===record.id);require_(index>0,'Record not found.');
 sheet.getRange(index+1,1,1,9).setValues([SCHEMA.leaves.slice(0,9).map(name=>cell_(record[name]??''))]);
 for(const name of SCHEMA.leaves.slice(9))sheet.getRange(index+1,headers.indexOf(name)+1,1,1).setValues([[cell_(record[name]??'')]]);
}

// Shared leave calendar functions; parity is covered by tests.
const leaveTypes=['Casual','Sick','Earned/Annual','Unpaid','Other','Work from home (WFH)'];
const defaultLeavePolicy={workingDays:[1,2,3,4,5,6],holidays:[],approverId:''};
function leaveUnits(record,policy=defaultLeavePolicy){
 const start=Date.parse(record.start+'T00:00:00Z'),end=Date.parse(record.end+'T00:00:00Z');
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>365*86400000)return [];
 const half=record.duration==='Half day';if(half&&(start!==end||!['First half','Second half'].includes(record.half)))return [];
 const working=new Set(policy.workingDays||[1,2,3,4,5,6]),holidays=new Set(policy.holidays||[]),units=[];
 for(let stamp=start;stamp<=end;stamp+=86400000){const date=new Date(stamp),day=date.toISOString().slice(0,10);if(working.has(date.getUTCDay())&&!holidays.has(day))units.push({day,mask:half?(record.half==='First half'?1:2):3});}
 return units;
}
function totalLeaveDays(record,policy=defaultLeavePolicy){return leaveUnits(record,policy).reduce((days,unit)=>days+(unit.mask===3?1:0.5),0);}
function leaveOverlaps(a,b,policy=defaultLeavePolicy){const other=new Map(leaveUnits(b,policy).map(unit=>[unit.day,unit.mask]));return leaveUnits(a,policy).some(unit=>(other.get(unit.day)||0)&unit.mask);}

function saveSheetSetting_(id,value,updatedBy){
 const book=spreadsheet_();let sheet=book.getSheetByName('settings');if(!sheet){sheet=book.insertSheet('settings');sheet.appendRow(SCHEMA.settings);sheet.setFrozenRows(1);}
 const record={id,value,updated:new Date().toISOString(),updatedBy};if(rows_('settings').some(row=>row.id===id))update_('settings',record);else append_('settings',record);clearOrganizationSettingsCache_();
}
function officeAttendanceSettings_(){const stored=organizationSettings_().find(row=>row.id==='officeAttendance');if(!stored)return {officeStartTime:'09:30',gracePeriodMinutes:15};let value;try{value=JSON.parse(stored.value);}catch(_){throw Error('Invalid office attendance settings.');}return {officeStartTime:/^([01]\d|2[0-3]):[0-5]\d$/.test(value.officeStartTime)?value.officeStartTime:'09:30',gracePeriodMinutes:Number.isInteger(Number(value.gracePeriodMinutes))&&Number(value.gracePeriodMinutes)>=0&&Number(value.gracePeriodMinutes)<=240?Number(value.gracePeriodMinutes):15};}
function saveOfficeAttendanceSettings_(user,p){require_(['Admin','HR'].includes(user.role),'Only Admin and HR can change office timing.');require_(p&&Object.keys(p).every(key=>['officeStartTime','gracePeriodMinutes'].includes(key)),'Invalid office attendance settings.');const officeStartTime=String(p.officeStartTime||''),gracePeriodMinutes=Number(p.gracePeriodMinutes);require_(/^([01]\d|2[0-3]):[0-5]\d$/.test(officeStartTime),'Enter a valid office start time.');require_(Number.isInteger(gracePeriodMinutes)&&gracePeriodMinutes>=0&&gracePeriodMinutes<=240,'Grace period must be between 0 and 240 minutes.');const value={officeStartTime,gracePeriodMinutes};saveSheetSetting_('officeAttendance',JSON.stringify(value),user.id);audit_(user.id,'saveOfficeAttendanceSettings','organization');return value;}
const policyKeys_={terms:'Terms',privacy:'Privacy',security:'Security',company:'Company Policies'};
function policiesAction_(user,action,p){
 ensureReportSheet_('policies');ensureReportSheet_('policyAcks');
 const canManage=['Admin','HR'].includes(user.role),all=rows_('policies'),acks=rows_('policyAcks'),now=new Date().toISOString();
 if(action==='policySnapshot'){
  const latest=Object.values(policyKeys_).map(title=>all.filter(row=>row.title===title&&row.status==='Published').sort((a,b)=>Number(b.version)-Number(a.version))[0]).filter(Boolean);
  const visible=Object.values(policyKeys_).map(title=>{const versions=all.filter(row=>row.title===title).sort((a,b)=>Number(b.version)-Number(a.version));if(canManage)return versions[0]||null;if(versions[0]?.status==='Archived')return null;return versions[0]?.status==='Published'?versions[0]:versions.find(row=>row.status==='Published')||null;}).filter(Boolean);
  const names=new Map(rows_('employees').map(person=>[person.id,person.name]));
  const publicRows=visible.map(row=>{const published=all.filter(item=>item.title===row.title&&item.status==='Published').sort((a,b)=>Number(b.version)-Number(a.version))[0];return {...row,updatedByName:names.get(row.updatedBy)||'',sections:parsePolicySections_(row.sections),acknowledged:acks.some(ack=>ack.policyId===row.id&&Number(ack.version)===Number(row.version)&&ack.employeeId===user.id),...(canManage&&row.status==='Draft'&&published?{publishedVersion:{id:published.id,version:Number(published.version)}}:{})};});
  const employeeRows=canManage?rows_('employees').filter(person=>person.status==='Active').map(person=>({id:person.id,name:person.name,email:person.email})):[];
  const acknowledgementRows=canManage?latest.filter(row=>row.status==='Published'&&visible.some(item=>item.id===row.id)).map(row=>({policyId:row.id,version:Number(row.version),employees:employeeRows.map(person=>({...person,acknowledged:acks.some(ack=>ack.policyId===row.id&&Number(ack.version)===Number(row.version)&&ack.employeeId===person.id)}))})):[];
  return {policies:publicRows,acknowledgements:acknowledgementRows};
 }
 if(action==='acknowledgePolicy'){
  const policy=all.find(row=>row.id===String(p.policyId||''));require_(policy&&policy.status==='Published'&&Object.values(policyKeys_).includes(policy.title),'Published policy not found.');
  require_(Number(p.version)===Number(policy.version),'This policy has a newer version. Refresh before acknowledging.');
  if(!acks.some(ack=>ack.policyId===policy.id&&Number(ack.version)===Number(policy.version)&&ack.employeeId===user.id))append_('policyAcks',{id:Utilities.getUuid(),policyId:policy.id,version:Number(policy.version),employeeId:user.id,acknowledgedAt:now});
  return policiesAction_(user,'policySnapshot',{});
 }
 require_(canManage,'Only Admin and HR can manage company policies.');
 if(action==='savePolicy'){
  require_(p&&Object.keys(p).every(key=>['key','sections'].includes(key))&&Object.hasOwn(policyKeys_,p.key),'Choose a valid policy.');
  require_(Array.isArray(p.sections)&&p.sections.length>0&&p.sections.length<=50&&JSON.stringify(p.sections).length<=28000,'Add 1 to 50 numbered sections within the policy size limit.');
  const sections=p.sections.map(section=>{require_(section&&Object.keys(section).every(key=>['heading','text'].includes(key)),'Invalid policy section.');const heading=String(section.heading||'').trim(),text=String(section.text||'').trim();require_(heading.length>0&&heading.length<=200&&text.length<=12000,'Each heading is required and policy text must be 12,000 characters or fewer.');return {heading,text};});
  const latest=all.filter(row=>row.title===policyKeys_[p.key]).sort((a,b)=>Number(b.version)-Number(a.version))[0];
  const record={id:Utilities.getUuid(),key:p.key,title:policyKeys_[p.key],version:Number(latest?.version||0)+1,sections:JSON.stringify(sections),status:'Draft',updatedBy:user.id,updatedAt:now,publishedAt:'',archivedAt:''};append_('policies',record);audit_(user.id,'savePolicyDraft',record.id);return policiesAction_(user,'policySnapshot',{});
 }
 require_(action==='publishPolicy'||action==='archivePolicy','Unknown policy action.');
 const policy=all.find(row=>row.id===String(p.policyId||''));require_(policy&&Object.values(policyKeys_).includes(policy.title),'Policy not found.');
 if(action==='publishPolicy'){require_(policy.status==='Draft','Only a draft policy can be published.');policy.status='Published';policy.publishedAt=now;policy.updatedAt=now;policy.updatedBy=user.id;update_('policies',policy);audit_(user.id,'publishPolicy',policy.id);}
 else{require_(policy.status==='Published'||policy.status==='Draft','Policy is already archived.');policy.status='Archived';policy.archivedAt=now;policy.updatedAt=now;policy.updatedBy=user.id;update_('policies',policy);audit_(user.id,'archivePolicy',policy.id);}
 return policiesAction_(user,'policySnapshot',{});
}
function parsePolicySections_(value){try{const parsed=JSON.parse(String(value||'[]'));return Array.isArray(parsed)?parsed.map(section=>({heading:String(section.heading||''),text:String(section.text||'')})):[];}catch(_){return [];}}
function leavePolicy_(){const stored=organizationSettings_().find(row=>row.id==='leavePolicy');const raw=stored?stored.value:PropertiesService.getScriptProperties().getProperty('LEAVE_POLICY');if(!raw)return {...defaultLeavePolicy};let policy;try{policy=JSON.parse(raw);}catch{throw Error('Invalid leave calendar configuration.');}return policy;}
function brandingHex_(value){
 const match=/^#([0-9a-f]{6})$/i.exec(String(value||''));return match?'#'+match[1].toLowerCase():'';
}
function brandingRgb_(value){const hex=brandingHex_(value);if(!hex)return null;return [1,3,5].map(index=>parseInt(hex.slice(index,index+2),16));}
function brandingHexFromRgb_(rgb){return '#'+rgb.map(value=>Math.max(0,Math.min(255,Math.round(value))).toString(16).padStart(2,'0')).join('');}
function brandingLuminance_(value){const rgb=brandingRgb_(value);if(!rgb)return 0;const channels=rgb.map(channel=>channel/255).map(channel=>channel<=.04045?channel/12.92:Math.pow((channel+.055)/1.055,2.4));return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];}
function brandingContrast_(first,second){const values=[brandingLuminance_(first),brandingLuminance_(second)].sort((a,b)=>b-a);return (values[0]+.05)/(values[1]+.05);}
function brandingText_(background){return brandingContrast_(background,'#ffffff')>=brandingContrast_(background,'#111111')?'#ffffff':'#111111';}
function brandingMix_(first,second,amount){const a=brandingRgb_(first),b=brandingRgb_(second);return brandingHexFromRgb_(a.map((value,index)=>value*(1-amount)+b[index]*amount));}
function brandingEnsureContrast_(color,background,target){
 if(brandingContrast_(color,background)>=target)return color;
 const options=[];
 ['#000000','#ffffff'].forEach(endpoint=>{for(let step=1;step<=100;step++){const candidate=brandingMix_(color,endpoint,step/100);if(brandingContrast_(candidate,background)>=target){const distance=brandingRgb_(candidate).reduce((sum,value,index)=>sum+Math.abs(value-brandingRgb_(color)[index]),0);options.push({candidate,distance});break;}}});
 options.sort((a,b)=>a.distance-b.distance);return options.length?options[0].candidate:brandingText_(background);
}
function brandingThemeMode_(source){
 const requested=String(source&&source.themeMode||'').toUpperCase();if(['AUTO','MANUAL','DEFAULT'].includes(requested))return requested;
 const defaults={primaryColor:'#e6007e',secondaryColor:'#0b1f44',accentColor:'#4f6bed'};
 return Object.keys(defaults).some(key=>{const color=brandingHex_(source&&source[key]||key==='primaryColor'&&source&&source.brandColor);return color&&color!==defaults[key];})?'MANUAL':'AUTO';
}
function organizationTheme_(value,updatedAt,updatedBy){
 const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{},version=Number(source.version||1),valid=version===1;
 const themeMode=valid?brandingThemeMode_(source):'AUTO',defaults={primaryColor:'#e6007e',secondaryColor:'#0b1f44',accentColor:'#4f6bed'},palette=valid&&themeMode!=='DEFAULT'?source:defaults;
 const primaryColor=brandingHex_(palette.primaryColor||palette.brandColor)||defaults.primaryColor,secondaryColor=brandingHex_(palette.secondaryColor)||defaults.secondaryColor,accentColor=brandingHex_(palette.accentColor)||defaults.accentColor,variants={};
 [['light','#ffffff'],['dark','#142033']].forEach(([mode,surface])=>{
  const primaryLink=brandingEnsureContrast_(primaryColor,surface,4.5),secondaryLink=brandingEnsureContrast_(secondaryColor,surface,4.5),accentLink=brandingEnsureContrast_(accentColor,surface,4.5),hoverBackground=brandingMix_(primaryColor,mode==='dark'?'#ffffff':'#000000',.08);
  variants[mode]={surface,primaryLink,secondaryLink,accentLink,primaryText:brandingText_(primaryColor),secondaryText:brandingText_(secondaryColor),accentText:brandingText_(accentColor),primaryLinkText:brandingText_(primaryLink),secondaryLinkText:brandingText_(secondaryLink),accentLinkText:brandingText_(accentLink),hoverBackground,hoverText:brandingText_(hoverBackground),focus:brandingEnsureContrast_(accentColor,surface,3)};
 });
 return {version:1,themeMode,primaryColor,secondaryColor,accentColor,variants,updatedAt:String(updatedAt||source.updatedAt||''),updatedBy:String(updatedBy||source.updatedBy||'')};
}
function tenantBranding_(){
 require_(requestOrganization_&&requestOrganization_.id,'Organization context is missing.');
 const setting=organizationSettings_().find(row=>row.id==='organizationBranding')||null;
 let branding={};try{branding=setting?JSON.parse(setting.value||'{}'):{};}catch(_){branding={};}
 const organization=masterRows_('Organizations').find(row=>row.organizationId===requestOrganization_.id),name=String(branding.name||organization&&organization.name||'TeamPulse').trim().slice(0,120)||'TeamPulse';
 const validLogo=value=>typeof value==='string'&&value.length<=12064&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
 let logo=validLogo(branding.logo)?branding.logo:'';
 if(!logo){
  const registration=masterRows_('RegistrationRecords').find(row=>row.id===requestOrganization_.id),mime=registration&&registration.logoMime,base64=registration&&registration.logoBase64;
  if(['image/png','image/jpeg','image/webp'].includes(mime)&&typeof base64==='string'&&base64.length<=12000&&/^[A-Za-z0-9+/]+={0,2}$/.test(base64))logo='data:'+mime+';base64,'+base64;
 }
 const storedTheme=branding.theme&&typeof branding.theme==='object'&&!Array.isArray(branding.theme)?branding.theme:branding,theme=organizationTheme_(storedTheme,storedTheme.updatedAt||setting&&setting.updated,storedTheme.updatedBy||setting&&setting.updatedBy||'system'),hasValidTheme=Number(storedTheme.version||0)===1&&['AUTO','MANUAL','DEFAULT'].includes(String(storedTheme.themeMode||'').toUpperCase())&&brandingHex_(storedTheme.primaryColor)&&brandingHex_(storedTheme.secondaryColor)&&brandingHex_(storedTheme.accentColor);
 return {name,logo,primaryColor:theme.primaryColor,secondaryColor:theme.secondaryColor,accentColor:theme.accentColor,themeMode:theme.themeMode,theme,themeVersion:theme.version,updatedAt:theme.updatedAt,updatedBy:theme.updatedBy};
}
function saveOrganizationBranding_(user,p){
 require_(user&&user.role==='Admin','Only the organization Admin can update company branding.');
 require_(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(key=>['name','logo','primaryColor','secondaryColor','accentColor','themeMode'].includes(key)),'Invalid organization branding request.');
 const name=typeof p.name==='string'?p.name.trim():'';require_(name.length>=2&&name.length<=120,'Enter a company name between 2 and 120 characters.');
 const validated=validateRegistrationLogo_(p.logo||''),logo=validated.mime?'data:'+validated.mime+';base64,'+validated.base64:'';
 const current=tenantBranding_(),themeMode=String(p.themeMode||current.themeMode||'AUTO').toUpperCase();require_(['AUTO','MANUAL','DEFAULT'].includes(themeMode),'Choose AUTO, MANUAL, or DEFAULT branding mode.');
 const defaults={primaryColor:'#e6007e',secondaryColor:'#0b1f44',accentColor:'#4f6bed'},primaryColor=brandingHex_(themeMode==='DEFAULT'?defaults.primaryColor:Object.hasOwn(p,'primaryColor')?p.primaryColor:current.primaryColor),secondaryColor=brandingHex_(themeMode==='DEFAULT'?defaults.secondaryColor:Object.hasOwn(p,'secondaryColor')?p.secondaryColor:current.secondaryColor),accentColor=brandingHex_(themeMode==='DEFAULT'?defaults.accentColor:Object.hasOwn(p,'accentColor')?p.accentColor:current.accentColor);
 require_(primaryColor&&secondaryColor&&accentColor,'Use valid six-digit hexadecimal colors for organization branding.');
 const updatedAt=new Date().toISOString(),theme=organizationTheme_({version:1,themeMode,primaryColor,secondaryColor,accentColor,updatedAt,updatedBy:String(user.id||user.email||'organization-admin')});
 saveSheetSetting_('organizationBranding',JSON.stringify({name,logo,theme}),String(user.id||'organization-admin'));audit_('organization-admin','saveOrganizationBranding','organization');return tenantBranding_();
}
function saveLeavePolicy_(u,p){
 require_(['Admin','HR'].includes(u.role),'Only Admin and HR can configure leave policy.');const policy=p.policy;require_(policy&&Object.keys(policy).every(k=>['workingDays','holidays','approverId'].includes(k)),'Invalid leave policy.');
 require_(Array.isArray(policy.workingDays)&&policy.workingDays.length>0&&policy.workingDays.length<=7&&policy.workingDays.every(day=>Number.isInteger(day)&&day>=0&&day<=6)&&new Set(policy.workingDays).size===policy.workingDays.length,'Choose valid working days.');
 require_(Array.isArray(policy.holidays)&&policy.holidays.length<=366&&policy.holidays.every(day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&!isNaN(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day),'Enter valid holiday dates.');
 require_(typeof policy.approverId==='string'&&(!policy.approverId||rows_('employees').some(e=>e.id===policy.approverId&&e.status==='Active'&&['Admin','HR','Team Leader'].includes(e.role))),'Select an active approver.');
 saveSheetSetting_('leavePolicy',JSON.stringify({workingDays:policy.workingDays,holidays:[...new Set(policy.holidays)].sort(),approverId:policy.approverId}),u.id);audit_(u.id,'saveLeavePolicy','workspace');return {db:state_(u)};
}
function validateLeave_(r,u,excludeId){
 require_(r.end>=r.start,'Invalid leave date range.');r.type=r.type==='Earned'?'Earned/Annual':r.type;require_(leaveTypes.includes(r.type),'Invalid leave type.');r.duration=r.duration||'Full day';r.half=r.half||'';require_(['Full day','Half day'].includes(r.duration),'Select a valid duration.');require_(r.duration!=='Half day'||r.start===r.end&&['First half','Second half'].includes(r.half),'Half-day leave requires one date and a first or second half.');if(r.duration==='Full day')r.half='';
 const policy=leavePolicy_();r.totalDays=String(totalLeaveDays(r,policy));require_(Number(r.totalDays)>0,'Select at least one working leave day (up to 366 calendar days).');r.employeeId=u.id;r.status='Pending';r.rejectionReason='';
 require_(!rows_('leaves').some(l=>l.id!==excludeId&&l.employeeId===u.id&&l.status!=='Rejected'&&leaveOverlaps(r,l,policy)),'Leave overlaps an existing request.');
 const submittedBy=excludeId?rows_('leaves').find(l=>l.id===excludeId)?.submittedBy:'';const approvers=rows_('employees').filter(e=>e.id!==u.id&&e.id!==submittedBy&&e.status==='Active'&&['Admin','HR','Team Leader'].includes(e.role));const previousApprover=excludeId?rows_('leaves').find(l=>l.id===excludeId)?.approverId:'';const designated=approvers.find(e=>e.id===previousApprover)||approvers.find(e=>e.id===policy.approverId)||approvers.find(e=>e.role==='HR')||approvers.find(e=>e.role==='Admin');require_(designated,'No eligible leave approver is available. Ask Admin to configure one.');r.approverId=designated.id;
}

// Shift calculations shared with the attendance UI (9:30 am–6:30 pm IST).
function shiftDay(value){if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;const stamp=value instanceof Date?value.getTime():Date.parse(value);return Number.isFinite(stamp)?new Date(stamp+330*60000).toISOString().slice(0,10):'';}
function shiftPunch(value,day){if(!value)return NaN;if(/^\d{1,2}:\d{2}(:\d{2})?$/.test(value)){const parts=value.split(':');return Date.parse(day+'T'+parts[0].padStart(2,'0')+':'+parts[1]+':'+(parts[2]||'00')+'+05:30');}return Date.parse(value);}
function shiftMinutes(records,employeeId,day,now=Date.now()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return 0;
 const intervals=records.filter(row=>String(row.employeeId)===String(employeeId)&&shiftDay(row.date)===day).map(row=>[shiftPunch(row.checkIn,day),row.checkOut?shiftPunch(row.checkOut,day):Number(now)]).filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&b>a).sort((a,b)=>a[0]-b[0]);
 let total=0,lastEnd=-Infinity;for(const [a,b] of intervals){total+=Math.max(0,b-Math.max(a,lastEnd));lastEnd=Math.max(lastEnd,b);}return Math.floor(total/60000);
}
function hoursLabel(minutes){return Math.floor(minutes/60)+'h '+minutes%60+'m';}

// Mail errors must never turn a saved leave into a failed submission.
function notifyLeaveAdmins_(employee,leave){
 try{
  const recipients=['asawai7875@gmail.com','bhushanchaudhari@gritznova.com','hr@sawaiassociates.com']; // Leave and WFH notification recipients.
  require_(recipients.length>0,'No active Admin email is configured.');
  const body=[
   leave.type==='Work from home (WFH)'?'A new WFH request is awaiting review in TeamPulse.':'A new leave request is awaiting review in TeamPulse.',
   '',
   'Employee: '+employee.name,
   'Email: '+employee.email,
   'Department: '+(employee.department||'-'),
   'Request type: '+leave.type,
   'Dates: '+leave.start+' to '+leave.end,
   'Duration: '+leave.duration+(leave.half?' ('+leave.half+')':''),
   'Working days: '+leave.totalDays,
   'Reason: '+leave.reason,
   '',
   'Open TeamPulse > Leaves to view the request. Admin, HR or the designated approver can approve or reject it.',
   'Request ID: '+leave.id
  ].join('\n');
  for(const recipient of recipients)sendEmailUnlocked_({to:recipient,subject:'TeamPulse: New '+(leave.type==='Work from home (WFH)'?'WFH':'leave')+' request ('+leave.start+' to '+leave.end+')',body,name:'TeamPulse'});
 }catch(error){
  console.error('Leave email notification failed for '+leave.id+': '+error.message);
  try{audit_(employee.id,'leaveEmailFailed',leave.id);}catch(auditError){console.error('Unable to record leave email failure.');}
 }
}


// Direct messages are returned only to their sender and recipient, including for Admin/HR.
function sendBirthdayWish_(u,p){
 require_(['Admin','HR'].includes(u.role),'Only Admin and HR can send birthday wishes.');
 require_(p&&typeof p.employeeId==='string'&&Object.keys(p).every(key=>['employeeId','body'].includes(key)),'Invalid birthday wish.');
 const recipient=rows_('employees').find(person=>person.id===p.employeeId&&person.status==='Active');require_(recipient,'This employee is unavailable.');
 require_(typeof p.body==='string'&&p.body.trim().length>=5&&p.body.trim().length<=2000,'Enter a birthday wish between 5 and 2000 characters.');
 const day=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'),dob=String(recipient.dateOfBirth||'');
 const [year,month,date]=day.split('-').map(Number),leap=year%4===0&&(year%100!==0||year%400===0),birthdayMatches=/^\d{4}-\d{2}-\d{2}$/.test(dob)&&dob.slice(5)===day.slice(5)||dob.slice(5)==='02-29'&&month===2&&date===28&&!leap;
 require_(birthdayMatches,'Birthday wishes can only be sent on the employee birthday.');
 const alreadySent=rows_('audit').some(event=>event.actor===u.id&&event.action==='birthdayWish'&&event.target===recipient.id&&event.created&&Utilities.formatDate(new Date(event.created),'Asia/Kolkata','yyyy-MM-dd')===day);
 require_(!alreadySent,'You have already sent this employee a birthday wish today.');
 let sheet=spreadsheet_().getSheetByName('messages');if(!sheet){sheet=spreadsheet_().insertSheet('messages');sheet.appendRow(SCHEMA.messages);sheet.setFrozenRows(1);}
 const message={id:Utilities.getUuid(),senderId:u.id,recipientId:recipient.id,body:p.body.trim(),created:new Date().toISOString(),readAt:''};append_('messages',{...message,_birthdayWish:true});
 appendRaw_('audit',{id:Utilities.getUuid(),actor:u.id,action:'birthdayWish',target:recipient.id,created:new Date().toISOString()});
 return {sent:true,message};
}

function messagesAction_(u,action,p){
 const people=rows_('employees');
 let sheet=spreadsheet_().getSheetByName('messages');
 if(action==='sendMessage'){
  require_(typeof p.recipientId==='string'&&p.recipientId!==u.id,'Choose another teammate.');
  const recipient=people.find(person=>person.id===p.recipientId&&person.status==='Active');
  require_(recipient,'This teammate is unavailable.');
  require_(typeof p.body==='string'&&p.body.trim().length>0&&p.body.trim().length<=2000,'Enter a message between 1 and 2000 characters.');
  if(!sheet){sheet=spreadsheet_().insertSheet('messages');sheet.appendRow(SCHEMA.messages);sheet.setFrozenRows(1);}
  append_('messages',{id:Utilities.getUuid(),senderId:u.id,recipientId:recipient.id,body:p.body.trim(),created:new Date().toISOString(),readAt:''});
 }
 const messages=(sheet?rows_('messages'):[]).filter(message=>message.senderId===u.id||message.recipientId===u.id);
 if(typeof p.peerId==='string')for(const message of messages){if(message.senderId===p.peerId&&message.recipientId===u.id&&!message.readAt){message.readAt=new Date().toISOString();updateRaw_('messages',message);readMessageNotification_(u.id,message.id);}}
 const ids=new Set(messages.flatMap(message=>[message.senderId,message.recipientId]));
 return {directoryVersion:1,messages,people:people.filter(person=>person.status==='Active'||ids.has(person.id)).map(person=>({id:person.id,name:person.name,photo:person.photo||'',status:person.status,role:person.role,department:person.department||''}))};
}

// Group requests are available to Team Leaders and Admins for every active member.
function groupLeaveMembers_(u){
 return ['Team Leader','Admin'].includes(u.role)?rows_('employees').filter(e=>e.status==='Active'):[];
}
function createGroupLeave_(u,p){
 require_(['Team Leader','Admin'].includes(u.role),'Only Team Leaders and Admins can submit group requests.');
 const members=groupLeaveMembers_(u);
 require_(Array.isArray(p.employeeIds)&&p.employeeIds.length>0&&p.employeeIds.length<=members.length,'Select at least one team member.');
 require_(new Set(p.employeeIds).size===p.employeeIds.length&&p.employeeIds.every(id=>typeof id==='string'&&members.some(e=>e.id===id)),'Select active members only.');
 require_(p.record&&typeof p.record==='object','Invalid leave details.');
 const groupId=Utilities.getUuid(),created=new Date().toISOString();
 // Validate every employee before writing any request, including overlap and approver checks.
 const requests=p.employeeIds.map(id=>{
  const employee=members.find(e=>e.id===id),r={};
  for(const key of ['type','start','end','reason','duration','half'])if(p.record[key]!==undefined)r[key]=p.record[key];
  try{validate_('leaves',r,employee);}catch(error){throw Error(employee.name+': '+error.message);}
  if(r.approverId===u.id){
   const eligible=rows_('employees').filter(e=>e.status==='Active'&&e.id!==u.id&&e.id!==employee.id);
   const approver=eligible.find(e=>e.role==='HR')||eligible.find(e=>e.role==='Admin')||eligible.find(e=>e.role==='Team Leader');
   require_(approver,'No independent approver is available for '+employee.name+'.');r.approverId=approver.id;
  }
  return {employee,record:{...r,id:Utilities.getUuid(),created,groupId,submittedBy:u.id}};
 });
 for(const item of requests)append_('leaves',item.record);
 for(const item of requests){audit_(u.id,'createGroupLeave',item.record.id);notifyLeaveAdmins_(item.employee,item.record);}
 return {db:state_(u)};
}

// Daily Work Reports: separate storage preserves all legacy worklogs.
function reportRows_(name){return spreadsheet_().getSheetByName(name)?rows_(name):[];}
function ensureReportSheet_(name){const book=spreadsheet_();if(!book.getSheetByName(name)){const sheet=book.insertSheet(name);sheet.appendRow(SCHEMA[name]);sheet.setFrozenRows(1);}}
function reportTeam_(u){
 const people=rows_('employees').filter(e=>e.status!=='Deleted');if(['Admin','HR'].includes(u.role))return people;
 const projects=rows_('projects').filter(p=>p.owner===u.id),projectIds=new Set(projects.map(p=>p.id));
 const assigned=new Set(rows_('tasks').filter(t=>projectIds.has(t.projectId)||!t.projectId&&t.managerId===u.id).map(t=>t.assignee));
 return people.filter(e=>e.id===u.id||e.reportingManagerId===u.id||u.role==='Team Leader'&&assigned.has(e.id));
}
function reportProjects_(u){const projects=rows_('projects');if(['Admin','HR'].includes(u.role))return projects;const assigned=new Set(rows_('tasks').filter(t=>t.assignee===u.id).map(t=>t.projectId));return projects.filter(p=>p.owner===u.id||assigned.has(p.id));}
function reportExpectedDay_(employee,day,policy,leaves){const stamp=Date.parse(day+'T00:00:00Z');return employee.status==='Active'&&(!(employee.joiningDate||String(employee.created||'').slice(0,10))||(employee.joiningDate||String(employee.created||'').slice(0,10))<=day)&&(policy.workingDays||defaultLeavePolicy.workingDays).includes(new Date(stamp).getUTCDay())&&!(policy.holidays||[]).includes(day)&&!leaves.some(l=>l.employeeId===employee.id&&l.status==='Approved'&&l.type!=='Work from home (WFH)'&&l.duration!=='Half day'&&l.start<=day&&l.end>=day);}
function workReportReminder_(u){const day=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd');return {day,missing:reportExpectedDay_(u,day,leavePolicy_(),rows_('leaves'))&&!reportRows_('dailyReports').some(r=>r.employeeId===u.id&&r.date===day)};}
function reportSnapshot_(u,p){
 const day=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd'),month=p.month||day.slice(0,7);require_(typeof month==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month),'Choose a valid month.');
 const people=reportTeam_(u),ids=new Set(people.map(e=>e.id));require_(!p.employeeId||ids.has(p.employeeId),'You cannot view this employee reports.');
 const all=reportRows_('dailyReports').filter(r=>ids.has(r.employeeId)),reports=all.filter(r=>r.date.startsWith(month)&&(!p.employeeId||r.employeeId===p.employeeId)).sort((a,b)=>b.date.localeCompare(a.date)||b.created.localeCompare(a.created)),reportIds=new Set(reports.map(r=>r.id));
 const policy=leavePolicy_(),leaves=rows_('leaves'),missing=[];const nowPeople=people.filter(e=>(!p.employeeId||e.id===p.employeeId)&&reportExpectedDay_(e,day,policy,leaves)&&!all.some(r=>r.employeeId===e.id&&r.date===day));
 for(const person of people.filter(e=>!p.employeeId||e.id===p.employeeId)){let count=0;for(let i=1;i<=31;i++){const date=month+'-'+String(i).padStart(2,'0');if(new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date>=day)continue;if(reportExpectedDay_(person,date,policy,leaves)&&!all.some(r=>r.employeeId===person.id&&r.date===date))count++;}missing.push({employeeId:person.id,days:count});}
 return {day,month,reports,comments:reportRows_('reportComments').filter(c=>reportIds.has(c.reportId)).map(c=>({...c,actorName:rows_('employees').find(e=>e.id===c.actor)?.name||'Former teammate'})),people:people.map(e=>({id:e.id,name:e.name,role:e.role})),projects:reportProjects_(u).map(p=>({id:p.id,name:p.name})),canReview:people.some(e=>e.id!==u.id)||['Admin','HR','Team Leader'].includes(u.role),missingToday:nowPeople.map(e=>({id:e.id,name:e.name})),missingDays:missing};
}
function dailyReportsAction_(u,action,p){
 if(action==='reportSnapshot')return reportSnapshot_(u,p);
 if(action==='rebuildReportSheet'){require_(['Admin','HR'].includes(u.role),'Only Admin and HR can rebuild monthly Sheets.');const snapshot=reportSnapshot_(u,p);return {...snapshot,sheetSync:syncMonthlyReportSheet_(snapshot.month,u.id)};}
 if(action!=='dailyReportHistory')reportSnapshot_(u,p);
 const reports=reportRows_('dailyReports'),existing=reports.find(r=>r.id===p.id),scope=new Set(reportTeam_(u).map(e=>e.id));
 if(action==='dailyReportHistory'){require_(existing&&scope.has(existing.employeeId),'Report not found or unavailable.');return {history:reportRows_('reportHistory').filter(h=>h.reportId===existing.id).sort((a,b)=>Number(b.revision)-Number(a.revision))};}
 if(action==='commentDailyReport'){
 require_(existing&&scope.has(existing.employeeId)&&existing.employeeId!==u.id,'Only the employee manager, Admin or HR can comment.');require_(typeof p.body==='string'&&p.body.trim().length>0&&p.body.length<=2000,'Enter a comment between 1 and 2000 characters.');ensureReportSheet_('reportComments');const comment={id:Utilities.getUuid(),reportId:existing.id,actor:u.id,body:p.body.trim(),created:new Date().toISOString()};append_('reportComments',comment);audit_(u.id,'commentDailyReport',existing.id);queueRecordNotification_('reportComments',comment);return {...reportSnapshot_(u,p),sheetSync:syncMonthlyReportSheet_(existing.date.slice(0,7),u.id)};
 }
 require_(action==='saveDailyReport','Unknown report action.');require_(!p.id||existing,'Report not found.');require_(!existing||existing.employeeId===u.id,'You can only edit your own reports.');require_(!existing||Number(p.revision)===Number(existing.revision),'This report changed. Refresh before editing again.');
 const input=p.record;const fields=['projectId','todayWork','doneToday','outputLinks','issues','pendingWork','status','remarks'];require_(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>k==='date'||fields.includes(k)),'Only report details can be edited.');const record={};
 for(const key of fields){const value=input[key]??'';require_(typeof value==='string'&&value.length<=(key==='outputLinks'?6000:4000),'Invalid '+key+'.');record[key]=value.trim();}
 require_(record.todayWork&&record.doneToday,'Daily work and progress are required.');require_(['Not Started','In Progress','Completed','Blocked'].includes(record.status),'Choose a valid status.');require_(record.status!=='Blocked'||record.issues,'Describe the blocker.');
 const project=rows_('projects').find(project=>project.id===record.projectId);require_(project&&((existing&&record.projectId===existing.projectId)||reportProjects_(u).some(p=>p.id===record.projectId)),'Choose a project assigned to you.');
 const links=record.outputLinks?record.outputLinks.split(/\r?\n/).map(s=>s.trim()).filter(Boolean):[];require_(links.length<=5&&links.every(link=>link.length<=2000&&/^https?:\/\/[^\s<>"\x27\\]+$/i.test(link)),'Add up to 5 valid http or https output links, one per line.');record.outputLinks=links.join('\n');
 const day=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd');
 const date=input.date===undefined?(existing?existing.date:day):input.date;
 require_(typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&!isNaN(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date,'Choose a valid report date.');
 require_(date<=day,'Report date cannot be in the future.');
 require_(!existing||date===existing.date,'The date of an existing report cannot be changed.');
 const now=new Date().toISOString();const saved={...record,id:existing?existing.id:Utilities.getUuid(),employeeId:u.id,date,projectName:project.name,created:existing?existing.created:now,updated:now,revision:String(existing?Number(existing.revision)+1:1)};
 ensureReportSheet_('dailyReports');ensureReportSheet_('reportHistory');if(existing)update_('dailyReports',saved);else append_('dailyReports',saved);append_('reportHistory',{id:Utilities.getUuid(),reportId:saved.id,revision:saved.revision,actor:u.id,snapshot:JSON.stringify(saved),created:now});audit_(u.id,existing?'editDailyReport':'submitDailyReport',saved.id);queueRecordNotification_('dailyReports',saved);return {...reportSnapshot_(u,p),sheetSync:syncMonthlyReportSheet_(saved.date.slice(0,7),u.id)};
}

// Readable monthly presentation. dailyReports remains the source of truth.
function monthlyReportGrid_(month,records,people,comments){
 const names=new Map(people.map(e=>[e.id,e.name])),groups=new Map(),header=['DATE','Output / Link','Issues Faced','Pending Work','Status','EOD Remarks','Project',"Today's Work",'Done Today','Manager Comments','Last Updated (IST)','Report ID'];
 for(const report of records.filter(r=>r.date.startsWith(month))){if(!groups.has(report.employeeId))groups.set(report.employeeId,[]);groups.get(report.employeeId).push(report);}
 const months=['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'],title='TeamPulse Daily Work Report | '+month;
 const grid=[[title,...Array(11).fill('')],[months[Number(month.slice(5))-1]+' '+month.slice(0,4)+' | All employees | Generated view - edit entries in TeamPulse',...Array(11).fill('')]],sections=[];
 for(const [employeeId,entries] of [...groups].sort((a,b)=>(names.get(a[0])||a[0]).localeCompare(names.get(b[0])||b[0]))){
  const start=grid.length+1;grid.push([(names.get(employeeId)||'Former employee')+' | Employee ID: '+(people.find(e=>e.id===employeeId)?.employeeCode||employeeId),...Array(11).fill('')]);grid.push(header.slice());
  for(const r of entries.sort((a,b)=>a.date.localeCompare(b.date)||a.created.localeCompare(b.created))){const date=r.date.split('-').reverse().join('/');const notes=comments.filter(c=>c.reportId===r.id).map(c=>(names.get(c.actor)||'Former reviewer')+': '+c.body).join('\n');grid.push([date,r.outputLinks,r.issues,r.pendingWork,r.status,r.remarks,r.projectName,r.todayWork,r.doneToday,notes,Utilities.formatDate(new Date(r.updated),'Asia/Kolkata','dd/MM/yyyy HH:mm'),r.id]);}
  sections.push({start,header:start+1,first:start+2,count:entries.length});grid.push(Array(12).fill(''));
 }
 if(!groups.size)grid.push(['No daily work entries for this month.',...Array(11).fill('')]);
 return {title,grid,sections};
}
function syncMonthlyReportSheet_(month,actor){
 const name='DWR_'+month;try{
 require_(typeof month==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month),'Invalid report month.');const book=spreadsheet_(),layout=monthlyReportGrid_(month,reportRows_('dailyReports'),rows_('employees'),reportRows_('reportComments'));let sheet=book.getSheetByName(name);
 if(sheet)require_(sheet.getRange(1,1,1,1).getValues()[0][0]===layout.title,'An unrelated tab already uses '+name+'. Rename that tab, then sync again.');else sheet=book.insertSheet(name);
 const rowCount=Math.max(layout.grid.length,sheet.getLastRow(),2);if(layout.grid.length>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),layout.grid.length-sheet.getMaxRows());if(sheet.getMaxColumns()<12)sheet.insertColumnsAfter(sheet.getMaxColumns(),12-sheet.getMaxColumns());
 // Full-width merged headings cannot cross a frozen-column boundary.
 sheet.setFrozenColumns(0);
 const area=sheet.getRange(1,1,rowCount,12);area.breakApart();area.clearContent();area.clearFormat();sheet.getRange(1,1,layout.grid.length,12).setValues(layout.grid.map(row=>row.map(value=>cell_(String(value??'')))));
 const body=sheet.getRange(1,1,layout.grid.length,12);body.setFontFamily('Arial').setFontSize(10).setFontColor('#172440').setVerticalAlignment('top').setWrap(true).setBackground('#ffffff');
 sheet.getRange(1,1,1,12).merge().setBackground('#548c3b').setFontColor('#ffffff').setFontSize(16).setFontWeight('bold');sheet.setRowHeight(1,34);sheet.getRange(2,1,1,12).merge().setBackground('#edf4e8').setFontColor('#47613b').setFontSize(10);sheet.setRowHeight(2,30);
 for(const group of layout.sections){sheet.getRange(group.start,1,1,12).merge().setBackground('#b9d8a7').setFontWeight('bold');sheet.setRowHeight(group.start,28);sheet.getRange(group.header,1,1,12).setBackground('#dcebd5').setFontWeight('bold').setBorder(true,true,true,true,true,true,'#9fb494',SpreadsheetApp.BorderStyle.SOLID);sheet.setRowHeight(group.header,30);
 const data=sheet.getRange(group.first,1,group.count,12);data.setBorder(true,true,true,true,true,true,'#d7dfd3',SpreadsheetApp.BorderStyle.SOLID);sheet.getRange(group.first,1,group.count,1).setBackground('#eef5e9').setFontWeight('bold');for(let index=0;index<group.count;index++){const status=layout.grid[group.first-1+index][4];sheet.getRange(group.first+index,5,1,1).setBackground(status==='Completed'?'#e3f2df':status==='Blocked'?'#fce3e7':'#fff2d5');}sheet.setRowHeights(group.first,group.count,64);}
 sheet.setFrozenRows(2);sheet.setHiddenGridlines(true);[110,260,220,220,125,220,180,280,240,260,150,260].forEach((width,index)=>sheet.setColumnWidth(index+1,width));
 return {ok:true,name};
 }catch(error){console.error('Monthly work Sheet sync failed: '+error.message);try{audit_(actor,'dailyReportSheetSyncFailed',name);}catch{}return {ok:false,name,error:error.message||'Monthly Sheet could not be updated.'};}
}


// Server-owned inbox. All callers hold the script lock; browser refreshes never create events.
const notificationCollections_=['tasks','projects','leaves','announcements','employees','attendance','messages'];
function append_(k,r){appendRaw_(k,r);if(notificationCollections_.includes(k))queueRecordNotification_(k,r);}
function update_(k,r){
 const before=notificationCollections_.includes(k)?rows_(k).find(row=>row.id===r.id):null;
 updateRaw_(k,r);
 if(before&&SCHEMA[k].some(key=>String(before[key]??'')!==String(r[key]??'')))queueRecordNotification_(k,r,before);
}
function ensureNotificationSheets_(){for(const name of ['notificationEvents','notifications'])ensureReportSheet_(name);}
function notificationTeamIds_(u){return new Set(u.role==='Team Leader'?reportTeam_(u).map(e=>e.id):[u.id]);}
function notificationRecordVisible_(u,k,r){
 if(!r)return false;
 if(k==='meetings')return meetingArray_(r.invitedEmployeeIds).includes(u.id)||['Admin','HR'].includes(u.role)&&r.createdBy===u.id||isCoreMeeting_(r)&&['Admin','HR'].includes(u.role);
 if(k==='messages')return r.recipientId===u.id;
 if(k==='attendance'||k==='punchReminder')return r.employeeId===u.id;
 if(['Admin','HR'].includes(u.role))return true;
 const ids=notificationTeamIds_(u);
 if(k==='announcements')return true;
 if(k==='employees')return ids.has(r.id);
 if(k==='tasks')return ids.has(r.assignee)||u.role==='Team Leader'&&canManageTask_(u,r);
 if(k==='projects')return r.owner===u.id||rows_('tasks').some(t=>t.projectId===r.id&&ids.has(t.assignee));
 if(k==='leaves')return ids.has(r.employeeId)||r.approverId===u.id||r.submittedBy===u.id;
 if(k==='dailyReports')return ids.has(r.employeeId);
 if(k==='reportComments'){const report=reportRows_('dailyReports').find(x=>x.id===r.reportId);return report&&ids.has(report.employeeId);}
 return k==='reportReminder'&&r.employeeId===u.id;
}
function notificationMessage_(k,r){
 if(k==='messages')return r._birthdayWish?'Birthday wishes from '+(rows_('employees').find(e=>e.id===r.senderId)?.name||'your HR team'):'New message from '+(rows_('employees').find(e=>e.id===r.senderId)?.name||'a teammate');
 if(k==='meetings')return 'Urgent meeting: '+r.title+' at '+meetingTime_(r.time,r.timeZone);
 if(k==='attendance')return r.checkOut?'Punch-out saved successfully ('+r.date+').':'Punch-in saved successfully ('+r.date+').';
 if(k==='punchReminder')return r.kind==='in'?'Punch-in reminder: your workday has started. Please punch in.':'Punch-out reminder: your workday is ending. Please punch out when you finish.';
 if(k==='tasks')return r._changeKind==='reassigned'?'Task reassigned: '+r.title:r._changeKind==='assigned'?'Task assigned: '+r.title:r._changeKind==='status'?'Task status changed: '+r.title+' ('+r.status+')':'Task updated: '+r.title;
 if(k==='projects')return 'Project: '+r.name+' ('+r.status+')';
 if(k==='leaves')return 'Leave / WFH request updated ('+r.status+')';
 if(k==='announcements')return 'Announcement: '+r.title;
 if(k==='employees')return r.name+': '+r.role+', '+r.status;
 if(k==='reportComments')return 'New comment on your daily work report';
 if(k==='reportReminder')return 'Your daily work report is pending ('+r.date+'). Please submit before EOD.';
 return 'Daily work report updated ('+r.date+')';
}
function queueRecordNotification_(k,r,before=null){
 // Notification failures cannot roll back or turn an already saved record into a failed response.
 try{
 if(k==='employees'&&before&&!['role','status','department','designation','reportingManagerId','employeeCode','email'].some(key=>String(before[key]||'')!==String(r[key]||'')))return;
 if(k==='messages'&&before)return;
 ensureNotificationSheets_();
 const changeKind=k==='tasks'?(!before?'assigned':before.assignee!==r.assignee?'reassigned':before.status!==r.status?'status':'updated'):!before?'created':'updated';
 const record={...r,_changeKind:changeKind,_actor:notificationActor_||''};if(k==='employees')delete record.dateOfBirth;
 const latest=rows_('notificationEvents').filter(e=>e.collection===k&&e.recordId===r.id).slice(-1)[0];
 if(latest&&latest.record===JSON.stringify(record))return;
 const recipients=(k==='messages'?[r.recipientId]:k==='attendance'?[r.employeeId]:rows_('employees').filter(u=>u.status==='Active'&&notificationRecordVisible_(u,k,r)).map(u=>u.id)).filter(id=>id!==notificationActor_||k==='attendance');
 if(!recipients.length)return;
 const id=digest_(k+':'+r.id+':'+(latest?.id||'first')+':'+JSON.stringify(record));
 appendRaw_('notificationEvents',{id,collection:k,recordId:r.id,record:JSON.stringify(record),recipients:JSON.stringify([...new Set(recipients)]),created:new Date().toISOString(),delivered:''});
 }catch(error){console.error('Notification queue failed for '+k+':'+r.id+': '+error.message);}
}
function deliverNotifications_(){
 ensureNotificationSheets_();const existing=new Set(rows_('notifications').map(n=>n.id));
 for(const event of rows_('notificationEvents').filter(e=>!e.delivered)){
  try{
   const record=JSON.parse(event.record);
   for(const recipientId of JSON.parse(event.recipients)){
    const id=digest_(event.id+':'+recipientId);if(existing.has(id))continue;
    appendRaw_('notifications',{id,eventId:event.id,recipientId,collection:event.collection,recordId:event.recordId,message:notificationMessage_(event.collection,record),created:event.created,readAt:'',dismissedAt:'',deliveredAt:''});existing.add(id);
   }
   updateRaw_('notificationEvents',{...event,delivered:new Date().toISOString()});
  }catch(error){console.error('Notification delivery pending: '+event.id);}
 }
}
function currentNotificationRecord_(n){
 if(['reportReminder','punchReminder'].includes(n.collection)){const e=rows_('notificationEvents').find(e=>e.id===n.eventId);return e?JSON.parse(e.record):null;}
 return rows_(n.collection).find(r=>r.id===n.recordId);
}
function notificationAllowed_(u,n){
 if(n.recipientId!==u.id)return false;
 if(n.collection==='punchReminder'){const reminder=currentNotificationRecord_(n);if(!reminder||!punchReminderPending_(u,reminder))return false;}
 if(n.collection==='reportReminder'){const record=currentNotificationRecord_(n);if(!record||!reportExpectedDay_(u,record.date,leavePolicy_(),rows_('leaves'))||reportRows_('dailyReports').some(r=>r.employeeId===u.id&&r.date===record.date))return false;}
 const record=currentNotificationRecord_(n);
 // Deleted records retain the recipient receipt, but never return the old record payload.
 return !record||notificationRecordVisible_(u,n.collection,record);
}
function notificationUrgent_(n){if(!n||n.collection!=='meetings'||n.readAt)return false;const event=rows_('notificationEvents').find(item=>item.id===n.eventId);let record=null;try{record=event?JSON.parse(event.record):null;}catch{}return !!(record&&(record._urgent||record.urgent===true||String(record.urgent).toLowerCase()==='true'));}
function notificationsAction_(u,action,p){
 ensureNotificationSheets_();deliverNotifications_();
 const limit=p.limit===undefined?50:p.limit,cursor=p.cursor||null;
 require_(Number.isInteger(limit)&&limit>=1&&limit<=100,'Choose a page size between 1 and 100.');
 require_(!cursor||typeof cursor==='object'&&!Array.isArray(cursor)&&Object.keys(cursor).every(k=>['created','id'].includes(k))&&typeof cursor.created==='string'&&cursor.created.length<=35&&Number.isFinite(Date.parse(cursor.created))&&typeof cursor.id==='string'&&/^[a-f0-9]{64}$/.test(cursor.id),'Invalid notification page.');
 require_(p.popupIds===undefined||Array.isArray(p.popupIds)&&p.popupIds.length<=100&&p.popupIds.every(id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)),'Invalid popup selection.');
 const own=rows_('notifications').filter(n=>notificationAllowed_(u,n));
 if(action==='notificationOpen'){
  const n=own.find(n=>n.id===p.id);require_(n,'Notification unavailable.');
  const record=currentNotificationRecord_(n);require_(record&&record.status!=='Deleted','This item has been deleted or is no longer available.');
  if(['reportReminder','punchReminder'].includes(n.collection))return {collection:n.collection,record};
  require_(notificationRecordVisible_(u,n.collection,record),'This item is no longer available to your account.');
  if(n.collection==='reportComments'){const report=reportRows_('dailyReports').find(r=>r.id===record.reportId);require_(report&&notificationRecordVisible_(u,'dailyReports',report),'This report has been deleted or is no longer available.');return {collection:'dailyReports',record:report};}
  return {collection:n.collection,record};
 }
 const now=new Date().toISOString();
 if(action==='notificationRead'||action==='notificationDismiss'){
  require_(p.all===true||Array.isArray(p.ids)&&p.ids.length<=500,'Select notifications.');
  if(p.all!==true)require_(p.ids.every(id=>own.some(n=>n.id===id)),'Notification unavailable.');
  for(const n of own.filter(n=>p.all===true||p.ids.includes(n.id)))updateRaw_('notifications',{...n,readAt:n.readAt||now,dismissedAt:action==='notificationDismiss'?now:n.dismissedAt});
 }
 const visible=rows_('notifications').filter(n=>notificationAllowed_(u,n)&&!n.dismissedAt).sort((a,b)=>Number(notificationUrgent_(b))-Number(notificationUrgent_(a))||b.created.localeCompare(a.created)||b.id.localeCompare(a.id));
 require_(p.claimPopups===undefined||typeof p.claimPopups==='boolean','Invalid popup request.');
 const capacity=Math.min(5,Math.max(0,100-(p.popupIds||[]).length));
 const fresh=action==='notificationSnapshot'&&p.claimPopups!==false?visible.filter(n=>!n.deliveredAt&&!n.readAt).slice(0,capacity):[];
 for(const n of fresh)updateRaw_('notifications',{...n,deliveredAt:now});
 const pages={tasks:'Tasks',projects:'Projects',leaves:'Leave requests',announcements:'Announcements',employees:'Employees',dailyReports:'Daily Work Report',reportComments:'Daily Work Report',reportReminder:'Daily Work Report',attendance:'Attendance',punchReminder:'Attendance',messages:'Messages',meetings:'Meetings'};
 const events=new Map(rows_('notificationEvents').map(e=>[e.id,e]));
 const present=n=>{let record;try{record=JSON.parse(events.get(n.eventId)?.record||'null');}catch{}return {id:n.id,message:record?notificationMessage_(n.collection,record):'Workspace update',title:record&&n.collection==='meetings'?record.title:'',urgent:!!(record&&(record._urgent||record.urgent)),time:n.created,read:!!n.readAt,page:pages[n.collection],collection:n.collection,recordId:n.recordId};};
 const remaining=visible.filter(n=>!cursor||n.created<cursor.created||n.created===cursor.created&&n.id<cursor.id),page=remaining.slice(0,limit),last=page.slice(-1)[0];
 return {unread:visible.filter(n=>!n.readAt).length,items:page.map(present).sort((a,b)=>Number(b.urgent&&!b.read)-Number(a.urgent&&!a.read)||b.time.localeCompare(a.time)),freshItems:fresh.map(present),freshIds:fresh.map(n=>n.id),activePopupIds:visible.filter(n=>!n.readAt&&(p.popupIds||[]).includes(n.id)).map(n=>n.id),nextCursor:remaining.length>limit?{created:last.created,id:last.id}:null};
}
function reportReminderSchedule_(){
 const props=PropertiesService.getScriptProperties(),eod=props.getProperty('REPORT_EOD_TIME')||'18:30',lead=Number(props.getProperty('REPORT_REMINDER_MINUTES')||'30');
 require_(/^([01]\d|2[0-3]):[0-5]\d$/.test(eod)&&Number.isInteger(lead)&&lead>=5&&lead<=180,'Configure REPORT_EOD_TIME (HH:mm) and REPORT_REMINDER_MINUTES (5-180).');
 const [h,m]=eod.split(':').map(Number);require_(h*60+m>=lead,'Reminder must fall on the same IST day.');return {end:h*60+m,start:h*60+m-lead};
}
// Run once from the Apps Script editor after deploying; safe to rerun without duplicate triggers.
function installNotificationSchedule_(){
 reportReminderSchedule_();punchSchedule_();const handler='processNotificationSchedule_';
 const triggers=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()===handler);
 if(!triggers.length)ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).inTimezone('Asia/Kolkata').create();
 for(const extra of triggers.slice(1))ScriptApp.deleteTrigger(extra);
}
function processNotificationSchedule_(){
 const lock=LockService.getScriptLock();lock.waitLock(30000);requestBook_=null;requestRows_={};notificationActor_=null;
 try{
  const organizations=activeOrganizations_(),failures=[];let processed=0;
  for(const organization of organizations){
   try{require_(organization.id&&organization.spreadsheetId,'An Active organization is missing its ID or spreadsheet ID.');withOrganizationContext_(organization,processNotificationScheduleForCurrentOrganization_);processed++;}
   catch(error){failures.push(organization.id||'unknown');console.error('Scheduled work failed for organization '+(organization.id||'unknown')+'.');}
  }
  return {organizationsProcessed:processed,organizationsFailed:failures};
 }finally{requestBook_=null;requestRows_=null;notificationActor_=null;requestOrganization_=null;lock.releaseLock();}
}
function processNotificationScheduleForCurrentOrganization_(){
 retryOrganizationMeetings_();
 ensureNotificationSheets_();const now=new Date(),day=Utilities.formatDate(now,'Asia/Kolkata','yyyy-MM-dd'),clock=Utilities.formatDate(now,'Asia/Kolkata','HH:mm').split(':').map(Number),minutes=clock[0]*60+clock[1],schedule=reportReminderSchedule_();
 if(minutes>=schedule.start&&minutes<schedule.end){
  const policy=leavePolicy_(),leaves=rows_('leaves'),reports=reportRows_('dailyReports'),events=new Set(rows_('notificationEvents').map(e=>e.id));
  for(const employee of rows_('employees')){
   const id='reportReminder:'+employee.id+':'+day;
   if(events.has(id)||!reportExpectedDay_(employee,day,policy,leaves)||reports.some(r=>r.employeeId===employee.id&&r.date===day))continue;
   const record={id,employeeId:employee.id,date:day};
   appendRaw_('notificationEvents',{id,collection:'reportReminder',recordId:id,record:JSON.stringify(record),recipients:JSON.stringify([employee.id]),created:now.toISOString(),delivered:''});events.add(id);
  }
 }
 queuePunchReminders_(day,minutes,now);deliverNotifications_();
 return {processed:true};
}

function punchSchedule_(){
 const props=PropertiesService.getScriptProperties(),parse=(key,fallback)=>{const value=props.getProperty(key)||fallback;require_(/^([01]\d|2[0-3]):[0-5]\d$/.test(value),'Configure '+key+' as HH:mm in IST.');const parts=value.split(':').map(Number);return parts[0]*60+parts[1];};
 const start=parse('PUNCH_IN_TIME','09:30'),end=parse('PUNCH_OUT_TIME','18:30');require_(end>start,'Punch-out time must follow punch-in time.');return {start,end};
}
function punchReminderPending_(u,r){
 if(r.date!==Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd')||!reportExpectedDay_(u,r.date,leavePolicy_(),rows_('leaves')))return false;
 const attendance=rows_('attendance').filter(a=>a.employeeId===u.id&&a.date===r.date);
 return r.kind==='in'?!attendance.some(a=>a.checkIn):attendance.some(a=>a.checkIn&&!a.checkOut);
}
function queuePunchReminders_(day,minutes,now){
 const schedule=punchSchedule_(),events=new Set(rows_('notificationEvents').map(e=>e.id));
 const kind=minutes>=schedule.start&&minutes<Math.min(schedule.start+30,schedule.end)?'in':minutes>=schedule.end&&minutes<Math.min(schedule.end+30,1440)?'out':'';
 if(!kind)return;
 for(const employee of rows_('employees')){
  const id='punchReminder:'+kind+':'+employee.id+':'+day,record={id,employeeId:employee.id,date:day,kind};
  if(events.has(id)||!punchReminderPending_(employee,record))continue;
  appendRaw_('notificationEvents',{id,collection:'punchReminder',recordId:id,record:JSON.stringify(record),recipients:JSON.stringify([employee.id]),created:now.toISOString(),delivered:''});events.add(id);
 }
}

function readMessageNotification_(employeeId,messageId){
 try{ensureNotificationSheets_();deliverNotifications_();for(const n of rows_('notifications').filter(n=>n.recipientId===employeeId&&n.collection==='messages'&&n.recordId===messageId&&!n.readAt))updateRaw_('notifications',{...n,readAt:new Date().toISOString()});}catch(error){console.error('Message notification receipt pending: '+messageId);}
}
