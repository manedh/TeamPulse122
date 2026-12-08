import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const source=fs.readFileSync('apps-script/Code.gs','utf8');
const auth=fs.readFileSync('apps-script/Auth.gs','utf8');
const master=fs.readFileSync('apps-script/Master.gs','utf8');
const bcryptSource=fs.readFileSync('apps-script/Bcrypt.gs','utf8');
export const password='My long password 2026!';
const passwordHash=bcrypt.hashSync(password,12);

export function backend(email='admin@company.test'){
 const schemaCtx=vm.createContext({});vm.runInContext(source+'\n'+master,schemaCtx);
 const schemas=vm.runInContext('SCHEMA',schemaCtx),masterSchemas=vm.runInContext('MASTER_SCHEMAS_',schemaCtx);
 const tenantSheets={};
 const makeTenant=()=>Object.fromEntries(Object.entries(schemas).map(([key,headers])=>[key,[[...headers]]]));
 const sheets=makeTenant();tenantSheets.sheet=sheets;
 const add=(collection,row,destination=sheets)=>destination[collection].push(schemas[collection].map(key=>row[key]??''));
 for(const [id,role]of [['a','Admin'],['h','HR'],['l','Team Leader'],['e','Employee'],['x','Employee']]){
  const userEmail=(id==='a'?'admin':id)+'@company.test';add('employees',{id,name:id,email:userEmail,role,status:'Active'});add('credentials',{id:'c-'+id,employeeId:id,email:userEmail,passwordHash,failedAttempts:0});
 }
 add('projects',{id:'p',name:'Owned',owner:'l'});add('projects',{id:'q',name:'Other',owner:'a'});
 add('tasks',{id:'t',title:'Task',projectId:'p',assignee:'e',status:'To do'});add('tasks',{id:'v',title:'Private',projectId:'q',assignee:'x',status:'To do'});
 add('leaves',{id:'lv',employeeId:'e',start:'2026-10-20',end:'2026-10-21',status:'Pending'});
 const employee=sheets.employees.slice(1).find(row=>row[2]===email),token=employee?'test-token-'+crypto.randomBytes(24).toString('hex'):'';
 const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
 if(employee)add('sessions',{id:'session',employeeId:employee[0],tokenHash:digest(token),expires:'2099-01-01T00:00:00.000Z',revoked:'',created:new Date().toISOString()});

 const masterSheets=Object.fromEntries(Object.entries(masterSchemas).map(([key,headers])=>[key,[[...headers]]]));
 masterSheets.Organizations.push(['org-1','Sawai Associates','','','admin@company.test','','','','Asia/Kolkata','Active','sheet','admin@company.test','','','','','',new Date().toISOString()]);
 for(const row of sheets.employees.slice(1))if(row[2])masterSheets.OrgUsers.push([row[2].toLowerCase(),'org-1',new Date().toISOString()]);
 if(employee)masterSheets.TenantSessions.push([digest(token),'org-1','2099-01-01T00:00:00.000Z',new Date().toISOString(),'session']);
 const reads={},openIds=[],scriptCacheValues=new Map(),consoleErrors=[];let scriptLocked=false;
 const scriptCache={put:(key,value,seconds)=>scriptCacheValues.set(key,{value,expires:Date.now()+seconds*1000}),get:key=>{const item=scriptCacheValues.get(key);if(!item||item.expires<=Date.now()){scriptCacheValues.delete(key);return null;}return item.value;},remove:key=>scriptCacheValues.delete(key)};
 const sheetFor=(collection,destination)=>destination[collection]?({
  getDataRange:()=>({getValues:()=>{reads[collection]=(reads[collection]||0)+1;return destination[collection].map(row=>[...row]);}}),
  appendRow:row=>destination[collection].push([...row]),
  deleteRow:row=>destination[collection].splice(row-1,1),
  getLastRow:()=>destination[collection].length,
  setFrozenRows(){},
  getRange:(row,col,count,width)=>({
   getValues:()=>destination[collection].slice(row-1,row-1+count).map(item=>item.slice(col-1,col-1+width)),
   setValues:values=>values.forEach((item,index)=>{for(let offset=0;offset<width;offset++)destination[collection][row-1+index][col-1+offset]=item[offset];})
  })
 }):null;
 const bookFor=(id,destination)=>({getId:()=>id,getSheetByName:key=>sheetFor(key,destination),insertSheet:key=>{destination[key]=[];return sheetFor(key,destination);}});
 const properties={SPREADSHEET_ID:'sheet',MASTER_SPREADSHEET_ID:'master',ADMIN_EMAIL:'admin@company.test'};
 const ctx=vm.createContext({
  console:{error:(...values)=>consoleErrors.push(values.map(String).join(' '))},
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties[key]??null,setProperty:(key,value)=>properties[key]=value,deleteProperty:key=>delete properties[key]})},
  SpreadsheetApp:{openById:id=>{openIds.push(id);if(id==='master')return bookFor(id,masterSheets);if(tenantSheets[id])return bookFor(id,tenantSheets[id]);throw Error('Unknown spreadsheet ID.');}},
  ScriptApp:{getScriptId:()=> 'test-script'},
  CacheService:{getScriptCache:()=>scriptCache},
  Utilities:{getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_algorithm,value)=>Array.from(crypto.createHash('sha256').update(value).digest()).map(byte=>byte>127?byte-256:byte),formatDate:()=> '2026-10-14'},
  LockService:{getScriptLock:()=>{let acquired=false;return {waitLock(){if(scriptLocked)throw Error('Script lock busy.');scriptLocked=true;acquired=true;},hasLock:()=>acquired,releaseLock(){if(acquired)scriptLocked=false;acquired=false;}};}}
 });
 vm.runInContext(bcryptSource,ctx);vm.runInContext(master,ctx);vm.runInContext(auth,ctx);vm.runInContext(source,ctx);
 const addOrganization=(id,spreadsheetId,organizationName=id)=>{
  tenantSheets[spreadsheetId]=makeTenant();
  masterSheets.Organizations.push([id,organizationName,'','','','','','','Asia/Kolkata','Active',spreadsheetId,'','','','','','',new Date().toISOString()]);
  return tenantSheets[spreadsheetId];
 };
 return {call:(action,payload={},customToken=token)=>ctx.api({action,payload,token:customToken}),sheets,masterSheets,tenantSheets,properties,ctx,token,reads,openIds,scriptCacheValues,consoleErrors,opens:()=>openIds.filter(id=>id!=='master').length,addOrganization,addOrgUser:(userEmail,organizationId)=>masterSheets.OrgUsers.push([userEmail.toLowerCase(),organizationId,new Date().toISOString()]),digest};
}
