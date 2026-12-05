import React,{useEffect,useMemo,useState} from 'react';
import {ArrowLeft,Download,Search} from 'lucide-react';
import {getAuditLog} from '../data/organizationApi.js';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import DemoBadge from '../components/DemoBadge.jsx';

function csvCell(value){return `"${String(value??'').replace(/"/g,'""')}"`;}
export default function AuditLog(){
 const {t}=usePreferences();
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [query,setQuery]=useState(''),[date,setDate]=useState('');
 useEffect(()=>{getAuditLog().then(setRows).catch(err=>setError(err.message)).finally(()=>setLoading(false));},[]);
 const filtered=useMemo(()=>rows.filter(row=>(!date||row.time.slice(0,10)===date)&&`${row.actor} ${row.action} ${row.target}`.toLowerCase().includes(query.toLowerCase())),[rows,date,query]);
 function exportCsv(){
  const content=[['Actor','Action','Target','Time'],...filtered.map(row=>[row.actor,row.action,row.target,row.time])].map(row=>row.map(csvCell).join(',')).join('\r\n');
  const link=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  link.href=url;link.download='teampulse-audit-log.csv';link.click();URL.revokeObjectURL(url);
 }
 return <section className="audit-page"><div className="orgadmin-top"><a href="/dashboard" className="orgadmin-back"><ArrowLeft size={16}/>{t('Back to workspace')}</a><DemoBadge/></div><div className="pagetitle"><div><div className="eyebrow">{t('ADMIN')}</div><h1>{t('Audit log')}</h1><p>{t('Read-only activity history for this demo workspace.')}</p></div></div>
  {error&&<p role="alert" className="error">{t(error)}</p>}
  <section className="panel audit-panel"><div className="audit-controls"><label className="search"><Search size={16}/><input aria-label={t('Search audit log')} placeholder={t('Search audit log')} value={query} onChange={event=>setQuery(event.target.value)}/></label><label>{t('Date')}<input type="date" value={date} onChange={event=>setDate(event.target.value)}/></label><button onClick={exportCsv} disabled={!filtered.length}><Download size={15}/>{t('Export CSV')}</button></div>
   {loading?<div className="empty" role="status">{t('Loading audit events...')}</div>:<div className="tablewrap"><table><thead><tr>{['Actor','Action','Target','Time'].map(label=><th key={label}>{t(label)}</th>)}</tr></thead><tbody>{filtered.map(row=><tr key={row.id}><td>{t(row.actor)}</td><td>{t(row.action)}</td><td>{t(row.target)}</td><td>{new Date(row.time).toLocaleString()}</td></tr>)}</tbody></table>{!filtered.length&&<div className="empty">{t('No audit events match your filters.')}</div>}</div>}
  </section>
 </section>;
}
