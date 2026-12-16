# TeamPulse local QA continuation report

**Run date:** 2026-12-14  
**Result:** Local interactive browser testing completed. All supported QA fixture operations passed. Live integrations were not contacted.

## Environment and safety

- Browser: existing TeamPulse localhost session at `http://localhost:5173/`.
- Backend: isolated mock API at `127.0.0.1:4179`.
- Tenant: `TeamPulse QA Demo`.
- Email: local captured mail only. No production email was sent.
- Google Apps Script, Google Sheets, Calendar, Meet, and the Vercel URL were not accessed.
- No existing organization or Google resource was changed. No setup, migration, cleanup, commit, push, or deployment ran.
- Location tests used a synthetic browser geolocation override. They do not verify a physical device or live GPS.

## Browser results

| ID | Module | Scenario and observed result | Status | Evidence |
|---|---|---|---|---|
| BROWSER-EMP-01 | Employee Management | Created, read, updated, and deleted a disposable QA employee. | Pass | `11`–`13-employee-crud-*.png` |
| BROWSER-PROJ-01 | Projects | Created, updated, and deleted a temporary project; the existing QA project remained. | Pass | `51`–`53-project-crud-*.png` |
| BROWSER-TASK-01 | Tasks | Created and edited a QA task, changed status, and deleted the task. | Pass | `15-task-created.png`, `16-task-updated.png`, `54-task-crud-deleted.png` |
| BROWSER-ATT-01 | Attendance and location | Synthetic-coordinate punch-in/out and attendance correction create/update/delete passed. | Pass | `32`–`38-*.png` |
| BROWSER-LEAVE-01 | Leave | Created/edited a QA request, deleted a second pending request, approved the first, and verified the CSV row. | Pass | `26`–`31-*.png`, `leave-report.csv` |
| BROWSER-MSG-01 | Messages | Sent a message to a QA employee and read it in the conversation. Edit/delete controls are not exposed in this UI. | Pass | `19-message-created.png` |
| BROWSER-NOTIF-01 | Notifications | Marked eight QA-generated notices read and cleared them; inbox showed empty state. | Pass | `48`–`50-notifications-*.png` |
| BROWSER-ANN-01 | Announcements | Created, edited, and deleted a QA announcement. | Pass | `20`–`22-announcement-*.png` |
| BROWSER-DWR-01 | Daily Work Reports | Created and updated a QA report, restored its original text, and exported Excel. No delete control is exposed. | Pass | `17`, `18`, `55`, `56` screenshots; `TeamPulse-work-report-2026-10.xlsx` |
| BROWSER-SET-01 | Branding, theme, profile | Saved/restored a QA palette, toggled light/dark theme, updated/restored profile details. | Pass | `44`–`47-*.png` |
| BROWSER-MTG-01 | Meeting configuration | Created, edited, disabled, and deleted a custom fixture; Morning/EOD defaults remained. The saved Meet URL was not opened. | Pass | `39`–`42-meeting-*.png` |
| BROWSER-EXPORT-01 | Reports and exports | Daily report Excel, attendance Excel, and leave CSV downloaded locally; CSV header and approved QA row were checked. | Pass | `TeamPulse-work-report-2026-10.xlsx`, `attendance-all-employees-all-dates.xlsx`, `leave-report.csv` |
| BROWSER-ISO-01 | Tenant isolation | A forged browser organization ID was ignored and QA employee/attendance counts stayed unchanged. This local run had one tenant, so a second-tenant browser comparison was unavailable. | Pass | Full-suite two-organization isolation test also passed. |
| AUTOMATED-INV-01 | Invitation storage retry | Fault injection after OrgUsers mapping, employee, credential, invitation-status, and audit writes left no partial records; retry created one consistent set. Pre-existing OrgUsers mapping was preserved. | Pass | `tests/invitations.test.mjs` rollback/retry tests |
| BLOCKED-GPS-01 | Physical GPS | Real device accuracy and location were not checked; synthetic coordinates only. | Blocked | `33-location-punch-in.png`, `35-location-punch-out.png` |
| BLOCKED-GOOGLE-01 | Live services | Production email, Apps Script, Sheets, Calendar, and Meet were not contacted under localhost-only restrictions. | Blocked | No live-service evidence exists. |

The complete machine-readable report, including expected results, actual results, root cause, severity, and recommended action for each case, is in [continued-testing-report.json](continued-testing-report.json).

## Verified bug and local fix

Invitation acceptance previously wrote to multiple Sheets sequentially. A storage exception after one or more successful writes could leave an employee, credential, OrgUsers mapping, or audit row partially committed while the invitation could no longer be retried cleanly.

The local Apps Script source now records the original invitation, allocates IDs before writes, and compensates only the rows created during the failed attempt. Rollback restores the original invitation and removes a newly created OrgUsers mapping only when no mapping existed before acceptance. Fault injection verified all five storage boundaries and safe retry without duplicate records.

Relevant source and tests:

- `apps-script/Auth.gs`
- `apps-script/Master.gs`
- `tests/invitations.test.mjs`
- Generated local bundle: `deployment/Code.gs`

No Apps Script project was updated.

## Automated verification and artifacts

- `npm test`: **545 passed, 0 failed**. This preserves the 543-test baseline and includes two additional invitation rollback regression tests.
- `npm run build`: **passed**; regenerated Vite output and local Apps Script artifacts (`deployment/Code.gs`, `deployment/Index.html`, and `deployment/InvitationBootstrap.html`).
- `git diff --check`: **passed** (exit code 0; Git printed line-ending normalization notices only).
- Deployment artifacts are local only. Nothing was deployed, committed, or pushed.

## QA fixture cleanup state

The temporary employee, temporary project, task, second pending leave request, announcement, custom meeting, attendance correction, and generated notifications were removed or cleared after verification. The local QA organization retains its pre-existing dummy accounts, the approved QA leave sample, the report fixture, and the QA message fixture. These records exist only in the local mock workspace.

## Release steps (not performed)

1. Review the current uncommitted diff and this report.
2. After separate approval, copy the generated Apps Script bundle and HTML files into the authorized TEST Apps Script project, then verify with that project's TEST-only resource allowlist.
3. After separate approval, deploy the Vercel frontend through the approved deployment pipeline.
4. Run invitation acceptance/retry, tenant isolation, and mail delivery against authorized TEST resources. Do not treat this local mock run as live-service verification.
