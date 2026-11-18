# CDC Notice & Job Board Monitoring Platform (Chrome Extension + Headless Backend)

> **Note (18 Nov 2026):** this summary describes v1 (the extension and the headless monitor, Jan–Mar 2026). The project has since become **CDC Board**, a crowd-synced web app with phone alerts used by 82 students; see [PROJECT_SUMMARY.md](PROJECT_SUMMARY.md) for the current platform.

## 1) Project Title

**CDC Notice & Job Board Monitoring Platform for IIT Kharagpur ERP**

## 2) One-line Impact Statement

Engineered a production-grade monitoring platform that automates ERP SSO + OTP login, continuously tracks notices/jobs, and delivers near-real-time alerts—validated on a live dataset of **2,495+ notices** with first-run alert suppression and duplicate-safe persistence.

## 3) Problem Statement

IIT KGP CDC notices and job updates are time-sensitive but manually checking ERP pages is repetitive, error-prone, and easy to miss under session expiry and OTP-gated authentication.
This project solves that by automating authenticated data collection, deadline detection, change detection, and alert delivery via browser and email channels.

## 4) Technical Architecture Overview

The system uses a dual-runtime architecture:

- **Client-side extension layer (Manifest V3):**
  - `background.js` service worker orchestrates scheduled polling, fallback extraction, deduplication, notifications, and storage sync.
  - `content.js` + `utils.js` extract structured notice data from `#grid54` with robust DOM mapping and metadata parsing.
  - `job-content.js` + `job-board.js` capture job listings from `#grid37`, including jqGrid bridge extraction for full dataset coverage.
  - `notices-view.js`, `popup.js`, `options.js` provide operational UI, filters, export/debug actions, and monitoring controls.

- **Backend monitoring layer (`monitor-server/`):**
  - `server.js` exposes REST APIs + SSE dashboard stream and runs cron-based monitoring.
  - `monitor.js` handles fetch → parse → diff → alert pipeline with auto-relogin and retry logic.
  - `auth.js` automates ERP login flow using Puppeteer and IMAP-based OTP retrieval.
  - `db.js` persists notices/jobs/alerts in SQLite (WAL mode, indexed sorting).
  - `notifier.js` sends SMTP alerts for new notices, deadlines, and session failures.

## 5) Tech Stack

### Languages

- JavaScript (ES6+), HTML, CSS, SQL (SQLite)

### Frameworks/Libraries

- Chrome Extensions Manifest V3 APIs (`alarms`, `storage`, `notifications`, `scripting`, `tabs`)
- Node.js, Express, node-cron
- Puppeteer (headless browser automation)
- `imap` + `mailparser` (OTP email ingestion)
- Nodemailer (SMTP notifications)
- better-sqlite3 (persistent storage)
- Winston (structured logging)

### Tools & Deployment

- PM2 (`max_memory_restart: 200M`, autorestart)
- Docker + Docker Compose (`restart: unless-stopped`)
- systemd unit support
- GCP VM deployment with static external IP

## 6) Key Features

- Automated CDC notice monitoring with **dual ingestion paths** (API-first + page-scraping fallback).
- Full ERP SSO automation including security question handling and **IMAP OTP extraction**.
- First-run seeding guard to avoid notification floods on historical data.
- Deduplicated persistence using deterministic keys (`noticeId-dateTime`, job composite keys).
- Deadline extraction from unstructured notice text with configurable alert thresholds.
- Real-time dashboard updates using **Server-Sent Events (SSE)**.
- Paginated/filterable notice board APIs for searchable browsing UI.
- Job board extraction supporting jqGrid data access, detail enrichment, and export workflows.

## 7) Technical Highlights

- **Resilience pattern:** API fetch fallback to DOM extraction when response is empty/invalid/auth-gated.
- **Idempotent data writes:** SQLite `INSERT ... ON CONFLICT DO UPDATE` + alert state tables prevent duplicate notifications.
- **Temporal correctness fix:** converts `DD-MM-YYYY HH:MM` into ISO datetime for proper descending date ordering.
- **Session recovery strategy:** detects login redirects/session failures, performs auto-relogin, and retries failed fetch cycle.
- **Event-driven UI:** monitor emits SSE events (`check_start`, `new_notices`, `check_error`, `session`, `relogin`) for live operations visibility.
- **State synchronization:** extension storage mirrors between background worker and views with mutation/storage listeners.
- **Operational hardening:** WAL journaling, rotating logs, PM2/systemd/Docker restart semantics.

## 8) Performance Metrics (Derivable/Observed)

- Check frequency: configurable; default **every 5 minutes** (`node-cron` / Chrome alarms).
- API pull size: up to **500 records/request** (`rows=500`, `totalrows=500`).
- Dashboard browse API limit: capped at **100 records/page** for response control.
- OTP polling cadence: **every 3 seconds**, timeout up to **120 seconds**.
- SSE keepalive heartbeat: **every 30 seconds**.
- In-app notices view refresh: **every 30 seconds**.
- Deadline alert thresholds: **24h, 6h, 1h** pre-deadline.
- Production validation snapshot: first run seeded **2,495 notices** with zero false “new notice” flood due to first-run suppression.

## 9) Real-world Use Case

Students and placement coordinators can run this platform on a VM to continuously monitor CDC notices/jobs without repeatedly logging into ERP, receive immediate actionable alerts, and track upcoming application deadlines before resume windows close.

## 10) What Makes This Project Advanced

- Integrates browser extension runtime + backend runtime into one cohesive monitoring system.
- Solves a non-trivial auth workflow (SSO + dynamic security question + OTP email parsing).
- Implements robust fallback data acquisition under unreliable endpoint behavior.
- Adds correctness-focused persistence design (dedupe keys, alert-state tracking, indexed datetime sorting).
- Provides production-grade operability (headless mode, restart policies, logs, dashboard, API surface, deployment options).

## 11) Future Improvements

- Add Redis-backed queue/workers for high-frequency checks and parallel enrichment.
- Introduce WebSocket or message-bus fanout for multi-user/tenant alert subscriptions.
- Add role-based auth for dashboard/API and secure secret management (e.g., GCP Secret Manager).
- Build observability stack (Prometheus metrics + Grafana dashboards + alerting on error rates).
- Add integration tests for parser/auth flows and CI pipeline for automated regression checks.
- Support multi-channel notifications (Telegram/Slack/WhatsApp) with per-event routing policies.

## 12) Resume-Ready Bullet Points

- **Built** a dual-layer CDC monitoring platform (Chrome MV3 + Node/Express backend) that automates authenticated notice/job ingestion and powers a live operational dashboard.
- **Engineered** ERP SSO automation with Puppeteer + IMAP OTP extraction, reducing manual login friction and enabling unattended headless monitoring on VM infrastructure.
- **Designed** a duplicate-safe persistence model in SQLite (WAL, conflict-upserts, alert state tables, indexed ISO datetime sorting) to ensure reliable change detection at scale.
- **Implemented** resilient ingestion with API-first polling and DOM-based fallback, maintaining continuity when ERP endpoints return empty/auth-interrupted responses.
- **Optimized** user-facing responsiveness with SSE push updates (30s heartbeat), paginated browse APIs, and configurable monitoring windows (5-min default, 1–60 min configurable in extension).
- **Deployed** the service on GCP with PM2/Docker/systemd readiness, validating first-run ingestion over **2,495+ notices** while suppressing false-positive notification storms.

## 13) Suggested Project Specialisation Tags

- Backend Systems
- Browser Extensions
- Automation Engineering
- Web Scraping & Data Extraction
- Distributed/Realtime Systems (SSE)
- DevOps & Cloud Deployment
- Systems Design
- Reliability Engineering

---

### ML Model / Training Pipeline Assessment

No machine learning models, training pipelines, hyperparameters, or evaluation metrics are present in this codebase. The project is primarily a systems/automation/backend engineering solution.
