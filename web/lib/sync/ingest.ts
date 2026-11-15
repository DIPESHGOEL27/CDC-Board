import { createHash } from "node:crypto";
import { and, count, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { contributorState, deadlineAlertsSent, events, jobDetails, jobListingPages, jobSightings, jobs, notices, uploads } from "@/lib/db/schema";
import { classifyErpResponse } from "@/lib/erp/classify";
import { parseJobDetailHtml, parseJobListXml, type JobListing } from "@/lib/erp/jobs";
import { parseJobListingHtml } from "@/lib/erp/listing";
import { parseNoticeDetailHtml, parseNoticesXml, sameNoticeText, type NoticeRecord } from "@/lib/erp/notices";
import { checkNoticeCoverage, limitNewJobs } from "./integrity";
import { getNoticesState } from "./lease";

export type IngestEvent = {
  type: string; // notice.new | job.new | job.window_changed | deadline.24h | deadline.6h | deadline.1h
  refKey: string;
  title: string;
  body: string;
  verified: boolean;
  meta: { noticeType?: string; company: string; ctc?: number | null; currency?: string };
};

/** The stored part of an event (meta is only used for routing alerts). */
export const eventRow = (e: IngestEvent) => ({ type: e.type, refKey: e.refKey, title: e.title, body: e.body, verified: e.verified });

export type IngestResult = {
  uploadId: number;
  result: "accepted" | "rejected";
  reason?: string;
  counts: { new: number; updated: number };
  events: IngestEvent[];
  summaryOnly: boolean;
};

type UploadMeta = { userId: string; kind: string; sha256: string; bytes?: number };

const SUMMARY_GAP_MS = 6 * 60 * 60 * 1000;
// Each sync rewrites only notices from the last two days (or since the last sync, after a longer gap): older ones were
// stored and confirmed by many syncs already, and rewriting ~700 rows every few minutes only costs the database.
const RECENT_NOTICES_MS = 48 * 60 * 60 * 1000;
const GAP_MARGIN_MS = 60 * 60 * 1000;
const NEW_JOB_WINDOW_MS = 30 * 60 * 1000;
const WINDOW_CHANGE_MS = 60 * 1000;
const INSERT_CHUNK = 400;

const chunks = <T,>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const snippet = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

async function reject(db: Db, meta: UploadMeta, reason: string): Promise<IngestResult> {
  const [row] = await db
    .insert(uploads)
    .values({ ...meta, bytes: meta.bytes ?? 0, result: "rejected", reason })
    .returning({ id: uploads.id });
  return { uploadId: row.id, result: "rejected", reason, counts: { new: 0, updated: 0 }, events: [], summaryOnly: false };
}

const isPlacementNotice = (n: NoticeRecord) => n.type.trim().toUpperCase() === "PLACEMENT";

function noticeEvent(n: NoticeRecord): IngestEvent {
  return {
    type: "notice.new",
    refKey: n.noticeKey,
    title: `${n.company || "CDC"} · ${n.category || n.type}`,
    body: snippet(n.content),
    verified: false,
    meta: { noticeType: n.type, company: n.company },
  };
}

function jobEvent(type: string, j: JobListing, body: string): IngestEvent {
  return {
    type,
    refKey: j.jobKey,
    title: `${j.company} · ${j.profile}`,
    body,
    verified: false,
    meta: { company: j.company, ctc: j.ctc, currency: j.currency },
  };
}

async function storeEvents(db: Db, list: IngestEvent[]): Promise<void> {
  for (const part of chunks(list, INSERT_CHUNK)) {
    await db.insert(events).values(part.map(eventRow));
  }
}

export async function ingestNotices(
  db: Db,
  args: { userId: string; xml: string; sha256: string; bytes?: number; now: Date },
): Promise<IngestResult> {
  const meta: UploadMeta = { userId: args.userId, kind: "notices", sha256: args.sha256, bytes: args.bytes };
  if (classifyErpResponse(args.xml) !== "notices_grid") return reject(db, meta, "not_erp_grid");
  const all = parseNoticesXml(args.xml);
  if (!all.length) return reject(db, meta, "not_erp_grid");
  // ERP's notice board carries internship notices (for pre-final-year students) beside placement ones; this board is
  // for placements only, so the others are never stored, alerted or read for schedules and rooms.
  const records = all.filter(isPlacementNotice);
  if (!records.length) return reject(db, meta, "no_placement_notices");

  const state = await getNoticesState(db);
  if (state?.lastSuccessAt && args.now < state.lastSuccessAt) return reject(db, meta, "stale");

  // The window this sync rewrites: the last two days, or back to just before the last sync after a longer gap, so a
  // notice posted while nobody synced is still taken. Never synced: everything.
  const since = state?.lastSuccessAt
    ? new Date(Math.min(args.now.getTime() - RECENT_NOTICES_MS, state.lastSuccessAt.getTime() - GAP_MARGIN_MS))
    : null;
  const inWindow = (at: Date | null) => !since || !at || at >= since;
  const [anyStored] = await db.select({ key: notices.noticeKey }).from(notices).limit(1);
  const recent = anyStored ? records.filter((r) => inWindow(r.noticeAt)) : records;
  const stored = await db
    .select({
      key: notices.noticeKey,
      lastSeenAt: notices.lastSeenAt,
      type: notices.type,
      category: notices.category,
      company: notices.company,
      content: notices.content,
      hasAttachments: notices.hasAttachments,
    })
    .from(notices)
    .where(since ? or(gte(notices.noticeAt, since), isNull(notices.noticeAt)) : undefined);
  const storedByKey = new Map(stored.map((s) => [s.key, s]));
  // Coverage is measured against the latest accepted board only (within the window): rows present in an accepted
  // upload all share its timestamp, so a notice CDC deactivated costs coverage once instead of forever.
  const latest = stored.reduce((max, s) => Math.max(max, s.lastSeenAt.getTime()), 0);
  const latestKeys = new Set(stored.filter((s) => s.lastSeenAt.getTime() === latest).map((s) => s.key));
  if (!checkNoticeCoverage(latestKeys, recent).ok) return reject(db, meta, "coverage");

  const summaryOnly =
    !anyStored || Boolean(state?.lastSuccessAt && args.now.getTime() - state.lastSuccessAt.getTime() > SUMMARY_GAP_MS);
  const fresh = recent.filter((r) => !storedByKey.has(r.noticeKey));
  // Updated means CDC changed the notice; a board that only repeats what's stored changes nothing (and so clears no
  // cache: app/api/sync/upload/route.ts).
  const changed = recent.filter((r) => {
    const s = storedByKey.get(r.noticeKey);
    return (
      s !== undefined &&
      (s.type !== r.type || s.category !== r.category || s.company !== r.company || s.content !== r.content || s.hasAttachments !== r.hasAttachments)
    );
  });
  const counts = { new: fresh.length, updated: changed.length };
  const newEvents = fresh.map(noticeEvent);

  return db.transaction(async (tx) => {
    const [upload] = await tx
      .insert(uploads)
      .values({
        ...meta,
        bytes: args.bytes ?? 0,
        result: "accepted",
        counts,
      })
      .returning({ id: uploads.id });

    for (const part of chunks(recent, INSERT_CHUNK)) {
      await tx
        .insert(notices)
        .values(
          part.map((r) => ({
            noticeKey: r.noticeKey,
            noticeId: r.noticeId,
            year: r.year,
            type: r.type,
            category: r.category,
            company: r.company,
            content: r.content,
            rawDateTime: r.rawDateTime,
            noticeAt: r.noticeAt,
            hasAttachments: r.hasAttachments,
            firstSeenAt: args.now,
            lastSeenAt: args.now,
            firstContributorId: args.userId,
            uploadId: upload.id,
          })),
        )
        .onConflictDoUpdate({
          target: notices.noticeKey,
          set: {
            type: sql`excluded.type`,
            category: sql`excluded.category`,
            company: sql`excluded.company`,
            content: sql`excluded.content`,
            // A synced page belongs to the text it was checked against; an edit on ERP asks for it again.
            body: sql`CASE WHEN ${notices.content} = excluded.content THEN ${notices.body} ELSE '' END`,
            bodyVerified: sql`CASE WHEN ${notices.content} = excluded.content THEN ${notices.bodyVerified} ELSE false END`,
            bodyContributorId: sql`CASE WHEN ${notices.content} = excluded.content THEN ${notices.bodyContributorId} END`,
            bodyCheckedAt: sql`CASE WHEN ${notices.content} = excluded.content THEN ${notices.bodyCheckedAt} END`,
            hasAttachments: sql`excluded.has_attachments`,
            lastSeenAt: args.now,
            // Verified once a different contributor's board also contained it.
            verified: sql`${notices.verified} OR ${notices.firstContributorId} <> ${args.userId}`,
          },
        });
    }
    await storeEvents(tx as unknown as Db, newEvents);

    return {
      uploadId: upload.id,
      result: "accepted" as const,
      counts,
      events: newEvents,
      summaryOnly,
    };
  });
}

export async function ingestJobs(
  db: Db,
  args: { userId: string; xml: string; sha256: string; bytes?: number; now: Date },
): Promise<IngestResult> {
  const meta: UploadMeta = { userId: args.userId, kind: "jobs", sha256: args.sha256, bytes: args.bytes };
  // ERP answers an empty grid until the CDC job page has been opened in that session; storing it would
  // mark this contributor's job list fresh and stop later uploads.
  if (/<rows\b/.test(args.xml) && !/<row\b/.test(args.xml)) return reject(db, meta, "empty_grid");
  if (classifyErpResponse(args.xml) !== "jobs_grid") return reject(db, meta, "not_erp_grid");

  const listings = parseJobListXml(args.xml);
  // A pre-final-year student's ERP lists internship JNFs on the same page: no role named, a monthly stipend. A
  // placement grid always names the role, so a grid with no role anywhere isn't one (9 Nov: 129 rows doubled the board).
  if (listings.length && listings.every((j) => !j.profile.trim())) return reject(db, meta, "not_placement_grid");
  const keys = listings.map((j) => j.jobKey);
  const [existing, sighted] = keys.length
    ? await Promise.all([
        db
          .select({
            key: jobs.jobKey,
            company: jobs.company,
            profile: jobs.profile,
            ctc: jobs.ctc,
            currency: jobs.currency,
            hasCompanyDetails: jobs.hasCompanyDetails,
            hasPPT: jobs.hasPPT,
            hasJD: jobs.hasJD,
            resumeStart: jobs.resumeStart,
            resumeEnd: jobs.resumeEnd,
            interviewDate: jobs.interviewDate,
            contract: jobs.contract,
          })
          .from(jobs)
          .where(inArray(jobs.jobKey, keys)),
        db
          .select({ key: jobSightings.jobKey })
          .from(jobSightings)
          .where(and(eq(jobSightings.userId, args.userId), inArray(jobSightings.jobKey, keys))),
      ])
    : [[], []];
  const existingByKey = new Map(existing.map((e) => [e.key, e]));
  // Only jobs that are new or that CDC changed are written: the rest were stored and confirmed by earlier syncs.
  const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
  const changedJob = (j: (typeof listings)[number]) => {
    const b = existingByKey.get(j.jobKey);
    return (
      b !== undefined &&
      (b.company !== j.company ||
        b.profile !== j.profile ||
        b.ctc !== j.ctc ||
        b.currency !== j.currency ||
        b.hasCompanyDetails !== j.hasCompanyDetails ||
        b.hasPPT !== j.hasPPT ||
        b.hasJD !== j.hasJD ||
        b.contract !== j.contract ||
        !sameTime(b.resumeStart, j.resumeStart) ||
        !sameTime(b.resumeEnd, j.resumeEnd) ||
        b.interviewDate !== j.interviewDate)
    );
  };
  // Which jobs this student's ERP shows them is recorded for every listed job, old ones too: a student who joins
  // late still gets "Not for you" right. Only sightings not recorded before are written.
  const alreadySighted = new Set(sighted.map((s) => s.key));
  const newSightings = keys.filter((k) => !alreadySighted.has(k));
  const [{ total }] = await db.select({ total: count() }).from(jobs);
  const [{ recent }] = await db
    .select({ recent: count() })
    .from(jobs)
    .where(
      and(
        eq(jobs.firstContributorId, args.userId),
        gt(jobs.firstSeenAt, new Date(args.now.getTime() - NEW_JOB_WINDOW_MS)),
      ),
    );

  const newKeys = keys.filter((k) => !existingByKey.has(k));
  const { accepted } = limitNewJobs(newKeys, recent);
  const acceptedSet = new Set(accepted);
  const timeDiff = (a: Date | null, b: Date | null) =>
    a && b ? Math.abs(a.getTime() - b.getTime()) > WINDOW_CHANGE_MS : a !== b && Boolean(a || b);

  const newEvents: IngestEvent[] = [];
  const deadlineMoved: string[] = [];
  for (const j of listings) {
    const before = existingByKey.get(j.jobKey);
    if (before && timeDiff(before.resumeEnd, j.resumeEnd)) deadlineMoved.push(j.jobKey);
    if (!before && acceptedSet.has(j.jobKey)) {
      newEvents.push(jobEvent("job.new", j, `Resume upload closes ${formatIst(j.resumeEnd)}`));
    } else if (before && (timeDiff(before.resumeEnd, j.resumeEnd) || timeDiff(before.resumeStart, j.resumeStart))) {
      newEvents.push(jobEvent("job.window_changed", j, `Resume window now closes ${formatIst(j.resumeEnd)}`));
    }
  }

  const toWrite = listings.filter((j) => !existingByKey.has(j.jobKey) || changedJob(j));
  const counts = { new: newKeys.length, updated: toWrite.length - newKeys.length };

  return db.transaction(async (tx) => {
    const [upload] = await tx
      .insert(uploads)
      .values({
        ...meta,
        bytes: args.bytes ?? 0,
        result: "accepted",
        counts,
      })
      .returning({ id: uploads.id });

    for (const part of chunks(toWrite, INSERT_CHUNK)) {
      await tx
        .insert(jobs)
        .values(
          part.map((j) => ({
            ...j,
            firstSeenAt: args.now,
            lastSeenAt: args.now,
            firstContributorId: args.userId,
            uploadId: upload.id,
          })),
        )
        .onConflictDoUpdate({
          target: jobs.jobKey,
          set: {
            company: sql`excluded.company`,
            profile: sql`excluded.profile`,
            ctc: sql`excluded.ctc`,
            currency: sql`excluded.currency`,
            hasCompanyDetails: sql`excluded.has_company_details`,
            hasPPT: sql`excluded.has_ppt`,
            hasJD: sql`excluded.has_jd`,
            resumeStart: sql`excluded.resume_start`,
            resumeEnd: sql`excluded.resume_end`,
            interviewDate: sql`excluded.interview_date`,
            contract: sql`excluded.contract`,
            lastSeenAt: args.now,
          },
        });
    }
    for (const part of chunks(newSightings, INSERT_CHUNK)) {
      await tx
        .insert(jobSightings)
        .values(part.map((jobKey) => ({ jobKey, userId: args.userId, firstSeenAt: args.now })))
        .onConflictDoNothing();
    }

    // Sighting counts (and "verified") change only for the jobs this student sighted for the first time.
    if (newSightings.length) {
      await tx.execute(sql`
        update ${jobs} set sightings = s.c, verified = s.c >= 2
        from (select job_key, count(*)::int as c from ${jobSightings}
              where ${inArray(jobSightings.jobKey, newSightings)}
              group by job_key) s
        where ${jobs.jobKey} = s.job_key`);
    }

    await tx
      .insert(contributorState)
      .values({ userId: args.userId, jobsLastHash: args.sha256, jobsLastUploadAt: args.now })
      .onConflictDoUpdate({
        target: contributorState.userId,
        set: { jobsLastHash: args.sha256, jobsLastUploadAt: args.now },
      });
    await storeEvents(tx as unknown as Db, newEvents);
    // A new deadline (CDC often extends one) gets its own 24, 6 and 1 hour reminders.
    if (deadlineMoved.length) await tx.delete(deadlineAlertsSent).where(inArray(deadlineAlertsSent.jobKey, deadlineMoved));

    return {
      uploadId: upload.id,
      result: "accepted" as const,
      counts,
      events: newEvents,
      summaryOnly: total === 0,
    };
  });
}

export async function ingestJobDetail(
  db: Db,
  args: { userId: string; jobKey: string; html: string; sha256: string; bytes?: number; now: Date },
): Promise<IngestResult> {
  const meta: UploadMeta = { userId: args.userId, kind: "jobDetail", sha256: args.sha256, bytes: args.bytes };
  if (classifyErpResponse(args.html) !== "job_detail") return reject(db, meta, "not_erp_page");

  const [sighting] = await db
    .select()
    .from(jobSightings)
    .where(and(eq(jobSightings.jobKey, args.jobKey), eq(jobSightings.userId, args.userId)));
  if (!sighting) return reject(db, meta, "not_sighted");

  const detail = parseJobDetailHtml(args.html);
  if (!detail) return reject(db, meta, "not_erp_page");

  return db.transaction(async (tx) => {
    const [upload] = await tx
      .insert(uploads)
      .values({ ...meta, bytes: args.bytes ?? 0, result: "accepted", counts: { new: 1, updated: 0 } })
      .returning({ id: uploads.id });
    const row = { ...detail, fetchedAt: args.now, contributorId: args.userId, contentHash: args.sha256, uploadId: upload.id };
    await tx
      .insert(jobDetails)
      .values({ jobKey: args.jobKey, ...row })
      .onConflictDoUpdate({ target: jobDetails.jobKey, set: row });
    return { uploadId: upload.id, result: "accepted" as const, counts: { new: 1, updated: 0 }, events: [], summaryOnly: false };
  });
}

/**
 * Same company once case, punctuation and legal suffixes are ignored. Exact match only: a loose "contains" would let
 * a short name ("EY") vouch for any company that contains it.
 */
function sameCompany(a: string, b: string): boolean {
  const key = (s: string) =>
    s
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/\b(?:pvt|private|ltd|limited|inc|llp|llc|india|the|co)\b/g, " ")
      .replace(/[^a-z0-9]+/g, "");
  const [x, y] = [key(a), key(b)];
  return Boolean(x) && x === y;
}

/**
 * ERP's listing page for a job the contributor's ERP shows them; it must name the job's company. A second
 * contributor whose page parses identically confirms it (verified); one that disagrees replaces an unconfirmed row,
 * so a bad upload is corrected by the next honest one instead of standing forever.
 */
export async function ingestJobListing(
  db: Db,
  args: { userId: string; jobKey: string; html: string; sha256: string; bytes?: number; now: Date },
): Promise<IngestResult> {
  const meta: UploadMeta = { userId: args.userId, kind: "jobListing", sha256: args.sha256, bytes: args.bytes };
  const page = classifyErpResponse(args.html) === "job_listing" ? parseJobListingHtml(args.html) : null;
  if (!page) return reject(db, meta, "not_erp_page");

  const [sighting] = await db
    .select({ company: jobs.company })
    .from(jobSightings)
    .innerJoin(jobs, eq(jobs.jobKey, jobSightings.jobKey))
    .where(and(eq(jobSightings.jobKey, args.jobKey), eq(jobSightings.userId, args.userId)));
  if (!sighting) return reject(db, meta, "not_sighted");
  if (!sameCompany(sighting.company, page.company)) return reject(db, meta, "company_mismatch");

  const content = {
    cgpaCutoff: page.cgpaCutoff,
    bond: page.bond,
    additionalCriteria: page.additionalCriteria,
    description: page.description,
    departments: page.departments,
  };
  const fingerprint = createHash("sha256").update(JSON.stringify(content)).digest("hex");
  const [existing] = await db.select().from(jobListingPages).where(eq(jobListingPages.jobKey, args.jobKey));
  const confirms = Boolean(existing && existing.fingerprint === fingerprint && existing.contributorId !== args.userId);
  // A verified row only changes when its own contributor re-uploads (ERP edited the listing).
  if (existing?.verified && existing.fingerprint !== fingerprint && existing.contributorId !== args.userId) {
    return reject(db, meta, "contradicts_verified");
  }

  return db.transaction(async (tx) => {
    const [upload] = await tx
      .insert(uploads)
      .values({ ...meta, bytes: args.bytes ?? 0, result: "accepted", counts: { new: existing ? 0 : 1, updated: existing ? 1 : 0 } })
      .returning({ id: uploads.id });
    if (confirms) {
      await tx.update(jobListingPages).set({ verified: true }).where(eq(jobListingPages.jobKey, args.jobKey));
    } else if (existing?.fingerprint !== fingerprint || existing?.contributorId === args.userId) {
      const row = {
        ...content,
        fingerprint,
        verified: false,
        fetchedAt: args.now,
        contributorId: args.userId,
        contentHash: args.sha256,
        uploadId: upload.id,
      };
      await tx
        .insert(jobListingPages)
        .values({ jobKey: args.jobKey, ...row })
        .onConflictDoUpdate({ target: jobListingPages.jobKey, set: row });
    }
    return {
      uploadId: upload.id,
      result: "accepted" as const,
      counts: { new: existing ? 0 : 1, updated: existing ? 1 : 0 },
      events: [],
      summaryOnly: false,
    };
  });
}

const MAX_NOTICE_PAGES = 20;
const MAX_NOTICE_PAGE_CHARS = 100_000; // real pages are a few kB; this bounds parsing work per upload
const NOTICE_YEAR = /^\d{4}-\d{4}$/;
const NOTICE_ID = /^\d{1,10}$/;

type NoticePage = { year: string; id: string; html: string };
type StoredBody = { noticeKey: string; content: string; body: string; bodyVerified: boolean; bodyContributorId: string | null };
type BodyUpdate = Partial<Pick<typeof notices.$inferInsert, "body" | "bodyVerified" | "bodyContributorId">>;

// A page may break a notice into lines, not shred it. Real lines average far more than 6 characters (even a
// shortlist with one roll number per line is ~9).
const plausibleLines = (body: string, content: string) =>
  body.split("\n").filter(Boolean).length <= content.length / 6 + 10;

/**
 * What one contributor's page does to one stored notice: null when it doesn't match; otherwise the first copy,
 * a second student's confirmation, a replacement of an unconfirmed copy it contradicts, or nothing ({}).
 * A confirmed copy never changes.
 */
function bodyUpdate(row: StoredBody, body: string, userId: string): BodyUpdate | null {
  if (!sameNoticeText(body, row.content) || !plausibleLines(body, row.content)) return null;
  if (!row.body) return { body, bodyVerified: false, bodyContributorId: userId };
  if (row.body === body) return row.bodyContributorId !== userId && !row.bodyVerified ? { bodyVerified: true } : {};
  return row.bodyVerified ? null : { body, bodyVerified: false, bodyContributorId: userId };
}

function readNoticePages(json: string): NoticePage[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const pages = (parsed as { pages?: unknown })?.pages;
  if (!Array.isArray(pages) || !pages.length || pages.length > MAX_NOTICE_PAGES) return null;
  const valid = pages.every(
    (p: Partial<NoticePage>) =>
      typeof p?.html === "string" &&
      p.html.length <= MAX_NOTICE_PAGE_CHARS &&
      NOTICE_YEAR.test(String(p.year)) &&
      NOTICE_ID.test(String(p.id)),
  );
  return valid ? (pages as NoticePage[]) : null;
}

/**
 * A batch of ERP's own notice pages (ShowContent.jsp), which keep the line breaks the grid strips. A page is stored
 * only on the notice it was fetched for, and only when it is that notice's grid text plus line breaks and what the
 * grid drops (see sameNoticeText): a contributor can't change what a notice says. Links in it are shown only once a
 * second contributor's page parses identically (bodyVerified).
 */
export async function ingestNoticeBodies(
  db: Db,
  args: { userId: string; json: string; sha256: string; bytes?: number; now: Date },
): Promise<IngestResult> {
  const meta: UploadMeta = { userId: args.userId, kind: "noticeBodies", sha256: args.sha256, bytes: args.bytes };
  const pages = readNoticePages(args.json);
  if (!pages) return reject(db, meta, "bad_format");

  const checked: string[] = [];
  const changes: { row: StoredBody; update: BodyUpdate }[] = [];
  let matched = 0;
  for (const page of pages) {
    const detail = classifyErpResponse(page.html) === "notice_detail" ? parseNoticeDetailHtml(page.html) : null;
    if (!detail) continue;
    const rows = await db
      .select({
        noticeKey: notices.noticeKey,
        content: notices.content,
        body: notices.body,
        bodyVerified: notices.bodyVerified,
        bodyContributorId: notices.bodyContributorId,
      })
      .from(notices)
      .where(and(eq(notices.year, page.year), eq(notices.noticeId, page.id)));
    for (const row of rows) {
      checked.push(row.noticeKey);
      const update = bodyUpdate(row, detail.body, args.userId);
      if (!update) continue;
      matched += 1;
      if (Object.keys(update).length) changes.push({ row, update });
    }
  }
  // Checked notices go to the back of the queue, so ones that never match can't crowd out the rest.
  if (checked.length) await db.update(notices).set({ bodyCheckedAt: args.now }).where(inArray(notices.noticeKey, checked));
  if (!matched) return reject(db, meta, "no_match");

  return db.transaction(async (tx) => {
    const counts = {
      new: changes.filter((c) => !c.row.body).length,
      updated: changes.filter((c) => c.row.body).length,
    };
    const [upload] = await tx
      .insert(uploads)
      .values({ ...meta, bytes: args.bytes ?? 0, result: "accepted", counts })
      .returning({ id: uploads.id });
    for (const { row, update } of changes) {
      // Only if nobody changed it since it was read, so two uploads at once can't overwrite each other.
      await tx
        .update(notices)
        .set(update)
        .where(
          and(eq(notices.noticeKey, row.noticeKey), eq(notices.body, row.body), eq(notices.bodyVerified, row.bodyVerified)),
        );
    }
    return { uploadId: upload.id, result: "accepted" as const, counts, events: [], summaryOnly: false };
  });
}

function formatIst(date: Date | null): string {
  if (!date) return "(no deadline listed)";
  return `${date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })} IST`;
}
