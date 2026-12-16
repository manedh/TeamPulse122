import React from 'react';
import {createRoot} from 'react-dom/client';
import App from '../../src/App.jsx';
import OrganizationProvider from '../../src/components/OrganizationProvider.jsx';
import PreferencesProvider from '../../src/components/PreferencesProvider.jsx';
import '../../src/styles/index.css';
import '../../src/styles/tenantBranding.css';
import '../../src/styles/organization.css';

const BrowserDate=Date;
const fixtureNow=BrowserDate.parse('2026-12-14T09:00:00+05:30');
class StableFixtureDate extends BrowserDate{
 constructor(...args){super(...(args.length?args:[fixtureNow]));}
 static now(){return fixtureNow;}
}
window.Date=StableFixtureDate;

const user={id:'branding-admin',name:'Branding Admin',email:'admin@branding.test',role:'Admin',status:'Active',department:'Management'};
const db={teamPresence:[user],employees:[user],employeeDirectory:[user],taskAssignees:[user],projects:[],tasks:[],attendance:[],worklogs:[],leaves:[],announcements:[],messages:[],reportComments:[],invitations:[],notifications:[],departmentAssignments:[],leavePolicy:{workingDays:[1,2,3,4,5],holidays:[]}};
const branding={name:'Test Organization',logo:'',primaryColor:'#e6007e',secondaryColor:'#0b1f44',accentColor:'#4f6bed',themeMode:'AUTO',theme:{version:1,themeMode:'AUTO',primaryColor:'#e6007e',secondaryColor:'#0b1f44',accentColor:'#4f6bed'}};
const failSave=new URLSearchParams(window.location.search).get('save')==='fail';
const meetings=[
 {id:'test-morning',key:'morning',title:'Morning meeting',description:'Align on priorities.',time:'10:30',daysOfWeek:[0,1,2,3,4,5,6],timeZone:'Asia/Kolkata',enabled:true,departments:[],url:''},
 {id:'test-eod',key:'eod',title:'EOD meeting',description:'Close the day.',time:'18:30',daysOfWeek:[0,1,2,3,4,5,6],timeZone:'Asia/Kolkata',enabled:true,departments:[],url:''}
];
let meetingReads=0;
window.__brandingSavePayload=null;
const nativeFetch=window.fetch.bind(window);
window.fetch=async(resource,options={})=>{
 const url=String(resource||'');
 if(url.startsWith('data:'))return nativeFetch(resource,options);
 if(url!=='/api/teampulse')return new Response('{}',{status:404,headers:{'Content-Type':'application/json'}});
 const body=JSON.parse(options.body||'{}'),action=body.action,payload=body.payload||{};
 let data={};
 if(action==='bootstrap')data={db,user,branding,attendanceLocationVersion:1};
 else if(action==='attendanceSnapshot')data={attendance:[],teamPresence:[user],employeeDirectory:[user],events:[],syncedAt:new Date().toISOString()};
 else if(action==='messageSnapshot')data={messages:[],people:[user]};
 else if(action==='notificationSnapshot')data={items:[],unread:0,nextCursor:null};
 else if(action==='listMeetings'){
  meetingReads++;
  data=meetings.map((meeting,index)=>({...meeting,url:meetingReads===1?'':`https://meet.google.com/${index===0?'morning':'eod'}-test-link`}));
 }
 else if(action==='saveOrganizationBranding'){
  window.__brandingSavePayload=payload;
  if(failSave)return new Response(JSON.stringify({ok:false,error:'TEST_SAVE_REJECTED',code:'TEST_SAVE_REJECTED'}),{status:200,headers:{'Content-Type':'application/json'}});
  const updatedAt=new Date().toISOString(),theme={version:1,themeMode:payload.themeMode,primaryColor:payload.primaryColor,secondaryColor:payload.secondaryColor,accentColor:payload.accentColor,updatedAt,updatedBy:user.id};
  data={...payload,theme,themeVersion:1,updatedAt,updatedBy:user.id};
 }
 return new Response(JSON.stringify({ok:true,data}),{status:200,headers:{'Content-Type':'application/json'}});
};

function waitFor(predicate,label,timeout=15000){
 return new Promise((resolve,reject)=>{
  const started=Date.now();
  const timer=setInterval(()=>{
   try{if(predicate()){clearInterval(timer);resolve();return;}}catch{}
   if(Date.now()-started>timeout){clearInterval(timer);reject(new Error(`Timed out waiting for ${label}`));}
  },50);
 });
}
function button(label){return [...document.querySelectorAll('button')].find(item=>item.textContent.trim().replace(/\s+/g,' ')===label);}
function setTextInput(input,value){const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}
function ratio(foreground,background){
 const channels=value=>{
  const match=value.match(/rgba?\(([^)]+)\)/i);if(match)return match[1].split(',').slice(0,3).map(channel=>Number(channel.trim()));
  const hex=value.trim().replace(/^#/,'');if(!/^[0-9a-f]{6}$/i.test(hex))return null;
  return [0,2,4].map(index=>parseInt(hex.slice(index,index+2),16));
 };
 const lum=color=>{
  const rgb=channels(color);if(!rgb)return 0;
  const [r,g,b]=rgb.map(channel=>channel/255).map(channel=>channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
 };
 const values=[lum(foreground),lum(background)].sort((a,b)=>b-a);return (values[0]+.05)/(values[1]+.05);
}
function contrastOf(element){const style=getComputedStyle(element);return ratio(style.color,style.backgroundColor);}
function writeResult(result){document.body.dataset.testResult=btoa(unescape(encodeURIComponent(JSON.stringify(result))));}
async function chooseRedAndBlackLogo(){
 const canvas=document.createElement('canvas');canvas.width=64;canvas.height=40;
 const context=canvas.getContext('2d');context.clearRect(0,0,64,40);context.fillStyle='#e02535';context.fillRect(3,4,34,32);context.fillStyle='#000000';context.fillRect(39,7,22,26);
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
 const file=new File([blob],'gritznova-logo.png',{type:'image/png'}),transfer=new DataTransfer();transfer.items.add(file);
 const input=document.querySelector('.tenant-branding-form input[type=file]');
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'files').set.call(input,transfer.files);
 input.dispatchEvent(new Event('change',{bubbles:true}));
 await waitFor(()=>!input.disabled&&document.querySelector('.orgsettings>.authsuccess[role=status]')?.textContent.includes('Logo colors detected successfully'),'local logo extraction');
 await waitFor(()=>document.querySelector('.brand-palette-editor')?.getAttribute('aria-busy')==='false'&&document.querySelector('input[aria-label="Primary color hex value"]')?.value!==branding.primaryColor,'extracted logo palette');
}
async function run(){
 const result={ok:false,failCase:failSave,checks:{}};
 try{
  await waitFor(()=>document.querySelectorAll('.meetingcard').length===2,'Dashboard Morning and EOD cards');
  result.checks.dashboardCards=[...document.querySelectorAll('.meetingcard h3')].map(node=>node.textContent.trim());
  result.checks.pendingStatuses=document.querySelectorAll('.meetingcard .meetingpending').length;
  result.checks.pendingJoins=document.querySelectorAll('.meetingcard .meetingjoin').length;
  if(document.querySelector('.meetingpopup')){const close=[...document.querySelectorAll('.meetingpopup button')].find(item=>item.textContent.trim()==='Close');if(!close)throw new Error('Today meetings popup has no Close action');close.click();await waitFor(()=>!document.querySelector('.meetingpopup'),'today meetings popup close');}
  const settingsNav=button('Settings');if(!settingsNav)throw new Error('Settings navigation was not rendered');settingsNav.click();
  await waitFor(()=>document.querySelector('.tenant-branding-form'),'actual Admin branding settings');
  await chooseRedAndBlackLogo();
  result.checks.autoPrimary=document.querySelector('input[aria-label="Primary color hex value"]').value;
  result.checks.autoSecondary=document.querySelector('input[aria-label="Secondary color hex value"]').value;
  result.checks.mode=document.querySelector('input[name="organizationThemeMode"]:checked')?.value;
  const saveButton=document.querySelector('.tenant-branding-form button[type=submit]');
  if(!saveButton||saveButton.disabled)throw new Error('Actual Save branding button is not enabled');
  saveButton.click();
  if(result.failCase){
   await waitFor(()=>document.querySelector('.orgsettings>[role=alert]')?.textContent.includes('TEST_SAVE_REJECTED'),'save failure feedback');
   result.checks.failureMessage=document.querySelector('.orgsettings>[role=alert]').textContent.trim();
   result.checks.saveButtonRestored=!document.querySelector('.tenant-branding-form button[type=submit]').disabled;
   result.checks.savePayload=window.__brandingSavePayload;
   result.ok=result.checks.saveButtonRestored&&result.checks.savePayload?.themeMode==='AUTO';
  }else{
   await waitFor(()=>document.querySelector('.orgsettings>.authsuccess[role=status]')?.textContent.includes('Branding saved successfully'),'save success feedback');
   result.checks.successMessage=document.querySelector('.orgsettings>.authsuccess[role=status]').textContent.trim();
   result.checks.savePayload=window.__brandingSavePayload;
   const overviewNav=button('Overview');if(!overviewNav)throw new Error('Overview navigation was not rendered');overviewNav.click();
   await waitFor(()=>document.querySelectorAll('.meetingcard .meetingjoin').length===2,'provisioned meeting Join buttons');
   result.checks.joinHrefs=[...document.querySelectorAll('.meetingcard .meetingjoin')].map(link=>link.href);
   result.checks.light={
    theme:document.documentElement.dataset.theme,
    sidebar:contrastOf(document.querySelector('.sidebar nav button.active')),
    primary:contrastOf(document.querySelector('.focusactions .primary')),
    meeting:contrastOf(document.querySelector('.meetingcard .meetingjoin')),
    accent:getComputedStyle(document.querySelector('.focuslogo')).color,
    accentToken:getComputedStyle(document.documentElement).getPropertyValue('--brand-accent-on-dark').trim(),
    meetingBorder:getComputedStyle(document.querySelector('.meetingcard')).borderTopColor,
    meetingBorderToken:getComputedStyle(document.documentElement).getPropertyValue('--brand-meeting-primary').trim(),
    organizationColor:getComputedStyle(document.querySelector('.header-organization>strong')).color,
    organizationBackground:getComputedStyle(document.querySelector('header')).backgroundColor,
    organizationText:ratio(getComputedStyle(document.querySelector('.header-organization>strong')).color,getComputedStyle(document.querySelector('header')).backgroundColor),
    brand:getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    active:getComputedStyle(document.querySelector('.sidebar nav button.active')).backgroundColor
   };
   const darkButton=document.querySelector('header button[aria-label="Dark mode"]');if(!darkButton)throw new Error('Dark mode toggle was not rendered');darkButton.click();
   await waitFor(()=>document.documentElement.dataset.theme==='dark','dark theme switch');
   result.checks.dark={
    theme:document.documentElement.dataset.theme,
    sidebar:contrastOf(document.querySelector('.sidebar nav button.active')),
    primary:contrastOf(document.querySelector('.focusactions .primary')),
    meeting:contrastOf(document.querySelector('.meetingcard .meetingjoin')),
    accent:getComputedStyle(document.querySelector('.focuslogo')).color,
    accentToken:getComputedStyle(document.documentElement).getPropertyValue('--brand-accent-on-dark').trim(),
    meetingBorder:getComputedStyle(document.querySelector('.meetingcard')).borderTopColor,
    meetingBorderToken:getComputedStyle(document.documentElement).getPropertyValue('--brand-meeting-primary').trim(),
    organizationColor:getComputedStyle(document.querySelector('.header-organization>strong')).color,
    organizationBackground:getComputedStyle(document.querySelector('header')).backgroundColor,
    organizationText:ratio(getComputedStyle(document.querySelector('.header-organization>strong')).color,getComputedStyle(document.querySelector('header')).backgroundColor),
    brand:getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    active:getComputedStyle(document.querySelector('.sidebar nav button.active')).backgroundColor
   };
   const settings=button('Settings');settings.click();await waitFor(()=>document.querySelector('.tenant-branding-form'),'manual theme settings');
   await waitFor(()=>document.querySelector('.brand-palette-editor')?.getAttribute('aria-busy')==='true','persisted logo auto detection');
   await waitFor(()=>document.querySelector('.brand-palette-editor')?.getAttribute('aria-busy')==='false'&&!document.querySelector('.brand-save-hint'),'persisted logo auto detection complete');
   document.querySelector('input[name="organizationThemeMode"][value="MANUAL"]').click();
   const manualPrimary=document.querySelector('input[aria-label="Primary color hex value"]');setTextInput(manualPrimary,'#235f91');
   await waitFor(()=>manualPrimary.value.toLowerCase()==='#235f91'&&document.querySelector('input[name="organizationThemeMode"]:checked')?.value==='MANUAL','manual color edit');
   const manualSave=document.querySelector('.tenant-branding-form button[type=submit]');manualSave.click();
   await waitFor(()=>document.querySelector('.orgsettings>.authsuccess[role=status]')?.textContent.includes('Branding saved successfully'),'manual theme save');
   result.checks.manualSavePayload=window.__brandingSavePayload;
   const overviewAgain=button('Overview');overviewAgain.click();await waitFor(()=>document.querySelectorAll('.meetingcard .meetingjoin').length===2,'Dashboard after manual theme save');
   settings.click();await waitFor(()=>document.querySelector('.tenant-branding-form'),'reopened branding settings');
   result.checks.persistedManualMode=document.querySelector('input[name="organizationThemeMode"]:checked')?.value;
   result.checks.manualPrimaryAfterReload=document.querySelector('input[aria-label="Primary color hex value"]')?.value;
   result.ok=result.checks.pendingStatuses===2&&result.checks.pendingJoins===0&&result.checks.mode==='AUTO'&&result.checks.successMessage&&result.checks.savePayload?.themeMode==='AUTO'&&result.checks.manualSavePayload?.themeMode==='MANUAL'&&result.checks.manualSavePayload?.primaryColor==='#235f91'&&result.checks.persistedManualMode==='MANUAL'&&result.checks.manualPrimaryAfterReload==='#235f91'&&result.checks.joinHrefs.length===2&&result.checks.light.theme==='light'&&result.checks.dark.theme==='dark'&&result.checks.light.brand!==result.checks.dark.brand&&[...Object.values(result.checks.light).filter(value=>typeof value==='number'),...Object.values(result.checks.dark).filter(value=>typeof value==='number')].every(value=>value>=4.5);
  }
 }catch(error){result.error=error?.stack||String(error);result.debug={page:document.querySelector('.pagetitle h1')?.textContent,notice:document.querySelector('.orgsettings>[role=status]')?.textContent,alert:document.querySelector('.orgsettings>[role=alert]')?.textContent,savePayload:window.__brandingSavePayload,saveDisabled:document.querySelector('.tenant-branding-form button[type=submit]')?.disabled,themeMode:document.querySelector('input[name="organizationThemeMode"]:checked')?.value,primary:document.querySelector('input[aria-label="Primary color hex value"]')?.value};}
 writeResult(result);
}

createRoot(document.getElementById('root')).render(<PreferencesProvider><OrganizationProvider><App/></OrganizationProvider></PreferencesProvider>);
await run();
