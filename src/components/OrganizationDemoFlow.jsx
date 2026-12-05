import React,{useEffect,useState} from 'react';
import App from '../App.jsx';
import OrganizationRegistration from '../pages/OrganizationRegistration.jsx';
import {useOrganization} from './OrganizationProvider.jsx';
import {
 closeOrganizationWorkspace,openOrganizationWorkspace
} from '../data/organizationApi.js';

export default function OrganizationDemoFlow({initialSession=null,forceRegistration=false}){
 const {organizations,registerOrganization,selectOrganization}=useOrganization();
 const [session,setSession]=useState(initialSession);
 const [screen,setScreen]=useState(forceRegistration?'registration':initialSession?.activeOrganizationId?'workspace':'registration');

 useEffect(()=>{
  function onPopState(){
   const path=window.location.pathname.replace(/\/$/,'');
   if(path==='/'){
    closeOrganizationWorkspace();
    window.location.reload();
    return;
   }
   setScreen(path==='/register-company'||path==='/saas-demo'||path==='/organization-registration'?'registration':session?.activeOrganizationId?'workspace':'registration');
  }
  window.addEventListener('popstate',onPopState);
  return()=>window.removeEventListener('popstate',onPopState);
 },[session?.activeOrganizationId]);

 function openWorkspace(nextSession){
  openOrganizationWorkspace(nextSession);
  setSession(nextSession);
  setScreen('workspace');
  if(window.location.pathname!=='/dashboard')window.history.replaceState(null,'','/dashboard');
 }

 async function openSample(organizationId){
  const next=await selectOrganization(organizationId);
  openWorkspace(next);
 }

 async function register(details){
  return registerOrganization(details);
 }

 async function switchOrganization(organizationId){
  const next=await selectOrganization(organizationId);
  setSession(next);
  return next;
 }

 function showRegistration(){
  setScreen('registration');
  if(window.location.pathname!=='/register-company')window.history.pushState(null,'','/register-company');
 }

 function exitDemo(){
  closeOrganizationWorkspace();
  window.location.replace('/');
 }

 if(screen==='registration')return <OrganizationRegistration
  organizations={organizations}
  canReturnToWorkspace={Boolean(session?.activeOrganizationId)}
  onRegister={register}
  onOpenSample={openSample}
  onBack={()=>openWorkspace(session)}
 />;

 return <App
  demoSession={session}
  onSwitchOrganization={switchOrganization}
  onRegisterOrganization={showRegistration}
  onExitDemo={exitDemo}
 />;
}
