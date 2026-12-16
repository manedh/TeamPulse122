import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backend} from './helpers/backend.mjs';

test('setup reports missing tenant tabs, recreates them with headers, and is idempotent',()=>{
 const b=backend();delete b.tenantSheets.sheet.attendance;
 assert.throws(()=>b.ctx.withOrganizationContext_({id:'org-1',spreadsheetId:'sheet'},()=>b.ctx.rowsUncached_('attendance')),/missing required tab 'attendance'/);
 b.ctx.setup();
 assert.deepEqual(Array.from(b.sheets.attendance[0]),Array.from(b.schemas.attendance));
 assert.match(b.consoleLogs.join('\n'),/Setup complete\. Tabs created: attendance/);
 const before=JSON.stringify(b.tenantSheets.sheet);b.ctx.setup();assert.equal(JSON.stringify(b.tenantSheets.sheet),before);
});

test('setup writes headers into an existing empty tenant tab without replacing records',()=>{
 const b=backend();b.sheets.attendance=[];b.ctx.setup();
 assert.deepEqual(Array.from(b.sheets.attendance[0]),Array.from(b.schemas.attendance));
 assert.equal(b.sheets.attendance.length,1);
});

test('setup identifies a missing Master spreadsheet property by key',()=>{
 const b=backend();delete b.properties.MASTER_SPREADSHEET_ID;
 assert.throws(()=>b.ctx.setup(),/MASTER_SPREADSHEET_ID/);
});

test('setupMaster repairs an empty registry tab and creates missing registry tabs without removing rows',()=>{
 const b=backend();b.masterSheets.OrgUsers=[];delete b.masterSheets.OrganizationPlans;
 b.ctx.setupMaster();
 assert.deepEqual(Array.from(b.masterSheets.OrgUsers[0]),Array.from(b.masterSchemas.OrgUsers));
 assert.deepEqual(Array.from(b.masterSheets.OrganizationPlans[0]),Array.from(b.masterSchemas.OrganizationPlans));
 assert.match(b.consoleLogs.join('\n'),/Setup complete\. Tabs created: OrgUsers \(headers\), OrganizationPlans/);
});
