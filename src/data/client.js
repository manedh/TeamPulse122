import {indiaDate} from '../utils/attendance.js';
export const today=()=>indiaDate();
export const emptyData=()=>({teamPresence:[],employees:[],projects:[],tasks:[],attendance:[],worklogs:[],leaves:[],announcements:[]});
let token=sessionStorage.getItem('teampulse-session')||'';
const platformSessionKey='teampulse-platform-session';
let platformToken=sessionStorage.getItem(platformSessionKey)||'';
let demoRequestHandler=null;
const publicActions=new Set(['registerOrganization','verifyOrganizationOtp','resendOrganizationOtp','checkAccount','register','login','requestPasswordReset','verifyPasswordReset','resetPassword','getInvitation','acceptInvitation','platformLogin']);
const platformActions=new Set(['platformLogin','platformSession','platformLogout','listOrganizations','getOrganization','approveOrganization','rejectOrganization','suspendOrganization','activateOrganization','updateOrganizationPlan','listPlatformAudit']);
export const hasSession=()=>Boolean(token);
export function setSession(value){token=value||'';if(token)sessionStorage.setItem('teampulse-session',token);else sessionStorage.removeItem('teampulse-session');}
export const hasPlatformSession=()=>Boolean(platformToken);
export function setPlatformSession(value){platformToken=value||'';if(platformToken)sessionStorage.setItem(platformSessionKey,platformToken);else sessionStorage.removeItem(platformSessionKey);}
export function setDemoRequestHandler(handler){demoRequestHandler=handler;}
function requestTimingName(action,payload){
 if(action==='login')return 'login';
 if(action==='platformLogin')return 'platform-admin-login';
 if(action==='bootstrap')return 'first-screen-data';
 if(action==='attendance')return 'attendance-punch';
 if(action==='create'&&payload?.collection==='leaves')return 'leave-request';
 if(action==='create'&&payload?.collection==='tasks'||action==='updateRecord'&&payload?.collection==='tasks'||action==='taskStatus')return 'task-save';
 return '';
}
export async function request(action,payload={}){
 if(demoRequestHandler)return demoRequestHandler(action,payload);
 const timingName=requestTimingName(action,payload),timingStarted=timingName?(typeof performance!=='undefined'?performance.now():Date.now()):0;
 if(timingName)console.info(`[TeamPulse timing] ${timingName} started`);
 try{
 const isPlatform=platformActions.has(action),isPublic=publicActions.has(action),body={action,payload,...(isPublic?{}:{token:isPlatform?'':token}),...(isPlatform&&!isPublic?{platformToken}: {})};
 if(new TextEncoder().encode(JSON.stringify(body)).length>28*1024)throw new Error('This request is too large. Remove the logo and submit again without it.');
 let response;
 if(window.google?.script?.run){response=await new Promise((resolve,reject)=>window.google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).api(body));}
 else{let r;try{r=await fetch('/api/teampulse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(60000)});response=await r.json();}catch{throw new Error('Cannot connect to TeamPulse. Please try again.');}}
 if(!response.ok){const e=new Error(response.code==='UNKNOWN_ACTION'?'The configured Apps Script backend does not recognise this action. Check the backend URL and deployment version.':response.error||'Unable to complete request.');e.code=response.code;e.details=response.details||null;if(e.code==='UNAUTHENTICATED'){if(isPlatform)setPlatformSession('');else if(!isPublic)setSession('');}throw e;}return response.data;
 }finally{if(timingName){const timingEnded=typeof performance!=='undefined'?performance.now():Date.now();console.info(`[TeamPulse timing] ${timingName} completed in ${(timingEnded-timingStarted).toFixed(1)} ms`);}}
}
