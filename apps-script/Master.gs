/* Multi-organization registry. The Master spreadsheet is private and contains no tenant business rows. */
const MASTER_SCHEMAS_ = {
 Organizations: ['organizationId','name','industry','size','email','phone','address','country','timezone','status','spreadsheetId','adminEmail','plan','employeeLimit','statusReason','statusChangedBy','statusChangedAt','createdAt'],
 OrgUsers: ['email','organizationId','createdAt'],
 PlatformAdmins: ['id','email','passwordHash','status','createdAt','lastLogin'],
 PlatformAudit: ['id','actor','action','target','details','createdAt'],
 TenantSessions: ['tokenHash','organizationId','expires','createdAt','kind'],
 PlatformSessions: ['tokenHash','email','expires','createdAt','revoked'],
 RegistrationRecords: ['id','email','state','companyName','industry','size','companyEmail','phone','address','country','timezone','adminName','adminDesignation','passwordHash','otpHash','otpSalt','otpExpires','otpAttempts','otpSentAt','resendCount','createdAt','verifiedAt','logoMime','logoBase64','provisioningKey','provisioningState','spreadsheetId','provisioningError','approvalEmailSentAt','organizationFolderId'],
 OrganizationPlans: ['organizationId','expiresAt','updatedAt']
};
const MIGRATION_PREFLIGHT_CACHE_KEY_='MIGRATE_ORG1_PREFLIGHT';

// TEST-only, one-time Sawai Associates branding seed. It writes one settings row in org-1 only.
function seedSawaiLogo(){
 const properties=PropertiesService.getScriptProperties(),raw=properties.getProperty('TEST_RESOURCE_ALLOWLIST');
 require_(raw,'TEST_RESOURCE_ALLOWLIST is required.');
 let allowlist;try{allowlist=JSON.parse(raw);}catch(_){throw Error('TEST resource allowlist is invalid.');}
 const masterId=properties.getProperty('MASTER_SPREADSHEET_ID'),projectId=ScriptApp.getScriptId();
 require_(allowlist&&Object.keys(allowlist).sort().join(',')==='masterSpreadsheetId,organizationSpreadsheetIds,scriptId'&&allowlist.scriptId===projectId&&allowlist.masterSpreadsheetId===masterId,'Current Apps Script project or Master spreadsheet is outside the TEST allowlist.');
 require_(Array.isArray(allowlist.organizationSpreadsheetIds)&&allowlist.organizationSpreadsheetIds.length>0&&new Set(allowlist.organizationSpreadsheetIds).size===allowlist.organizationSpreadsheetIds.length&&allowlist.organizationSpreadsheetIds.every(id=>typeof id==='string'&&id.trim()&&id!==masterId),'TEST organization spreadsheet allowlist is invalid.');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const master=masterSpreadsheet_(),organizationRows=masterRows_('Organizations').filter(row=>String(row.organizationId)==='org-1');
  require_(organizationRows.length===1,'Organization org-1 is missing or duplicated.');
  const organization=organizationRows[0],tenantId=String(organization.spreadsheetId||'').trim();
  require_(tenantId&&tenantId!==master.getId()&&allowlist.organizationSpreadsheetIds.includes(tenantId),'Organization org-1 spreadsheet is outside the TEST allowlist.');
  const book=SpreadsheetApp.openById(tenantId);require_(!book.getId||book.getId()===tenantId,'Opened organization spreadsheet does not match org-1.');
  const sheet=book.getSheetByName('settings');require_(sheet,'Organization settings sheet is missing.');
  const values=sheet.getDataRange().getValues();require_(JSON.stringify(values[0]||[])===JSON.stringify(SCHEMA.settings),'Unexpected organization settings columns.');
  const matches=[];for(let index=1;index<values.length;index++)if(values[index][0]==='organizationBranding')matches.push(index+1);
  require_(matches.length<=1,'Organization branding setting is duplicated.');
  let branding;if(matches.length){try{branding=JSON.parse(String(values[matches[0]-1][1]||'{}'));}catch(_){throw Error('Organization branding setting is invalid.');}}
  else branding={name:String(organization.name||'').trim(),theme:organizationTheme_({},'','system')};
  require_(branding&&typeof branding==='object'&&!Array.isArray(branding)&&typeof branding.name==='string'&&branding.name.trim(),'Organization branding name is missing.');
  const storedTheme=branding.theme&&typeof branding.theme==='object'&&!Array.isArray(branding.theme)?branding.theme:branding,theme=organizationTheme_(storedTheme,storedTheme.updatedAt||matches.length&&values[matches[0]-1][2],storedTheme.updatedBy||matches.length&&values[matches[0]-1][3]||'system');
  require_(theme&&Number(theme.version)===1&&brandingHex_(theme.primaryColor)&&brandingHex_(theme.secondaryColor)&&brandingHex_(theme.accentColor),'Organization branding theme is invalid.');
  let currentLogo=null;try{currentLogo=validateRegistrationLogo_(branding.logo||'');}catch(_){currentLogo=null;}
  if(currentLogo&&currentLogo.mime){console.log('seedSawaiLogo: skipped; org-1 already has a valid logo.');return {organizationId:'org-1',status:'already-present'};}
  const validated=validateRegistrationLogo_(SAWAI_LOGO_DATA_),updated={...branding,logo:'data:'+validated.mime+';base64,'+validated.base64};
  const now=new Date().toISOString();
  if(matches.length){sheet.getRange(matches[0],2).setValue(JSON.stringify(updated));sheet.getRange(matches[0],3,1,2).setValues([[now,'seedSawaiLogo']]);}
  else sheet.getRange(sheet.getLastRow()+1,1,1,SCHEMA.settings.length).setValues([['organizationBranding',JSON.stringify(updated),now,'seedSawaiLogo']]);
  try{CacheService.getScriptCache().remove('org:'+encodeURIComponent('org-1')+':settings:v1');}catch(_){ }
  console.log(matches.length?'seedSawaiLogo: saved Sawai Associates logo to org-1 organizationBranding.':'seedSawaiLogo: created the missing org-1 organizationBranding setting with the registry name and default theme, then saved the logo.');
  return {organizationId:'org-1',status:matches.length?'saved':'created'};
 }finally{lock.releaseLock();}
}

function masterSpreadsheet_() {
 const properties=PropertiesService.getScriptProperties(), configured=properties.getProperty('MASTER_SPREADSHEET_ID');
 require_(typeof configured==='string'&&configured.trim(),'Set MASTER_SPREADSHEET_ID in Script Properties.');
 const id=configured.trim(),legacy=properties.getProperty('SPREADSHEET_ID');
 require_(!legacy||id!==legacy,'MASTER_SPREADSHEET_ID must be different from SPREADSHEET_ID.');
 const book=SpreadsheetApp.openById(id);
 require_(!book.getId||book.getId()===id,'Opened Master spreadsheet ID does not match MASTER_SPREADSHEET_ID.');
 const allowlistRaw=properties.getProperty('TEST_RESOURCE_ALLOWLIST');
 if(allowlistRaw){
  let allowlist;try{allowlist=JSON.parse(allowlistRaw);}catch(_){throw Error('TEST resource allowlist is invalid.');}
  require_(allowlist&&Object.keys(allowlist).sort().join(',')==='masterSpreadsheetId,organizationSpreadsheetIds,scriptId'&&allowlist.masterSpreadsheetId===id,'Master spreadsheet does not match the TEST allowlist.');
  require_(typeof allowlist.scriptId==='string'&&allowlist.scriptId&&Array.isArray(allowlist.organizationSpreadsheetIds)&&allowlist.organizationSpreadsheetIds.every(value=>typeof value==='string'&&value.trim())&&new Set(allowlist.organizationSpreadsheetIds).size===allowlist.organizationSpreadsheetIds.length&&!allowlist.organizationSpreadsheetIds.includes(id),'TEST resource allowlist is incomplete or contains duplicate or overlapping IDs.');
  require_(typeof ScriptApp!=='undefined'&&typeof ScriptApp.getScriptId==='function'&&ScriptApp.getScriptId()===allowlist.scriptId,'This Apps Script project is not on the TEST allowlist.');
 }
 return book;
}

function validateMasterSheet_(sheet,name) {
 const expected=MASTER_SCHEMAS_[name], data=sheet.getDataRange().getValues(), actual=data[0]||[];
 require_(JSON.stringify(actual)===JSON.stringify(expected),'Incompatible headers in Master '+name+'. Expected: '+expected.join(', ')+'.');
}

function setupMaster() {
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try {
  const book=masterSpreadsheet_(),missing=[],createdTabs=[];
   Object.keys(MASTER_SCHEMAS_).forEach(name=>{
    const sheet=book.getSheetByName(name);
    if(!sheet)missing.push(name);else if(sheet.getLastRow()===0){sheet.getRange(1,1,1,MASTER_SCHEMAS_[name].length).setValues([MASTER_SCHEMAS_[name]]);sheet.setFrozenRows(1);createdTabs.push(name+' (headers)');}else{
     const headers=sheet.getDataRange().getValues()[0]||[],expected=MASTER_SCHEMAS_[name],priorRegistration=expected.slice(0,-1);
     if(name==='RegistrationRecords'&&JSON.stringify(headers)===JSON.stringify(priorRegistration))sheet.getRange(1,expected.length,1,1).setValues([[expected.at(-1)]]);
     else validateMasterSheet_(sheet,name);
    }
   });
  missing.forEach(name=>{const sheet=book.insertSheet(name);sheet.appendRow(MASTER_SCHEMAS_[name]);sheet.setFrozenRows(1);createdTabs.push(name);});
  PropertiesService.getScriptProperties().setProperty('MASTER_SPREADSHEET_ID',String(book.getId()));
  console.log('Setup complete. Tabs created: '+(createdTabs.join(', ')||'none (all required tabs already exist).'));
  return {created:createdTabs.length>0,tabs:Object.keys(MASTER_SCHEMAS_),createdTabs};
 } finally {lock.releaseLock();}
}

function masterRows_(name) {
 require_(Object.prototype.hasOwnProperty.call(MASTER_SCHEMAS_,name),'Unknown Master tab.');
 const sheet=masterSpreadsheet_().getSheetByName(name);require_(sheet,"Master spreadsheet is missing required tab '"+name+"'. Run setupMaster() before using the organization registry.");
 validateMasterSheet_(sheet,name);
 return sheet.getDataRange().getValues().slice(1).filter(row=>row[0]).map(row=>Object.fromEntries(MASTER_SCHEMAS_[name].map((key,index)=>[key,row[index]])));
}

function activeOrganizations_() {
 return masterRows_('Organizations').filter(row=>String(row.status).toLowerCase()==='active').map(row=>({id:String(row.organizationId||''),spreadsheetId:String(row.spreadsheetId||'')}));
}

function organizationRegistryRows_(organizationId){
 const id=String(organizationId||'');require_(id&&id.length<=120,'Invalid organization ID.');
 let cache=null;const key='org-registry-v1:'+encodeURIComponent(id);let rows;
 try{cache=CacheService.getScriptCache();const stored=cache.get(key);if(stored){rows=JSON.parse(stored);if(Array.isArray(rows))return rows;}}catch(_){try{cache&&cache.remove(key);}catch(__){ }}
 rows=masterRows_('Organizations');
 try{cache=cache||CacheService.getScriptCache();cache.put(key,JSON.stringify(rows),300);const indexKey='org-registry-v1:index';let ids=[];try{ids=JSON.parse(cache.get(indexKey)||'[]');}catch(_){}if(!Array.isArray(ids))ids=[];if(!ids.includes(id)){ids.push(id);cache.put(indexKey,JSON.stringify(ids),300);}}catch(_){ }
 return rows;
}
function clearOrganizationRegistryCache_(){
 const cache=CacheService.getScriptCache(),indexKey='org-registry-v1:index';let ids=[];try{ids=JSON.parse(cache.get(indexKey)||'[]');}catch(_){}if(Array.isArray(ids))ids.forEach(id=>cache.remove('org-registry-v1:'+encodeURIComponent(String(id))));cache.remove(indexKey);
}

// Owner-run, repeatable additive migration. It appends only the new final header and leaves all row data in place.
function migrateEmployeeDateOfBirthSchema() {
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try {
  const expected=SCHEMA.employees,legacy=expected.slice(0,-1),organizations=masterRows_('Organizations').filter(row=>String(row.spreadsheetId||'')).map(row=>({id:String(row.organizationId||''),spreadsheetId:String(row.spreadsheetId||'')})),results=[]; const configured=PropertiesService.getScriptProperties().getProperty('TEST_RESOURCE_ALLOWLIST');let allowedIds=null;if(configured){try{allowedIds=JSON.parse(configured).organizationSpreadsheetIds;}catch(_){throw Error('TEST resource allowlist is invalid.');}}
  organizations.forEach(organization=>{
   require_(organization.spreadsheetId&&organization.spreadsheetId!==masterSpreadsheet_().getId()&&(!allowedIds||allowedIds.includes(organization.spreadsheetId)),'Organization spreadsheet configuration is invalid or outside the TEST allowlist.');
   const book=SpreadsheetApp.openById(organization.spreadsheetId),sheet=book.getSheetByName('employees');require_(sheet,'Organization employees sheet is missing.');
   const headers=sheet.getDataRange().getValues()[0]||[];
   if(JSON.stringify(headers)===JSON.stringify(expected)){results.push({organizationId:organization.id,status:'already-current'});return;}
   require_(JSON.stringify(headers)===JSON.stringify(legacy),'Unexpected employee columns for organization '+organization.id+'. No data was changed.');
   sheet.getRange(1,expected.length,1,1).setNumberFormat('@').setValue(expected[expected.length-1]);
   if(sheet.getLastRow()>1)sheet.getRange(2,expected.length,sheet.getLastRow()-1,1).setNumberFormat('@');
   results.push({organizationId:organization.id,status:'migrated'});
  });
  return {migrated:results.filter(row=>row.status==='migrated').length,organizations:results};
 } finally {lock.releaseLock();}
}

// TEST owner-run additive migration. Requires an exact TEST-only allowlist and is safe to repeat.
function migrateAttendanceLateMarkSchema(){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const raw=PropertiesService.getScriptProperties().getProperty('TEST_RESOURCE_ALLOWLIST');require_(raw,'TEST_RESOURCE_ALLOWLIST is required.');let allow;try{allow=JSON.parse(raw);}catch(_){throw Error('TEST resource allowlist is invalid.');}
  const masterId=PropertiesService.getScriptProperties().getProperty('MASTER_SPREADSHEET_ID'),projectId=ScriptApp.getScriptId();require_(allow&&allow.scriptId===projectId&&allow.masterSpreadsheetId===masterId&&Array.isArray(allow.organizationSpreadsheetIds)&&allow.organizationSpreadsheetIds.length>0,'Current project or Master spreadsheet is outside the TEST allowlist.');
  const organizations=masterRows_('Organizations').filter(row=>String(row.spreadsheetId||'')),allIds=organizations.map(row=>String(row.spreadsheetId));require_(new Set(allow.organizationSpreadsheetIds).size===allow.organizationSpreadsheetIds.length&&allIds.every(id=>allow.organizationSpreadsheetIds.includes(id))&&allow.organizationSpreadsheetIds.every(id=>allIds.includes(id)),'Organization spreadsheet list does not exactly match the TEST allowlist.');
  const results=[];organizations.forEach(org=>{const id=String(org.spreadsheetId),book=SpreadsheetApp.openById(id),sheet=book.getSheetByName('attendance');require_(sheet,'Attendance sheet missing for organization '+org.organizationId+'.');const values=sheet.getDataRange().getValues(),headers=values[0]||[],expected=SCHEMA.attendance;require_(headers.length<=expected.length&&headers.every((value,index)=>value===expected[index]),'Unexpected attendance columns for organization '+org.organizationId+'.');const alreadyCurrent=headers.length===expected.length;for(let index=headers.length;index<expected.length;index++)sheet.getRange(1,index+1,1,1).setValue(expected[index]);for(let r=1;r<values.length;r++){const row=values[r];if(row[9])continue;const checkIn=row[3];let lateMinutes=0;if(checkIn){const stamp=checkIn instanceof Date?checkIn:new Date(checkIn);if(!isNaN(stamp.getTime())){const clock=Utilities.formatDate(stamp,'Asia/Kolkata','HH:mm'),minute=Number(clock.slice(0,2))*60+Number(clock.slice(3));lateMinutes=Math.max(0,minute-585);}}if(headers.length<7)sheet.getRange(r+1,7).setValue('');sheet.getRange(r+1,8,1,3).setValues([[lateMinutes,'','09:30']]);}results.push({organizationId:String(org.organizationId),status:alreadyCurrent?'already-current':'migrated'});});
  return {migrated:results.filter(row=>row.status==='migrated').length,organizations:results};
 }finally{lock.releaseLock();}
}

// TEST owner-run additive migration for meeting invitees and urgency. Exact allowlist required; safe to repeat.
function migrateMeetingUrgencySchema(){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const raw=PropertiesService.getScriptProperties().getProperty('TEST_RESOURCE_ALLOWLIST');require_(raw,'TEST_RESOURCE_ALLOWLIST is required.');let allow;try{allow=JSON.parse(raw);}catch(_){throw Error('TEST resource allowlist is invalid.');}
  const masterId=PropertiesService.getScriptProperties().getProperty('MASTER_SPREADSHEET_ID'),projectId=ScriptApp.getScriptId();require_(allow&&allow.scriptId===projectId&&allow.masterSpreadsheetId===masterId&&Array.isArray(allow.organizationSpreadsheetIds)&&allow.organizationSpreadsheetIds.length>0,'Current project or Master spreadsheet is outside the TEST allowlist.');
  const organizations=masterRows_('Organizations').filter(row=>String(row.spreadsheetId||'')),allIds=organizations.map(row=>String(row.spreadsheetId));require_(new Set(allow.organizationSpreadsheetIds).size===allow.organizationSpreadsheetIds.length&&allIds.every(id=>allow.organizationSpreadsheetIds.includes(id))&&allow.organizationSpreadsheetIds.every(id=>allIds.includes(id)),'Organization spreadsheet list does not exactly match the TEST allowlist.');
  const expected=SCHEMA.meetings,targets=organizations.map(org=>{const book=SpreadsheetApp.openById(String(org.spreadsheetId)),sheet=book.getSheetByName('meetings');require_(sheet,'Meetings sheet missing for organization '+org.organizationId+'.');const values=sheet.getDataRange().getValues(),headers=values[0]||[];require_(headers.length<=expected.length&&headers.every((value,index)=>value===expected[index]),'Unexpected meetings columns for organization '+org.organizationId+'. No data was changed.');const employeeSheet=book.getSheetByName('employees'),employeeRows=employeeSheet?employeeSheet.getDataRange().getValues():[];return {org,sheet,values,headers,employeeRows};}),results=[];
  targets.forEach(({org,sheet,values,headers,employeeRows})=>{const originalLength=headers.length;for(let index=headers.length;index<expected.length;index++)sheet.getRange(1,index+1,1,1).setValue(expected[index]);if(values.length>1&&originalLength<expected.length){for(let row=1;row<values.length;row++){let departments=[];try{const parsed=JSON.parse(String(values[row][9]||'[]'));departments=Array.isArray(parsed)?parsed.map(String):[];}catch{departments=String(values[row][9]||'').split(',').map(value=>value.trim()).filter(Boolean);}const active=employeeRows.slice(1).filter(person=>person[0]&&person[5]==='Active'&&(!departments.length||departments.includes(String(person[4]||'')))).map(person=>String(person[0]));if(originalLength<17)sheet.getRange(row+1,17,1,1).setValue(JSON.stringify(active));if(originalLength<18)sheet.getRange(row+1,18,1,1).setValue(false);if(originalLength<19)sheet.getRange(row+1,19,1,1).setValue('');}}results.push({organizationId:String(org.organizationId),status:originalLength===expected.length?'already-current':'migrated'});});
  return {migrated:results.filter(row=>row.status==='migrated').length,organizations:results};
 }finally{lock.releaseLock();}
}

function organizationForEmail_(value) {
 const email=email_(value), matches=masterRows_('OrgUsers').filter(row=>String(row.email).trim().toLowerCase()===email);
 require_(matches.length<=1,'Email is assigned to multiple organizations.');
 if(!matches.length)return null;
 return activeOrganizationById_(String(matches[0].organizationId));
}

function ensureOrganizationUser_(value,organizationId) {
 const email=email_(value),rows=masterRows_('OrgUsers'),matches=rows.filter(row=>String(row.email).trim().toLowerCase()===email);
 require_(matches.length<=1,'Email is assigned to multiple organizations.');
 if(matches.length){require_(String(matches[0].organizationId)===organizationId,'Email is already assigned to another organization.');return false;}
 masterSpreadsheet_().getSheetByName('OrgUsers').appendRow([email,organizationId,new Date().toISOString()]);
 return true;
}

function removeOrganizationUser_(value,organizationId) {
 const email=email_(value),sheet=masterSpreadsheet_().getSheetByName('OrgUsers'),values=sheet.getDataRange().getValues(),matches=[];
 for(let index=1;index<values.length;index++)if(String(values[index][0]).trim().toLowerCase()===email)matches.push({index,row:values[index]});
 require_(matches.length<=1,'Email is assigned to multiple organizations.');
 if(!matches.length)return false;
 require_(String(matches[0].row[1])===organizationId,'Email is already assigned to another organization.');
 sheet.deleteRow(matches[0].index+1);
 return true;
}

function activeOrganizationById_(organizationId) {
 const organizations=organizationRegistryRows_(organizationId),matches=organizations.filter(row=>String(row.organizationId)===organizationId);
 require_(matches.length===1,'Organization context is missing or invalid.');
 const organization=matches[0];if(organization.status!=='Active')throw authError_();
 require_(typeof organization.spreadsheetId==='string'&&organization.spreadsheetId.trim(),'Organization spreadsheet is not configured.');
 const spreadsheetId=organization.spreadsheetId.trim(),masterId=PropertiesService.getScriptProperties().getProperty('MASTER_SPREADSHEET_ID');
 require_(spreadsheetId!==masterId&&organizations.filter(row=>String(row.spreadsheetId||'').trim()===spreadsheetId).length===1,'Organization spreadsheet is duplicated or overlaps the Master spreadsheet.');
 const raw=PropertiesService.getScriptProperties().getProperty('TEST_RESOURCE_ALLOWLIST');
 if(raw){let allowlist;try{allowlist=JSON.parse(raw);}catch(_){throw Error('TEST resource allowlist is invalid.');}if(!Array.isArray(allowlist.organizationSpreadsheetIds)||!allowlist.organizationSpreadsheetIds.includes(spreadsheetId))require_(isPlatformProvisionedTestSpreadsheet_(organization,spreadsheetId,allowlist),'Organization spreadsheet is not on the TEST allowlist or platform provisioning registry.');}
 return {id:organizationId,spreadsheetId};
}

function organizationForSession_(token) {
 if(typeof token!=='string'||token.length<40||token.length>200)throw authError_();
 const hash=digest_(token),matches=masterRows_('TenantSessions').filter(row=>row.kind==='session'&&row.tokenHash===hash&&Date.parse(row.expires)>Date.now());
 if(matches.length!==1)throw authError_();
 return activeOrganizationById_(String(matches[0].organizationId));
}

function indexTenantSession_(tokenHash,organizationId,expires,kind) {
 const sheet=masterSpreadsheet_().getSheetByName('TenantSessions');require_(sheet,'Run setupMaster() before creating sessions.');validateMasterSheet_(sheet,'TenantSessions');
 const matches=masterRows_('TenantSessions').filter(row=>row.tokenHash===tokenHash);
 require_(matches.length===0,'Duplicate tenant session token.');
 sheet.appendRow([tokenHash,organizationId,expires,new Date().toISOString(),kind||'session']);
}

function refreshTenantSession_(tokenHash,expires) {
 const sheet=masterSpreadsheet_().getSheetByName('TenantSessions');require_(sheet,'TenantSessions tab is missing.');validateMasterSheet_(sheet,'TenantSessions');
 const rows=sheet.getDataRange().getValues(),indexes=[];for(let i=1;i<rows.length;i++)if(rows[i][0]===tokenHash&&rows[i][4]==='session')indexes.push(i);
 require_(indexes.length===1,'Session lookup is missing or duplicated.');
 sheet.getRange(indexes[0]+1,3,1,1).setValues([[expires]]);
}

function expireTenantSession_(tokenHash) {
 const sheet=masterSpreadsheet_().getSheetByName('TenantSessions');if(!sheet)return;
 validateMasterSheet_(sheet,'TenantSessions');const rows=sheet.getDataRange().getValues();
 for(let i=1;i<rows.length;i++)if(rows[i][0]===tokenHash&&rows[i][4]==='session')sheet.getRange(i+1,3,1,1).setValues([['1970-01-01T00:00:00.000Z']]);
}

function migrationPreflightIdentity_() {
 const properties=PropertiesService.getScriptProperties(),masterId=properties.getProperty('MASTER_SPREADSHEET_ID'),sourceId=properties.getProperty('SPREADSHEET_ID'),allowlist=properties.getProperty('TEST_RESOURCE_ALLOWLIST')||'';
 require_(typeof masterId==='string'&&masterId.trim()&&typeof sourceId==='string'&&sourceId.trim(),'Set MASTER_SPREADSHEET_ID and SPREADSHEET_ID before running the migration.');
 let scriptId='';if(typeof ScriptApp!=='undefined'&&typeof ScriptApp.getScriptId==='function')scriptId=ScriptApp.getScriptId();
 return {masterSpreadsheetId:masterId.trim(),sourceSpreadsheetId:sourceId.trim(),scriptId,allowlist,fingerprint:digest_([masterId.trim(),sourceId.trim(),scriptId,allowlist].join('\n'))};
}

function clearMigrationPreflight_() {
 CacheService.getScriptCache().remove(MIGRATION_PREFLIGHT_CACHE_KEY_);
}

function rememberSuccessfulMigrationDryRun_(report) {
 const cache=CacheService.getScriptCache();
 if(!report||report.blocked){cache.remove(MIGRATION_PREFLIGHT_CACHE_KEY_);return;}
 const identity=migrationPreflightIdentity_();
 cache.put(MIGRATION_PREFLIGHT_CACHE_KEY_,JSON.stringify({...identity,completedAt:Date.now()}),1800);
}

function consumeSuccessfulMigrationDryRun_() {
 const cache=CacheService.getScriptCache(),raw=cache.get(MIGRATION_PREFLIGHT_CACHE_KEY_);
 require_(raw,'Run migrateDryRun() successfully before applying the migration.');
 let previous;try{previous=JSON.parse(raw);}catch(_){throw Error('Migration dry-run preflight is invalid. Run migrateDryRun() again.');}
 const current=migrationPreflightIdentity_(),age=Date.now()-Number(previous.completedAt);
 require_(previous.fingerprint===current.fingerprint&&previous.masterSpreadsheetId===current.masterSpreadsheetId&&previous.sourceSpreadsheetId===current.sourceSpreadsheetId&&Number.isFinite(age)&&age>=0&&age<=30*60*1000,'A successful dry run for these spreadsheet IDs is required within the last 30 minutes.');
 cache.remove(MIGRATION_PREFLIGHT_CACHE_KEY_);
}

function migrateExistingCompanyToOrg1(dryRun) {
 if(dryRun===undefined)dryRun=true;
 require_(dryRun===true||dryRun===false,'Pass true for dry run or false to apply the migration.');
 if(dryRun)clearMigrationPreflight_();else consumeSuccessfulMigrationDryRun_();
 const properties=PropertiesService.getScriptProperties(),spreadsheetId=properties.getProperty('SPREADSHEET_ID');
 require_(typeof spreadsheetId==='string'&&spreadsheetId.trim(),'Set SPREADSHEET_ID before migrating the existing company.');
 const master=masterSpreadsheet_(),orgSheet=master.getSheetByName('Organizations'),usersSheet=master.getSheetByName('OrgUsers');
 require_(orgSheet&&usersSheet,'Run setupMaster() before migrating the existing company.');
 validateMasterSheet_(orgSheet,'Organizations');validateMasterSheet_(usersSheet,'OrgUsers');
 const tenantId=spreadsheetId.trim(),allowlistRaw=properties.getProperty('TEST_RESOURCE_ALLOWLIST');
 if(allowlistRaw){let allowlist;try{allowlist=JSON.parse(allowlistRaw);}catch(_){throw Error('TEST resource allowlist is invalid.');}require_(Array.isArray(allowlist.organizationSpreadsheetIds)&&allowlist.organizationSpreadsheetIds.includes(tenantId),'Tenant spreadsheet is not on the TEST allowlist.');}
 const tenant=SpreadsheetApp.openById(tenantId);require_(!tenant.getId||tenant.getId()===tenantId,'Opened tenant spreadsheet ID does not match SPREADSHEET_ID.');
 const employeeSheet=tenant.getSheetByName('employees');require_(employeeSheet,'Existing company employees tab is missing.');
 const employees=employeeSheet.getDataRange().getValues(),headers=employees[0]||[];
 require_(headers.indexOf('email')>=0,'Existing company employees tab has no email column.');
 const emailIndex=headers.indexOf('email'),emailRows=employees.slice(1).map((row,index)=>({email:String(row[emailIndex]||'').trim().toLowerCase(),source:'employees',row:index+2})).filter(item=>item.email);
 const credentialsSheet=tenant.getSheetByName('credentials');
 if(credentialsSheet){const credentials=credentialsSheet.getDataRange().getValues(),credentialEmailIndex=(credentials[0]||[]).indexOf('email');require_(credentialEmailIndex>=0,'Existing company credentials tab has no email column.');credentials.slice(1).forEach((row,index)=>{const email=String(row[credentialEmailIndex]||'').trim().toLowerCase();if(email)emailRows.push({email,source:'credentials',row:index+2});});}
 const byEmail=new Map();emailRows.forEach(item=>byEmail.set(item.email,(byEmail.get(item.email)||[]).concat(item)));
 const duplicates=Array.from(byEmail.entries()).filter(([,items])=>['employees','credentials'].some(source=>items.filter(item=>item.source===source).length>1)).map(([email,items])=>({email,rows:items}));
 const existingUsers=master.getSheetByName('OrgUsers').getDataRange().getValues().slice(1).filter(row=>row[0]);
 const conflicts=[];byEmail.forEach((rows,email)=>{const matches=existingUsers.filter(row=>String(row[0]).trim().toLowerCase()===email);if(matches.length>1)conflicts.push({email,reason:'Email has multiple Master registry rows.'});matches.filter(row=>String(row[1])!=='org-1').forEach(row=>conflicts.push({email,organizationId:String(row[1])}));});
 byEmail.forEach((_,email)=>{if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))conflicts.push({email,reason:'Invalid email address.'});});
 const organizations=orgSheet.getDataRange().getValues().slice(1).filter(row=>row[0]);
 const existingOrg1=organizations.find(row=>String(row[0])==='org-1');
 if(existingOrg1&&String(existingOrg1[10])!==spreadsheetId.trim())conflicts.push({organizationId:'org-1',reason:'Already registered to a different spreadsheet.'});
 if(existingOrg1&&String(existingOrg1[9])!=='Active')conflicts.push({organizationId:'org-1',reason:'Existing organization #1 is not Active.'});
 const sessionSheet=tenant.getSheetByName('sessions');require_(sessionSheet,'Existing company sessions tab is missing.');
 const sessionData=sessionSheet.getDataRange().getValues(),sessionHeaders=sessionData[0]||[];
 require_(JSON.stringify(sessionHeaders.slice(0,SCHEMA.sessions.length))===JSON.stringify(SCHEMA.sessions),'Existing company sessions tab has incompatible headers.');
 const sessionRows=sessionData.slice(1).filter(row=>row[0]&&row[2]&&!row[4]&&Date.parse(row[3])>Date.now()&&Number.isFinite(Date.parse(row[5]))&&Date.parse(row[5])+SESSION_MAX_AGE_MS>Date.now()).map(row=>({tokenHash:String(row[2]),organizationId:'org-1',expires:row[3],createdAt:new Date().toISOString(),kind:'session'}));
 const tenantSessionSheet=master.getSheetByName('TenantSessions');require_(tenantSessionSheet,'Run setupMaster() before migrating tenant sessions.');validateMasterSheet_(tenantSessionSheet,'TenantSessions');
 const registeredSessions=tenantSessionSheet.getDataRange().getValues().slice(1).filter(row=>row[0]);
 sessionRows.forEach(session=>{if(registeredSessions.filter(row=>row[0]===session.tokenHash).length>1)conflicts.push({tokenHash:session.tokenHash,reason:'Session token has multiple Master registry rows.'});});
 sessionRows.forEach(session=>registeredSessions.filter(row=>row[0]===session.tokenHash&&String(row[1])!=='org-1').forEach(row=>conflicts.push({tokenHash:session.tokenHash,organizationId:String(row[1]),reason:'Session token is already assigned to another organization.'})));
 const blocked=duplicates.length>0||conflicts.length>0;
 const adminEmail=email_(properties.getProperty('ADMIN_EMAIL'));
 const organization={organizationId:'org-1',name:properties.getProperty('ORGANIZATION_NAME')||'Sawai Associates',industry:'',size:'',email:adminEmail,phone:'',address:'',country:'',timezone:'Asia/Kolkata',status:'Active',spreadsheetId:spreadsheetId.trim(),adminEmail,plan:'',employeeLimit:'',statusReason:'',statusChangedBy:'migration',statusChangedAt:new Date().toISOString(),createdAt:new Date().toISOString()};
 const organizationRows=organizations.some(row=>String(row[0])==='org-1')?[]:[organization];
 const userRows=Array.from(byEmail.keys()).filter(email=>!existingUsers.some(row=>String(row[0]).trim().toLowerCase()===email)).map(email=>({email,organizationId:'org-1',createdAt:new Date().toISOString()}));
 const tenantSessionRows=sessionRows.filter(session=>!registeredSessions.some(row=>row[0]===session.tokenHash));
 const report={dryRun,blocked:blocked||conflicts.length>0,duplicates,conflicts,organizationRows:blocked||conflicts.length?[]:organizationRows,userRows:blocked||conflicts.length?[]:userRows,tenantSessionRows:blocked||conflicts.length?[]:tenantSessionRows,writeCount:blocked||conflicts.length?0:organizationRows.length+userRows.length+tenantSessionRows.length,masterSpreadsheetId:properties.getProperty('MASTER_SPREADSHEET_ID'),sourceSpreadsheetId:spreadsheetId.trim(),tenantRowsMoved:0,tenantRowsModified:0};
 if(dryRun){rememberSuccessfulMigrationDryRun_(report);return report;}
 require_(!report.blocked,'Migration blocked by duplicate or conflicting emails or sessions. Review the dry-run report.');
 if(organizationRows.length)orgSheet.appendRow(MASTER_SCHEMAS_.Organizations.map(key=>cell_(organizationRows[0][key]??'')));
 userRows.forEach(row=>usersSheet.appendRow(MASTER_SCHEMAS_.OrgUsers.map(key=>cell_(row[key]??''))));
 tenantSessionRows.forEach(row=>master.getSheetByName('TenantSessions').appendRow(MASTER_SCHEMAS_.TenantSessions.map(key=>cell_(row[key]??''))));
 return report;
}

// Apps Script editor entry points: these wrappers can be selected without supplying arguments.
function migrateDryRun() {
 const report=migrateExistingCompanyToOrg1(true);
 // Keep execution logs useful while excluding resource IDs and email addresses.
 console.log('Migration dry-run report: '+JSON.stringify({
  dryRun:report.dryRun,
  blocked:report.blocked,
  tenantRowsMoved:report.tenantRowsMoved,
  tenantRowsModified:report.tenantRowsModified,
  writeCount:report.writeCount,
  organizationRowsToWrite:report.organizationRows.length,
  orgUsersToWrite:report.userRows.length,
  tenantSessionsToWrite:report.tenantSessionRows.length,
  duplicateCount:report.duplicates.length,
  conflictCount:report.conflicts.length
 }));
 return report;
}
function migrateApply() { return migrateExistingCompanyToOrg1(false); }
function provisionPlatformAdminRun() { return provisionPlatformAdmin(); }

function provisionPlatformAdmin() {
 const lock=LockService.getScriptLock();let locked=false,properties=null,password='';
 try {
  lock.waitLock(30000);locked=true;
  properties=PropertiesService.getScriptProperties();const email=email_(properties.getProperty('PLATFORM_ADMIN_EMAIL'));
  password=properties.getProperty('PLATFORM_ADMIN_INITIAL_PASSWORD');password_(password);
  const sheet=masterSpreadsheet_().getSheetByName('PlatformAdmins');require_(sheet,'Run setupMaster() before provisioning a Platform Admin.');validateMasterSheet_(sheet,'PlatformAdmins');
  require_(!masterRows_('PlatformAdmins').some(row=>String(row.email).toLowerCase()===email),'Platform Admin already exists.');
  const row={id:Utilities.getUuid(),email,passwordHash:hashPassword_(password),status:'Active',createdAt:new Date().toISOString(),lastLogin:''};
  sheet.appendRow(MASTER_SCHEMAS_.PlatformAdmins.map(key=>cell_(row[key]??'')));
  return {created:true,email};
 } finally {
  password='';
  try {if(!properties)properties=PropertiesService.getScriptProperties();properties.deleteProperty('PLATFORM_ADMIN_INITIAL_PASSWORD');}
  finally {if(locked)lock.releaseLock();}
 }
}
