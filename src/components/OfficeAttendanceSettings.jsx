import React,{useEffect,useState} from 'react';
import {Save} from 'lucide-react';
import {request} from '../data/client.js';
import {useOrganization} from './OrganizationProvider.jsx';
const demoBuild=typeof import.meta.env==='undefined'||import.meta.env.MODE==='demo';
export default function OfficeAttendanceSettings({db,role,onDirtyChange}){
 const {organization,updateOrganization}=useOrganization();
 const {officeStartTime='09:30',gracePeriodMinutes=15}=db.officeAttendance||{};
 const [saved,setSaved]=useState({officeStartTime,gracePeriodMinutes}),[start,setStart]=useState(officeStartTime),[grace,setGrace]=useState(String(gracePeriodMinutes)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{const next={officeStartTime,gracePeriodMinutes};setSaved(next);setStart(next.officeStartTime);setGrace(String(next.gracePeriodMinutes));},[officeStartTime,gracePeriodMinutes]);
 const dirty=start!==saved.officeStartTime||String(grace)!==String(saved.gracePeriodMinutes);
 useEffect(()=>{onDirtyChange?.('officeAttendance',dirty);},[dirty,onDirtyChange]);
 async function save(event){event.preventDefault();setError('');setNotice('');setBusy(true);try{const saved=await request('saveOfficeAttendanceSettings',{officeStartTime:start,gracePeriodMinutes:Number(grace)});db.officeAttendance=saved;if(demoBuild)await updateOrganization(organization.id,saved);setSaved(saved);setStart(saved.officeStartTime);setGrace(String(saved.gracePeriodMinutes));setNotice('Office attendance settings saved.');}catch(cause){setError(cause.message||'Could not save office timing.');}finally{setBusy(false);}}
 if(!['Admin','HR'].includes(role))return null;
 return <section className="panel orgsettings"><h3>Office attendance</h3><p>Late status is calculated at punch in using India Standard Time.</p>{error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}<form className="profilefields" onSubmit={save}><label>Office start time<input type="time" required value={start} onChange={e=>setStart(e.target.value)}/></label><label>Grace period (minutes)<input type="number" min="0" max="240" step="1" required value={grace} onChange={e=>setGrace(e.target.value)}/></label><button className="primary" disabled={busy||!dirty}><Save size={16}/>{busy?'Saving...':'Save office timing'}</button></form></section>;
}
