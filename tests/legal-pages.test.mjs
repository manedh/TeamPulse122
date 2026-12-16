import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read=path=>fs.readFileSync(path,'utf8');

test('Legal center routes render before login, survive refreshes, and contain draft sections',()=>{
 const main=read('src/main.jsx'),config=JSON.parse(read('vercel.json'));
 assert.match(main,/const legalTypes=/);assert.ok(main.includes("requestedPath==='/policies'?'/refund':requestedPath"));
 assert.ok(config.rewrites.some(rewrite=>rewrite.source==='/(.*)'&&rewrite.destination==='/index.html'));
 assert.ok(config.redirects.some(redirect=>redirect.source==='/policies'&&redirect.destination==='/refund'));
 const content=read('src/pages/legalContent.js'),page=read('src/pages/LegalPage.jsx'),layout=read('src/components/LegalLayout.jsx'),styles=read('src/styles/legal.css');
 for(const heading of ['Parts of this Agreement','Acceptance of the Agreement','Description of Service','User Sign-up Obligations','Roles and Administrators','Attendance and Location Data','Third-Party Integrations','Hosting Location','Governing Law and Jurisdiction','Information We Collect','Who Can See Your Data'])assert.ok(content.includes(heading),heading);
 assert.match(content,/does not perform background location tracking/i);assert.match(layout,/Draft - to be reviewed by legal before publishing\./);assert.match(content,/\[Company name\]/);assert.match(layout,/\[Effective date\]/);assert.match(content,/\[Contact email\]/);assert.match(content,/\[Governing law \/ city\]/);
 assert.match(layout,/TEAMPULSE/);assert.match(layout,/Last updated on:/);assert.match(layout,/Refund Policy/);assert.match(styles,/@media\(max-width:767px\)/);
});

test('registration consent starts unchecked, blocks submit, and provides separate new-tab links',()=>{
 const registration=read('src/pages/OrganizationRegistration.jsx'),styles=read('src/styles/organizationRegistration.css');
 assert.match(registration,/name="termsAccepted" type="checkbox"/);
 assert.doesNotMatch(registration,/name="termsAccepted" type="checkbox"[^>]*checked/);
 assert.match(registration,/validateOrganizationRegistration\(\{\.\.\.values,termsAccepted:values\.termsAccepted==='on'\}\)/);
 assert.match(registration,/href="\/terms" target="_blank" rel="noopener noreferrer"/);
 assert.match(registration,/href="\/privacy" target="_blank" rel="noopener noreferrer"/);
 assert.match(registration,/if\(event\.target\.checked\)setErrors/);
 assert.match(styles,/\.orgregister-form \.orgregister-terms input\[type=checkbox\]\{width:16px/);
});

test('invitation acceptance requires consent and login and workspace footers link both pages',()=>{
 const invitation=read('src/pages/AcceptInvitation.jsx'),login=read('src/pages/Login.jsx'),app=read('src/App.jsx');
 assert.match(invitation,/if\(!termsAccepted\)\{setTermsError\(true\);return;\}/);
 assert.match(invitation,/className="invite-terms"/);
 for(const source of [invitation,login,app]){assert.match(source,/href="\/terms"/);assert.match(source,/href="\/privacy"/);}
 assert.match(invitation,/target="_blank" rel="noopener noreferrer"/);
});
