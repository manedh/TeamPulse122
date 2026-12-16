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
| `ORGANIZATIONS_FOLDER_ID` | No longer used. Each registration's `RegistrationRecords.organizationFolderId` is the authoritative folder ID. |

The manifest uses `spreadsheets`, `drive.file`, `script.send_mail`, `script.scriptapp`, `script.external_request`, and `userinfo.email`. It also enables the Advanced Drive Service v3 (`Drive`). Provisioning calls `Drive.Files.create`, `Drive.Files.get`, and `Drive.Files.update` with stored IDs; it does not search Drive by name. The existing code creates the spreadsheet with `SpreadsheetApp.create()`, then immediately saves its ID in `RegistrationRecords` and `Organizations`; the spreadsheet service is covered by `spreadsheets`.

`drive.file` is the intended least-scope design because Advanced Drive is used only to create the managed folder and inspect/move the spreadsheet created by this script. This is a design expectation, not a verified Apps Script authorization result: local mocks cannot prove that the TEST deployment treats a `SpreadsheetApp.create()` file as accessible to Advanced Drive under `drive.file`. Verify folder creation, file metadata reads, and moving the created spreadsheet in the isolated TEST project before relying on the narrower scope. If those ID-scoped calls fail authorization, do not silently widen access; pause and review the exact required scope. The full `drive` scope is broad: it grants management of all Drive files visible to the script owner, and should be treated as a security risk if a TEST verification shows it is unavoidable.

### TEST setup and manual flow

1. Build locally with `npm run build`. Do not use `npm run build:demo` for real registration or platform administration.
2. Copy the complete generated `deployment/Code.gs`, `deployment/Index.html`, and `deployment/appsscript.json` to the TEST Apps Script project. The generated `Code.gs` contains `Platform.gs`. Confirm the Advanced Drive Service v3 is enabled in the Apps Script project (and in its linked Cloud project if Apps Script asks). Run `setupMaster()`; it preserves the five Phase A tabs and adds `PlatformSessions`, `RegistrationRecords`, and `OrganizationPlans`, validating all known headers before use. For the exact earlier Phase B `RegistrationRecords` header, it appends the new `organizationFolderId` column; other incompatible headers still fail closed.
3. Ensure `PLATFORM_ADMIN_EMAIL` is set and provision the Platform Admin with `PLATFORM_ADMIN_INITIAL_PASSWORD` plus `provisionPlatformAdminRun()` if not already provisioned. The temporary password property is deleted even if provisioning errors; re-enter a new temporary value only to retry.
4. Open the TEST web app at `/register-company`. Fill in company name, industry, size, company email, phone, address, country, timezone, admin name/designation/email, password and terms consent. Do not enter a spreadsheet ID. A selected PNG/JPG/WebP is decoded, compressed to a small WebP/JPEG image in the browser, and checked against the 28 KiB client request ceiling. If it cannot fit, remove it and submit without a logo. The server independently enforces the request and image signatures. SVG is rejected.
5. Submit to request an email OTP. The OTP is stored only as a salted digest, expires after 10 minutes, and allows at most five attempts. Resend is limited to one per minute and five total sends per registration. A neutral response is used when an address is already registered. No `Organizations` row or tenant spreadsheet exists before verification.
6. Verify the OTP. Confirm a `Pending` row appears in Master `Organizations`; the private `RegistrationRecords` tab contains only the admin password hash, OTP digest/state, company registration metadata, and provisioning recovery state. `OrgUsers` is not populated until approval.
7. Open `/super-admin`. Without a valid platform session the page shows **Not authorized** and a Platform Admin sign-in form. Sign in with the provisioned Platform Admin. Platform sessions are stored separately from tenant sessions and are never resolved as tenant sessions.
8. Review the Pending company and choose **Approve**. The server resumes the registry state machine (`Reserved`, `FolderCreated`, `SpreadsheetCreated`, `FolderVerified`, `SetupDone`, `AdminCreated`, `OrgUsersWritten`, `Active`). The folder and spreadsheet IDs are saved in the private `RegistrationRecords` row and used for retries. Tenant schema setup, Admin employee/credential creation, and `OrgUsers` registration are idempotent; the existing password hash is copied unchanged. The organization becomes Active only after the spreadsheet, folder, setup, Admin, and `OrgUsers` steps are complete. No spreadsheet ID field is exposed to the registration browser.
9. Confirm there is exactly one spreadsheet for the registration in `TeamPulse Organizations`, `Organizations` shows Active with its created ID, `OrgUsers` maps the admin to that organization, and the tenant contains the Admin profile and hash credential. Sign in as that Admin and verify ordinary tenant actions use that organization. Register/approve a second distinct TEST organization and verify its data remains isolated.
10. Exercise Reject (reason of at least 10 non-space characters), Active→Suspended (reason required), and Suspended→Active. Rejected is final. Suspension expires Master tenant-session indexes, so restoring Active does not revive old sessions.

Approvals use the project Script Lock and a private provisioning marker. Once `SpreadsheetApp.create()` returns, its ID is immediately written to the registration row; the organization row then receives the same ID. Drive metadata is subsequently verified and updated by ID only. Retries use the persisted state and IDs; they do not search Drive by name. Provisioning errors are recorded privately and approval can be retried. The final Active write requires a nonempty spreadsheet ID and the `OrgUsersWritten` state. The TEST dynamic allowlist accepts no arbitrary browser ID: the Active registry row, `Active` provisioning record, matching spreadsheet ID, marker/name, and stored managed-folder ID must all agree.

There is an unavoidable non-atomic boundary in the current `SpreadsheetApp.create()` flow: if Apps Script is terminated after Google creates the spreadsheet but before the immediately following Master write stores the returned ID, a retry has no ID to reopen and could create another spreadsheet. Local interruption tests cover every persisted state checkpoint, including immediately after the ID is saved, but cannot eliminate or honestly simulate that API-return-to-Master-write gap. A strict no-orphan guarantee would require preallocating a Drive file ID and creating the spreadsheet through an API that honors that ID, which would replace the `SpreadsheetApp.create()` requirement and must be approved separately. This limitation is not resolved by the state machine.

`listOrganizations`, `getOrganization`, and `listPlatformAudit` return Master registry data and counts derived only from `OrgUsers`; they never read tenant business rows. Every protected platform request validates a Platform Admin session on the server and records audit activity. `approveOrganization`, `rejectOrganization`, `suspendOrganization`, `activateOrganization`, and plan updates are server-side actions, not client authorization checks.

### Google Meet setup for each organization

Approval creates a distinct secondary calendar for each organization, then creates the Morning and EOD recurring events on that calendar. No calendar-ID mapping is required for new organizations. The authorized Apps Script deployment user creates and owns these calendars; this is **not** organization-specific Google authorization or organization-owned calendars. Calendar IDs are persisted in each tenant's `settings` sheet, and each meeting row persists its Calendar event ID, URL, organizer calendar ID, guest snapshot, and provisioning state. Existing `MEETING_CALENDAR_IDS` entries and saved meeting calendar IDs remain supported and are adopted into tenant settings. Conflicting stored IDs fail closed for reconciliation instead of silently moving events.

1. Use only an isolated TEST Apps Script project and TEST organizations until the test phase is separately approved. Before any Google resource access, require `TEST_RESOURCE_ALLOWLIST` to contain the exact TEST project, Master spreadsheet, and tenant spreadsheet IDs.
2. In the Apps Script editor, open **Services → Add a service** and add **Google Calendar API v3** (`Calendar`). If using a standard Google Cloud project, enable **Google Calendar API** in the linked Cloud project too. The manifest requires `calendar.calendars` to create secondary calendars, `calendar.calendarlist.readonly` to recover calendars by a stable marker, and `calendar.events` to create/update/delete meeting events. Apps Script obtains the OAuth consent for the account that runs the script. [Advanced Calendar service](https://developers.google.com/apps-script/advanced/calendar), [Calendar API scopes](https://developers.google.com/workspace/calendar/api/auth).
3. Confirm the web-app deployment is configured to **Execute as: User deploying the web app**. Run `retryAllOrganizationMeetings_()` manually from the editor while signed in as that deployment owner and accept the requested Calendar scopes. The Calendar API makes that authenticated user the data owner of every secondary calendar created by `Calendars.insert`; the separate calendars isolate organization events but do not give each organization separate ownership. Do not use a service account as the calendar owner. [Calendars.insert](https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert).
4. Do not add a new `MEETING_CALENDAR_IDS` map for new organizations. For an existing mapped organization, preserve the current property and confirm that its ID agrees with the tenant's saved meeting calendar. Only retain/update this property for legacy/manual calendars; do not reassign a calendar after events exist without an explicit migration plan.
5. Run `installNotificationSchedule_()` once as the deployment owner if its five-minute schedule is not already installed. That existing schedule retries incomplete provisioning and guest synchronization; it also runs the repository's existing scheduled work. Approval provisions immediately when authorization is available. If Calendar authorization is pending, retries continue after the owner authorizes the project.
6. In the TEST tenant sheet, verify `settings.meetingCalendarId` and two `meetings` rows with distinct event IDs and Google Meet URLs, matching `organizerCalendarId`, active status, and the active employee guest list. In Calendar, verify the actual events and organizer. Calendar conference creation is asynchronous, so `PENDING_CONFERENCE` is retried before a link is considered active. [Create events and conference data](https://developers.google.com/workspace/calendar/api/guides/create-events).
7. Add an active TEST employee and confirm both Calendar guest lists update. Deactivate that account and confirm both guest lists remove it. Repeat with a second TEST organization at the same times; verify different calendar IDs and distinct Meet URLs, while recognizing both calendars have the same deployment-owner account as data owner.
8. TeamPulse authorization controls who can retrieve a meeting configuration and link from the app. Calendar event privacy and guest permissions are set by the backend, but they do not enforce Meet host-level join restrictions. In each Google Calendar event, set **Video call options → Host controls → Meeting access → Restricted** if only invitees/hosts should be able to join. This control is external to TeamPulse and availability depends on the organizer's Google Workspace account. Confirm actual join behavior with TEST accounts.
9. To use distinct organization-owned calendars, replace deployment-owner authorization with an explicitly approved organization OAuth flow or Workspace domain-wide delegation. Each organization must authorize the application or its administrator must authorize delegated access; do not describe the current deployment-owner calendars as organization-owned.

Local automated tests mock Calendar methods. They verify the integration request shape, persistence, retry behavior, role checks, guest synchronization, and tenant routing, but do not prove live OAuth consent, real calendar ownership, Meet link generation, invitation delivery, Meet restrictions, or simultaneous live calls. Do not run these steps against production without separate approval.

#### Source migration and TEST deployment sequence

1. Run `npm test` and `npm run build` locally. The build generates `deployment/Code.gs`, `deployment/appsscript.json`, `deployment/Index.html`, and `deployment/InvitationBootstrap.html`; it does not contact Google or deploy.
2. In the separately approved isolated TEST Apps Script project, install those generated files and retain the current script's other required scopes/services. Do not use `AppsScript_Backup/`, rerun initial-admin `setup()`, reset a spreadsheet, or copy production identifiers into TEST.
3. Existing tenant meeting sheets are migrated additively: `organizerCalendarId` is appended if the prior supported meeting header is present. The existing `settings` sheet stores `meetingCalendarId` and the provisioning marker. Existing mapping properties and meeting time/title/day settings remain intact. Morning/EOD department restrictions are cleared because those two meetings are organization-wide. Legacy events on `primary` are removed only after the replacement event returns a Meet URL. Conflicting saved calendar IDs stay pending for explicit reconciliation.
4. Set `TEST_RESOURCE_ALLOWLIST` to the exact TEST Apps Script project, Master workbook, and tenant workbook IDs before running any TEST provisioning. Sign in as the account that will own the Apps Script deployment, run `retryAllOrganizationMeetings_()`, and accept the Calendar scopes. Then run `installNotificationSchedule_()` once if its trigger is missing.
5. Validate a new TEST organization approval, a legacy active TEST tenant, retry after an ambiguous Calendar response, Meeting Save followed by reload and a new login, HR/employee read-only access, active guest addition/removal, disabled event cancellation, and two organizations at overlapping times. In Calendar, independently check the actual owner, guests, URLs, and host access settings.
6. Only after separate deployment approval, create a new version of the existing TEST web app and update its deployment. Preserve **Execute as: User deploying the web app** and the existing access option. For a production rollout, repeat the review and migration plan with separately authorized production resources; no production deployment is authorized by this task. Deploy the frontend only after Apps Script is available, keeping the existing server-only `APPS_SCRIPT_URL` target.

Calendar event IDs are persisted before event insertion so retry uses the same ID; event creation uses Calendar's client-supplied event ID support. Calendar creation has no equivalent API idempotency key. The stable description marker and pre-insert provisioning record recover a created calendar after a lost response. If a Calendar create request has an ambiguous failure and the marker cannot be found, the code leaves it pending rather than blindly creating another calendar; that case requires operator reconciliation to preserve the no-duplicate guarantee.
