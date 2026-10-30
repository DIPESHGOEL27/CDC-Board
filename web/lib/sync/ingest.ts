import { createHash } from "node:crypto";
import { and, count, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { contributorState, events, jobDetails, jobListingPages, jobSightings, jobs, notices, uploads } from "@/lib/db/schema";
import { classifyErpResponse } from "@/lib/erp/classify";
import { parseJobDetailHtml, parseJobListXml, type JobListing } from "@/lib/erp/jobs";
import { parseJobListingHtml } from "@/lib/erp/listing";
import { parseNoticesXml, type NoticeRecord } from "@/lib/erp/notices";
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
  const records = parseNoticesXml(args.xml);
  if (!records.length) return reject(db, meta, "not_erp_grid");

  const state = await getNoticesState(db);
  if (state?.lastSuccessAt && args.now < state.lastSuccessAt) return reject(db, meta, "stale");

  const stored = await db.select({ key: notices.noticeKey, lastSeenAt: notices.lastSeenAt }).from(notices);
  const storedKeys = new Set(stored.map((s) => s.key));
  // Coverage is measured against the latest accepted board only: rows present in an accepted upload all
  // share its timestamp, so a notice CDC deactivated costs coverage once instead of forever.
  const latest = stored.reduce((max, s) => Math.max(max, s.lastSeenAt.getTime()), 0);
  const latestKeys = new Set(stored.filter((s) => s.lastSeenAt.getTime() === latest).map((s) => s.key));
  if (!checkNoticeCoverage(latestKeys, records).ok) return reject(db, meta, "coverage");

  const summaryOnly =
    storedKeys.size === 0 ||
    Boolean(state?.lastSuccessAt && args.now.getTime() - state.lastSuccessAt.getTime() > SUMMARY_GAP_MS);
  const fresh = records.filter((r) => !storedKeys.has(r.noticeKey));
  const newEvents = fresh.map(noticeEvent);

  return db.transaction(async (tx) => {
    const [upload] = await tx
      .insert(uploads)
      .values({
        ...meta,
        bytes: args.bytes ?? 0,
        result: "accepted",
        counts: { new: fresh.length, updated: records.length - fresh.length },
      })
      .returning({ id: uploads.id });

    for (const part of chunks(records, INSERT_CHUNK)) {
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
      counts: { new: fresh.length, updated: records.length - fresh.length },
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
  const keys = listings.map((j) => j.jobKey);
  const existing = keys.length
    ? await db
        .select({ key: jobs.jobKey, resumeStart: jobs.resumeStart, resumeEnd: jobs.resumeEnd })
        .from(jobs)
        .where(inArray(jobs.jobKey, keys))
    : [];
  const existingByKey = new Map(existing.map((e) => [e.key, e]));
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
  for (const j of listings) {
    const before = existingByKey.get(j.jobKey);
    if (!before && acceptedSet.has(j.jobKey)) {
      newEvents.push(jobEvent("job.new", j, `Resume upload closes ${formatIst(j.resumeEnd)}`));
    } else if (before && (timeDiff(before.resumeEnd, j.resumeEnd) || timeDiff(before.resumeStart, j.resumeStart))) {
      newEvents.push(jobEvent("job.window_changed", j, `Resume window now closes ${formatIst(j.resumeEnd)}`));
    }
  }

  return db.transaction(async (tx) => {
    const [upload] = await tx
      .insert(uploads)
      .values({
        ...meta,
        bytes: args.bytes ?? 0,
        result: "accepted",
        counts: { new: newKeys.length, updated: listings.length - newKeys.length },
      })
      .returning({ id: uploads.id });

    for (const part of chunks(listings, INSERT_CHUNK)) {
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
      await tx
        .insert(jobSightings)
        .values(part.map((j) => ({ jobKey: j.jobKey, userId: args.userId, firstSeenAt: args.now })))
        .onConflictDoNothing();
    }

    if (keys.length) {
      await tx.execute(sql`
        update ${jobs} set sightings = s.c, verified = s.c >= 2
        from (select job_key, count(*)::int as c from ${jobSightings}
              where ${inArray(jobSightings.jobKey, keys)}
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

    return {
      uploadId: upload.id,
      result: "accepted" as const,
      counts: { new: newKeys.length, updated: listings.length - newKeys.length },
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
      .replace(/(?:pvt|private|ltd|limited|inc|llp|llc|india|the|co)/g, " ")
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
