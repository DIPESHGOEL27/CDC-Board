import { and, gt, isNotNull, lte } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { deadlineAlertsSent, events, jobs } from "@/lib/db/schema";
import type { IngestEvent } from "@/lib/sync/ingest";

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

  const sent = await db.select().from(deadlineAlertsSent);
  const sentSet = new Set(sent.map((s) => `${s.jobKey}|${s.thresholdHours}`));
  const created: IngestEvent[] = [];

  return db.transaction(async (tx) => {
    for (const job of due) {
      const hoursLeft = ((job.resumeEnd as Date).getTime() - now.getTime()) / HOUR_MS;
      const applicable = DEADLINE_THRESHOLDS_H.filter((t) => hoursLeft <= t);
      const tightest = applicable[applicable.length - 1];
      if (tightest === undefined || sentSet.has(`${job.jobKey}|${tightest}`)) continue;

      await tx
        .insert(deadlineAlertsSent)
        .values(applicable.map((t) => ({ jobKey: job.jobKey, thresholdHours: t, sentAt: now })))
        .onConflictDoNothing();
      const event: IngestEvent = {
        type: `deadline.${tightest}h`,
        refKey: job.jobKey,
        title: `⏰ ${job.company} · ${job.profile}`,
        body: `Resume upload closes in about ${tightest === 1 ? "1 hour" : `${tightest} hours`}`,
        verified: job.verified,
        meta: { company: job.company },
      };
      const { meta: _meta, ...row } = event;
      await tx.insert(events).values(row);
      created.push(event);
    }
    return created;
  });
}
