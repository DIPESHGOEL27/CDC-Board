import { parseSchedule, type ScheduleEvent } from "./parse";

export type ScheduleDay = { day: string; sessions: ScheduleEvent[] };

/** The same session across notices: a reschedule changes its time, not this. */
const sessionKey = (s: ScheduleEvent) => `${s.kind}|${s.company.toLowerCase()}|${(s.profile ?? "").toLowerCase()}`;

/**
 * One schedule from several notices, oldest first. A notice covering several days (a week's schedule or a revised
 * one) replaces those days; a notice about one day (an addition or a change) updates that day's sessions, keeping
 * the rest. Days in order, each day's sessions by start time.
 */
export function mergeSchedules(notices: { noticeAt: Date | null; text: string }[]): ScheduleDay[] {
  const byDay = new Map<string, Map<string, ScheduleEvent>>();
  const oldestFirst = [...notices].sort((a, b) => (a.noticeAt?.getTime() ?? 0) - (b.noticeAt?.getTime() ?? 0));
  for (const notice of oldestFirst) {
    const listed = new Map<string, ScheduleEvent[]>();
    for (const s of parseSchedule(notice.text)) listed.set(s.day, [...(listed.get(s.day) ?? []), s]);
    const replaces = listed.size > 1;
    for (const [day, sessions] of listed) {
      const merged = new Map(replaces ? [] : (byDay.get(day) ?? []));
      for (const s of sessions) merged.set(sessionKey(s), s);
      byDay.set(day, merged);
    }
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, sessions]) => ({ day, sessions: [...sessions.values()].sort((a, b) => a.start.getTime() - b.start.getTime()) }));
}
