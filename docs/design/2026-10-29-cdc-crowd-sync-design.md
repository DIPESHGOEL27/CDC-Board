# CDC Crowd-Sync Board — Design

Status: draft for approval · Date: 2026-10-29 · Owner: Dipesh Goel

## 1. Intent

During placement season, IIT KGP CDC notices and job openings (with resume-upload windows that can close within hours) live behind the ERP's SSO + OTP login. Today one person runs a GCP VM that logs in with their own password and OTP mailbox to watch the board. That is a single point of failure, holds one student's full credentials on a server, and only serves that student.

The new system makes the board **crowd-synced**: every student who installs the Chrome extension and is logged into ERP (EasyERP AutoLogin keeps them logged in) quietly contributes fresh notice/job data to one central database. Anyone signed in with a KGP account can then see an organised, searchable, mobile-friendly board, export jobs to Excel, and get push alerts — from any device, whether or not their own laptop is on. The extension keeps working on its own for a single student even if the website is down.

Success looks like: during placement season, the central board is never more than a few minutes behind ERP while anyone is online; new notices/jobs reach subscribers' phones within minutes; no student's ERP session or password ever leaves their own browser.

## 2. Goals, non-goals, anti-goals

**Goals (phase 1)**
- Central, always-available website on Vercel (Hobby plan) showing notices and job listings with full details, search/filter, Excel export of jobs.
- Access restricted to `@kgpian.iitkgp.ac.in` Google accounts.
- Chrome extension contributes ERP data (data only, never cookies) in a coordinated way that keeps total ERP load roughly constant regardless of user count.
- Alerts: web push to phones/desktops that subscribe on the website, and Chrome desktop notifications from the extension. Triggers: new notice, new job opening, resume deadline approaching (24 h / 6 h / 1 h).
- Extension remains useful standalone (current personal notice/job views, export) for its owner.

**Non-goals (phase 1)** — future, separately designed
- Remotely applying to CV-submission openings on a student's behalf. This needs a session or delegated-action model and its own security design; nothing in phase 1 should preclude it, nothing in phase 1 builds toward holding sessions.
- Email digests, Telegram/WhatsApp, eligibility inference by branch, passive capture from pages the user browses, notice attachments/PDF mirroring.
- Supporting browsers other than Chrome/Chromium.

**Anti-goals** — failure even if it "works"
- Any ERP cookie, password, OTP, roll number, or per-student ERP field (e.g. application status) stored on the server. The one accepted exception is `job_sightings` (which jobs a student's extension has seen, i.e. their eligibility), approved by the user for targeting and verification, disclosed in the privacy policy, deleted with the account.
- ERP request volume without a global cap (would look like abuse and get the tool blocked). Notices: a fixed global rate. Job lists: per-contributor (each student's grid differs), under a global cap the server enforces through steering (§6).
- Extensions polling ERP independently once connected (today every install polls the full notices XML every 5 min; connected installs must stop).
- Placement data visible to anyone without a KGP login.
- Alert floods (e.g. hundreds of pushes after downtime or a bad upload).

## 3. Constraints

- **Vercel Hobby plan** (account `dipesh-goels-projects`). Relevant included usage per month: 1,000,000 function invocations, 1,000,000 CDN requests, 4 Active-CPU hours, 100 GB fast data transfer; function max duration 300 s; request/response body ≤ 4.5 MB; **crons at most once per day (±59 min)**; Hobby is for non-commercial personal use; exceeding limits pauses the feature for up to 30 days. The design must not depend on frequent server timers and must keep per-user request counts low (see §9).
- **ERP endpoints** (verified from captures): notices and job grid share `TrainingPlacementSSO/ERPMonitoring.htm?action=fetchData&jqqueryid=…` (54 = notices, 37 = jobs) and return the *whole* board regardless of `rows`. The notice response is ~3.9 MB of XML; the job list ~60 KB. Job details come from `JnfMoreDet.jsp?mode=jnfMoreDet&rollno=…&year=…&com_id=…&jnf_id=…` (~13 KB HTML each).
- Each student's job grid shows only jobs they are eligible for; the union across students is the full set.
- Storage: Neon Postgres via Vercel Marketplace (user approved provisioning), **Free plan**: 100 CU-hours/month, 1 GB storage, 5 GB egress, compute suspends after 5 idle minutes (cannot be disabled). Any request wakes the database, so a check-in more often than every ~5 minutes keeps it awake permanently. The user chose **~10-minute freshness to stay free**; freshness is one config value (`FRESHNESS_MINUTES`, default 10) so it can be lowered (on the paid Launch plan, ~$0.106/CU-hour) when placements start.
- Chrome extensions: Manifest V3; service workers are ephemeral (state in `chrome.storage`, timers via `chrome.alarms`).
- The extension is today loaded unpacked from the repo root; wide rollout needs a Chrome Web Store listing (stable extension ID, privacy policy, permission justifications).

## 4. Decisions already made (by the user)

- Collaborative model: data gathered from contributors' own Chrome ERP sessions, synced to a central DB; individual extension use keeps working.
- **Data only** is uploaded — never sessions/cookies.
- Access: KGP students only (Google sign-in restricted to `@kgpian.iitkgp.ac.in`).
- Phase-1 alerts: web push + extension desktop notifications (no email).
- Database: Neon Postgres, provisioned through the Vercel Marketplace.
- The GCP VM server (`monitor-server/`) is **replaced** by the Vercel app; the user shuts the VM down after cutover.
- Pairs with the user's separate **EasyERP AutoLogin** extension, which keeps the browser logged into ERP. No changes to EasyERP are required.

## 5. Architecture

```
 Student browser (many)                         Vercel (Hobby)                     Neon Postgres
┌───────────────────────────┐   lease / upload  ┌─────────────────────────────┐   ┌──────────────┐
│ EasyERP AutoLogin         │   (gzip, API key) │ Next.js app (Node, Fluid)   │──▶│ notices      │
│  keeps ERP session alive  │ ────────────────▶ │  /api/sync/*  ingest+diff   │   │ jobs, details│
│ CDC extension (this repo) │                   │  /api/*       board data    │   │ events       │
│  • personal mode (as now) │ ◀──── web push ── │  pages: board, jobs, notices│   │ sync_state   │
│  • contributor mode (new) │                   │  push fan-out (web-push)    │   │ users, keys  │
└───────────────────────────┘                   │  daily cron = backstop      │   │ push subs    │
 Any device (phone/laptop)  ── HTTPS + Google ─▶ └─────────────────────────────┘   └──────────────┘
 website / installed PWA     ◀──── web push ──
```

- **Web app**: Next.js (App Router) in a new `web/` directory = the Vercel project root. TypeScript. Server-side parsing of ERP payloads, all writes, push fan-out, Excel export.
- **Extension**: the existing extension at the repo root gains a contributor module; personal mode is untouched.
- **Single parser library**: the ERP parsers (notice XML, job list XML, job detail HTML) live once in `web/lib/erp/` (ported from `monitor-server/monitor.js` `parseXMLNotices` and `monitor-server/job-parser.js`, with the HAR captures as test fixtures). The server parses raw payloads; extensions never send pre-parsed data. This keeps one source of truth and lets the server validate what it receives.

## 6. Sync protocol (data only, coordinated)

The goal is: total ERP fetches ≈ a fixed global target, independent of how many contributors exist.

1. **Check-in** — contributor extension calls `POST /api/sync/checkin` with its API key. Response:
   - for each kind (`notices`, `jobs`): `granted` (bool), `leaseId`, `leaseExpiresAt` (≈90 s), and the server's current `contentHash` for that kind;
   - `detailsWanted`: up to N job keys that have no details yet or whose listing changed, **restricted to keys this contributor has reported seeing** (details are fetched with the contributor's own roll number, which never leaves the browser; the server only knows the job key);
   - `nextCheckinSec`: when to call again (server-steered, see below).
   A lease is granted only if the kind is stale (last successful sync older than `FRESHNESS_MINUTES`, default 10, during 07:00–24:00 IST; 3× longer at night) and no unexpired lease exists. Leases are granted with a row-level lock / conditional update so two contributors can't both win.
2. **Fetch** — the winner fetches the ERP endpoint with its own browser session, computes SHA-256 of the body, and if it equals the server's `contentHash` sends only `POST /api/sync/unchanged {leaseId}` (cheap; marks the kind fresh). Otherwise it gzips the body (CompressionStream) and `POST /api/sync/upload {leaseId, kind, sha256, body}`. Detail pages are uploaded the same way with `kind: "jobDetail", jobKey`.
3. **Ingest** — the server verifies lease ownership and hash, decompresses (reject > 8 MB decompressed), parses, runs integrity checks (§8), upserts in one transaction, records provenance, computes the diff (new notices, new jobs, changed resume windows), writes `events`, and triggers push fan-out. Late or duplicate uploads for an expired lease are accepted only if they pass checks and are newer than the stored snapshot.
4. **Server-steered check-in rate** — the server tracks check-ins over a sliding window and returns `nextCheckinSec` scaled so the *global* check-in rate stays near **one per `FRESHNESS_MINUTES`** (clamped to [5 min, 6 h] per contributor, jittered ±30%). With 5 contributors online each checks in about every 50 min; with 500, about every 3–4 days, and a few online at any moment still keep the board fresh. Database wake-ups are bunched: one check-in, then the lease's fetch and upload within the same ~minute, then idle until the next window, so Neon can suspend between windows. This keeps Vercel invocations, Neon compute and ERP load flat as installs grow.
5. **Contributor eligibility** — contributor mode only runs when the extension can see a valid ERP session (a cheap probe, or the last ERP fetch succeeded); otherwise it skips check-in entirely.
6. **Jobs are per contributor, not one global lease.** Each student's job grid differs (eligibility), so notices use the single global lease above but job lists don't. Every check-in response tells the contributor whether *its own* job list is due; a contributor's job list is due at most once per `FRESHNESS_MINUTES` × 2 and is uploaded in the same check-in window as the notices lease (to keep database wake-ups bunched). Job lists therefore ride on check-ins and inherit their global cap; coverage for a job scales with how many eligible students check in. A job visible to only one small group appears when one of them next checks in. That is accepted at ~10-minute freshness, and the steering may give contributors who report rarely-seen jobs a slightly shorter interval (builder's call). The "unchanged" short-circuit for jobs compares against **that contributor's own** last hash (stored per contributor in `contributor_state`), never a global hash.
7. **Per-student redaction before upload.** The job-list XML contains the uploader's own *Application status* (cell 8). The extension blanks that cell (replaces its CDATA with empty) before hashing and uploading. This is redaction, not parsing; the server still parses the raw grid and additionally ignores cell 8. Detail pages carry the roll number only in the request URL, never in the uploaded body; the extension still checks the body for its own roll number and refuses to upload if found.
8. **No raw bodies are kept.** The server stores only parsed shared fields plus `uploads` metadata (hash, size, counts, result). Every stored row records the `upload_id` that created/last changed it, so moderation can remove an upload's effects without the raw body.

**Freshness without timers**: there is no frequent server cron. Freshness comes from contributors' check-ins; deadline reminders (§10) are evaluated on each ingest and each check-in, with the once-daily Vercel cron as a backstop.

## 7. Data model (Postgres)

Shared tables contain only data that is the same for every student.

- `notices` — `notice_key` (PK, `${noticeId}-${dateTime}`), notice id, year, type, category, company, content, notice_by, `notice_at` (timestamptz, IST-parsed), has_attachments, `first_seen_at`, `last_seen_at`, `first_contributor_id`, `sightings` (distinct contributors), `content_hash`.
- `jobs` — `job_key` (PK, `${year}-${comId}-${jnfId}`), company, profile, ctc, currency, has_company_details, has_ppt, has_jd, resume_start / resume_end (timestamptz), interview_date, contract, first/last seen, first contributor, sightings. **Never** application status.
- `job_details` — `job_key` (PK/FK), form_type, description, fields (jsonb label→value), fetched_at, contributor_id, content_hash.
- `job_sightings` — (`job_key`, `user_id`) — who has seen a job; drives `detailsWanted` and the "verified" badge. Not exposed publicly beyond a count.
- `sync_state` — notices only: last_success_at, content_hash, lease_id, lease_holder, lease_expires_at.
- `contributor_state` — per user: last_checkin_at, jobs_last_hash, jobs_last_upload_at, next_jobs_due_at (drives per-contributor job steering).
- `uploads` — provenance/audit: id, user_id, kind, sha256, bytes, received_at, result (accepted/rejected + reason), counts.
- `events` — id, type (`notice.new`, `job.new`, `job.window_changed`, `deadline.24h|6h|1h`), ref key, payload summary, created_at, verified flag.
- `push_subscriptions` — id, user_id, endpoint, keys, kind (`web` | `extension`), preferences (event types, notice types/companies filter), created_at, last_success_at, failure_count.
- `deadline_alerts_sent` — (`job_key`, `threshold`) unique — idempotency.
- Better Auth tables (`user`, `session`, `account`, `verification`, `apikey`) in the same database.

## 8. Trust and integrity

Contributors are authenticated KGP students, so the threat is a careless or mischievous insider, not anonymous spam.

- Only the server parses; uploads are raw ERP responses with a client-declared SHA-256 that the server re-checks.
- Shape checks: payload must parse as the expected grid with the expected column count.
- **Board-coverage check for notices**: a genuine notices response contains the full board, so an upload must contain ≥ 90% of notice keys already stored (once ≥ 100 exist). Fabricated or partial payloads fail. Jobs are per-student, so instead: a jobs upload may add at most 15 jobs never seen before, unless a second contributor confirms within 30 min; excess is held as unverified.
- Records track `sightings`; anything seen by ≥ 2 contributors is shown as **verified**. Records from a single contributor are shown with a subtle "1 source" marker.
- Alerts fire on first sight (speed is the product), but a **circuit breaker** caps pushes *per recipient*: at most 5 pushes per ingest and 20 per hour; above that, the recipient gets one summary push ("12 new notices") instead. The first ingest after the database was empty, or after > 6 h without a successful notices sync, sends only a single summary. This covers the post-downtime flood.
- Rate limits per API key (check-ins and uploads per hour), stored in Postgres (no extra service).
- Admin role (emails in `ADMIN_EMAILS` env): view uploads log, delete a record or all records from an upload, revoke a user's keys / ban a user.
- Every write is attributable to a user via `uploads`; contributor identities are never shown to other users.

## 9. Capacity on Hobby

Rough monthly budget at a busy-season scale, with the server-steered rate:

| Traffic | Estimate | Notes |
|---|---|---|
| Contributor check-ins | ~4–6 k | global target 1 per `FRESHNESS_MINUTES` (10 min by day, 30 min at night), independent of installs |
| Uploads (incl. unchanged) | ~10–15 k | notices + the checking-in contributor's job list per window, details on demand |
| Neon compute | ~50–70 CU-h | ~1–2 min awake per 10-min window by day; within the 100 CU-h free allowance |
| Push fan-out | invocations ≈ events, not recipients | one function sends to all subscribers in batches |
| Website | dominant cost | each page view ≈ 1–3 invocations + ~10 CDN requests for assets |

The website is what breaks Hobby first: **1,000,000 CDN requests/month ≈ 100 k page views**. That is roughly 300–500 daily active viewers during season. Mitigations: small JS bundle, long-cached immutable assets, server components that return everything in one request, no client polling (push instead). If usage passes ~70% of any Hobby limit, the realistic options are Pro ($20/mo) or asking contributors to share costs. The app should show the admin a usage warning (manual check of the Vercel usage page is acceptable for phase 1).

Parsing the 3.9 MB notices XML costs CPU; the unchanged-hash short-circuit means a full parse only happens when the board actually changed.

## 10. Alerts

- **Event creation** on ingest: `notice.new`, `job.new`, `job.window_changed` (resume window extended/shortened). Deadline events `deadline.24h/6h/1h` are produced by a cheap "due reminders" query run on every ingest and check-in (traffic is frequent while anyone is online) plus the daily cron. Idempotent via `deadline_alerts_sent`.
- **Web push (website)**: VAPID keys in env; `web-push` sends to all subscriptions whose preferences match; dead endpoints (404/410) are removed. Phones: Android Chrome works directly; **iOS requires the user to add the site to the Home Screen** (installable PWA: manifest + service worker) — the settings page must explain this.
- **Extension desktop notifications**: the extension subscribes to the same push channel from its service worker (Push API with the extension's own subscription, stored as `kind: "extension"`) and shows `chrome.notifications`. *Risk to verify early:* if push in the extension service worker is not workable, fall back to the extension polling a tiny public version endpoint (`/api/version`, CDN-cached 60 s, returns only counters — no data), fetching details only when the version changes.
- **Who gets what** (user approved storing eligibility via `job_sightings`):
  - Notice alerts: everyone subscribed, narrowed by their notice-type / company filters.
  - Job alerts (`job.new`, `job.window_changed`) and deadline reminders: by default only to users whose extension has seen that job ("eligible"), plus any job the user starred. A user can switch to "all jobs" (with CTC/company/type filters), which is also the only option for website-only users without the extension.
  - Deadline reminders go out once per (job, threshold) to eligible and starring users only. That keeps volume per person low, and the circuit breaker applies per recipient rather than globally.
- Preferences per subscription: which event types, eligible-only vs all jobs, filters (notice type, company contains, min CTC). Starred jobs per user (`job_stars` table: user_id, job_key).

## 11. Extension changes

- **Contributor mode** (new module, opt-in toggle, default on after sign-in): `chrome.alarms` drives check-ins at the server-provided interval; fetch → hash → gzip → upload as in §6. Runs only when an ERP session is detected. Shows "last contributed" and contribution count in the popup.
- **Sign-in**: "Connect to CDC Board" in the popup uses `chrome.identity.launchWebAuthFlow` to open `https://<site>/extension/connect`. The site (already signed in with Google, or signs in) mints a revocable API key bound to that user and redirects to `https://<extension-id>.chromiumapp.org/#key=…`. Key stored in `chrome.storage.local`. Requires a stable extension ID (manifest `key` for development; store ID after publishing; the site keeps an allow-list of extension IDs).
- **ERP fetching**: from the service worker with `credentials: "include"`. *Risk to verify early:* whether ERP cookies are sent on extension-origin requests. Fallback: perform the fetch inside an open ERP tab via `chrome.scripting.executeScript` (same-origin, the pattern the extension already uses), skipping the cycle when no ERP tab is open.
- **Personal mode**: the views (notices, jobs, export) stay, but **once connected, the extension stops its own independent ERP polling** (today `background.js` fetches the full notices XML every 5 min on every install). Connected: views read the central board's API; ERP is touched only through contributor-mode leases/due times. Not connected or site unreachable for > 30 min: falls back to today's local polling, at most every 15 min. This is real rework of `background.js` polling, not a no-op.
- **Permissions added**: `identity`, host permission for the site origin. Manifest version bump. A `CHROMEWEBSTORE.md` with permission justifications and privacy disclosure ("uploads ERP notice and job-posting data; never uploads cookies, passwords or your roll number").
- Notification icons must reference real files or data URLs.

## 12. Website

- Mobile-first pages: **Board** (what's new since last visit, jobs closing soon), **Jobs** (table/cards with search, filters, sort, expandable details, verified badge, Excel export), **Notices** (search, type/category filters, pagination), **Alerts** (push subscribe + preferences + iOS install hint), **Extension** (install link, connect flow, contributor stats), **Admin** (uploads log, moderation).
- Sign-in: Better Auth with Google; server rejects any account whose verified email does not end in `@kgpian.iitkgp.ac.in` (the Google `hd` parameter is only a hint).
- Excel export: same columns as today's `job-export.js` (fixed columns + one column per detail label), streamed from a route handler; shared data only.
- All ERP-derived text rendered as text (React escaping); no `dangerouslySetInnerHTML`. CSP headers set.
- Data freshness shown everywhere ("updated 2 min ago by the community").

## 13. Security

- No ERP credentials anywhere in the new system. The old VM's `.env` (ERP password, security answers, Gmail app password with IMAP access) should be rotated after cutover, and `Req_Header.txt` / HAR files removed from any published repo.
- API keys hashed at rest, revocable, scoped to sync endpoints; per-key rate limits.
- Secrets in Vercel env vars: `DATABASE_URL`, `BETTER_AUTH_SECRET`, Google OAuth client, VAPID keys, `CRON_SECRET`, `ADMIN_EMAILS`, `ALLOWED_EXTENSION_IDS`.
- The website never accepts HTML from users; uploads are size-limited and parsed with the bounded parsers.
- Policy note (user's responsibility): CDC/ERP information is meant for students; restricting to KGP accounts and minimising ERP load are the main mitigations. Consider informing CDC/the placement committee before wide rollout.

## 14. Migration and cutover

1. Build `web/` and the extension contributor module; deploy a Vercel preview; verify with a few contributors.
2. Production deploy; existing VM keeps running in parallel for a few days for comparison.
3. User stops the GCP VM, rotates the credentials listed in §13. `monitor-server/` is then removed from the repo (or archived), and `CLAUDE.md` updated.
No data migration: the first contributor upload seeds the full notice board; job details fill in from contributors.

## 15. Testing

- Unit: ERP parsers against the real captures in the repo (`ERP_Job_Board.har`, `Notice_Board_Response.xml`), status/IST time logic, integrity checks, lease logic, rate steering.
- Integration: sync endpoints against a Neon development branch (lease contention, unchanged-hash path, rejected uploads, circuit breaker).
- E2E (Playwright): sign-in gate (non-KGP email rejected), jobs page filters and export, push subscription flow on Chromium.
- Extension: manual load-unpacked checklist + a spike proving (a) ERP cookies on service-worker fetch, (b) Push API in the extension service worker — done **first**, since §10/§11 fallbacks depend on them.
- Sign-in check, also first: the user reports kgpian Google sign-in works on third-party sites; confirm with the real OAuth client in the first preview deploy. If blocked, fall back to email magic links to the kgpian address (needs an email provider from the Marketplace).

## 16. Left to the builder

- Exact UI layout and visual design (mobile-first; keep it fast).
- ORM/migration tooling (Drizzle suggested), test runner choice, folder structure inside `web/`.
- Exact freshness targets, steering constants, lease TTL, rate-limit numbers within the ranges above.
- Whether the Excel export is generated on demand or cached per data version.

## 17. Calls I made (please check)

- **Better Auth** instead of Clerk: keeps users, sessions and extension API keys in our own Neon database, no extra vendor, simple server-side domain check.
- **Next.js on Vercel** for the web app (replacing Express + embedded HTML).
- **Server parses raw ERP payloads**; extensions upload raw responses (gzipped), not parsed JSON.
- **Alerts on first sight** with a circuit breaker, rather than waiting for a second contributor.
- **Server-steered check-in rate** with leases, instead of fixed polling.
- **No email** in phase 1 (per your choice); the VM's Gmail/IMAP integration is dropped.
- Extension stays at the repo root (so your current unpacked install keeps working); the web app lives in `web/`.
- **Job lists per contributor** under a global cap (not one global lease), so branch-specific jobs appear quickly (§6.6).
- **Connected extensions stop their own ERP polling** and read the central board (§11).
- **Application status is blanked in the browser** before upload; raw bodies are never stored (§6.7–6.8).
