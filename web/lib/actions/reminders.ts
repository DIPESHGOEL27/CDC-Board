import { inArray } from "drizzle-orm";
import { listActionNotices } from "@/lib/board";
import type { Db } from "@/lib/db/client";
import { actionDone, deadlineAlertsSent, erpApplications, events, jobMarks, jobSightings, jobs } from "@/lib/db/schema";
import { sameCompanyName } from "@/lib/schedule/match";
import { eventRow, type IngestEvent } from "@/lib/sync/ingest";
import { extractActionsCached } from "./extract";

export const FORM_THRESHOLDS_H = [6, 1] as const;
/** refKey prefix of a to-do's reminder: "form:company|link". */
export const FORM_REF = "form:";
const HOUR_MS = 60 * 60 * 1000;
const clock = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * Forms and portals closing within 6 hours that haven't been reminded at this threshold. Only the tightest threshold
 * fires; records are per deadline, so a deadline CDC extends is reminded again.
 */
export async function findDueActionReminders(db: Db, now: Date): Promise<IngestEvent[]> {
  const horizon = now.getTime() + FORM_THRESHOLDS_H[0] * HOUR_MS;
  // A form for missing test links concerns a few students, so it's never pushed to everyone.
  const due = extractActionsCached(await listActionNotices(db, now)).filter(
    (a) => !a.onlyIfNoLink && a.deadline && a.deadline > now && a.deadline.getTime() <= horizon,
  );
  if (!due.length) return [];

  return db.transaction(async (tx) => {
    const created: IngestEvent[] = [];
    for (const a of due) {
      const deadline = a.deadline as Date;
      const left = (deadline.getTime() - now.getTime()) / HOUR_MS;
      const applicable = FORM_THRESHOLDS_H.filter((h) => left <= h);
      const tightest = applicable[applicable.length - 1];
      if (tightest === undefined) continue;
      const claim = `${FORM_REF}${a.key}@${deadline.toISOString()}`;
      const claimed = await tx
        .insert(deadlineAlertsSent)
        .values({ jobKey: claim, thresholdHours: tightest, sentAt: now })
        .onConflictDoNothing()
        .returning({ jobKey: deadlineAlertsSent.jobKey });
      if (!claimed.length) continue;
      await tx
        .insert(deadlineAlertsSent)
        .values(applicable.map((h) => ({ jobKey: claim, thresholdHours: h, sentAt: now })))
        .onConflictDoNothing();
      const event: IngestEvent = {
        type: `deadline.form.${tightest}h`,
        refKey: `${FORM_REF}${a.key}`,
        title: `📝 ${a.company}: ${a.kind === "form" ? "form" : "portal"} closes soon`,
        body: `Due at ${clock(deadline)}, in about ${tightest === 1 ? "an hour" : `${tightest} hours`}. Tick it off on CDC Board once done.`,
        verified: true,
        meta: { company: a.company },
      };
      await tx.insert(events).values(eventRow(event));
      created.push(event);
    }
    return created;
  });
}

const add = (map: Map<string, Set<string>>, userId: string, key: string) => {
  if (!map.has(userId)) map.set(userId, new Set());
  map.get(userId)?.add(key);
};

/**
 * Who a to-do reminder is for: students who applied at that company (on ERP or marked here) or whom ERP shows one of
 * its jobs. done: students who ticked the to-do off. Both keyed by the reminder's refKey.
 */
export async function formAudience(db: Db, reminders: IngestEvent[]) {
  const audience = new Map<string, Set<string>>();
  const done = new Map<string, Set<string>>();
  const forms = reminders.filter((e) => e.refKey.startsWith(FORM_REF));
  if (!forms.length) return { audience, done };

  const all = await db.select({ jobKey: jobs.jobKey, company: jobs.company }).from(jobs);
  for (const e of forms) {
    const keys = all.filter((j) => sameCompanyName(e.meta.company, j.company)).map((j) => j.jobKey);
    if (!keys.length) continue;
    const [shown, applied, marks] = await Promise.all([
      db.select({ userId: jobSightings.userId }).from(jobSightings).where(inArray(jobSightings.jobKey, keys)),
      db.select({ userId: erpApplications.userId }).from(erpApplications).where(inArray(erpApplications.jobKey, keys)),
      db.select({ userId: jobMarks.userId, mark: jobMarks.mark }).from(jobMarks).where(inArray(jobMarks.jobKey, keys)),
    ]);
    // As on the home page: a company the student marked not interested is off their list.
    const notInterested = new Set(marks.filter((m) => m.mark === "not_interested").map((m) => m.userId));
    const markedApplied = marks.filter((m) => m.mark === "applied");
    for (const r of [...shown, ...applied, ...markedApplied]) {
      if (!notInterested.has(r.userId)) add(audience, r.userId, e.refKey);
    }
  }
  const ticked = await db
    .select({ userId: actionDone.userId, actionKey: actionDone.actionKey })
    .from(actionDone)
    .where(inArray(actionDone.actionKey, forms.map((e) => e.refKey.slice(FORM_REF.length))));
  for (const r of ticked) add(done, r.userId, `${FORM_REF}${r.actionKey}`);
  return { audience, done };
}
