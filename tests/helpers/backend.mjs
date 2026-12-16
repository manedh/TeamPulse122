import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const source=fs.readFileSync('apps-script/Code.gs','utf8');
const auth=fs.readFileSync('apps-script/Auth.gs','utf8');
const master=fs.readFileSync('apps-script/Master.gs','utf8');
const platform=fs.readFileSync('apps-script/Platform.gs','utf8');
const bcryptSource=fs.readFileSync('apps-script/Bcrypt.gs','utf8');
export const password='My long password 2026!';
const passwordHash=bcrypt.hashSync(password,12);

export function backend(email='admin@company.test',options={}){
 const seedExisting=options.seedExisting!==false;
 const schemaCtx=vm.createContext({});vm.runInContext(source+'\n'+master+'\n'+platform,schemaCtx);
 const schemas=vm.runInContext('SCHEMA',schemaCtx),masterSchemas=vm.runInContext('MASTER_SCHEMAS_',schemaCtx);
 const tenantSheets={};
 const makeTenant=()=>Object.fromEntries(Object.entries(schemas).map(([key,headers])=>[key,[[...headers]]]));
 const sheets=makeTenant();tenantSheets.sheet=sheets;
 const add=(collection,row,destination=sheets)=>destination[collection].push(schemas[collection].map(key=>row[key]??''));
 if(seedExisting){
  for(const [id,role]of [['a','Admin'],['h','HR'],['l','Team Leader'],['e','Employee'],['x','Employee']]){
   const userEmail=(id==='a'?'admin':id)+'@company.test';add('employees',{id,name:id,email:userEmail,role,status:'Active'});add('credentials',{id:'c-'+id,employeeId:id,email:userEmail,passwordHash,failedAttempts:0});
  }
  add('projects',{id:'p',name:'Owned',owner:'l'});add('projects',{id:'q',name:'Other',owner:'a'});
  add('tasks',{id:'t',title:'Task',projectId:'p',assignee:'e',status:'To do'});add('tasks',{id:'v',title:'Private',projectId:'q',assignee:'x',status:'To do'});
  add('leaves',{id:'lv',employeeId:'e',start:'2026-10-20',end:'2026-10-21',status:'Pending'});
 }
 const employee=sheets.employees.slice(1).find(row=>row[2]===email),token=employee?'test-token-'+crypto.randomBytes(24).toString('hex'):'';
 const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
 if(employee)add('sessions',{id:'session',employeeId:employee[0],tokenHash:digest(token),expires:'2099-01-01T00:00:00.000Z',revoked:'',created:new Date().toISOString()});

 const masterSheets=Object.fromEntries(Object.entries(masterSchemas).map(([key,headers])=>[key,[[...headers]]]));
 if(seedExisting){
  masterSheets.Organizations.push(['org-1','Sawai Associates','','','admin@company.test','','','','Asia/Kolkata','Active','sheet','admin@company.test','','','','','',new Date().toISOString()]);
  for(const row of sheets.employees.slice(1))if(row[2])masterSheets.OrgUsers.push([row[2].toLowerCase(),'org-1',new Date().toISOString()]);
 }
 if(employee)masterSheets.TenantSessions.push([digest(token),'org-1','2099-01-01T00:00:00.000Z',new Date().toISOString(),'session']);
 const reads={},openIds=[],formatCalls=[],scriptCacheValues=new Map(),consoleErrors=[],consoleLogs=[],emails=[],driveFiles=new Map(),driveFolders=new Map();let scriptLocked=false,spreadsheetSequence=0,folderSequence=0;
 const scriptCache={put:(key,value,seconds)=>scriptCacheValues.set(key,{value,expires:Date.now()+seconds*1000}),get:key=>{const item=scriptCacheValues.get(key);if(!item||item.expires<=Date.now()){scriptCacheValues.delete(key);return null;}return item.value;},remove:key=>scriptCacheValues.delete(key)};
 const sheetFor=(collection,destination)=>destination[collection]?({
  getDataRange:()=>({getValues:()=>{reads[collection]=(reads[collection]||0)+1;return destination[collection].map(row=>[...row]);}}),
  appendRow:row=>destination[collection].push([...row]),
  deleteRow:row=>destination[collection].splice(row-1,1),
  getLastRow:()=>destination[collection].length,
  setFrozenRows(){},
  getRange:(row,col,count,width)=>({
   setNumberFormat:pattern=>formatCalls.push({collection,row,col,count,width,pattern}),
   getValues:()=>destination[collection].slice(row-1,row-1+count).map(item=>item.slice(col-1,col-1+width)),
   setValues:values=>values.forEach((item,index)=>{const targetRow=row-1+index;while(destination[collection].length<=targetRow)destination[collection].push([]);for(let offset=0;offset<width;offset++)destination[collection][targetRow][col-1+offset]=item[offset];}),setValue:value=>{while(destination[collection].length<row)destination[collection].push([]);destination[collection][row-1][col-1]=value;}
  })
 }):null;
 const bookFor=(id,destination)=>({getId:()=>id,getSheetByName:key=>sheetFor(key,destination),insertSheet:key=>{destination[key]=[];return sheetFor(key,destination);}});
 driveFolders.set('root',{name:'My Drive',files:new Set()});
 const properties={SPREADSHEET_ID:'sheet',MASTER_SPREADSHEET_ID:'master',ADMIN_EMAIL:'admin@company.test'};
 const ctx=vm.createContext({
  console:{error:(...values)=>consoleErrors.push(values.map(String).join(' ')),log:(...values)=>consoleLogs.push(values.map(String).join(' '))},
  PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties[key]??null,setProperty:(key,value)=>properties[key]=value,deleteProperty:key=>delete properties[key]})},
  SpreadsheetApp:{openById:id=>{openIds.push(id);if(id==='master')return bookFor(id,masterSheets);if(tenantSheets[id])return bookFor(id,tenantSheets[id]);throw Error('Unknown spreadsheet ID.');},create:name=>{const id='new-sheet-'+(++spreadsheetSequence);tenantSheets[id]={Sheet1:[['Sheet1']]};driveFiles.set(id,{name,description:'',mime:'application/vnd.google-apps.spreadsheet',parents:new Set(['root'])});driveFolders.get('root').files.add(id);return bookFor(id,tenantSheets[id]);}},
  Drive:{Files:{get:(id)=>{const folder=driveFolders.get(id);if(folder)return {id,name:folder.name,mimeType:'application/vnd.google-apps.folder',parents:['root']};const file=driveFiles.get(id);if(!file)throw Error('Unknown Drive ID.');return {id,name:file.name,mimeType:file.mime,parents:[...file.parents],description:file.description||'',appProperties:file.appProperties||{}};},list:({q})=>{const key=q.match(/value='([^']+)'/)?.[1]||'';return {files:[...driveFiles.entries(),...driveFolders.entries()].filter(([,file])=>Object.values(file.appProperties||{}).includes(key)).map(([id,file])=>({id,name:file.name,mimeType:file.mime||'application/vnd.google-apps.folder',appProperties:file.appProperties||{}}))};},create:(resource,_mediaData,options={})=>{if(resource.mimeType==='application/vnd.google-apps.folder'){const id='folder-'+(++folderSequence);driveFolders.set(id,{name:resource.name,files:new Set(),appProperties:resource.appProperties||{}});return {id,name:resource.name,mimeType:resource.mimeType,parents:['root'],appProperties:resource.appProperties||{}};}const id='new-sheet-'+(++spreadsheetSequence);driveFiles.set(id,{name:resource.name,description:resource.description||'',mime:resource.mimeType,parents:new Set(['root']),appProperties:resource.appProperties||{}});tenantSheets[id]={Sheet1:[['Sheet1']]};return {id,name:resource.name,mimeType:resource.mimeType,parents:['root'],description:resource.description||'',appProperties:resource.appProperties||{}};},update:(resource,id,_mediaData,options={})=>{const file=driveFiles.get(id);if(!file)throw Error('Unknown Drive file ID.');if(resource.name!==undefined)file.name=resource.name;if(resource.description!==undefined)file.description=resource.description;if(options.addParents){for(const parent of options.addParents.split(','))file.parents.add(parent);}if(options.removeParents){for(const parent of options.removeParents.split(','))file.parents.delete(parent);}return {id,name:file.name,mimeType:file.mime,parents:[...file.parents],description:file.description||'',appProperties:file.appProperties||{}};},delete:id=>{if(driveFiles.has(id)){driveFiles.delete(id);delete tenantSheets[id];return;}if(driveFolders.has(id)){driveFolders.delete(id);return;}throw Error('Unknown Drive ID.');}}},
  MailApp:{sendEmail:message=>emails.push(message),getRemainingDailyQuota:()=>1000},
  ScriptApp:{getScriptId:()=> 'test-script'},
  CacheService:{getScriptCache:()=>scriptCache},
  Utilities:{getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_algorithm,value)=>Array.from(crypto.createHash('sha256').update(value).digest()).map(byte=>byte>127?byte-256:byte),formatDate:(_date,zone,pattern)=>{try{new Intl.DateTimeFormat('en',{timeZone:zone}).format(new Date());}catch{throw Error('Invalid timezone.');}return pattern==='yyyy-MM-dd'?'2026-10-14':pattern==='HH:mm'?'09:30':'2026';},newBlob:value=>({getBytes:()=>Array.from(Buffer.from(String(value),'utf8'))}),base64Decode:value=>Array.from(Buffer.from(value,'base64'))},
  LockService:{getScriptLock:()=>{let acquired=false;return {waitLock(){if(scriptLocked)throw Error('Script lock busy.');scriptLocked=true;acquired=true;},hasLock:()=>acquired,releaseLock(){if(acquired)scriptLocked=false;acquired=false;}};}}
 });
 vm.runInContext(bcryptSource,ctx);vm.runInContext(master,ctx);vm.runInContext(platform,ctx);vm.runInContext(auth,ctx);vm.runInContext(source,ctx);
 const addOrganization=(id,spreadsheetId,organizationName=id)=>{
  tenantSheets[spreadsheetId]=makeTenant();
  masterSheets.Organizations.push([id,organizationName,'','','','','','','Asia/Kolkata','Active',spreadsheetId,'','','','','','',new Date().toISOString()]);
  return tenantSheets[spreadsheetId];
 };
 return {call:(action,payload={},customToken=token)=>ctx.api({action,payload,token:customToken}),callPlatform:(action,payload={},platformToken='')=>ctx.api({action,payload,platformToken}),sheets,masterSheets,tenantSheets,schemas,masterSchemas,properties,ctx,token,reads,openIds,formatCalls,scriptCacheValues,consoleErrors,consoleLogs,emails,driveFiles,driveFolders,opens:()=>openIds.filter(id=>id!=='master').length,addOrganization,addOrgUser:(userEmail,organizationId)=>masterSheets.OrgUsers.push([userEmail.toLowerCase(),organizationId,new Date().toISOString()]),digest};
}
