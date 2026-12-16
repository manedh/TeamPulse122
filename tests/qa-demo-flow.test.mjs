import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {test} from 'node:test';
import {backend} from './helpers/backend.mjs';

const organizationName='TeamPulse QA Demo';
const adminEmail='admin@teampulse.test';
const invitedEmail='employee@teampulse.test';
const recoveryEmail='recovery@teampulse.test';
const adminPassword='QA Admin password 2026!';
const invitedPassword='QA Invited employee password 2026!';
const registrationPassword='QA Recovery initial password 2026!';
const resetPassword='QA Recovery new password 2026!';
const logo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWv8AAAAASUVORK5CYII=';

function codeFromEmail(message){
 const code=message?.body?.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code,'captured QA email contains a six-digit code');
 return code;
}

function invitationToken(message){
 const token=message?.body?.match(/[?&]token=([a-f0-9]{96})/)?.[1];
 assert.ok(token,'captured QA invitation contains a one-time token URL');
 return token;
}

function field(headers,row,name){return row[headers.indexOf(name)];}

test('isolated TeamPulse QA Demo completes registration, invitation, account creation, and password recovery using captured mail',()=>{
 const b=backend(adminEmail,{seedExisting:false});
 b.properties.PASSWORD_RESET_SECRET='a'.repeat(64);
 b.ctx.Utilities.sleep=()=>{};
 b.ctx.Utilities.computeHmacSha256Signature=(message,key)=>Array.from(crypto.createHmac('sha256',key).update(message).digest());

 // Seed only a local Super Admin credential; no setup function or external service is called.
 const platformPassword='QA platform admin password 2026!';
 b.masterSheets.PlatformAdmins.push(['qa-platform-admin',adminEmail,bcrypt.hashSync(platformPassword,12),'Active',new Date().toISOString(),'']);
 const superAdminLogin=b.callPlatform('platformLogin',{email:adminEmail,password:platformPassword});
 assert.equal(superAdminLogin.ok,true,superAdminLogin.error);

 const registration=b.call('registerOrganization',{
  name:organizationName,industry:'Technology',size:'1-10',email:adminEmail,
  phone:'',address:'Local QA only',country:'India',timezone:'Asia/Kolkata',
  adminName:'TeamPulse QA Admin',adminDesignation:'Company Admin',adminEmail,
  password:adminPassword,confirmPassword:adminPassword,termsAccepted:true,logo
 },'');
 assert.equal(registration.ok,true,registration.error);
 const registrationMessage=b.emails.at(-1);
 assert.equal(registrationMessage.to,adminEmail);
 const registrationOtp=codeFromEmail(registrationMessage);
 const wrongRegistrationOtp=registrationOtp==='000000'?'000001':'000000';
 assert.equal(b.call('verifyOrganizationOtp',{email:adminEmail,otp:wrongRegistrationOtp},'').ok,false);
 const verified=b.call('verifyOrganizationOtp',{email:adminEmail,otp:registrationOtp},'');
 assert.equal(verified.ok,true,verified.error);
 assert.equal(verified.data.status,'Pending');

 const masterHeaders=b.masterSheets.Organizations[0];
 const organizationRow=b.masterSheets.Organizations.find(row=>field(masterHeaders,row,'adminEmail')===adminEmail);
 assert.ok(organizationRow);
 const organizationId=field(masterHeaders,organizationRow,'organizationId');
 const approved=b.callPlatform('approveOrganization',{id:organizationId},superAdminLogin.data.token);
 assert.equal(approved.ok,true,approved.error);
 assert.equal(approved.data.status,'Active');
 const spreadsheetId=field(masterHeaders,b.masterSheets.Organizations.find(row=>field(masterHeaders,row,'organizationId')===organizationId),'spreadsheetId');
 assert.ok(spreadsheetId);
 assert.equal(b.driveFiles.get(spreadsheetId).name,organizationName);
 assert.equal([...b.driveFiles.values()].filter(file=>file.mime==='application/vnd.google-apps.spreadsheet').length,1);

 const adminLogin=b.call('login',{email:adminEmail,password:adminPassword},'');
 assert.equal(adminLogin.ok,true,adminLogin.error);
 assert.equal(adminLogin.data.user.role,'Admin');
 assert.equal(adminLogin.data.user.status,'Active');

 const tenant=b.tenantSheets[spreadsheetId];
 const invitationPayload={employeeName:'QA Invited Employee',email:invitedEmail,department:'Quality Assurance',designation:'QA Analyst',role:'Employee',invitationBaseUrl:'http://localhost:5173'};
 const invitationRowsBefore=tenant.invitations.length,mailCountBefore=b.emails.length,originalAppendRaw=b.ctx.appendRaw_;
 b.ctx.appendRaw_=(collection,row)=>{
  if(collection==='invitations')throw Error('simulated local invitation storage failure');
  return originalAppendRaw(collection,row);
 };
 const storageFailure=b.call('inviteEmployee',invitationPayload,adminLogin.data.token);
 assert.equal(storageFailure.ok,false);
 assert.equal(storageFailure.code,'INVITATION_STORAGE_FAILED');
 assert.equal(tenant.invitations.length,invitationRowsBefore);
 assert.equal(b.emails.length,mailCountBefore,'failed storage does not send the invitation email');
 b.ctx.appendRaw_=originalAppendRaw;

 const invited=b.call('inviteEmployee',invitationPayload,adminLogin.data.token);
 assert.equal(invited.ok,true,invited.error);
 const invitationMessage=b.emails.at(-1);
 assert.equal(invitationMessage.to,invitedEmail);
 assert.match(invitationMessage.subject, new RegExp(organizationName));
 assert.match(invitationMessage.htmlBody,new RegExp(organizationName));
 const invitationUrl=new URL(invitationMessage.body.match(/Accept invitation and join TeamPulse: (\S+)/)?.[1]);
 assert.equal(invitationUrl.origin,'http://localhost:5173');
 assert.equal(invitationUrl.pathname,'/accept-invitation');
 const token=invitationToken(invitationMessage);
 assert.equal(JSON.stringify(tenant.invitations).includes(token),false,'only the token hash is stored');

 const invitationDetails=b.call('getInvitation',{token},'');
 assert.equal(invitationDetails.ok,true,invitationDetails.error);
 assert.equal(invitationDetails.data.companyName,organizationName);
 assert.equal(invitationDetails.data.logo,logo);
 const accepted=b.call('acceptInvitation',{token,newPassword:invitedPassword,confirmPassword:invitedPassword,employeeName:'QA Invited Employee',designation:'QA Analyst',dateOfBirth:'1990-06-15'},'');
 assert.equal(accepted.ok,true,accepted.error);
 assert.equal(accepted.data.user.role,'Employee');
 assert.equal(accepted.data.user.status,'Active');
 assert.equal(b.call('acceptInvitation',{token,newPassword:invitedPassword,confirmPassword:invitedPassword,employeeName:'QA Invited Employee',designation:'QA Analyst',dateOfBirth:'1990-06-15'},'').ok,false,'accepted invitation is one-time use');
 const invitedLogin=b.call('login',{email:invitedEmail,password:invitedPassword},'');
 assert.equal(invitedLogin.ok,true,invitedLogin.error);
 assert.equal(invitedLogin.data.user.role,'Employee');
 const orgUserHeaders=b.masterSheets.OrgUsers[0];
 assert.equal(field(orgUserHeaders,b.masterSheets.OrgUsers.find(row=>field(orgUserHeaders,row,'email')===invitedEmail),'organizationId'),organizationId);
 const employeeHeaders=tenant.employees[0];
 assert.ok(tenant.employees.some(row=>field(employeeHeaders,row,'email')===invitedEmail&&field(employeeHeaders,row,'role')==='Employee'));

 const check=b.call('checkAccount',{email:recoveryEmail},'');
 assert.equal(check.ok,true,check.error);
 const newAccount=b.call('register',{email:recoveryEmail,name:'QA Recovery Employee',department:'Quality Assurance',designation:'QA Analyst',password:registrationPassword},'');
 assert.equal(newAccount.ok,true,newAccount.error);
 assert.equal(newAccount.data.pending,true);
 assert.match(b.call('register',{email:recoveryEmail,name:'QA Recovery Employee',department:'Quality Assurance',designation:'QA Analyst',password:registrationPassword},'').error,/already exists/i);
 const recoveryEmployee=tenant.employees.find(row=>field(employeeHeaders,row,'email')===recoveryEmail);
 assert.ok(recoveryEmployee);
 assert.equal(field(employeeHeaders,recoveryEmployee,'status'),'Pending');
 const employeeApproval=b.call('employeeAccess',{id:field(employeeHeaders,recoveryEmployee,'id'),status:'Active',role:'Employee'},adminLogin.data.token);
 assert.equal(employeeApproval.ok,true,employeeApproval.error);
 assert.equal(b.call('login',{email:recoveryEmail,password:registrationPassword},'').ok,true,'approved Create Account user can log in');

 const resetRequest=()=>b.call('requestPasswordReset',{email:recoveryEmail},'');
 assert.equal(resetRequest().ok,true);
 const firstOtp=codeFromEmail(b.emails.at(-1));
 const wrongResetOtp=firstOtp==='000000'?'000001':'000000';
 assert.equal(b.call('verifyPasswordReset',{email:recoveryEmail,otp:wrongResetOtp},'').ok,false);
 const resetEmailKey='RESET_EMAIL_'+crypto.createHash('sha256').update(recoveryEmail).digest('hex');
 const rateBucket=JSON.parse(b.properties[resetEmailKey]);
 rateBucket.last=Date.now()-61000;
 b.properties[resetEmailKey]=JSON.stringify(rateBucket);
 assert.equal(resetRequest().ok,true,'Resend OTP request succeeds');
 const resetMessage=b.emails.at(-1);
 assert.equal(resetMessage.to,recoveryEmail);
 assert.equal(resetMessage.subject,'TeamPulse - Password Reset OTP');
 const currentOtp=codeFromEmail(resetMessage);
 const verifiedReset=b.call('verifyPasswordReset',{email:recoveryEmail,otp:currentOtp},'');
 assert.equal(verifiedReset.ok,true,verifiedReset.error);
 const reset=b.call('resetPassword',{resetAuthorization:verifiedReset.data.resetAuthorization,newPassword:resetPassword,confirmPassword:resetPassword},'');
 assert.equal(reset.ok,true,reset.error);
 assert.equal(b.call('login',{email:recoveryEmail,password:resetPassword},'').ok,true);
 assert.equal(b.call('login',{email:recoveryEmail,password:registrationPassword},'').ok,false,'old password is rejected');

 assert.deepEqual(b.masterSheets.Organizations.slice(1).map(row=>field(masterHeaders,row,'name')),[organizationName]);
 assert.ok(b.emails.every(message=>[adminEmail,invitedEmail,recoveryEmail].includes(message.to)),'all captured mail stays inside the approved .test addresses');
 for(const secret of [adminPassword,invitedPassword,registrationPassword,resetPassword,platformPassword])assert.equal(JSON.stringify(b.emails).includes(secret),false);
});
