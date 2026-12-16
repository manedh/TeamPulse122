import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {test} from 'node:test';
import {createServer} from 'vite';

const repositoryRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const monday=new Date('2026-07-06T06:00:00.000Z');
const defaultMeetings=[
 {id:'org-1-morning',key:'morning',title:'Morning meeting',description:'Align on priorities.',time:'10:30',daysOfWeek:[1,2,3,4,5],timeZone:'Asia/Kolkata',enabled:true,departments:['Engineering'],url:'',provisioningStatus:'PENDING_AUTHORIZATION'},
 {id:'org-1-eod',key:'eod',title:'EOD meeting',description:'Close the day.',time:'18:30',daysOfWeek:[1,2,3,4,5],timeZone:'Asia/Kolkata',enabled:true,departments:['Engineering'],url:'',provisioningStatus:'ERROR'}
];

test('Overview Dashboard shows pending Morning and EOD cards to every organization role and enables Join after links arrive',async()=>{
 const originalStorage=globalThis.sessionStorage;
 globalThis.sessionStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
 const server=await createServer({
  configFile:false,
  envDir:false,
  root:repositoryRoot,
  server:{middlewareMode:true,hmr:false},
  appType:'custom',
  css:{postcss:{plugins:[]}},
  optimizeDeps:{noDiscovery:true,include:[]},
  resolve:{alias:{'@organization-api':path.join(repositoryRoot,'src/data/organizationApi.real.js')}}
 });
 try{
  const [{default:PreferencesProvider},{OverviewMeetingsView}]=await Promise.all([
   server.ssrLoadModule('/src/components/PreferencesProvider.jsx'),
   server.ssrLoadModule('/src/components/OverviewMeetings.jsx')
  ]);
  const render=(role,meetings)=>renderToStaticMarkup(React.createElement(PreferencesProvider,{initialPreferences:{theme:'light'}},React.createElement(OverviewMeetingsView,{
   organization:{id:'org-1',timezone:'Asia/Kolkata',workingDays:[1,2,3,4,5]},
   employee:{role,department:'Sales'},role,meetings,now:monday,setPage:()=>{}
  })));
  for(const role of ['Admin','HR','Team Leader','Employee']){
   const html=render(role,defaultMeetings);
   assert.match(html,/aria-label="Morning meeting"/,`${role} can see Morning`);
   assert.match(html,/aria-label="EOD meeting"/,`${role} can see EOD`);
   assert.equal((html.match(/Meet link pending/g)||[]).length,2,`${role} sees pending status for both missing URLs`);
   assert.doesNotMatch(html,/Join meeting/,`${role} cannot join until links are present`);
  }
  const ready=defaultMeetings.map((meeting,index)=>({...meeting,url:`https://meet.google.com/org-${index}-code`,provisioningStatus:'ACTIVE'}));
  const html=render('Employee',ready);
  assert.equal((html.match(/class="primary meetingjoin"/g)||[]).length,2,'both cards have an enabled Join link after provisioning');
  assert.match(html,/href="https:\/\/meet\.google\.com\/org-0-code"/);
  assert.match(html,/href="https:\/\/meet\.google\.com\/org-1-code"/);
  assert.equal((html.match(/Join meeting/g)||[]).length,2);
 }finally{
  await server.close();
  if(originalStorage===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=originalStorage;
 }
});
