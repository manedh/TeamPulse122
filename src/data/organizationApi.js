import {
 activateDemoWorkspace,deactivateDemoWorkspace,createDemoSession,getDemoWorkspace,
 clearDemoSession,getSampleOrganizations,readDemoSession,registerDemoOrganization,saveDemoSession,
 selectDemoOrganization
} from './organizationDemo.js';

const transitions={
 Pending:new Set(['Active','Rejected']),
 Active:new Set(['Suspended']),
 Suspended:new Set(['Active']),
 Rejected:new Set([])
};
const mockAuditRows=[
 {id:'audit-1',actor:'Platform Admin',action:'Organization approved',target:'Sawai Associates',time:'2026-01-08T09:30:00.000Z'},
 {id:'audit-2',actor:'Workspace Admin',action:'Brand profile updated',target:'Sawai Associates',time:'2026-01-11T11:15:00.000Z'},
 {id:'audit-3',actor:'Platform Admin',action:'Organization registered',target:'GRITZNOVA',time:'2026-01-15T08:00:00.000Z'}
];
const clone=value=>JSON.parse(JSON.stringify(value));
const initialOrganizations=()=>getSampleOrganizations();
function persistOrganizations(organizations,activeOrganizationId=null){
 const current=readDemoSession();
 const active=organizations.some(org=>org.id===activeOrganizationId)?activeOrganizationId:
  organizations.some(org=>org.id===current?.activeOrganizationId)?current.activeOrganizationId:null;
 const session=createDemoSession(organizations,active);
 saveDemoSession(session);
 return session;
}
function withDefaults(organization){
 return {
  status:'Active',plan:'Team',brandColor:'#2563a6',createdAt:'2026-01-01T00:00:00.000Z',
  employeeCount:4,...organization
 };
}
export async function listOrganizations(){
 const session=readDemoSession();
 return clone((session?.organizations?.length?session.organizations:initialOrganizations()).map(withDefaults));
}
export async function getOrganization(id){
 return (await listOrganizations()).find(organization=>organization.id===id)||null;
}
export function getOrganizationSession(){
 return readDemoSession();
}
export function clearOrganizationSession(){
 clearDemoSession();
}
export async function registerOrganization(details){
 const organizations=await listOrganizations();
 const normalizedName=String(details.name||'').trim().toLowerCase();
 const normalizedEmail=String(details.email||'').trim().toLowerCase();
 if(organizations.some(item=>item.name.trim().toLowerCase()===normalizedName||item.email?.trim().toLowerCase()===normalizedEmail)){
  throw new Error('An organization with that name or company email already exists.');
 }
 const updated=registerDemoOrganization(createDemoSession(organizations),details);
 const organization=updated.organizations.find(item=>item.id===updated.activeOrganizationId);
 if(!organization)throw new Error('The organization registration could not be completed.');
 organization.status='Pending';
 organization.plan='Starter';
 organization.brandColor=details.brandColor||'#2563a6';
 organization.createdAt=new Date().toISOString();
 organization.employeeCount=0;
 saveDemoSession(createDemoSession(updated.organizations,null));
 return clone(organization);
}
export async function updateOrganization(id,changes){
 const organizations=await listOrganizations();
 const index=organizations.findIndex(organization=>organization.id===id);
 if(index<0&&id==='teampulse-default'){
  const created=withDefaults({id,name:'TeamPulse',email:'',...changes});
  persistOrganizations([created,...organizations]);
  return clone(created);
 }
 if(index<0)throw new Error('Organization not found.');
 organizations[index]={...organizations[index],...changes,id,status:organizations[index].status};
 persistOrganizations(organizations);
 return clone(organizations[index]);
}
export async function setOrganizationStatus(id,status,reason=''){
 if(!['Pending','Active','Suspended','Rejected'].includes(status)){
  throw new Error('Choose a supported organization status.');
 }
 const organizations=await listOrganizations();
 const organization=organizations.find(item=>item.id===id);
 if(!organization)throw new Error('Organization not found.');
 if(!transitions[organization.status]?.has(status))throw new Error(`Cannot change an organization from ${organization.status} to ${status}.`);
 const updated={...organization,status,statusReason:String(reason||'').trim()};
 persistOrganizations(organizations.map(item=>item.id===id?updated:item));
 return clone(updated);
}
export async function setActiveOrganization(id){
 const organization=await getOrganization(id);
 if(!organization)throw new Error('Organization not found.');
 if(organization.status!=='Active')throw new Error('Only active organizations can open the workspace.');
 const session=readDemoSession()||createDemoSession(await listOrganizations());
 return selectDemoOrganization(session,id);
}
export function getOrganizationWorkspace(session){
 return getDemoWorkspace(session);
}
export async function openOrganizationWorkspace(session){
 activateDemoWorkspace(session);
 return getDemoWorkspace(session);
}
export function closeOrganizationWorkspace(){
 deactivateDemoWorkspace();
}
export async function getAuditLog(){
 return clone(mockAuditRows);
}
export async function getSuperAdminRole(){
 return {role:'Super Admin',mock:true};
}
