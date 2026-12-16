import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {proxyAppsScript} from '../server/apps-script-proxy.js';

const routes=['/register-company','/admin','/accept-invitation','/reset-password','/privacy','/terms','/dashboard','/employees'];
const explicitlyRecognizedRoutes=['/register-company','/admin','/accept-invitation','/reset-password'];

test('Vercel serves the SPA entry for every public navigation route and keeps API/build settings',()=>{
 const config=JSON.parse(fs.readFileSync('vercel.json','utf8'));
 assert.ok(config.rewrites.some(rule=>rule.source==='/(.*)'&&rule.destination==='/index.html'),'all browser routes must load index.html for direct navigation and refresh');
 assert.ok(config.redirects.some(rule=>rule.source==='/super-admin'&&rule.destination==='/'),'old /super-admin route must redirect to normal login');
 assert.equal(config.framework,'vite');
 assert.equal(config.buildCommand,'npm run build:web');
 assert.equal(config.outputDirectory,'dist');
 assert.equal(config.functions['api/teampulse.js'].maxDuration,60);
 const frontend=fs.readFileSync('src/main.jsx','utf8');
 for(const route of explicitlyRecognizedRoutes)assert.ok(frontend.includes(route),`frontend must recognize ${route}`);
 assert.match(frontend,/currentPath==='\/admin'\|\|appsScriptWebApp&&routeParams\.get\('page'\)==='admin'/,'local /admin and Apps Script ?page=admin must open Platform Admin');
 assert.match(frontend,/script\\\.google\(\?:usercontent\)\?\\\.com/,'query route must be restricted to an Apps Script web-app hostname');
 assert.match(frontend,/legacySuperAdminRoute\)window\.history\.replaceState\(null,'','\/'\)/,'legacy path must be replaced with normal login route');
 for(const route of ['/accept-invitation','/reset-password']){
  const headers=config.headers.find(rule=>rule.source===route)?.headers||[];
  assert.ok(headers.some(header=>header.key==='Cache-Control'&&header.value==='no-store'));
  assert.ok(headers.some(header=>header.key==='Referrer-Policy'&&header.value==='no-referrer'));
 }
 assert.doesNotMatch(frontend,/react-router-dom|BrowserRouter/,'the app uses its existing pathname router; no router migration is required for SPA rewrites');
});

test('GRITZNOVA account diagnostic is TEST-allowlisted and read-only',()=>{
 const source=fs.readFileSync('diagnostics/gritznova-account-readonly.gs','utf8');
 assert.match(source,/TEST_RESOURCE_ALLOWLIST/);
 assert.match(source,/ScriptApp\.getScriptId\(\)/);
 assert.match(source,/organizationSpreadsheetIds/);
 assert.match(source,/allowedTenants\.length\s*!==\s*1/);
 assert.match(source,/DIAGNOSTIC_ORGANIZATION_ID/);
 assert.match(source,/DIAGNOSTIC_EMAIL/);
 assert.match(source,/passwordHashPresent:Boolean\(row\.passwordHash\)/);
 assert.doesNotMatch(source,/console\.(log|error)|appendRow|setValues|deleteRow|clearContent|clearFormat|insertSheet|setupMaster\(|setup\(/);
 assert.doesNotMatch(source,/dhanshrimn@gmail\.com|org-62f4aa0b-cf9a-49a3-8467-c81bf8b64941/);
});

test('production build selects the real API, hides the public platform-admin link, and retains registration and recovery',async t=>{
 const {default:configFactory}=await import('../vite.config.js');
 const productionConfig=configFactory({mode:'production',command:'build'});
 assert.equal(productionConfig.resolve.alias['@organization-api'],path.resolve('src/data/organizationApi.real.js'));
 const login=fs.readFileSync('src/pages/Login.jsx','utf8');
 assert.match(login,/const demoBuild=.*import\.meta\.env\.MODE==='demo'/);
 assert.match(login,/{demoBuild&&<>[\s\S]*DEMO WORKSPACE/);
 assert.doesNotMatch(login,/Super Admin Login|href="\/super-admin"/);
 assert.match(login,/{demoBuild&&<details className="authsetup"><summary>\{t\('Workspace not connected yet\?'\)\}/);
 assert.match(login,/<a href="\/register-company">\{t\('Register your company'\)\}<\/a>/);
 assert.match(login,/Forgot password\?/);
 assert.match(fs.readFileSync('api/teampulse.js','utf8'),/process\.env\.APPS_SCRIPT_URL/);
 const missingBackend=await proxyAppsScript({method:'POST',body:{action:'login',payload:{email:'user@example.test',password:'example'}},backendUrl:''});
 assert.equal(missingBackend.status,503);
 assert.equal(missingBackend.body.code,'SETUP_REQUIRED');
});
