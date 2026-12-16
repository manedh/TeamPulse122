import {request,setPlatformSession} from './client.js';

export async function listOrganizations(){return [];}
export async function getOrganization(id){return request('getOrganization',{id});}
export function getOrganizationSession(){return null;}
export function clearOrganizationSession(){}
export async function resetDemoData(){throw new Error('Demo data is available only in the demo build.');}
export async function registerOrganization(details){return request('registerOrganization',details);}
export async function updateOrganization(){throw new Error('Organization settings are unavailable.');}
export async function listMeetings(){return request('listMeetings');}
export async function saveMeeting(_organizationId,meeting){return request('saveMeeting',{meeting});}
export async function deleteMeeting(_organizationId,meetingId){return request('deleteMeeting',{id:meetingId});}
export async function setOrganizationStatus(){throw new Error('Organization status changes require the Platform Admin console.');}
export async function setActiveOrganization(){throw new Error('Organization switching requires an organization session.');}
export function getOrganizationWorkspace(){return null;}
export async function openOrganizationWorkspace(){return null;}
export function closeOrganizationWorkspace(){}
export async function getAuditLog(){return [];}
export async function getSuperAdminRole(){try{return await request('platformSession');}catch{return null;}}
export async function platformAdminLogin(email,password){const session=await request('platformLogin',{email,password});setPlatformSession(session.token);return session.admin;}
export async function platformAdminLogout(){try{await request('platformLogout');}finally{setPlatformSession('');}}
export async function verifyOrganizationOtp(email,otp){return request('verifyOrganizationOtp',{email,otp});}
export async function resendOrganizationOtp(email){return request('resendOrganizationOtp',{email});}
export async function listSuperAdminOrganizations(){return request('listOrganizations');}
export async function listPlatformAuditLog(){return request('listPlatformAudit');}
export async function changeSuperAdminOrganizationStatus(organizationId,nextStatus,reason='',currentStatus=''){
 const current=currentStatus?null:await request('getOrganization',{id:organizationId});
 const action=nextStatus==='Active'?(currentStatus==='Pending'||current?.status==='Pending'?'approveOrganization':'activateOrganization'):nextStatus==='Rejected'?'rejectOrganization':'suspendOrganization';
 const normalized=String(reason||'').trim();if(['Rejected','Suspended'].includes(nextStatus)&&normalized.replace(/\s/g,'').length<10)throw new Error(`${nextStatus} reason must contain at least 10 non-space characters.`);
 if(normalized.length>500)throw new Error('Reason must be 500 characters or fewer.');
 return request(action,{id:organizationId,reason:normalized});
}
export async function retrySuperAdminOrganizationProvisioning(organizationId){return request('approveOrganization',{id:organizationId});}
export async function updateSuperAdminPlan(organizationId,{plan,employeeLimit,expiresAt='',reason=''}={}){
 if(!['Free','Pro'].includes(plan))throw new Error('Choose a Free or Pro plan.');
 if(employeeLimit===''||employeeLimit===null||employeeLimit===undefined)throw new Error('Employee limit is required.');
 const limit=Number(employeeLimit);if(!Number.isSafeInteger(limit)||limit<0)throw new Error('Employee limit must be a non-negative whole number.');
 const expiry=String(expiresAt||'').trim();if(expiry&&(!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||Number.isNaN(Date.parse(`${expiry}T00:00:00.000Z`))||new Date(`${expiry}T00:00:00.000Z`).toISOString().slice(0,10)!==expiry))throw new Error('Enter a valid expiry date.');
 return request('updateOrganizationPlan',{id:organizationId,plan,employeeLimit:limit,expiresAt:expiry,reason});
}
