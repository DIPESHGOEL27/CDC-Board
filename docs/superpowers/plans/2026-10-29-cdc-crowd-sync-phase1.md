# CDC Crowd-Sync Board — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-user GCP monitor with a KGP-only, crowd-synced CDC notice/job board on Vercel, fed by contributors' Chrome extensions, with web push and extension alerts.

**Architecture:** A Next.js app in `web/` (Vercel project root) owns parsing, storage (Neon Postgres via Drizzle), auth (Better Auth + Google, kgpian-only, API keys for extensions), sync endpoints, push fan-out and Excel export. The existing extension at the repo root gains a contributor module that leases work from the server, fetches ERP in the student's own session, redacts personal fields, and uploads gzipped raw responses.

**Tech Stack:** Next.js 16.4 (App Router, Node runtime), React 19, TypeScript (version pinned by create-next-app), Drizzle ORM 0.45 + drizzle-kit 0.31, `@neondatabase/serverless` 1.2 (Pool driver, `drizzle-orm/neon-serverless`), `@electric-sql/pglite` for tests, better-auth 1.7 + `@better-auth/api-key` 1.7, web-push 3.6, exceljs 4.4, vitest 5, Playwright 1.64. Package manager: **pnpm** (user preference, enforced by a hook).

**Spec:** `docs/design/2026-10-29-cdc-crowd-sync-design.md` (approved 2026-10-29). Read it first; section numbers below (§n) refer to it.

## Global Constraints

- Vercel Hobby: function body ≤ 4.5 MB; max duration 300 s; crons at most once/day; 1,000,000 invocations and 1,000,000 CDN requests per month.
- Neon Free: 100 CU-hours/month, 1 GB storage, suspends after 5 idle minutes. `FRESHNESS_MINUTES` env var, default `10`; night (00:00–07:00 IST) multiplier `3`.
- Never store on the server: ERP cookies, passwords, OTPs, roll numbers, application status, raw upload bodies. Only exception: `job_sightings`.
- Sign-in only for verified Google emails ending in `@kgpian.iitkgp.ac.in` — enforced server-side.
- ERP endpoints: `https://erp.iitkgp.ac.in/TrainingPlacementSSO/ERPMonitoring.htm?action=fetchData&jqqueryid=54&_search=false&nd=<ms>&rows=500&page=1&sidx=&sord=asc&totalrows=500` (notices), same with `jqqueryid=37` (jobs), `https://erp.iitkgp.ac.in/TrainingPlacementSSO/JnfMoreDet.jsp?mode=jnfMoreDet&rollno=<roll>&year=<year>&com_id=<com>&jnf_id=<jnf>` (details).
- ERP times are IST (`+05:30`). Notice time format `DD-MM-YYYY HH:MM`; job grid time format `YYYY-MM-DD HH:MM`.
- Keys: notice `${noticeId}-${rawDateTime}`; job `${year}-${comId}-${jnfId}`.
- Upload limits: compressed ≤ 4 MB, decompressed ≤ 8 MB.
- Lease TTL 90 s. Check-in interval clamp [300 s, 21600 s], jitter ±30%.
- Push circuit breaker per recipient: ≤ 5 per ingest, ≤ 20 per rolling hour, otherwise one summary push. First ingest into an empty DB, or after > 6 h without a notices sync: summary only.
- Deadline thresholds: 24 h, 6 h, 1 h.
- Integrity: a notices upload must contain ≥ 90% of stored notice keys once ≥ 100 are stored; a jobs upload may add ≤ 15 never-seen jobs per contributor per 30 min (excess stored with `verified=false` and no alerts until a second contributor sees them).
- All ERP-derived text rendered as text; never `dangerouslySetInnerHTML`.
- Extension: Manifest V3, async/await, no state in SW globals, notification icons must be real files.

## Review Focus

1. **ERP session expired mid-cycle**: the extension gets the ERP login HTML instead of XML. Expected: the extension detects it and backs off, never uploads or reports "unchanged", and the server rejects any such body that does arrive with reason `not_erp_grid`. *Test:* Task 6 `ingest rejects login page`; Task 9 `classifyErpResponse('login html') === 'no_session'`.
2. **Two contributors racing for the notices lease**: exactly one gets `granted: true`. *Test:* Task 5 `acquireNoticesLease concurrent calls grant once`.
3. **Late upload with an expired lease after a newer sync**: it must not roll back newer data or fire alerts for stale rows. *Test:* Task 6 `stale upload older than last success is ignored`.
4. **Notices removed from ERP** (deactivated rows vanish): rows are kept and `last_seen_at` is not bumped. The coverage check still passes while ≥ 90% are present. *Test:* Task 6 `missing notices are kept, not deleted`.
5. **A dead push endpoint** (404/410) or a user who disables alerts: the subscription is removed and never retried. *Test:* Task 7 `sendPushes removes subscriptions on 410`.

---

## File Structure

```
.gitignore                         secrets/captures excluded (Task 0)
spikes/ext-spike/                  throwaway MV3 spike (Task 1), deleted after
web/                               Vercel project root (Task 2)
  vercel.ts                        crons + headers
  drizzle.config.ts
  lib/erp/time.ts                  parseIstDateTime
  lib/erp/notices.ts               parseNoticesXml
  lib/erp/jobs.ts                  parseJobListXml, parseJobDetailHtml
  lib/erp/classify.ts              classifyErpResponse
  lib/db/schema.ts                 Drizzle tables (§7 + job_stars, rate_limits)
  lib/db/client.ts                 getDb() (Neon Pool) / Db type
  lib/auth.ts, lib/auth-client.ts  Better Auth server/client
  lib/session.ts                   requireUser(), requireAdmin(), requireApiKeyUser()
  lib/sync/lease.ts                acquireNoticesLease, completeLease
  lib/sync/steering.ts             computeNextCheckinSec, isJobsDue
  lib/sync/integrity.ts            checkNoticeCoverage, limitNewJobs
  lib/sync/ingest.ts               ingestNotices, ingestJobs, ingestJobDetail
  lib/sync/upload.ts               readUploadBody (gzip, size caps, sha256)
  lib/sync/ratelimit.ts            consumeRateLimit
  lib/alerts/fanout.ts             planFanout (pure)
  lib/alerts/push.ts               sendPushes (web-push)
  lib/alerts/reminders.ts          findDueReminders
  lib/export/jobsWorkbook.ts       buildJobsWorkbook (port of monitor-server/job-export.js)
  app/api/auth/[...all]/route.ts
  app/api/sync/{checkin,upload,unchanged}/route.ts
  app/api/push/{subscribe,unsubscribe}/route.ts, app/api/push/prefs/route.ts
  app/api/jobs/export/route.ts, app/api/jobs/[key]/star/route.ts
  app/api/cron/daily/route.ts
  app/api/admin/uploads/[id]/route.ts, app/api/admin/users/[id]/ban/route.ts
  app/(app)/page.tsx (board), jobs/, notices/, alerts/, extension/, admin/
  app/sign-in/page.tsx, app/privacy/page.tsx, app/extension/connect/route.ts
  public/sw.js, app/manifest.ts
  proxy.ts                         session-cookie gate
  test/fixtures/                   redacted ERP captures (Task 3)
  test/db.ts                       createTestDb() on PGlite
sync-core.js                       extension: pure helpers (UMD, testable by vitest)
sync.js                            extension: contributor loop (SW)
background.js, manifest.json, popup.html/js   modified (Task 9)
CHROMEWEBSTORE.md                  store listing + permission justifications (Task 10)
```

---

### Task 0: Repo hygiene and git

**Files:** Create `.gitignore`. Run `git init` (local only, no remote).

- [ ] **Step 1:** Write `.gitignore` containing: `node_modules/`, `.env*` except `!.env.example`, `*.har`, `Req_Header.txt`, `cookie*.txt`, `monitor-server/data/`, `*.mhtml`, `*.log`, `.vercel/`, `web/.next/`, `cdc_jobs_export_*.xlsx`, `spikes/`.
- [ ] **Step 2:** `git init`, then `git status --porcelain | grep -E "\.har|Req_Header|\.env$|cookies.json"`. Expected: no output.
- [ ] **Step 3:** Commit: `git add -A && git commit -m "chore: initial import with secrets excluded"`.

### Task 1: Extension spike (do first; decides fallbacks)

**Files:** Create `spikes/ext-spike/{manifest.json,sw.js}` (throwaway; MV3; permissions `alarms`, `notifications`; host permission `https://erp.iitkgp.ac.in/*`).

- [ ] **Step 1:** In `sw.js`, on `chrome.runtime.onInstalled` and on a manual message, `fetch` the notices URL (Global Constraints) with `credentials: "include"`, and log the status, the first 80 chars, and whether the body contains `<rows`.
- [ ] **Step 2:** In `sw.js`, call `self.registration.pushManager.subscribe({ userVisibleOnly: false, applicationServerKey: <VAPID public key> })`, log the subscription JSON, and on `push` show `chrome.notifications.create` with a real icon file.
- [ ] **Step 3:** User loads it unpacked while logged into ERP (EasyERP). Generate VAPID keys: `pnpm dlx web-push generate-vapid-keys`. Send one test push: `pnpm dlx web-push send-notification --endpoint=… --key=… --auth=… --vapid-pubkey=… --vapid-pvtkey=… --vapid-subject=mailto:admin@example.com --payload=hi`.
- [ ] **Step 4:** Record the results in `docs/design/spike-results.md`:
  - (a) **Cookies:** `SW_FETCH_OK=true|false`. If false, Task 9 uses the in-tab fallback (`chrome.scripting.executeScript` into an open ERP tab).
  - (b) **Push:** `EXT_PUSH_OK=true|false`. If false, Task 9 polls `GET /api/version` instead, and Task 8 adds that route (public, `Cache-Control: s-maxage=60`, body `{ notices: <int>, jobs: <int> }` counters only).
- [ ] **Step 5:** Delete `spikes/`. Commit the spike results.

### Task 2: Scaffold `web/`, link Vercel, provision Neon

**Files:** Create `web/` via `pnpm create next-app@16.4.3 web --ts --app --eslint --no-tailwind --src-dir=false --import-alias "@/*" --use-pnpm`. Add `web/vitest.config.ts`, `web/test/db.ts`, `web/drizzle.config.ts`, `web/vercel.ts`.

**Interfaces:**
- Produces: `createTestDb(): Promise<{ db: Db; close(): Promise<void> }>` in `web/test/db.ts`. It runs all Drizzle migrations against in-memory PGlite.

- [ ] **Step 1:** `pnpm --dir web add drizzle-orm@0.45 @neondatabase/serverless@1.2 better-auth@1.7 @better-auth/api-key@1.7 web-push@3.6 exceljs@4.4 @vercel/functions` and `pnpm --dir web add -D drizzle-kit@0.31 vitest@5 @electric-sql/pglite @playwright/test@1.64 @types/web-push`.
- [ ] **Step 2:** `vercel link --cwd web --project cdc-board --yes`, then `vercel integration add neon --cwd web --no-claim`. If the CLI asks for browser terms acceptance, stop and ask the user. Then `vercel env pull web/.env.local --yes --cwd web`. Expected: `DATABASE_URL` present (check the variable names only; never print values).
- [ ] **Step 3:** `web/vercel.ts`: `crons: [{ path: '/api/cron/daily', schedule: '30 1 * * *' }]` (07:00 IST). Headers: CSP `default-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
- [ ] **Step 4:** Verify with `pnpm --dir web build`. Expected: build succeeds. Commit.

### Task 3: ERP parsers + fixtures

**Files:**
- Create: `web/lib/erp/{time,notices,jobs,classify}.ts`.
- Create: `web/test/fixtures/{notices.xml,jobs.xml,job-detail.html,login.html}`.
- Create: `web/scripts/make-fixtures.mjs`.
- Test: `web/lib/erp/*.test.ts`.

**Interfaces:**
- Produces:
  - `parseIstDateTime(raw: string): Date | null`. Accepts `DD-MM-YYYY HH:MM` and `YYYY-MM-DD HH:MM`; returns null otherwise.
  - `type NoticeRecord = { noticeKey: string; noticeId: string; year: string; type: string; category: string; company: string; content: string; noticeBy: string; rawDateTime: string; noticeAt: Date | null; hasAttachments: boolean }`
  - `parseNoticesXml(xml: string): NoticeRecord[]`. Ports `monitor-server/monitor.js` `parseXMLNotices` (cell order 0 id, 1 type, 2 category, 3 company, 4 content, 5 noticeBy, 6 dateTime, 7 download).
  - `type JobListing = { jobKey; year; comId; jnfId; company; profile; ctc: number | null; currency; hasCompanyDetails; hasPPT; hasJD; resumeStart: Date | null; resumeEnd: Date | null; interviewDate; contract }`. There is **no** application status field.
  - `parseJobListXml(xml: string): JobListing[]`
  - `type JobDetail = { formType: string; designation: string; description: string; fields: Record<string, string> }`
  - `parseJobDetailHtml(html: string): JobDetail | null`. Ports `monitor-server/job-parser.js`.
  - `classifyErpResponse(body: string): 'notices_grid' | 'jobs_grid' | 'job_detail' | 'no_session' | 'unknown'`

- [ ] **Step 1: `make-fixtures.mjs`.**
  - Inputs: `../ERP_Job_Board.har` (entries 24 and 40) and `../Notice_Board_Response.xml`.
  - Trim notices to the first 150 rows.
  - Blank job cell 8 in every row.
  - Write a synthetic `login.html` containing `<form` and `login`.
  - Run it once; commit only the fixtures.
- [ ] **Step 2: failing tests.**
  - `parseJobListXml(jobs.xml)` has 62 entries, with 62 unique `jobKey`s.
  - The first entry equals `{company: 'Accenture India Private Limited', profile: 'Elite Technology Engineer', ctc: 1815000, currency: 'INR', jobKey: '2026-2027-171-3'}`.
  - `resumeEnd.toISOString() === '2026-10-22T08:30:00.000Z'`.
  - No entry has an `applicationStatus` key.
  - `parseJobDetailHtml(job-detail.html)` gives `formType 'PLACEMENT'`, `designation 'Associate - BusinessAnalyst'`, 23 fields, and `fields['If Yes, minimum CGPA required'] === '7.0'`.
  - `parseNoticesXml(notices.xml)` has length 150; every record has a non-empty `noticeKey` and a non-null `noticeAt`.
  - `parseIstDateTime('27-07-2025 13:48').toISOString() === '2025-07-27T08:18:00.000Z'`.
  - `parseIstDateTime('2026-10-29 23:59')` gives `'2026-10-29T18:29:00.000Z'`.
  - `parseIstDateTime('garbage') === null`.
  - `classifyErpResponse` returns the right label for each fixture, including `'no_session'` for `login.html`.
- [ ] **Step 3:** `pnpm --dir web exec vitest run lib/erp`. Expected: FAIL (modules missing).
- [ ] **Step 4:** Implement the four modules. Regex-based like the originals; no DOM library.
- [ ] **Step 5:** Run the tests. Expected: PASS. Commit.

### Task 4: Database schema

**Files:** Create `web/lib/db/schema.ts`, `web/lib/db/client.ts`, migrations in `web/drizzle/`. Test: `web/lib/db/schema.test.ts`.

**Interfaces:**
- Produces:
  - `getDb(): Db`. Lazy module-level singleton over `Pool` from `@neondatabase/serverless` with `drizzle-orm/neon-serverless`, plus `attachDatabasePool(pool)`.
  - `type Db`. Tables exported by name: `notices, jobs, jobDetails, jobSightings, jobStars, syncState, contributorState, uploads, events, pushSubscriptions, deadlineAlertsSent, rateLimits`. Better Auth tables are generated in Task 5.
- Columns follow §7, plus:
  - `notices`: `upload_id`, `verified` (sightings ≥ 2), `last_seen_at`.
  - `jobs`: `upload_id`, `verified`, `last_seen_at`, `resume_start` / `resume_end` as `timestamptz`.
  - `job_stars (user_id, job_key)`: primary key on both.
  - `rate_limits (key text, window_start timestamptz, count int)`: primary key `(key, window_start)`.
  - `events`: `id bigserial, type text, ref_key text, title text, body text, verified bool, created_at`.
  - `push_subscriptions.prefs jsonb` default `{"types":["notice.new","job.new","job.window_changed","deadline"],"jobsScope":"eligible","noticeTypes":[],"companyContains":"","minCtcLpa":null}`.
  - Indexes:
    - `notices(notice_at desc)`
    - `jobs(resume_end desc)`
    - `events(created_at desc)`
    - `job_sightings(user_id)`

- [ ] **Step 1: failing test.** `createTestDb()` migrates. Inserting a notice and a job, then selecting them back, round-trips `noticeAt` and `resumeEnd` exactly.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Write the schema, run `pnpm --dir web exec drizzle-kit generate`, and implement `createTestDb`.
- [ ] **Step 4:** Run the test (PASS). Then `pnpm --dir web exec drizzle-kit migrate` against Neon (reads `.env.local`). Expected: migrations applied. Commit.

### Task 5: Auth, sessions, leases and steering

**Files:**
- Create: `web/lib/auth.ts`, `web/lib/auth-client.ts`, `web/lib/session.ts`.
- Create: `web/app/api/auth/[...all]/route.ts`, `web/app/sign-in/page.tsx`, `web/proxy.ts`.
- Create: `web/lib/sync/lease.ts`, `web/lib/sync/steering.ts`, `web/lib/sync/ratelimit.ts`.
- Tests: `*.test.ts` next to each lib file.

**Interfaces:**
- Produces:
  - `auth` (Better Auth). Google provider with `hd: 'iitkgp.ac.in'` hint. A `databaseHooks.user.create.before` that throws unless `email_verified && email.endsWith('@kgpian.iitkgp.ac.in')`. The same check runs on every sign-in. Plugins: `apiKey()` from `@better-auth/api-key`, then `nextCookies()` last.
  - `isAllowedEmail(email: string, verified: boolean): boolean`
  - `requireUser(): Promise<{ id: string; email: string; isAdmin: boolean }>`. Redirects to `/sign-in`.
  - `requireApiKeyUser(req: Request): Promise<{ id: string } | Response>`. Reads `Authorization: Bearer <key>`; returns a 401 Response if invalid.
  - `isAdmin(email)` from the `ADMIN_EMAILS` env var (comma-separated).
  - `acquireNoticesLease(db, userId, now: Date, freshnessMin: number): Promise<{ granted: true; leaseId: string; expiresAt: Date } | { granted: false }>`. One atomic `UPDATE … WHERE (lease_expires_at IS NULL OR lease_expires_at < now) AND (last_success_at IS NULL OR last_success_at < now - freshness) RETURNING`, seeding the `sync_state` row if absent.
  - `completeLease(db, leaseId, contentHash, now): Promise<boolean>`
  - `effectiveFreshnessMin(now: Date, base: number): number`. Returns base×3 between 00:00 and 07:00 IST.
  - `computeNextCheckinSec(recentCheckins: number, windowMin: number, freshnessMin: number, rand: () => number): number`
  - `isJobsDue(state: { jobsLastUploadAt: Date | null }, now, freshnessMin): boolean` (due if older than 2×freshness).
  - `consumeRateLimit(db, key: string, limit: number, windowSec: number, now): Promise<boolean>`

- [ ] **Step 1: failing tests.**
  - `isAllowedEmail('a@kgpian.iitkgp.ac.in', true)` is true.
  - It is false for `('a@gmail.com', true)`, `('a@kgpian.iitkgp.ac.in', false)` and `('a@kgpian.iitkgp.ac.in.evil.com', true)`.
  - `acquireNoticesLease` concurrent calls grant once: two `Promise.all` calls on one PGlite db produce exactly one `granted`.
  - Re-acquire within freshness gives `granted: false`; after `completeLease` and advancing `now` past freshness, it gives `granted: true`.
  - An expired unfinished lease can be re-acquired after 90 s.
  - `computeNextCheckinSec` always stays within [300, 21600]:
    - for 0 recent check-ins over a 60-min window at freshness 10 with `rand=()=>0.5`, it returns 300;
    - for 600 recent check-ins in 60 min, it returns > 3000.
  - `effectiveFreshnessMin` at `2026-10-29T20:00:00Z` (01:30 IST) is 30.
  - `consumeRateLimit` allows `limit` calls and then denies within the window.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Steering rule:

```
targetPerWindow = windowMin / freshnessMin
perClient       = freshnessMin*60 * max(1, recentCheckins / max(targetPerWindow, 1))
result          = clamp(perClient * (0.7 + 0.6*rand()), 300, 21600)
```

- [ ] **Step 4:** Generate the Better Auth tables with `pnpm dlx auth@latest generate --config lib/auth.ts`, then run `drizzle-kit generate` and `drizzle-kit migrate`. `proxy.ts` redirects to `/sign-in` when `getSessionCookie()` is missing, for every path except `/sign-in`, `/privacy`, `/api/auth/*`, `/api/sync/*`, `/api/cron/*`, `/sw.js`, `/manifest.webmanifest` and static assets.
- [ ] **Step 5:** Run tests. Expected: PASS. Commit.

### Task 6: Upload reading, integrity and ingest

**Files:** Create `web/lib/sync/{upload,integrity,ingest}.ts`. Test: `web/lib/sync/ingest.test.ts`, `upload.test.ts`, `integrity.test.ts`.

**Interfaces:**
- Consumes: Task 3 parsers, Task 4 tables, `completeLease`.
- Produces:
  - `readUploadBody(req: Request, declaredSha256: string): Promise<{ text: string } | { error: 'too_large' | 'bad_gzip' | 'hash_mismatch' }>`. Reads up to 4 MB compressed; streams through `DecompressionStream('gzip')` aborting past 8 MB; checks the SHA-256 of the decompressed text.
  - `checkNoticeCoverage(storedKeys: Set<string>, incoming: NoticeRecord[]): { ok: boolean; ratio: number }`. Always ok when `storedKeys.size < 100`.
  - `limitNewJobs(newKeys: string[], recentNewByUser: number, cap = 15): { accepted: string[]; unverified: string[] }`
  - `type IngestResult = { uploadId: number; result: 'accepted' | 'rejected'; reason?: string; counts: { new: number; updated: number }; events: Array<{ type: string; refKey: string; title: string; body: string; verified: boolean }>; summaryOnly: boolean }`
  - `ingestNotices(db, args: { userId: string; leaseId: string | null; xml: string; sha256: string; now: Date }): Promise<IngestResult>`
  - `ingestJobs(db, args: { userId: string; xml: string; sha256: string; now: Date }): Promise<IngestResult>`. Upserts jobs, records `job_sightings` for every listed key, updates `contributor_state`, and emits `job.new` / `job.window_changed` (resume window changed by more than 1 minute).
  - `ingestJobDetail(db, args: { userId: string; jobKey: string; html: string; sha256: string; now: Date }): Promise<IngestResult>`. Rejected unless the user has a sighting for `jobKey`.
  - Every call inserts an `uploads` row (never the body). Upserts run in one `db.transaction`.
  - Verification:
    - Notices store `first_contributor_id`; `verified` becomes true the first time an upload from a **different** user includes the key.
    - Jobs: `verified` = (distinct users in `job_sightings` for the key) ≥ 2.
  - Summary mode: `summaryOnly` is true for the first ingest into an empty `notices` (or empty `jobs`) table, and for a notices ingest when `sync_state.last_success_at` is > 6 h old.

- [ ] **Step 1: failing tests.**
  - `ingest rejects login page`: login fixture gives `result 'rejected'`, `reason 'not_erp_grid'`, and no rows change.
  - The first notices ingest into an empty db inserts 150 rows with `summaryOnly: true`.
  - A second identical ingest gives `counts.new 0` and no events.
  - Adding one synthetic row produces one `notice.new` event.
  - `missing notices are kept, not deleted`: after an ingest without 5 rows, there are still 150 rows, and those 5 keep their old `last_seen_at`.
  - The coverage check rejects an upload with 50 of 150 known keys.
  - `stale upload older than last success is ignored`: an ingest with `now` before `sync_state.last_success_at` gives `result 'rejected'`, `reason 'stale'`.
  - Jobs:
    - With the jobs table pre-seeded with 1 unrelated job (so not summary mode), user A's ingest inserts 62 jobs and 62 sightings, all `verified=false`. Events contain exactly 15 `job.new`; the other 47 are stored without events (new-job cap).
    - User B's ingest of the same file makes all 62 `verified=true` and emits no new events.
    - Ingest into an empty jobs table gives `summaryOnly: true`.
  - Changing one job's `resumeEnd` emits `job.window_changed`.
  - `ingestJobDetail` for a key the user never saw gives `rejected 'not_sighted'`.
  - `readUploadBody` returns `hash_mismatch`, `bad_gzip`, and `too_large` (gzip bomb of 9 MB zeros) as appropriate.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit.

### Task 7: Alerts — fan-out, push, reminders, sync routes

**Files:**
- Create: `web/lib/alerts/{fanout,push,reminders}.ts`.
- Create: `web/app/api/sync/{checkin,upload,unchanged}/route.ts`.
- Create: `web/app/api/push/{subscribe,unsubscribe,prefs}/route.ts`, `web/app/api/cron/daily/route.ts`.
- Tests: next to each lib file, plus `web/app/api/sync/routes.test.ts` (calls exported `POST` handlers with `Request` objects, `getDb` mocked to PGlite).

**Interfaces:**
- Consumes: Tasks 5–6.
- Produces:
  - `type Sub = { id: number; userId: string; prefs: Prefs; kind: 'web' | 'extension' }`
  - `type PushMessage = { subId: number; title: string; body: string; url: string }`
  - `planFanout(events: IngestResult['events'], subs: Sub[], eligibility: Map<string, Set<string>> /*userId→jobKeys*/, stars: Map<string, Set<string>>, sentLastHour: Map<number, number>, summaryOnly: boolean): PushMessage[]`. Pure. Applies the §10 targeting and the per-recipient breaker.
  - `sendPushes(db, messages: PushMessage[]): Promise<{ sent: number; removed: number }>`. Uses `web-push` with `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Deletes the sub on 404/410 and bumps `failure_count` on other errors.
  - `findDueReminders(db, now): Promise<IngestResult['events']>`. Covers jobs with a `resume_end` in (now, now+threshold] and no `deadline_alerts_sent` row; inserts those rows in the same transaction.
- Route contracts (all JSON except the upload body):
  - `POST /api/sync/checkin` (Bearer key). Body: `{ extVersion: string, erpSession: boolean }`. Returns `{ nextCheckinSec, notices: { granted, leaseId?, leaseExpiresAt?, contentHash }, jobs: { due: boolean, lastHash: string | null }, detailsWanted: string[] /* ≤5, sighted by caller, no details */ }`. Rate limit 30/hour per user. It also runs `findDueReminders`, then fan-out.
  - `POST /api/sync/upload` (Bearer key). Headers: `Content-Encoding: gzip`, `X-Kind: notices|jobs|jobDetail`, `X-Sha256`, optional `X-Lease-Id`, `X-Job-Key`. The body is gzip bytes. Calls `readUploadBody`, then the matching `ingest*`, then `completeLease` for notices, then fan-out. Returns `{ accepted: boolean, reason?, counts }`. Rate limit 60/hour per user.
  - `POST /api/sync/unchanged` (Bearer key). Body: `{ kind: 'notices' | 'jobs', leaseId?: string, sha256: string }`. Accepted only if the sha matches the stored hash (notices: `sync_state`; jobs: `contributor_state.jobs_last_hash`); marks fresh.
  - `POST /api/push/subscribe` (session). Body: `{ subscription: PushSubscriptionJSON, kind: 'web' | 'extension' }`. API key allowed when kind=extension.
  - `/unsubscribe`: `{ endpoint }`. `PUT /api/push/prefs`: `{ endpoint, prefs }`.
  - `GET /api/cron/daily`: requires `Authorization: Bearer ${CRON_SECRET}`. Runs `findDueReminders` and fan-out, prunes `events` and `uploads` older than 60 days and `rate_limits` older than 1 day.

- [ ] **Step 1: failing tests.**
  - `planFanout`:
    - an eligible-scope user gets `job.new` only for sighted or starred keys;
    - an `all`-scope user with `minCtcLpa: 20` doesn't get a 17 LPA job;
    - with 7 notice events, a user gets 1 summary message;
    - `summaryOnly` gives exactly one message per sub.
  - `sendPushes removes subscriptions on 410` (web-push mocked).
  - `findDueReminders` fires 24h once, then 6h, and never repeats a pair.
  - Routes:
    - checkin without a key gives 401;
    - checkin from two users gives one lease;
    - upload with a wrong lease id gives `accepted:false, reason 'lease'`;
    - an unchanged-path call with the wrong sha is rejected;
    - the cron route without a secret gives 401.
- [ ] **Step 2:** Run (FAIL). **Step 3:** Implement. **Step 4:** Run (PASS). Commit.

### Task 8: Website pages, export, PWA, connect flow, admin

**Files:**
- Create the `web/app/(app)/` pages: `page.tsx` (board), `jobs/page.tsx` + `jobs/JobsTable.tsx` (client), `notices/page.tsx`, `alerts/page.tsx` + `alerts/PushToggle.tsx`, `extension/page.tsx`, `admin/page.tsx`.
- Create `web/app/privacy/page.tsx`, `web/app/manifest.ts`, `web/public/sw.js`, `web/public/icons/{192,512}.png`.
- Create `web/app/extension/connect/route.ts`, `web/app/api/jobs/export/route.ts`, `web/app/api/jobs/[key]/star/route.ts`, `web/app/api/admin/...`.
- Create `web/lib/export/jobsWorkbook.ts`. Tests: `jobsWorkbook.test.ts`, `e2e/*.spec.ts`.

**Interfaces:**
- Consumes: DB, `requireUser`, `requireAdmin`.
- Produces:
  - `buildJobsWorkbook(rows: Array<JobListing & { detail: JobDetail | null; status: 'upcoming' | 'open' | 'closed' | 'unknown'; verified: boolean }>): Promise<Buffer>`. Same columns as `monitor-server/job-export.js`, plus a `Verified` column.
  - `GET /api/board/notices?since=<ISO>&limit=<≤500>` and `GET /api/board/jobs`. Session cookie **or** Bearer API key. They return `{ updatedAt, items: [...] }` with the same shared fields the pages show (jobs include `detail`, `verified`, `sighted: boolean` for the caller). Used by the extension's personal mode when connected. Rate limit 60/hour per user.
  - `GET /extension/connect?redirect_uri=https://<id>.chromiumapp.org/`. Requires a session. 400 unless `<id>` is in `ALLOWED_EXTENSION_IDS`. Creates an API key named `extension <date>` via `auth.api.createApiKey`. 302s to `${redirect_uri}#key=<key>`.
- UI requirements:
  - Server components fetch everything for the page in one request.
  - Jobs page: same filters and sort as today's `monitor-server/public/jobs.html`, plus an "Eligible for me" toggle (sightings), a star button, a verified/"1 source" badge, and an "Updated N min ago" banner.
  - Notices: search plus type/category filters, 50 per page.
  - Alerts page: push toggle (`PushManager.subscribe` with `NEXT_PUBLIC_VAPID_PUBLIC_KEY`), prefs form, and an iOS "Add to Home Screen" hint when `navigator.standalone` is undefined on iOS.
  - Admin: last 200 uploads, a "delete effects of upload" button, ban user (revokes keys, removes sightings).
  - Privacy page: lists exactly what is uploaded and stored (§2 anti-goals, §7 tables, §6.7–6.8).
- [ ] **Step 1: failing tests.**
  - `buildJobsWorkbook` read back with exceljs has row count = input + 1, a `Verified` column, and a frozen header.
  - Playwright against `pnpm --dir web dev` with a test session:
    - an unauthenticated `/jobs` redirects to `/sign-in`;
    - a signed-in `/jobs` shows the seeded jobs, and the search box narrows to 2 for `Cars24`;
    - the export download is `.xlsx`.
  - Test sessions are created by a dev-only `/api/test/session` route guarded by `NODE_ENV==='test'`.
- [ ] **Step 2:** Run (FAIL). **Step 3:** Implement. **Step 4:** Run (PASS); check the phone layout at 375 px with the browser pane. Commit.

### Task 9: Extension contributor module

**Files:**
- Create: `sync-core.js` (UMD: `module.exports` under Node, `globalThis.SyncCore` in the SW), `sync.js`. Test: `web/test/sync-core.test.ts` (requires `../../sync-core.js`).
- Modify: `manifest.json`:
  - add the `identity` permission and the site host permission `https://<prod-domain>/*`;
  - add a `key` for a stable development ID;
  - version `3.1`.
- Modify: `background.js` (`importScripts('sync-core.js','sync.js')`; gate the existing polling), `popup.html` / `popup.js` (Connect button, contributor toggle, last-contributed line).

**Interfaces:**
- Consumes: the Task 7 route contracts; Task 1 spike results.
- Produces (in `sync-core.js`):
  - `redactJobListXml(xml: string): string`. Blanks the CDATA of the 9th `<cell>` (index 8) in every `<row>`; everything else is byte-identical.
  - `classifyErpResponse(body)`. Same semantics as the web version.
  - `sha256Hex(text): Promise<string>`
  - `gzip(text): Promise<Uint8Array>` (CompressionStream).
  - `containsRollNumber(body, roll): boolean`
- Behaviour (in `sync.js`):
  - Store `{ apiKey, siteUrl, contributor: true }` in `chrome.storage.local`, and `nextCheckinAt` there too.
  - `chrome.alarms` named `cdc-sync` fires every 1 min, but acts only when `Date.now() >= nextCheckinAt`.
  - Cycle:
    1. Probe the ERP session (a notices fetch only when granted; otherwise a cheap `HEAD` of `TPStudent.jsp`).
    2. Check in.
    3. If granted: fetch notices, classify, hash; if the hash equals `contentHash`, call `/unchanged`, else upload gzip.
    4. If `jobs.due`: fetch jobs, classify, `redactJobListXml`, hash; upload or call unchanged.
    5. For each `detailsWanted` (max 5): fetch the detail page; skip if `containsRollNumber`; upload.
    6. Schedule `nextCheckinSec`.
  - Any `no_session` result stops the cycle and sets `nextCheckinAt` to +15 min.
  - Roll number source: the existing job-board scraping (`job-board.js` reads it from ERP pages); never sent to the site.
  - Connect: `chrome.identity.launchWebAuthFlow({ url: siteUrl + '/extension/connect?redirect_uri=' + chrome.identity.getRedirectURL(), interactive: true })`, then parse `#key=`.
  - Push (if `EXT_PUSH_OK`): subscribe in the SW and POST `/api/push/subscribe` with kind `extension`. On `push`, show `chrome.notifications` using `icons/icon128.png`. Otherwise fall back as Task 1 records.
  - Personal polling gate in `background.js`: when `apiKey` is set and the last successful site contact was < 30 min ago, skip the existing ERP polling and read `GET /api/board/notices?since=` and `/api/board/jobs` (defined in Task 8). Otherwise keep the old polling with a minimum interval of 15 min.
- [ ] **Step 1: failing tests.**
  - `redactJobListXml(jobs fixture with status 'Y' restored)` leaves no `CDATA[Y]` in cell 8, and the web `parseJobListXml` on the result still gives 62 jobs.
  - `classifyErpResponse(login.html) === 'no_session'`.
  - `containsRollNumber('…22NA30011…','22NA30011')` is true.
- [ ] **Step 2:** Run (FAIL). **Step 3:** Implement. **Step 4:** Run (PASS).
- [ ] **Step 5: manual checklist.** Reload unpacked; connect; contributor toggle on. Then:
  - one cycle uploads notices and jobs (check the admin page);
  - logging out of ERP gives no upload and a 15-min backoff;
  - the old polling stops when connected.
- [ ] **Step 6:** Commit.

### Task 10: Store listing, docs, preview deploy

**Files:** Create `CHROMEWEBSTORE.md` (per the `/chrome-extensions` template: every permission and host permission justified; privacy disclosure that matches `/privacy`). Modify `CLAUDE.md` (new architecture, commands, deprecation of `monitor-server/`).

- [ ] **Step 1: user steps (stop and ask).**
  - Create a Google OAuth web client with redirect `https://<preview-domain>/api/auth/callback/google` and the production equivalent.
  - Provide the client id and secret, set via `vercel env add`.
- [ ] **Step 2:** Set the remaining env vars with `vercel env add`:
  - `BETTER_AUTH_SECRET` (random)
  - `VAPID_*`
  - `CRON_SECRET`
  - `ADMIN_EMAILS`
  - `ALLOWED_EXTENSION_IDS`
  - `FRESHNESS_MINUTES=10`
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`

  Production `BETTER_AUTH_URL` = the production domain; leave Preview unset.
- [ ] **Step 3:** Ask the user before deploying. Then `vercel deploy --cwd web` (preview). Check in order:
  - (a) a kgpian sign-in works;
  - (b) a non-kgpian account is refused;
  - (c) the extension connects and a full contributor cycle lands data;
  - (d) a push reaches the user's phone.
- [ ] **Step 4:** Ask the user before `vercel deploy --prod --cwd web`. Commit docs.

### Out of this plan (cutover, user-driven)

Running the VM in parallel, stopping it, rotating the VM's ERP/Gmail credentials, removing `monitor-server/`, and publishing to the Chrome Web Store follow §14 after the user confirms the preview.
