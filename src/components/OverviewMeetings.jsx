import React,{useEffect,useState} from 'react';
import {ArrowUpRight,Link2,Moon,Sun,Video} from 'lucide-react';
import {listMeetings} from '../data/organizationApi.js';
import {usePreferences} from './PreferencesProvider.jsx';
import {getMeetingEmptyState,getMeetingsForToday,meetingCode,meetingDaysLabel,meetingHost,meetingPlatform} from '../utils/meetings.js';
import '../styles/meetings.css';

export default function OverviewMeetings({organization,employee,role,setPage}){
 const {t}=usePreferences();
 const organizationId=organization?.id||'teampulse-default';
 const [meetings,setMeetings]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{
  let active=true;
  setLoading(true);setError('');setMeetings([]);
  listMeetings(organizationId).then(items=>{if(active)setMeetings(items);})
   .catch(err=>{if(active)setError(err.message);})
   .finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[organizationId]);
 if(loading)return null;
 const canManage=['Admin','HR'].includes(role);
 const visibleMeetings=getMeetingsForToday(meetings,{
  organizationTimeZone:organization?.timezone||'Asia/Kolkata',
  workingDays:organization?.workingDays||[1,2,3,4,5],
  holidays:organization?.holidays||[],
  department:employee?.department||'',
  canSeeAll:canManage
 });
 const empty=getMeetingEmptyState(canManage,meetings.length>0);
 return <div className="overviewmeetings">
  {error?<section className="panel meetingempty" role="alert">{t(error)}</section>:visibleMeetings.length?visibleMeetings.map((meeting,index)=>{
   const Icon=index%2?Moon:Sun;
   const platform=meetingPlatform(meeting.url),host=meetingHost(meeting.url);
   return <section className={'panel meetingcard '+(index%2?'evening':'morning')} key={meeting.id} aria-label={t(meeting.title)}>
    <div className="meetingheading"><span className="meetingillustration"><Icon size={24} aria-hidden="true"/></span><span className="meetingplatform"><Video size={14} aria-hidden="true"/>{t(platform)}</span></div>
    <div className="meetingbody"><p className="meetingeyebrow">{t(meeting.eyebrow||meetingDaysLabel(meeting.daysOfWeek))}</p><h3>{meeting.title}</h3><p className="meetingdescription">{t(meeting.description||'Recurring organization meeting')}</p><p className="meetingtime"><time>{meeting.displayTime}</time><span>{meeting.displayTimeZone}<small>{t('Meeting time')}</small></span></p></div>
    <div className="meetingfooter"><a className="meetinglink" href={meeting.url} target="_blank" rel="noopener noreferrer" aria-label={t('Open {title} meeting link',{title:meeting.title})}><Link2 size={15} aria-hidden="true"/><span>{meetingCode(meeting.url)}<small>{host}</small></span></a><a className="primary meetingjoin" href={meeting.url} target="_blank" rel="noopener noreferrer" aria-label={t('Join {title}',{title:meeting.title})}>{t('Join meeting')}<ArrowUpRight size={17} aria-hidden="true"/></a></div>
   </section>;
  }):<section className="panel meetingempty"><p>{t(empty.message)}</p>{empty.action&&<button className="primary" onClick={()=>setPage('Settings')}>{t(empty.action)}</button>}</section>}
 </div>;
}
