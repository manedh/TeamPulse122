/* Private server helpers: trailing underscores prevent direct google.script.run calls. */
function authError_(){const e=new Error('Your session has expired. Please log in again.');e.code='UNAUTHENTICATED';return e;}
function email_(value){require_(typeof value==='string'&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()),'Enter a valid email address.');return value.trim().toLowerCase();}
function password_(value){require_(typeof value==='string'&&value.length>=12&&!bcrypt.truncates(value),'Password must contain at least 12 characters and at most 72 UTF-8 bytes.');}
function digest_(value){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value,Utilities.Charset.UTF_8).map(b=>(b&255).toString(16).padStart(2,'0')).join('');}
function hashPassword_(password){password_(password);const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,Utilities.getUuid()+Utilities.getUuid(),Utilities.Charset.UTF_8).slice(0,16).map(b=>b&255);return bcrypt.hashSync(password,'$2b$12$'+bcrypt.encodeBase64(bytes,16));}
function publicUser_(u,viewer=u){return Object.fromEntries(SCHEMA.employees.filter(k=>k!=='dateOfBirth'||['Admin','HR'].includes(viewer&&viewer.role)||viewer&&viewer.id===u.id).map(k=>[k,u[k]||'']));}
function limitAuth_(action,emailValue){const email=email_(emailValue),cache=CacheService.getScriptCache();const key='AUTH_RATE_'+action+'_'+digest_(email);let r;try{r=JSON.parse(cache.get(key)||'null');}catch{}const now=Date.now();if(!r||!Number.isFinite(r.start)||!Number.isFinite(r.count)||now-r.start>=900000)r={start:now,count:0};const maximum=action==='register'?20:action==='login'?150:action==='checkAccount'?30:action==='platformLogin'?30:10;require_(r.count<maximum,'Too many requests. Please try again later.');r.count++;cache.put(key,JSON.stringify(r),900);}
function audit_(actor,action,target){append_('audit',{id:Utilities.getUuid(),actor,action,target,created:new Date().toISOString()});}
function authentication_(action,p){
 const email=email_(p.email);limitAuth_(action,email);if(action==='register')password_(p.password);else require_(typeof p.password==='string'&&p.password.length>0&&!bcrypt.truncates(p.password),'Enter your password.');
 const credentialLookupStarted=Date.now(),existing=rows_('employees').find(e=>e.email.toLowerCase()===email);let credential=rows_('credentials').find(c=>c.email===email);if(action==='login')timingMetric_('login.credentialLookup',credentialLookupStarted);
 if(action==='register'){
 require_(!credential,'This account already exists. Use Log in.');
 require_(!existing||!['Admin','HR','Team Leader'].includes(existing.role),'This account is managed by your administrator.');
 ['name','department','designation'].forEach(k=>require_(typeof p[k]==='string'&&p[k].trim().length>=2&&p[k].length<=150,'Enter your '+k+'.'));
 const now=new Date().toISOString();const u=existing||{id:Utilities.getUuid(),email,created:now};
 u.name=p.name.trim();u.department=p.department.trim();u.designation=p.designation.trim();u.role='Employee';u.status='Pending';
 const passwordHash=hashPassword_(p.password);
 if(existing)update_('employees',u);else append_('employees',u);
 append_('credentials',{id:Utilities.getUuid(),employeeId:u.id,email,passwordHash,failedAttempts:0,lockedUntil:'',created:now,lastLogin:''});ensureOrganizationUser_(email,requestOrganization_.id);audit_(u.id,'register',u.id);
 return {pending:true,message:'Your account has been created. Admin/HR can now see your profile in Employees. Once approved, log in with your email and password.'};
 }
 // A fixed dummy bcrypt comparison keeps unknown accounts on the same expensive path.
 require_(!credential||!credential.lockedUntil||Date.parse(credential.lockedUntil)<=Date.now(),'Too many failed attempts. Try again after 15 minutes.');
 const bcryptStarted=Date.now(),valid=bcrypt.compareSync(p.password,credential?credential.passwordHash:'$2b$12$LQv3c1yqBWVHxkd0LHAkCOYHVEfFQRH7V6M4K8E9Q0fR4/46.dJLS');timingMetric_('login.bcryptCheck',bcryptStarted);
 if(!credential||!valid){
  if(credential){const attemptLock=LockService.getScriptLock();attemptLock.waitLock(30000);try{invalidateRows_('credentials');const current=rows_('credentials').find(row=>row.id===credential.id);if(current&&current.passwordHash===credential.passwordHash){current.failedAttempts=Number(current.failedAttempts||0)+1;if(current.failedAttempts>=5){current.lockedUntil=new Date(Date.now()+900000).toISOString();current.failedAttempts=0;}update_('credentials',current);}}finally{attemptLock.releaseLock();}}
  throw Error('Email or password is incorrect.');
 }
 const sessionStarted=Date.now(),loginLock=LockService.getScriptLock();loginLock.waitLock(30000);
 try{
  invalidateRows_('credentials');invalidateRows_('employees');
  const currentCredential=rows_('credentials').find(row=>row.id===credential.id),u=currentCredential&&rows_('employees').find(employee=>employee.id===currentCredential.employeeId);
  require_(currentCredential&&currentCredential.passwordHash===credential.passwordHash,'Email or password is incorrect.');
  require_(!currentCredential.lockedUntil||Date.parse(currentCredential.lockedUntil)<=Date.now(),'Too many failed attempts. Try again after 15 minutes.');
  require_(u,'Account unavailable. Contact your administrator.');require_(u.status==='Active',u.status==='Pending'?'Your account is awaiting Admin/HR approval.':'Your account is inactive. Contact your administrator.');
  currentCredential.failedAttempts=0;currentCredential.lockedUntil='';currentCredential.lastLogin=new Date().toISOString();update_('credentials',currentCredential);
  const token=Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,''),created=new Date().toISOString(),tokenHash=digest_(token),expires=new Date(Date.now()+SESSION_IDLE_TIMEOUT_MS).toISOString();
  append_('sessions',{id:Utilities.getUuid(),employeeId:u.id,tokenHash,expires,revoked:'',created});indexTenantSession_(tokenHash,requestOrganization_.id,expires,'session');
  timingMetric_('login.sessionCreation',sessionStarted);return {token,user:publicUser_(u,u)};
 }finally{loginLock.releaseLock();}
}
function revokeSessions_(employeeId){rows_('sessions').filter(s=>s.employeeId===employeeId&&!s.revoked).forEach(s=>{s.revoked=new Date().toISOString();update_('sessions',s);});}
function changePassword_(u,p){password_(p.newPassword);require_(typeof p.currentPassword==='string'&&!bcrypt.truncates(p.currentPassword),'Current password is invalid.');const c=rows_('credentials').find(c=>c.employeeId===u.id);require_(c&&bcrypt.compareSync(p.currentPassword,c.passwordHash),'Current password is incorrect.');c.passwordHash=hashPassword_(p.newPassword);c.failedAttempts=0;c.lockedUntil='';update_('credentials',c);revokeSessions_(u.id);audit_(u.id,'changePassword',u.id);}

// Coordinates are supplied by the device. Legacy clients may record an unavailable status.
function validLocation_(l){return !!l&&l.status==='captured'&&typeof l.latitude==='number'&&isFinite(l.latitude)&&Math.abs(l.latitude)<=90&&typeof l.longitude==='number'&&isFinite(l.longitude)&&Math.abs(l.longitude)<=180&&typeof l.accuracy==='number'&&isFinite(l.accuracy)&&l.accuracy>=0;}
function accessEvent_(u,action,location,attendanceId){
 const book=spreadsheet_();if(!book.getSheetByName('accessEvents')){const sheet=book.insertSheet('accessEvents');sheet.appendRow(SCHEMA.accessEvents);sheet.setFrozenRows(1);}
 const l=location||{};const valid=validLocation_(l);
 const status=valid?'captured':['denied','blocked','timeout','unavailable','unsupported','insecure'].includes(l.status)?l.status:'unavailable';
 const event={id:attendanceId?attendanceId+':'+action:Utilities.getUuid(),employeeId:u.id,action,status,latitude:valid?l.latitude:'',longitude:valid?l.longitude:'',accuracy:valid?l.accuracy:'',created:new Date().toISOString()};append_('accessEvents',event);return event;
}
function setInitialPassword_(u,p){
 require_(['Admin','HR'].includes(u.role),'Permission denied.');const e=rows_('employees').find(e=>e.id===p.employeeId);require_(e,'Employee not found.');
 require_(u.role==='Admin'||!['Admin','HR'].includes(e.role),'Only Admin can manage privileged accounts.');require_(!rows_('credentials').some(c=>c.employeeId===e.id),'This account already has a password.');password_(p.password);
 append_('credentials',{id:Utilities.getUuid(),employeeId:e.id,email:e.email.toLowerCase(),passwordHash:hashPassword_(p.password),failedAttempts:0,lockedUntil:'',created:new Date().toISOString(),lastLogin:''});audit_(u.id,'setInitialPassword',e.id);
}

const invitationInvalidMessage_='This invitation link is invalid or expired. Request a new invitation.';
const invitationDaysValid_=7;
const INVITATION_FAILURE_MESSAGES_={INVITATION_QUOTA:'The daily email sending limit has been reached. Try again after it resets.',INVITATION_MAIL_PERMISSION:'TeamPulse is not authorized to send invitation email. Contact your administrator.',INVITATION_RECIPIENT_INVALID:'The invitation email address could not be accepted. Check the address and try again.',INVITATION_EMAIL_FAILED:'The invitation was saved, but the email could not be sent. You can resend it later.',INVITATION_URL_UNAVAILABLE:'Invitation links are unavailable. Contact your administrator.',INVITATION_STORAGE_FAILED:'The invitation could not be saved or updated. Please retry.',INVITATION_RATE_LIMITED:'Too many invitation requests. Please wait before trying again.',INVITATION_NOT_ALLOWED:'Your account is not allowed to perform this invitation action.',INVITATION_ALREADY_PENDING:'An invitation is already pending for this employee.',INVITATION_ACCOUNT_EXISTS:'This email address cannot be invited.',INVITATION_REQUEST_INVALID:'The invitation request is invalid. Check the details and try again.',INVITATION_PASSWORD_INVALID:'The password does not meet the requirements or the passwords do not match.',INVITATION_BUSY:'The invitation service is busy. Please retry shortly.',INVALID_INVITATION:invitationInvalidMessage_,UNAUTHENTICATED:'Your session has expired. Please log in again.',INVITATION_ACTION_FAILED:'The invitation action could not be completed. Please retry or contact your administrator.'};
function invitationCompanyName_(){return tenantBranding_().name;}
function invitationFailure_(error){const detail=String(error&&error.message||error||'').toLowerCase();let code=error&&Object.prototype.hasOwnProperty.call(INVITATION_FAILURE_MESSAGES_,error.code)?error.code:'';if(!code){if(/daily email quota|email quota|mail quota/.test(detail))code='INVITATION_QUOTA';else if(/invalid.*(email|recipient|address)|(email|recipient|address).*invalid/.test(detail)||/enter a valid email address/.test(detail))code='INVITATION_RECIPIENT_INVALID';else if(/invitation links are unavailable|service url/.test(detail))code='INVITATION_URL_UNAVAILABLE';else if(/too many invitation requests/.test(detail))code='INVITATION_RATE_LIMITED';else if(/only admin|only hr|not allowed/.test(detail))code='INVITATION_NOT_ALLOWED';else if(/already pending/.test(detail))code='INVITATION_ALREADY_PENDING';else if(/email address cannot be invited/.test(detail))code='INVITATION_ACCOUNT_EXISTS';else if(/invalid invitation request|invalid request/.test(detail))code='INVITATION_REQUEST_INVALID';else if(/password|passwords do not match/.test(detail))code='INVITATION_PASSWORD_INVALID';else if(/lock|timed out|timeout/.test(detail))code='INVITATION_BUSY';else if(/invalid or expired/.test(detail))code='INVALID_INVITATION';else if(error&&error.code==='UNAUTHENTICATED')code='UNAUTHENTICATED';else code='INVITATION_ACTION_FAILED';}const failure=Error(INVITATION_FAILURE_MESSAGES_[code]);failure.code=code;failure.originalError=error;return failure;}
function invitationMailFailure_(error){const detail=String(error&&error.message||error||'').toLowerCase();let code;if(/quota|too many times|service invoked/.test(detail))code='INVITATION_QUOTA';else if(/permission|authorization|not authorized|insufficient scope|access denied/.test(detail))code='INVITATION_MAIL_PERMISSION';else if(/invalid.*(email|recipient|address)|(email|recipient|address).*invalid/.test(detail))code='INVITATION_RECIPIENT_INVALID';else code='INVITATION_EMAIL_FAILED';const failure=Error(INVITATION_FAILURE_MESSAGES_[code]);failure.code=code;failure.originalError=error;return failure;}
function invitationStorageWrite_(callback){try{return callback();}catch(error){const failure=Error(INVITATION_FAILURE_MESSAGES_.INVITATION_STORAGE_FAILED);failure.code='INVITATION_STORAGE_FAILED';failure.originalError=error;throw failure;}}
function rollbackInvitationAcceptance_(employeeId,credentialId,auditId,invitation,email,organizationId,removeOrgUser){
 const failures=[];
 const remove=(collection,id)=>{try{if(!id)return;const sheet=spreadsheet_().getSheetByName(collection),values=sheet.getDataRange().getValues(),indexes=[];for(let index=1;index<values.length;index++)if(String(values[index][0])===id)indexes.push(index+1);for(let index=indexes.length-1;index>=0;index--)sheet.deleteRow(indexes[index]);invalidateRows_(collection);}catch(_){failures.push(collection);}};
 remove('audit',auditId);remove('credentials',credentialId);remove('employees',employeeId);
 try{const events=spreadsheet_().getSheetByName('notificationEvents'),notes=spreadsheet_().getSheetByName('notifications');if(events){const rows=events.getDataRange().getValues(),idColumn=SCHEMA.notificationEvents.indexOf('id'),recordColumn=SCHEMA.notificationEvents.indexOf('recordId'),removeIds=[];for(let i=1;i<rows.length;i++)if(String(rows[i][recordColumn])===employeeId)removeIds.push(String(rows[i][idColumn]));for(let i=rows.length-1;i>0;i--)if(removeIds.includes(String(rows[i][idColumn])))events.deleteRow(i+1);invalidateRows_('notificationEvents');if(notes){const notesRows=notes.getDataRange().getValues(),eventColumn=SCHEMA.notifications.indexOf('eventId'),recordColumn2=SCHEMA.notifications.indexOf('recordId');for(let i=notesRows.length-1;i>0;i--)if(String(notesRows[i][recordColumn2])===employeeId||removeIds.includes(String(notesRows[i][eventColumn])))notes.deleteRow(i+1);invalidateRows_('notifications');}}}catch(_){failures.push('notifications');}
 try{const sheet=spreadsheet_().getSheetByName('invitations'),values=sheet.getDataRange().getValues(),index=values.findIndex((row,rowIndex)=>rowIndex>0&&String(row[0])===String(invitation.id));if(index>0)sheet.getRange(index+1,1,1,SCHEMA.invitations.length).setValues([SCHEMA.invitations.map(key=>cell_(invitation[key]??''))]);invalidateRows_('invitations');}catch(_){failures.push('invitations');}
 if(removeOrgUser)try{removeOrganizationUser_(email,organizationId);}catch(_){failures.push('OrgUsers');}
 if(failures.length)console.error('Invitation acceptance rollback incomplete. code=INVITATION_STORAGE_ROLLBACK_FAILED');
 return failures.length===0;
}
function logInvitationFailure_(error){let source=error,depth=0;while(source&&source.originalError&&depth++<5)source=source.originalError;const code=String(error&&error.code||'INVITATION_ACTION_FAILED'),name=String(source&&source.name||'Error').replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,80),message=safeRegistrationExceptionMessage_(source&&source.message||source);console.error('Invitation failure code='+code+' exception='+name+' message='+message);}
function invitationToken_(){
 const token=[Utilities.getUuid(),Utilities.getUuid(),Utilities.getUuid()].join('').replace(/-/g,'').toLowerCase();
 require_(/^[a-f0-9]{96}$/.test(token),'Unable to create a secure invitation. Please try again.');
 return token;
}
function constantTimeEqual_(left,right){
 if(typeof left!=='string'||typeof right!=='string'||left.length!==right.length)return false;
 let difference=0;
 for(let index=0;index<left.length;index++)difference|=left.charCodeAt(index)^right.charCodeAt(index);
 return difference===0;
}
function invitationRateLimit_(scope,identity,maximum){
 const props=PropertiesService.getScriptProperties(),key='INVITATION_RATE_'+scope+'_'+digest_(String(identity));
 let bucket;try{bucket=JSON.parse(props.getProperty(key)||'null');}catch{}
 const now=Date.now();
 if(!bucket||!Number.isFinite(bucket.start)||!Number.isFinite(bucket.count)||now-bucket.start>=900000)bucket={start:now,count:0};
 require_(bucket.count<maximum,'Too many invitation requests. Please try again later.');
 bucket.count++;props.setProperty(key,JSON.stringify(bucket));
}
function invitationActionLimit_(action,user,email){
 invitationRateLimit_('USER_'+action,user.id,20);
 if(email)invitationRateLimit_('EMAIL_'+action,email,10);
}
function invitationPublicLimit_(action,token,email){
 invitationRateLimit_('TOKEN_'+action,digest_(token),30);
 if(email)invitationRateLimit_('EMAIL_'+action,email,15);
}
function invitationPayload_(p,keys,message){
 require_(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(key=>keys.includes(key)),message||'Invalid invitation request.');
}
function invitationFrontendBase_(value){
 if(typeof value!=='string')return '';
 const origin=value.trim().replace(/\/+$/,'');
 if(origin==='https://teampulse-multiple-org.vercel.app')return origin;
 const local=/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::(\d{1,5}))?$/i.exec(origin);
 const port=local&&local[1]?Number(local[1]):null;
 return local&&(port===null||port>=1&&port<=65535)?origin:'';
}
function invitationError_(){const error=new Error(invitationInvalidMessage_);error.code='INVALID_INVITATION';return error;}
function findInvitationByToken_(token){
 if(typeof token!=='string'||!/^[a-f0-9]{96}$/i.test(token))return null;
 const candidate=digest_(token.toLowerCase());let match=null;
 for(const invitation of rows_('invitations'))if(constantTimeEqual_(candidate,String(invitation.tokenHash||'')))match=invitation;
 return match;
}
function expireInvitation_(invitation,now){
 const expires=Date.parse(invitation.expires);
 if(invitation.status!=='Invited'||Number.isFinite(expires)&&expires>now)return invitation;
 invitation.status='Expired';invitation.tokenHash='';updateRaw_('invitations',invitation);audit_('system','invitationExpired',invitation.id);
 return invitation;
}
function refreshExpiredInvitations_(){
 const now=Date.now();
 return rows_('invitations').map(invitation=>expireInvitation_(invitation,now));
}
function publicInvitation_(invitation){
 const inviter=rows_('employees').find(employee=>employee.id===invitation.invitedBy);
 return {id:invitation.id,employeeName:invitation.employeeName,email:invitation.email,department:invitation.department,designation:invitation.designation,role:invitation.role,expires:invitation.expires,status:invitation.status,invitedBy:invitation.invitedBy,invitedByName:inviter?inviter.name:'',created:invitation.created,acceptedAt:invitation.acceptedAt,organizationId:invitation.organizationId||''};
}
function listInvitations_(user){
 require_(['Admin','HR'].includes(user.role),'Only Admin and HR can view invitations.');
 invitationActionLimit_('list',user);
 const privileged=user.role==='Admin',invitations=refreshExpiredInvitations_()
  .filter(invitation=>privileged||!['Admin','HR'].includes(invitation.role))
  .sort((left,right)=>String(right.created).localeCompare(String(left.created)))
  .map(publicInvitation_);
 return {invitations};
}
function invitationEmailHtml_(invitation,inviter,companyName,url){
 const escape=value=>String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 return `<div style="background:#fdf2f8;padding:30px 12px;font-family:Arial,sans-serif;color:#374151">
  <div style="max-width:560px;margin:auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #fbcfe8">
   <div style="background:linear-gradient(135deg,#9d174d,#db2777);padding:32px;text-align:center;color:white">
    <h1 style="margin:0;font-size:34px">TeamPulse</h1>
    <p style="letter-spacing:4px;font-size:12px">${escape(companyName).toUpperCase()}</p>
    <p style="font-size:13px;margin-bottom:0">People. Progress. Together.</p>
   </div>
   <div style="padding:30px">
    <h2 style="text-align:center;color:#111827">You're invited to join TeamPulse</h2>
    <p>Hello ${escape(invitation.employeeName)},</p>
    <p style="line-height:1.7">${escape(inviter)} invited you to join ${escape(companyName)} on TeamPulse.</p>
    <div style="text-align:center;margin:28px 0"><a href="${escape(url)}" style="display:inline-block;background:linear-gradient(135deg,#9d174d,#db2777);color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:10px;font-weight:bold">Accept invitation and join TeamPulse</a></div>
    <p style="font-size:13px;color:#6b7280;line-height:1.7">This invitation expires in 7 days. If this invitation was not meant for you, ignore this email.</p>
    <p style="margin-top:28px">Best regards,<br><br><strong style="color:#be185d">TeamPulse Team</strong><br>${escape(companyName)}</p>
   </div>
   <div style="background:#111827;color:#ffffff;text-align:center;padding:25px">
    <h3 style="margin:0">TeamPulse</h3>
    <p style="font-size:12px;color:#d1d5db">Built for people. Designed for progress.</p>
    <p style="font-size:11px;color:#9ca3af">This is an automated invitation email. Please do not reply.</p>
   </div>
  </div>
 </div>`;
}
function invitationAcceptUrl_(token,frontendBase){
 const frontend=invitationFrontendBase_(frontendBase);
 if(frontend)return frontend+'/accept-invitation?token='+encodeURIComponent(token);
 let serviceUrl;try{serviceUrl=PropertiesService.getScriptProperties().getProperty('INVITATION_BASE_URL')||ScriptApp.getService().getUrl();}catch(error){const unavailable=Error('Invitation links are unavailable.');unavailable.code='INVITATION_URL_UNAVAILABLE';unavailable.originalError=error;throw unavailable;}
 if(!(typeof serviceUrl==='string'&&/^https:\/\//i.test(serviceUrl))){const unavailable=Error('Invitation links are unavailable.');unavailable.code='INVITATION_URL_UNAVAILABLE';throw unavailable;}
 const separator=serviceUrl.includes('?')?'&':'?';return serviceUrl+separator+'page=accept-invitation&token='+encodeURIComponent(token);
}
function sendInvitationEmail_(invitation,token,user,frontendBase){
 try{
  if(typeof MailApp.getRemainingDailyQuota==='function'&&MailApp.getRemainingDailyQuota()<1){const quota=Error('Daily email quota is exhausted.');quota.code='INVITATION_QUOTA';throw quota;}
  const url=invitationAcceptUrl_(token,frontendBase);
  const inviter=rows_('employees').find(employee=>employee.id===user.id),companyName=invitationCompanyName_();
  const body='Hello '+invitation.employeeName+',\n\n'+(inviter?inviter.name:'Your TeamPulse administrator')+' invited you to join '+companyName+' on TeamPulse.\n\nAccept invitation and join TeamPulse: '+url+'\n\nThis invitation expires in 7 days. Ignore this email if it was not meant for you.';
  sendEmailUnlocked_({to:invitation.email,subject:'Invitation to join TeamPulse - '+companyName,body,htmlBody:invitationEmailHtml_(invitation,inviter?inviter.name:'Your TeamPulse administrator',companyName,url),name:'TeamPulse'});
 }catch(error){
  try{audit_(user.id,'invitationEmailFailed',invitation.id);}catch(auditError){}
  const failure=error&&['INVITATION_QUOTA','INVITATION_URL_UNAVAILABLE'].includes(error.code)?invitationFailure_(error):invitationMailFailure_(error);throw failure;
 }
}
function inviteEmployee_(user,p){
 require_(['Admin','HR'].includes(user.role),'Only Admin and HR can invite employees.');
 invitationPayload_(p,['employeeName','email','department','designation','role','invitationBaseUrl']);
 const email=email_(p.email);
 invitationActionLimit_('invite',user,email);
 require_(user.role==='Admin'||['Employee','Team Leader'].includes(p.role),'Only Admin can invite HR or Admin.');
 require_(typeof p.employeeName==='string'&&p.employeeName.trim().length>=2&&p.employeeName.trim().length<=150,'Enter a full name between 2 and 150 characters.');
 require_(typeof p.department==='string'&&p.department.trim().length>=2&&p.department.trim().length<=150,'Enter a valid department.');
 require_(typeof p.designation==='string'&&p.designation.trim().length>=2&&p.designation.trim().length<=150,'Enter a valid designation.');
 require_(['Employee','Team Leader','HR','Admin'].includes(p.role),'Choose a valid role.');
 refreshExpiredInvitations_();
 const alreadyHasAccount=rows_('employees').some(employee=>String(employee.email).trim().toLowerCase()===email)||rows_('credentials').some(credential=>String(credential.email).trim().toLowerCase()===email);
 require_(!alreadyHasAccount,'This email address cannot be invited.');
 require_(!rows_('invitations').some(invitation=>invitation.email===email&&invitation.status==='Invited'),'An invitation is already pending for this email.');
 const now=new Date(),created=now.toISOString(),invitation={id:Utilities.getUuid(),employeeName:p.employeeName.trim(),email,department:p.department.trim(),designation:p.designation.trim(),role:p.role,tokenHash:'',expires:new Date(now.getTime()+invitationDaysValid_*86400000).toISOString(),status:'Invited',invitedBy:user.id,created,acceptedAt:'',organizationId:''};
 const token=invitationToken_();
 invitation.tokenHash=digest_(token);
 invitationStorageWrite_(()=>{appendRaw_('invitations',invitation);audit_(user.id,'inviteEmployee',invitation.id);});
 sendInvitationEmail_(invitation,token,user,p.invitationBaseUrl);
 return {invitation:publicInvitation_(invitation)};
}
function invitationForManager_(user,p,action){
 invitationPayload_(p,action==='resend'?['id','invitationBaseUrl']:['id'],'Invalid invitation request.');
 require_(typeof p.id==='string'&&p.id.length>0&&p.id.length<=100,'Invitation not found.');
 const invitation=rows_('invitations').find(row=>row.id===p.id);
 require_(invitation,'Invitation not found.');
 require_(['Admin','HR'].includes(user.role),'Only Admin and HR can manage invitations.');
 require_(user.role==='Admin'||!['Admin','HR'].includes(invitation.role),'Only Admin can manage privileged invitations.');
 invitationActionLimit_(action,user,invitation.email);
 return invitation;
}
function resendInvitation_(user,p){
 let invitation=invitationForManager_(user,p,'resend');
 invitation=expireInvitation_(invitation,Date.now());
 require_(['Invited','Expired'].includes(invitation.status),'Only pending or expired invitations can be resent.');
 const now=new Date(),token=invitationToken_();
 invitation.status='Invited';invitation.tokenHash=digest_(token);invitation.expires=new Date(now.getTime()+invitationDaysValid_*86400000).toISOString();
 invitationStorageWrite_(()=>{updateRaw_('invitations',invitation);audit_(user.id,'resendInvitation',invitation.id);});
 sendInvitationEmail_(invitation,token,user,p.invitationBaseUrl);
 return {invitation:publicInvitation_(invitation)};
}
function cancelInvitation_(user,p){
 let invitation=invitationForManager_(user,p,'cancel');
 invitation=expireInvitation_(invitation,Date.now());
 require_(invitation.status==='Invited','Only pending invitations can be cancelled.');
 invitation.status='Cancelled';invitation.tokenHash='';invitationStorageWrite_(()=>{updateRaw_('invitations',invitation);audit_(user.id,'cancelInvitation',invitation.id);});
 return {invitation:publicInvitation_(invitation)};
}
function deleteInvitation_(user,p){
 require_(['Admin','HR'].includes(user.role),'Only Admin and HR can delete invitations.');
 invitationPayload_(p,['id'],'Invalid invitation request.');
 require_(typeof p.id==='string'&&p.id.length>0&&p.id.length<=100,'Invitation not found.');
 invitationActionLimit_('delete',user);
 let invitation=rows_('invitations').find(row=>row.id===p.id);
 require_(invitation,'Invitation not found.');
 invitation=expireInvitation_(invitation,Date.now());
 require_(['Cancelled','Expired'].includes(invitation.status),'Only cancelled or expired invitations can be deleted.');
 invitationStorageWrite_(()=>{
  const sheet=spreadsheet_().getSheetByName('invitations');require_(sheet,'Invitations sheet is missing.');
  const values=sheet.getDataRange().getValues(),idColumn=SCHEMA.invitations.indexOf('id'),matches=[];
  for(let index=1;index<values.length;index++)if(String(values[index][idColumn])===p.id)matches.push(index+1);
  require_(matches.length===1,'Invitation not found.');
  sheet.deleteRow(matches[0]);invalidateRows_('invitations');audit_(user.id,'deleteInvitation',invitation.id);
 });
 return {success:true,id:invitation.id};
}
function getInvitation_(p){
 invitationPayload_(p,['token']);
 const token=typeof p.token==='string'?p.token:'';
 invitationPublicLimit_('get',token);
 const invitation=findInvitationByToken_(token);
 if(!invitation)throw invitationError_();
 invitationPublicLimit_('get',token,invitation.email);
 const current=expireInvitation_(invitation,Date.now());
 if(current.status!=='Invited')throw invitationError_();
 audit_('public','viewInvitation',current.id);
 const branding=tenantBranding_();return {companyName:branding.name,logo:branding.logo,employeeName:current.employeeName,email:current.email,designation:current.designation};
}
function acceptInvitation_(p){
 invitationPayload_(p,['token','newPassword','confirmPassword','employeeName','designation','dateOfBirth']);
 const token=typeof p.token==='string'?p.token:'';
 invitationPublicLimit_('accept',token);
 const invitation=findInvitationByToken_(token);
 if(!invitation)throw invitationError_();
 invitationPublicLimit_('accept',token,invitation.email);
 const now=Date.now(),current=expireInvitation_(invitation,now);
 if(current.status!=='Invited')throw invitationError_();
 const email=String(current.email).trim().toLowerCase();
 if(rows_('employees').some(employee=>String(employee.email).trim().toLowerCase()===email)||rows_('credentials').some(credential=>String(credential.email).trim().toLowerCase()===email))throw invitationError_();
 require_(['Employee','Team Leader','HR','Admin'].includes(current.role),invitationInvalidMessage_);
 const employeeName=String(p.employeeName||'').trim(),designation=String(p.designation||'').trim(),dateOfBirth=String(p.dateOfBirth||'').trim();
 require_(employeeName.length>=2&&employeeName.length<=150,'Enter a valid full name.');
 require_(designation.length>=2&&designation.length<=150,'Enter a valid position.');
 require_(/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)&&!isNaN(Date.parse(dateOfBirth))&&new Date(dateOfBirth+'T00:00:00Z').toISOString().slice(0,10)===dateOfBirth,'Enter a valid date of birth.');
 const birthday=new Date(dateOfBirth+'T00:00:00Z'),todayText=Utilities.formatDate(new Date(now),'Asia/Kolkata','yyyy-MM-dd'),todayDate=new Date(todayText+'T00:00:00Z');
 require_(dateOfBirth<=todayText,'Date of birth cannot be in the future.');
 let age=todayDate.getUTCFullYear()-birthday.getUTCFullYear();const anniversary=new Date(todayDate.getUTCFullYear(),birthday.getUTCMonth(),birthday.getUTCDate());if(todayDate<anniversary)age--;require_(age>=18,'You must be at least 18 years old.');
 password_(p.newPassword);
 require_(p.newPassword===p.confirmPassword,'Passwords do not match.');
 const created=new Date(now).toISOString(),employee={id:Utilities.getUuid(),name:employeeName,email,role:current.role,department:current.department,designation,status:'Active',created,joiningDate:Utilities.formatDate(new Date(now),'Asia/Kolkata','yyyy-MM-dd'),phone:'',photo:'',employeeCode:'',reportingManagerId:'',dateOfBirth},credentialId=Utilities.getUuid(),auditRecord={id:Utilities.getUuid(),actor:employee.id,action:'acceptInvitation',target:current.id,created},originalInvitation={...current};
 const mappingRows=masterRows_('OrgUsers').filter(row=>String(row.email).trim().toLowerCase()===email);require_(mappingRows.length<=1,'Email is assigned to multiple organizations.');if(mappingRows.length)require_(String(mappingRows[0].organizationId)===requestOrganization_.id,'Email is already assigned to another organization.');const removeOrgUser=mappingRows.length===0;
 try{invitationStorageWrite_(()=>{ensureOrganizationUser_(email,requestOrganization_.id);const passwordHash=hashPassword_(p.newPassword);append_('employees',employee);append_('credentials',{id:credentialId,employeeId:employee.id,email,passwordHash,failedAttempts:0,lockedUntil:'',created,lastLogin:''});current.status='Accepted';current.acceptedAt=created;current.tokenHash='';updateRaw_('invitations',current);append_('audit',auditRecord);});return {user:publicUser_(employee,employee),db:state_(employee),branding:tenantBranding_()};}
 catch(error){rollbackInvitationAcceptance_(employee.id,credentialId,auditRecord.id,originalInvitation,email,requestOrganization_.id,removeOrgUser);throw error;}
}

const resetRequestMessage_='If an eligible account matches this email, a 6-digit password reset code will be sent. Check your inbox and spam folder. You can request another code after 60 seconds.';
const resetOtpErrorMessage_='The verification code is invalid or expired. Request a new code.';
function passwordResetOtpHtml_(otp){
 return `<div style="background:#fdf2f8;padding:30px 12px;font-family:Arial,sans-serif;color:#374151">
  <div style="max-width:560px;margin:auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #fbcfe8">
   <div style="background:linear-gradient(135deg,#9d174d,#db2777);padding:32px;text-align:center;color:white">
    <h1 style="margin:0;font-size:34px">TeamPulse</h1>
    <p style="letter-spacing:4px;font-size:12px">SAWAI ASSOCIATES</p>
    <p style="font-size:13px;margin-bottom:0">People. Progress. Together.</p>
   </div>
   <div style="padding:30px">
    <div style="text-align:center;font-size:40px">🔐</div>
    <h2 style="text-align:center;color:#111827">Your password reset code</h2>
    <p>Hello,</p>
    <p style="line-height:1.7">We received a request to reset your TeamPulse account password. Please use the verification code below to continue.</p>
    <div style="background:#fff1f7;border:2px dashed #f9a8d4;border-radius:14px;text-align:center;padding:25px;margin:25px 0">
     <p style="font-size:12px;color:#9d174d;letter-spacing:2px;font-weight:bold">YOUR VERIFICATION CODE</p>
     <div style="font-size:38px;font-weight:bold;letter-spacing:9px;color:#be185d">${otp}</div>
     <p style="color:#9d174d;font-size:13px">⏱ Valid for 5 minutes</p>
    </div>
    <div style="background:#fff7ed;border-left:4px solid #f59e0b;border-radius:8px;padding:16px">
     <strong style="color:#92400e">Security Reminder</strong>
     <p style="font-size:13px;color:#92400e;line-height:1.6;margin-bottom:0">Never share your OTP with anyone. Our team will never ask for your OTP or password.</p>
    </div>
    <p style="font-size:13px;color:#6b7280;line-height:1.7;margin-top:22px">If you did not request a password reset, simply ignore this email. Your account remains secure.</p>
    <p style="margin-top:28px">Best regards,<br><br><strong style="color:#be185d">TeamPulse Team</strong><br>Sawai Associates</p>
   </div>
   <div style="background:#111827;color:#ffffff;text-align:center;padding:25px">
    <h3 style="margin:0">TeamPulse</h3>
    <p style="font-size:12px;color:#d1d5db">Built for people. Designed for progress.</p>
    <hr style="border:0;border-top:1px solid #374151">
    <p style="font-size:11px;color:#9ca3af">&copy; 2026 Sawai Associates. All rights reserved.</p>
    <p style="font-size:11px;color:#9ca3af">This is an automated security email. Please do not reply.</p>
   </div>
  </div>
 </div>`;
}
function resetConfig_(){
 const secret=PropertiesService.getScriptProperties().getProperty('PASSWORD_RESET_SECRET')||'';
 require_(/^[a-f0-9]{64}$/.test(secret),'Password recovery is not configured. Contact your administrator.');
 return secret;
}
function resetBucket_(key,maximum,windowMs,now){
 const props=PropertiesService.getScriptProperties();let bucket;try{bucket=JSON.parse(props.getProperty(key)||'null');}catch{}
 if(!bucket||!Number.isFinite(bucket.start)||!Number.isFinite(bucket.count)||now-bucket.start>=windowMs)bucket={start:now,count:0,last:0};
 const allowed=bucket.count<maximum;bucket.count++;props.setProperty(key,JSON.stringify(bucket));return {allowed,bucket};
}
function newRecoveryValue_(purpose,secret){
 const props=PropertiesService.getScriptProperties(),counter=Number(props.getProperty('PASSWORD_RESET_COUNTER')||'0')+1;
 require_(Number.isSafeInteger(counter),'Password recovery needs administrator maintenance.');props.setProperty('PASSWORD_RESET_COUNTER',String(counter));
 const value=Utilities.computeHmacSha256Signature('TeamPulse password recovery '+purpose+' v1:'+counter+':'+Utilities.getUuid(),secret,Utilities.Charset.UTF_8).map(b=>(b&255).toString(16).padStart(2,'0')).join('');
 return purpose==='otp'?String(parseInt(value.slice(0,8),16)%1000000).padStart(6,'0'):value;
}
function recoveryHash_(purpose,value,secret){
 return Utilities.computeHmacSha256Signature('TeamPulse password recovery '+purpose+' v1:'+value,secret,Utilities.Charset.UTF_8).map(b=>(b&255).toString(16).padStart(2,'0')).join('');
}
function ensurePasswordResetSheet_(){
 const book=spreadsheet_();let sheet=book.getSheetByName('passwordResets');
 if(!sheet){sheet=book.insertSheet('passwordResets');sheet.appendRow(SCHEMA.passwordResets);sheet.setFrozenRows(1);return;}
 const headers=sheet.getDataRange().getValues()[0]||[],legacy=SCHEMA.passwordResets.slice(0,8);
 require_(JSON.stringify(headers.slice(0,legacy.length))===JSON.stringify(legacy),'Unexpected columns in passwordResets');
 for(let index=legacy.length;index<SCHEMA.passwordResets.length;index++){
  const header=headers[index];
  require_(header===undefined||header===''||header===SCHEMA.passwordResets[index],'Unexpected columns in passwordResets');
  if(header===undefined||header==='')sheet.getRange(1,index+1,1,1).setValues([[SCHEMA.passwordResets[index]]]);
 }
}
function requestPasswordReset_(p){
 const started=Date.now();
 try{
  require_(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(k=>k==='email'),'Invalid reset request.');const email=email_(p.email),secret=resetConfig_(),now=Date.now();
  try{
  const global=resetBucket_('RESET_REQUEST_GLOBAL',20,900000,now);if(!global.allowed)return {message:resetRequestMessage_};
  const key='RESET_EMAIL_'+digest_(email),account=resetBucket_(key,5,3600000,now),last=account.bucket.last||0;
  if(!account.allowed||last&&now-last<60000)return {message:resetRequestMessage_};
  account.bucket.last=now;PropertiesService.getScriptProperties().setProperty(key,JSON.stringify(account.bucket));
  ensurePasswordResetSheet_();
  const credentials=rows_('credentials'),matching=credentials.filter(c=>String(c.email).trim().toLowerCase()===email),credential=matching.length===1?matching[0]:null,employee=rows_('employees').find(e=>credential&&e.id===credential.employeeId&&e.status==='Active'&&String(e.email).trim().toLowerCase()===email);
  const otp=newRecoveryValue_('otp',secret),createdAt=new Date(now).toISOString();
  if(!credential||!employee)return {message:resetRequestMessage_};
  for(const row of rows_('passwordResets').filter(r=>r.employeeId===employee.id&&(!r.usedAt||r.resetAuthHash&&!r.resetAuthUsedAt)))updateRaw_('passwordResets',{...row,usedAt:createdAt,resetAuthUsedAt:row.resetAuthHash?createdAt:row.resetAuthUsedAt});
  const id=Utilities.getUuid(),record={id,employeeId:employee.id,tokenHash:'',expires:new Date(now+300000).toISOString(),usedAt:'',createdAt,credentialHash:digest_(credential.passwordHash),emailHash:digest_(email),otpHash:recoveryHash_('otp:'+id,otp,secret),attempts:0,verifiedAt:'',resetAuthHash:'',resetAuthExpires:'',resetAuthUsedAt:''};
  appendRaw_('passwordResets',record);
  try{
   require_(MailApp.getRemainingDailyQuota()>0,'Email unavailable');
   const htmlBody=passwordResetOtpHtml_(otp);
   sendEmailUnlocked_({to:email,subject:'TeamPulse - Password Reset OTP',body:'Your TeamPulse password reset code is '+otp+'. It expires in 5 minutes and can only be used once. If you did not request this, ignore this email. Never share this code.',htmlBody,name:'TeamPulse | Sawai Associates'});
  }catch(error){updateRaw_('passwordResets',{...record,usedAt:new Date().toISOString()});console.error('Password reset OTP email delivery unavailable.');}
  return {message:resetRequestMessage_};
  }catch{console.error('Password reset request temporarily unavailable.');return {message:resetRequestMessage_};}
 }finally{
  // Keep the response floor independent of account existence without logging recovery secrets.
  const remaining=2500-(Date.now()-started);if(remaining>0)Utilities.sleep(remaining);
 }
}
function resetOtpError_(){const error=new Error(resetOtpErrorMessage_);error.code='INVALID_RESET_OTP';return error;}
function verifyPasswordReset_(p){
 const started=Date.now();
 try{
  require_(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(k=>['email','otp'].includes(k)),'Invalid verification request.');
  const email=email_(p.email),secret=resetConfig_(),now=Date.now();
  require_(resetBucket_('RESET_VERIFY_GLOBAL',100,900000,now).allowed,'Too many verification attempts. Request a new code later.');
  require_(resetBucket_('RESET_VERIFY_EMAIL_'+digest_(email),20,3600000,now).allowed,resetOtpErrorMessage_);
  ensurePasswordResetSheet_();
  const credentialMatches=rows_('credentials').filter(c=>String(c.email).trim().toLowerCase()===email),credential=credentialMatches.length===1?credentialMatches[0]:null;
  const employee=rows_('employees').find(e=>credential&&e.id===credential.employeeId&&e.status==='Active'&&String(e.email).trim().toLowerCase()===email);
  const row=rows_('passwordResets').filter(r=>r.emailHash===digest_(email)&&r.otpHash&&!r.usedAt).slice(-1)[0];
  if(!row||!employee||!credential||row.employeeId!==employee.id)throw resetOtpError_();
  if(!Number.isFinite(Date.parse(row.expires))||Date.parse(row.expires)<=now){updateRaw_('passwordResets',{...row,usedAt:new Date(now).toISOString()});throw resetOtpError_();}
  if(Number(row.attempts||0)>=5){updateRaw_('passwordResets',{...row,usedAt:new Date(now).toISOString()});throw resetOtpError_();}
  if(row.credentialHash!==digest_(credential.passwordHash)||row.emailHash!==digest_(String(employee.email).trim().toLowerCase())){updateRaw_('passwordResets',{...row,usedAt:new Date(now).toISOString()});throw resetOtpError_();}
  const candidate=typeof p.otp==='string'?p.otp:'',valid=/^\d{6}$/.test(candidate)&&row.otpHash===recoveryHash_('otp:'+row.id,candidate,secret);
  if(!valid){const attempts=Number(row.attempts||0)+1;updateRaw_('passwordResets',{...row,attempts,usedAt:attempts>=5?new Date(now).toISOString():row.usedAt});throw resetOtpError_();}
  const authorization=newRecoveryValue_('reset authorization',secret),verifiedAt=new Date(now).toISOString();
  updateRaw_('passwordResets',{...row,usedAt:verifiedAt,verifiedAt,resetAuthHash:recoveryHash_('reset authorization',authorization,secret),resetAuthExpires:new Date(now+300000).toISOString(),resetAuthUsedAt:''});
  return {resetAuthorization:authorization,message:'Code verified. Choose a new password.'};
 }finally{
  const remaining=2500-(Date.now()-started);if(remaining>0)Utilities.sleep(remaining);
 }
}
function resetPassword_(p){
 require_(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(k=>['resetAuthorization','newPassword','confirmPassword'].includes(k)),'Invalid reset request.');
 const now=Date.now(),limit=resetBucket_('RESET_SUBMIT_GLOBAL',50,900000,now);require_(limit.allowed,'Too many reset attempts. Please retry later.');
 password_(p.newPassword);require_(p.newPassword===p.confirmPassword,'Passwords do not match.');
 if(typeof p.resetAuthorization!=='string'||! /^[a-f0-9]{64}$/.test(p.resetAuthorization))throw resetOtpError_();
 const secret=resetConfig_();ensurePasswordResetSheet_();
 const row=rows_('passwordResets').find(r=>r.resetAuthHash===recoveryHash_('reset authorization',p.resetAuthorization,secret));
 if(!row||!row.verifiedAt||row.resetAuthUsedAt||!Number.isFinite(Date.parse(row.resetAuthExpires))||Date.parse(row.resetAuthExpires)<=now)throw resetOtpError_();
 const employee=rows_('employees').find(e=>e.id===row.employeeId&&e.status==='Active'),credential=rows_('credentials').find(c=>c.employeeId===row.employeeId);
 if(!employee||!credential||row.credentialHash!==digest_(credential.passwordHash)||row.emailHash!==digest_(String(credential.email).trim().toLowerCase())||row.emailHash!==digest_(String(employee.email).trim().toLowerCase()))throw resetOtpError_();
 const hash=hashPassword_(p.newPassword),usedAt=new Date(now).toISOString();
 updateRaw_('passwordResets',{...row,resetAuthUsedAt:usedAt});
 for(const previous of rows_('passwordResets').filter(r=>r.employeeId===employee.id&&(!r.usedAt||r.resetAuthHash&&!r.resetAuthUsedAt)))updateRaw_('passwordResets',{...previous,usedAt,resetAuthUsedAt:previous.resetAuthHash?usedAt:previous.resetAuthUsedAt});
 revokeSessions_(employee.id);
 updateRaw_('credentials',{...credential,passwordHash:hash,failedAttempts:0,lockedUntil:''});
 try{audit_(employee.id,'passwordReset',employee.id);}catch{console.error('Password reset audit unavailable.');}
 try{sendEmailUnlocked_({to:credential.email,subject:'TeamPulse - Your Password Was Reset',body:'Your TeamPulse password was reset successfully. All previous sessions have been signed out. If you did not make this change, contact your administrator immediately. No password is included in this email.',name:'TeamPulse | Sawai Associates'});}catch{console.error('Password reset confirmation email unavailable.');}
 return {message:'Your password has been reset. Sign in with your new password.'};
}
// Owner-run additive migration only. Does not provision Admins or modify existing credentials.
function preparePasswordRecovery_(){
 const email=email_(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL')),organization=organizationForEmail_(email);
 require_(organization,'Admin email is not registered in the Master OrgUsers tab.');
 return withOrganizationContext_(organization,()=>{const lock=LockService.getScriptLock();lock.waitLock(30000);requestBook_=null;requestRows_={};try{resetConfig_();ensurePasswordResetSheet_();rows_('passwordResets');}finally{requestBook_=null;requestRows_=null;lock.releaseLock();}});
}
