# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Two independent runtimes that monitor IIT Kharagpur's ERP CDC (Career Development Centre) notice board and job board:

1. **Chrome MV3 extension** (repo root, plain JS, no build step) — scrapes the logged-in user's ERP pages.
2. **`monitor-server/`** (Node.js, own `package.json`) — headless backend that logs into ERP itself (Puppeteer + IMAP OTP), polls the notice XML API, stores to SQLite, sends SMTP alerts and serves a dashboard.

They do **not** talk to each other: the extension has no server URL and the server never reads extension storage. Each has its own dedup/state.

There is no git repo, no test suite, no linter, and no bundler. Many root files are saved reference captures of ERP pages, not source: `*.har`, `*.mhtml`, `*.htm(l)`, `*_files/`, `CDC Notice Board Files/`, `CDC Job Board Files/`, `Notice_Board_Response.xml`, the `.xlsx` export, and the Chrome `.log`. Use them to learn ERP page/API structure; don't edit them, and avoid reading the large ones (`.har` 3–12 MB) in full — grep them.

## Commands

Extension: no build. Load unpacked at `chrome://extensions` (Developer mode) pointing at the repo root, and click reload after every edit. Content scripts only attach on page load, so also refresh the ERP tab. Debug via the ERP page console and the service-worker console; the popup/notices-view have "Debug Table" / "Debug Pipeline" buttons.

Server (run from `monitor-server/`):

```bash
npm install
npm start               # node server.js — express + cron, dashboard on :3000
npm run dev             # node --watch server.js
npm run login           # node auth.js --login  (log in / refresh data/cookies.json)
npm run import-cookies -- cookie.txt   # save a browser Cookie header as the ERP session (no password/OTP login)
npm run check           # node monitor.js --once  (single fetch/diff/alert cycle)
npm run test-email      # node notifier.js --test
pm2 start ecosystem.config.js    # or: docker compose up -d / systemd cdc-monitor.service
```

There are no tests, so there is no single-test command; verify with `npm run check` and the log at `monitor-server/data/monitor.log`. To exercise code without touching the real ERP session or DB, run the server with `PORT`, `DB_FILE`, `COOKIE_FILE` pointed at temp paths and `AUTO_RELOGIN=false` (otherwise startup with saved cookies triggers a check and, on expiry, an automated ERP login using `.env`).

Local setup notes: `better-sqlite3` is `^12` because 11.x has no prebuilt binary for Node 24 on Windows. Chrome HAR exports **strip cookies**, so a session can't be recovered from the `.har` files; copy the `Cookie` request header from DevTools instead.

## Extension architecture

- `background.js` (service worker, ~2000 lines) owns everything stateful: `chrome.alarms` polling (1–60 min), the first-run guard, dedup, notifications, badge, and the `chrome.runtime.onMessage` switch (`startMonitoring`, `checkNow`, `fetchFullNotices`, `getJobs`, `fetchJobsFromPage`, `fetchJobDetails`, `cleanupDuplicates`, `debug*`, …). UIs (`popup.js`, `notices-view.js`) are thin clients that message it and also listen to `chrome.storage` changes.
- **Notices** (`utils.js` + `content.js`, matched on `Notice.jsp`): the XML API is tried first and often fails (needs SSO cookies); the reliable path is the page fallback, where the worker injects `utils.js`/`content.js` with `chrome.scripting.executeScript` and messages `getNotices`.
- **Jobs** (`job-board.js` + `job-content.js`, matched on `TPStudent.jsp` and `IIT_ERP3/showmenu.htm`, `all_frames: true`): the job grid is `#grid37`. Content scripts run in an isolated world and can't see jqGrid state, so a `<script>` is injected into the page's main world, reads `jQuery('#grid37').jqGrid('getGridParam','data')`, and hands it back via a hidden DOM attribute. Per-job details come from `JnfMoreDet.jsp` (see `Job_More_Details_Page.mhtml`).
- Storage keys include `lastNotices` (Map-like) and `fullNoticesCache` in `chrome.storage.local`. Dedup key is `${noticeId}-${dateTime}`.
- `notices-view.js` (~100 KB) is the main dashboard UI; always null-check DOM elements (optional features have no matching HTML).

### Notice grid DOM gotcha (`#grid54`)

jqGrid hides columns `id`, `noticeby`, `upload`, `deactive` — they are **not in the DOM**. With `rownumbers: true`, cells are: 0 row#, 1 type, 2 category, 3 company, 4 notice (anchor with `ViewNotice('2025-2026','2548')`; full text is in the cell's `title` attribute, not its visible text), 5 datetime (`DD-MM-YYYY HH:MM`), 6 attachments, 7 view. `utils.js` follows this layout. **`FIX_SUMMARY.md` shows an older, shifted layout (types at `cells[2]`) and is stale**; `README.md` (v2.0, "no external APIs", email deprecated) and `DEBUG_CHECKLIST.md` (expects 86 notices) are also dated — the live board has ~2,495 notices. `.github/copilot-instructions.md` is the most accurate prose description of the extension.

## Server architecture (`monitor-server/`)

- `server.js` (~64 KB, dashboard HTML is embedded in it): Express routes `/api/status`, `/api/check`, `/api/monitor/start|stop`, `/api/session`, `/api/relogin`, `/api/notices`, `/api/notices/browse|filters|stats`, `/api/deadlines`, `/api/test-email`, page `/notices`, and an SSE stream `/api/events` fed by `CDCMonitor.onEvent` listeners. Cron interval from `CHECK_INTERVAL_MINUTES`.
- `monitor.js` `CDCMonitor.runOnce()`: verify session → `fetchNotices()` (jqGrid XML from `ERPMonitoring.htm`, `rows=500`) → `parseXMLNotices` → `db.isNoticeNew` → `upsertNotice` → SMTP alert → `markNoticeAlerted` → `checkDeadlines`. On session expiry it calls `_attemptRelogin` then `_retryFetchAfterRelogin`.
- First run seeds all existing notices as already-alerted (otherwise ~2,495 emails). Preserve this when touching the new-notice path.
- `auth.js` `AuthManager`: `login()` tries `automatedLogin()` (roll no → AJAX security question matched against `ERP_SECURITY_QA` → password → OTP read over IMAP from `OTP_SENDER` → sign in) and only falls back to `interactiveLogin()` when `HEADLESS=false`. Cookies persist in `data/cookies.json`; `authenticatedFetch` uses plain fetch with those cookies, not Puppeteer. `monitor-server/README.md` still describes the older manual-login-only flow.
- `db.js` (better-sqlite3, WAL): `notices` keyed by `unique_key` with `ON CONFLICT DO UPDATE`; `notice_date` is stored re-encoded as ISO `YYYY-MM-DD HH:MM:SS` so cross-year sorting works; separate `jobs` and `deadline_alerts` tables; `auth_state` key/value.
- **Two different "job" stores on the server.** The `jobs` table is only for deadline alerts: `checkDeadlines` regex-extracts deadlines from notice free text and upserts them there. The real job board lives in `job_listings` and is fed by the job modules below.
- **Job board** (`/jobs`, static page `public/jobs.html`): `job-service.js` `JobService` fetches the grid from `ERPMonitoring.htm?action=fetchData&jqqueryid=37` (the same endpoint as notices, grid id 37 instead of 54; returns every row regardless of `rows=`) and then one `JnfMoreDet.jsp?mode=jnfMoreDet&rollno=…&year=…&com_id=…&jnf_id=…` page per listing (3 concurrent, only for listings without details). `job-parser.js` holds the pure parsers (grid cell order: company, company details, PPT, designation, apply, CTC, currency, JD, application status, resume start, resume end, interview date, contract; detail pages are label/value `col-xs-3` rows). Listing key is `${year}-${comId}-${jnfId}`. `job-status.js` computes open/upcoming/closed from the resume window, interpreting ERP times as IST (+05:30). `job-export.js` builds the Excel file (fixed columns plus one column per detail label found). Endpoints: `GET /api/jobs`, `POST /api/jobs/refresh`, `GET /api/jobs/export.xlsx` (waits up to 90 s for missing details first), `POST /api/cookies` (loopback only, since the server may sit on a public IP). The cron tick refreshes jobs after the notice check. `public/jobs.html` renders ERP text only through its `esc()` helper; keep it that way.
- Config is `config.js` loading `.env` (see `.env.example`: `ERP_ROLLNO`, `ERP_PASSWORD`, `ERP_SECURITY_QA` as `Q1|A1,Q2|A2`, `IMAP_*`, `SMTP_*`, `ALERT_EMAIL`, `DEADLINE_ALERT_HOURS` default `24,6,1`, `AUTO_RELOGIN`, `HEADLESS`, `PORT`). Runtime state lives in `monitor-server/data/` (gitignored along with `.env`).

## Secrets and data handling

`monitor-server/.env` and `data/cookies.json` contain live ERP credentials, a mail app password and a session cookie. Don't read, print, or copy them into docs or commits; edit `.env.example` for new settings. The `.har` and `.mhtml` captures in the root were recorded from authenticated sessions and may contain cookies/tokens too, so don't paste their contents anywhere. The default roll number is hardcoded as a fallback in `config.js`.

## Prior context

`PROJECT_SUMMARY.md` and `CDC_Notice_and_Job_Board_PROJECT_SUMMARY.md` are resume-oriented write-ups; their architecture and deployment details (GCP VM `34.14.187.107:3000`, PM2 `max_memory_restart: 200M`) are accurate but the metrics/claims are marketing-flavoured. `.github/prompts/plan-jobBoardPlan.prompt.md` is an unfinished plan for the *extension's* `notices-view.js` (latest 20 jobs with details, full-details fetch before XLSX export); the server-side Job Board page above was built separately and does not touch the extension. `ERP_Job_Board.har` (the newest capture) is the source of the real job-list and detail responses the job parsers were verified against.
