import type { Db } from "@/lib/db/client";
import { scheduleRemovals } from "@/lib/db/schema";
import type { ScheduleDay } from "./merge";
import type { ScheduleEvent } from "./parse";

/** A session as an admin removes it: the same kind, company and profile on the same listed day. */
export const removalKey = (s: Pick<ScheduleEvent, "kind" | "company" | "profile" | "day">) =>
  `${s.kind}|${s.company.toLowerCase()}|${(s.profile ?? "").toLowerCase()}|${s.day}`;

/** The schedule without the sessions an admin removed; a day left empty goes too. */
export function withoutRemoved(days: ScheduleDay[], removed: Set<string>): ScheduleDay[] {
  if (!removed.size) return days;
  return days
    .map((d) => ({ ...d, sessions: d.sessions.filter((s) => !removed.has(removalKey(s))) }))
    .filter((d) => d.sessions.length);
}

export async function listRemovals(db: Db) {
  return db.select().from(scheduleRemovals).orderBy(scheduleRemovals.removedAt);
}
