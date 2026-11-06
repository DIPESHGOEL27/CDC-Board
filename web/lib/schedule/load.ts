import { listScheduleNotices } from "@/lib/board";
import type { Db } from "@/lib/db/client";
import { mergeSchedules, type ScheduleDay } from "./merge";
import { listRemovals, withoutRemoved } from "./removals";

/** The schedule as the board shows it: CDC's notices merged, without the sessions an admin removed. */
export async function loadSchedule(db: Db, now: Date): Promise<{ days: ScheduleDay[]; removals: Awaited<ReturnType<typeof listRemovals>> }> {
  const [notices, removals] = await Promise.all([listScheduleNotices(db, now), listRemovals(db)]);
  return { days: withoutRemoved(mergeSchedules(notices), new Set(removals.map((r) => r.sessionKey))), removals };
}
