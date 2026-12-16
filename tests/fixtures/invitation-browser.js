const stateKey='teampulse-invitation-browser-state';
const delay=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));
const readState=()=>{try{return JSON.parse(sessionStorage.getItem(stateKey)||'{}')}catch{return {}}};
async function waitFor(predicate,label){for(let attempt=0;attempt<160;attempt++){if(predicate())return;await delay(100);}throw new Error(`Timed out waiting for ${label}.`);}
function fill(input,value){
 const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,value);
 input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
}
function buttonContaining(text){return [...document.querySelectorAll('button')].find(button=>button.textContent.includes(text));}
function saveResult(checks,error=''){
 const state=readState(),result={ok:!error,checks,error:error||'',actions:(state.calls||[]).map(call=>call.action)};
 document.body.dataset.invitationBrowserResult=btoa(unescape(encodeURIComponent(JSON.stringify(result))));
}

try{
 if(window.location.pathname==='/accept-invitation'){
  await waitFor(()=>document.querySelector('input[name="newPassword"]'),'the invitation password form');
  fill(document.querySelector('input[name="employeeName"]'),'Invited Employee');
  fill(document.querySelector('input[name="designation"]'),'Analyst');
  fill(document.querySelector('input[name="dateOfBirth"]'),'1990-06-15');
  fill(document.querySelector('input[name="newPassword"]'),'Invitation flow password 2026!');
  fill(document.querySelector('input[name="confirmPassword"]'),'Invitation flow password 2026!');
  document.querySelector('.invite-terms input[type="checkbox"]').click();
  buttonContaining('Create your account').click();
 }else{
  await waitFor(()=>document.querySelector('input[name="email"]'),'the login email form');
  const state=readState(),sessionBeforeLogin=Boolean(sessionStorage.getItem('teampulse-session'));
  const loginVisible=document.body.innerText.includes('Enter your password.');
  state.loginRedirect={path:window.location.pathname,query:window.location.search,hash:window.location.hash,loginVisible,sessionBeforeLogin};sessionStorage.setItem(stateKey,JSON.stringify(state));
  if(document.querySelector('input[name="email"]')?.value!=='invitee@example.test')throw new Error('Invitation email was not prefilled.');
  fill(document.querySelector('input[name="password"]'),'Invitation flow password 2026!');buttonContaining('Log in').click();
  await waitFor(()=>document.querySelector('.pagetitle h1'),'the organization dashboard');
  const updated=readState(),heading=document.querySelector('.pagetitle h1')?.textContent||'';
  const checks={acceptanceTokenPresent:updated.acceptPayload?.token==='a'.repeat(96),acceptanceResponseHadToken:updated.acceptResponseHadToken===true,
   redirectPath:updated.loginRedirect?.path||'',redirectQuery:updated.loginRedirect?.query||'',redirectHash:updated.loginRedirect?.hash||'',loginVisible:updated.loginRedirect?.loginVisible===true,sessionBeforeLogin:updated.loginRedirect?.sessionBeforeLogin===true,
   loginAfterAcceptance:updated.loggedInAfterAcceptance===true,dashboardVisible:heading.includes('Invited')};
  saveResult(checks);
 }
}catch(error){saveResult({},String(error?.stack||error));}
