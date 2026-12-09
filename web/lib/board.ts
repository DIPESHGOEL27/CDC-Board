import { and, count, desc, eq, getTableColumns, gt, ilike, not, or, sql, type SQL } from "drizzle-orm";
import type { ActionNotice } from "@/lib/actions/extract";
import { SHARED, sharedRead } from "@/lib/cache/shared";
import type { Db } from "@/lib/db/client";
import { contributorState, erpApplications, jobDetails, jobListingPages, jobMarks, jobSightings, jobStars, jobs, notices, syncState, type JobMark } from "@/lib/db/schema";
import { jobDocuments, noticeAttachmentUrl, type JobDocument } from "@/lib/erp/documents";
import { forMe } from "@/lib/jobs/my-state";
import { listFields } from "@/lib/jobs/summary";
import { noticeDisplayText } from "@/lib/text/format";

export type JobStatus = "upcoming" | "open" | "closed" | "unknown";

export function jobStatus(resumeStart: Date | null, resumeEnd: Date | null, now: Date): JobStatus {
  if (!resumeEnd) return "unknown";
  if (resumeStart && now < resumeStart) return "upcoming";
  return now <= resumeEnd ? "open" : "closed";
}

export type BoardJob = {
  jobKey: string;
  year: string;
  comId: string;
  jnfId: string;
  company: string;
  profile: string;
  ctc: number | null;
  currency: string;
  hasPPT: boolean;
  hasJD: boolean;
  /** Links to the job's files on ERP (company details, PPT, JD). */
  documents: JobDocument[];
  resumeStart: string | null;
  resumeEnd: string | null;
  status: JobStatus;
  verified: boolean;
  sightings: number;
  sighted: boolean;
  starred: boolean;
  /** ERP shows this student the job: yes, no, or unknown (lib/jobs/my-state.ts). */
  forMe: boolean | null;
  /** This student's own mark: applied, or not interested (set on the website). */
  mark: JobMark | null;
  /** ERP shows this student applied (sent by their extension; private to them). */
  applied: boolean;
  /**
   * A list entry: no job descriptions, department names without their degrees, and only the detail fields the list
   * shows (all of it is about 2 MB a page load on a phone). The full pages come from getJobPages when a job opens.
   */
  trimmed: boolean;
  detail: { formType: string; designation: string; description: string; fields: Record<string, string> } | null;
  /** From ERP's listing page (TPJNFView): CGPA cut-off, bond, full JD and allowed departments. */
  listing: {
    cgpaCutoff: string;
    bond: string;
    additionalCriteria: string;
    description: string;
    departments: { name: string; programs: string[] }[];
  } | null;
};

/** A job's details page and listing page, as the board stores them. */
export type JobPages = Pick<BoardJob, "detail" | "listing">;

type DetailRow = typeof jobDetails.$inferSelect;
type ListingRow = typeof jobListingPages.$inferSelect;

function jobPages(d: DetailRow | null, l: ListingRow | null, full: boolean): JobPages {
  return {
    detail: d
      ? { formType: d.formType, designation: d.designation, description: full ? d.description : "", fields: full ? d.fields : listFields(d.fields) }
      : null,
    listing: l
      ? {
          cgpaCutoff: l.cgpaCutoff,
          bond: l.bond,
          additionalCriteria: l.additionalCriteria,
          description: full ? l.description : "",
          departments: full ? l.departments : l.departments.map((dep) => ({ name: dep.name, programs: [] })),
        }
      : null,
  };
}

/** One job's full details and listing pages (null when the board has no such job). */
export async function getJobPages(db: Db, jobKey: string): Promise<JobPages | null> {
  const [row] = await db
    .select({ key: jobs.jobKey, d: jobDetails, l: jobListingPages })
    .from(jobs)
    .leftJoin(jobDetails, eq(jobDetails.jobKey, jobs.jobKey))
    .leftJoin(jobListingPages, eq(jobListingPages.jobKey, jobs.jobKey))
    .where(eq(jobs.jobKey, jobKey));
  return row ? jobPages(row.d, row.l, true) : null;
}

/** A job's full pages and its CV deadline (how long a browser may keep them: a closed job's never change). */
export async function getJobPagesWithEnd(db: Db, jobKey: string): Promise<{ pages: JobPages; resumeEnd: Date | null } | null> {
  const [row] = await db
    .select({ end: jobs.resumeEnd, d: jobDetails, l: jobListingPages })
    .from(jobs)
    .leftJoin(jobDetails, eq(jobDetails.jobKey, jobs.jobKey))
    .leftJoin(jobListingPages, eq(jobListingPages.jobKey, jobs.jobKey))
    .where(eq(jobs.jobKey, jobKey));
  return row ? { pages: jobPages(row.d, row.l, true), resumeEnd: row.end } : null;
}

/** A job as every student sees it, without anyone's own state; JSON-safe so it can sit in the shared cache. */
type SharedJob = Omit<BoardJob, "status" | "sighted" | "starred" | "forMe" | "mark" | "applied" | "trimmed"> & {
  firstSeenAt: string;
};

type JobRow = typeof jobs.$inferSelect;

function sharedJob(j: JobRow, pages: JobPages): SharedJob {
  return {
    jobKey: j.jobKey,
    year: j.year,
    comId: j.comId,
    jnfId: j.jnfId,
    company: j.company,
    profile: j.profile,
    ctc: j.ctc,
    currency: j.currency,
    hasPPT: j.hasPPT,
    hasJD: j.hasJD,
    documents: jobDocuments(j),
    resumeStart: j.resumeStart?.toISOString() ?? null,
    resumeEnd: j.resumeEnd?.toISOString() ?? null,
    verified: j.verified,
    sightings: j.sightings,
    firstSeenAt: j.firstSeenAt.toISOString(),
    ...pages,
  };
}

// Detail fields the list may need (listFields picks the exact labels); the rest stay in the database until a job opens.
const LIST_FIELD_PATTERNS = ["%shortlist%resume%", "%written test%", "%if yes%mode%", "%cgpa criteria%", "%minimum cgpa%", "%bond%"];

/**
 * Every job, trimmed in the query itself: no descriptions, department names only, a handful of detail fields
 * (about 250 KB instead of 2.8 MB from the database).
 */
async function readListJobs(db: Db): Promise<SharedJob[]> {
  const patterns = sql.join(
    LIST_FIELD_PATTERNS.map((p) => sql`${p}`),
    sql`, `,
  );
  const rows = await db
    .select({
      ...getTableColumns(jobs),
      detailKey: jobDetails.jobKey,
      formType: jobDetails.formType,
      designation: jobDetails.designation,
      fields: sql<Record<string, string> | null>`(select jsonb_object_agg(e.key, e.value) from jsonb_each_text(${jobDetails.fields}) e where e.key ilike any (array[${patterns}]))`,
      listingKey: jobListingPages.jobKey,
      cgpaCutoff: jobListingPages.cgpaCutoff,
      bond: jobListingPages.bond,
      additionalCriteria: jobListingPages.additionalCriteria,
      departmentNames: sql<string[] | null>`(select jsonb_agg(d->>'name') from jsonb_array_elements(${jobListingPages.departments}) d)`,
    })
    .from(jobs)
    .leftJoin(jobDetails, eq(jobDetails.jobKey, jobs.jobKey))
    .leftJoin(jobListingPages, eq(jobListingPages.jobKey, jobs.jobKey))
    .orderBy(desc(jobs.resumeEnd));
  return rows.map((r) =>
    sharedJob(r, {
      detail: r.detailKey
        ? { formType: r.formType ?? "", designation: r.designation ?? "", description: "", fields: listFields(r.fields ?? {}) }
        : null,
      listing: r.listingKey
        ? {
            cgpaCutoff: r.cgpaCutoff ?? "",
            bond: r.bond ?? "",
            additionalCriteria: r.additionalCriteria ?? "",
            description: "",
            departments: (r.departmentNames ?? []).map((name) => ({ name, programs: [] })),
          }
        : null,
    }),
  );
}

/**
 * Every job without its pages (no detail or listing: about a tenth of the list's size), for the Board and Schedule,
 * which only need names, dates, pay and documents.
 */
async function readSlimJobs(db: Db): Promise<SharedJob[]> {
  const rows = await db.select().from(jobs).orderBy(desc(jobs.resumeEnd));
  return rows.map((j) => sharedJob(j, { detail: null, listing: null }));
}

async function readFullJobs(db: Db): Promise<SharedJob[]> {
  const rows = await db
    .select()
    .from(jobs)
    .leftJoin(jobDetails, eq(jobDetails.jobKey, jobs.jobKey))
    .leftJoin(jobListingPages, eq(jobListingPages.jobKey, jobs.jobKey))
    .orderBy(desc(jobs.resumeEnd));
  return rows.map(({ jobs: j, job_details: d, job_listing_pages: l }) => sharedJob(j, jobPages(d, l, true)));
}

const parseDate = (iso: string | null) => (iso ? new Date(iso) : null);

/**
 * Every job with details, plus whether this user's extension has seen it, they starred it, and their mark on it.
 * Trimmed for the pages' lists (and shared between students through the cache) unless `full` (the Excel export,
 * and extensions reading the board).
 */
export async function listJobs(
  db: Db,
  userId: string,
  now = new Date(),
  { full = false, slim = false } = {},
): Promise<BoardJob[]> {
  const shared = full
    ? readFullJobs(db)
    : slim
      ? sharedRead(db, "jobs:slim:v1", SHARED.jobs, readSlimJobs)
      : sharedRead(db, "jobs:list:v1", SHARED.jobs, readListJobs);
  const [rows, mySightings, myStars, myMarks, myApplications, [myState]] = await Promise.all([
    shared,
    db.select({ jobKey: jobSightings.jobKey }).from(jobSightings).where(eq(jobSightings.userId, userId)),
    db.select({ jobKey: jobStars.jobKey }).from(jobStars).where(eq(jobStars.userId, userId)),
    db.select({ jobKey: jobMarks.jobKey, mark: jobMarks.mark }).from(jobMarks).where(eq(jobMarks.userId, userId)),
    db.select({ jobKey: erpApplications.jobKey }).from(erpApplications).where(eq(erpApplications.userId, userId)),
    db.select({ at: contributorState.jobsLastUploadAt }).from(contributorState).where(eq(contributorState.userId, userId)),
  ]);
  const lastRead = myState?.at ?? null;
  const sighted = new Set(mySightings.map((s) => s.jobKey));
  const starred = new Set(myStars.map((s) => s.jobKey));
  const marks = new Map(myMarks.map((m) => [m.jobKey, m.mark]));
  const applied = new Set(myApplications.map((a) => a.jobKey));

  return rows.map(({ firstSeenAt, ...j }) => ({
    ...j,
    status: jobStatus(parseDate(j.resumeStart), parseDate(j.resumeEnd), now),
    sighted: sighted.has(j.jobKey),
    starred: starred.has(j.jobKey),
    forMe: forMe({ sighted: sighted.has(j.jobKey), starred: starred.has(j.jobKey), firstSeenAt: new Date(firstSeenAt) }, lastRead),
    mark: marks.get(j.jobKey) ?? null,
    applied: applied.has(j.jobKey),
    trimmed: !full,
  }));
}

export type NoticeQuery = { q?: string; type?: string; category?: string; page?: number; pageSize?: number; since?: Date };

/**
 * Notices, newest first. The unfiltered pages (the home page's latest, the Notices page, extensions' popups) are the
 * same for every student, so they come from the shared cache; a search or filter reads the database.
 */
export async function listNotices(db: Db, query: NoticeQuery) {
  if (query.q || query.type || query.category || query.since) return readNotices(db, query);
  const key = `notices:latest:v2:${query.pageSize ?? ""}:${query.page ?? 1}`;
  const cached = await sharedRead(db, key, SHARED.notices, async (d) => {
    const result = await readNotices(d, query);
    return { ...result, items: result.items.map((n) => ({ ...n, noticeAt: n.noticeAt?.toISOString() ?? null })) };
  });
  return { ...cached, items: cached.items.map((n) => ({ ...n, noticeAt: n.noticeAt ? new Date(n.noticeAt) : null })) };
}

async function readNotices(db: Db, query: NoticeQuery) {
  const pageSize = Math.min(Math.max(query.pageSize ?? 50, 1), 500);
  const page = Math.max(query.page ?? 1, 1);
  const filters: SQL[] = [];
  if (query.type) filters.push(eq(notices.type, query.type));
  if (query.category) filters.push(eq(notices.category, query.category));
  if (query.since) filters.push(gt(notices.firstSeenAt, query.since));
  if (query.q) {
    const like = `%${query.q.replace(/[%_\\]/g, "\\$&")}%`;
    const text = or(ilike(notices.company, like), ilike(notices.content, like), ilike(notices.category, like));
    if (text) filters.push(text);
  }
  const where = filters.length ? and(...filters) : undefined;

  const [items, [{ total }]] = await Promise.all([
    db
      .select({
        noticeKey: notices.noticeKey,
        noticeId: notices.noticeId,
        year: notices.year,
        type: notices.type,
        category: notices.category,
        company: notices.company,
        content: notices.content,
        body: notices.body,
        bodyVerified: notices.bodyVerified,
        noticeAt: notices.noticeAt,
        hasAttachments: notices.hasAttachments,
        verified: notices.verified,
      })
      .from(notices)
      .where(where)
      .orderBy(desc(notices.noticeAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(notices).where(where),
  ]);
  // `text` is what to show (with line breaks); `content` stays the grid's one-line copy.
  const shown = items.map(({ body, bodyVerified, ...n }) => ({
    ...n,
    ...noticeDisplayText({ content: n.content, body, bodyVerified }),
    attachmentUrl: noticeAttachmentUrl(n),
  }));
  return { items: shown, total, page, pageSize };
}

export type BoardNotice = Awaited<ReturnType<typeof listNotices>>["items"][number];

/**
 * Notices posted and first synced since `since`. Both, because a full re-sync (an empty board, or a long gap)
 * stores old notices with a new first-seen time.
 */
export async function countNewNotices(db: Db, since: Date): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(notices)
    .where(and(gt(notices.firstSeenAt, since), gt(notices.noticeAt, since)));
  return n;
}

const ACTION_DAYS = 30;

/** Notices of the last 60 days, for each company's stage (lib/companies/progress.ts); schedules come from the schedule. */
async function readProgressNotices(db: Db, now: Date) {
  const since = new Date(now.getTime() - PROGRESS_DAYS * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ noticeKey: notices.noticeKey, company: notices.company, category: notices.category, noticeAt: notices.noticeAt, content: notices.content, body: notices.body })
    .from(notices)
    .where(and(gt(notices.noticeAt, since), not(ilike(notices.category, "%schedule%"))));
  return rows.map((r) => ({ noticeKey: r.noticeKey, company: r.company, category: r.category, noticeAt: r.noticeAt, text: r.body || r.content }));
}
const PROGRESS_DAYS = 60;

/**
 * Notices from the last month with a link or an extension, for the to-do list: their text as the board shows it, and
 * whether a second student confirmed them (only then are their links offered as links).
 */
async function readActionNotices(db: Db, now: Date): Promise<ActionNotice[]> {
  const since = new Date(now.getTime() - ACTION_DAYS * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      noticeKey: notices.noticeKey,
      company: notices.company,
      category: notices.category,
      noticeAt: notices.noticeAt,
      content: notices.content,
      body: notices.body,
      bodyVerified: notices.bodyVerified,
    })
    .from(notices)
    // With a link, or an extension that moves an earlier notice's deadline without repeating the link.
    .where(and(gt(notices.noticeAt, since), or(ilike(notices.content, "%http%"), ilike(notices.content, "%extend%"))));
  return rows.map((r) => ({ noticeKey: r.noticeKey, company: r.company, category: r.category, noticeAt: r.noticeAt, ...noticeDisplayText(r) }));
}

const SCHEDULE_DAYS = 21;

/**
 * Notices from the last three weeks that look like CDC's placement schedule ("[TEST] …", "[PPT] …"), with their
 * text: the notice page's (line breaks kept) when synced, else the grid's one-line copy.
 */
async function readScheduleNotices(db: Db, now: Date): Promise<{ noticeAt: Date | null; text: string }[]> {
  const since = new Date(now.getTime() - SCHEDULE_DAYS * 24 * 60 * 60 * 1000);
  const looksLikeSchedule = or(
    ilike(notices.category, "%schedule%"),
    ilike(notices.content, "%[TEST]%"),
    ilike(notices.content, "%[PPT%"),
  );
  const rows = await db
    .select({ noticeAt: notices.noticeAt, content: notices.content, body: notices.body })
    .from(notices)
    .where(and(gt(notices.noticeAt, since), looksLikeSchedule));
  return rows.map((r) => ({ noticeAt: r.noticeAt, text: r.body || r.content }));
}

type Dated = { noticeAt: Date | null };

/** Recent notices every student sees alike, from the shared cache (dates pass through it as strings). */
async function cachedNotices<T extends Dated>(db: Db, key: string, read: (db: Db) => Promise<T[]>): Promise<T[]> {
  const rows = await sharedRead(db, key, SHARED.notices, async (d) =>
    (await read(d)).map((r) => ({ ...r, noticeAt: r.noticeAt?.toISOString() ?? null })),
  );
  return rows.map((r) => ({ ...r, noticeAt: r.noticeAt ? new Date(r.noticeAt) : null }) as T);
}

/** Notices of the last 60 days, for each company's stage (lib/companies/progress.ts). */
export const listProgressNotices = (db: Db, now = new Date()) =>
  cachedNotices(db, "notices:progress:v1", (d) => readProgressNotices(d, now));

/** Recent notices with a link or an extension, for the to-do list (read on every page view and check-in). */
export const listActionNotices = (db: Db, now = new Date()) =>
  cachedNotices(db, "notices:action:v1", (d) => readActionNotices(d, now));

/** Recent schedule notices (read on every page view and check-in). */
export const listScheduleNotices = (db: Db, now = new Date()) =>
  cachedNotices(db, "notices:schedule:v1", (d) => readScheduleNotices(d, now));

/** The categories the Notices page filters by (every notice on the board is a placement one). */
const ANNOUNCED_DAYS = 3; // shortlists name their test up to a couple of days ahead

/** Recent notices that announce a test's time ("scheduled from 11:00 PM onwards on 13th November"). */
async function readAnnouncedNotices(db: Db, now: Date): Promise<{ company: string; content: string; noticeAt: Date | null }[]> {
  const since = new Date(now.getTime() - ANNOUNCED_DAYS * 24 * 60 * 60 * 1000);
  return db
    .select({ company: notices.company, content: notices.content, noticeAt: notices.noticeAt })
    .from(notices)
    .where(and(gt(notices.noticeAt, since), sql`${notices.content} ~* 'scheduled[[:space:]]+(from|on)'`));
}

/** For tests only a shortlist or room allocation announced (lib/schedule/announced.ts). */
export const listAnnouncedNotices = (db: Db, now = new Date()) =>
  cachedNotices(db, "notices:announced:v1", (d) => readAnnouncedNotices(d, now));

export async function noticeFilterOptions(db: Db): Promise<{ categories: string[] }> {
  return sharedRead(db, "notices:categories:v1", SHARED.notices, async (d) => {
    const rows = await d.selectDistinct({ v: notices.category }).from(notices).orderBy(notices.category);
    return { categories: rows.map((c) => c.v).filter(Boolean) };
  });
}

/** When the community last refreshed the notice board. */
export async function lastSyncedAt(db: Db): Promise<Date | null> {
  const [row] = await db.select({ at: syncState.lastSuccessAt }).from(syncState).where(eq(syncState.kind, "notices"));
  return row?.at ?? null;
}
