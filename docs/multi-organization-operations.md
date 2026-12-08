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
