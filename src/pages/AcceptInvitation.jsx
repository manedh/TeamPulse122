import React,{useEffect,useRef,useState} from 'react';
import {request,setSession} from '../data/client.js';
import {usePreferences} from '../components/PreferencesProvider.jsx';

const invalidMessage='This invitation link is invalid or expired. Request a new invitation.';
export default function AcceptInvitation(){
 const {t}=usePreferences();
 const tokenRef=useRef('');
 const [invitation,setInvitation]=useState(null),[invalid,setInvalid]=useState(false),[error,setError]=useState(''),[reference,setReference]=useState(''),[busy,setBusy]=useState(false),[password,setPassword]=useState('');
 useEffect(()=>{
  const token=window.location.hash.slice(1);
  tokenRef.current=token;
  window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);
  if(!token){setInvalid(true);setReference('INVALID_INVITATION');return;}
  let active=true;
  request('getInvitation',{token}).then(result=>{if(active)setInvitation(result);}).catch(cause=>{
   if(!active)return;
   if(cause.code==='INVALID_INVITATION')setInvalid(true);
   else setError(cause.message);
   setReference(cause.code||'');
  });
  return()=>{active=false;};
 },[]);
 async function accept(event){
  event.preventDefault();if(busy||!invitation)return;
  const values=Object.fromEntries(new FormData(event.currentTarget));
  setBusy(true);setError('');setReference('');
  try{
   if(values.newPassword!==values.confirmPassword)throw Error('Passwords do not match.');
   if(values.newPassword.length<12||new TextEncoder().encode(values.newPassword).length>72)throw Error('Password must contain at least 12 characters and at most 72 UTF-8 bytes.');
   const result=await request('acceptInvitation',{token:tokenRef.current,newPassword:values.newPassword,confirmPassword:values.confirmPassword});
   tokenRef.current='';
   setSession(result.token);
   const dashboard=new URL(window.location.href);
   if(dashboard.searchParams.get('page')==='accept-invitation'){
    dashboard.searchParams.set('page','invitation-dashboard');dashboard.hash='';
    window.location.replace(dashboard.toString());
   }else{
    const destination=new URL('/',window.location.origin);destination.searchParams.set('invitationDashboard','1');
    window.location.replace(destination.toString());
   }
  }catch(cause){
   if(cause.code==='INVALID_INVITATION'){tokenRef.current='';setInvitation(null);setInvalid(true);}
   else setError(cause.message);
   setReference(cause.code||'');
  }finally{setBusy(false);}
 }
 const bytes=new TextEncoder().encode(password).length;
 return <div className="recoverypage"><section className="authbox">
  <div className="authrecovery-brand"><span className="invitation-brand-logo">{invitation?.logo?<img src={invitation.logo} alt={t('{name} logo',{name:invitation.companyName})}/>:<span aria-hidden="true">{String(invitation?.companyName||'TeamPulse').trim().split(/\s+/).map(part=>part[0]).slice(0,2).join('').toUpperCase()}</span>}</span><strong>{invitation?.companyName||'TeamPulse'}</strong></div>
  <div className="eyebrow">{t('TEAMPULSE INVITATION')}</div><h2>{t('Accept your invitation')}</h2>
  {invitation&&<><p>{t('Join {companyName} on TeamPulse.',{companyName:invitation.companyName})}</p><form onSubmit={accept}>
   <label>{t('New password')}<input autoFocus name="newPassword" type="password" autoComplete="new-password" required minLength="12" maxLength="72" value={password} onChange={event=>setPassword(event.target.value)}/></label>
   <label>{t('Confirm password')}<input name="confirmPassword" type="password" autoComplete="new-password" required minLength="12" maxLength="72"/></label>
   <p className="authhint">{t('At least 12 characters and no more than 72 UTF-8 bytes.')} · {bytes}/72 {t('UTF-8 bytes')}</p>
   <button className="primary" disabled={busy}>{t(busy?'Please wait...':'Accept invitation and join TeamPulse')}</button>
  </form></>}
  {invalid&&<p className="error" role="alert">{t(invalidMessage)}{reference&&<><br/>{t('Reference: {code}',{code:reference})}</>}</p>}
  {error&&<p className="error" role="alert">{t(error)}{reference&&<><br/>{t('Reference: {code}',{code:reference})}</>}</p>}
  {!invitation&&!invalid&&!error&&<p className="authhint" role="status">{t('Checking your invitation...')}</p>}
 </section></div>;
}
