import { listAnnouncedNotices, listScheduleNotices } from "@/lib/board";
import type { Db } from "@/lib/db/client";
import { addAnnouncedTests } from "./announced";
import { mergeSchedules, type ScheduleDay } from "./merge";
import { listRemovals, withoutRemoved } from "./removals";

/**
 * The schedule as the board shows it: CDC's schedule notices merged, plus tests only a shortlist or room allocation
 * announced, without the sessions an admin removed.
 */
export async function loadSchedule(db: Db, now: Date): Promise<{ days: ScheduleDay[]; removals: Awaited<ReturnType<typeof listRemovals>> }> {
  const [notices, announced, removals] = await Promise.all([listScheduleNotices(db, now), listAnnouncedNotices(db, now), listRemovals(db)]);
  const days = addAnnouncedTests(mergeSchedules(notices), announced);
  return { days: withoutRemoved(days, new Set(removals.map((r) => r.sessionKey))), removals };
}
