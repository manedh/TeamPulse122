import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import AcceptInvitation from './pages/AcceptInvitation.jsx';
import PasswordRecovery from './pages/PasswordRecovery.jsx';
import SuperAdmin from './pages/SuperAdmin.jsx';
import OrganizationDemoFlow from './components/OrganizationDemoFlow.jsx';
import OrganizationProvider from './components/OrganizationProvider.jsx';
import PreferencesProvider from './components/PreferencesProvider.jsx';
import OrganizationRegistration from './pages/OrganizationRegistration.jsx';
import {registerOrganization,verifyOrganizationOtp,resendOrganizationOtp} from '@organization-api';
import {readPreferences} from './i18n/messages.js';
import {clearOrganizationSession,getOrganizationSession,openOrganizationWorkspace} from '@organization-api';
import './styles/index.css';
import './styles/tenantBranding.css';
import './styles/organization.css';

try{const saved=readPreferences(localStorage);document.documentElement.lang=saved.language;document.documentElement.dataset.theme=saved.theme;}catch{}
const currentPath=window.location.pathname.replace(/\/$/,'')||'/';
const bootstrapElement=document.getElementById('server-bootstrap');
let serverBootstrap={};
if(bootstrapElement){try{serverBootstrap=JSON.parse(bootstrapElement.textContent||'{}');}catch{}bootstrapElement.textContent='';bootstrapElement.remove();}
const resetRoute=currentPath==='/reset-password';
const routeParams=new URLSearchParams(window.location.search);
const invitationRoute=currentPath==='/accept-invitation'||routeParams.get('page')==='accept-invitation';
const invitationDashboardRoute=routeParams.get('page')==='invitation-dashboard'||routeParams.get('invitationDashboard')==='1';
if(resetRoute)window.history.replaceState(null,'','/reset-password');
if(invitationDashboardRoute)window.history.replaceState(null,'',window.location.pathname);
const registrationRoute=['/register-company','/saas-demo','/organization-registration'].includes(currentPath);
const demoBuild=typeof import.meta.env==='undefined'||import.meta.env.MODE==='demo';
if(demoBuild&&currentPath==='/'&&!invitationDashboardRoute)clearOrganizationSession();
const demoSession=!demoBuild||resetRoute||invitationRoute||invitationDashboardRoute?null:getOrganizationSession();
const demoWorkspaceRoute=Boolean(demoBuild&&!registrationRoute&&!invitationRoute&&!invitationDashboardRoute&&currentPath!=='/'&&demoSession?.activeOrganizationId);
if(demoWorkspaceRoute)openOrganizationWorkspace(demoSession);
createRoot(document.getElementById('root')).render(<PreferencesProvider><OrganizationProvider>{invitationRoute?<AcceptInvitation initialToken={serverBootstrap.token||routeParams.get('token')||''}/>:resetRoute?<PasswordRecovery onBack={()=>window.location.replace('/')}/>:currentPath==='/super-admin'?<SuperAdmin/>:registrationRoute&&!demoBuild?<OrganizationRegistration realMode onRegister={registerOrganization} onVerifyOtp={verifyOrganizationOtp} onResendOtp={resendOrganizationOtp}/>:registrationRoute||demoWorkspaceRoute?<OrganizationDemoFlow initialSession={demoSession} forceRegistration={registrationRoute}/>:<App/>}</OrganizationProvider></PreferencesProvider>);
