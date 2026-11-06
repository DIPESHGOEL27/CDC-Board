import { and, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { deliverEvents } from "@/lib/alerts/deliver";
import { findDueActionReminders } from "@/lib/actions/reminders";
import { findDueReminders } from "@/lib/alerts/reminders";
import { getDb } from "@/lib/db/client";
import { contributorState, jobDetails, jobListingPages, jobSightings, jobs, notices } from "@/lib/db/schema";
import { roomNoticesWanted } from "@/lib/rooms/store";
import { requireApiKeyUser } from "@/lib/session";
import { acquireNoticesLease, getNoticesState } from "@/lib/sync/lease";
import { consumeRateLimit } from "@/lib/sync/ratelimit";
import {
  ACTIVE_WINDOW_MIN,
  computeNextCheckinSec,
  effectiveFreshnessMin,
  freshnessFromEnv,
  isJobsDue,
} from "@/lib/sync/steering";

const CHECKINS_PER_HOUR = 30;
const MAX_DETAILS_WANTED = 5;
const MAX_LISTINGS_WANTED = 15; // the extension fetches 5, skipping pages that failed for it recently
const MAX_NOTICE_BODIES_WANTED = 10;
const CONFIRM_SLOTS = 3; // of the 10, kept for confirming pages someone else synced (their links show only then)

/**
 * Notice pages (with line breaks) to fetch: notices without one, never-tried first, then the least recently tried
 * (pages that didn't match go to the back); plus unconfirmed pages another student synced, newest first.
 */
async function noticeBodiesWanted(db: ReturnType<typeof getDb>, userId: string): Promise<{ year: string; id: string }[]> {
  const columns = { year: notices.year, id: notices.noticeId };
  const [missing, unconfirmed] = await Promise.all([
    db
      .select(columns)
      .from(notices)
      .where(and(ne(notices.year, ""), eq(notices.body, "")))
      .orderBy(sql`${notices.bodyCheckedAt} asc nulls first`, sql`${notices.noticeAt} desc nulls last`)
      .limit(MAX_NOTICE_BODIES_WANTED),
    db
      .select(columns)
      .from(notices)
      .where(
        and(
          ne(notices.year, ""),
          ne(notices.body, ""),
          eq(notices.bodyVerified, false),
          sql`${notices.bodyContributorId} is distinct from ${userId}`,
        ),
      )
      .orderBy(sql`${notices.noticeAt} desc nulls last`)
      .limit(MAX_NOTICE_BODIES_WANTED),
  ]);
  const confirm = unconfirmed.slice(0, Math.max(CONFIRM_SLOTS, MAX_NOTICE_BODIES_WANTED - missing.length));
  const picked = [...missing.slice(0, MAX_NOTICE_BODIES_WANTED - confirm.length), ...confirm];
  return [...new Map(picked.map((n) => [`${n.year}/${n.id}`, n])).values()];
}

export async function POST(req: Request) {
  const user = await requireApiKeyUser(req);
  if (user instanceof Response) return user;

  const db = getDb();
  const now = new Date();
  if (!(await consumeRateLimit(db, `checkin:${user.id}`, CHECKINS_PER_HOUR, 3600, now))) {
    return Response.json({ error: "rate_limited", nextCheckinSec: 3600 }, { status: 429 });
  }

  const body = (await req.json().catch(() => ({}))) as { erpSession?: unknown };
  const freshness = effectiveFreshnessMin(now, freshnessFromEnv());

  const hasErpSession = body.erpSession === true;
  if (hasErpSession) {
    // Only contributors who can actually fetch ERP count toward steering.
    await db
      .insert(contributorState)
      .values({ userId: user.id, lastCheckinAt: now })
      .onConflictDoUpdate({ target: contributorState.userId, set: { lastCheckinAt: now } });
  }
  const active = await db
    .select({ userId: contributorState.userId })
    .from(contributorState)
    .where(gt(contributorState.lastCheckinAt, new Date(now.getTime() - ACTIVE_WINDOW_MIN * 60_000)));
  const nextCheckinSec = computeNextCheckinSec(active.length, freshness, Math.random);

  // Deadline reminders ride on check-in traffic (no frequent cron on Hobby).
  after(async () => {
    const reminders = [...(await findDueReminders(db, now)), ...(await findDueActionReminders(db, now))];
    await deliverEvents(db, reminders, false, now);
  });

  if (!hasErpSession) {
    return Response.json({
      nextCheckinSec,
      notices: { granted: false, contentHash: null },
      jobs: { due: false, lastHash: null },
      detailsWanted: [],
      listingsWanted: [],
      noticeBodiesWanted: [],
      roomListsWanted: [],
    });
  }

  const lease = await acquireNoticesLease(db, user.id, now, freshness);
  const state = await getNoticesState(db);
  const [mine] = await db.select().from(contributorState).where(eq(contributorState.userId, user.id));
  const detailsWanted = await db
    .select({ jobKey: jobSightings.jobKey })
    .from(jobSightings)
    .innerJoin(jobs, eq(jobs.jobKey, jobSightings.jobKey))
    .leftJoin(jobDetails, eq(jobDetails.jobKey, jobSightings.jobKey))
    .where(and(eq(jobSightings.userId, user.id), isNull(jobDetails.jobKey)))
    .orderBy(sql`${jobs.resumeEnd} desc nulls last`)
    .limit(MAX_DETAILS_WANTED);
  // Listing pages (CGPA cut-off, full JD, allowed departments) for jobs this contributor's ERP shows them:
  // missing ones, and ones only someone else has uploaded so far (a second matching page confirms them).
  const listingsWanted = await db
    .select({ jobKey: jobSightings.jobKey })
    .from(jobSightings)
    .innerJoin(jobs, eq(jobs.jobKey, jobSightings.jobKey))
    .leftJoin(jobListingPages, eq(jobListingPages.jobKey, jobSightings.jobKey))
    .where(
      and(
        eq(jobSightings.userId, user.id),
        or(
          isNull(jobListingPages.jobKey),
          and(eq(jobListingPages.verified, false), ne(jobListingPages.contributorId, user.id)),
        ),
      ),
    )
    .orderBy(sql`${isNull(jobListingPages.jobKey)} desc`, sql`${jobs.resumeEnd} desc nulls last`)
    .limit(MAX_LISTINGS_WANTED);

  return Response.json({
    nextCheckinSec,
    notices: lease.granted
      ? { granted: true, leaseId: lease.leaseId, leaseExpiresAt: lease.expiresAt, contentHash: state?.contentHash ?? null }
      : { granted: false, contentHash: state?.contentHash ?? null },
    jobs: { due: isJobsDue(mine ?? null, now, freshness), lastHash: mine?.jobsLastHash ?? null },
    detailsWanted: detailsWanted.map((d) => d.jobKey),
    listingsWanted: listingsWanted.map((d) => d.jobKey),
    noticeBodiesWanted: await noticeBodiesWanted(db, user.id),
    // Test room lists are posted shortly before the test: fetched whenever any contributor checks in.
    roomListsWanted: await roomNoticesWanted(db, user.id, now),
  });
}
