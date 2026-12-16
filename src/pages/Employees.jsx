import {departmentTeammates} from '../utils/team.js';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import EmployeeDeleteButton from '../components/EmployeeDeleteButton.jsx';
import RecordActions from '../components/RecordActions.jsx';
import {request} from '../data/client.js';
import {departments} from '../data/departments.js';
import React,{useEffect,useState} from 'react';
import {Check,Trash2,X} from 'lucide-react';
import SearchBox from '../components/SearchBox.jsx';

export default function Employees({admin,invitationsEnabled=false,demoMode=false,db,me,role,search,setSearch,filtered,initials,badge,mutate,busy,onEdit}){
 const {t}=usePreferences();
 const [showDeleted,setShowDeleted]=useState(false),[showInvite,setShowInvite]=useState(false);
 const [invitations,setInvitations]=useState([]),[invitationBusy,setInvitationBusy]=useState(false),[invitationError,setInvitationError]=useState(''),[invitationReference,setInvitationReference]=useState(''),[invitationSuccess,setInvitationSuccess]=useState('');
 const canManageInvitations=admin&&(invitationsEnabled||demoMode);
 const deleted=db.employees.filter(e=>e.status==='Deleted');
 const summaries=db.teamPresence||[];
 const directory=db.employeeDirectory|| (summaries.length?summaries:db.employees);
 const employees=departmentTeammates(directory.filter(e=>e.status!=='Deleted'),me).map(person=>({...db.employees.find(e=>e.id===person.id),...person,...summaries.find(e=>e.id===person.id)}));
 const directoryUnavailable=!admin&&!Array.isArray(db.employeeDirectory)&&!summaries.length;
 const visibleEmployees=filtered(admin&&showDeleted?db.employees:employees);

 async function refreshInvitations(){
  try{const result=await request('listInvitations');setInvitations(result.invitations||[]);}
  catch(error){setInvitationError(error.message);setInvitationReference(error.code||'');}
 }
 useEffect(()=>{if(canManageInvitations)refreshInvitations();},[canManageInvitations]);

 async function submitInvitation(event){
  event.preventDefault();if(invitationBusy)return;
  const record=Object.fromEntries(new FormData(event.currentTarget));setInvitationBusy(true);setInvitationError('');setInvitationReference('');
  try{await request('inviteEmployee',{...record,invitationBaseUrl:window.location.origin});setShowInvite(false);}
  catch(error){setInvitationError(error.message);setInvitationReference(error.code||'');}
  finally{await refreshInvitations();setInvitationBusy(false);}
 }
 async function invitationAction(action,id){
  if(action==='deleteInvitation'&&!window.confirm('Delete this invitation permanently?'))return;
  if(invitationBusy)return;setInvitationBusy(true);setInvitationError('');setInvitationReference('');
  try{await request(action,action==='resendInvitation'?{id,invitationBaseUrl:window.location.origin}:{id});if(action==='deleteInvitation'){setInvitationSuccess('Invitation deleted.');window.setTimeout(()=>setInvitationSuccess(''),3500);}}
  catch(error){setInvitationError(error.message);setInvitationReference(error.code||'');}
  finally{await refreshInvitations();setInvitationBusy(false);}
 }

 return <>
  <section className="panel peoplepanel">
   <div className="panelhead">
    <div>
     <h3>{t(admin?'Our people':'Your department teammates')}</h3>
     {!admin&&<p className="muted">{me.department||'Your department has not been assigned yet.'}</p>}
     <p role="status">{t(admin?(employees.length===1?'{count} employee':'{count} employees'):(employees.length===1?'{count} teammate':'{count} teammates'),{count:employees.length})}{search.trim()&&<> · {t('{count} matching',{count:visibleEmployees.length})}</>}</p>
     {admin&&deleted.length>0&&<label className="taskcheck"><input type="checkbox" checked={showDeleted} onChange={event=>setShowDeleted(event.target.checked)}/>{t('Show previously deleted accounts ({count})',{count:deleted.length})}</label>}
    </div>
    <div className="actions">
     {canManageInvitations&&<button type="button" className="primary" disabled={busy||invitationBusy} onClick={()=>{setInvitationError('');setInvitationReference('');setShowInvite(true);}}>{t('Invite employee')}</button>}
     <SearchBox value={search} set={setSearch}/>
    </div>
   </div>
   {directoryUnavailable&&<p className="error" role="status">{t('Your department directory is unavailable. Ask your administrator to update the app.')}</p>}
   {canManageInvitations&&<section aria-label={t('Invitations')}>
    <div className="panelhead"><div><h3>{t('Invitations')}</h3><p className="muted">{t(demoMode?'Demo only: invitations are simulated locally. No email will be sent.':'Manage email invitations to join your workspace.')}</p></div></div>
    {invitationError&&<p className="error" role="alert">{t(invitationError)}{invitationReference&&<><br/>{t('Reference: {code}',{code:invitationReference})}</>}</p>}
    {invitationSuccess&&<div className="toast" role="status"><Check size={16}/>{t(invitationSuccess)}</div>}
    {invitations.length>0?<div className="tablewrap"><table><thead><tr><th>{t('Employee')}</th><th>{t('Email')}</th><th>{t('Role')}</th><th>{t('Status')}</th><th>{t('Invited by')}</th><th>{t('Actions')}</th></tr></thead><tbody>
     {invitations.map(invitation=><tr key={invitation.id}>
      <td><strong>{invitation.employeeName}</strong></td><td>{invitation.email}</td><td>{t(invitation.role)}</td><td>{badge(invitation.status)}</td><td>{invitation.invitedByName}</td>
      <td><div className="actions">
       {['Invited','Expired'].includes(invitation.status)&&<button type="button" disabled={busy||invitationBusy} onClick={()=>invitationAction('resendInvitation',invitation.id)}>{t('Resend')}</button>}
       {invitation.status==='Invited'&&<button type="button" disabled={busy||invitationBusy} onClick={()=>invitationAction('cancelInvitation',invitation.id)}>{t('Cancel')}</button>}
       {['Cancelled','Expired'].includes(invitation.status)&&<button type="button" aria-label={t('Delete invitation')} title={t('Delete invitation')} disabled={busy||invitationBusy} onClick={()=>invitationAction('deleteInvitation',invitation.id)}><Trash2 size={14}/></button>}
      </div></td>
     </tr>)}
    </tbody></table></div>:<p className="empty">{t('No invitations yet.')}</p>}
   </section>}
   <div className="peoplegrid">{visibleEmployees.map(e=><article className="personcard" key={e.id}>
    <i className="useravatar">{e.photo?<img src={e.photo} alt={e.name}/>:initials(e.name)}</i><h3>{e.name}</h3><p>{e.designation}</p>{badge(e.role)}<hr/><small>{e.department}</small>{e.email&&<a href={'mailto:'+e.email}>{e.email}</a>}
    <RecordActions collection="employees" record={e} user={me} db={db} onEdit={onEdit} mutate={mutate} busy={busy}/>
    <div className="employeeaccess">{badge(e.status)}{e.id!==me.id&&admin&&(role==='Admin'||!['Admin','HR'].includes(e.role))&&<>{e.status!=='Deleted'&&<><select aria-label={'Role for '+e.name} disabled={busy} value={e.role} onChange={event=>mutate('employeeAccess',{id:e.id,role:event.target.value,status:e.status})}>{(role==='Admin'?['Employee','Team Leader','HR','Admin']:['Employee','Team Leader']).map(r=><option key={r} value={r}>{t(r)}</option>)}</select><button disabled={busy} onClick={()=>mutate('employeeAccess',{id:e.id,role:e.role,status:e.status==='Active'?'Inactive':'Active'})}>{t(e.status==='Pending'?'Approve account':e.status==='Active'?'Disable access':'Activate account')}</button></>}<EmployeeDeleteButton employee={e} mutate={mutate} busy={busy}/></>}</div>
   </article>)}</div>
  </section>
  {showInvite&&<div className="modalback" onClick={event=>{if(event.target===event.currentTarget&&!invitationBusy)setShowInvite(false);}}>
   <section className="modal" role="dialog" aria-modal="true" aria-labelledby="invitation-dialog-title">
    <div className="panelhead"><h3 id="invitation-dialog-title">{t('Invite employee')}</h3><button type="button" aria-label={t('Close dialog')} disabled={invitationBusy} onClick={()=>setShowInvite(false)}><X size={18}/></button></div>
    <form onSubmit={submitInvitation}>
     {invitationError&&<p className="error" role="alert">{t(invitationError)}{invitationReference&&<><br/>{t('Reference: {code}',{code:invitationReference})}</>}</p>}
     <label>{t('Full name')}<input name="employeeName" required minLength="2" maxLength="150" autoComplete="name"/></label>
     <label>{t('Email')}<input name="email" type="email" required maxLength="254" autoComplete="email"/></label>
     <label>{t('Department')}<select name="department" required defaultValue=""><option value="" disabled>{t('Select department')}</option>{departments.map(department=><option key={department} value={department}>{t(department)}</option>)}</select></label>
     <label>{t('Designation')}<input name="designation" required minLength="2" maxLength="150"/></label>
     <label>{t('Role')}<select name="role" required defaultValue="Employee">{(role==='Admin'?['Employee','Team Leader','HR','Admin']:['Employee','Team Leader']).map(item=><option key={item} value={item}>{t(item)}</option>)}</select></label>
     <button className="primary" disabled={busy||invitationBusy}>{t(demoMode?(invitationBusy?'Creating demo invitation...':'Create demo invitation'):(invitationBusy?'Sending invitation...':'Send invitation'))}</button>
    </form>
   </section>
  </div>}
 </>;
}
