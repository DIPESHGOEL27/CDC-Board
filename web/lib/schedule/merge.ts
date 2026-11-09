import { parseSchedule, type ScheduleEvent } from "./parse";

export type ScheduleDay = { day: string; sessions: ScheduleEvent[] };

/** The same session across notices: a reschedule changes its time, not this. */
const sessionKey = (s: ScheduleEvent) => `${s.kind}|${s.company.toLowerCase()}|${(s.profile ?? "").toLowerCase()}`;

// CDC's own schedule for a day ("take note of the (updated) placement schedule for 7th November 2026") lists all of
// that day's sessions; a session missing from it isn't happening. One that only announces a test moved into the day,
// listing a session or two, adds to the day instead.
const FULL_DAY_MIN_SESSIONS = 3;
// "schedule for 7th November", "revised tentative placement schedule for Monday, 9th November".
const DAY_SCHEDULE = /\bschedule\s{1,3}for\s{1,3}(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s{1,3})?\d{1,2}(?:st|nd|rd|th)?\s/i;
const SENTENCES = /[^.\n]{1,400}/g;

/**
 * Companies a notice says were moved ("the NAVI assessment … has been rescheduled to 4th November") and lists again:
 * their tests come off the days the notice doesn't list.
 */
function movedSessions(text: string, sessions: ScheduleEvent[]): ScheduleEvent[] {
  const moved: ScheduleEvent[] = [];
  for (const [sentence] of text.slice(0, 20_000).matchAll(SENTENCES)) {
    if (!/rescheduled\s{1,3}to\b/i.test(sentence)) continue;
    const upper = sentence.toUpperCase();
    for (const s of sessions) {
      const name = s.company.toUpperCase().replace(/[^A-Z0-9 ]/g, "");
      if (s.kind === "test" && name && new RegExp(`(^|[^A-Z0-9])${name}([^A-Z0-9]|$)`).test(upper)) moved.push(s);
    }
  }
  return moved;
}

// A profile that says nothing about which test it is: none, all profiles, or a group like "Tech".
const broad = (s: ScheduleEvent) => s.allProfiles || !s.profile || /^(non[-\s]?)?(tech|technical|core|non-core)$/i.test(s.profile);

/** An older listing of a test the notice moved: the same company, and the same profile unless either is broad. */
const isMovedFrom = (old: ScheduleEvent, moved: ScheduleEvent[]) =>
  old.kind === "test" &&
  moved.some(
    (m) =>
      m.company.toUpperCase() === old.company.toUpperCase() &&
      (broad(m) || broad(old) || (m.profile ?? "").toLowerCase() === (old.profile ?? "").toLowerCase()),
  );

/**
 * One schedule from several notices, oldest first. A notice covering several days (a week's schedule or a revised
 * one) replaces those days, and so does CDC's schedule for a single day. Any other one-day notice (an addition, or
 * one session moved) updates that day's sessions, keeping the rest. A test the notice says was rescheduled comes off
 * its old day. Days in order, each day's sessions by start time.
 */
export function mergeSchedules(notices: { noticeAt: Date | null; text: string }[]): ScheduleDay[] {
  const byDay = new Map<string, Map<string, ScheduleEvent>>();
  const oldestFirst = [...notices].sort((a, b) => (a.noticeAt?.getTime() ?? 0) - (b.noticeAt?.getTime() ?? 0));
  for (const notice of oldestFirst) {
    const listed = new Map<string, ScheduleEvent[]>();
    const parsed = parseSchedule(notice.text);
    for (const s of parsed) listed.set(s.day, [...(listed.get(s.day) ?? []), s]);
    const moved = movedSessions(notice.text, parsed);
    const daySchedule = listed.size === 1 && DAY_SCHEDULE.test(notice.text.slice(0, 600));
    const replaces = listed.size > 1 || (daySchedule && (!moved.length || parsed.length >= FULL_DAY_MIN_SESSIONS));
    for (const [day, sessions] of byDay) {
      if (listed.has(day)) continue;
      for (const [key, s] of sessions) if (isMovedFrom(s, moved)) sessions.delete(key);
    }
    for (const [day, sessions] of listed) {
      const merged = new Map(replaces ? [] : (byDay.get(day) ?? []));
      for (const s of sessions) merged.set(sessionKey(s), s);
      byDay.set(day, merged);
    }
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, sessions]) => ({ day, sessions: [...sessions.values()].sort((a, b) => a.start.getTime() - b.start.getTime()) }))
    .filter((d) => d.sessions.length); // a day whose only test moved elsewhere
}
