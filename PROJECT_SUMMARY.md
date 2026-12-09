# CDC Board: Placement Notices, Jobs and Test Rooms for IIT Kharagpur

### Next.js web app + PWA alerts + crowd-synced Chrome MV3 extension (Oct–Dec 2026), grown from a Node.js headless monitor (v1)

_Updated 9 December 2026. Figures are read-only aggregates from production unless marked otherwise._

---

## 1. Project Title

**CDC Board: a crowd-synced placement board and alert system for IIT Kharagpur's ERP**

Live at [cdc-board.vercel.app](https://cdc-board.vercel.app), public setup guide at [/guide](https://cdc-board.vercel.app/guide). Unofficial and student-run.

---

## 2. One-line Impact Statement

Built and ran a crowd-synced placement platform used by **186 IIT KGP students** (**160 active in the last 14 days**, **92 joined during the peak 2-week sprint**) that turns ERP-only notices, job listings, Intraday sheets, shortlists, and room PDFs into targeted phone alerts on **$0/month** free-tier infrastructure.

---

## 3. Problem Statement

CDC posts everything on ERP, behind an SSO with security questions and OTPs, and nothing tells a student when something changes.

- **No alerts.** Students refresh the notice board by hand, and ERP signs them out often.
- **Room lists are PDFs posted close to the test**, sometimes after midnight; students search hundreds of roll numbers or ask in WhatsApp groups.
- **Forms and deadlines are scattered** across separate notices, extensions arrive as new notices, and forms get missed or filled twice.
- **Rounds are hard to follow:** whether a company's test, round 2 or interview shortlist is done is spread across dozens of notices.
- **On a test's day, students can't tell** whether their test link is late or everyone's is.

The v1 monitor (section 12) solved alerts for one person by logging into ERP itself. CDC Board solves it for the whole batch without anyone sharing credentials.

---

## 4. Technical Architecture Overview

```
 Students' laptops                         Vercel (functions in sin1)                 Neon Postgres (Singapore)
┌──────────────────────────┐   check-in   ┌──────────────────────────────────┐       ┌──────────────────────────┐
│ CDC Board extension (MV3)│ ───────────▶ │ /api/sync/checkin                │       │ notices, jobs, details,  │
│  reads the student's own │ ◀─ plan ──── │  server-steered pacing, lease,   │ ◀───▶ │ listing pages, room lists│
│  ERP session: notice XML,│              │  what to fetch next              │       │ sightings, marks, rolls, │
│  job grid, JNF pages,    │   upload     │ /api/sync/upload (gzip + sha256) │       │ push subscriptions,      │
│  notice pages, room PDFs │ ───────────▶ │  classify → validate → ingest    │       │ test-link reports        │
└──────────────────────────┘              │  → events → web-push fan-out     │       └──────────────────────────┘
                                          │ Pages: Board, Jobs, Schedule,    │              ▲
 Students' phones (PWA)                   │ Notices, Alerts, Admin, /guide   │──────────────┘
┌──────────────────────────┐   push       │ Runtime Cache for shared reads   │
│ service worker alerts:   │ ◀─────────── │ (cleared by tag on real changes) │
│ rooms, deadlines, notices│              └──────────────────────────────────┘
└──────────────────────────┘
```

**Data flow:** extension check-in → server returns when to check in next and what to fetch (notice board lease, job pages, detail and listing pages, notice pages, room-list PDFs) → extension fetches from ERP with the student's own session and uploads the raw response → the server classifies it, validates it, writes only what is new or changed, raises events → web-push fan-out to students whose preferences match.

---

## 5. Tech Stack

| Tier | Technologies |
| --- | --- |
| **Web app** | Next.js 16 (App Router, React Server Components), React 19, TypeScript |
| **Data** | Neon Postgres 18 (Singapore), Drizzle ORM and migrations (12 so far), PGlite for tests |
| **Hosting** | Vercel (Fluid compute, functions pinned to `sin1`), Vercel Runtime Cache, Vercel Cron |
| **Auth** | Better Auth with Google sign-in, limited to `@kgpian.iitkgp.ac.in`; API keys for extensions |
| **Alerts** | Web Push (VAPID, `web-push`), PWA service worker, high-urgency pushes for rooms and deadlines |
| **Parsing** | jqGrid XML and ERP HTML parsers, `unpdf` (pdf.js) for room-allocation PDFs, regex-based schedule and deadline readers |
| **Extension** | Chrome Manifest V3: alarms, storage, scripting, identity (connect flow), gzip uploads |
| **Testing** | Vitest: 481 tests in 62 files, real Postgres semantics via PGlite |
| **v1 (kept)** | Node.js, Express, Puppeteer, IMAP OTP login, SQLite, Nodemailer, PM2/Docker on GCP |

---

## 6. Key Features

- **Test room alerts:** the board reads CDC's room-allocation PDFs (and test shortlists that carry rooms) and pushes each student their room with "All the best, <name>!". It says plainly when a roll number is not on a list. Revised lists replace earlier ones, and lists disappear once the test is over.
- **One agenda per student:** tests and talks for companies they applied to, CV deadlines (reminders 24, 6 and 1 hours before) and forms and portals (6 and 1 hours before), with a tick to mark a form filled.
- **"Got your test link?":** on a test's day, students say whether their link arrived and see how many others have theirs; a "not yet" offers CDC's missing-link form.
- **Company progress:** each company's hiring track (PPT, CV, test shortlist, test, round 2, interview shortlist, offers) marked done, open, coming up or waiting, with filters and lazy loading.
- **Every job, nothing hidden:** all listings with CGPA cut-off and eligible departments; jobs ERP doesn't show a student are labelled "Not for you" rather than hidden.
- **Schedule:** CDC's schedule notices merged into one calendar, following day-level revisions and reschedules, plus tests announced only through a shortlist or room list.
- **Placement-only data:** internship notices and internship job grids (posted on the same ERP pages) are filtered out at ingest.
- **Admin tools:** users with activity and alert status, setup nudges pushed to students missing a step, schedule corrections.
- **Onboarding:** a one-tap "Turn on alerts" bar on phones, install prompts, and a public setup guide.

---

## 7. Technical Highlights

### Crowd-synced ingestion

- **Server-steered pacing:** each online contributor checks in every N × freshness (N = contributors online, 5-minute base, clamped to 2 min–6 h, ±30% jitter), so ERP sees about one read per window however many students run the extension. From 90 minutes before a known test until an hour after it starts, the target drops to 2 minutes, and waits are capped so no one sleeps through a boost.
- **Single-writer lease** for the notice board, so contributors don't race to upload the same board.
- **Integrity checks:** upload classification (notice grid, job grid, login page), a coverage check that rejects truncated boards, a cap of 15 alerting new jobs per contributor, and notice links made clickable only after a second student's copy matches.
- **Write only what changed:** a board sync rewrites only notices from the last 48 hours (or back to the last sync after a gap); a job-list sync writes only new or changed jobs. After this change, 64 of 97 job-list uploads in two days wrote nothing, and board uploads rewrote 0.1 notices on average instead of about 700.

### Parsing unstructured CDC text

- **Room lists:** PDF text to roll-number/room rows. Two students' identical parses confirm a list; when lists conflict, the one most students sent is used. Times are read in IST, and a time hours before its own notice is taken as the next day (a real CDC date slip).
- **Schedule merging:** handles weekday headings, dates before or after times, "rescheduled to", day-level revisions that replace a day, and group profiles. Admin removals are applied on top.
- **Company stages:** each notice is classified as a test shortlist, room list, round 2, interview shortlist or offers, using whichever phrase the notice leads with. Interview and offer notices count only after the CV window closes.
- **Conditional forms:** a form for "candidates who have not received the test link" is kept off everyone's to-do list and offered only from the test-link prompt.

### Performance and cost engineering

- **The 5 GB transfer incident (14 Nov):** the free database's monthly transfer ran out after every page view read about 600 KB of shared data. I measured each query's result size in production and found the shared cache was missing across routes: Next's `unstable_cache` keys entries by the function's source, which differs per route bundle.
  - **Fix:** moved shared reads to Vercel's Runtime Cache with explicit keys, cleared by tag only when an upload changes data.
  - **Smaller reads:** the jobs list is trimmed in SQL (2.8 MB to 327 KB) and a job's full details load on open.
  - **The move:** data went to a new Singapore database with `pg_dump` 18, every table's row count verified.
  - **Outage:** about 30 minutes, at night.
- **Latency:** the database moved from us-east-1 to Singapore and functions were pinned beside it, removing a roughly 200 ms round trip per query for users in India.
- **Observability:** database results over 20 KB and cache misses are logged with their route, which made the incident diagnosable.

### Privacy by design

- No ERP passwords, OTPs or cookies reach the server; extensions read ERP with the student's own browser session.
- Roll numbers, applications, marks and ticks are private to each student; others see only counts. Room alerts are recorded per account, not per roll number.

---

## 8. Metrics (production, 18 Nov 2026 unless noted)

| Metric | Value (9 Dec 2026) |
| --- | --- |
| Students signed up (launched 30 Oct) | **186** (`92` joined in the last 14 days) |
| Active in the last 14 days / 7 days | **160** / **132** |
| Students with Web Push alerts on | **79** (`97` devices) |
| Roll numbers saved for room & shortlist alerts | **120** |
| Extensions connected (syncing ERP) | **66** (`61` active in last 14 days) |
| Placement notices stored | **1,383** |
| Job listings stored | **642** |
| Room / shortlist / Intraday PDFs parsed | **227** (`6,471` shortlist entries · `197` Intraday rows · `287` room rows) |
| Alert claims delivered | **2,475** |
| Room list to students' phones | 2–7 minutes after CDC's notice (measured 13 Nov) |
| Shared jobs read from the database | 2.8 MB → 327 KB, then cached (Vercel Runtime Cache + 60s instance RAM cache) |
| Automated tests | **545** (Vitest + PGlite across 70 files) + 4 extension tests |
| Hosting cost | Free tiers (Vercel Hobby `sin1`, Neon Postgres 18 Free) |

---

## 9. Real-world Use Case

During the 2026 placement season, CDC posts room lists for tests shortly before they start, often late at night, and some tests appear only through a shortlist or room-list notice. A student with alerts on gets "MathWorks test: your room is NR 221. All the best!" a few minutes after CDC's notice, sees which of their companies are waiting on an interview shortlist, and knows whether others have received their test link, without opening ERP.

---

## 10. What Makes This Project Advanced

1. **Crowd sync without shared credentials:** many students' browsers act as one paced, leased, validated data source, instead of one account's scraper.
2. **Defensive ingestion of untrusted uploads:** classification, coverage checks, consensus on room lists, second-student confirmation of links, and rate caps on new-job alerts.
3. **Parsing a human process:** schedules, reschedules, revised lists, round 2s and date slips in free-text notices, each pinned by tests built from real CDC wording.
4. **Measured, not guessed, cost fixes:** production instrumentation found a framework caching pitfall that code review had missed.
5. **Product loop with real users:** features shipped in response to student feedback within days (room-alert timing, "not for you" labels, test-link counts, lazy loading).

---

## 11. Future Improvements

- An official read-only feed from CDC (notices, job listings and room lists as spreadsheets), drafted as a proposal to CDC, removing the dependency on students' sessions.
- Push nudges on a test's day ("Got your link?") and summary digests.
- Institute hosting or a small paid database plan to remove free-tier ceilings.
- End-to-end tests of the main flows in a browser.

---

## 12. Previous Version (v1, Jan–Mar 2026): Extension + Headless Monitor

The first version is still in the repository:

- **Chrome MV3 extension** (repo root) scraping the logged-in user's ERP. It used jqGrid XML first with a DOM fallback, and a page-context bridge to read `#grid37` job data from the isolated world.
- **`monitor-server/`** (Node.js on a GCP VM) logging into ERP itself:
  - roll number, then the AJAX security question, password, and an OTP read over IMAP;
  - notices stored in WAL-mode SQLite;
  - SMTP alerts with 24/6/1-hour deadline reminders, an SSE dashboard, and PM2/Docker/systemd deployment.
- **First-run guard:** it seeded the 2,495-notice board without alerting, to avoid an alert flood.

CDC Board replaced the single-account login with crowd sync, and email with phone push.

---

## 13. Resume-Ready Bullet Points

- **Built and run** CDC Board, a placement board and alert system for IIT Kharagpur (Next.js 16, TypeScript, Postgres on Neon, Vercel), used by **82 students, 68 weekly active**, within three weeks of launch.
- **Designed a crowd-sync architecture** in which students' Chrome extensions read ERP with their own sessions under server-steered pacing and a single-writer lease, so ERP sees about one read per window however many students run it.
- **Delivered test-room alerts within 2–7 minutes** of CDC posting a room list, by parsing room-allocation PDFs, confirming lists across students, and boosting sync frequency around known test times.
- **Diagnosed and fixed a production outage** caused by exhausting the database's 5 GB monthly transfer. I instrumented query sizes in production, found a cross-route cache miss in Next's `unstable_cache`, moved shared reads to Vercel Runtime Cache, cut the jobs read from 2.8 MB to 327 KB, and migrated the data to a closer region with every table's row count verified.
- **Wrote parsers for unstructured CDC notices:** schedules and reschedules, round 2s, interview shortlists and conditional forms. They are covered by 481 automated tests built from real notice wording.
- **Shipped features from user feedback:** "Got your test link?" with crowd counts, a company hiring tracker with filters, one-tap phone alerts, and a public setup guide.

---

## 14. Suggested Project Specialisation Tags

`Full-stack Web` · `Next.js / React Server Components` · `Postgres & Data Modelling` · `Distributed Data Collection` · `Browser Extension Engineering` · `Web Push / PWA` · `Parsing & Text Extraction` · `Performance & Cost Optimisation` · `Incident Response` · `Privacy by Design`

---

_No machine learning: all intelligence is rule-based parsing, deterministic keys and consensus checks._
