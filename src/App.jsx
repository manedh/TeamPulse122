import useMessageAlerts from './hooks/useMessageAlerts.js';
import WorkModeDialog from './components/WorkModeDialog.jsx';
import DailyWorkReport from './pages/DailyWorkReport.jsx';
import Meetings from './pages/Meetings.jsx';
import LeaveEditor from './components/LeaveEditor.jsx';
import {usePreferences} from './components/PreferencesProvider.jsx';
import {useOrganization} from './components/OrganizationProvider.jsx';
import DemoBadge from './components/DemoBadge.jsx';
import PreferencesControls from './components/PreferencesControls.jsx';
import TaskAttachments from './components/TaskAttachments.jsx';
import {taskStatuses,taskStatus,completedTask} from './utils/tasks.js';
import RecordActions from './components/RecordActions.jsx';
import RecordEditor from './components/RecordEditor.jsx';
import NotificationCenter from './components/NotificationCenter.jsx';
import {departments} from './data/departments.js';
import Overview from './pages/Overview.jsx';
import Tasks from './pages/Tasks.jsx';
import Messages from './pages/Messages.jsx';
import Employees from './pages/Employees.jsx';
import Projects from './pages/Projects.jsx';
import Attendance from './pages/Attendance.jsx';
import LeaveRequests from './pages/LeaveRequests.jsx';
import LeaveReport from './pages/LeaveReport.jsx';
import Announcements from './pages/Announcements.jsx';
import SettingsPage from './pages/Settings.jsx';
import {time} from './utils/format.js';
import useAttendanceRefresh from './hooks/useAttendanceRefresh.js';
import {attendanceForDay,indiaDate,mergeAttendance} from './utils/attendance.js';
import React,{useState,useEffect,useRef} from 'react';
import './styles/skeleton.css';

import{LayoutDashboard,ClipboardList,MessageCircle,Users,FolderKanban,CheckSquare,Clock,CalendarDays,Megaphone,Settings,Search,Plus,ArrowUpRight,ChevronRight,LogOut,Menu,Activity,Check,X,AlertTriangle,Building2}from'lucide-react';
import{emptyData,today,hasSession,setSession,request}from'./data/client.js';
import{getOrganizationWorkspace}from'@organization-api';
import {captureLocation,locationMessage} from './utils/location.js';
import Login from './pages/Login.jsx';
import LegalPage from './pages/LegalPage.jsx';
import AuditLog from './pages/AuditLog.jsx';
import OrganizationStatus from './pages/OrganizationStatus.jsx';
import {useLayoutEffect} from 'react';
import {applyBrandTokens,normalizeOrganizationBranding} from './utils/organizationBranding.js';
const sections=[['Overview',LayoutDashboard],['Employees',Users],['Messages',MessageCircle],['Meetings',CalendarDays],['Projects',FolderKanban],['Tasks',CheckSquare],['Attendance',Clock],['Daily Work Report',ClipboardList],['Leave requests',CalendarDays],['Leave Report',ClipboardList],['Announcements',Megaphone],['Settings',Settings]];
const pageRoutes = {
 Overview:'/dashboard', Employees:'/employees', Messages:'/messages', Meetings:'/meetings',
 Projects:'/projects', Tasks:'/tasks', Attendance:'/attendance',
 'Daily Work Report':'/daily-work-report', 'Leave requests':'/leave-requests',
 'Leave Report':'/leave-report',
 Announcements:'/announcements', Settings:'/settings','Audit log':'/audit-log',
 'Terms of Service':'/terms','Privacy Policy':'/privacy','Refund Policy':'/refund','Cookie Policy':'/cookies','Acceptable Use Policy':'/acceptable-use'
};
function getPageFromUrl(){
 const path=window.location.pathname.replace(/\/$/,'');
 if(path==='/policies')return 'Refund Policy';
 return Object.keys(pageRoutes).find(page=>pageRoutes[page]===path)||'Overview';
}
function isLeapYear(year){return year%4===0&&(year%100!==0||year%400===0);}
function WorkspaceSkeleton(){return <div className="tp-skeleton-shell" role="status" aria-live="polite" aria-label="Loading your workspace"><aside className="tp-skeleton-sidebar"><span className="tp-skeleton-mark"/><span className="tp-skeleton-line wide"/><span className="tp-skeleton-line short"/><div className="tp-skeleton-workspace"><span className="tp-skeleton-mark small"/><span><i/><i/></span></div><div className="tp-skeleton-nav">{Array.from({length:7},(_,index)=><span key={index}><i/><b/></span>)}</div></aside><main className="tp-skeleton-main"><header><span className="tp-skeleton-line short"/><span className="tp-skeleton-line medium"/></header><section className="tp-skeleton-hero"><div><span className="tp-skeleton-line short"/><span className="tp-skeleton-line wide"/><span className="tp-skeleton-line medium"/></div><span className="tp-skeleton-card"/></section><div className="tp-skeleton-stats">{Array.from({length:4},(_,index)=><span className="tp-skeleton-card" key={index}/>)}</div><div className="tp-skeleton-content"><span className="tp-skeleton-card large"/><span className="tp-skeleton-card"/></div></main></div>}
export default function App({demoSession=null,onSwitchOrganization,onRegisterOrganization,onExitDemo}){
 const {t:translate,language,theme}=usePreferences();
 const {organization,organizations,loading:organizationLoading}=useOrganization();
 const demoOrganization=organization;
 const demoMode=Boolean(demoSession?.activeOrganizationId);
 const initialDemoWorkspace=demoSession?.activeOrganizationId?getOrganizationWorkspace(demoSession):null;
 const[db,setDb]=useState(()=>initialDemoWorkspace?.db||emptyData()),[user,setUser]=useState(()=>initialDemoWorkspace?.user||null),[tenantBranding,setTenantBranding]=useState(()=>initialDemoWorkspace?.organization?{name:initialDemoWorkspace.organization.name,logo:initialDemoWorkspace.organization.logo||''}:null),[page,setPageState]=useState(getPageFromUrl),[search,setSearch]=useState(''),[modal,setModal]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[mobile,setMobile]=useState(false),[notice,setNotice]=useState(''),[loading,setLoading]=useState(()=>!demoMode&&hasSession()),[meetingsTodayCount,setMeetingsTodayCount]=useState(0),[meetingPopupOpen,setMeetingPopupOpen]=useState(false),[notificationPopupOpen,setNotificationPopupOpen]=useState(false);
 const updateMeetingsTodayCount=useRef(value=>setMeetingsTodayCount(value)).current;
 const updateMeetingPopupOpen=useRef(value=>setMeetingPopupOpen(value)).current;
 const updateNotificationPopupOpen=useRef(value=>setNotificationPopupOpen(value)).current;
 const settingsDirty=useRef(false);
 const[settingsLeaveOpen,setSettingsLeaveOpen]=useState(false);
 const settingsLeaveAction=useRef(null),settingsLeaveStay=useRef(null);
 useEffect(()=>{function onSettingsDirty(event){settingsDirty.current=event.detail;}window.addEventListener('teampulse-settings-dirty',onSettingsDirty);return()=>window.removeEventListener('teampulse-settings-dirty',onSettingsDirty);},[]);
 function requestSettingsLeave(onLeave,onStay=()=>{}){if(page!=='Settings'||!settingsDirty.current){onLeave();return true;}settingsLeaveAction.current=onLeave;settingsLeaveStay.current=onStay;setSettingsLeaveOpen(true);return false;}
 function changeOrganization(organizationId){if(organizationId===demoOrganization?.id)return;requestSettingsLeave(()=>{epoch.current++;Promise.resolve(onSwitchOrganization?.(organizationId)).catch(err=>setError(err.message));});}
 function stayOnSettings(){const onStay=settingsLeaveStay.current;settingsLeaveAction.current=null;settingsLeaveStay.current=null;setSettingsLeaveOpen(false);onStay?.();}
 function discardSettingsAndLeave(){const onLeave=settingsLeaveAction.current;settingsLeaveAction.current=null;settingsLeaveStay.current=null;settingsDirty.current=false;setSettingsLeaveOpen(false);onLeave?.();}
 function setPage(nextPage){
  const path=pageRoutes[nextPage];
  if(!path)return;
  const navigate=()=>{if(window.location.pathname!==path)window.history.pushState(null,'',path);setPageState(nextPage);};
  if(page!==nextPage)return requestSettingsLeave(navigate);
  navigate();
  return true;
 }
 useEffect(()=>{
  function onPopState(){const nextPage=getPageFromUrl();if(page!==nextPage&&page==='Settings'&&settingsDirty.current){requestSettingsLeave(()=>{setPageState(nextPage);setSearch('');setMobile(false);},()=>window.history.pushState(null,'',pageRoutes[page]));return;}setPageState(nextPage);setSearch('');setMobile(false);}
  window.addEventListener('popstate',onPopState);
  return ()=>window.removeEventListener('popstate',onPopState);
 },[page]);
 useEffect(()=>{
  function beforeUnload(event){if(page==='Settings'&&settingsDirty.current){event.preventDefault();event.returnValue='';}}
  window.addEventListener('beforeunload',beforeUnload);
  return ()=>window.removeEventListener('beforeunload',beforeUnload);
 },[page]);
 const messageAlerts=useMessageAlerts(user?.id);
 const [messagePeer,setMessagePeer]=useState(null);
 function openMessage(person){setMessagePeer(person);setPage('Messages');setSearch('');setMobile(false);messageAlerts.dismiss();}
 const operation=useRef(false),bootstrapInFlight=useRef(false);const[location,setLocation]=useState(null),[punchStage,setPunchStage]=useState('');const attendanceLocationVersion=useRef(0);
 const attendanceRead=useRef(0);const syncingAttendance=useRef(false);const[syncedAt,setSyncedAt]=useState(''),[syncError,setSyncError]=useState('');
 const epoch=useRef(0);const[accessEvents,setAccessEvents]=useState([]);
 const [attendanceDate,setAttendanceDate]=useState(today);
 const [punchSuccess,setPunchSuccess]=useState(null);
 const [birthdayPeople,setBirthdayPeople]=useState([]),[employeeBirthdayOpen,setEmployeeBirthdayOpen]=useState(false),[birthdayWishDrafts,setBirthdayWishDrafts]=useState({}),[birthdayWishBusy,setBirthdayWishBusy]=useState(''),[birthdayWishSent,setBirthdayWishSent]=useState({});
 const [choosingWorkMode,setChoosingWorkMode]=useState(false);const [latePrompt,setLatePrompt]=useState(null);
 const [editing,setEditing]=useState(null);
 const [notificationTarget,setNotificationTarget]=useState(null);
 function openNotification(page,target){if(target.collection==='messages'){openMessage({id:target.record.senderId,name:db.employeeDirectory?.find(p=>p.id===target.record.senderId)?.name||'Team member',status:'Active'});return;}const route={meetings:'Meetings',announcements:'Announcements',attendance:'Attendance',tasks:'Tasks',projects:'Projects',leaves:'Leave requests',dailyReports:'Daily Work Report',reportComments:'Daily Work Report'};setPage(target.collection==='employees'&&!['Admin','HR'].includes(user.role)?'Settings':route[target.collection]||page);setSearch(target.collection==='tasks'?target.record.title:'');setMobile(false);setNotificationTarget(target);}
 function openEditor(collection,record=null){setError('');setEditing({collection,record});}
 const role=user?.role||'Employee';
 const sectionLabel=name=>name==='Leave requests'?'Leave / WFH requests':name==='Employees'&&!['Admin','HR'].includes(role)?'Teammates':name;
 function fail(e){setError(e.message);setBusy(false);if(e.code==='UNAUTHENTICATED'){epoch.current++;setModal(null);setNotice('');setAccessEvents([]);setUser(null);setDb(emptyData());setTenantBranding(null);}}
 async function load(){if(operation.current||bootstrapInFlight.current)return;bootstrapInFlight.current=true;const version=epoch.current;const attendanceVersion=attendanceRead.current;try{const r=await request('bootstrap');if(version!==epoch.current)return;attendanceLocationVersion.current=Number(r.attendanceLocationVersion)||0;setDb(previous=>({...r.db,attendance:attendanceVersion===attendanceRead.current?mergeAttendance(previous.attendance,r.db.attendance):previous.attendance}));setTenantBranding(r.branding||{name:'TeamPulse',logo:''});setUser(r.user);setError('');}catch(e){if(version===epoch.current)fail(e);}finally{bootstrapInFlight.current=false;setLoading(false);}}
 async function syncAttendance(){if(operation.current||syncingAttendance.current||(!demoMode&&!hasSession()))return;syncingAttendance.current=true;const version=epoch.current;try{const r=await request('attendanceSnapshot');if(version!==epoch.current)return;attendanceRead.current++;setDb(previous=>({...previous,attendance:mergeAttendance(previous.attendance,r.attendance),teamPresence:r.teamPresence||previous.teamPresence,employeeDirectory:r.employeeDirectory||previous.employeeDirectory}));setAccessEvents(r.events);setSyncedAt(r.syncedAt);setSyncError('');}catch(e){if(version===epoch.current){if(e.code==='UNAUTHENTICATED')fail(e);else setSyncError(e.message==='Unknown action.'?'Attendance sync needs the updated Apps Script Code.gs deployment.':e.message);}}finally{syncingAttendance.current=false;}}
 useAttendanceRefresh(user?.id,syncAttendance);
 useEffect(()=>{setMessagePeer(null);setEditing(null);setNotificationTarget(null);setLocation(null);setPunchSuccess(null);setChoosingWorkMode(false);setLatePrompt(null);setPunchStage('');setSyncedAt('');setSyncError('');setAccessEvents([]);},[user?.id]);
 useEffect(()=>{if(!demoMode)return;const previousTitle=document.title;document.title=`TeamPulse - ${demoOrganization.name}`;return()=>{document.title=previousTitle;};},[demoOrganization?.name,demoMode]);
 useEffect(()=>{if(demoMode){const workspace=getOrganizationWorkspace(demoSession);if(workspace){epoch.current++;setDb(workspace.db);setUser(workspace.user);setModal(null);setEditing(null);setError('');setLoading(false);}return;}try{localStorage.removeItem('teampulse-demo-v1');}catch{}if(hasSession())load();},[demoOrganization?.id]);
 useEffect(()=>{if(!user||demoMode)return;const timer=setInterval(()=>{if(document.visibilityState!=='hidden')load();},60000);return()=>clearInterval(timer);},[user?.id,demoMode]);
 useEffect(()=>{if(!user||!['Admin','HR'].includes(user.role))return;const todayText=indiaDate(new Date()),key=`teampulse-birthday-${user.id}-${todayText}`;try{if(localStorage.getItem(key))return;}catch{}const [,month,day]=todayText.split('-');const people=(db.employees||[]).filter(person=>person.status==='Active'&&person.dateOfBirth).filter(person=>{const [,birthMonth,birthDay]=String(person.dateOfBirth).split('-');return birthMonth===month&&(birthDay===day||(month==='02'&&day==='28'&&birthDay==='29'&&!isLeapYear(Number(todayText.slice(0,4)))));});if(people.length){setBirthdayPeople(people);try{localStorage.setItem(key,'shown');}catch{}}else setBirthdayPeople([]);},[user?.id,user?.role,db.employees]);
 useEffect(()=>{if(!user||user.role!=='Employee')return;const todayText=indiaDate(new Date()),own=(db.employees||[]).find(person=>person.id===user.id),dob=String(own?.dateOfBirth||''),birthdayMatches=/^\d{4}-\d{2}-\d{2}$/.test(dob)&&(dob.slice(5)===todayText.slice(5)||dob.slice(5)==='02-29'&&todayText.slice(5)==='02-28'&&!isLeapYear(Number(todayText.slice(0,4))));if(!birthdayMatches){setEmployeeBirthdayOpen(false);return;}const key=`teampulse-employee-birthday-${user.id}-${todayText}`;try{if(localStorage.getItem(key)){setEmployeeBirthdayOpen(false);return;}}catch{}setEmployeeBirthdayOpen(true);},[user?.id,user?.role,db.employees]);
 useEffect(()=>{
  if(!user||demoMode)return;
  let activityPending=false,inFlight=false,lastSignal=0;
  async function sendActivity(){
   if(!activityPending||inFlight||document.visibilityState==='hidden'||!hasSession())return;
   activityPending=false;inFlight=true;
   try{await request('sessionActivity');}
   catch(e){activityPending=true;fail(e);}
   finally{inFlight=false;}
  }
  function markActivity(){
   const now=Date.now();
   if(now-lastSignal<30000)return;
   lastSignal=now;activityPending=true;
   sendActivity();
  }
  function visibilityChanged(){if(document.visibilityState==='visible')sendActivity();}
  const timer=setInterval(sendActivity,60000);
  for(const name of ['pointerdown','pointermove','keydown','scroll','touchstart','input'])document.addEventListener(name,markActivity,{passive:true});
  document.addEventListener('visibilitychange',visibilityChanged);
  return()=>{
   clearInterval(timer);
   for(const name of ['pointerdown','pointermove','keydown','scroll','touchstart','input'])document.removeEventListener(name,markActivity);
   document.removeEventListener('visibilitychange',visibilityChanged);
  };
 },[user?.id]);
 async function logout(){if(demoMode){onExitDemo?.();return;}const proceed=async()=>{setBusy(true);epoch.current++;let message='';try{await request('logout');}catch(e){if(e.code!=='UNAUTHENTICATED')message='Signed out on this device. Server logout could not be confirmed; the session expires automatically.';}finally{setSession('');setUser(null);setDb(emptyData());setPage('Overview');setModal(null);setSearch('');setMobile(false);setNotice('');setAccessEvents([]);setError(message);setBusy(false);}};requestSettingsLeave(proceed);}
 async function changePassword(e){e.preventDefault();const values=Object.fromEntries(new FormData(e.currentTarget));if(values.newPassword!==values.confirmPassword){setError('Passwords do not match.');return false;}if(demoMode){setNotice('Demo mode does not save password changes.');setTimeout(()=>setNotice(''),3500);return true;}setBusy(true);try{await request('changePassword',values);setSession('');setUser(null);setDb(emptyData());setError('Password changed. Please log in again.');return true;}catch(err){fail(err);return false;}finally{setBusy(false);}}
 const themeBranding=demoMode?demoOrganization:user?tenantBranding:null;
 useLayoutEffect(()=>{
  const root=document.documentElement;
  applyBrandTokens(root.style,normalizeOrganizationBranding(themeBranding),theme);
  root.dataset.brandTheme=theme;
 },[theme,themeBranding?.primaryColor,themeBranding?.secondaryColor,themeBranding?.accentColor,themeBranding?.brandColor,themeBranding?.themeMode,user?.id,demoOrganization?.id]);
 const me=user;const admin=['Admin','HR'].includes(role),lead=admin||role==='Team Leader';const employee=id=>db.employees.find(x=>x.id===id)?.name||db.teamPresence?.find(x=>x.id===id)?.name||translate('Unassigned');const initials=n=>(n||'Team Pulse').split(' ').map(x=>x[0]).slice(0,2).join('');
 const tasks=db.tasks,projects=db.projects,leaves=db.leaves,attendance=db.attendance;const currentAttendance=attendanceForDay(attendance,me?.id);const open=tasks.filter(task=>!completedTask(task));const filtered=rows=>rows.filter(r=>Object.values(r).join(' ').toLowerCase().includes(search.toLowerCase()));
 async function mutate(action,payload,workModeConfirmed=false){if(operation.current)return;if(action==='attendance'&&payload.kind==='in'&&!workModeConfirmed){setChoosingWorkMode(true);return false;}operation.current=true;const version=++epoch.current;setBusy(true);setError('');try{if(action==='attendance'&&!demoMode){setPunchStage('Getting location... Allow browser location access and keep this page open.');const point=await captureLocation({precise:true});setLocation(point);if(point.status!=='captured')throw new Error(locationMessage(point)+' Punch was not saved. Allow location and try again.');if(attendanceLocationVersion.current!==1)throw new Error('Attendance backend update required. Deploy the latest deployment/Code.gs and deployment/Index.html as a new Apps Script version, then reload. Punch was not saved.');payload={...payload,location:point,requireLocation:true,compact:true,attendanceId:currentAttendance?.id};setPunchStage('Saving punch...');}if(version!==epoch.current)return;const r=await request(action,payload);if(version!==epoch.current)return;if(action==='updateProfile'&&payload.photo!==undefined&&r.user?.photo!==payload.photo)throw new Error('The server did not confirm the saved photo. Deploy the latest Code.gs and Index.html, then try again.');if(r.attendance){attendanceRead.current++;setDb(previous=>({...previous,attendance:mergeAttendance(previous.attendance,[...previous.attendance.filter(a=>String(a.id)!==String(r.attendance.id)),r.attendance]).map(a=>payload.kind==='out'&&r.closedAttendanceIds?.some(id=>String(id)===String(a.id))&&a.checkIn&&!a.checkOut?{...a,checkOut:r.attendance.checkOut}:a)}));if(r.event)setAccessEvents(previous=>[r.event,...previous.filter(e=>e.id!==r.event.id)]);setSyncedAt(new Date().toISOString());setSyncError('');}else if(r.db){if(payload.collection==='attendance')attendanceRead.current++;setDb(previous=>({...r.db,attendance:payload.collection==='attendance'?r.db.attendance:mergeAttendance(previous.attendance,r.db.attendance)}));}else throw new Error('The server did not confirm the saved record. Refresh attendance and try again.');if(r.user)setUser(r.user);setModal(null);if(action==='attendance')setPunchSuccess({kind:payload.kind,time:payload.kind==='in'?r.attendance.checkIn:r.attendance.checkOut});setNotice(action==='attendance'?'':action==='updateProfile'&&payload.photo!==undefined?(payload.photo?'Profile photo uploaded successfully':'Profile photo removed successfully'):action==='deleteEmployeeAccount'?'Employee account permanently deleted':action==='saveLeavePolicy'?'Leave settings saved':action==='assignDepartments'?'Department assignments saved':action==='updateRecord'?'Updated successfully':action==='deleteRecord'?'Deleted successfully':action==='createAttendance'?'Attendance saved':action==='editLeave'?'Leave request updated':action==='deleteLeave'?'Leave request deleted':action==='deleteAnnouncement'?'Announcement deleted':action==='deleteProject'?'Project deleted':action==='deleteEmployee'?'Employee deleted':'Saved successfully');setTimeout(()=>setNotice(''),3500);return true;}catch(e){if(e.code==='LATE_REASON_REQUIRED'){setLatePrompt({lateMinutes:e.details?.lateMinutes||1,payload});setError('');return false;}if(version===epoch.current)fail(e);return false;}finally{operation.current=false;if(version===epoch.current){setBusy(false);setPunchStage('');if(action==='attendance')syncAttendance();}}}
 function createForm(e){e.preventDefault();const r=Object.fromEntries(new FormData(e.target));if(modal==='leaves'&&r.end<r.start){setError('End date must be on or after start date.');return;}mutate('create',{collection:modal,record:r});}
 async function sendBirthdayWish(person){const body=String(birthdayWishDrafts[person.id]??`Happy Birthday ${person.name.split(' ')[0]}! Have a great day! 🎉`).trim();if(body.length<5||body.length>2000){setNotice('Enter a birthday wish between 5 and 2000 characters.');return;}setBirthdayWishBusy(person.id);try{await request('sendBirthdayWish',{employeeId:person.id,body});setBirthdayWishSent(old=>({...old,[person.id]:true}));window.dispatchEvent(new Event('teampulse-notifications-refresh'));setNotice(`Birthday wish sent to ${person.name}.`);setTimeout(()=>setNotice(''),3500);}catch(e){setNotice(e.message);setTimeout(()=>setNotice(''),5000);}finally{setBirthdayWishBusy('');}}
 const badge=s=><span className={'badge '+(s==='Completed'||s==='Done'||s==='Approved'||s==='Active'?'green':s==='Urgent'||s==='Blocked'||s==='Rejected'||s==='High'||s==='Inactive'?'rose':s==='Pending'||s==='In progress'?'amber':'blue')}>{translate(s)}</span>;
 const taskRows=rows=>rows.filter(t=>(Object.values(t).join(' ')+' '+(db.projects.find(p=>p.id===t.projectId)?.name||'')+' '+employee(t.assignee)).toLowerCase().includes(search.toLowerCase()));
 const taskTable=rows=><div className="tablewrap"><table><thead><tr><th>{translate("Task / Project")}</th><th>{translate("Assignee")}</th><th>{translate("Due date")}</th><th>{translate("Priority")}</th><th>{translate("Status")}</th>{lead&&<th>{translate("Actions")}</th>}</tr></thead><tbody>{taskRows(rows).map(t=><tr key={t.id}><td><strong>{t.title}</strong><small>{db.projects.find(p=>p.id===t.projectId)?.name||translate('No project')}</small>{t.description&&<p className="taskdescription">{t.description}</p>}<TaskAttachments task={t}/></td><td><span className="person"><i className="useravatar">{(db.employeeDirectory||db.employees).find(e=>e.id===t.assignee)?.photo?<img src={(db.employeeDirectory||db.employees).find(e=>e.id===t.assignee).photo} alt={employee(t.assignee)}/>:initials(employee(t.assignee))}</i>{employee(t.assignee)}</span></td><td>{t.due?indiaDate(t.due):translate('No due date')}</td><td>{badge(t.priority)}</td><td><select aria-label={'Status for '+t.title} value={taskStatus(t.status)} disabled={busy} onChange={e=>mutate('taskStatus',{id:t.id,status:e.target.value})}>{taskStatuses.map(s=><option key={s} value={s}>{translate(s)}</option>)}</select></td>{lead&&<td><RecordActions collection="tasks" record={t} user={me} db={db} onEdit={openEditor} mutate={mutate} busy={busy} allowDelete/></td>}</tr>)}</tbody></table>{!taskRows(rows).length&&<div className="empty">{translate("No tasks found. Your next step starts here.")}</div>}</div>;
 const field=(label,name,type='text',opts)=><label>{translate(label)}{opts?<select name={name} required>{opts.map(([v,l])=><option value={v} key={v}>{['department','status','priority','role','type'].includes(name)?translate(l):l}</option>)}</select>:<input name={name} type={type} required maxLength={type==='text'?500:undefined}/>}</label>;
 const legalPath=window.location.pathname.replace(/\/$/,'');
 const legalTypes={'/terms':'terms','/privacy':'privacy','/refund':'refund','/cookies':'cookies','/acceptable-use':'acceptableUse'};
 if(legalTypes[legalPath])return <LegalPage type={legalTypes[legalPath]}/>;
 if(legalPath==='/policies'){window.history.replaceState(null,'','/refund');return <LegalPage type="refund"/>;}
 if(organizationLoading&&demoMode)return <div className="connection" role="status"><span className="neutral-brandmark">T</span><h1>{translate("Connecting to TeamPulse")}</h1><p>{translate("Loading your saved workspace...")}</p></div>;
 if(demoMode&&demoOrganization.status!=='Active')return <OrganizationStatus/>;
 if(loading)return <WorkspaceSkeleton/>;
 if(!user)return <Login onLogin={r=>{epoch.current++;setPage(getPageFromUrl());setModal(null);setNotice('');setSession(r.token);setUser(r.user);setDb(emptyData());setTenantBranding({name:'TeamPulse',logo:''});setError('');setLoading(true);load();}} initialError={error}/>;
const workspaceBranding=demoMode?demoOrganization:(tenantBranding||{name:'TeamPulse',logo:''});
return <div className="app"><aside className={mobile?'sidebar show':'sidebar'}>
 <a className="brand" href="/dashboard" onClick={e=>{e.preventDefault();setPage('Overview');}}>
  {workspaceBranding.logo?<img className="organization-brand-logo" src={workspaceBranding.logo} alt={translate('{name} logo',{name:workspaceBranding.name})}/>:<span className="brandmark" aria-hidden="true">{initials(workspaceBranding.name)}</span>}
  <span>Team<span className="brand-highlight">Pulse</span><small>{workspaceBranding.name}</small></span>
 </a>
 <div className="sidebar-scroll">
  <div className={'workspace'+(demoMode?' workspace-demo':'')}>
  <div className="workspace-summary"><span className="workspaceicon">{workspaceBranding.logo?<img src={workspaceBranding.logo} alt=""/>:<span className="workspace-initials" aria-hidden="true">{initials(workspaceBranding.name)}</span>}</span><div>{workspaceBranding.name}<small>{translate("Your TeamPulse workspace")}</small></div>{!demoMode&&<ChevronRight size={15}/>}</div>
  {demoMode&&<div className="workspace-demo-controls"><label htmlFor="organization-switcher">{translate('Organization')}</label><select id="organization-switcher" value={demoOrganization.id} onChange={event=>changeOrganization(event.target.value)}>{organizations.filter(item=>item.status==='Active').map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select><button type="button" onClick={onRegisterOrganization}>{translate('Register another organization')}</button></div>}
  </div>
  <div className="navlabel">{translate("WORKSPACE")}</div>
  <nav>{sections.map(([n,Icon])=><button key={n} className={page===n?'active':''} onClick={()=>{setPage(n);setSearch('');setMobile(false)}}><Icon size={19}/>{translate(sectionLabel(n))}{n==='Messages'&&messageAlerts.unread>0&&<em aria-label={messageAlerts.unread+' unread messages'}>{messageAlerts.unread>99?'99+':messageAlerts.unread}</em>}{n==='Meetings'&&meetingsTodayCount>0&&<em>{meetingsTodayCount}</em>}{n==='Leave requests'&&leaves.some(l=>l.status==='Pending')&&<em>{leaves.filter(l=>l.status==='Pending').length}</em>}</button>)}</nav>
  <div className="sidebottom"><span className="smallcaps">{translate("BETTER WORK, EVERY DAY")}</span><p>{translate("A little clarity.")}<br/>{translate("A lot of possibility.")}</p><span className="sidepill"><span/>{translate("Workspace connected")}</span></div>
 </div>
 <div className="profile"><i className="useravatar">{me?.photo?<img src={me.photo} alt={me.name}/>:initials(me?.name)}</i><div>{me?.name||'Connecting…'}<small>{translate(role)}</small></div><button className="logout" aria-label={demoMode?'Return to TeamPulse':translate("Log out")} title={demoMode?'Return to TeamPulse':translate("Log out")} onClick={logout} disabled={busy}><LogOut size={17}/></button></div>
 </aside>
 <div className="main">
  {messageAlerts.popup&&!meetingPopupOpen&&!notificationPopupOpen&&!birthdayPeople.length&&!employeeBirthdayOpen&&<div className="messagealert" role="status"><button onClick={()=>openMessage(messageAlerts.popup.person||{id:messageAlerts.popup.message.senderId,name:'Team member',status:'Active'})}><MessageCircle size={22}/><span><strong>New message from {messageAlerts.popup.person?.name||'a team member'}</strong><small>{messageAlerts.popup.message.body}</small><b>Open conversation</b></span></button><button aria-label="Dismiss message notification" onClick={messageAlerts.dismiss}><X size={16}/></button></div>}
  <header><button className="mobiletoggle" aria-label={translate("Toggle menu")} onClick={()=>setMobile(!mobile)}><Menu/></button><div className="breadcrumb">{translate("Workspace")}<ChevronRight size={13}/><b>{translate(sectionLabel(page))}</b></div><div className="headright"><span className="header-organization" title={workspaceBranding.name}>{workspaceBranding.logo?<img src={workspaceBranding.logo} alt=""/>:<span aria-hidden="true">{initials(workspaceBranding.name)}</span>}<strong>{workspaceBranding.name}</strong></span>{demoMode&&<DemoBadge/>}<PreferencesControls/><NotificationCenter key={user.id} db={db} user={user} navigate={openNotification} popupBlocked={meetingPopupOpen} onPopupChange={updateNotificationPopupOpen}/><span className="today">{new Date().toLocaleDateString(language==='hi'?'hi-IN':'en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})}</span><i className="useravatar">{me?.photo?<img src={me.photo} alt={me.name}/>:initials(me?.name)}</i></div></header>
  <main>
   {birthdayPeople.length>0&&!meetingPopupOpen&&!notificationPopupOpen&&<div className="modalback birthday-backdrop"><div className="birthday-confetti" aria-hidden="true">{Array.from({length:28},(_,i)=><i key={i}/>)}</div><section className="modal birthday-modal" role="dialog" aria-modal="true" aria-labelledby="birthday-title"><div className="birthday-icon">🎂</div><h2 id="birthday-title">{birthdayPeople.length===1?translate('🎉 Today is {name}\'s birthday! Take a moment to wish them and make their day special. 🎂',{name:birthdayPeople[0].name}):translate('🎉 Several teammates are celebrating birthdays today! 🎂')}</h2><div className="birthday-list">{birthdayPeople.map(person=><div className="birthday-person birthday-wish-person" key={person.id}><i className="useravatar">{person.photo?<img src={person.photo} alt=""/>:initials(person.name)}</i><span><strong>{person.name}</strong><small>{person.designation||person.role}</small><textarea aria-label={translate('Birthday wish for {name}',{name:person.name})} value={birthdayWishDrafts[person.id]??`Happy Birthday ${person.name.split(' ')[0]}! Have a great day! 🎉`} maxLength={2000} onChange={event=>setBirthdayWishDrafts(old=>({...old,[person.id]:event.target.value}))}/><button type="button" className="primary" disabled={birthdayWishBusy===person.id||birthdayWishSent[person.id]} onClick={()=>sendBirthdayWish(person)}>{birthdayWishSent[person.id]?translate('Wish sent'):birthdayWishBusy===person.id?translate('Sending...'):translate('Send wishes')}</button></span></div>)}</div><button autoFocus className="birthday-done" onClick={()=>setBirthdayPeople([])}>{translate('Done')}</button></section></div>}
   {employeeBirthdayOpen&&!meetingPopupOpen&&!notificationPopupOpen&&!birthdayPeople.length&&<div className="modalback birthday-backdrop"><div className="birthday-confetti employee-birthday-confetti" aria-hidden="true">{Array.from({length:12},(_,i)=><i key={i}/>)}</div><section className="modal birthday-modal employee-birthday-modal" role="dialog" aria-modal="true" aria-labelledby="employee-birthday-title"><div className="birthday-icon">🎂</div><h2 id="employee-birthday-title">{translate('🎂 Happy Birthday, {firstName}! Wishing you a wonderful year ahead. - Team {companyName}',{firstName:user.name.split(' ')[0],companyName:workspaceBranding.name})}</h2><button autoFocus className="primary" onClick={()=>{try{localStorage.setItem(`teampulse-employee-birthday-${user.id}-${indiaDate(new Date())}`,'shown');}catch{}setEmployeeBirthdayOpen(false);}}>{translate('Thank you')}</button></section></div>}
   {choosingWorkMode&&<WorkModeDialog onClose={()=>setChoosingWorkMode(false)} onConfirm={workMode=>{setChoosingWorkMode(false);mutate('attendance',{kind:'in',workMode},true);}}/>}{latePrompt&&<div className="modalback"><form className="punchsuccess" role="dialog" aria-modal="true" aria-labelledby="late-reason-title" onSubmit={event=>{event.preventDefault();const reason=String(new FormData(event.currentTarget).get('lateReason')||'').trim();if(reason.length<5||reason.length>200)return;const retry=latePrompt.payload;setLatePrompt(null);mutate('attendance',{...retry,lateReason:reason},true);}}><h2 id="late-reason-title">You are late by {latePrompt.lateMinutes} minutes</h2><p>Please enter a reason to save your punch in.</p><label>Late reason<textarea name="lateReason" required minLength="5" maxLength="200" rows="4" autoFocus/></label><button type="button" onClick={()=>setLatePrompt(null)}>Cancel</button><button className="primary">Save reason and punch in</button></form></div>}
   {punchSuccess&&<div className="modalback" onClick={()=>setPunchSuccess(null)}><section className="punchsuccess" role="dialog" aria-modal="true" aria-labelledby="punch-success-title" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Escape')setPunchSuccess(null);}}><span className="punchsuccessicon"><Check size={30}/></span><h2 id="punch-success-title">{translate(punchSuccess.kind==='in'?'Successfully punched in!':'Successfully punched out!')}</h2><p>{new Date(punchSuccess.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} (IST)</p><p>{translate("Your time and location are saved.")}</p><button autoFocus className="primary" onClick={()=>setPunchSuccess(null)}>{translate("Done")}</button></section></div>}
   {error&&<div className="error" role="alert">{translate(error)}<button aria-label={translate("Dismiss error")} onClick={()=>setError('')}><X size={16}/></button></div>}
   {notice&&<div className="toast" role="status"><Check size={17}/>{translate(notice)}</div>}
   {page!=='Audit log'&&<div className="pagetitle"><div><div className="eyebrow">{translate("YOUR WORKSPACE, IN SYNC")}</div><h1>{page==='Overview'?translate('Good to see you, {name}.',{name:me?.name?.split(' ')[0]||''}):translate(sectionLabel(page))}</h1><p>{translate(page==='Overview'?"Here's how your people and projects are moving today.":'A clearer view of your team’s everyday work.')}</p></div>{(['Employees','Projects','Tasks','Leave requests','Announcements'].includes(page))&&((['Employees','Announcements'].includes(page)?admin:page==='Projects'||page==='Tasks'?lead:true))&&<button className="primary" disabled={busy} onClick={()=>page==='Tasks'?openEditor('tasks'):setModal({'Employees':'employees','Projects':'projects','Tasks':'tasks','Leave requests':'leaves','Announcements':'announcements'}[page])}><Plus size={17}/> {translate(page==='Leave requests'?'Request leave / WFH':'Add '+({'Employees':'employee','Projects':'project','Tasks':'task','Announcements':'announcement'}[page]))}</button>}</div>}
{page==='Overview'&&<Overview admin={admin} lead={lead} db={db} me={me} role={role} organization={demoOrganization} tasks={tasks} projects={projects} leaves={leaves} attendance={attendance} open={open} currentAttendance={currentAttendance} employee={employee} taskTable={taskTable} mutate={mutate} busy={busy} location={location} punchStage={punchStage} accessEvents={accessEvents} setPage={setPage} meetingsTodayCount={meetingsTodayCount}/>}

{page==='Messages'&&<Messages key={me.id} me={me} selectedPeer={messagePeer} onSelectPeer={setMessagePeer}/>}
{me&&<Meetings key={`${me.id}-${demoOrganization?.id}`} user={me} employees={db.employees||[]} active={page==='Meetings'} onCount={updateMeetingsTodayCount} onPopupChange={updateMeetingPopupOpen} setPage={setPage}/>}
{page==='Tasks'&&<Tasks tasks={tasks} search={search} setSearch={setSearch} taskTable={taskTable}/>}
{page==='Employees'&&<Employees onEdit={openEditor} admin={admin} invitationsEnabled={!demoMode} demoMode={demoMode} db={db} me={me} role={role} search={search} setSearch={setSearch} filtered={filtered} employee={employee} initials={initials} badge={badge} mutate={mutate} busy={busy}/>}
{page==='Projects'&&<Projects onEdit={openEditor} me={me} role={role} db={db} admin={admin} tasks={tasks} projects={projects} search={search} setSearch={setSearch} filtered={filtered} employee={employee} badge={badge} mutate={mutate} busy={busy} setPage={setPage}/>}
{page==='Attendance'&&<Attendance onEdit={openEditor} db={db} employees={db.employees} syncAttendance={syncAttendance} me={me} role={role} attendance={attendance} currentAttendance={currentAttendance} employee={employee} mutate={mutate} busy={busy} location={location} punchStage={punchStage} syncedAt={syncedAt} accessEvents={accessEvents} attendanceDate={attendanceDate} setAttendanceDate={setAttendanceDate}/>}
{page==='Leave requests'&&<LeaveRequests db={db} error={error} me={me} admin={admin} leaves={leaves} employee={employee} badge={badge} mutate={mutate} busy={busy}/>}
{page==='Leave Report'&&<LeaveReport role={role}/>}
{page==='Announcements'&&<Announcements onEdit={openEditor} me={me} admin={admin} db={db} mutate={mutate} busy={busy}/>}
{page==='Daily Work Report'&&<DailyWorkReport key={me.id} me={me}/>}
{page==='Settings'&&<SettingsPage admin={admin} organizationAdmin={role==='Admin'} realMode={!demoMode} organizationBranding={workspaceBranding} onBrandingChange={setTenantBranding} db={db} me={me} role={role} initials={initials} mutate={mutate} busy={busy} changePassword={changePassword} load={load} setBusy={setBusy} setNotice={setNotice} fail={fail}/>}
{page==='Audit log'&&role==='Admin'&&<AuditLog/>}
{page==='Audit log'&&role!=='Admin'&&<section className="panel settings"><h2>{translate('Admin access required')}</h2><p>{translate('Only an organization Admin can view audit events.')}</p></section>}
{settingsLeaveOpen&&<div className="settingsleave-backdrop"><section className="settingsleave-modal" role="dialog" aria-modal="true" aria-labelledby="settingsleave-title" aria-describedby="settingsleave-message" onKeyDown={e=>{if(e.key==='Escape')stayOnSettings();}}><span className="settingsleave-icon"><AlertTriangle size={23}/></span><h2 id="settingsleave-title">Unsaved changes</h2><p id="settingsleave-message">You have unsaved changes. Are you sure you want to leave without saving?</p><div className="settingsleave-actions"><button type="button" className="settingsleave-stay" autoFocus onClick={stayOnSettings}>Stay on page</button><button type="button" className="settingsleave-discard" onClick={discardSettingsAndLeave}>Discard &amp; Leave</button></div></section></div>}
{notificationTarget&&<div className="modalback" onClick={()=>setNotificationTarget(null)}><section className="modal" role="dialog" aria-modal="true" aria-label="Notification item" onClick={e=>e.stopPropagation()}><div className="panelhead"><h3>{notificationTarget.record.title||notificationTarget.record.projectName||notificationTarget.record.name||(notificationTarget.collection==='reportReminder'?'Daily report reminder':'Leave / WFH request')}</h3><button aria-label="Close item" onClick={()=>setNotificationTarget(null)}><X size={18}/></button></div>{Object.entries(notificationTarget.record).filter(([key,value])=>value&&!['id','employeeId','photo','reportId','projectId','assignee','owner','managerId','reportingManagerId','attachments'].includes(key)).map(([key,value])=><p key={key} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}><strong>{key.replace(/([A-Z])/g,' $1')}: </strong>{String(value)}</p>)}<button onClick={()=>setNotificationTarget(null)}>Continue on this page</button></section></div>}
   <footer><span>© {new Date().getFullYear()} {demoOrganization.name} · TeamPulse</span><span>{translate("Built for people. Designed for progress.")}</span><span className="legal-footer-links"><a href="/terms">{translate('Terms')}</a><a href="/privacy">{translate('Privacy Policy')}</a></span>{demoMode&&<DemoBadge/>}</footer>
  </main>
 </div>
 {editing&&<RecordEditor key={editing.collection+String(editing.record?.id)} {...editing} db={db} user={user} busy={busy} error={error} mutate={mutate} onClose={()=>setEditing(null)}/>}
 {modal==='leaves'&&<LeaveEditor user={user} db={db} busy={busy} error={error} mutate={mutate} onClose={()=>setModal(null)}/>}
 {modal&&modal!=='leaves'&&<div className="modalback" onClick={e=>{if(e.target===e.currentTarget&&!busy)setModal(null)}}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div className="panelhead"><h3 id="dialog-title">{translate(modal==='leaves'?'Request leave':'Add '+modal.replace(/s$/,''))}</h3><button aria-label={translate("Close dialog")} disabled={busy} onClick={()=>setModal(null)}><X size={18}/></button></div><form onSubmit={createForm}>{error&&<p className="error" role="alert">{translate(error)}</p>}{modal==='employees'&&<>{field('Full name','name')}{field('Work email','email','email')}{field('Designation','designation')}{field('Department','department','',departments.map(department=>[department,department]))}{field('Role','role','', (role==='Admin'?['Employee','Team Leader','HR','Admin']:['Employee','Team Leader']).map(x=>[x,x]))}</>}{modal==='projects'&&<>{field('Project name','name')}{field('Description','description')}{field('Department','department','',departments.map(department=>[department,department]))}{field('Owner','owner','',db.employees.filter(e=>e.status==='Active'&&['Admin','Team Leader'].includes(e.role)&&(admin||e.id===me.id)).map(e=>[e.id,e.name]))}{field('Due date','due','date')}{field('Status','status','',['Planning','In progress','Completed'].map(x=>[x,x]))}</>}{modal==='announcements'&&<>{field('Title','title')}{field('Message','message')}</>}<button className="primary" disabled={busy||!me}>{translate(busy?'Saving…':'Save '+(modal==='leaves'?'request':'record'))}</button></form></section></div>}
</div>}
