import React from 'react';
import {createRoot} from 'react-dom/client';
import Login from '../../src/pages/Login.jsx';
import OrganizationProvider from '../../src/components/OrganizationProvider.jsx';
import PreferencesProvider from '../../src/components/PreferencesProvider.jsx';
import '../../src/styles/index.css';
import '../../src/styles/organization.css';
const root=createRoot(document.getElementById('root'));
root.render(<PreferencesProvider><OrganizationProvider><Login onLogin={()=>{}}/></OrganizationProvider></PreferencesProvider>);
const wait=predicate=>new Promise((resolve,reject)=>{const start=Date.now(),timer=setInterval(()=>{try{if(predicate()){clearInterval(timer);resolve();return;}}catch{}if(Date.now()-start>10000){clearInterval(timer);reject(new Error('Login fixture timed out'));}},40);});
const button=label=>[...document.querySelectorAll('button')].find(item=>item.textContent.trim().replace(/\s+/g,' ')===label);
function setValue(input,value){const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));}
async function run(){
 const result={ok:false};
 try{
  await wait(()=>document.querySelector('.authbox input[name="email"]'));
  const email=document.querySelector('.authbox input[name="email"]');setValue(email,'person@example.test');button('Continue').click();
  await wait(()=>document.querySelector('.authbox input[name="password"]'));
  result.loginTransition=document.querySelector('.authbox h2')?.textContent.includes('Enter your password');
  button('Create account').click();await wait(()=>document.querySelector('.authbox input[name="name"]'));
  result.accountRegistration=document.querySelector('.authbox h2')?.textContent.includes('Create your password');
  result.companyRegistrationHref=document.querySelector('.login-org-demo>a')?.getAttribute('href');
  const character=document.querySelector('.auth-hr-character'),trust=document.querySelector('.authtrust'),art=character?.getBoundingClientRect(),trustBox=trust?.getBoundingClientRect();
  result.characterLoaded=Boolean(character?.complete&&character.naturalWidth>0);
  result.characterAnimation=getComputedStyle(character).animationName;
  result.characterHasNoCard=getComputedStyle(character).padding==='0px'&&getComputedStyle(character).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(character).borderRadius==='0px';
  result.noCharacterTextOverlap=Boolean(art&&trustBox&&(art.right<=trustBox.left||art.left>=trustBox.right||art.bottom<=trustBox.top||art.top>=trustBox.bottom));
  result.storyHidden=getComputedStyle(document.querySelector('.authstory')).display==='none';
  result.loginVisible=getComputedStyle(document.querySelector('.authmain')).display!=='none'&&document.querySelector('.authbox').getBoundingClientRect().width>0;
  result.noHorizontalOverflow=document.documentElement.scrollWidth<=window.innerWidth;
  result.reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  result.loginAnimation=getComputedStyle(document.querySelector('.authbox')).animationName;
  result.ok=result.loginTransition&&result.accountRegistration&&result.companyRegistrationHref==='/register-company'&&result.characterLoaded&&result.characterHasNoCard&&result.storyHidden=== (window.innerWidth<=800)&&result.loginVisible&&result.noHorizontalOverflow&&(!result.reducedMotion||result.loginAnimation==='none');
 }catch(error){result.error=error.message;}
 document.body.dataset.testResult=btoa(unescape(encodeURIComponent(JSON.stringify(result))));
}
run();
