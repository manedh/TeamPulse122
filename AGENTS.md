# TeamPulse repository safety rules

## Required task workflow

- Never open, print, or edit `.env.local` or any `.env` file.
- Never touch a live Apps Script project or live spreadsheet. Never push, deploy, or publish.
- Do not use Google access unless the user approves a TEST step; TEST access must use the TEST-only ID allowlist.
- Preserve the navy/pink theme, original login layout and “Forgot password?”, and the existing company's data.
- Never trust an organizationId from the browser. Derive it from the server-side session and fail closed.
- Commit locally only on `feature/real-multi-org-backend`. After each task run `npm test` and `npm run build`, report exact results, then stop and wait.

## Scope and source of truth

- Work only in this TeamPulse repository and on the user's current branch. Do not create another branch unless explicitly asked.
- `apps-script/` is the Apps Script source of truth. `deployment/Code.gs` is generated; edit the source files and regenerate the bundle. Ignore `AppsScript_Backup/`.
- Preserve the current product modules, navy/pink theme, login layout, and password-recovery entry unless the user explicitly asks for a change.

## Secrets and environment files

- Never open, read, print, copy, modify, or include `.env`, `.env.local`, or any other `.env*` file in logs, diffs, or commits.
- Do not put passwords, tokens, private keys, or live resource IDs in source, tests, documentation, spreadsheets, Git, or logs. Use runtime Script Properties for secrets.
- Keep password hashing, lockouts, session validation, expiry, and revocation at least as strong as the existing implementation.

## Google resources and deployment

- Do not access or modify any live Apps Script project or live spreadsheet.
- Do not use Google or other remote access unless the user separately approves that phase.
- Before any approved TEST access, require a TEST-only `TEST_RESOURCE_ALLOWLIST` that identifies the exact TEST Apps Script project, Master spreadsheet, and tenant spreadsheet IDs. Validate the current project and every spreadsheet ID against it; fail closed on missing or mismatched IDs.
- Never deploy or publish unless the user separately authorizes that action. Never push to a remote repository.
- Local builds and tests must not read environment files or access Google resources.

## Tenant isolation and phase gates

- Never trust a browser-supplied organization ID. Resolve tenant context only from the server-side session or another trusted server-side registry; fail closed when context is missing, invalid, or suspended.
- Reset request-scoped spreadsheet handles and caches between requests and organizations. Isolate scheduled-job failures by organization.
- Follow only the phase the user authorized. Do not start a later phase, perform remote TEST work, migrate data, or deploy without its separate approval.
- If a task says stop and wait, finish the requested local work, report its status, and wait for the next instruction.
