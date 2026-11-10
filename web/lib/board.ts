import { and, count, desc, eq, gt, ilike, not, or, type SQL } from "drizzle-orm";
import type { ActionNotice } from "@/lib/actions/extract";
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

/**
 * Every job with details, plus whether this user's extension has seen it, they starred it, and their mark on it.
 * Trimmed for the pages' lists unless `full` (the Excel export, and extensions reading the board).
 */
export async function listJobs(db: Db, userId: string, now = new Date(), { full = false } = {}): Promise<BoardJob[]> {
  const [rows, mySightings, myStars, myMarks, myApplications, [myState]] = await Promise.all([
    db
      .select()
      .from(jobs)
      .leftJoin(jobDetails, eq(jobDetails.jobKey, jobs.jobKey))
      .leftJoin(jobListingPages, eq(jobListingPages.jobKey, jobs.jobKey))
      .orderBy(desc(jobs.resumeEnd)),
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

  return rows.map(({ jobs: j, job_details: d, job_listing_pages: l }) => ({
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
    status: jobStatus(j.resumeStart, j.resumeEnd, now),
    verified: j.verified,
    sightings: j.sightings,
    sighted: sighted.has(j.jobKey),
    starred: starred.has(j.jobKey),
    forMe: forMe({ sighted: sighted.has(j.jobKey), starred: starred.has(j.jobKey), firstSeenAt: j.firstSeenAt }, lastRead),
    mark: marks.get(j.jobKey) ?? null,
    applied: applied.has(j.jobKey),
    trimmed: !full,
    ...jobPages(d, l, full),
  }));
}

export type NoticeQuery = { q?: string; type?: string; category?: string; page?: number; pageSize?: number; since?: Date };

export async function listNotices(db: Db, query: NoticeQuery) {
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
export async function listProgressNotices(db: Db, now = new Date()) {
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
export async function listActionNotices(db: Db, now = new Date()): Promise<ActionNotice[]> {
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
export async function listScheduleNotices(db: Db, now = new Date()): Promise<{ noticeAt: Date | null; text: string }[]> {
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

export async function noticeFilterOptions(db: Db) {
  const [types, categories] = await Promise.all([
    db.selectDistinct({ v: notices.type }).from(notices).orderBy(notices.type),
    db.selectDistinct({ v: notices.category }).from(notices).orderBy(notices.category),
  ]);
  return { types: types.map((t) => t.v).filter(Boolean), categories: categories.map((c) => c.v).filter(Boolean) };
}

/** When the community last refreshed the notice board. */
export async function lastSyncedAt(db: Db): Promise<Date | null> {
  const [row] = await db.select({ at: syncState.lastSuccessAt }).from(syncState).where(eq(syncState.kind, "notices"));
  return row?.at ?? null;
}
