# CDC Notice & Job Board Monitoring Platform

### Chrome Extension (MV3) + Node.js Headless Backend — IIT Kharagpur ERP

---

## 1. Project Title

**Automated CDC Notice & Job Board Monitoring System for IIT Kharagpur ERP**

---

## 2. One-line Impact Statement

Designed and deployed a dual-runtime monitoring platform (Chrome MV3 extension + cloud-hosted Node.js backend) that automates SSO + OTP-gated ERP login, continuously tracks 2,495+ placement notices, and delivers sub-5-minute latency email/desktop alerts with zero false-positive notification floods.

---

## 3. Problem Statement

IIT KGP's Career Development Centre notice board is gated behind a multi-step ERP SSO requiring roll number, dynamic security question, password, and email OTP — making automated monitoring technically difficult and time-sensitive notices easy to miss.

Manual page refreshes are rate-limited by session expiry, and no public API exists for structured notice data; consumption requires reverse-engineering the internal jqGrid XML endpoint and implementing authenticated scraping as a fallback.

First-time systems that naively treat all historical records as "new" emit notification bombs; without a first-run guard, 2,495+ email alerts fire on startup.

---

## 4. Technical Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│  CHROME EXTENSION (Manifest V3)                                  │
│                                                                  │
│  background.js (Service Worker)                                  │
│    ├── Chrome Alarms API  →  scheduled polling (1–60 min)        │
│    ├── XML/jqGrid API fetch  →  parseXMLNotices()                │
│    ├── page-scraping fallback  →  injects content.js / utils.js  │
│    ├── deduplication (Map keyed by noticeId-dateTime)            │
│    ├── first-run guard (isFirstRun flag in chrome.storage)       │
│    └── chrome.notifications / badge counter                      │
│                                                                  │
│  content.js + utils.js  (injected into Notice.jsp)               │
│    └── DOM extraction from #grid54 jqGrid table                  │
│                                                                  │
│  job-board.js + job-content.js  (injected into TPStudent.jsp)    │
│    └── jqGrid page-bridge extraction from #grid37                │
│                                                                  │
│  notices-view.js / popup.js / options.js                         │
│    └── Tabbed UI, search/filter, export, 30s auto-refresh        │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│  MONITOR-SERVER (Node.js on GCP VM: 34.14.187.107:3000)          │
│                                                                  │
│  server.js  (Express + node-cron)                                │
│    ├── REST API  ──  /api/notices/browse  (paginated, filtered)  │
│    ├── REST API  ──  /api/deadlines, /api/status, /api/relogin   │
│    └── SSE stream  ──  /api/events  (heartbeat every 30s)        │
│                                                                  │
│  monitor.js  →  fetch → parse → diff → alert → persist           │
│  auth.js     →  Puppeteer SSO automation + IMAP OTP reader        │
│  db.js       →  SQLite (WAL) — notices, jobs, deadline_alerts     │
│  notifier.js →  Nodemailer SMTP — new notice / deadline / session │
│  logger.js   →  Winston — console + rotating file logs            │
└──────────────────────────────────────────────────────────────────┘
```

**Data flow (server):**
`cron trigger → verifySession → authenticatedFetch(XML API) → parseXMLNotices → isNoticeNew(SQLite) → upsertNotice → sendNewNoticeAlert(SMTP) → markNoticeAlerted → checkDeadlines`

---

## 5. Tech Stack

| Tier                    | Technologies                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Languages**           | JavaScript (ES2022), HTML5, CSS3, SQL                                                                          |
| **Browser APIs**        | Chrome MV3: `alarms`, `storage.local/sync`, `notifications`, `scripting`, `tabs`, `action`                     |
| **Backend**             | Node.js 20, Express 4, node-cron 3                                                                             |
| **Headless Automation** | Puppeteer 23 (Chromium)                                                                                        |
| **Email I/O**           | `imap` 0.8 + `mailparser` (OTP ingestion), Nodemailer 8 (SMTP alerts)                                          |
| **Database**            | better-sqlite3 11 — WAL journal mode, indexed datetime sorting                                                 |
| **Logging**             | Winston 3 — colorized console + 5 MB rotating file logs                                                        |
| **Process Management**  | PM2 (`autorestart`, `max_memory_restart: 200M`), Docker Compose (`restart: unless-stopped`), systemd           |
| **Deployment**          | GCP Compute Engine (e2-small, Ubuntu 22.04, asia-south1-a), static external IP                                 |
| **DevX / Ops**          | `.env`-driven config, `npm run login` interactive auth CLI, `npm run test-email`, `npm run check` one-shot CLI |

---

## 6. Key Features

- **Dual-mode ingestion:** jqGrid XML API (primary, up to 500 records/request) with automatic fallback to live DOM extraction when the endpoint is auth-restricted or empty.
- **Fully automated 7-step ERP SSO login:** roll number entry, dynamic AJAX security question matching, password, OTP send, IMAP polling for OTP extraction (3s cadence, 120s timeout), Sign In, and SSO cookie capture for CDC sub-application.
- **First-run flood guard:** seeds all existing notices into SQLite and marks them alerted on first run, preventing notification bomb on historical data.
- **Deadline tracking:** regex multi-pattern extraction of resume deadlines from unstructured notice text, with graduated SMTP alerts at 24h, 6h, and 1h thresholds.
- **Live SSE dashboard:** server pushes typed events (`check_start`, `new_notices`, `session`, `relogin`, `check_error`, `heartbeat`) to every connected browser tab in real time.
- **Paginated Notice Board UI:** `/notices` dashboard with full-text search, type/category filters, sortable columns, pagination (`max: 100/page`), and "NEW" badge for sub-24h notices.
- **Auto re-login with retry:** detects session expiry from HTTP status codes or login-page HTML, triggers Puppeteer re-login, and retries the failed fetch cycle — no manual intervention required.
- **Chrome extension notice viewer:** tabbed UI for notices and jobs with 30s auto-refresh, storage mutation listeners, search/type filters, export to JSON/XLSX, and one-click duplicate cleanup.

---

## 7. Technical Highlights

### Algorithms & Data Structures

- **Deterministic deduplication key:** `${noticeId}-${dateTime}` ensures notices are idempotent across restarts; SQLite `ON CONFLICT(unique_key) DO UPDATE` merges content changes without duplicating rows.
- **ISO datetime re-encoding:** stored notices convert `DD-MM-YYYY HH:MM` → `YYYY-MM-DD HH:MM:SS` at write time, fixing lexicographic sort failures when comparing cross-year notices.
- **jqGrid page-bridge extraction (jobs):** content scripts live in an isolated world and cannot access page-scoped JavaScript; a dynamic `<script>` tag injected into the `<head>` runs in the main world, reads `jQuery('#grid37').jqGrid('getGridParam', 'data')`, serializes via a hidden DOM attribute, and is read back by the content script — bypassing the isolated world boundary.
- **Regex deadline parser:** `monitor.js` matches multiple date formats (`DD-MM-YYYY`, `YYYY-MM-DD`, `DD/MM/YYYY`) preceded by semantic anchors (`last date`, `deadline`, `end time`, `before`, `by`) to extract structured deadlines from free-text notices.

### Design Patterns

- **Observer/EventEmitter (SSE fanout):** `monitor.js` maintains a `_eventListeners[]` array; `server.js` registers per-connection listeners that write SSE frames; `req.on('close')` cleanly unsubscribes.
- **Strategy pattern (auth):** `monitor.js` calls `auth.authenticatedFetch()` without knowing the underlying session mechanism; `auth.js` injects cookies into `node-fetch` headers, and when expired, swaps in a fresh Puppeteer-generated session transparently.
- **Guard clause state machine (first-run):** `_stateLoaded` flag with polling spinloop (50 × 100ms) blocks all checks until `chrome.storage.local.get` resolves, eliminating race conditions that caused notification bombing.

### Scalability & Operability

- **WAL journal mode** in SQLite reduces write contention and enables non-blocking reads during monitoring cycles.
- **Indexed datetime column (`notice_date DESC`)** ensures O(log n) retrieval for the most common dashboard query pattern.
- **Rotating Winston logs** (5 MB × 3 files for info, 2 MB × 2 for errors) prevent unbound disk growth on long-running VM deployments.
- **PM2 `max_memory_restart: 200M`** bounds Puppeteer memory leaks from repeated browser launches.

---

## 8. Performance Metrics

| Metric                         | Value                          |
| ------------------------------ | ------------------------------ |
| Minimum check frequency        | 1 minute (Chrome alarm / cron) |
| Default check frequency        | Every 5 minutes                |
| API bulk fetch size            | 500 records/request            |
| Dashboard browse API cap       | 100 records/page               |
| OTP email polling cadence      | Every 3 seconds                |
| OTP fetch timeout              | 120 seconds                    |
| SSE heartbeat interval         | Every 30 seconds               |
| Extension UI auto-refresh      | Every 30 seconds               |
| Deadline alert thresholds      | 24h, 6h, 1h before deadline    |
| First-run DB seed (production) | 2,495 notices, 0 false alerts  |
| PM2 memory ceiling             | 200 MB (`max_memory_restart`)  |

---

## 9. Real-world Use Case

IIT KGP placement season runs ~8 months with dozens of companies posting daily notices and resume upload windows that close within hours. A student who misses the 1-hour deadline for a top-tier company loses their chance for that placement cycle. This platform runs unattended on a GCP VM, authenticates automatically on every session expiry, and sends an email alert within ≤5 minutes of a new notice or approaching deadline — removing the need to keep ERP tabs open or manually check throughout the day.

---

## 10. What Makes This Project Advanced

1. **Non-trivial authentication reverse-engineering:** ERP SSO uses a dynamic single-page form where the security question field is populated by AJAX after roll-number entry; automated login required mapping undocumented DOM IDs, event dispatch, and async OTP polling across an IMAP channel.
2. **Isolated world bridging in Chrome extensions:** The job extraction layer injects page-context scripts to read jqGrid internal state — a technique not covered by standard extension documentation and required to access all job rows, not just the currently visible grid page.
3. **Production-grade operability surface:** Dockerfile, Docker Compose, PM2 ecosystem config, and systemd unit ship together; the choice of deployment path does not require code changes.
4. **Correctness-first persistence design:** Three separate concerns (notice indexing, alert deduplication, deadline alert idempotency) are each modeled as distinct SQLite tables with independent write-once patterns, preventing double-alerting even after forced restarts or re-logins.
5. **Dual-runtime event model:** Bridge between Chrome's event-driven MV3 service worker (alarm-triggered, ephemeral) and Node.js's always-on SSE stream (connection-persistent) is designed cohesively despite fundamentally different execution models.

---

## 11. Future Improvements

- **Multi-channel notifications:** Route alerts to Telegram/Slack/WhatsApp using a pluggable notifier interface (Strategy pattern already in place in `notifier.js`).
- **Webhook / push subscriptions:** Allow other users to subscribe to specific company or notice-type alerts via a `/api/subscribe` endpoint with HMAC-signed webhook delivery.
- **Redis-backed cache layer:** Cache parsed XML responses to support multiple concurrent users without hammering the ERP endpoint.
- **Observability:** Expose a `/metrics` endpoint (Prometheus-compatible) tracking check latency, notice delta per cycle, and auth failure rates for Grafana dashboards.
- **CI/CD pipeline:** GitHub Actions workflow for lint, unit tests on `parseXMLNotices` / `_parseNoticeDate` / deadline regex, and Docker image build-push to GCR on merge.
- **Secure secret management:** Migrate `.env` credentials to GCP Secret Manager with IAM-scoped access, eliminating plaintext secrets on disk.
- **Session pooling:** Maintain multiple pre-authenticated Puppeteer sessions to reduce re-login latency during concurrent API requests.

---

## 12. Resume-Ready Bullet Points

- **Engineered** a production-deployed automated monitoring platform (Chrome MV3 + Node.js + SQLite on GCP) that seeds **2,495+ CDC placement notices** on first run and delivers email/desktop alerts within ≤5 minutes of new notice publication with zero false-positive notification flooding.

- **Automated** a 7-step ERP SSO login (roll number → dynamic security question → password → OTP send → **IMAP email polling** → OTP entry → session verification) using Puppeteer, enabling fully unattended headless operation with transparent auto-relogin on session expiry.

- **Designed** an idempotent dual-ingestion pipeline — jqGrid XML API (500 records/request) with automatic DOM fallback — using deterministic deduplication keys and `ON CONFLICT DO UPDATE` SQLite upserts, sustaining correctness across restarts and mid-session auth failures.

- **Implemented** an isolated-world page-bridge technique in the Chrome extension to read jqGrid JavaScript state (job listings in `#grid37`) from a content script, overcoming MV3's execution context isolation to extract complete job datasets including paginated rows invisible in the DOM.

- **Built** a real-time operational dashboard with Server-Sent Events (SSE), typed event streams (`new_notices`, `relogin`, `session`, `heartbeat` every 30s), paginated/searchable notice browse API, and regex-based deadline extraction with **3-threshold (24h/6h/1h) SMTP alerts**.

- **Deployed** on GCP Compute Engine with static IP, PM2 autorestart (200 MB cap), Docker Compose, and systemd support; implemented rotating Winston logs, WAL-mode SQLite, and `notice_date` ISO re-encoding to fix cross-year sort correctness on 2,000+ historical records.

---

## 13. Suggested Project Specialisation Tags

- `Backend Systems`
- `Browser Extension Engineering`
- `Automation & Headless Browser`
- `Web Scraping & Reverse Engineering`
- `Realtime Systems (SSE / Event Streaming)`
- `Cloud Deployment (GCP)`
- `DevOps & Process Management`
- `Reliability & Resilience Engineering`
- `Authentication Systems`

---

_No machine learning, training pipelines, or evaluation metrics are present in this codebase. All intelligence is rule-based (regex parsing, deterministic keying, state machine guards)._
