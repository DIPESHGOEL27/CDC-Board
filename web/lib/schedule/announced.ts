import { companyFromText, isRoomListNotice, testStartOf } from "@/lib/rooms/notice";
import { sameCompany, sameCompanyName, sameProfile } from "./match";
import type { ScheduleDay } from "./merge";
import type { ScheduleEvent } from "./parse";

// Some tests never make CDC's schedule notices: a test shortlist or a room allocation is the first word of them
// ("…the Assessment of Mathworks…, scheduled from 11:00 PM onwards on 13th November"). Those join the schedule too, so
// Home, the Jobs page's company stages and the room-list speed-up all know about them.

export type AnnouncedNotice = { company: string; content: string; noticeAt: Date | null };

const HOUR_MS = 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * HOUR_MS;
const EVENING_ENDS_HOUR = 5; // a test at 12:15 AM belongs with the evening before, as CDC lists it
const TEST_LENGTH_MS = HOUR_MS; // notices give the start only
const SAME_TEST_MS = 12 * HOUR_MS;
const INTERVIEW = /\binterviews?\b/i;
const TEST = /\b(?:assessment|test|exam)\b/i;
// "…for the Assessment of Mathworks for the Engineering Development Group role": the last "for the" before "role".
const ROLE = /\bfor\s{1,3}the\s{1,3}((?:(?!\bfor\s)[^.]){2,80}?)\s{1,3}role\b/i;
const ALL_ROLES = /\b(?:all|both)\s{1,3}(?:the\s{1,3})?roles\b/i;

function scheduleDay(start: Date): string {
  const ist = new Date(start.getTime() + IST_OFFSET_MS);
  const evening = ist.getUTCHours() < EVENING_ENDS_HOUR ? new Date(ist.getTime() - 24 * HOUR_MS) : ist;
  return evening.toISOString().slice(0, 10);
}

function announcedTest(n: AnnouncedNotice): ScheduleEvent | null {
  if (INTERVIEW.test(n.content) || !TEST.test(n.content)) return null;
  const start = testStartOf(n);
  if (!start) return null;
  const role = ROLE.exec(n.content)?.[1]?.trim() ?? null;
  const allProfiles = !role || ALL_ROLES.test(n.content);
  return {
    kind: "test",
    company: companyFromText(n.content) || n.company.trim(),
    profile: allProfiles ? null : role,
    allProfiles,
    note: isRoomListNotice(n.content) ? "room list out" : "shortlist out",
    day: scheduleDay(start),
    start,
    end: new Date(start.getTime() + TEST_LENGTH_MS),
  };
}

/** Same company, profiles that could be the same test (one names none), starting within half a day. */
function sameTest(a: ScheduleEvent, b: ScheduleEvent): boolean {
  const sameFirm = sameCompanyName(a.company, b.company) || sameCompany(a.company, b.company) || sameCompany(b.company, a.company);
  if (a.kind !== "test" || b.kind !== "test" || !sameFirm) return false;
  const profilesMatch =
    a.allProfiles ||
    b.allProfiles ||
    !a.profile ||
    !b.profile ||
    sameProfile(a.profile, b.profile) ||
    sameProfile(b.profile, a.profile);
  return profilesMatch && Math.abs(a.start.getTime() - b.start.getTime()) <= SAME_TEST_MS;
}

/** The schedule with the tests notices announce that it doesn't already list (newest notice wins). */
export function addAnnouncedTests(days: ScheduleDay[], notices: AnnouncedNotice[]): ScheduleDay[] {
  const known = days.flatMap((d) => d.sessions);
  const added: ScheduleEvent[] = [];
  const newestFirst = [...notices].sort((a, b) => (b.noticeAt?.getTime() ?? 0) - (a.noticeAt?.getTime() ?? 0));
  for (const n of newestFirst) {
    const test = announcedTest(n);
    if (test && ![...known, ...added].some((s) => sameTest(s, test))) added.push(test);
  }
  if (!added.length) return days;

  const byDay = new Map(days.map((d) => [d.day, [...d.sessions]]));
  for (const s of added) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);
  return [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, sessions]) => ({ day, sessions: sessions.sort((a, b) => a.start.getTime() - b.start.getTime()) }));
}
