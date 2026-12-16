import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Building2,ImagePlus,Save} from 'lucide-react';
import {useOrganization} from './OrganizationProvider.jsx';
import {usePreferences} from './PreferencesProvider.jsx';
import {applyBrandTokens} from '../utils/organizationBranding.js';
import {validateOrganizationLogo} from '../utils/organizationValidation.js';
import {isValidTimeZone} from '../utils/meetings.js';
import {request} from '../data/client.js';
import {compressOrganizationLogo} from '../utils/compressOrganizationLogo.js';
import BrandPaletteEditor from './BrandPaletteEditor.jsx';
import OfficeAttendanceSettings from './OfficeAttendanceSettings.jsx';
import {DEFAULT_BRAND_COLORS,extractLogoPalette,normalizeOrganizationBranding,validateOrganizationTheme} from '../utils/organizationBranding.js';

const workingDaysList=[['Monday',1],['Tuesday',2],['Wednesday',3],['Thursday',4],['Friday',5],['Saturday',6],['Sunday',0]];
export default function OrganizationSettings({realMode=false,branding,onBrandingChange,onDirtyChange,role,db}){
 const {organization,updateOrganization}=useOrganization();
 const {theme,t}=usePreferences();
 const [draft,setDraft]=useState(null),[logoError,setLogoError]=useState(''),[logoNotice,setLogoNotice]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const makeOrganizationDraft=value=>({...value,timezone:value.timezone||'Asia/Kolkata',workingDays:value.workingDays||[1,2,3,4,5],holidays:value.holidays||[],departments:value.departments||[],designations:value.designations||[],primaryColor:value.primaryColor||value.brandColor||DEFAULT_BRAND_COLORS.primaryColor,secondaryColor:value.secondaryColor||DEFAULT_BRAND_COLORS.secondaryColor,accentColor:value.accentColor||DEFAULT_BRAND_COLORS.accentColor,themeMode:value.themeMode||'AUTO'});
 useEffect(()=>{setDraft(makeOrganizationDraft(organization));},[organization]);
 useLayoutEffect(()=>{
  if(!draft||realMode)return;
  applyBrandTokens(document.documentElement.style,normalizeOrganizationBranding(draft),theme);
  return ()=>applyBrandTokens(document.documentElement.style,normalizeOrganizationBranding(organization),theme);
 },[draft?.primaryColor,draft?.secondaryColor,draft?.accentColor,theme,realMode,organization]);
 useEffect(()=>{if(!draft||realMode)return;const changed=['name','email','contactNumber','address','logo','primaryColor','secondaryColor','accentColor','timezone','workingDays','holidays','departments','designations'].some(key=>JSON.stringify(draft[key])!==JSON.stringify(makeOrganizationDraft(organization)[key]));onDirtyChange?.(changed);},[draft,organization,realMode,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);
 if(realMode)return <><TenantBrandingSettings branding={branding} onBrandingChange={onBrandingChange} onDirtyChange={onDirtyChange}/><OfficeAttendanceSettings db={db} role={role} onDirtyChange={(key,value)=>onDirtyChange?.(value)}/></>;
 if(!draft)return <div className="empty" role="status">{t('Loading organization settings...')}</div>;
 const set=(key,value)=>setDraft(current=>({...current,[key]:value}));
 async function save(event){
  event.preventDefault();setError('');setNotice('');if(!isValidTimeZone(draft.timezone)){setError('Enter a valid IANA time zone.');return;}setBusy(true);
  try{
   const saved=await updateOrganization(organization.id,{
    name:draft.name.trim(),email:draft.email.trim().toLowerCase(),contactNumber:draft.contactNumber.trim(),address:draft.address.trim(),
    logo:draft.logo,brandColor:draft.primaryColor,primaryColor:draft.primaryColor,secondaryColor:draft.secondaryColor,accentColor:draft.accentColor,themeMode:draft.themeMode,timezone:draft.timezone,workingDays:draft.workingDays,holidays:draft.holidays,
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
  try{
   const [logo,palette]=await Promise.all([compressOrganizationLogo(file),extractLogoPalette(file)]);
   setDraft(current=>({...current,logo,primaryColor:palette.primaryColor,secondaryColor:palette.secondaryColor,accentColor:palette.accentColor,brandColor:palette.primaryColor}));
   setLogoNotice(palette.detected?'Colors detected locally from the logo.':'No reliable logo colors were found. The TeamPulse palette is selected.');
  }catch(cause){setLogoError(cause.message||'The selected logo could not be read.');event.target.value='';}
 }
 const arrayField=key=>Array.isArray(draft[key])?draft[key].join('\n'):'';
 return <section className="panel orgsettings">
  <OfficeAttendanceSettings db={{officeAttendance:{officeStartTime:organization.officeStartTime||'09:30',gracePeriodMinutes:organization.gracePeriodMinutes??15}}} role={role} onDirtyChange={(key,value)=>onDirtyChange?.(value)}/>
  <div className="orgsettings-heading"><span className="orgsettings-logo">{draft.logo?<img src={draft.logo} alt=""/>:<Building2 size={20}/>}</span><div><h3>{t('Organization profile')}</h3><p>{t('Manage company details and workspace branding.')}</p></div></div>
  {error&&<p className="error" role="alert">{t(error)}</p>}{notice&&<p className="authsuccess" role="status">{t(notice)}</p>}
  <form onSubmit={save} className="orgsettings-form">
   <div className="profilefields"><label>{t('Company name')}<input required maxLength={120} value={draft.name||''} onChange={event=>set('name',event.target.value)}/></label><label>{t('Company email')}<input type="email" required maxLength={254} value={draft.email||''} onChange={event=>set('email',event.target.value)}/></label><label>{t('Phone')}<input type="tel" maxLength={25} value={draft.contactNumber||''} onChange={event=>set('contactNumber',event.target.value)}/></label><label>{t('Address')}<input maxLength={500} value={draft.address||''} onChange={event=>set('address',event.target.value)}/></label><label>{t('IANA time zone')}<input required value={draft.timezone} onChange={event=>set('timezone',event.target.value)} placeholder="Asia/Kolkata"/></label></div>
   <div className="orgsettings-branding"><BrandPaletteEditor branding={draft} setBranding={setDraft} onReset={()=>setDraft(current=>({...current,...DEFAULT_BRAND_COLORS,themeMode:'DEFAULT',brandColor:DEFAULT_BRAND_COLORS.primaryColor}))}/></div>
   <section className="orgsettings-email-preview"><div className="eyebrow">{t('EMAIL PREVIEW Â· DEMO DATA')}</div><div className="orgsettings-email-brand">{draft.logo?<img src={draft.logo} alt=""/>:<Building2 size={20}/>}<strong>{draft.name}</strong></div><p>{t('Welcome to {organization} on TeamPulse. Your team workspace is ready.',{organization:draft.name})}</p><small>{t('Preview only. No email will be sent.')}</small></section>
   <label className="orgsettings-logo-picker">{t('Company logo')}<span>{draft.logo&&<span className="orgsettings-logo orgsettings-logo-preview"><img src={draft.logo} alt={t('Company logo preview')}/></span>}<span className="orgsettings-file"><ImagePlus size={16}/>{t('Choose PNG, JPG, or WebP logo')}<input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={changeLogo}/></span></span>{logoError&&<small className="field-error" role="alert">{t(logoError)}</small>}{logoNotice&&<small className="brand-palette-message" role="status">{t(logoNotice)}</small>}</label>
   <fieldset className="orgsettings-workingdays"><legend>{t('Working days')}</legend><div>{workingDaysList.map(([label,value])=><label key={label}><input type="checkbox" checked={draft.workingDays.includes(value)} onChange={event=>set('workingDays',event.target.checked?[...draft.workingDays,value]:draft.workingDays.filter(day=>day!==value))}/>{t(label)}</label>)}</div></fieldset>
   <label>{t('Holiday list')}<textarea rows="4" value={arrayField('holidays')} placeholder={t('One holiday per line')} onChange={event=>set('holidays',event.target.value.split('\n').map(line=>line.trim()).filter(Boolean))}/></label>
   <div className="profilefields"><label>{t('Departments')}<textarea rows="4" value={arrayField('departments')} placeholder={t('One department per line')} onChange={event=>set('departments',event.target.value.split('\n').map(line=>line.trim()).filter(Boolean))}/></label><label>{t('Designations')}<textarea rows="4" value={arrayField('designations')} placeholder={t('One designation per line')} onChange={event=>set('designations',event.target.value.split('\n').map(line=>line.trim()).filter(Boolean))}/></label></div>
   <div className="orgsettings-form-actions"><button type="button" disabled={busy} onClick={()=>{setDraft(makeOrganizationDraft(organization));setError('');setLogoError('');setLogoNotice('');setNotice('');}}>{t('Cancel changes')}</button><button className="primary" disabled={busy}><Save size={16}/>{t(busy?'Saving...':'Save organization settings')}</button></div>
  </form>
  <div className="orgsettings-links"><a href="/audit-log">{t('View audit log')}</a><span><span className="demo-badge">{t('Demo data')}</span></span></div>
 </section>;
}

export function TenantBrandingSettings({branding={},onBrandingChange,onDirtyChange}){
 const {t,theme}=usePreferences();
 const saved=normalizeOrganizationBranding(branding);
 const [draft,setDraft]=useState(saved),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[logoBusy,setLogoBusy]=useState(false),[autoDetecting,setAutoDetecting]=useState(false);
 const saveLock=useRef(false);
 useEffect(()=>{setDraft(saved);setError('');},[branding.name,branding.logo,branding.primaryColor,branding.secondaryColor,branding.accentColor,branding.themeMode,branding.theme?.themeMode,branding.theme?.version,branding.theme?.updatedAt]);
 const dirty=['name','logo','primaryColor','secondaryColor','accentColor','themeMode'].some(field=>String(draft[field]||'')!==String(saved[field]||''));
 useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);
 useLayoutEffect(()=>{
  applyBrandTokens(document.documentElement.style,draft,theme);
  return ()=>applyBrandTokens(document.documentElement.style,saved,theme);
 },[draft.name,draft.logo,draft.primaryColor,draft.secondaryColor,draft.accentColor,draft.themeMode,theme,branding.name,branding.logo,branding.primaryColor,branding.secondaryColor,branding.accentColor,branding.themeMode]);
 async function chooseLogo(event){
  const file=event.target.files?.[0];if(!file)return;setError('');setNotice('');setLogoBusy(true);
  try{
   const validation=await validateOrganizationLogo(file);if(validation){setError(validation);event.target.value='';return;}
   const shouldExtract=draft.themeMode==='AUTO',jobs=[compressOrganizationLogo(file),shouldExtract?extractLogoPalette(file):Promise.resolve(null)],[logo,palette]=await Promise.all(jobs);
   setDraft(current=>({...current,logo,...(current.themeMode==='AUTO'&&palette?{primaryColor:palette.primaryColor,secondaryColor:palette.secondaryColor,accentColor:palette.accentColor}:{} )}));
   setNotice(shouldExtract?(palette?.detected?'Logo colors detected successfully. Accessible colors are adjusted automatically when needed.':'No reliable logo colors were found. TeamPulse default colors are selected.'):'Logo saved successfully. Your selected palette was preserved.');
  }catch(cause){setError(cause.message||'The selected logo could not be read.');event.target.value='';}
  finally{setLogoBusy(false);}
 }
 async function save(event){
  event.preventDefault();if(saveLock.current)return;setError('');setNotice('');
  if(logoBusy||autoDetecting){setError('Wait for logo processing to finish before saving branding.');return;}
  const cleanName=String(draft.name||'').trim();if(cleanName.length<2||cleanName.length>120){setError('Enter a company name between 2 and 120 characters.');return;}
  const themeError=validateOrganizationTheme(draft);if(themeError){setError(themeError);return;}
  saveLock.current=true;setBusy(true);
  try{
   const result=await request('saveOrganizationBranding',{name:cleanName,logo:draft.logo,primaryColor:draft.primaryColor,secondaryColor:draft.secondaryColor,accentColor:draft.accentColor,themeMode:draft.themeMode});
   if(!result||typeof result!=='object'||result.name!==cleanName||result.themeMode!==draft.themeMode)throw new Error('The server did not confirm the saved theme mode. Update the Apps Script backend and try again.');
   const updated=normalizeOrganizationBranding(result);setDraft(updated);onBrandingChange?.(updated);onDirtyChange?.(false);setNotice('Branding saved successfully.');
  }catch(cause){setError(`Unable to save branding: ${cause.message||'The server did not confirm the update.'}`);}
  finally{saveLock.current=false;setBusy(false);}
 }
 function cancel(){setDraft(saved);setError('');setNotice('Changes canceled. Saved organization branding is restored.');}
 function resetPalette(){setDraft(current=>({...current,...DEFAULT_BRAND_COLORS,themeMode:'DEFAULT'}));setNotice('Default theme restored.');setError('');}
 return <section className="panel orgsettings">
  <div className="orgsettings-heading"><span className="orgsettings-logo">{draft.logo?<img src={draft.logo} alt={t('{name} logo',{name:draft.name})}/>:<Building2 size={20}/>}</span><div><h3>{t('Organization profile')}</h3><p>{t('Manage your company name, logo and accessible workspace theme.')}</p></div></div>
  {error&&<p className="error" role="alert">{t(error)}</p>}{notice&&<p className="authsuccess" role="status">{t(notice)}</p>}
  <form className="orgsettings-form tenant-branding-form" onSubmit={save}>
   <label>{t('Company name')}<input required minLength="2" maxLength="120" value={draft.name} onChange={event=>setDraft(current=>({...current,name:event.target.value}))}/></label>
   <label className="orgsettings-logo-picker">{t('Company logo')}<span>{draft.logo&&<span className="orgsettings-logo orgsettings-logo-preview"><img src={draft.logo} alt={t('Company logo preview')}/></span>}<span className="orgsettings-file"><ImagePlus size={16}/>{t(logoBusy?'Processing logoâ€¦':'Choose PNG, JPG, or WebP logo')}<input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" disabled={logoBusy||busy} onChange={chooseLogo}/></span>{draft.logo&&<button type="button" disabled={busy||logoBusy} onClick={()=>setDraft(current=>({...current,logo:'',...(current.themeMode==='AUTO'?DEFAULT_BRAND_COLORS:{})}))}>{t('Remove logo')}</button>}</span><small>{t('PNG, JPG, or WebP Â· up to 1 MB before compression. Logo color detection runs locally in this browser.')}</small></label>
   <BrandPaletteEditor branding={draft} setBranding={setDraft} onReset={resetPalette} disabled={busy||logoBusy} onBusyChange={setAutoDetecting}/>
   <p className="brand-unsaved-note">{t('Previews are temporary. Save branding to apply it to this organization for all members; canceling or leaving restores the saved theme.')}</p>
   {(logoBusy||autoDetecting)&&<p className="brand-save-hint" role="status">{t(logoBusy?'Logo processing is in progress. Branding will be ready to save when it finishes.':'Logo color detection is in progress. Branding will be ready to save when it finishes.')}</p>}
   <div className="orgsettings-form-actions"><button type="button" disabled={!dirty||busy||logoBusy||autoDetecting} onClick={cancel}>{t('Cancel changes')}</button><button type="submit" className="primary" disabled={busy} aria-busy={busy}><Save size={16}/>{t(busy?'Savingâ€¦':'Save branding')}</button></div>
  </form>
 </section>;
}

