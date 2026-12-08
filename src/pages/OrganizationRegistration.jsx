import React,{useRef,useState} from 'react';
import {ArrowRight,Building2,Eye,EyeOff,ImagePlus,Trash2} from 'lucide-react';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import DemoBadge from '../components/DemoBadge.jsx';
import {validateOrganizationLogo,validateOrganizationRegistration} from '../utils/organizationValidation.js';
import '../styles/organizationRegistration.css';

const industries=['Technology','Professional Services','Healthcare','Education','Finance','Manufacturing','Retail','Consulting','Other'];
const countries=['India','United States','United Kingdom','Canada','Australia','Other'];
const timezones=['Asia/Kolkata','America/New_York','America/Los_Angeles','Europe/London','Europe/Paris','Australia/Sydney','UTC'];
const sizes=['1-10','11-50','51-200','201-500','501-1000','1000+'];
function readAsDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('Could not read image.'));reader.onload=()=>resolve(String(reader.result||''));reader.readAsDataURL(blob);});}
async function compressLogo(file){
 const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),context=canvas.getContext('2d');let result=null;
 try{
  for(const edge of [384,320,256,192]){
   const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   for(const quality of [.72,.58,.44]){result=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));if(!result)result=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(result&&result.size<=9000)break;}
   if(result&&result.size<=9000)break;
  }
 }finally{bitmap.close?.();}
 if(!result||result.size>9000)throw new Error('This logo cannot be compressed enough for the 32 KB request limit. Remove it and continue without a logo.');
 return readAsDataUrl(result);
}

export default function OrganizationRegistration({organizations=[],onRegister,onVerifyOtp,onResendOtp,onOpenSample,canReturnToWorkspace,onBack,realMode=false}){
 const {t}=usePreferences();
 const [logoPreview,setLogoPreview]=useState(''),[errors,setErrors]=useState({}),[busy,setBusy]=useState(false),[showPasswords,setShowPasswords]=useState(false),[registered,setRegistered]=useState(false),[otpSent,setOtpSent]=useState(false),[otp,setOtp]=useState(''),[registrationEmail,setRegistrationEmail]=useState('');
 const logoInput=useRef(null);
 async function chooseLogo(event){
  const file=event.target.files?.[0];if(!file)return;
  const validation=await validateOrganizationLogo(file);if(validation){setErrors(old=>({...old,logo:validation}));event.target.value='';return;}
  try{const value=await compressLogo(file);setLogoPreview(value);setErrors(old=>({...old,logo:''}));}
  catch(error){setErrors(old=>({...old,logo:error.message||'The selected logo could not be compressed.'}));event.target.value='';}
 }
 async function submit(event){
  event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
  const nextErrors=validateOrganizationRegistration({...values,termsAccepted:values.termsAccepted==='on'});setErrors(nextErrors);if(Object.keys(nextErrors).length||busy)return;
  const details={...values,termsAccepted:values.termsAccepted==='on',logo:logoPreview};
  if(realMode){details.phone=values.contactNumber||'';delete details.contactNumber;const body={action:'registerOrganization',payload:details,token:''};if(new TextEncoder().encode(JSON.stringify(body)).length>28*1024){setErrors({logo:logoPreview?'The request would exceed the 32 KB limit. Remove the logo and submit again without it.':'Registration request is too large. Shorten the company details and try again.'});return;}}
  setBusy(true);try{await onRegister(details);if(realMode){setRegistrationEmail(String(values.adminEmail||'').trim());setOtpSent(true);setOtp('');setLogoPreview('');}else setRegistered(true);form.reset();}
  catch(error){setErrors({form:error.message||'Registration could not be completed. Please try again.'});}finally{setBusy(false);}
 }
 async function verifyOtp(event){event.preventDefault();if(busy)return;setBusy(true);setErrors({});try{await onVerifyOtp(registrationEmail,otp);setOtpSent(false);setRegistered(true);}catch(error){setErrors({form:error.message||'The verification code could not be confirmed.'});}finally{setBusy(false);}}
 async function resendOtp(){if(busy)return;setBusy(true);setErrors({});try{await onResendOtp(registrationEmail);}catch(error){setErrors({form:error.message||'A new verification code could not be sent.'});}finally{setBusy(false);}}
 if(registered)return <main className="orgregister-success-page"><section className="orgregister-success-card" role="status">{!realMode&&<DemoBadge/>}<span className="orgregister-icon"><Building2 size={22}/></span><div className="eyebrow">{t('COMPANY REGISTRATION')}</div><h1>{t('Registration received - awaiting approval')}</h1><p>{t('Your organization profile is pending review. You will be able to access the workspace after approval.')}</p><button className="primary" onClick={()=>window.location.assign('/')}>{t('Return to sign in')}</button></section></main>;
 if(otpSent)return <main className="orgregister-success-page"><section className="orgregister-success-card"><span className="orgregister-icon"><Building2 size={22}/></span><div className="eyebrow">{t('VERIFY ADMIN EMAIL')}</div><h1>{t('Enter your verification code')}</h1><p>{t('If this address is eligible, a six-digit code was sent to')} <strong>{registrationEmail}</strong>. {t('It expires in 10 minutes.')}</p>{errors.form&&<p className="orgregister-error" role="alert">{t(errors.form)}</p>}<form className="orgregister-form" onSubmit={verifyOtp}><label>{t('Six-digit verification code')}<input inputMode="numeric" autoComplete="one-time-code" maxLength="6" pattern="[0-9]{6}" required value={otp} onChange={event=>setOtp(event.target.value.replace(/\D/g,'').slice(0,6))}/></label><button className="orgregister-submit" disabled={busy}>{t(busy?'Verifying...':'Verify email')}<ArrowRight size={17}/></button><button type="button" className="orgregister-back" disabled={busy} onClick={resendOtp}>{t('Resend code')}</button></form></section></main>;
 return <div className="orgregister">
  <aside className="orgregister-aside"><a className="orgregister-brand" href="/" onClick={event=>event.preventDefault()} aria-label={t('TeamPulse home')}><span className="neutral-brandmark">T</span><span>Team<span>Pulse</span></span></a><span className="orgregister-kicker">{t('ONE WORKSPACE. EVERY TEAM.')}</span><h1>{t('Your people.')}<br/>{t('Your progress.')}<br/><em>{t('One TeamPulse.')}</em></h1><p>{t('Register an organization to request access to the shared TeamPulse workspace.')}</p>{!realMode&&<div className="orgregister-note"><Building2 size={18}/><span>{t('Demo data')}<small>{t('Organization details are stored in this browser session for demonstration only.')}</small></span></div>}</aside>
  <main className="orgregister-main"><div className="orgregister-header"><div><span className="orgregister-kicker">{t('ORGANIZATION SETUP')}</span>{!realMode&&<div><DemoBadge/></div>}</div>{canReturnToWorkspace&&<button type="button" className="orgregister-back" onClick={onBack}>{t('Back to workspace')}</button>}</div>
   <section className="orgregister-card"><div className="orgregister-heading"><span className="orgregister-icon"><Building2 size={20}/></span><div><h2>{t('Register your company')}</h2><p>{t(realMode?'Submit your company profile for approval. Verify your administrator email to continue.':'Submit a company profile for approval. Passwords are never retained by demo data.')}</p></div></div>
    {errors.form&&<p className="orgregister-error" role="alert">{t(errors.form)}</p>}
    <form className="orgregister-form" onSubmit={submit} noValidate>
     <label>{t('Company name')}<input name="name" required minLength="2" maxLength="120" autoComplete="organization"/>{errors.name&&<small className="field-error" role="alert">{t(errors.name)}</small>}</label>
     <div className="orgregister-row"><label>{t('Industry')}<select name="industry" required defaultValue=""><option value="" disabled>{t('Select industry')}</option>{industries.map(item=><option key={item}>{t(item)}</option>)}</select>{errors.industry&&<small className="field-error" role="alert">{t(errors.industry)}</small>}</label><label>{t('Company email')}<input name="email" type="email" required maxLength="254" autoComplete="email"/>{errors.email&&<small className="field-error" role="alert">{t(errors.email)}</small>}</label></div>
     <div className="orgregister-row"><label>{t('Company size')}<select name="size" required defaultValue=""><option value="" disabled>{t('Select company size')}</option>{sizes.map(item=><option key={item}>{item}</option>)}</select>{errors.size&&<small className="field-error" role="alert">{t(errors.size)}</small>}</label><label>{t('Phone')}<input name="contactNumber" type="tel" maxLength="25" autoComplete="tel"/>{errors.phone&&<small className="field-error" role="alert">{t(errors.phone)}</small>}</label></div>
     <div className="orgregister-row"><label>{t('Country')}<select name="country" required defaultValue="India">{countries.map(item=><option key={item}>{t(item)}</option>)}</select></label><label>{t('Timezone')}<select name="timezone" required defaultValue="Asia/Kolkata">{timezones.map(item=><option key={item}>{t(item)}</option>)}</select></label></div>
     <label>{t('Company address')}<textarea name="address" required rows="2" maxLength="500" autoComplete="street-address"/>{errors.address&&<small className="field-error" role="alert">{t(errors.address)}</small>}</label>
     <div className="orgregister-upload"><label htmlFor="organization-logo">{t('Company logo')} <small>{t('PNG, JPG, or WebP · compressed to fit the request limit')}</small></label><div className="orgregister-upload-controls"><label className="orgregister-file" htmlFor="organization-logo"><ImagePlus size={16}/>{t(logoPreview?'Change logo':'Choose logo')}<input ref={logoInput} id="organization-logo" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={chooseLogo}/></label>{logoPreview&&<button type="button" aria-label={t('Remove company logo')} onClick={()=>{setLogoPreview('');if(logoInput.current)logoInput.current.value='';}}><Trash2 size={15}/>{t('Remove')}</button>}<span className="orgregister-preview">{logoPreview?<img src={logoPreview} alt={t('Company logo preview')}/>:<span>{t('Logo preview')}</span>}</span></div>{errors.logo&&<small className="field-error" role="alert">{t(errors.logo)}</small>}</div>
     <div className="orgregister-divider"><span>{t('Organization admin')}</span></div>
     <div className="orgregister-row"><label>{t('Admin full name')}<input name="adminName" required minLength="2" maxLength="120" autoComplete="name"/>{errors.adminName&&<small className="field-error" role="alert">{t(errors.adminName)}</small>}</label><label>{t('Admin designation')}<input name="adminDesignation" required minLength="2" maxLength="120" autoComplete="organization-title"/>{errors.adminDesignation&&<small className="field-error" role="alert">{t(errors.adminDesignation)}</small>}</label></div>
     <label>{t('Admin email')}<input name="adminEmail" type="email" required maxLength="254" autoComplete="email"/>{errors.adminEmail&&<small className="field-error" role="alert">{t(errors.adminEmail)}</small>}</label>
     <div className="orgregister-row"><label>{t('Admin password')}<div className="orgregister-password"><input name="password" type={showPasswords?'text':'password'} required minLength="12" maxLength="72" autoComplete="new-password"/><button type="button" aria-label={t(showPasswords?'Hide passwords':'Show passwords')} onClick={()=>setShowPasswords(value=>!value)}>{showPasswords?<EyeOff size={16}/>:<Eye size={16}/>}</button></div>{errors.password&&<small className="field-error" role="alert">{t(errors.password)}</small>}<small>{t('At least 12 characters and no more than 72 UTF-8 bytes.')}</small></label><label>{t('Confirm password')}<input name="confirmPassword" type={showPasswords?'text':'password'} required minLength="12" maxLength="72" autoComplete="new-password"/>{errors.confirmPassword&&<small className="field-error" role="alert">{t(errors.confirmPassword)}</small>}</label></div>
     <label className="orgregister-terms"><input name="termsAccepted" type="checkbox" required/><span>{t('I agree to the Terms and Privacy Policy.')}</span></label>{errors.termsAccepted&&<small className="field-error" role="alert">{t(errors.termsAccepted)}</small>}
     {!realMode&&<p className="orgregister-hint">{t('Demo data only. Registration is a mock workflow and does not create an account or provide authorization.')}</p>}
     <button className="orgregister-submit" disabled={busy}>{t(busy?'Submitting...':realMode?'Send verification code':'Submit for approval')}<ArrowRight size={17}/></button>
    </form>
   </section>
   {!realMode&&organizations.length>0&&<section className="orgregister-samples"><div className="orgregister-samples-heading"><div><h2>{t('Preview a sample organization')}</h2><p>{t('Open the shared workspace with sample branding and demo data.')}</p></div></div><div className="orgregister-sample-grid">{organizations.filter(org=>org.status==='Active').map(organization=><button type="button" className="orgregister-sample" key={organization.id} onClick={()=>onOpenSample?.(organization.id)}><span className="orgregister-sample-logo">{organization.logo?<img src={organization.logo} alt=""/>:<Building2 size={15}/>}</span><span><strong>{organization.name}</strong><small>{t('Open demo workspace')}</small></span><ArrowRight size={16}/></button>)}</div></section>}
  </main>
 </div>;
}
