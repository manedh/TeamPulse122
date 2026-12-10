import {test} from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import {backend,password} from './helpers/backend.mjs';

function saveBranding(b,sheet,name,logo=''){
 const row={id:'organizationBranding',value:JSON.stringify({name,logo}),updated:new Date().toISOString(),updatedBy:'test'};
 sheet.settings.push(b.schemas.settings.map(key=>row[key]??''));
}
function seedAdmin(b,sheet,organizationId,email,id,token){
 sheet.employees.push(b.schemas.employees.map(key=>({id,name:'Tenant Admin',email,role:'Admin',department:'Management',designation:'Administrator',status:'Active'}[key]??'')));
 sheet.credentials.push(b.schemas.credentials.map(key=>({id:'credential-'+id,employeeId:id,email,passwordHash:'unused',failedAttempts:0}[key]??'')));
 const tokenHash=b.digest(token),expires='2099-01-01T00:00:00.000Z';
 sheet.sessions.push(b.schemas.sessions.map(key=>({id:'session-'+id,employeeId:id,tokenHash,expires,revoked:'',created:new Date().toISOString()}[key]??'')));
 b.addOrgUser(email,organizationId);
 b.masterSheets.TenantSessions.push([tokenHash,organizationId,expires,new Date().toISOString(),'session']);
}

test('sidebar, header, settings, and invitation consume the tenant branding response',()=>{
 const app=fs.readFileSync('src/App.jsx','utf8'),settings=fs.readFileSync('src/components/OrganizationSettings.jsx','utf8'),invitation=fs.readFileSync('src/pages/AcceptInvitation.jsx','utf8');
 assert.match(app,/setTenantBranding\(r\.branding\|\|\{name:'TeamPulse',logo:''\}\)/);
 assert.match(app,/workspaceBranding\.logo\?<img className="organization-brand-logo"/);
 assert.match(app,/workspaceBranding\.logo\?<img src=\{workspaceBranding\.logo\} alt=""\/>/);
 assert.match(app,/header-organization.*workspaceBranding\.logo/s);
 assert.match(settings,/request\('saveOrganizationBranding',\{name,logo\}\)/);
 assert.match(invitation,/invitation\?\.logo\?<img src=\{invitation\.logo\}/);
});
async function provisionedBranding(){
 const b=backend();b.ctx.setupMaster();b.properties.TEST_RESOURCE_ALLOWLIST=JSON.stringify({scriptId:'test-script',masterSpreadsheetId:'master',organizationSpreadsheetIds:['sheet']});
 const adminEmail='tenant-admin@brand.test',sent=b.call('registerOrganization',{name:'Brand Tenant',industry:'Technology',size:'1-10',email:'company@brand.test',phone:'',address:'Test address',country:'India',timezone:'Asia/Kolkata',adminName:'Brand Admin',adminDesignation:'Owner',adminEmail,password:'registration-pass-1',confirmPassword:'registration-pass-1',termsAccepted:true,logo:'data:image/png;base64,iVBORw0KGgo='},'');
 assert.equal(sent.ok,true,sent.error);const otp=(b.emails.at(-1)?.body||'').match(/\b\d{6}\b/)?.[0];
 const verified=b.call('verifyOrganizationOtp',{email:adminEmail,otp},'');assert.equal(verified.ok,true,verified.error);
 const platformEmail='platform@example.test';b.masterSheets.PlatformAdmins.push(['platform-admin',platformEmail,bcrypt.hashSync('platform long password! 2026',12),'Active',new Date().toISOString(),'']);
 const platformLogin=b.callPlatform('platformLogin',{email:platformEmail,password:'platform long password! 2026'});assert.equal(platformLogin.ok,true,platformLogin.error);
 const organizationId=b.masterSheets.Organizations.at(-1)[0],approved=b.callPlatform('approveOrganization',{id:organizationId},platformLogin.data.token);assert.equal(approved.ok,true,approved.error);
 const login=b.call('login',{email:adminEmail,password:'registration-pass-1'},'');assert.equal(login.ok,true,login.error);
 return {b,organizationId,login};
}

test('new tenant provisioning persists registration name and logo in its own spreadsheet and returns it after login',async()=>{
 const {b,organizationId,login}=await provisionedBranding(),organization=b.masterSheets.Organizations.find(row=>row[0]===organizationId),tenant=b.tenantSheets[organization[10]];
 assert.deepEqual(JSON.parse(tenant.settings.find(row=>row[0]==='organizationBranding')[1]),{name:'Brand Tenant',logo:'data:image/png;base64,iVBORw0KGgo='});
 assert.deepEqual(JSON.parse(JSON.stringify(login.data.branding)),{name:'Brand Tenant',logo:'data:image/png;base64,iVBORw0KGgo='});
 const refreshed=b.call('bootstrap',{},login.data.token);assert.deepEqual(JSON.parse(JSON.stringify(refreshed.data.branding)),JSON.parse(JSON.stringify(login.data.branding)));
 assert.equal(JSON.stringify(b.masterSheets.RegistrationRecords).includes('iVBORw0KGgo='),true);
});

test('authenticated bootstrap returns only the current tenant branding',()=>{
 const b=backend(),sheetB=b.addOrganization('org-b','sheet-b','B Company'),tokenB='tenant-b-branding-session-01234567890123456789';
 seedAdmin(b,sheetB,'org-b','admin@b.test','b',tokenB);
 saveBranding(b,b.sheets,'Sawai Associates','data:image/png;base64,iVBORw0KGgo=');
 saveBranding(b,sheetB,'B Company','data:image/webp;base64,UklGRg==');
 const a=b.call('bootstrap'),other=b.ctx.api({action:'bootstrap',token:tokenB});
 assert.equal(a.ok,true,a.error);assert.equal(other.ok,true,other.error);
 assert.deepEqual(JSON.parse(JSON.stringify(a.data.branding)),{name:'Sawai Associates',logo:'data:image/png;base64,iVBORw0KGgo='});
 assert.deepEqual(JSON.parse(JSON.stringify(other.data.branding)),{name:'B Company',logo:'data:image/webp;base64,UklGRg=='});
 assert.equal(other.data.branding.name.includes('Sawai'),false);
});

test('missing tenant logo is restored only from that tenant registration record',async()=>{
 const {b,organizationId,login}=await provisionedBranding(),organization=b.masterSheets.Organizations.find(row=>row[0]===organizationId),tenant=b.tenantSheets[organization[10]],brandingRow=tenant.settings.find(row=>row[0]==='organizationBranding');
 brandingRow[1]=JSON.stringify({name:'Brand Tenant',logo:''});
 const refreshed=b.call('bootstrap',{},login.data.token);
 assert.equal(refreshed.ok,true,refreshed.error);
 assert.deepEqual(JSON.parse(JSON.stringify(refreshed.data.branding)),{name:'Brand Tenant',logo:'data:image/png;base64,iVBORw0KGgo='});
 assert.deepEqual(JSON.parse(tenant.settings.find(row=>row[0]==='organizationBranding')[1]),{name:'Brand Tenant',logo:'data:image/png;base64,iVBORw0KGgo='});
});

test('organization Admin can save branding to only their own tenant spreadsheet',()=>{
 const b=backend(),sheetB=b.addOrganization('org-b','sheet-b','B Company'),tokenB='tenant-b-branding-session-01234567890123456789';
 seedAdmin(b,sheetB,'org-b','admin@b.test','b',tokenB);saveBranding(b,b.sheets,'Sawai Associates','data:image/png;base64,iVBORw0KGgo=');saveBranding(b,sheetB,'B Company','data:image/webp;base64,UklGRg==');
 const saved=b.call('saveOrganizationBranding',{name:'B Company Updated',logo:'data:image/png;base64,iVBORw0KGgo='},tokenB);
 assert.equal(saved.ok,true,saved.error);assert.deepEqual(JSON.parse(JSON.stringify(saved.data)),{name:'B Company Updated',logo:'data:image/png;base64,iVBORw0KGgo='});
 assert.deepEqual(JSON.parse(b.sheets.settings.find(row=>row[0]==='organizationBranding')[1]),{name:'Sawai Associates',logo:'data:image/png;base64,iVBORw0KGgo='});
 assert.deepEqual(JSON.parse(sheetB.settings.find(row=>row[0]==='organizationBranding')[1]),{name:'B Company Updated',logo:'data:image/png;base64,iVBORw0KGgo='});
});

test('public invitation response returns only that tenant company name and logo',()=>{
 const b=backend(),sheetB=b.addOrganization('org-b','sheet-b','B Company'),token='a'.repeat(96);
 saveBranding(b,sheetB,'B Company','data:image/png;base64,iVBORw0KGgo=');
 const invitation={id:'inv-b',employeeName:'New person',email:'new@b.test',role:'Employee',status:'Invited',tokenHash:b.digest(token),expires:'2099-01-01T00:00:00.000Z'};
 sheetB.invitations.push(b.schemas.invitations.map(key=>invitation[key]??''));
 const result=b.ctx.api({action:'getInvitation',payload:{token}});
 assert.equal(result.ok,true,result.error);
 assert.equal(result.data.companyName,'B Company');assert.equal(result.data.logo,'data:image/png;base64,iVBORw0KGgo=');
 assert.deepEqual(Object.keys(result.data).sort(),['companyName','logo'].sort());
 assert.equal(JSON.stringify(result.data).includes('email'),false);assert.equal(JSON.stringify(result.data).includes('organizationId'),false);assert.equal(JSON.stringify(result.data).includes('token'),false);
});
