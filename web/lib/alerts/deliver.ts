import { inArray } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { erpApplications, jobMarks, jobSightings, jobStars, pushSubscriptions } from "@/lib/db/schema";
import { FORM_REF, formAudience } from "@/lib/actions/reminders";
import type { IngestEvent } from "@/lib/sync/ingest";
import { planFanout, type Sub } from "./fanout";
import { sendPushes } from "./push";

const HOUR_MS = 60 * 60 * 1000;

const groupBy = (rows: { userId: string; jobKey: string }[]) => {
  const map = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!map.has(r.userId)) map.set(r.userId, new Set());
    map.get(r.userId)?.add(r.jobKey);
  }
  return map;
};

const merge = (into: Map<string, Set<string>>, from: Map<string, Set<string>>) => {
  for (const [userId, keys] of from) into.set(userId, new Set([...(into.get(userId) ?? []), ...keys]));
};

/** Loads recipients and eligibility for these events, plans the fan-out and sends it. */
export async function deliverEvents(db: Db, events: IngestEvent[], summaryOnly: boolean, now = new Date()) {
  if (!events.length) return { sent: 0, removed: 0 };

  const subs = await db.select().from(pushSubscriptions);
  if (!subs.length) return { sent: 0, removed: 0 };

  const jobKeys = [...new Set(events.filter((e) => e.type !== "notice.new" && !e.refKey.startsWith(FORM_REF)).map((e) => e.refKey))];
  const [sightings, stars, marks, applications] = jobKeys.length
    ? await Promise.all([
        db.select({ userId: jobSightings.userId, jobKey: jobSightings.jobKey }).from(jobSightings).where(inArray(jobSightings.jobKey, jobKeys)),
        db.select({ userId: jobStars.userId, jobKey: jobStars.jobKey }).from(jobStars).where(inArray(jobStars.jobKey, jobKeys)),
        db.select({ userId: jobMarks.userId, jobKey: jobMarks.jobKey }).from(jobMarks).where(inArray(jobMarks.jobKey, jobKeys)),
        db
          .select({ userId: erpApplications.userId, jobKey: erpApplications.jobKey })
          .from(erpApplications)
          .where(inArray(erpApplications.jobKey, jobKeys)),
      ])
    : [[], [], [], []];

  const sentLastHour = new Map(
    subs.map((s) => [
      s.id,
      s.hourWindowStart && now.getTime() - s.hourWindowStart.getTime() < HOUR_MS ? s.hourCount : 0,
    ]),
  );
  const recipients: Sub[] = subs.map((s) => ({ id: s.id, userId: s.userId, prefs: s.prefs, kind: s.kind }));
  // Marked by hand or applied on ERP: no more reminders about that job for that student.
  const done = groupBy([...marks, ...applications]);
  const eligibility = groupBy(sightings);
  // Form and portal to-dos: for students with a job at that company, unless they ticked it off.
  const forms = await formAudience(db, events);
  merge(eligibility, forms.audience);
  merge(done, forms.done);
  const messages = planFanout(events, recipients, eligibility, groupBy(stars), sentLastHour, summaryOnly, done);
  return sendPushes(db, messages);
}
