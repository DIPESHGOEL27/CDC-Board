import { and, gt, inArray, isNotNull, lte } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { deadlineAlertsSent, events, jobs } from "@/lib/db/schema";
import { eventRow, type IngestEvent } from "@/lib/sync/ingest";

export const DEADLINE_THRESHOLDS_H = [24, 6, 1] as const;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Resume deadlines inside a threshold that haven't been announced yet. Only the tightest
 * applicable threshold fires (a job first seen 2 h before its deadline gets "6h", not
 * "24h" and "6h" together); larger thresholds are marked sent so they never fire later.
 */
export async function findDueReminders(db: Db, now: Date): Promise<IngestEvent[]> {
  const horizon = new Date(now.getTime() + DEADLINE_THRESHOLDS_H[0] * HOUR_MS);
  const due = await db
    .select({ jobKey: jobs.jobKey, company: jobs.company, profile: jobs.profile, resumeEnd: jobs.resumeEnd, verified: jobs.verified })
    .from(jobs)
    .where(and(isNotNull(jobs.resumeEnd), gt(jobs.resumeEnd, now), lte(jobs.resumeEnd, horizon)));
  if (!due.length) return [];

  // Only the due jobs' records: the table also holds every room, form and nudge record, and this runs per check-in.
  const sent = await db
    .select({ jobKey: deadlineAlertsSent.jobKey, thresholdHours: deadlineAlertsSent.thresholdHours })
    .from(deadlineAlertsSent)
    .where(inArray(deadlineAlertsSent.jobKey, due.map((j) => j.jobKey)));
  const sentSet = new Set(sent.map((s) => `${s.jobKey}|${s.thresholdHours}`));
  const created: IngestEvent[] = [];

  return db.transaction(async (tx) => {
    for (const job of due) {
      const hoursLeft = ((job.resumeEnd as Date).getTime() - now.getTime()) / HOUR_MS;
      const applicable = DEADLINE_THRESHOLDS_H.filter((t) => hoursLeft <= t);
      const tightest = applicable[applicable.length - 1];
      if (tightest === undefined || sentSet.has(`${job.jobKey}|${tightest}`)) continue;

      const claimed = await tx
        .insert(deadlineAlertsSent)
        .values({ jobKey: job.jobKey, thresholdHours: tightest, sentAt: now })
        .onConflictDoNothing()
        .returning({ jobKey: deadlineAlertsSent.jobKey });
      if (!claimed.length) continue;
      await tx
        .insert(deadlineAlertsSent)
        .values(applicable.map((t) => ({ jobKey: job.jobKey, thresholdHours: t, sentAt: now })))
        .onConflictDoNothing();
      const event: IngestEvent = {
        type: `deadline.${tightest}h`,
        refKey: job.jobKey,
        title: `⏰ ${job.company} · ${job.profile}`,
        // The board can't know who applied (that stays in the student's browser): ask, don't assume.
        body: `CV submission closes in about ${tightest === 1 ? "1 hour" : `${tightest} hours`}. Apply if you haven't yet.`,
        verified: job.verified,
        meta: { company: job.company },
      };
      await tx.insert(events).values(eventRow(event));
      created.push(event);
    }
    return created;
  });
}
