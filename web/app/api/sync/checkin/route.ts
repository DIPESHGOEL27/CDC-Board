import { and, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { deliverEvents } from "@/lib/alerts/deliver";
import { findDueActionReminders } from "@/lib/actions/reminders";
import { sendBroadcasts } from "@/lib/alerts/broadcasts";
import { findDueReminders } from "@/lib/alerts/reminders";
import { getDb } from "@/lib/db/client";
import { contributorState, jobDetails, jobListingPages, jobSightings, jobs, notices } from "@/lib/db/schema";
import { cleanupRooms, roomNoticesWanted } from "@/lib/rooms/store";
import { loadSchedule } from "@/lib/schedule/load";
import { announcedTestStarts } from "@/lib/sync/announced";
import { requireApiKeyUser } from "@/lib/session";
import { acquireNoticesLease, getNoticesState } from "@/lib/sync/lease";
import { consumeRateLimit } from "@/lib/sync/ratelimit";
import {
  capForNextBoost,
  isOnline,
  computeNextCheckinSec,
  effectiveFreshnessMin,
  freshnessFromEnv,
  isJobsDue,
} from "@/lib/sync/steering";

// Room for check-ins every two minutes around a test (with jitter), plus ERP page loads.
const CHECKINS_PER_HOUR = 60;
// Notices announcing a test are posted up to a couple of days before it.
const ANNOUNCED_WINDOW_MS = 48 * 60 * 60 * 1000;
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
  // Tests in the schedule, and tests CDC's shortlist and room notices announce ("scheduled from 12:15 AM onwards on
  // 10th November"): around each one the board checks every couple of minutes for its room list. Either failing to
  // load only means the normal pace.
  const [scheduled, announced] = await Promise.all([
    loadSchedule(db, now)
      .then(({ days }) => days.flatMap((d) => d.sessions.filter((s) => s.kind === "test").map((s) => s.start)))
      .catch(() => [] as Date[]),
    db
      .select({ content: notices.content, noticeAt: notices.noticeAt })
      .from(notices)
      .where(and(gt(notices.noticeAt, new Date(now.getTime() - ANNOUNCED_WINDOW_MS)), sql`${notices.content} ~* 'scheduled[[:space:]]+(from|on)'`))
      .then(announcedTestStarts)
      .catch(() => [] as Date[]),
  ]);
  const testStarts = [...scheduled, ...announced];
  const baseFreshness = effectiveFreshnessMin(now, freshnessFromEnv());
  const freshness = effectiveFreshnessMin(now, freshnessFromEnv(), testStarts);

  // Only contributors who can actually fetch ERP count toward steering: this one, and others not yet overdue.
  const hasErpSession = body.erpSession === true;
  const others = await db
    .select({ nextCheckinAt: contributorState.nextCheckinAt })
    .from(contributorState)
    .where(and(ne(contributorState.userId, user.id), gt(contributorState.nextCheckinAt, new Date(now.getTime() - 60 * 60_000))));
  const online = others.filter((o) => isOnline(o.nextCheckinAt, now)).length + (hasErpSession ? 1 : 0);
  const nextCheckinSec = capForNextBoost(computeNextCheckinSec(online, freshness, Math.random), now, testStarts, Math.random);
  if (hasErpSession) {
    const nextCheckinAt = new Date(now.getTime() + nextCheckinSec * 1000);
    await db
      .insert(contributorState)
      .values({ userId: user.id, lastCheckinAt: now, nextCheckinAt })
      .onConflictDoUpdate({ target: contributorState.userId, set: { lastCheckinAt: now, nextCheckinAt } });
  }

  // Deadline reminders, the twice-daily system pushes, and clearing room lists of tests that are over, ride on
  // check-in traffic (no frequent cron on Hobby).
  after(async () => {
    const reminders = [...(await findDueReminders(db, now)), ...(await findDueActionReminders(db, now))];
    await deliverEvents(db, reminders, false, now);
    await sendBroadcasts(db, now);
    await cleanupRooms(db, now);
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
    // A student's own job list keeps its normal pace during a test boost.
    jobs: { due: isJobsDue(mine ?? null, now, baseFreshness), lastHash: mine?.jobsLastHash ?? null },
    detailsWanted: detailsWanted.map((d) => d.jobKey),
    listingsWanted: listingsWanted.map((d) => d.jobKey),
    noticeBodiesWanted: await noticeBodiesWanted(db, user.id),
    // Test room lists are posted shortly before the test: fetched whenever any contributor checks in.
    roomListsWanted: await roomNoticesWanted(db, user.id, now),
  });
}
