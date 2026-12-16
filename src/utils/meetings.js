const weekdayNumbers={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6};
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const dateFormatterOptions={year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'};

export function isValidTimeZone(timeZone){
 if(typeof timeZone!=='string'||!timeZone.trim())return false;
 try{new Intl.DateTimeFormat('en',{timeZone}).format(new Date());return true;}
 catch{return false;}
}

export function isValidMeetingUrl(value){
 try{
  const url=new URL(String(value||'').trim());
  if(url.protocol!=='https:'||url.username||url.password)return false;
  const hostname=url.hostname.toLowerCase().replace(/\.$/,'');
  return hostname==='meet.google.com'||hostname==='zoom.us'||hostname.endsWith('.zoom.us')||
   hostname==='teams.microsoft.com'||hostname.endsWith('.teams.microsoft.com');
 }catch{return false;}
}

export function isCoreOrganizationMeeting(meeting){
 const key=String(meeting?.key||'').toLowerCase();
 return ['morning','eod'].includes(key)||/(?:^|-)morning$|(?:^|-)eod$/i.test(String(meeting?.id||''));
}

export function isMeetingLinkPending(meeting){
 return isCoreOrganizationMeeting(meeting)&&meeting?.enabled===true&&!isValidMeetingUrl(meeting?.url);
}

export function validateMeeting(meeting){
 if(!String(meeting?.title||'').trim())return 'Enter a meeting title.';
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(meeting?.time||'')))return 'Enter a valid meeting time.';
 if(!Array.isArray(meeting?.daysOfWeek)||!meeting.daysOfWeek.length||meeting.daysOfWeek.some(day=>!Number.isInteger(day)||day<0||day>6)){
  return 'Choose at least one meeting day.';
 }
 if(!isValidTimeZone(meeting?.timeZone))return 'Enter a valid IANA time zone.';
 const requiresUrl=!isCoreOrganizationMeeting(meeting);
 if((requiresUrl&&!String(meeting?.url||'').trim())||(meeting?.url&&!isValidMeetingUrl(meeting.url)))return 'Use an HTTPS URL from meet.google.com, zoom.us, or teams.microsoft.com.';
 if(meeting.departments!==undefined&&(!Array.isArray(meeting.departments)||meeting.departments.some(department=>typeof department!=='string'))){
  return 'Choose valid department visibility.';
 }
 return '';
}

function localDateParts(date,timeZone){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{...dateFormatterOptions,weekday:'short',timeZone}).formatToParts(date).map(part=>[part.type,part.value]));
 return {
  date:`${parts.year}-${parts.month}-${parts.day}`,
  weekday:weekdayNumbers[parts.weekday],
  year:Number(parts.year),month:Number(parts.month),day:Number(parts.day),
  hour:Number(parts.hour),minute:Number(parts.minute)
 };
}

function addDays(date,offset){
 const [year,month,day]=date.split('-').map(Number);
 return new Date(Date.UTC(year,month-1,day+offset)).toISOString().slice(0,10);
}

function zonedDateTimeToDate(date,time,timeZone){
 const [year,month,day]=date.split('-').map(Number);
 const [hour,minute]=time.split(':').map(Number);
 const target=Date.UTC(year,month-1,day,hour,minute);
 let candidate=target;
 for(let attempt=0;attempt<5;attempt++){
  const parts=localDateParts(new Date(candidate),timeZone);
  const actual=Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute);
  const difference=target-actual;
  if(difference===0)return new Date(candidate);
  candidate+=difference;
 }
 return null;
}

function formatTimeInZone(instant,timeZone){
 return new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(instant);
}

function shortTimeZoneName(date,timeZone){
 if(timeZone==='Asia/Kolkata')return 'IST';
 return new Intl.DateTimeFormat('en',{timeZone,timeZoneName:'short'}).formatToParts(date).find(part=>part.type==='timeZoneName')?.value||timeZone;
}

export function getMeetingsForToday(meetings,{
 now=new Date(),organizationTimeZone='Asia/Kolkata',workingDays=[1,2,3,4,5],holidays=[],department='',canSeeAll=false
}={}){
 if(!isValidTimeZone(organizationTimeZone))return [];
 const today=localDateParts(now,organizationTimeZone);
 const workdaySet=new Set((Array.isArray(workingDays)?workingDays:[]).map(Number));
 if(!workdaySet.has(today.weekday)||(Array.isArray(holidays)&&holidays.includes(today.date)))return [];
 const meetingList=Array.isArray(meetings)?meetings:[];
 return meetingList.flatMap(meeting=>{
  const linkPending=isMeetingLinkPending(meeting);
  if(meeting.enabled!==true||(!isValidMeetingUrl(meeting.url)&&!linkPending))return [];
  const timeZone=meeting.timeZone||organizationTimeZone;
  if(!isValidTimeZone(timeZone)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(meeting.time||'')))return [];
  if(!isCoreOrganizationMeeting(meeting)&&Array.isArray(meeting.departments)&&meeting.departments.length&&!canSeeAll&&!meeting.departments.includes(department))return [];
  const days=new Set((Array.isArray(meeting.daysOfWeek)?meeting.daysOfWeek:[]).map(Number));
  for(let offset=-2;offset<=2;offset++){
   const localDate=addDays(today.date,offset);
   const [year,month,day]=localDate.split('-').map(Number);
   if(!days.has(new Date(Date.UTC(year,month-1,day)).getUTCDay()))continue;
   const instant=zonedDateTimeToDate(localDate,meeting.time,timeZone);
   if(!instant||localDateParts(instant,organizationTimeZone).date!==today.date)continue;
   return [{
    ...meeting,
    linkPending,
    displayTime:formatTimeInZone(instant,organizationTimeZone),
    displayTimeZone:shortTimeZoneName(instant,organizationTimeZone)
   }];
  }
  return [];
 });
}

export function getMeetingEmptyState(canManage,hasMeetings=false){
 return {
  message:hasMeetings?'No meetings scheduled for today.':'No meetings set up yet.',
  action:!hasMeetings&&canManage?'Add meeting':null
 };
}

export function meetingPlatform(url){
 if(!isValidMeetingUrl(url))return '';
 const hostname=new URL(url).hostname.toLowerCase();
 if(hostname==='meet.google.com')return 'Google Meet';
 if(hostname==='zoom.us'||hostname.endsWith('.zoom.us'))return 'Zoom';
 return 'Microsoft Teams';
}

export function meetingHost(url){
 return isValidMeetingUrl(url)?new URL(url).hostname:'';
}

export function meetingCode(url){
 if(!isValidMeetingUrl(url))return '';
 const parsed=new URL(url);
 return parsed.pathname.split('/').filter(Boolean).pop()||parsed.hostname;
}

export function meetingDaysLabel(days){
 return (days||[]).map(Number).filter(day=>day>=0&&day<=6).sort((a,b)=>a-b).map(day=>weekdays[day]).join(', ');
}
