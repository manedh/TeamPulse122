/*
 * Read-only account diagnostic for an allowlisted TEST Apps Script project.
 * Set DIAGNOSTIC_ORGANIZATION_ID and DIAGNOSTIC_EMAIL in Script Properties.
 * This function fails closed unless TEST_RESOURCE_ALLOWLIST exactly identifies
 * the current TEST project, its Master spreadsheet, and the tenant spreadsheet.
 * It only calls SpreadsheetApp read methods and never logs hashes or row data.
 */
function diagnoseGritznovaAccountReadOnly() {
  const properties = PropertiesService.getScriptProperties();
  const rawAllowlist = properties.getProperty('TEST_RESOURCE_ALLOWLIST');
  if (!rawAllowlist) throw Error('TEST_RESOURCE_ALLOWLIST is required; diagnostic stopped without reading a spreadsheet.');

  let allowlist;
  try { allowlist = JSON.parse(rawAllowlist); } catch (_) { throw Error('TEST_RESOURCE_ALLOWLIST is invalid.'); }
  if (!allowlist || Object.keys(allowlist).sort().join(',') !== 'masterSpreadsheetId,organizationSpreadsheetIds,scriptId') {
    throw Error('TEST_RESOURCE_ALLOWLIST must identify exactly one TEST project, Master spreadsheet, and tenant allowlist.');
  }
  const scriptId = ScriptApp.getScriptId();
  if (!allowlist.scriptId || allowlist.scriptId !== scriptId) throw Error('This Apps Script project is not the allowlisted TEST project.');

  const masterId = String(properties.getProperty('MASTER_SPREADSHEET_ID') || '').trim();
  if (!masterId || masterId !== allowlist.masterSpreadsheetId) throw Error('Master spreadsheet does not match the TEST allowlist.');
  const allowedTenants = allowlist.organizationSpreadsheetIds;
  if (!Array.isArray(allowedTenants) || allowedTenants.length !== 1 || allowedTenants.includes(masterId) || new Set(allowedTenants).size !== 1) {
    throw Error('The diagnostic requires exactly one TEST tenant spreadsheet in the allowlist.');
  }

  const organizationId = String(properties.getProperty('DIAGNOSTIC_ORGANIZATION_ID') || '').trim();
  const email = String(properties.getProperty('DIAGNOSTIC_EMAIL') || '').trim().toLowerCase();
  if (!/^org-[0-9a-f-]{36}$/i.test(organizationId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Error('Set a TEST organization ID and email in the diagnostic Script Properties.');
  }

  const master = SpreadsheetApp.openById(masterId);
  if (master.getId && master.getId() !== masterId) throw Error('Opened Master spreadsheet does not match the TEST allowlist.');
  const organizations = gritznovaDiagnosticRows_(master, 'Organizations');
  const orgUsers = gritznovaDiagnosticRows_(master, 'OrgUsers');
  gritznovaDiagnosticRequireHeaders_(organizations, ['organizationId','name','industry','size','email','phone','address','country','timezone','status','spreadsheetId','adminEmail','plan','employeeLimit','statusReason','statusChangedBy','statusChangedAt','createdAt']);
  gritznovaDiagnosticRequireHeaders_(orgUsers, ['email','organizationId','createdAt']);
  const matches = organizations.rows.filter(row => String(row.organizationId) === organizationId);
  if (matches.length !== 1) throw Error('The requested TEST organization is missing or duplicated.');
  const organization = matches[0];
  const tenantId = String(organization.spreadsheetId || '').trim();
  if (String(organization.status).toLowerCase() !== 'active') throw Error('The requested TEST organization is not active.');
  if (!tenantId || !allowedTenants.includes(tenantId)) throw Error('The tenant spreadsheet is not on the TEST allowlist.');

  const userMappings = orgUsers.rows.filter(row => String(row.email || '').trim().toLowerCase() === email);
  const tenant = SpreadsheetApp.openById(tenantId);
  if (tenant.getId && tenant.getId() !== tenantId) throw Error('Opened tenant spreadsheet does not match the TEST allowlist.');
  const employees = gritznovaDiagnosticRows_(tenant, 'employees');
  const credentials = gritznovaDiagnosticRows_(tenant, 'credentials');
  const employeeByEmail = employees.rows.filter(row => String(row.email || '').trim().toLowerCase() === email);
  const credentialByEmail = credentials.rows.filter(row => String(row.email || '').trim().toLowerCase() === email);
  const referencedIds = new Set([
    ...employeeByEmail.map(row => String(row.id || '')).filter(Boolean),
    ...credentialByEmail.map(row => String(row.employeeId || '')).filter(Boolean)
  ]);
  const relationships = gritznovaDiagnosticRelationships_(tenant, referencedIds);

  return {
    scopeVerified: true,
    organizationStatus: organization.status,
    tenantOnTestAllowlist: true,
    orgUserMappingCount: userMappings.length,
    orgUserMappingsPointToOrganization: userMappings.map(row => String(row.organizationId) === organizationId),
    employeeHeadersMatch: gritznovaDiagnosticHeadersMatch_(employees, ['id','name','email','role','department','designation','status','created','joiningDate','phone','photo','employeeCode','reportingManagerId']),
    employeeRowsForEmail: employeeByEmail.map(row => ({rowNumber:row._rowNumber,id:row.id,role:row.role,status:row.status})),
    credentialHeadersMatch: gritznovaDiagnosticHeadersMatch_(credentials, ['id','employeeId','email','passwordHash','failedAttempts','lockedUntil','created','lastLogin']),
    credentialsForEmail: credentialByEmail.map(row => ({rowNumber:row._rowNumber,id:row.id,employeeId:row.employeeId,passwordHashPresent:Boolean(row.passwordHash),failedAttempts:row.failedAttempts,locked:Boolean(row.lockedUntil && Date.parse(row.lockedUntil)>Date.now())})),
    relationshipReferenceCounts: relationships
  };
}

function gritznovaDiagnosticRows_(book, name) {
  const sheet = book.getSheetByName(name);
  if (!sheet) return {exists:false,headers:[],rows:[]};
  const values = sheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(value => String(value || '')) : [];
  const rows = values.slice(1).map((valuesRow, index) => {
    const row = {_rowNumber:index + 2};
    headers.forEach((header, column) => { if (header) row[header] = valuesRow[column]; });
    return row;
  }).filter(row => Object.keys(row).some(key => key !== '_rowNumber' && row[key] !== '' && row[key] !== null));
  return {exists:true,headers,rows};
}

function gritznovaDiagnosticHeadersMatch_(result, expected) {
  return result.exists && JSON.stringify(result.headers.slice(0, expected.length)) === JSON.stringify(expected);
}

function gritznovaDiagnosticRequireHeaders_(result, expected) {
  if (!gritznovaDiagnosticHeadersMatch_(result, expected)) throw Error('A required Master tab is missing or has incompatible headers.');
}

function gritznovaDiagnosticRelationships_(tenant, ids) {
  const references = {
    employees:['id','reportingManagerId'], credentials:['employeeId'], sessions:['employeeId'], projects:['owner'],
    tasks:['assignee','managerId'], attendance:['employeeId'], worklogs:['employeeId'], leaves:['employeeId','reviewer','approverId','submittedBy'],
    messages:['senderId','recipientId'], accessEvents:['employeeId'], invitations:['invitedBy'], dailyReports:['employeeId'],
    reportComments:['actor'], reportHistory:['actor'], notifications:['recipientId']
  };
  const result = {};
  ids.forEach(id => { result[id] = {}; });
  Object.keys(references).forEach(name => {
    const sheet = gritznovaDiagnosticRows_(tenant, name);
    if (!sheet.exists) return;
    references[name].forEach(field => {
      if (!sheet.headers.includes(field)) return;
      ids.forEach(id => {
        const count = sheet.rows.filter(row => String(row[field] || '') === id).length;
        if (count) result[id][name + '.' + field] = count;
      });
    });
  });
  return result;
}
