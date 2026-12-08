import React,{useEffect,useState} from 'react';
import {Edit2,Plus,Save,Trash2,X} from 'lucide-react';
import {useOrganization} from './OrganizationProvider.jsx';
import {usePreferences} from './PreferencesProvider.jsx';
import {deleteMeeting,listMeetings,saveMeeting} from '../data/organizationApi.js';
import {meetingDaysLabel,validateMeeting} from '../utils/meetings.js';

const days=[['Monday',1],['Tuesday',2],['Wednesday',3],['Thursday',4],['Friday',5],['Saturday',6],['Sunday',0]];
function newMeeting(organization){
 return {title:'',description:'',time:'09:00',daysOfWeek:[1,2,3,4,5],timeZone:organization.timezone||'Asia/Kolkata',url:'',departments:[],enabled:true};
}

export default function OrganizationMeetingsSettings(){
 const {organization}=useOrganization();
 const {t}=usePreferences();
 const [meetings,setMeetings]=useState([]),[draft,setDraft]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  setLoading(true);setError('');setDraft(null);
  listMeetings(organization.id).then(items=>{if(active)setMeetings(items);})
   .catch(err=>{if(active)setError(err.message);})
   .finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[organization.id]);
 const startNew=()=>{setError('');setDraft(newMeeting(organization));};
 const startEdit=meeting=>{setError('');setDraft({...meeting,daysOfWeek:[...(meeting.daysOfWeek||[])],departments:[...(meeting.departments||[])],timeZone:meeting.timeZone||organization.timezone||'Asia/Kolkata'});};
 const updateDraft=(key,value)=>setDraft(current=>({...current,[key]:value}));
 async function save(event){
  event.preventDefault();
  if(!draft||busy)return;
  const validationError=validateMeeting(draft);
  if(validationError){setError(validationError);return;}
  setBusy(true);setError('');
  try{
   const saved=await saveMeeting(organization.id,draft);
   setMeetings(current=>draft.id?current.map(item=>item.id===saved.id?saved:item):[...current,saved]);
   setDraft(null);
  }catch(err){setError(err.message);}
  finally{setBusy(false);}
 }
 async function toggle(meeting){
  setBusy(true);setError('');
  try{
   const saved=await saveMeeting(organization.id,{...meeting,enabled:!meeting.enabled});
   setMeetings(current=>current.map(item=>item.id===saved.id?saved:item));
  }catch(err){setError(err.message);}
  finally{setBusy(false);}
 }
 async function remove(meeting){
  if(!window.confirm(t('Delete this meeting?')))return;
  setBusy(true);setError('');
  try{
   await deleteMeeting(organization.id,meeting.id);
   setMeetings(current=>current.filter(item=>item.id!==meeting.id));
   if(draft?.id===meeting.id)setDraft(null);
  }catch(err){setError(err.message);}
  finally{setBusy(false);}
 }
 return <section className="panel meetingsettings" aria-labelledby="meetings-settings-title">
  <div className="panelhead"><div><h3 id="meetings-settings-title">{t('Meetings')}</h3><p>{t('Manage recurring meetings for this organization.')}</p></div><button type="button" className="primary" onClick={startNew}><Plus size={15}/>{t('Add meeting')}</button></div>
  {error&&<p className="error" role="alert">{t(error)}</p>}
  {loading?<p className="meeting-settings-empty" role="status">{t('Loading meetings...')}</p>:error?null:meetings.length===0?<p className="meeting-settings-empty">{t('No meetings configured.')}</p>:<div className="meeting-settings-list">{meetings.map(meeting=><article className="meeting-settings-row" key={meeting.id}>
   <div><strong>{meeting.title}</strong>{meeting.description&&<p>{meeting.description}</p>}<p>{meeting.time} · {meetingDaysLabel(meeting.daysOfWeek)} · {meeting.timeZone}</p><small>{meeting.enabled?t('Enabled'):t('Disabled')} · {meeting.departments?.length?meeting.departments.join(', '):t('All departments')}</small></div>
   <div className="meeting-settings-actions"><button type="button" disabled={busy} onClick={()=>startEdit(meeting)}><Edit2 size={14}/>{t('Edit')}</button><button type="button" disabled={busy} onClick={()=>toggle(meeting)}>{meeting.enabled?t('Disable'):t('Enable')}</button><button type="button" disabled={busy} aria-label={t('Delete meeting: {title}',{title:meeting.title})} onClick={()=>remove(meeting)}><Trash2 size={14}/>{t('Delete')}</button></div>
  </article>)}</div>}
  {draft&&<form className="meeting-settings-form" onSubmit={save}>
   <div className="meeting-settings-form-heading"><h4>{t(draft.id?'Edit meeting':'Add meeting')}</h4><button type="button" aria-label={t('Cancel meeting edit')} onClick={()=>setDraft(null)}><X size={15}/>{t('Cancel')}</button></div>
   <label>{t('Meeting title')}<input required maxLength={100} value={draft.title} onChange={event=>updateDraft('title',event.target.value)}/></label>
   <label>{t('Description')}<textarea maxLength={240} rows={3} value={draft.description||''} onChange={event=>updateDraft('description',event.target.value)}/></label>
   <div className="meeting-settings-fields"><label>{t('Time')}<input type="time" required value={draft.time} onChange={event=>updateDraft('time',event.target.value)}/></label><label>{t('IANA time zone')}<input required value={draft.timeZone} onChange={event=>updateDraft('timeZone',event.target.value)} placeholder="Asia/Kolkata"/></label></div>
   <fieldset className="meeting-settings-days"><legend>{t('Days of week')}</legend><div>{days.map(([label,value])=><label key={value}><input type="checkbox" checked={draft.daysOfWeek.includes(value)} onChange={event=>updateDraft('daysOfWeek',event.target.checked?[...draft.daysOfWeek,value]:draft.daysOfWeek.filter(day=>day!==value))}/>{t(label)}</label>)}</div></fieldset>
   <label>{t('Meeting URL')}<input type="url" required value={draft.url} onChange={event=>updateDraft('url',event.target.value)} placeholder="https://meet.google.com/..."/></label>
   <label>{t('Department visibility')}<input value={draft.departments.join(', ')} onChange={event=>updateDraft('departments',event.target.value.split(',').map(value=>value.trim()).filter(Boolean))} placeholder={t('All departments')}/><small>{t('Leave blank to show this meeting to everyone.')}</small></label>
   <label className="meeting-settings-enabled"><input type="checkbox" checked={draft.enabled} onChange={event=>updateDraft('enabled',event.target.checked)}/>{t('Meeting enabled')}</label>
   <button className="primary" disabled={busy}><Save size={15}/>{t(busy?'Saving...':'Save meeting')}</button>
  </form>}
 </section>;
}
