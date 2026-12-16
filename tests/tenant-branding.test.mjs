import {test} from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import {backend,password} from './helpers/backend.mjs';

function saveBranding(b,sheet,name,logo=''){
 const row={id:'organizationBranding',value:JSON.stringify({name,logo}),updated:new Date().toISOString(),updatedBy:'test'};
 sheet.settings.push(b.schemas.settings.map(key=>row[key]??''));
}
function seedAdmin(b,sheet,organizationId,email,id,token,role='Admin'){
 sheet.employees.push(b.schemas.employees.map(key=>({id,name:role==='Admin'?'Tenant Admin':'Tenant HR',email,role,department:'Management',designation:role==='Admin'?'Administrator':'HR Manager',status:'Active'}[key]??'')));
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
 assert.match(settings,/request\('saveOrganizationBranding',\{name:cleanName,logo:draft\.logo,primaryColor:draft\.primaryColor/);
 assert.match(settings,/BrandPaletteEditor/);assert.match(settings,/onDirtyChange\?\.\(dirty\)/);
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
 const stored=JSON.parse(tenant.settings.find(row=>row[0]==='organizationBranding')[1]);
 assert.deepEqual({name:stored.name,logo:stored.logo},{name:'Brand Tenant',logo:'data:image/png;base64,iVBORw0KGgo='});
 assert.equal(stored.theme.version,1);assert.match(stored.theme.updatedAt,/^\d{4}-/);assert.equal(stored.theme.updatedBy,'provisioning');
 assert.deepEqual(Object.keys(login.data).sort(),['token','user']);
 const refreshed=b.call('bootstrap',{},login.data.token);assert.deepEqual(JSON.parse(JSON.stringify(refreshed.data.branding)),{name:'Brand Tenant',logo:'data:image/png;base64,iVBORw0KGgo=',primaryColor:'#e6007e',secondaryColor:'#0b1f44',accentColor:'#4f6bed',themeMode:'AUTO',theme:stored.theme,themeVersion:1,updatedAt:stored.theme.updatedAt,updatedBy:'provisioning'});
 assert.equal(JSON.stringify(b.masterSheets.RegistrationRecords).includes('iVBORw0KGgo='),true);
});

test('authenticated bootstrap returns only the current tenant branding',()=>{
 const b=backend(),sheetB=b.addOrganization('org-b','sheet-b','B Company'),tokenB='tenant-b-branding-session-01234567890123456789';
 seedAdmin(b,sheetB,'org-b','admin@b.test','b',tokenB);
 saveBranding(b,b.sheets,'Sawai Associates','data:image/png;base64,iVBORw0KGgo=');
 saveBranding(b,sheetB,'B Company','data:image/webp;base64,UklGRg==');
 const a=b.call('bootstrap'),other=b.ctx.api({action:'bootstrap',token:tokenB});
 assert.equal(a.ok,true,a.error);assert.equal(other.ok,true,other.error);
 assert.equal(a.data.branding.name,'Sawai Associates');assert.equal(a.data.branding.logo,'data:image/png;base64,iVBORw0KGgo=');
 assert.equal(other.data.branding.name,'B Company');assert.equal(other.data.branding.logo,'data:image/webp;base64,UklGRg==');
 assert.equal(a.data.branding.primaryColor,'#e6007e');assert.equal(other.data.branding.primaryColor,'#e6007e');
 assert.equal(other.data.branding.name.includes('Sawai'),false);
});

test('missing tenant logo is served only from that tenant registration record without writing during bootstrap',async()=>{
 const {b,organizationId,login}=await provisionedBranding(),organization=b.masterSheets.Organizations.find(row=>row[0]===organizationId),tenant=b.tenantSheets[organization[10]],brandingRow=tenant.settings.find(row=>row[0]==='organizationBranding');
 brandingRow[1]=JSON.stringify({name:'Brand Tenant',logo:''});
 const refreshed=b.call('bootstrap',{},login.data.token);
 assert.equal(refreshed.ok,true,refreshed.error);
 assert.equal(refreshed.data.branding.name,'Brand Tenant');assert.equal(refreshed.data.branding.logo,'data:image/png;base64,iVBORw0KGgo=');
 assert.equal(refreshed.data.branding.primaryColor,'#e6007e');
 const stored=JSON.parse(tenant.settings.find(row=>row[0]==='organizationBranding')[1]);assert.equal(stored.name,'Brand Tenant');assert.equal(stored.logo,'');assert.equal(stored.theme,undefined);
});

test('organization Admin can save branding to only their own tenant spreadsheet',()=>{
 const b=backend(),sheetB=b.addOrganization('org-b','sheet-b','B Company'),tokenB='tenant-b-branding-session-01234567890123456789';
 seedAdmin(b,sheetB,'org-b','admin@b.test','b',tokenB);saveBranding(b,b.sheets,'Sawai Associates','data:image/png;base64,iVBORw0KGgo=');saveBranding(b,sheetB,'B Company','data:image/webp;base64,UklGRg==');
 const saved=b.call('saveOrganizationBranding',{name:'B Company Updated',logo:'data:image/png;base64,iVBORw0KGgo=',primaryColor:'#2563a6',secondaryColor:'#172440',accentColor:'#b45309',themeMode:'MANUAL'},tokenB);
 assert.equal(saved.ok,true,saved.error);assert.equal(saved.data.name,'B Company Updated');assert.equal(saved.data.logo,'data:image/png;base64,iVBORw0KGgo=');
 assert.equal(saved.data.primaryColor,'#2563a6');assert.equal(saved.data.secondaryColor,'#172440');assert.equal(saved.data.accentColor,'#b45309');assert.equal(saved.data.themeMode,'MANUAL');assert.equal(saved.data.theme.themeMode,'MANUAL');assert.equal(saved.data.theme.version,1);assert.equal(saved.data.theme.updatedBy,'b');assert.ok(saved.data.theme.updatedAt);
 assert.deepEqual(JSON.parse(b.sheets.settings.find(row=>row[0]==='organizationBranding')[1]),{name:'Sawai Associates',logo:'data:image/png;base64,iVBORw0KGgo='});
 const stored=JSON.parse(sheetB.settings.find(row=>row[0]==='organizationBranding')[1]);assert.equal(stored.name,'B Company Updated');assert.equal(stored.logo,'data:image/png;base64,iVBORw0KGgo=');assert.equal(stored.theme.themeMode,'MANUAL');assert.equal(stored.theme.primaryColor,'#2563a6');assert.equal(stored.theme.secondaryColor,'#172440');assert.equal(stored.theme.accentColor,'#b45309');
});

test('branding colors reject unsafe requests, remain tenant-scoped, and require the organization Admin role',()=>{
 const b=backend(),sheetB=b.addOrganization('org-b','sheet-b','B Company'),tokenB='tenant-b-branding-session-01234567890123456789',tokenHr='tenant-b-hr-branding-session-01234567890123456789';
 seedAdmin(b,sheetB,'org-b','admin@b.test','b',tokenB);seedAdmin(b,sheetB,'org-b','hr@b.test','hr',tokenHr,'HR');
 saveBranding(b,b.sheets,'Sawai Associates','data:image/png;base64,iVBORw0KGgo=');saveBranding(b,sheetB,'B Company','data:image/webp;base64,UklGRg==');
 const payload={name:'B Company Theme',logo:'data:image/png;base64,iVBORw0KGgo=',primaryColor:'#2578b7',secondaryColor:'#172440',accentColor:'#a34f21'};
 const saved=b.call('saveOrganizationBranding',payload,tokenB);assert.equal(saved.ok,true,saved.error);assert.equal(saved.data.primaryColor,'#2578b7');assert.equal(saved.data.theme.updatedBy,'b');
 const unsafe=b.call('saveOrganizationBranding',{...payload,primaryColor:'url(javascript:alert(1))'},tokenB);assert.equal(unsafe.ok,false);assert.match(unsafe.error,/six-digit hexadecimal/);
 const forged=b.call('saveOrganizationBranding',{...payload,organizationId:'org-1'},tokenB);assert.equal(forged.ok,false,'browser organization IDs are rejected instead of selecting a tenant');
 const denied=b.call('saveOrganizationBranding',payload,tokenHr);assert.equal(denied.ok,false);assert.match(denied.error,/Only the organization Admin/);
 const orgA=b.call('bootstrap');assert.equal(orgA.ok,true);assert.equal(orgA.data.branding.name,'Sawai Associates');assert.equal(orgA.data.branding.primaryColor,'#e6007e');
 const orgB=b.call('bootstrap',{},tokenB);assert.equal(orgB.ok,true);assert.equal(orgB.data.branding.name,'B Company Theme');assert.equal(orgB.data.branding.primaryColor,'#2578b7');
 const tenantA=JSON.parse(b.sheets.settings.find(row=>row[0]==='organizationBranding')[1]);assert.equal(tenantA.theme,undefined);assert.equal(orgA.data.branding.theme.primaryColor,'#e6007e');
});

test('Admin, HR, Team Leader, and Employee bootstrap with the same saved organization theme',()=>{
 const b=backend();
 const saved=b.call('saveOrganizationBranding',{name:'Sawai Associates',logo:'',primaryColor:'#2563a6',secondaryColor:'#172440',accentColor:'#b45309',themeMode:'AUTO'});
 assert.equal(saved.ok,true,saved.error);
 const roles=[['hr','hr@company.test','HR'],['leader','leader@company.test','Team Leader'],['employee','employee@company.test','Employee']];
 for(const [id,email,role] of roles){const token=`${id}-branding-session-01234567890123456789`;seedAdmin(b,b.sheets,'org-1',email,id,token,role);const response=b.call('bootstrap',{},token);assert.equal(response.ok,true,response.error);assert.equal(response.data.branding.primaryColor,'#2563a6',`${role} receives the tenant theme`);assert.equal(response.data.branding.themeMode,'AUTO');assert.equal(response.data.branding.theme.version,1);}
});

test('AUTO, MANUAL and DEFAULT modes persist and restore the expected tenant colors',()=>{
 const b=backend(),custom={primaryColor:'#9b2f3b',secondaryColor:'#171717',accentColor:'#3158a5'};
 for(const themeMode of ['AUTO','MANUAL','DEFAULT']){
  const saved=b.call('saveOrganizationBranding',{name:'Sawai Associates',logo:'',...custom,themeMode});assert.equal(saved.ok,true,saved.error);
  assert.equal(saved.data.themeMode,themeMode);assert.equal(saved.data.theme.themeMode,themeMode);
  const expected=themeMode==='DEFAULT'?['#e6007e','#0b1f44','#4f6bed']:Object.values(custom);
  assert.deepEqual([saved.data.primaryColor,saved.data.secondaryColor,saved.data.accentColor],expected);
  const stored=JSON.parse(b.sheets.settings.find(row=>row[0]==='organizationBranding')[1]);assert.equal(stored.theme.themeMode,themeMode);
 }
 const invalid=b.call('saveOrganizationBranding',{name:'Sawai Associates',logo:'',...custom,themeMode:'SURPRISE'});assert.equal(invalid.ok,false);
});

test('public invitation response returns the invited employee details and tenant branding',()=>{
 const b=backend(),sheetB=b.addOrganization('org-b','sheet-b','B Company'),token='a'.repeat(96);
 saveBranding(b,sheetB,'B Company','data:image/png;base64,iVBORw0KGgo=');
 const invitation={id:'inv-b',employeeName:'New person',email:'new@b.test',role:'Employee',status:'Invited',tokenHash:b.digest(token),expires:'2099-01-01T00:00:00.000Z'};
 sheetB.invitations.push(b.schemas.invitations.map(key=>invitation[key]??''));
 const result=b.ctx.api({action:'getInvitation',payload:{token}});
 assert.equal(result.ok,true,result.error);
 assert.equal(result.data.companyName,'B Company');assert.equal(result.data.logo,'data:image/png;base64,iVBORw0KGgo=');
 assert.deepEqual(Object.keys(result.data).sort(),['companyName','employeeName','email','designation','logo'].sort());
 assert.equal(result.data.email,'new@b.test');assert.equal(result.data.employeeName,'New person');assert.equal(JSON.stringify(result.data).includes('organizationId'),false);assert.equal(JSON.stringify(result.data).includes('token'),false);
});
