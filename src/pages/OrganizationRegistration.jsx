import React,{useRef,useState} from 'react';
import {ArrowRight,Building2,Eye,EyeOff,ImagePlus,Trash2} from 'lucide-react';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import DemoBadge from '../components/DemoBadge.jsx';
import {validateOrganizationLogo,validateOrganizationRegistration} from '../utils/organizationValidation.js';
import '../styles/organizationRegistration.css';

const industries=['Technology','Professional Services','Healthcare','Education','Finance','Manufacturing','Retail','Consulting','Other'];
const countries=['India','United States','United Kingdom','Canada','Australia','Other'];
const timezones=['Asia/Kolkata','America/New_York','America/Los_Angeles','Europe/London','Europe/Paris','Australia/Sydney','UTC'];
export default function OrganizationRegistration({organizations=[],onRegister,onOpenSample,canReturnToWorkspace,onBack}){
 const {t}=usePreferences();
 const [logoPreview,setLogoPreview]=useState(''),[errors,setErrors]=useState({}),[busy,setBusy]=useState(false),[showPasswords,setShowPasswords]=useState(false),[registered,setRegistered]=useState(false);
 const logoInput=useRef(null);
 async function chooseLogo(event){
  const file=event.target.files?.[0];
  if(!file)return;
  const message=await validateOrganizationLogo(file);
  if(message){setErrors(old=>({...old,logo:message}));event.target.value='';return;}
  setErrors(old=>({...old,logo:''}));
  const reader=new FileReader();
  reader.onerror=()=>setErrors(old=>({...old,logo:'The selected logo could not be read. Please choose another file.'}));
  reader.onload=()=>setLogoPreview(String(reader.result||''));
  reader.readAsDataURL(file);
 }
 async function submit(event){
  event.preventDefault();
  const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
  const nextErrors=validateOrganizationRegistration({...values,termsAccepted:values.termsAccepted==='on'});
  setErrors(nextErrors);
  if(Object.keys(nextErrors).length||busy)return;
  setBusy(true);
  try{
   await onRegister({...values,logo:logoPreview,brandColor:'#2563a6'});
   setRegistered(true);
   form.reset();
  }catch(error){setErrors({form:error.message||'Registration could not be completed. Please try again.'});}
  finally{setBusy(false);}
 }
 if(registered)return <main className="orgregister-success-page"><section className="orgregister-success-card" role="status"><DemoBadge/><span className="orgregister-icon"><Building2 size={22}/></span><div className="eyebrow">{t('COMPANY REGISTRATION')}</div><h1>{t('Registration received - awaiting approval')}</h1><p>{t('Your organization profile is pending review. You will be able to access the workspace after approval.')}</p><p>{t('Support contact')}: <a href="mailto:support@example.com">support@example.com</a></p><button className="primary" onClick={()=>window.location.assign('/')}>{t('Return to sign in')}</button></section></main>;
 return <div className="orgregister">
  <aside className="orgregister-aside">
   <a className="orgregister-brand" href="/" onClick={event=>event.preventDefault()} aria-label={t('TeamPulse home')}><span className="neutral-brandmark">T</span><span>Team<span>Pulse</span></span></a>
   <span className="orgregister-kicker">{t('ONE WORKSPACE. EVERY TEAM.')}</span>
   <h1>{t('Your people.')}<br/>{t('Your progress.')}<br/><em>{t('One TeamPulse.')}</em></h1>
   <p>{t('Register an organization to request access to the shared TeamPulse workspace.')}</p>
   <div className="orgregister-note"><Building2 size={18}/><span>{t('Demo data')}<small>{t('Organization details are stored in this browser session for demonstration only.')}</small></span></div>
  </aside>
  <main className="orgregister-main">
   <div className="orgregister-header"><div><span className="orgregister-kicker">{t('ORGANIZATION SETUP')}</span><div><DemoBadge/></div></div>{canReturnToWorkspace&&<button type="button" className="orgregister-back" onClick={onBack}>{t('Back to workspace')}</button>}</div>
   <section className="orgregister-card">
    <div className="orgregister-heading"><span className="orgregister-icon"><Building2 size={20}/></span><div><h2>{t('Register your company')}</h2><p>{t('Submit a company profile for approval. Passwords are never retained by demo data.')}</p></div></div>
    {errors.form&&<p className="orgregister-error" role="alert">{t(errors.form)}</p>}
    <form className="orgregister-form" onSubmit={submit} noValidate>
     <label>{t('Company name')}<input name="name" required minLength="2" maxLength="120" autoComplete="organization" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name?'org-name-error':undefined}/>{errors.name&&<small id="org-name-error" className="field-error" role="alert">{t(errors.name)}</small>}</label>
     <div className="orgregister-row"><label>{t('Industry')}<select name="industry" required defaultValue="" aria-invalid={Boolean(errors.industry)}><option value="" disabled>{t('Select industry')}</option>{industries.map(item=><option key={item}>{t(item)}</option>)}</select>{errors.industry&&<small className="field-error" role="alert">{t(errors.industry)}</small>}</label><label>{t('Company email')}<input name="email" type="email" required maxLength="254" autoComplete="email" aria-invalid={Boolean(errors.email)} />{errors.email&&<small className="field-error" role="alert">{t(errors.email)}</small>}</label></div>
     <div className="orgregister-row"><label>{t('Phone')}<input name="contactNumber" type="tel" maxLength="25" autoComplete="tel"/></label><label>{t('Country')}<select name="country" required defaultValue="India">{countries.map(item=><option key={item}>{t(item)}</option>)}</select>{errors.country&&<small className="field-error" role="alert">{t(errors.country)}</small>}</label></div>
     <label>{t('Company address')}<textarea name="address" required rows="2" maxLength="500" autoComplete="street-address" aria-invalid={Boolean(errors.address)}/>{errors.address&&<small className="field-error" role="alert">{t(errors.address)}</small>}</label>
     <label>{t('Timezone')}<select name="timezone" required defaultValue="Asia/Kolkata">{timezones.map(item=><option key={item}>{t(item)}</option>)}</select>{errors.timezone&&<small className="field-error" role="alert">{t(errors.timezone)}</small>}</label>
     <div className="orgregister-upload">
      <label htmlFor="organization-logo">{t('Company logo')} <small>{t('PNG, JPG, or WebP · up to 1 MB')}</small></label>
      <div className="orgregister-upload-controls"><label className="orgregister-file" htmlFor="organization-logo"><ImagePlus size={16}/>{t(logoPreview?'Change logo':'Choose logo')}<input ref={logoInput} id="organization-logo" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={chooseLogo}/></label>
       {logoPreview&&<button type="button" aria-label={t('Remove company logo')} onClick={()=>{setLogoPreview('');if(logoInput.current)logoInput.current.value='';}}><Trash2 size={15}/>{t('Remove')}</button>}
       <span className="orgregister-preview">{logoPreview?<img src={logoPreview} alt={t('Company logo preview')}/>:<span>{t('Logo preview')}</span>}</span>
      </div>{errors.logo&&<small className="field-error" role="alert">{t(errors.logo)}</small>}
     </div>
     <div className="orgregister-divider"><span>{t('Organization admin')}</span></div>
     <div className="orgregister-row"><label>{t('Admin full name')}<input name="adminName" required minLength="2" maxLength="120" autoComplete="name" aria-invalid={Boolean(errors.adminName)}/>{errors.adminName&&<small className="field-error" role="alert">{t(errors.adminName)}</small>}</label><label>{t('Admin email')}<input name="adminEmail" type="email" required maxLength="254" autoComplete="email" aria-invalid={Boolean(errors.adminEmail)}/>{errors.adminEmail&&<small className="field-error" role="alert">{t(errors.adminEmail)}</small>}</label></div>
     <div className="orgregister-row"><label>{t('Admin password')}<div className="orgregister-password"><input name="password" type={showPasswords?'text':'password'} required minLength="12" maxLength="72" autoComplete="new-password" aria-invalid={Boolean(errors.password)}/><button type="button" aria-label={t(showPasswords?'Hide passwords':'Show passwords')} onClick={()=>setShowPasswords(value=>!value)}>{showPasswords?<EyeOff size={16}/>:<Eye size={16}/>}</button></div>{errors.password&&<small className="field-error" role="alert">{t(errors.password)}</small>}<small>{t('At least 12 characters and no more than 72 UTF-8 bytes.')}</small></label><label>{t('Confirm password')}<input name="confirmPassword" type={showPasswords?'text':'password'} required minLength="12" maxLength="72" autoComplete="new-password" aria-invalid={Boolean(errors.confirmPassword)}/>{errors.confirmPassword&&<small className="field-error" role="alert">{t(errors.confirmPassword)}</small>}</label></div>
     <label className="orgregister-terms"><input name="termsAccepted" type="checkbox" required aria-invalid={Boolean(errors.termsAccepted)}/><span>{t('I agree to the Terms and Privacy Policy.')}</span></label>{errors.termsAccepted&&<small className="field-error" role="alert">{t(errors.termsAccepted)}</small>}
     <p className="orgregister-hint">{t('Demo data only. Registration is a mock workflow and does not create an account or provide authorization.')}</p>
     <button className="orgregister-submit" disabled={busy}>{t(busy?'Submitting...':'Submit for approval')}<ArrowRight size={17}/></button>
    </form>
   </section>
   {organizations.length>0&&<section className="orgregister-samples"><div className="orgregister-samples-heading"><div><h2>{t('Preview a sample organization')}</h2><p>{t('Open the shared workspace with sample branding and demo data.')}</p></div></div><div className="orgregister-sample-grid">{organizations.filter(org=>org.status==='Active').map(organization=><button type="button" className="orgregister-sample" key={organization.id} onClick={()=>onOpenSample?.(organization.id)}><span className="orgregister-sample-logo">{organization.logo?<img src={organization.logo} alt=""/>:<Building2 size={15}/>}</span><span><strong>{organization.name}</strong><small>{t('Open demo workspace')}</small></span><ArrowRight size={16}/></button>)}</div></section>}
  </main>
 </div>;
}
