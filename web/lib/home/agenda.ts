// The home page's "Coming up": what the student has to be at or do in the next few days, in one list by day:
// tests and talks for jobs they applied to (with their room once CDC posts it), forms and portals closing, and CV
// submissions closing for jobs they haven't applied to. Plain data: it crosses to the browser.

import type { Todo } from "@/lib/actions/todos";
import type { BoardJob } from "@/lib/board";
import { formatCtc } from "@/lib/format";
import type { ListKind } from "@/lib/rooms/notice";
import type { MissingList, MyRoom, MyShortlist } from "@/lib/rooms/store";
import { matchSession, sameCompany, sameCompanyName } from "@/lib/schedule/match";
import type { ScheduleDay } from "@/lib/schedule/merge";

const HOUR_MS = 60 * 60 * 1000;
const HORIZON_HOURS = 72;
const ROOM_FRESH_HOURS = 6; // a room list without its test in the schedule is shown this long
const SHORTLIST_FRESH_HOURS = 5 * 24; // interview shortlists stay visible on the board for 5 days
const ROOM_LEAD_HOURS = 1; // a list posted just after its test began still belongs to it
const SAME_BATCH_MS = 3 * HOUR_MS; // room lists for a company's roles come out together
const IST = "Asia/Kolkata";

type Base = { key: string; day: string; sort: string; time: string };
export type AgendaSession = Base & {
  kind: "session";
  type: "test" | "ppt";
  company: string;
  profile: string | null;
  note: string | null;
  startsAt: string;
  endsAt: string;
  room: { room: string; confirmed: boolean } | null;
  /** The test's room list is out and doesn't have the student's roll number: how many it does list. */
  notListed: number | null;
  /** Which list that was: the room list (the default) or the test shortlist. */
  notListedFrom?: ListKind;
  /** On the test's day: "Got your test link?" with others' answers (lib/home/test-links.ts). */
  link?: { key: string; report: { got: number; notYet: number; mine: boolean | null }; formUrl: string | null };
};
export type AgendaRoom = Base & { kind: "room"; what: string; where: string; room: string; confirmed: boolean };
export type AgendaShortlist = Base & { kind: "shortlist"; company: string; role: string; confirmed: boolean };
export type AgendaCv = Base & { kind: "cv"; jobKey: string; company: string; profile: string; ctc: string; closesAt: string };
export type AgendaForm = Base & { kind: "form"; todo: Todo };
export type AgendaItem = AgendaSession | AgendaRoom | AgendaShortlist | AgendaCv | AgendaForm;
export type AgendaDay = { day: string; label: string; items: AgendaItem[] };
export type Agenda = {
  days: AgendaDay[];
  /** The student's forms due after the next few days, or without a deadline. */
  later: Todo[];
  /** Forms for companies the student hasn't applied to and ERP doesn't show them. */
  others: Todo[];
  done: Todo[];
};

type Input = {
  schedule: ScheduleDay[];
  jobs: BoardJob[];
  todos: Todo[];
  rooms: MyRoom[];
  /** Room lists in use that don't have the student's roll number (lib/rooms/store.ts). */
  missing?: MissingList[];
  /** Interview shortlists the student is on (lib/rooms/store.ts). */
  shortlists?: MyShortlist[];
  now: Date;
};

const RANK: Record<AgendaItem["kind"], number> = { shortlist: 0, room: 1, session: 2, cv: 3, form: 4 };
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: IST }); // YYYY-MM-DD
const clock = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: IST });
const shortDate = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: IST });
const longDate = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: IST });

function dayLabel(day: string, now: Date): string {
  const today = istDay(now);
  const tomorrow = istDay(new Date(now.getTime() + 24 * HOUR_MS));
  if (day === today) return `Today, ${shortDate(day)}`;
  if (day === tomorrow) return `Tomorrow, ${shortDate(day)}`;
  return longDate(day);
}

const isApplied = (j: BoardJob) => j.applied || j.mark === "applied";

function sessions(schedule: ScheduleDay[], jobs: BoardJob[], now: Date, until: number): AgendaSession[] {
  return schedule
    .flatMap((d) => d.sessions)
    .filter((s) => s.end > now && s.start.getTime() <= until && matchSession(s, jobs).level === "applied")
    .map((s) => ({
      kind: "session",
      key: `${s.kind}|${s.company}|${s.profile ?? ""}|${s.start.toISOString()}`,
      // By the date it starts: CDC lists a test at 00:30 under the evening before.
      day: istDay(s.start),
      sort: s.start.toISOString(),
      time: `${clock(s.start)} – ${clock(s.end)}`,
      type: s.kind,
      company: s.company,
      profile: s.allProfiles ? null : s.profile,
      note: s.note,
      startsAt: s.start.toISOString(),
      endsAt: s.end.toISOString(),
      room: null,
      notListed: null,
    }));
}

/**
 * Each test room list goes on the company's test that starts soonest after the list was posted (CDC posts it shortly
 * before), so two rounds' lists land on their own rounds. Interview lists, and lists whose test isn't in the schedule,
 * stand on their own while fresh.
 */
function placeRooms(rooms: MyRoom[], missing: MissingList[], items: AgendaSession[], now: Date): AgendaRoom[] {
  const alone: AgendaRoom[] = [];
  // Rooms first: a test's room list gives the room even when its shortlist (room "") came out before it.
  for (const r of [...rooms.filter((x) => x.room), ...rooms.filter((x) => !x.room)]) {
    const posted = r.postedAt ? new Date(r.postedAt).getTime() : null;
    const test = / test$/i.test(r.what) && posted != null ? nextTest(r.what.replace(/\s+test$/i, ""), posted, items, Boolean(r.room)) : null;
    if (test) {
      test.room ??= { room: r.room, confirmed: r.confirmed };
      continue;
    }
    if (posted == null || now.getTime() - posted > ROOM_FRESH_HOURS * HOUR_MS) continue;
    alone.push({ kind: "room", key: `${r.noticeKey}|${r.room}`, day: istDay(now), sort: new Date(posted).toISOString(), time: "Now", ...r });
  }
  // A test whose room list is out but has none of the student's rooms. A list posted alongside one that does have them
  // (Porter's SDE and APM lists) is another role's, not a sign the student is missing from their own test.
  const roomedAt = rooms.map((r) => ({ what: r.what, at: r.postedAt ? new Date(r.postedAt).getTime() : NaN }));
  for (const m of missing) {
    const posted = m.postedAt ? new Date(m.postedAt).getTime() : null;
    if (posted != null && roomedAt.some((r) => r.what === m.what && Math.abs(r.at - posted) <= SAME_BATCH_MS)) continue;
    const test = / test$/i.test(m.what) && posted != null ? nextTest(m.what.replace(/\s+test$/i, ""), posted, items) : null;
    if (test && test.notListed === null) {
      test.notListed = m.listed;
      test.notListedFrom = m.list;
    }
  }
  return alone;
}

/** forRoom: a room goes on a test without one; a shortlist ("" room) on any, without replacing its room. */
function nextTest(company: string, posted: number, items: AgendaSession[], forRoom = true): AgendaSession | null {
  const candidates = items.filter((s) => {
    const start = new Date(s.startsAt).getTime();
    const sameFirm = sameCompanyName(company, s.company) || sameCompany(company, s.company);
    return s.type === "test" && (!forRoom || !s.room?.room) && sameFirm && start >= posted - ROOM_LEAD_HOURS * HOUR_MS && start <= posted + 24 * HOUR_MS;
  });
  return candidates.sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;
}

/**
 * Open jobs whose CV submission closes within `hours`, that the student hasn't applied to or set aside, leaving out
 * those ERP is known not to show them (BoardJob.forMe).
 */
export function cvClosingWithin(jobs: BoardJob[], now: Date, hours: number): BoardJob[] {
  const until = now.getTime() + hours * HOUR_MS;
  return jobs.filter((j) => {
    const end = j.resumeEnd ? new Date(j.resumeEnd).getTime() : NaN;
    return j.status === "open" && end > now.getTime() && end <= until && !isApplied(j) && !j.mark && j.forMe !== false;
  });
}

function cvDeadlines(jobs: BoardJob[], now: Date): AgendaCv[] {
  return cvClosingWithin(jobs, now, HORIZON_HOURS)
    .map((j) => {
      const end = new Date(j.resumeEnd as string);
      return {
        kind: "cv",
        key: j.jobKey,
        day: istDay(end),
        sort: end.toISOString(),
        time: clock(end),
        jobKey: j.jobKey,
        company: j.company,
        profile: j.profile,
        ctc: formatCtc(j.ctc, j.currency),
        closesAt: end.toISOString(),
      };
    });
}

function recentShortlists(shortlists: MyShortlist[], now: Date): AgendaShortlist[] {
  const cutoff = now.getTime() - SHORTLIST_FRESH_HOURS * HOUR_MS;
  const today = istDay(now);
  return shortlists.flatMap((s) => {
    const posted = s.postedAt ? new Date(s.postedAt).getTime() : null;
    if (posted != null && posted < cutoff) return [];
    const sort = s.postedAt ?? now.toISOString();
    return [
      {
        kind: "shortlist",
        key: `${s.noticeKey}|${s.company}|${s.role}`,
        day: today,
        sort,
        time: "Shortlisted",
        company: s.company,
        role: s.role,
        confirmed: s.confirmed,
      },
    ];
  });
}

export function buildAgenda({ schedule, jobs, todos, rooms, missing = [], shortlists = [], now }: Input): Agenda {
  const until = now.getTime() + HORIZON_HOURS * HOUR_MS;
  const mine = sessions(schedule, jobs, now, until);
  const alone = placeRooms(rooms, missing, mine, now);
  const interviewShortlists = recentShortlists(shortlists, now);

  const open = todos.filter((t) => !t.done);
  const soon = (t: Todo) => t.deadline != null && new Date(t.deadline).getTime() <= until;
  const forms: AgendaForm[] = open
    .filter((t) => t.relevance && soon(t))
    .map((t) => {
      const deadline = new Date(t.deadline as string);
      return { kind: "form", key: t.key, day: istDay(deadline), sort: deadline.toISOString(), time: clock(deadline), todo: t };
    });

  const byDay = new Map<string, AgendaItem[]>();
  for (const item of [...interviewShortlists, ...alone, ...mine, ...cvDeadlines(jobs, now), ...forms]) {
    byDay.set(item.day, [...(byDay.get(item.day) ?? []), item]);
  }
  const days = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, items]) => ({
      day,
      label: dayLabel(day, now),
      items: items.sort((a, b) => a.sort.localeCompare(b.sort) || RANK[a.kind] - RANK[b.kind]),
    }));

  return {
    days,
    later: open.filter((t) => t.relevance && !soon(t)),
    others: open.filter((t) => !t.relevance),
    done: todos.filter((t) => t.done),
  };
}
