import React from 'react';
import {Building2,Clock3,ShieldAlert} from 'lucide-react';
import {useOrganization} from '../components/OrganizationProvider.jsx';
import {usePreferences} from '../components/PreferencesProvider.jsx';
import DemoBadge from '../components/DemoBadge.jsx';

const details={
 Pending:{icon:Clock3,title:'Registration received - awaiting approval',copy:'Your organization profile is being reviewed. Workspace access will be available after approval.'},
 Suspended:{icon:ShieldAlert,title:'This organization is suspended',copy:'Workspace access is paused. Contact support for assistance.'},
 Rejected:{icon:ShieldAlert,title:'Organization registration was not approved',copy:'Contact support if you believe this decision needs review.'}
};
export default function OrganizationStatus(){
 const {organization}=useOrganization();
 const {t}=usePreferences();
 const status=details[organization?.status]||details.Pending;
 const Icon=status.icon;
 return <main className="organization-status" aria-labelledby="organization-status-title">
  <div className="organization-status-card">
   <DemoBadge/><span className="organization-status-icon"><Icon size={25}/></span>
   <div className="eyebrow">{t('Organization status')}</div>
   <h1 id="organization-status-title">{t(status.title)}</h1>
   <p>{t(status.copy)}</p>
   <div className="organization-status-company"><Building2 size={17}/><strong>{organization?.name||'TeamPulse'}</strong><span>{t(organization?.status||'Pending')}</span></div>
   {organization?.statusReason&&<p className="organization-status-reason">{t('Reason')}: {organization.statusReason}</p>}
   <p className="organization-status-support">{t('Support contact')}: <a href="mailto:support@example.com">support@example.com</a></p>
   <a className="textbtn" href="/">{t('Return to sign in')}</a>
  </div>
 </main>;
}
