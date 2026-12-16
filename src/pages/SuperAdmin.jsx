import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {ArrowDown,ArrowLeft,ArrowUp,Building2,Check,ChevronLeft,ChevronRight,Download,Eye,EyeOff,Search,X} from 'lucide-react';
import {useOrganization} from '../components/OrganizationProvider.jsx';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import DemoBadge from '../components/DemoBadge.jsx';
import {
 changeSuperAdminOrganizationStatus,getSuperAdminRole,listPlatformAuditLog,listSuperAdminOrganizations,platformAdminLogin,platformAdminLogout,resetDemoData,retrySuperAdminOrganizationProvisioning,updateSuperAdminPlan
} from '@organization-api';
import {getSuperAdminAllowedStatuses,serializePlatformAuditCsv} from '../utils/superAdmin.js';
import sawaiLogo from '../assets/sawai-logo.png';
import '../styles/superAdmin.css';

const pageSize=8;
const statuses=['Pending','Active','Suspended','Rejected'];
const initialPlanForm={plan:'Free',employeeLimit:'',expiresAt:'',reason:''};
const demoBuild=typeof import.meta.env==='undefined'||import.meta.env.MODE==='demo';

function statusClass(status){
 return `org-status org-status-${String(status||'').toLowerCase()}`;
}

function displayDate(value,t,withTime=false){
 if(!value)return t('Not provided');
 const date=new Date(value);
 return Number.isNaN(date.getTime())?t('Not provided'):date.toLocaleString(undefined,withTime?{}:{dateStyle:'medium'});
}

function actionLabel(status,currentStatus,t){
 if(status==='Active')return t(currentStatus==='Pending'?'Approve':'Activate');
 return t(status==='Rejected'?'Reject':'Suspend');
}

function emailPreview(organization,status,reason,t){
 const action=status==='Active'?(organization.status==='Pending'?'approved':'activated'):status.toLowerCase();
 const message=status==='Rejected'
  ?t('Your organization registration was rejected. Reason: {reason}',{reason})
  :status==='Suspended'
   ?t('Your organization access was suspended. Reason: {reason}',{reason})
   :status==='Active'&&organization.status==='Suspended'
    ?t('Your organization has been activated and can use TeamPulse again.')
    :t('Your organization registration has been approved and can use TeamPulse.');
 return {
  to:organization.adminEmail||organization.email,
  subject:t('TeamPulse organization update: {action}',{action}),
  message
 };
}

function handleDialogKeyDown(event,onClose){
 if(event.key==='Escape'){
  onClose();
  return;
 }
 if(event.key!=='Tab')return;
 const focusable=Array.from(event.currentTarget.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])'));
 if(!focusable.length)return;
 const first=focusable[0],last=focusable[focusable.length-1],active=event.currentTarget.ownerDocument.activeElement;
 if(event.shiftKey&&active===first){
  event.preventDefault();
  last.focus();
 }else if(!event.shiftKey&&active===last){
  event.preventDefault();
  first.focus();
 }
}

export default function SuperAdmin(){
 const {superAdminPreview,setSuperAdminPreview}=useOrganization();
 const {t}=usePreferences();
 const [organizations,setOrganizations]=useState([]);
 const [auditRows,setAuditRows]=useState([]);
 const [loading,setLoading]=useState(true);
 const [loaded,setLoaded]=useState(false);
 const [error,setError]=useState(''),[errorCode,setErrorCode]=useState('');
 const [query,setQuery]=useState('');
 const [statusFilter,setStatusFilter]=useState('All');
 const [queue,setQueue]=useState('all');
 const [sort,setSort]=useState({key:'createdAt',direction:'desc'});
 const [page,setPage]=useState(0);
 const [selected,setSelected]=useState(null);
 const [pendingAction,setPendingAction]=useState(null);
 const [reason,setReason]=useState('');
 const [planForm,setPlanForm]=useState(initialPlanForm);
 const [auditQuery,setAuditQuery]=useState('');
 const [auditFrom,setAuditFrom]=useState('');
 const [auditTo,setAuditTo]=useState('');
 const [savingPlan,setSavingPlan]=useState(false);
 const [resettingDemo,setResettingDemo]=useState(false);
 const [platformAdmin,setPlatformAdmin]=useState(null),[platformChecked,setPlatformChecked]=useState(demoBuild),[loginEmail,setLoginEmail]=useState(''),[loginPassword,setLoginPassword]=useState(''),[loginBusy,setLoginBusy]=useState(false),[loginShowPassword,setLoginShowPassword]=useState(false),[loginSuccess,setLoginSuccess]=useState(false);
 const authorized=demoBuild?superAdminPreview:Boolean(platformAdmin);

 useEffect(()=>{if(demoBuild)return;let mounted=true;getSuperAdminRole().then(admin=>{if(mounted)setPlatformAdmin(admin);}).finally(()=>{if(mounted)setPlatformChecked(true);});return()=>{mounted=false;};},[]);

 const loadData=useCallback(async()=>{
  setLoading(true);
  setError('');
  try{
   const [items,events]=await Promise.all([listSuperAdminOrganizations(),listPlatformAuditLog()]);
   setOrganizations(items);
   setAuditRows(events);
   setLoaded(true);
  }catch(failure){
   setError(failure.message);
  }finally{
   setLoading(false);
  }
 },[]);

 useEffect(()=>{
  if(authorized)loadData();
  else{
   setOrganizations([]);
   setAuditRows([]);
   setLoaded(false);
   setLoading(false);
  }
 },[authorized,loadData]);

 async function signIn(event){event.preventDefault();if(loginBusy)return;setLoginBusy(true);setError('');try{const admin=await platformAdminLogin(loginEmail.trim().toLowerCase(),loginPassword);setLoginPassword('');setLoginSuccess(true);window.setTimeout(()=>setPlatformAdmin(admin),850);}catch{setError('Invalid email or password');}finally{setLoginBusy(false);}}
 async function signOut(){try{await platformAdminLogout();}finally{setPlatformAdmin(null);setOrganizations([]);setAuditRows([]);setLoaded(false);}}

 useEffect(()=>{
  if(!selected)return;
  setPlanForm({
   plan:selected.plan||'Free',
   employeeLimit:String(selected.employeeLimit??''),
   expiresAt:selected.expiresAt||'',
   reason:''
  });
 },[selected?.id]);

 const counts=useMemo(()=>({
  total:organizations.length,
  ...Object.fromEntries(statuses.map(status=>[status,organizations.filter(org=>org.status===status).length])),
  employees:organizations.reduce((total,org)=>total+(Number(org.employeeCount)||0),0)
 }),[organizations]);

 const filtered=useMemo(()=>{
  const search=query.trim().toLowerCase();
  const rows=organizations.filter(org=>
   (queue!=='pending'||org.status==='Pending')&&
   (statusFilter==='All'||org.status===statusFilter)&&
   `${org.name} ${org.email} ${org.adminName} ${org.adminEmail}`.toLowerCase().includes(search)
  );
  if(queue==='pending')return rows.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  return rows.sort((a,b)=>{
   let comparison;
   if(sort.key==='employeeCount')comparison=(Number(a.employeeCount)||0)-(Number(b.employeeCount)||0);
   else if(sort.key==='createdAt')comparison=String(a.createdAt).localeCompare(String(b.createdAt));
   else comparison=String(a[sort.key]||'').localeCompare(String(b[sort.key]||''),undefined,{sensitivity:'base'});
   return sort.direction==='asc'?comparison:-comparison;
  });
 },[organizations,query,statusFilter,queue,sort]);

 const pageCount=Math.max(1,Math.ceil(filtered.length/pageSize));
 const visible=filtered.slice(page*pageSize,(page+1)*pageSize);
 const activeActions=selected?getSuperAdminAllowedStatuses(selected.status):[];
 const provisioningIncomplete=Boolean(selected?.status==='Active'&&(selected.provisioningError||selected.provisioningState&&selected.provisioningState!=='Active'));
 const auditFiltered=useMemo(()=>{
  const search=auditQuery.trim().toLowerCase();
  return auditRows.filter(row=>{
   const day=String(row.time||'').slice(0,10);
   return (!auditFrom||day>=auditFrom)&&(!auditTo||day<=auditTo)&&
    `${row.actor} ${row.action} ${row.target} ${row.reason} ${row.organizationId}`.toLowerCase().includes(search);
  });
 },[auditRows,auditQuery,auditFrom,auditTo]);

 function toggleSort(key){
  setSort(current=>({
   key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'
  }));
  setPage(0);
 }

 function sortHeader(label,key){
  const selectedSort=sort.key===key;
  return <th aria-sort={selectedSort?(sort.direction==='asc'?'ascending':'descending'):'none'} key={key}>
   <button type="button" className="superadmin-sort" aria-label={t('Sort by {column}',{column:t(label)})} onClick={()=>toggleSort(key)}>
    {t(label)}{selectedSort?(sort.direction==='asc'?<ArrowUp size={13}/>:<ArrowDown size={13}/>):null}
   </button>
  </th>;
 }

 async function confirmAction(event){
  event.preventDefault();
  if(!pendingAction)return;
  setError('');
  setErrorCode('');
  try{
   const updated=pendingAction.retryProvisioning?await retrySuperAdminOrganizationProvisioning(pendingAction.org.id):await changeSuperAdminOrganizationStatus(pendingAction.org.id,pendingAction.status,reason,pendingAction.org.status);
   setSelected(updated);
   setPendingAction(null);
   setReason('');
   setPage(0);
   await loadData();
  }catch(failure){
   setError(failure.message);
   setErrorCode(failure.code||'UNKNOWN');
  }
 }

 async function savePlan(event){
  event.preventDefault();
  if(!selected||savingPlan)return;
  setSavingPlan(true);
  setError('');
  try{
   const updated=await updateSuperAdminPlan(selected.id,planForm);
   setSelected(updated);
   setPlanForm(current=>({...current,reason:''}));
   await loadData();
  }catch(failure){
   setError(failure.message);
  }finally{
   setSavingPlan(false);
  }
 }

 async function resetDemo(){
  if(resettingDemo||!window.confirm(t('Reset demo data? This removes registered organizations and platform audit entries from this browser session.')))return;
  setResettingDemo(true);
  setError('');
  try{
   await resetDemoData();
   setSelected(null);
   setPendingAction(null);
   setReason('');
   setQuery('');
   setStatusFilter('All');
   setQueue('all');
   setSort({key:'createdAt',direction:'desc'});
   setPage(0);
   setAuditQuery('');
   setAuditFrom('');
   setAuditTo('');
   await loadData();
  }catch(failure){
   setError(failure.message);
  }finally{
   setResettingDemo(false);
  }
 }

 function exportAudit(){
  const content=serializePlatformAuditCsv(auditFiltered);
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='teampulse-platform-audit.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),0);
 }

 const canSavePlan=['Free','Pro'].includes(planForm.plan)&&/^\d+$/.test(planForm.employeeLimit);
 const requiresReason=pendingAction&&['Rejected','Suspended'].includes(pendingAction.status);
 const preview=pendingAction?emailPreview(pendingAction.org,pendingAction.status,reason,t):null;

 if(!demoBuild&&!platformChecked)return <main className="orgadmin-page superadmin-page"><section className="orgadmin-gate" role="status"><h1>{t('Checking platform session...')}</h1></section></main>;
 if(!demoBuild&&!platformAdmin)return <main className="platform-login-page">
  <section className="platform-login-card" aria-labelledby="platform-login-title">
   <div className="platform-login-brand"><span className="platform-login-logo-badge"><img src={sawaiLogo} alt="Sawai Associates logo"/></span><span>Sawai Associates</span></div>
   <div className="platform-login-heading"><h1 id="platform-login-title">{t('Platform Admin')}</h1><p>{t('Secure access')}</p></div>
   {loginSuccess?<div className="platform-login-success" role="status"><span className="platform-login-check"><Check size={30}/></span></div>:<>
    {error&&<p className="platform-login-error" role="alert">{t(error)}</p>}
    <form className="platform-login-form" onSubmit={signIn} noValidate>
     <label className="platform-login-label" htmlFor="platform-admin-email">{t('Email')}</label>
     <div className="platform-login-input-wrap"><input id="platform-admin-email" type="email" autoComplete="username" required maxLength="254" value={loginEmail} onChange={event=>setLoginEmail(event.target.value)}/></div>
     <label className="platform-login-label" htmlFor="platform-admin-password">{t('Password')}</label>
     <div className="platform-login-input-wrap"><input id="platform-admin-password" type={loginShowPassword?'text':'password'} autoComplete="current-password" required value={loginPassword} onChange={event=>setLoginPassword(event.target.value)}/><button className="platform-login-eye" type="button" aria-label={t(loginShowPassword?'Hide password':'Show password')} onClick={()=>setLoginShowPassword(value=>!value)}>{loginShowPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
     <button className="platform-login-submit" type="submit" disabled={loginBusy||!loginEmail.trim()||!loginPassword}>{loginBusy?<><span className="platform-login-spinner" aria-hidden="true"/>{t('Logging in...')}</>:t('Login')}</button>
    </form>
   </>}
  </section>
 </main>;

 return <main className="orgadmin-page superadmin-page">
  <div className="orgadmin-top">
   <a href="/" className="orgadmin-back"><ArrowLeft size={16}/>{t('Back to TeamPulse')}</a>
   {demoBuild&&<DemoBadge/>}
  </div>
  <div className="pagetitle">
   <div><div className="eyebrow">{t('PLATFORM ADMINISTRATION')}</div><h1>{t('Organizations')}</h1><p>{t('Review organization registrations and status.')}</p></div>
   <div className="superadmin-header-actions">
    {demoBuild&&<label className="orgadmin-toggle superadmin-role-toggle">
     <input type="checkbox" checked={superAdminPreview} onChange={event=>setSuperAdminPreview(event.target.checked)} aria-label={t('Mock platform-admin role')}/>
     {t('Mock platform-admin role')}
    </label>}
    {demoBuild&&superAdminPreview&&<button type="button" className="superadmin-reset-button" onClick={resetDemo} disabled={resettingDemo}>
     {t(resettingDemo?'Resetting demo data...':'Reset demo data')}
    </button>}
    {!demoBuild&&<button type="button" onClick={signOut}>{t('Sign out')}</button>}
   </div>
  </div>
  <div className="orgadmin-privacy" role="note">{t("Private company records are hidden. Access requires the organization's consent and is audited.")}</div>
  {/* This mock role gate is for preview only; the backend must enforce platform-admin authorization on every request. */}
  {!authorized?<section className="orgadmin-gate superadmin-not-authorized" role="status"><Building2 size={22}/><h2>{t('Not authorized')}</h2><p>{t('A platform-admin session is required to view this area.')}</p></section>:<>
   {error&&<p role="alert" className="error">{t(error)}{errorCode&&<small>Reference: {errorCode}</small>}</p>}
   {!loaded&&loading?<section className="panel superadmin-loading" role="status">{t('Loading organizations and platform audit log...')}</section>:
    !loaded&&error?<section className="panel superadmin-loading"><p>{t('Unable to load Super Admin data.')}</p><button type="button" onClick={loadData}>{t('Retry')}</button></section>:<>
     <section className="superadmin-summary" aria-label={t('Organization summary')}>
      {[
       ['Total organizations',counts.total,'total'],
       ...statuses.map(status=>[status,counts[status],status.toLowerCase()]),
       ['Total employees',counts.employees,'employees']
      ].map(([label,value,tone])=><article className={`panel superadmin-summary-card summary-${tone}`} key={label}>
       <span>{t(label)}</span><strong>{value}</strong>
      </article>)}
     </section>
     <section className="panel superadmin-table-panel" aria-labelledby="superadmin-list-title">
      <div className="superadmin-section-title"><div><h2 id="superadmin-list-title">{t('Organizations')}</h2><p>{t('Company profile and organization-level counts only.')}</p></div></div>
      <div className="superadmin-tabs" role="group" aria-label={t('Organization queues')}>
       <button type="button" aria-pressed={queue==='all'} onClick={()=>{setQueue('all');setPage(0);}}>{t('All organizations')}</button>
       <button type="button" aria-pressed={queue==='pending'} onClick={()=>{setQueue('pending');setPage(0);}}>{t('Pending review')} <span>{counts.Pending}</span></button>
      </div>
      <div className="orgadmin-filters superadmin-filters">
       <label className="search"><Search size={16}/><input aria-label={t('Search organizations')} placeholder={t('Search organizations')} value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}}/></label>
       <label>{t('Status')}<select value={statusFilter} onChange={event=>{setStatusFilter(event.target.value);setPage(0);}}><option value="All">{t('All statuses')}</option>{statuses.map(status=><option key={status} value={status}>{t(status)}</option>)}</select></label>
      </div>
      {loading?<div className="superadmin-inline-loading" role="status">{t('Refreshing organizations...')}</div>:
       <div className="tablewrap superadmin-tablewrap">
        <table>
         <thead><tr>
          <th>{t('Logo')}</th>{sortHeader('Organization','name')}<th>{t('Email')}</th>{sortHeader('Status','status')}{sortHeader('Plan','plan')}{sortHeader('Employee count','employeeCount')}{sortHeader('Created date','createdAt')}<th>{t('Details')}</th>
         </tr></thead>
         <tbody>{visible.map(org=><tr key={org.id}>
          <td><span className="orgadmin-logo">{org.logo?<img src={org.logo} alt={t('Logo for {organization}',{organization:org.name})}/>:<Building2 size={16} aria-hidden="true"/>}</span></td>
          <td><button type="button" className="orgadmin-org" onClick={()=>setSelected(org)}>{org.name}</button></td>
          <td>{org.email||t('Not provided')}</td>
          <td><span className={statusClass(org.status)}>{t(org.status)}</span></td>
          <td>{t(org.plan||'Not provided')}</td>
          <td>{Number(org.employeeCount)||0}</td>
          <td>{displayDate(org.createdAt,t)}</td>
          <td><button type="button" aria-label={t('View details for {organization}',{organization:org.name})} onClick={()=>setSelected(org)}>{t('Details')}</button></td>
         </tr>)}</tbody>
        </table>
        {!visible.length&&<div className="empty">{t(filtered.length?'No organizations match your filters.':queue==='pending'?'No organizations are awaiting review.':'No organizations found.')}</div>}
       </div>}
      <div className="orgadmin-pagination">
       <span>{t('Page {page} of {pages}',{page:page+1,pages:pageCount})} · {t('{count} organizations',{count:filtered.length})}</span>
       <div><button type="button" aria-label={t('Previous page')} disabled={page===0} onClick={()=>setPage(value=>Math.max(0,value-1))}><ChevronLeft size={16}/></button><button type="button" aria-label={t('Next page')} disabled={page+1>=pageCount} onClick={()=>setPage(value=>Math.min(pageCount-1,value+1))}><ChevronRight size={16}/></button></div>
      </div>
     </section>

     <section className="panel superadmin-audit-panel" aria-labelledby="platform-audit-title">
      <div className="superadmin-section-title"><div><h2 id="platform-audit-title">{t('Platform Audit Log')}</h2><p>{t(demoBuild?'Mock record of Super Admin actions. No email is sent from this demo.':'Organization administration actions are recorded here.')}</p></div></div>
      <div className="audit-controls superadmin-audit-controls">
       <label className="search"><Search size={16}/><input aria-label={t('Search platform audit log')} placeholder={t('Search platform audit log')} value={auditQuery} onChange={event=>setAuditQuery(event.target.value)}/></label>
       <label>{t('From')}<input type="date" value={auditFrom} onChange={event=>setAuditFrom(event.target.value)}/></label>
       <label>{t('To')}<input type="date" value={auditTo} onChange={event=>setAuditTo(event.target.value)}/></label>
       <button type="button" onClick={exportAudit} disabled={!auditFiltered.length}><Download size={15}/>{t('Export CSV')}</button>
      </div>
      {loading?<div className="superadmin-inline-loading" role="status">{t('Refreshing audit log...')}</div>:
       <div className="tablewrap superadmin-tablewrap">
        <table><thead><tr>{['Actor','Action','Target organization','Reason','Time'].map(label=><th key={label}>{t(label)}</th>)}</tr></thead>
         <tbody>{auditFiltered.map(row=><tr key={row.id}><td>{t(row.actor)}</td><td>{t(row.action)}</td><td>{row.target}</td><td>{row.reason||t('Not provided')}</td><td>{displayDate(row.time,t,true)}</td></tr>)}</tbody>
        </table>
        {!auditFiltered.length&&<div className="empty">{t(auditRows.length?'No audit events match your filters.':'No platform actions recorded yet.')}</div>}
       </div>}
     </section>
    </>}
  </>}

  {selected&&authorized&&<div className="superadmin-overlay" onMouseDown={event=>{if(event.target===event.currentTarget)setSelected(null);}}>
   <section className="orgadmin-drawer superadmin-drawer" role="dialog" aria-modal="true" aria-labelledby="superadmin-detail-title" onKeyDown={event=>handleDialogKeyDown(event,()=>setSelected(null))}>
   <div className="panelhead"><h2 id="superadmin-detail-title">{t('Organization details')}</h2><button type="button" autoFocus aria-label={t('Close organization details')} onClick={()=>setSelected(null)}><X size={18}/></button></div>
    <div className="orgadmin-detailbody superadmin-detailbody">
     <div className="superadmin-company-heading">
      <span className="orgadmin-logo orgadmin-logo-large">{selected.logo?<img src={selected.logo} alt={t('Logo for {organization}',{organization:selected.name})}/>:<Building2 size={23} aria-hidden="true"/>}</span>
      <div><h3>{selected.name}</h3><span className={statusClass(selected.status)}>{t(selected.status)}</span></div>
     </div>
     <dl className="superadmin-profile">
      {[
       ['Company email',selected.email],['Admin name',selected.adminName],['Admin email',selected.adminEmail],
       ['Industry',selected.industry],['Contact phone',selected.contactNumber],['Address',selected.address],
       ['Country',selected.country],['Employee count',Number(selected.employeeCount)||0],['Created date',displayDate(selected.createdAt,t)],
       ['Employee limit',selected.employeeLimit===''?null:selected.employeeLimit],['Expiry date',selected.expiresAt||null]
      ].map(([label,value])=><div key={label}><dt>{t(label)}</dt><dd>{value===null||value===undefined||value===''?t('Not provided'):String(value)}</dd></div>)}
     </dl>
     <section className="superadmin-plan-section" aria-labelledby="superadmin-plan-title">
      <h3 id="superadmin-plan-title">{t('Plan controls')}</h3>
      <form className="superadmin-plan-form" onSubmit={savePlan}>
       <label>{t('Plan (Free or Pro)')}<select value={planForm.plan} onChange={event=>setPlanForm(current=>({...current,plan:event.target.value}))}>
        {!['Free','Pro'].includes(selected.plan)&&<option value={selected.plan}>{t('Current plan: {plan}',{plan:selected.plan})}</option>}
        <option value="Free">{t('Free')}</option><option value="Pro">{t('Pro')}</option>
       </select></label>
       <label>{t('Employee limit')}<input type="number" min="0" step="1" required value={planForm.employeeLimit} onChange={event=>setPlanForm(current=>({...current,employeeLimit:event.target.value}))}/></label>
       <label>{t('Expiry date')}<input type="date" value={planForm.expiresAt} onChange={event=>setPlanForm(current=>({...current,expiresAt:event.target.value}))}/></label>
       <label>{t('Change reason (optional)')}<textarea rows={2} maxLength={500} value={planForm.reason} onChange={event=>setPlanForm(current=>({...current,reason:event.target.value}))}/></label>
       <button type="submit" className="primary" disabled={!canSavePlan||savingPlan}>{t(savingPlan?'Saving...':'Save plan controls')}</button>
      </form>
     </section>
     <section className="superadmin-history" aria-labelledby="superadmin-history-title">
      <h3 id="superadmin-history-title">{t('Status history')}</h3>
      {selected.statusHistory?.length?<ol>{[...selected.statusHistory].reverse().map((entry,index)=><li key={`${entry.time}-${index}`}>
       <span className="superadmin-history-dot" aria-hidden="true"/>
       <div><strong>{t(entry.status)}</strong><p>{t('By {actor}',{actor:entry.actor})} · {displayDate(entry.time,t,true)}</p><p>{entry.reason||t('No reason provided.')}</p></div>
      </li>)}</ol>:<p>{t('No status history recorded.')}</p>}
     </section>
     <div className="orgadmin-actions superadmin-status-actions">
      {provisioningIncomplete&&<button type="button" className="primary" onClick={()=>{setPendingAction({org:selected,status:'Active',retryProvisioning:true});setReason('');}}>{t('Retry provisioning')}</button>}
      {activeActions.map(status=><button type="button" key={status} className={status==='Rejected'?'orgadmin-danger':'primary'} onClick={()=>{setPendingAction({org:selected,status});setReason('');}}>
       {actionLabel(status,selected.status,t)}
      </button>)}
     </div>
    </div>
   </section>
  </div>}

  {pendingAction&&authorized&&<div className="superadmin-overlay superadmin-confirm-overlay" onMouseDown={event=>{if(event.target===event.currentTarget)setPendingAction(null);}}>
   <section className="modal superadmin-confirm" role="dialog" aria-modal="true" aria-labelledby="superadmin-confirm-title" onKeyDown={event=>handleDialogKeyDown(event,()=>setPendingAction(null))}>
    <div className="panelhead"><h2 id="superadmin-confirm-title">{t(pendingAction.retryProvisioning?'Confirm provisioning retry':'Confirm {action}',{action:actionLabel(pendingAction.status,pendingAction.org.status,t)})}</h2><button type="button" aria-label={t('Close confirmation dialog')} onClick={()=>setPendingAction(null)}><X size={18}/></button></div>
    <form className="superadmin-confirm-body" onSubmit={confirmAction}>
     <p>{t(pendingAction.retryProvisioning?'Retry organization provisioning for {organization}?':'Change {organization} to {status}?',{organization:pendingAction.org.name,status:t(pendingAction.status)})}</p>
     {error&&<p role="alert" className="error">{t(error)}{errorCode&&<small>Reference: {errorCode}</small>}</p>}
     <label>{t(requiresReason?'Reason (required)':'Reason (optional)')}
      <textarea autoFocus value={reason} maxLength={500} minLength={requiresReason?10:0} required={Boolean(requiresReason)} onChange={event=>setReason(event.target.value)} aria-describedby="superadmin-reason-help"/>
     </label>
     <small id="superadmin-reason-help">{t(requiresReason?'Enter at least 10 non-space characters.':'A reason will be recorded in the platform audit log.')}</small>
     <section className="superadmin-email-preview" aria-label={t('Email preview')}>
      <h3>{t('Email preview')}</h3><p><strong>{t('To')}:</strong> {preview.to||t('No organization email on file')}</p>
      <p><strong>{t('Subject')}:</strong> {preview.subject}</p><p>{preview.message}</p>
      <small>{t('Preview only. This mock does not send email.')}</small>
     </section>
     <div className="orgadmin-actions"><button type="button" onClick={()=>setPendingAction(null)}>{t('Cancel')}</button><button type="submit" className="primary" disabled={Boolean(requiresReason&&reason.trim().length<10)}>{t('Confirm')}</button></div>
    </form>
   </section>
  </div>}
 </main>;
}
