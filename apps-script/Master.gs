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
  const book=masterSpreadsheet_(),missing=[];
   Object.keys(MASTER_SCHEMAS_).forEach(name=>{
    const sheet=book.getSheetByName(name);
    if(!sheet)missing.push(name);else{
     const headers=sheet.getDataRange().getValues()[0]||[],expected=MASTER_SCHEMAS_[name],priorRegistration=expected.slice(0,-1);
     if(name==='RegistrationRecords'&&JSON.stringify(headers)===JSON.stringify(priorRegistration))sheet.getRange(1,expected.length,1,1).setValues([[expected.at(-1)]]);
     else validateMasterSheet_(sheet,name);
    }
   });
  missing.forEach(name=>{const sheet=book.insertSheet(name);sheet.appendRow(MASTER_SCHEMAS_[name]);sheet.setFrozenRows(1);});
  return {created:true,tabs:Object.keys(MASTER_SCHEMAS_)};
 } finally {lock.releaseLock();}
}

function masterRows_(name) {
 require_(Object.prototype.hasOwnProperty.call(MASTER_SCHEMAS_,name),'Unknown Master tab.');
 const sheet=masterSpreadsheet_().getSheetByName(name);require_(sheet,'Run setupMaster() before using the organization registry.');
 validateMasterSheet_(sheet,name);
 return sheet.getDataRange().getValues().slice(1).filter(row=>row[0]).map(row=>Object.fromEntries(MASTER_SCHEMAS_[name].map((key,index)=>[key,row[index]])));
}

function activeOrganizations_() {
 return masterRows_('Organizations').filter(row=>String(row.status).toLowerCase()==='active').map(row=>({id:String(row.organizationId||''),spreadsheetId:String(row.spreadsheetId||'')}));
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
 if(matches.length){require_(String(matches[0].organizationId)===organizationId,'Email is already assigned to another organization.');return;}
 masterSpreadsheet_().getSheetByName('OrgUsers').appendRow([email,organizationId,new Date().toISOString()]);
}

function activeOrganizationById_(organizationId) {
 const organizations=masterRows_('Organizations'),matches=organizations.filter(row=>String(row.organizationId)===organizationId);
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
