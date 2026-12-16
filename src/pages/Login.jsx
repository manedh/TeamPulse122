import React,{useEffect,useState} from 'react';
import {ArrowRight,Eye,EyeOff,ShieldCheck} from 'lucide-react';
import PasswordRecovery from './PasswordRecovery.jsx';
import PreferencesControls from '../components/PreferencesControls.jsx';
import DemoBadge from '../components/DemoBadge.jsx';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import {useOrganization} from '../components/OrganizationProvider.jsx';
import {request} from '../data/client.js';
import {departments} from '../data/departments.js';
import '../styles/login-motion.css';
import hrCharacter from '../assets/hr-character.svg';

const demoBuild=typeof import.meta.env==='undefined'||import.meta.env.MODE==='demo';

export default function Login({onLogin,initialError=''}){
 const {t}=usePreferences();
 const {organization,organizations,selectOrganization}=useOrganization();
 const initialEmail=typeof window==='undefined'?'':new URLSearchParams(window.location.search).get('email')||'';
 const [step,setStep]=useState(initialEmail?'login':'email'),[email,setEmail]=useState(initialEmail),[busy,setBusy]=useState(false),[error,setError]=useState(initialError),[notice,setNotice]=useState(''),[show,setShow]=useState(false),[demoReady,setDemoReady]=useState(false),[loginBranding,setLoginBranding]=useState(null);
 useEffect(()=>{if(!initialEmail)return;let active=true;request('organizationLoginBrand',{email:initialEmail.trim().toLowerCase()}).then(result=>{if(active)setLoginBranding(result.branding||null);}).catch(()=>{});return()=>{active=false;};},[initialEmail]);
 async function submit(event){
  event.preventDefault();setError('');setNotice('');
  const form=event.currentTarget,values=Object.fromEntries(new FormData(form));setBusy(true);
  try{
   if(step==='email'){const normalized=values.email.trim().toLowerCase();await request('checkAccount',{email:normalized});const account=await request('organizationLoginBrand',{email:normalized});setEmail(normalized);setLoginBranding(account.branding||null);setStep('login');setShow(false);return;}
   if(new TextEncoder().encode(values.password).length>72)throw new Error('Password must fit within 72 UTF-8 bytes.');
   if(step==='register'&&values.password!==values.confirmPassword)throw new Error('Passwords do not match.');
   delete values.confirmPassword;
   const result=await request(step,{...values,email});
   if(step==='register'){form.reset();setStep('login');setShow(false);setNotice(result.message);}
   else onLogin(result);
  }catch(err){setError(err.message);}
  finally{setBusy(false);}
 }
 async function openDemo(id){
  try{await selectOrganization(id);setDemoReady(true);}
  catch(err){setError(err.message);}
 }
 function changeEmail(){setStep('email');setShow(false);setError('');setNotice('');setLoginBranding(null);}
 const title=step==='email'?'Start with your email.':step==='login'?'Enter your password.':'Create your password.';
 const description=step==='email'?'One sign-in flow for Admin, HR, Team Leaders and Employees.':step==='login'?'Use your TeamPulse password, or request a reset link.':'Complete your profile to request an account. Existing users can return to sign-in.';
 if(step==='forgot')return <PasswordRecovery email={email} onBack={()=>{setStep('login');setError('');setNotice('');}}/>;
 const displayedOrganization=loginBranding||organization;
 const brand=<span className="authbrand">{displayedOrganization.logo?<img src={displayedOrganization.logo} alt={t('{name} logo',{name:displayedOrganization.name})}/>:<span className="neutral-brandmark">T</span>}<span>TeamPulse<small>{displayedOrganization.name}</small></span></span>;
 return <div className="authpage auth-motion">
  <div className="authpreferences"><PreferencesControls/></div>
  <section className="authstory">{brand}<span className="eyebrow">{t('TEAM PULSE')}</span><h1>{t('Your people.')}<br/>{t('Your progress.')}<br/><span>{t('One TeamPulse.')}</span></h1><p>{t('A shared home for your work, projects and everyday updates.')}</p><div className="authtrust"><ShieldCheck size={21}/><span>{t('Your account. Your workspace.')}<br/><small>{t('Access managed by your organization.')}</small></span></div><img className="auth-hr-character" src={hrCharacter} alt="" aria-hidden="true"/></section>
  <section className="authmain"><div className="authbox">
   <div className="authmobilebrand">{brand}</div><div className="eyebrow">{t('WELCOME TO TEAMPULSE')}</div><h2>{t(title)}</h2><p>{t(description)}</p>
   {step!=='email'&&<div className="selectedemail"><span>{email}</span><button type="button" onClick={changeEmail} disabled={busy}>{t('Change email')}</button></div>}
   {error&&<div className="error" role="alert">{t(error)}</div>}{notice&&<div className="authsuccess" role="status">{t(notice)}</div>}
   <form key={step} onSubmit={submit}>{step==='email'?<label>{t('Email address')}<input autoFocus name="email" type="email" required maxLength="254" autoComplete="username" placeholder="you@example.com" defaultValue={email}/></label>:<>
    <input name="email" type="email" value={email} readOnly autoComplete="username" className="credentialemail" tabIndex={-1} aria-hidden="true"/>
    {step==='register'&&<><label>{t('Full name')}<input autoFocus name="name" required minLength="2" maxLength="150" autoComplete="name" placeholder={t('Your full name')}/></label><div className="authformrow"><label>{t('Department')}<select name="department" required defaultValue=""><option value="" disabled>{t('Select department')}</option>{departments.map(department=><option key={department} value={department}>{t(department)}</option>)}</select></label><label>{t('Designation')}<input name="designation" required minLength="2" maxLength="150" placeholder={t('e.g. Developer')}/></label></div></>}
    <label>{t(step==='register'?'Create password':'Password')}<div className="passwordfield"><input autoFocus={step==='login'} name="password" type={show?'text':'password'} required minLength={step==='register'?12:1} maxLength="72" autoComplete={step==='register'?'new-password':'current-password'} placeholder={t(step==='register'?'Choose a password (12+ characters)':'Enter your existing password')}/><button type="button" aria-label={t(show?'Hide password':'Show password')} onClick={()=>setShow(!show)}>{show?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label>
    {step==='register'&&<><label>{t('Confirm password')}<input name="confirmPassword" type={show?'text':'password'} required minLength="12" maxLength="72" autoComplete="new-password" placeholder={t('Enter your password again')}/></label><p className="authhint">{t('Your profile will appear in Employees for approval. Your organization assigns your role; the same login works for every role.')}</p></>}
   </>}<button className="primary" disabled={busy}>{t(busy?'Please wait...':step==='email'?'Continue':step==='register'?'Create account':'Log in')}<ArrowRight size={17}/></button></form>
   {step==='login'&&<div className="authrecoverylinks"><button className="textbtn" disabled={busy} onClick={()=>{setStep('forgot');setError('');}}>{t('Forgot password?')}</button><button className="textbtn" disabled={busy} onClick={()=>{setStep('register');setError('');setNotice('');}}>{t('Create account')}</button></div>}
    <div className="login-org-demo">{demoBuild&&<><div><span className="eyebrow">{t('DEMO WORKSPACE')}</span><DemoBadge/></div><label>{t('Preview an organization')}<select value={demoReady?organization.id:''} onChange={event=>openDemo(event.target.value)} aria-label={t('Preview an organization')}><option value="" disabled>{t('Choose a demo organization')}</option>{organizations.filter(item=>item.status==='Active').map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>{demoReady&&<button type="button" className="primary" onClick={()=>window.location.assign('/dashboard')}>{t('Open demo workspace')}<ArrowRight size={15}/></button>}</>}<a href="/register-company">{t('Register your company')}</a></div>
    <p className="authhint">{t('Punch in and punch out request your location permission to record coordinates and accuracy. No background tracking.')}</p><p className="authhint">{t('Use a TeamPulse password. Your Google or Gmail password is not needed.')}</p>{demoBuild&&<details className="authsetup"><summary>{t('Workspace not connected yet?')}</summary><p>{t('Contact your workspace administrator to finish connecting TeamPulse.')}</p></details>}
  </div><small className="authfooter"><span>{t('© {year} {organization} · TeamPulse',{year:new Date().getFullYear(),organization:displayedOrganization.name})}</span><span className="legal-footer-links"><a href="/terms">{t('Terms')}</a><a href="/privacy">{t('Privacy Policy')}</a></span></small></section>
 </div>;
}
