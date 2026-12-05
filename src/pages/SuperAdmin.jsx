import React,{useMemo,useState} from 'react';
import {ArrowLeft,Building2,ChevronLeft,ChevronRight,Search,X} from 'lucide-react';
import {useOrganization} from '../components/OrganizationProvider.jsx';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import DemoBadge from '../components/DemoBadge.jsx';

const pageSize=6;
const statusClass=status=>`org-status org-status-${String(status).toLowerCase()}`;
export default function SuperAdmin(){
 const {organizations,setOrganizationStatus,superAdminPreview,setSuperAdminPreview}=useOrganization();
 const {t}=usePreferences();
 const [query,setQuery]=useState(''),[statusFilter,setStatusFilter]=useState('All'),[page,setPage]=useState(0);
 const [selected,setSelected]=useState(null),[pendingAction,setPendingAction]=useState(null),[reason,setReason]=useState(''),[error,setError]=useState('');
 const filtered=useMemo(()=>organizations.filter(org=>(statusFilter==='All'||org.status===statusFilter)&&`${org.name} ${org.email}`.toLowerCase().includes(query.toLowerCase())),[organizations,statusFilter,query]);
 const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
 const visible=filtered.slice(page*pageSize,(page+1)*pageSize);
 const actions=org=>org.status==='Pending'?['Active','Rejected']:org.status==='Active'?['Suspended']:org.status==='Suspended'?['Active']:[];
 async function confirmAction(){
  if(!pendingAction)return;
  setError('');
  try{
   const updated=await setOrganizationStatus(pendingAction.org.id,pendingAction.status,reason);
   setSelected(updated);setPendingAction(null);setReason('');
  }catch(err){setError(err.message);}
 }
 return <main className="orgadmin-page">
  <div className="orgadmin-top"><a href="/" className="orgadmin-back"><ArrowLeft size={16}/>{t('Back to TeamPulse')}</a><DemoBadge/></div>
  <div className="pagetitle"><div><div className="eyebrow">{t('PLATFORM ADMINISTRATION')}</div><h1>{t('Organizations')}</h1><p>{t('Review organization registrations and demo status.')}</p></div><label className="orgadmin-toggle"><input type="checkbox" checked={superAdminPreview} onChange={event=>setSuperAdminPreview(event.target.checked)}/>{t('Mock Super Admin role')}</label></div>
  <div className="orgadmin-privacy" role="note">{t('Super Admin must not see private company records unless explicitly authorized and audited.')}</div>
  {!superAdminPreview?<section className="orgadmin-gate"><Building2 size={22}/><h2>{t('Preview role disabled')}</h2><p>{t('Enable the mock-only role switch to preview platform administration.')}</p></section>:<>
   {error&&<p role="alert" className="error">{t(error)}</p>}
   <section className="panel orgadmin-table">
    <div className="orgadmin-filters"><label className="search"><Search size={16}/><input aria-label={t('Search organizations')} placeholder={t('Search organizations')} value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}}/></label><label>{t('Status')}<select value={statusFilter} onChange={event=>{setStatusFilter(event.target.value);setPage(0);}}><option>All</option>{['Pending','Active','Suspended','Rejected'].map(item=><option key={item}>{t(item)}</option>)}</select></label></div>
    <div className="tablewrap"><table><thead><tr>{['Organization','Email','Status','Plan','Employees','Created'].map(column=><th key={column}>{t(column)}</th>)}<th>{t('Actions')}</th></tr></thead><tbody>
     {visible.map(org=><tr key={org.id}><td><button className="orgadmin-org" onClick={()=>setSelected(org)}><span className="orgadmin-logo">{org.logo?<img src={org.logo} alt=""/>:<Building2 size={16}/>}</span><strong>{org.name}</strong></button></td><td>{org.email}</td><td><span className={statusClass(org.status)}>{t(org.status)}</span></td><td>{t(org.plan)}</td><td>{org.employeeCount||0}</td><td>{new Date(org.createdAt).toLocaleDateString()}</td><td><button type="button" onClick={()=>setSelected(org)}>{t('Details')}</button></td></tr>)}
    </tbody></table>{!visible.length&&<div className="empty">{t('No organizations match your filters.')}</div>}</div>
    <div className="orgadmin-pagination"><span>{t('Page {page} of {pages}',{page:page+1,pages})}</span><div><button aria-label={t('Previous page')} disabled={page===0} onClick={()=>setPage(value=>Math.max(0,value-1))}><ChevronLeft size={16}/></button><button aria-label={t('Next page')} disabled={page+1>=pages} onClick={()=>setPage(value=>Math.min(pages-1,value+1))}><ChevronRight size={16}/></button></div></div>
   </section>
  </>}
  {selected&&<div className="modalback" onClick={()=>setSelected(null)}><section className="orgadmin-drawer" role="dialog" aria-modal="true" aria-labelledby="orgadmin-detail-title" onClick={event=>event.stopPropagation()}><div className="panelhead"><h2 id="orgadmin-detail-title">{t('Organization details')}</h2><button aria-label={t('Close details')} onClick={()=>setSelected(null)}><X size={18}/></button></div><div className="orgadmin-detailbody"><span className="orgadmin-logo orgadmin-logo-large">{selected.logo?<img src={selected.logo} alt=""/>:<Building2 size={23}/>}</span><h3>{selected.name}</h3><p>{selected.email}</p><dl>{[['Status',selected.status],['Plan',selected.plan],['Industry',selected.industry],['Phone',selected.contactNumber],['Address',selected.address],['Employees',selected.employeeCount||0],['Created',new Date(selected.createdAt).toLocaleString()],['Reason',selected.statusReason||'—']].map(([label,value])=><div key={label}><dt>{t(label)}</dt><dd>{t(String(value))}</dd></div>)}</dl><div className="orgadmin-actions">{actions(selected).map(status=><button key={status} className={status==='Rejected'?'orgadmin-danger':'primary'} onClick={()=>{setPendingAction({org:selected,status});setReason('');}}>{t(status==='Active'?selected.status==='Pending'?'Approve':'Activate':status==='Rejected'?'Reject':'Suspend')}</button>)}</div></div></section></div>}
  {pendingAction&&<div className="modalback" onClick={()=>setPendingAction(null)}><section className="modal orgadmin-confirm" role="dialog" aria-modal="true" aria-labelledby="orgadmin-confirm-title" onClick={event=>event.stopPropagation()}><div className="panelhead"><h2 id="orgadmin-confirm-title">{t('Confirm {action}',{action:pendingAction.status})}</h2><button aria-label={t('Close confirmation')} onClick={()=>setPendingAction(null)}><X size={18}/></button></div><div className="orgadmin-confirm-body"><p>{t('Change {organization} to {status}?',{organization:pendingAction.org.name,status:pendingAction.status})}</p><label>{t('Reason (optional)')}<textarea value={reason} maxLength={500} onChange={event=>setReason(event.target.value)}/></label><div className="orgadmin-actions"><button onClick={()=>setPendingAction(null)}>{t('Cancel')}</button><button className="primary" onClick={confirmAction}>{t('Confirm')}</button></div></div></section></div>}
 </main>;
}
