import React from 'react';
import {createRoot} from 'react-dom/client';
import App from '../../src/App.jsx';
import OrganizationProvider from '../../src/components/OrganizationProvider.jsx';
import PreferencesProvider from '../../src/components/PreferencesProvider.jsx';
import '../../src/styles/index.css';
import '../../src/styles/tenantBranding.css';
import '../../src/styles/organization.css';

const NativeDate=Date,fixtureNow=NativeDate.parse('2026-10-14T09:00:00+05:30');
class BirthdayFixtureDate extends NativeDate{constructor(...args){super(...(args.length?args:[fixtureNow]));}static now(){return fixtureNow;}}
window.Date=BirthdayFixtureDate;
const user={id:'birthday-employee',name:'Dev Patel',email:'dev@birthday.test',role:'Employee',status:'Active',department:'Engineering',dateOfBirth:'1990-10-14'};
const db={teamPresence:[user],employees:[user],employeeDirectory:[user],taskAssignees:[],projects:[],tasks:[],attendance:[],worklogs:[],leaves:[],announcements:[],messages:[],reportComments:[],invitations:[],notifications:[],departmentAssignments:[],leavePolicy:{workingDays:[0,1,2,3,4,5,6],holidays:[]}};
const branding={name:'Browser Birthday Company',logo:''};
window.fetch=async(resource,options={})=>{
 if(String(resource)!=='/api/teampulse')return new Response('{}',{status:404});
 const {action}=JSON.parse(options.body||'{}');let data={};
 if(action==='bootstrap')data={db,user,branding,attendanceLocationVersion:1};
 else if(action==='attendanceSnapshot')data={attendance:[],teamPresence:[user],employeeDirectory:[user],events:[],syncedAt:new Date().toISOString()};
 else if(action==='messageSnapshot')data={messages:[],people:[user],directoryVersion:1};
 else if(action==='notificationSnapshot')data={items:[],unread:0,nextCursor:null,freshItems:[],freshIds:[],activePopupIds:[]};
 else if(action==='listMeetings')data=[];
 return new Response(JSON.stringify({ok:true,data}),{status:200,headers:{'Content-Type':'application/json'}});
};
const wait=predicate=>new Promise((resolve,reject)=>{const start=NativeDate.now(),timer=setInterval(()=>{try{if(predicate()){clearInterval(timer);resolve();return;}}catch{}if(NativeDate.now()-start>10000){clearInterval(timer);reject(new Error('Birthday popup browser fixture timed out'));}},50);});
let root;
function mount(){root=createRoot(document.getElementById('root'));root.render(<OrganizationProvider><PreferencesProvider><App/></PreferencesProvider></OrganizationProvider>);}
async function run(){
 const result={ok:false};
 try{
  mount();await wait(()=>document.querySelector('#employee-birthday-title'));
  const title=document.querySelector('#employee-birthday-title').textContent;
  result.copy=title;result.hasConfetti=Boolean(document.querySelector('.employee-birthday-confetti i'));result.dateHidden=!/\b(?:19|20)\d{2}\b/.test(title);
  document.querySelector('.employee-birthday-modal button.primary').click();await wait(()=>!document.querySelector('#employee-birthday-title'));
  result.dismissed=localStorage.getItem('teampulse-employee-birthday-birthday-employee-2026-10-14')==='shown';
  root.unmount();mount();await new Promise(resolve=>setTimeout(resolve,500));result.staysDismissed=!document.querySelector('#employee-birthday-title');
  result.ok=title==='🎂 Happy Birthday, Dev! Wishing you a wonderful year ahead. - Team Browser Birthday Company'&&result.hasConfetti&&result.dateHidden&&result.dismissed&&result.staysDismissed;
 }catch(error){result.error=error.message;}
 document.body.dataset.testResult=btoa(unescape(encodeURIComponent(JSON.stringify(result))));
}
run();
