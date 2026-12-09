# CDC Board — Crowd-Synced Placement Hub & Alert System (IIT Kharagpur)

> **Live App:** [cdc-board.vercel.app](https://cdc-board.vercel.app) · **Setup Guide:** [cdc-board.vercel.app/guide](https://cdc-board.vercel.app/guide) · **Chrome Extension:** [Chrome Web Store](https://chromewebstore.google.com/detail/fcbohknkjejoflcloieplbjocgbijkhf)

An unofficial, student-built placement command center for **IIT Kharagpur's Career Development Centre (CDC)**. CDC posts every notice, job opening, CV deadline, shortlist, Intraday schedule, and test room allocation inside an OTP-gated ERP portal with no mobile UI, no push alerts, and frequent session timeouts.

**CDC Board** solves this for the entire campus using **zero-credential crowd sync**: lightweight Chrome MV3 extensions inside students' own signed-in browsers coordinate via server-issued leases to sync notices, job postings, and PDFs to a central Next.js + Neon Postgres backend—turning 400-roll-number PDFs and buried notices into instant Web Push notifications on students' phones.

---

## Live Placement Impact (As of Dec 9, 2026)

| Metric | Production Figure |
| --- | --- |
| **Students signed up** (`@kgpian.iitkgp.ac.in`) | **186** (`92` joined during the 2-week peak sprint) |
| **Active students** | **160** in last 14 days (`86%`) · **132** in last 7 days (`71%`) |
| **Web Push alerts enabled** | **79 students** across **97 devices** |
| **Roll numbers registered** (room & shortlist matching) | **120 students** (`65%`) |
| **Crowd-sync Chrome extensions** | **66 connected** (`61` active in last 14 days) |
| **Placement data structured** | **1,383 notices** · **642 job listings** · **227 PDFs parsed** |
| **Parsed room / shortlist / venue records** | **6,471 shortlist rows** · **287 room rows** · **197 Intraday rows** |
| **Targeted push & reminder claims delivered** | **2,475 alerts** (test rooms, shortlists, Intraday, CV/form deadlines) |
| **Monthly hosting cost** | **$0/month** (Vercel Hobby `sin1` + Neon Postgres 18 Free Tier) |

---

## Screenshots

<table>
  <tr>
    <td><img src="store-assets/screenshot-3-board.png" alt="CDC Board Dashboard" /></td>
    <td><img src="store-assets/screenshot-2-job-details.png" alt="Job Details & Department Eligibility" /></td>
  </tr>
  <tr>
    <td align="center"><b>Board & Closing Soon Agenda</b></td>
    <td align="center"><b>Full Job Breakdown & Eligibility</b></td>
  </tr>
  <tr>
    <td><img src="store-assets/screenshot-1-popup.png" alt="Chrome Extension Popup" /></td>
    <td><img src="store-assets/screenshot-4-notices.png" alt="Formatted Notices Feed" /></td>
  </tr>
  <tr>
    <td align="center"><b>Chrome MV3 Extension Popup</b></td>
    <td align="center"><b>Clean Formatted Notices Feed</b></td>
  </tr>
</table>

---

## How Crowd Sync Works (Zero Credentials Stored)

Unlike brittle single-account scrapers, CDC Board **never stores ERP passwords, OTPs, or session cookies**. Every connected Chrome extension checks in with the server, receives paced instructions, reads public/shared ERP endpoints inside the student's own browser session, strips personal fields client-side, and uploads compressed payloads (`gzip` + `SHA-256`).

```mermaid
flowchart LR
    ERP["IIT KGP ERP\n(Notice XML, Job Grid, JNF Pages, PDFs)"]
    EXT["Chrome MV3 Extensions\n(66 Student Browsers · Redacts Personal State)"]
    API["Next.js 16 App Router (Vercel sin1)\nLeases · Integrity · PDF Parsers · Runtime Cache"]
    DB[("Neon Postgres 18\n(Singapore · Drizzle ORM)")]
    PWA["Mobile & Desktop PWA\n(VAPID Web Push Alerts)"]

    ERP -->|"Student's own session"| EXT
    EXT -->|"POST /api/sync/checkin (steered pacing)"| API
    EXT -->|"POST /api/sync/upload (gzip + sha256)"| API
    API <--> DB
    API -->|"Room, Shortlist & Deadline Pushes"| PWA
```

---

## Key Features

- **Personal Hub (`/my`) & Instant Push Alerts:** Saves each student's roll number to automatically match them against CDC room-allocation PDFs, multi-company shortlist PDFs, inline extended shortlists, and Intraday interview venue sheets—sending *"MathWorks test: your room is NR 221. All the best!"* straight to their phone (or telling them plainly when they aren't on a list).
- **Placement Schedule & Intraday Venues (`/schedule`):** Merges CDC's `[TEST]`/`[PPT]` notices, day-level schedule revisions, shortlists/rooms without schedule notices, and day-wise Intraday PDFs (`Day 0`, `Day 1`, reporting rooms, allotted rooms, `Shortlisted` / `Applied` badges).
- **Transparent Jobs Board & Company Progress (`/jobs`):** Full JD, CGPA cut-off, CTC breakup, bond chips, allowed departments, Excel workbook export (`exceljs`), and a full hiring track per company (`PPT` → `CV` → `Test shortlist` → `Test` → `Round 2` → `Interview shortlist` → `Offers`) where jobs not open to the user are labeled **"Not for you"** instead of hidden.
- **Smart To-Dos & Crowd Test-Link Check:** Extracts Google Forms / external portal links and deadlines from unstructured notice text (6h and 1h reminders with Done ticks), flags preference forms per company, and tracks crowd-reported *"Got your test link?"* counts on test day.
- **Formatted Notices Feed (`/notices`):** Fetches full `ShowContent.jsp` formatting, splits concatenated inline roll-number lists cleanly, and enables clickable URLs only once a second contributor confirms the notice body.
- **Extension-Side ERP Enhancement:** Reorders ERP's own `#grid37` job list directly in Chrome's `MAIN` world—surfacing unapplied open jobs closing soonest at the top and flagging `< 24h` deadlines.

---

## Technical Highlights & Engineering Lessons

1. **Server-Steered Crowd Coordination:**
   - **Single-writer notice leases** (atomic SQL updates) prevent multiple extensions from racing to fetch ERP at once.
   - **Adaptive pacing (`N × FRESHNESS_MINUTES` ± 30% jitter)** scales check-in intervals automatically as more students connect, keeping ERP load near constant—while dropping to a **2-minute night boost** around scheduled tests so room lists arrive quickly.
2. **Untrusted Upload Defense & Consensus:**
   - Rejects login redirects, truncated notice boards (`< 80%` coverage), internship grids that slip onto placement endpoints, oversized decompression bombs (`> 8 MB`), and edits outside a rolling 48h window.
   - Room lists and notice bodies require **two-student agreement** (majority consensus + `SHA-256` fingerprinting) before links become clickable or unverified lists displace confirmed ones.
3. **Resilient Unstructured Document & PDF Parsing:**
   - Extracts tables from multi-page, multi-company, top-aligned or vertically-centered Intraday PDFs via `unpdf` (`pdfjs`), isolating reporting/allotted rooms from adjacent WhatsApp URL or POC columns.
   - Handles concatenated ERP roll-number strings (`23MA1003922AE...`), IST timestamp rollover quirks (e.g., midnight `12:15 AM` notices posted before midnight), and conditional forms (`candidates who haven't received the link`).
4. **Free-Tier Cost & CPU Engineering:**
   - Fixed a **5 GB Neon monthly egress spike** caused by Next.js `unstable_cache` bundle-hash misses across route bundles by moving shared reads to **Vercel Runtime Cache** (`@vercel/functions`) tagged by upload type (`board:jobs`, `board:notices`, `board:rooms`), trimming SQL job list payloads (`2.8 MB → 327 KB`), and adding a **60-second per-instance in-memory cache** to stay well under Vercel Hobby's **1M Runtime Cache Read Units (8 KB blocks)** cap.
   - Turned off automatic Next.js `<Link prefetch={false}>` after mobile scrolling triggered dozens of unwanted server renders per minute, staying within Hobby's **4h/month Fluid Active CPU** budget.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Web App & API** | Next.js 16 (App Router), React 19, TypeScript |
| **Database & ORM** | Neon Postgres 18 (`sin1`), Drizzle ORM (`0000`–`0014` migrations), PGlite (in-memory Postgres tests) |
| **Auth & Security** | Better Auth (`@kgpian.iitkgp.ac.in` Google OAuth enforced server-side), API keys (`createKeyCache`), Strict CSP |
| **Alerts & Files** | Web Push (`web-push`, VAPID), Service Worker PWA, `unpdf` (PDF parsing), `exceljs` (XLSX export) |
| **Chrome Extension** | Manifest V3 (`storage`, `scripting`, `alarms`, `identity`), zero external build dependencies |
| **Testing** | Vitest (**545 tests across 70 files**) + Node test runner for extension scripts |
| **Deployment** | Vercel Hobby (`sin1` region pinned next to Neon Singapore) + daily cron backstop |

---

## Repository Structure

```text
├── web/                        # Next.js 16 web app, API routes, sync engine, Drizzle schema & Vitest suite
│   ├── app/                    # App Router pages ((app)/board, jobs, my, schedule, notices, alerts, admin) & API routes
│   ├── lib/                    # ERP XML/HTML parsers, PDF room/shortlist/Intraday parsers, crowd-sync, alerts, caching
│   ├── drizzle/                # PostgreSQL schema migrations
│   └── test/                   # PGlite DB harness, synthetic HTML/XML/PDF fixtures, packager & extension unit tests
├── tests/                      # Chrome extension standalone Node tests
├── scripts/                    # Extension allowlist zip packager (`package-extension.mjs`) & icon generator
├── docs/                       # Architecture design specs, ERP format research, and implementation plans
├── store-assets/               # Chrome Web Store graphics & sample screenshots
├── monitor-server/             # Legacy v1 standalone Puppeteer/IMAP monitor (archived; superseded by crowd-sync web app)
├── manifest.json               # Chrome MV3 extension manifest (v3.11)
└── background.js, sync*.js, popup.*, content.js, erp-job-*.js   # Chrome extension source (no build step)
```

---

## Local Development & Verification

### Web App (`web/`, pnpm)

```bash
cd web
cp .env.example .env.local      # fill Neon Postgres, Google OAuth, Better Auth & VAPID keys
pnpm install
pnpm exec drizzle-kit migrate
pnpm dev                        # http://localhost:3000
```

Run checks and tests (uses PGlite — no live database required):

```bash
cd web
pnpm exec tsc --noEmit          # TypeScript check
pnpm exec eslint app lib        # ESLint
pnpm exec vitest run            # 70 test files, 545 tests
```

### Chrome Extension

```bash
# Run extension unit tests from repo root
node --test tests/*.test.cjs

# Build Chrome Web Store allowlist zip into release/
node scripts/package-extension.mjs
```

Load unpacked directly at `chrome://extensions` with **Developer mode** enabled pointing at the repository root.

---

## Privacy & Disclaimer

- **Unofficial student-built tool:** Not affiliated with IIT Kharagpur or the Career Development Centre.
- **Strict privacy boundaries:** No ERP password, OTP, or session cookie is ever transmitted or stored. Personal application lists and roll numbers stay isolated per authenticated account (`@kgpian.iitkgp.ac.in`), and all ERP uploads strip the uploader's roll number and personal application markers before hashing.
