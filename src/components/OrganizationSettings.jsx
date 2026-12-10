import React,{useEffect,useState} from 'react';
import {Building2,ImagePlus,Save} from 'lucide-react';
import {useOrganization} from './OrganizationProvider.jsx';
import {usePreferences} from './PreferencesProvider.jsx';
import {applyBrandTokens} from '../utils/organizationBranding.js';
import {validateOrganizationLogo} from '../utils/organizationValidation.js';
import {isValidTimeZone} from '../utils/meetings.js';
import {request} from '../data/client.js';
import {compressOrganizationLogo} from '../utils/compressOrganizationLogo.js';

const workingDaysList=[['Monday',1],['Tuesday',2],['Wednesday',3],['Thursday',4],['Friday',5],['Saturday',6],['Sunday',0]];
export default function OrganizationSettings({realMode=false,branding,onBrandingChange}){
 const {organization,updateOrganization}=useOrganization();
 const {theme,t}=usePreferences();
 const [draft,setDraft]=useState(null),[logoError,setLogoError]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{setDraft({...organization,timezone:organization.timezone||'Asia/Kolkata',workingDays:organization.workingDays||[1,2,3,4,5],holidays:organization.holidays||[],departments:organization.departments||[],designations:organization.designations||[]});},[organization]);
 useEffect(()=>{if(!draft)return;applyBrandTokens(document.documentElement.style,draft.brandColor,theme);},[draft?.brandColor,theme]);
 useEffect(()=>()=>{applyBrandTokens(document.documentElement.style,organization.brandColor,theme);},[organization.brandColor,theme]);
 if(realMode)return <TenantBrandingSettings branding={branding} onBrandingChange={onBrandingChange}/>;
 if(!draft)return <div className="empty" role="status">{t('Loading organization settings...')}</div>;
 const set=(key,value)=>setDraft(current=>({...current,[key]:value}));
 async function save(event){
  event.preventDefault();setError('');setNotice('');if(!isValidTimeZone(draft.timezone)){setError('Enter a valid IANA time zone.');return;}setBusy(true);
  try{
   const saved=await updateOrganization(organization.id,{
    name:draft.name.trim(),email:draft.email.trim().toLowerCase(),contactNumber:draft.contactNumber.trim(),address:draft.address.trim(),
    logo:draft.logo,brandColor:draft.brandColor,timezone:draft.timezone,workingDays:draft.workingDays,holidays:draft.holidays,
    departments:draft.departments,designations:draft.designations,shiftPlaceholder:draft.shiftPlaceholder,officeTimingPlaceholder:draft.officeTimingPlaceholder
   });
   setDraft(current=>({...current,...saved}));setNotice('Organization profile saved.');
  }catch(err){setError(err.message);}
  finally{setBusy(false);}
 }
 async function changeLogo(event){
  const file=event.target.files?.[0];if(!file)return;
  const message=await validateOrganizationLogo(file);
  if(message){setLogoError(message);event.target.value='';return;}
  setLogoError('');
  const reader=new FileReader();reader.onerror=()=>setLogoError('The selected logo could not be read.');
  reader.onload=()=>set('logo',String(reader.result||''));
  reader.readAsDataURL(file);
 }
 const arrayField=key=>Array.isArray(draft[key])?draft[key].join('\n'):'';
 return <section className="panel orgsettings">
  <div className="orgsettings-heading"><span className="orgsettings-logo">{draft.logo?<img src={draft.logo} alt=""/>:<Building2 size={20}/>}</span><div><h3>{t('Organization profile')}</h3><p>{t('Manage company details and workspace branding.')}</p></div></div>
  {error&&<p className="error" role="alert">{t(error)}</p>}{notice&&<p className="authsuccess" role="status">{t(notice)}</p>}
  <form onSubmit={save} className="orgsettings-form">
   <div className="profilefields"><label>{t('Company name')}<input required maxLength={120} value={draft.name||''} onChange={event=>set('name',event.target.value)}/></label><label>{t('Company email')}<input type="email" required maxLength={254} value={draft.email||''} onChange={event=>set('email',event.target.value)}/></label><label>{t('Phone')}<input type="tel" maxLength={25} value={draft.contactNumber||''} onChange={event=>set('contactNumber',event.target.value)}/></label><label>{t('Address')}<input maxLength={500} value={draft.address||''} onChange={event=>set('address',event.target.value)}/></label><label>{t('IANA time zone')}<input required value={draft.timezone} onChange={event=>set('timezone',event.target.value)} placeholder="Asia/Kolkata"/></label></div>
   <div className="orgsettings-branding"><label>{t('Brand color')}<span className="orgsettings-colorfield"><input type="color" value={/^#[0-9a-f]{6}$/i.test(draft.brandColor)?draft.brandColor:'#e6007e'} onChange={event=>set('brandColor',event.target.value)}/><input aria-label={t('Brand color hex value')} value={draft.brandColor||'#e6007e'} maxLength={7} pattern="#[0-9a-fA-F]{6}" onChange={event=>set('brandColor',event.target.value)}/></span></label><div className="orgsettings-preview" style={{'--preview-brand':draft.brandColor||'#e6007e'}}><span>{t('Live preview')}</span><button type="button" className="primary">{t('Sample button')}</button></div></div>
   <section className="orgsettings-email-preview"><div className="eyebrow">{t('EMAIL PREVIEW · DEMO DATA')}</div><div className="orgsettings-email-brand">{draft.logo?<img src={draft.logo} alt=""/>:<Building2 size={20}/>}<strong>{draft.name}</strong></div><p>{t('Welcome to {organization} on TeamPulse. Your team workspace is ready.',{organization:draft.name})}</p><small>{t('Preview only. No email will be sent.')}</small></section>
   <label className="orgsettings-logo-picker">{t('Company logo')}<span>{draft.logo&&<span className="orgsettings-logo orgsettings-logo-preview"><img src={draft.logo} alt={t('Company logo preview')}/></span>}<span className="orgsettings-file"><ImagePlus size={16}/>{t('Choose PNG, JPG, or WebP logo')}<input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={changeLogo}/></span></span>{logoError&&<small className="field-error" role="alert">{t(logoError)}</small>}</label>
   <fieldset className="orgsettings-workingdays"><legend>{t('Working days')}</legend><div>{workingDaysList.map(([label,value])=><label key={label}><input type="checkbox" checked={draft.workingDays.includes(value)} onChange={event=>set('workingDays',event.target.checked?[...draft.workingDays,value]:draft.workingDays.filter(day=>day!==value))}/>{t(label)}</label>)}</div></fieldset>
   <label>{t('Holiday list')}<textarea rows="4" value={arrayField('holidays')} placeholder={t('One holiday per line')} onChange={event=>set('holidays',event.target.value.split('\n').map(line=>line.trim()).filter(Boolean))}/></label>
   <div className="profilefields"><label>{t('Departments')}<textarea rows="4" value={arrayField('departments')} placeholder={t('One department per line')} onChange={event=>set('departments',event.target.value.split('\n').map(line=>line.trim()).filter(Boolean))}/></label><label>{t('Designations')}<textarea rows="4" value={arrayField('designations')} placeholder={t('One designation per line')} onChange={event=>set('designations',event.target.value.split('\n').map(line=>line.trim()).filter(Boolean))}/></label></div>
   <div className="profilefields"><label>{t('Shift configuration')}<input disabled placeholder={t('Shift setup will be available later')} value={draft.shiftPlaceholder||''} onChange={event=>set('shiftPlaceholder',event.target.value)}/></label><label>{t('Office timing')}<input disabled placeholder={t('Office timing setup will be available later')} value={draft.officeTimingPlaceholder||''} onChange={event=>set('officeTimingPlaceholder',event.target.value)}/></label></div>
   <button className="primary" disabled={busy}><Save size={16}/>{t(busy?'Saving...':'Save organization settings')}</button>
  </form>
  <div className="orgsettings-links"><a href="/audit-log">{t('View audit log')}</a><span><span className="demo-badge">{t('Demo data')}</span></span></div>
 </section>;
}

function TenantBrandingSettings({branding={},onBrandingChange}){
 const {t}=usePreferences();
 const [name,setName]=useState(branding.name||'TeamPulse'),[logo,setLogo]=useState(branding.logo||''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{setName(branding.name||'TeamPulse');setLogo(branding.logo||'');},[branding.name,branding.logo]);
 async function chooseLogo(event){const file=event.target.files?.[0];if(!file)return;setError('');setNotice('');try{setLogo(await compressOrganizationLogo(file));}catch(cause){setError(cause.message||'The selected logo could not be read.');event.target.value='';}}
 async function save(event){event.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');try{const saved=await request('saveOrganizationBranding',{name,logo});setName(saved.name);setLogo(saved.logo||'');onBrandingChange?.(saved);setNotice('Organization branding saved.');}catch(cause){setError(cause.message||'Organization branding could not be saved.');}finally{setBusy(false);}}
 return <section className="panel orgsettings"><div className="orgsettings-heading"><span className="orgsettings-logo">{logo?<img src={logo} alt={t('{name} logo',{name})}/>:<Building2 size={20}/>}</span><div><h3>{t('Organization profile')}</h3><p>{t('Manage your company name and logo for everyone in this workspace.')}</p></div></div>{error&&<p className="error" role="alert">{t(error)}</p>}{notice&&<p className="authsuccess" role="status">{t(notice)}</p>}<form className="orgsettings-form" onSubmit={save}><label>{t('Company name')}<input required minLength="2" maxLength="120" value={name} onChange={event=>setName(event.target.value)}/></label><label className="orgsettings-logo-picker">{t('Company logo')}<span>{logo&&<span className="orgsettings-logo orgsettings-logo-preview"><img src={logo} alt={t('Company logo preview')}/></span>}<span className="orgsettings-file"><ImagePlus size={16}/>{t('Choose PNG, JPG, or WebP logo')}<input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={chooseLogo}/></span>{logo&&<button type="button" onClick={()=>setLogo('')}>{t('Remove logo')}</button>}</span></label><small>{t('PNG, JPG, or WebP · up to 1 MB before compression.')}</small><button className="primary" disabled={busy}><Save size={16}/>{t(busy?'Saving...':'Save organization branding')}</button></form></section>;
}
