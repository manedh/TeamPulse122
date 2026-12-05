import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import PasswordRecovery from './pages/PasswordRecovery.jsx';
import SuperAdmin from './pages/SuperAdmin.jsx';
import OrganizationDemoFlow from './components/OrganizationDemoFlow.jsx';
import OrganizationProvider from './components/OrganizationProvider.jsx';
import PreferencesProvider from './components/PreferencesProvider.jsx';
import {readPreferences} from './i18n/messages.js';
import {clearOrganizationSession,getOrganizationSession,openOrganizationWorkspace} from './data/organizationApi.js';
import './styles/index.css';
import './styles/organization.css';

try{const saved=readPreferences(localStorage);document.documentElement.lang=saved.language;document.documentElement.dataset.theme=saved.theme;}catch{}
const currentPath=window.location.pathname.replace(/\/$/,'')||'/';
const resetRoute=currentPath==='/reset-password';
if(resetRoute)window.history.replaceState(null,'','/reset-password');
const registrationRoute=['/register-company','/saas-demo','/organization-registration'].includes(currentPath);
if(currentPath==='/')clearOrganizationSession();
const demoSession=resetRoute?null:getOrganizationSession();
const demoWorkspaceRoute=Boolean(!registrationRoute&&currentPath!=='/'&&demoSession?.activeOrganizationId);
if(demoWorkspaceRoute)openOrganizationWorkspace(demoSession);
createRoot(document.getElementById('root')).render(<PreferencesProvider><OrganizationProvider>{resetRoute?<PasswordRecovery onBack={()=>window.location.replace('/')}/>:currentPath==='/super-admin'?<SuperAdmin/>:registrationRoute||demoWorkspaceRoute?<OrganizationDemoFlow initialSession={demoSession} forceRegistration={registrationRoute}/>:<App/>}</OrganizationProvider></PreferencesProvider>);
