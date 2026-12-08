# Multi-organization operations (Phase A)

TeamPulse uses one private Master spreadsheet for organization metadata, email routing, platform administration, audit events, and session lookup. Each Active organization has a separate spreadsheet for its existing TeamPulse records. Apps Script resolves the organization from the server-side email registry for email-based entry points and from the hashed session lookup for authenticated requests. The browser-supplied `organizationId` is ignored.

`setupMaster()` creates the five required tabs and validates their exact header rows on every run. If a tab already exists with different headers, it stops without changing that tab. `SPREADSHEET_ID` remains the existing company spreadsheet ID; `MASTER_SPREADSHEET_ID` must identify a different spreadsheet.

## TEST Script Properties

Set these only in the separately approved TEST Apps Script project:

| Property | Use |
| --- | --- |
| `MASTER_SPREADSHEET_ID` | ID of the TEST-only Master spreadsheet. Must not equal `SPREADSHEET_ID`. |
| `TEST_RESOURCE_ALLOWLIST` | JSON object with exactly `scriptId`, `masterSpreadsheetId`, and `organizationSpreadsheetIds`. Include only the TEST Apps Script project ID, TEST Master ID, and TEST tenant spreadsheet IDs. |
| `SPREADSHEET_ID` | The existing TEST tenant spreadsheet ID used as the source for organization #1 migration. |
| `ADMIN_EMAIL` | Existing tenant Admin email used by the existing owner setup and password-recovery maintenance functions. |
| `PLATFORM_ADMIN_EMAIL` | Email for the initial Platform Admin. |
| `PLATFORM_ADMIN_INITIAL_PASSWORD` | Temporary initial password. `provisionPlatformAdminRun()` validates it, stores a salted bcrypt hash, then deletes this property in `finally`, including on failure. |

`TEST_RESOURCE_ALLOWLIST` example (replace every placeholder with TEST-only IDs):

```json
{"scriptId":"TEST_APPS_SCRIPT_ID","masterSpreadsheetId":"TEST_MASTER_SHEET_ID","organizationSpreadsheetIds":["TEST_ORG1_SHEET_ID","TEST_ORG2_SHEET_ID"]}
```

Keep existing tenant properties such as `PASSWORD_RESET_SECRET` and any other service configuration already required by the TEST project. Do not put a password, ID, or other secret in source code, a spreadsheet row, a log, or Git.

## TEST setup sequence

1. Create a TEST Master spreadsheet and separate TEST tenant spreadsheets. Do not use live spreadsheet IDs.
2. In the TEST Apps Script project, set `MASTER_SPREADSHEET_ID`, the TEST-only `TEST_RESOURCE_ALLOWLIST`, the existing TEST `SPREADSHEET_ID`, and `ADMIN_EMAIL`. Add `PLATFORM_ADMIN_EMAIL` and a temporary `PLATFORM_ADMIN_INITIAL_PASSWORD` when ready to provision the platform account.
3. In this repository, run `npm run build`. Open the generated local file `deployment/Code.gs` and copy its complete contents into the TEST project's `Code.gs`. The generated file combines `Bcrypt.gs`, `Master.gs`, `Code.gs`, and `Auth.gs`; do not add separate copies of those files to the same Apps Script project. Copy generated `deployment/Index.html` into an Apps Script HTML file named `Index` if the TEST project serves the frontend.
4. Save the project. Select `setupMaster` in the Apps Script function list and run it. Review the authorization prompt and confirm the project is configured for TEST resources before authorizing it. The function creates `Organizations`, `OrgUsers`, `PlatformAdmins`, `PlatformAudit`, and `TenantSessions`, or stops on any incompatible existing headers.
5. Run `migrateExistingCompanyToOrg1(true)` in the Apps Script editor. This is a read-only dry run. Confirm `blocked` is `false`, the organization row points to the TEST tenant ID, and the user rows match the expected email list.
6. Only after separately reviewing the dry-run report, run `migrateExistingCompanyToOrg1(false)` to write the Master organization and email registry rows. It does not move or alter tenant rows.
7. To provision the Platform Admin, set the two Platform Admin properties above, then run `provisionPlatformAdminRun()` from the editor. It returns only the created email and deletes the temporary password property in a `finally` block, including when validation or the spreadsheet write fails. If it fails, enter a new temporary property value before retrying. There is no web setup page.

8. If and when the migration phase is separately approved, use the function dropdown: run `migrateDryRun()` and review its report; then run `migrateApply()` within 30 minutes. The dry run makes no spreadsheet writes; it stores a short-lived Script Cache preflight marker for the exact Master ID, source tenant ID, Apps Script project ID, and TEST allowlist. Apply fails closed if the marker is missing, expired, or the IDs/configuration changed. `migrateExistingCompanyToOrg1()` also defaults to a dry run when called with no argument.

## TEST manifest

Copy the complete generated `deployment/appsscript.json` into the TEST Apps Script project after enabling the manifest in Project Settings. It sets V8, `Asia/Kolkata`, Stackdriver exception logging, and the web app settings (`ANYONE_ANONYMOUS`, `USER_DEPLOYING`). Its OAuth scopes are:

- `https://www.googleapis.com/auth/spreadsheets`
- `https://www.googleapis.com/auth/script.send_mail`
- `https://www.googleapis.com/auth/script.scriptapp`
- `https://www.googleapis.com/auth/script.external_request`
- `https://www.googleapis.com/auth/userinfo.email`

This Phase A implementation has no deployment or live Google changes performed by the local build. TEST setup, migration, and execution must be separately approved before any Google access.

## Migration report and rollback

The dry-run return object has this shape:

```json
{
  "dryRun": true,
  "blocked": false,
  "duplicates": [],
  "conflicts": [],
  "organizationRows": [{"organizationId":"org-1","name":"…","spreadsheetId":"TEST_ORG1_SHEET_ID"}],
  "userRows": [{"email":"person@example.test","organizationId":"org-1","createdAt":"…"}],
  "tenantSessionRows": [{"tokenHash":"…","organizationId":"org-1","expires":"…","createdAt":"…","kind":"session"}],
  "writeCount": 3,
  "masterSpreadsheetId": "TEST_MASTER_SHEET_ID",
  "sourceSpreadsheetId": "TEST_ORG1_SHEET_ID",
  "tenantRowsMoved": 0,
  "tenantRowsModified": 0
}
```

The actual rows include every `Organizations` field, each planned `OrgUsers` field, and hashes for still-valid existing sessions so the migration can preserve those sessions without copying bearer tokens. The report does not include passwords or password hashes. Duplicate tenant emails, existing email mappings, and conflicting session mappings appear in `duplicates` or `conflicts`; the report then sets `blocked: true`, returns no planned writes, and an apply call refuses to proceed. The dry run opens sheets for reading only.

The migration rollback is registry-only: stop using the new Apps Script version, restore the prior code version, then remove only the `org-1` row and its `OrgUsers` / `TenantSessions` rows from the TEST Master spreadsheet if they were created by this migration. Keep the tenant spreadsheet and its rows intact. No tenant rows are moved, renamed, or deleted by this migration. Preserve a copy of the Master registry before applying it so the exact registry changes can be reviewed and reversed.

## Operational risk

The existing `LockService.getScriptLock()` is project-wide. API actions and the scheduled notification job that acquire it serialize work across all organizations. A slow organization can delay work for the others. This is documented for later capacity work; Phase A keeps the existing lock behavior.

## Phase B: public organization registration and approval

The production frontend uses real Apps Script actions. The registration demo and mock Super Admin are compiled only by the separate `npm run build:demo` mode; `npm run build` is the real build and does not invoke those mock flows. Keep the current `vite.config.js` build `envDir:false` behavior so neither build reads `.env` files.

### Script Properties

Keep the existing Phase A properties and add/retain these in the approved TEST project:

| Property | Purpose |
| --- | --- |
| `MASTER_SPREADSHEET_ID` | TEST Master spreadsheet ID. |
| `SPREADSHEET_ID` | Existing TEST Org1 ID only; it must differ from Master. New organizations never submit or set a spreadsheet ID. |
| `ADMIN_EMAIL` | Existing Org1 administrative setup property. |
| `PLATFORM_ADMIN_EMAIL` | Platform Admin login email. |
| `PLATFORM_ADMIN_INITIAL_PASSWORD` | Temporary only; run `provisionPlatformAdminRun()` once. The function stores a salted hash and removes this property in `finally`. |
| `TEST_RESOURCE_ALLOWLIST` | Exact TEST `scriptId`, TEST Master ID, and any pre-existing TEST tenant IDs. Platform-created tenant spreadsheets are admitted only after their organization registry and private provisioning record are complete and their file is verified inside `TeamPulse Organizations`. Never put a caller-supplied ID here. |
| `ORGANIZATIONS_FOLDER_ID` | Created and stored automatically on the first successful approval; do not set manually. |

The manifest needs `spreadsheets`, `drive`, `script.send_mail`, `script.scriptapp`, `script.external_request`, and `userinfo.email` OAuth scopes. `DriveApp` creates/finds the platform folder and moves/verifies platform-created spreadsheets. `SpreadsheetApp.create()` and the existing tenant setup need spreadsheet access. Mail sends OTP and lifecycle notices.

### TEST setup and manual flow

1. Build locally with `npm run build`. Do not use `npm run build:demo` for real registration or platform administration.
2. Copy the complete generated `deployment/Code.gs`, `deployment/Index.html`, and `deployment/appsscript.json` to the TEST Apps Script project. The generated `Code.gs` contains `Platform.gs`. Run `setupMaster()`; it preserves the five Phase A tabs and adds `PlatformSessions`, `RegistrationRecords`, and `OrganizationPlans`, validating all known headers before use.
3. Ensure `PLATFORM_ADMIN_EMAIL` is set and provision the Platform Admin with `PLATFORM_ADMIN_INITIAL_PASSWORD` plus `provisionPlatformAdminRun()` if not already provisioned. The temporary password property is deleted even if provisioning errors; re-enter a new temporary value only to retry.
4. Open the TEST web app at `/register-company`. Fill in company name, industry, size, company email, phone, address, country, timezone, admin name/designation/email, password and terms consent. Do not enter a spreadsheet ID. A selected PNG/JPG/WebP is decoded, compressed to a small WebP/JPEG image in the browser, and checked against the 28 KiB client request ceiling. If it cannot fit, remove it and submit without a logo. The server independently enforces the request and image signatures. SVG is rejected.
5. Submit to request an email OTP. The OTP is stored only as a salted digest, expires after 10 minutes, and allows at most five attempts. Resend is limited to one per minute and five total sends per registration. A neutral response is used when an address is already registered. No `Organizations` row or tenant spreadsheet exists before verification.
6. Verify the OTP. Confirm a `Pending` row appears in Master `Organizations`; the private `RegistrationRecords` tab contains only the admin password hash, OTP digest/state, company registration metadata, and provisioning recovery state. `OrgUsers` is not populated until approval.
7. Open `/super-admin`. Without a valid platform session the page shows **Not authorized** and a Platform Admin sign-in form. Sign in with the provisioned Platform Admin. Platform sessions are stored separately from tenant sessions and are never resolved as tenant sessions.
8. Review the Pending company and choose **Approve**. The server creates or recovers one spreadsheet named `TeamPulse - <company>` inside `TeamPulse Organizations`, runs the tenant schema setup, creates the first active Admin and credential by moving the stored password hash unchanged, registers the Admin email in `OrgUsers`, stores the created spreadsheet ID in Master `Organizations`, marks the organization Active, and sends an approval email. No spreadsheet ID field is exposed to the registration browser.
9. Confirm there is exactly one spreadsheet for the registration in `TeamPulse Organizations`, `Organizations` shows Active with its created ID, `OrgUsers` maps the admin to that organization, and the tenant contains the Admin profile and hash credential. Sign in as that Admin and verify ordinary tenant actions use that organization. Register/approve a second distinct TEST organization and verify its data remains isolated.
10. Exercise Reject (reason of at least 10 non-space characters), Active→Suspended (reason required), and Suspended→Active. Rejected is final. Suspension expires Master tenant-session indexes, so restoring Active does not revive old sessions.

Approvals use the project Script Lock and a private provisioning marker. The spreadsheet is first created with a deterministic temporary name containing the organization provisioning key, then moved into the managed folder, marked, and renamed to the exact public name. A retry searches the exact marker/temporary name and resumes setup; it does not create a second sheet. The tenant remains Pending until schema, Admin credential, and `OrgUsers` steps succeed. Provisioning errors are recorded privately and approval can be retried. The final status write requires a nonempty spreadsheet ID. The TEST dynamic allowlist accepts no arbitrary browser ID: the Active registry row, completed registration record, platform ownership marker, exact company-derived name, and managed Drive folder must all agree.

`listOrganizations`, `getOrganization`, and `listPlatformAudit` return Master registry data and counts derived only from `OrgUsers`; they never read tenant business rows. Every protected platform request validates a Platform Admin session on the server and records audit activity. `approveOrganization`, `rejectOrganization`, `suspendOrganization`, `activateOrganization`, and plan updates are server-side actions, not client authorization checks.
