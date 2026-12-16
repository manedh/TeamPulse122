import assert from 'node:assert/strict';
import {test} from 'node:test';

const storage=new Map();
globalThis.sessionStorage={
 getItem:key=>storage.get(key)||null,
 setItem:(key,value)=>storage.set(key,String(value)),
 removeItem:key=>storage.delete(key)
};

const branding=await import('../src/utils/organizationBranding.js');
const validation=await import('../src/utils/organizationValidation.js');
const demo=await import('../src/data/organizationDemo.js');
const organizations=await import('../src/data/organizationApi.js');

test('brand tokens automatically choose AA-readable text for light and dark themes',()=>{
 for(const color of ['#2563a6','#ffffff','#facc15','#111827']){
  const tokens=branding.getBrandTokens(color,'light');
  assert.ok(branding.contrastRatio(tokens['--brand'],tokens['--brand-contrast'])>=4.5);
  assert.ok(branding.getBrandTokens(color,'dark')['--brand-soft']);
 }
 for(const theme of ['light','dark']){
  const fallback=branding.getBrandTokens(undefined,theme),invalid=branding.getBrandTokens('not-a-color',theme),surface=theme==='dark'?'#142033':'#ffffff';
  assert.ok(branding.contrastRatio(fallback['--brand'],surface)>=4.5);
  assert.ok(branding.contrastRatio(invalid['--brand'],surface)>=4.5);
 }
 assert.equal(branding.getBrandTokens('#5026a8')['--brand'],'#5026a8');
 const properties=new Map();
 const style={setProperty:(name,value)=>properties.set(name,value),removeProperty:()=>{}};
 branding.applyBrandTokens(style,undefined);
 assert.equal(properties.get('--brand'),'#e6007e','missing branding uses the TeamPulse fallback palette');
 branding.applyBrandTokens(style,'#5026a8');
 assert.equal(properties.get('--brand'),'#5026a8');
});

test('organization registration validates fields, password bytes, and consent',()=>{
 const good={name:'Northwind',industry:'Technology',size:'11-50',email:'hello@example.test',address:'Main street',country:'India',timezone:'Asia/Kolkata',adminName:'Sam Lee',adminDesignation:'Director',adminEmail:'sam@example.test',password:'correct-horse',confirmPassword:'correct-horse',termsAccepted:true};
 assert.deepEqual(validation.validateOrganizationRegistration(good),{});
 assert.equal(validation.validateOrganizationRegistration({...good,password:'a'.repeat(12),confirmPassword:'a'.repeat(12)})?.password,undefined);
 assert.match(validation.validateOrganizationRegistration({...good,password:'€'.repeat(25),confirmPassword:'€'.repeat(25)}).password,/72 UTF-8 bytes/);
 assert.match(validation.validateOrganizationRegistration({...good,termsAccepted:false}).termsAccepted,/Terms and Privacy/);
});

test('organization logo validation allows only image files up to one megabyte',async()=>{
 assert.equal(await validation.validateOrganizationLogo({name:'brand.webp',type:'image/webp',size:1024*1024}),'');
 assert.match(await validation.validateOrganizationLogo({name:'brand.svg',type:'image/svg+xml',size:20}),/SVG files are not supported/);
 assert.match(await validation.validateOrganizationLogo({name:'brand.png',type:'image/png',size:1024*1024+1}),/1 MB or smaller/);
 const disguisedSvg=Object.assign(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'],{type:'image/png'}),{name:'brand.png'});
 assert.match(await validation.validateOrganizationLogo(disguisedSvg),/not a valid PNG/);
});

test('registration remains pending and never stores admin passwords',async()=>{
 const registered=await organizations.registerOrganization({
  name:'New Demo Company',email:'company@example.test',industry:'Technology',adminName:'Taylor Reed',
  adminEmail:'taylor@example.test',password:'not-retained-password',confirmPassword:'not-retained-password'
 });
 assert.equal(registered.status,'Pending');
 assert.equal(registered.brandColor,undefined);
 assert.equal(organizations.getOrganizationSession().activeOrganizationId,null);
 assert.equal(storage.get(demo.demoSessionStorageKey).includes('not-retained-password'),false);
});

test('registration survives sign-in and reload, then approval updates the stored organization status',async()=>{
 await organizations.resetDemoData();
 const registered=await organizations.registerOrganization({
  name:'Persistent Registration Company',email:'persistent@example.test',industry:'Technology',
  adminName:'Taylor Reed',adminEmail:'taylor@example.test',
  password:'must-not-persist-this',confirmPassword:'must-not-persist-this'
 });
 const persisted=JSON.parse(storage.get(demo.demoSessionStorageKey));
 assert.equal(persisted.version,2);
 assert.equal(JSON.stringify(persisted).includes('must-not-persist-this'),false);
 assert.equal((await organizations.listOrganizations()).find(item=>item.id===registered.id)?.status,'Pending');

 organizations.clearOrganizationSession();
 const afterReload=await organizations.listOrganizations();
 assert.equal(afterReload.find(item=>item.id===registered.id)?.status,'Pending');

 const approved=await organizations.changeSuperAdminOrganizationStatus(registered.id,'Active');
 assert.equal(approved.status,'Active');
 assert.equal((await organizations.getOrganization(registered.id)).status,'Active');
 assert.equal((await organizations.listSuperAdminOrganizations()).find(item=>item.id===registered.id)?.status,'Active');

 const rejectedRegistration=await organizations.registerOrganization({
  name:'Rejected Registration Company',email:'rejected@example.test'
 });
 const rejected=await organizations.changeSuperAdminOrganizationStatus(
  rejectedRegistration.id,'Rejected','Registration details were incomplete.'
 );
 assert.equal(rejected.status,'Rejected');
 assert.equal((await organizations.getOrganization(rejectedRegistration.id)).status,'Rejected');
 assert.equal((await organizations.listSuperAdminOrganizations()).find(item=>item.id===rejectedRegistration.id)?.status,'Rejected');

 const restored=await organizations.resetDemoData();
 assert.equal(restored.length,4);
 assert.equal(restored.some(item=>item.id===registered.id||item.id===rejectedRegistration.id),false);
 assert.equal((await organizations.listPlatformAuditLog()).length,0);
});

test('status transitions enforce approval and suspension rules',async()=>{
 const pending=await organizations.getOrganization('gritznova');
 await organizations.setOrganizationStatus(pending.id,'Suspended');
 await assert.rejects(organizations.setOrganizationStatus(pending.id,'Rejected'),/Cannot change/);
 await organizations.setOrganizationStatus(pending.id,'Active');
 await assert.rejects(organizations.setOrganizationStatus(pending.id,'Pending'),/Cannot change/);
 await organizations.setOrganizationStatus(pending.id,'Suspended');
 await organizations.setOrganizationStatus(pending.id,'Active');
});
