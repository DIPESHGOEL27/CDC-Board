import { describe, expect, it } from "vitest";
import type { Todo } from "@/lib/actions/todos";
import type { BoardJob } from "@/lib/board";
import type { MyRoom } from "@/lib/rooms/store";
import type { ScheduleEvent } from "@/lib/schedule/parse";
import { buildAgenda, cvClosingWithin } from "./agenda";

const NOW = new Date("2026-11-06T09:00:00.000Z"); // Friday 6 Nov, 14:30 IST
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const iso = (h: number) => at(h).toISOString();

const job = (jobKey: string, company: string, over: Partial<BoardJob> = {}) =>
  ({
    jobKey,
    company,
    profile: "Analyst",
    ctc: 1_800_000,
    currency: "INR",
    status: "open",
    resumeEnd: iso(30),
    sighted: true,
    starred: false,
    forMe: true,
    mark: null,
    applied: false,
    ...over,
  }) as BoardJob;
const session = (company: string, startH: number, over: Partial<ScheduleEvent> = {}): ScheduleEvent => ({
  kind: "test",
  company,
  profile: null,
  allProfiles: true,
  note: null,
  day: "2026-11-07",
  start: at(startH),
  end: at(startH + 2),
  ...over,
});
const todo = (key: string, company: string, deadlineH: number | null, over: Partial<Todo> = {}): Todo => ({
  key,
  company,
  kind: "form",
  url: null,
  confirmed: false,
  host: "forms.gle",
  deadline: deadlineH == null ? null : iso(deadlineH),
  due: null,
  extended: false,
  onlyIfNoLink: false,
  relevance: "applied",
  done: false,
  doneWhen: null,
  posted: "5 Nov",
  postedAt: iso(-20),
  ...over,
});
const room = (what: string, over: Partial<MyRoom> = {}): MyRoom => ({
  noticeKey: what,
  what,
  where: "At Nalanda Classroom Complex.",
  room: "NR 221",
  confirmed: false,
  postedAt: iso(-0.25),
  list: "room list",
  ...over,
});
const keys = (agenda: ReturnType<typeof buildAgenda>) => agenda.days.map((d) => [d.label, d.items.map((i) => `${i.kind}:${i.key}`)]);

describe("buildAgenda", () => {
  it("merges your tests, form deadlines and CV deadlines into days, in time order", () => {
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-07", sessions: [session("CARS24", 21)] }],
      jobs: [job("cars", "Cars24", { applied: true, resumeEnd: iso(-5), status: "closed" }), job("iqvia", "IQVIA", { resumeEnd: iso(25.5) })],
      todos: [todo("cog", "COGNIZANT", 25.5), todo("itc", "ITC LIMITED", 4)],
      rooms: [],
      now: NOW,
    });
    expect(keys(agenda)).toEqual([
      ["Today, 6 Nov", ["form:itc"]],
      ["Tomorrow, 7 Nov", ["session:test|CARS24||2026-11-07T06:00:00.000Z", "cv:iqvia", "form:cog"]],
    ]);
  });

  it("leaves out what needs nothing from you", () => {
    const agenda = buildAgenda({
      schedule: [
        {
          day: "2026-11-06",
          sessions: [
            session("PORTER", -4, { day: "2026-11-06" }), // over
            session("NAVI", 3, { day: "2026-11-06" }), // not a job you applied to
          ],
        },
      ],
      jobs: [
        job("porter", "Porter", { applied: true }), // applied: its CV deadline is behind you
        job("navi", "Navi Technologies"),
        job("tail", "Tailspin", { mark: "not_interested" }),
        job("far", "Far Away", { resumeEnd: iso(24 * 5) }), // beyond the next three days
        job("other", "Not Shown", { sighted: false, forMe: false }), // ERP doesn't show it to you
      ],
      todos: [todo("ticked", "PORTER", 5, { done: true, doneWhen: "6 Nov, 1:00 pm" })],
      rooms: [],
      now: NOW,
    });
    expect(keys(agenda)).toEqual([["Tomorrow, 7 Nov", ["cv:navi"]]]);
    expect(agenda.done.map((t) => t.key)).toEqual(["ticked"]);
  });

  it("keeps a test that is on now", () => {
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-06", sessions: [session("KLA", -0.5, { day: "2026-11-06" })] }],
      jobs: [job("kla", "KLA", { applied: true })],
      todos: [],
      rooms: [],
      now: NOW,
    });
    expect(agenda.days[0].items[0]).toMatchObject({ kind: "session", company: "KLA" });
  });

  it("puts your room on its test, and a room with no test in the schedule on its own", () => {
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-06", sessions: [session("AMAZON", 0.5, { day: "2026-11-06" })] }],
      jobs: [job("amazon", "Amazon Development Centre (India) Pvt. Ltd.", { applied: true })],
      todos: [],
      rooms: [room("AMAZON test"), room("JPMC test", { room: "NC 341", confirmed: true })],
      now: NOW,
    });
    const [day] = agenda.days;
    expect(day.items.map((i) => i.kind)).toEqual(["room", "session"]);
    expect(day.items[0]).toMatchObject({ what: "JPMC test", room: "NC 341" });
    expect(day.items[1]).toMatchObject({ room: { room: "NR 221", confirmed: false } });
  });

  it("marks a test you're shortlisted for, and lets its room list add the room", () => {
    const schedule = [{ day: "2026-11-06", sessions: [session("AMAZON", 0.5, { day: "2026-11-06" })] }];
    const jobs = [job("amazon", "Amazon Development Centre (India) Pvt. Ltd.", { applied: true })];
    const shortlist = room("AMAZON test", { noticeKey: "s", room: "", list: "shortlist", postedAt: iso(-3) });
    const onlyShortlist = buildAgenda({ schedule, jobs, todos: [], rooms: [shortlist], now: NOW });
    expect(onlyShortlist.days[0].items[0]).toMatchObject({ kind: "session", room: { room: "" } });
    const both = buildAgenda({ schedule, jobs, todos: [], rooms: [room("AMAZON test"), shortlist], now: NOW });
    expect(both.days[0].items).toHaveLength(1);
    expect(both.days[0].items[0]).toMatchObject({ kind: "session", room: { room: "NR 221" } });
  });

  it("says a test's shortlist is out without you", () => {
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-06", sessions: [session("PINE LABS", 0.5, { day: "2026-11-06" })] }],
      jobs: [job("pine", "Pine Labs", { applied: true })],
      todos: [],
      rooms: [],
      missing: [{ noticeKey: "p", what: "PINE LABS test", where: "", listed: 120, postedAt: iso(-2), list: "shortlist" }],
      now: NOW,
    });
    expect(agenda.days[0].items[0]).toMatchObject({ kind: "session", notListed: 120, notListedFrom: "shortlist" });
  });

  it("puts each room on the test that follows its list, not on another round", () => {
    const agenda = buildAgenda({
      schedule: [
        {
          day: "2026-11-06",
          sessions: [
            session("AMAZON", 0.5, { day: "2026-11-06", profile: "Round 1", allProfiles: false }),
            session("AMAZON", 5, { day: "2026-11-06", profile: "Round 2", allProfiles: false }),
          ],
        },
      ],
      jobs: [job("amazon", "Amazon", { applied: true, profile: "Round 1 Round 2" })],
      todos: [],
      // Newest first, as roomsForUser returns them: Round 2's list came after Round 1's.
      rooms: [room("AMAZON test", { noticeKey: "r2", room: "NC 341", postedAt: iso(4.5) }), room("AMAZON test", { noticeKey: "r1", room: "NR 221" })],
      now: NOW,
    });
    const tests = agenda.days[0].items.filter((i) => i.kind === "session");
    expect(tests.map((t) => (t.kind === "session" ? t.room?.room : null))).toEqual(["NR 221", "NC 341"]);
  });

  it("never puts an interview's room on a test", () => {
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-06", sessions: [session("AMAZON", 0.5, { day: "2026-11-06" })] }],
      jobs: [job("amazon", "Amazon", { applied: true })],
      todos: [],
      rooms: [room("AMAZON interview")],
      now: NOW,
    });
    expect(agenda.days[0].items.map((i) => i.kind)).toEqual(["room", "session"]);
  });

  it("files a session after midnight under the day it starts", () => {
    // CDC lists a 00:30 test under the evening before; the agenda shows it on its own date.
    const start = new Date("2026-11-07T19:00:00.000Z"); // 00:30 IST on 8 Nov
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-07", sessions: [session("KLA", 0, { day: "2026-11-07", start, end: new Date(start.getTime() + 3_600_000) })] }],
      jobs: [job("kla", "KLA", { applied: true })],
      todos: [],
      rooms: [],
      now: NOW,
    });
    expect(agenda.days.map((d) => d.label)).toEqual(["Sunday, 8 Nov"]);
  });

  it("says so on a test when its room list doesn't have the student's roll number", () => {
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-06", sessions: [session("PINE LABS", 0.5, { day: "2026-11-06" })] }],
      jobs: [job("pine", "Pine Labs", { applied: true })],
      todos: [],
      rooms: [],
      missing: [{ noticeKey: "p", what: "PINE LABS test", where: "", listed: 309, postedAt: iso(-0.25), list: "room list" }],
      now: NOW,
    });
    expect(agenda.days[0].items[0]).toMatchObject({ kind: "session", room: null, notListed: 309 });
  });

  it("shows the room, not 'not listed', when one of a company's lists has the student", () => {
    // Porter posted one list for SDE and one for APM; the student is on the SDE one.
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-06", sessions: [session("PORTER", 0.5, { day: "2026-11-06" })] }],
      jobs: [job("porter", "Porter", { applied: true })],
      todos: [],
      rooms: [room("PORTER test", { room: "NR 222" })],
      missing: [{ noticeKey: "apm", what: "PORTER test", where: "", listed: 475, postedAt: iso(-0.25), list: "room list" }],
      now: NOW,
    });
    expect(agenda.days[0].items).toHaveLength(1);
    expect(agenda.days[0].items[0]).toMatchObject({ room: { room: "NR 222" }, notListed: null });
  });

  it("doesn't mark a company's later test 'not listed' because of another role's list posted with the student's", () => {
    const agenda = buildAgenda({
      schedule: [{ day: "2026-11-06", sessions: [session("PORTER", 0.5, { day: "2026-11-06" }), session("PORTER", 6, { day: "2026-11-06" })] }],
      jobs: [job("porter", "Porter", { applied: true })],
      todos: [],
      rooms: [room("PORTER test", { room: "NR 222" })],
      missing: [{ noticeKey: "apm", what: "PORTER test", where: "", listed: 475, postedAt: iso(-0.25), list: "room list" }],
      now: NOW,
    });
    const sessions = agenda.days[0].items.filter((i) => i.kind === "session");
    expect(sessions.map((s) => (s.kind === "session" ? s.notListed : "x"))).toEqual([null, null]);
  });

  it("drops a room once its list is hours old and its test isn't in the schedule", () => {
    const agenda = buildAgenda({ schedule: [], jobs: [], todos: [], rooms: [room("JPMC test", { postedAt: iso(-8) })], now: NOW });
    expect(agenda.days).toEqual([]);
  });

  it("lists your later and undated forms, and other companies' forms, apart", () => {
    const agenda = buildAgenda({
      schedule: [],
      jobs: [],
      todos: [todo("later", "ITC", 24 * 5), todo("undated", "NAVI", null), todo("theirs", "AMAZON", 3, { relevance: null })],
      rooms: [],
      now: NOW,
    });
    expect(agenda.days).toEqual([]);
    expect(agenda.later.map((t) => t.key)).toEqual(["later", "undated"]);
    expect(agenda.others.map((t) => t.key)).toEqual(["theirs"]);
  });

  it("shows a CV deadline unless ERP is known not to show you the job", () => {
    // No extension yet, or a job newer than its last read of ERP: it might be yours.
    const agenda = buildAgenda({ schedule: [], jobs: [job("a", "A", { sighted: false, forMe: null })], todos: [], rooms: [], now: NOW });
    expect(keys(agenda)).toEqual([["Tomorrow, 7 Nov", ["cv:a"]]]);
  });

  it("includes fresh interview shortlists in the agenda", () => {
    const agenda = buildAgenda({
      schedule: [],
      jobs: [],
      todos: [],
      rooms: [],
      shortlists: [{ noticeKey: "m1", company: "Goldman Sachs", role: "Quantitative Strategist", confirmed: true, postedAt: iso(-2) }],
      now: NOW,
    });
    expect(keys(agenda)).toEqual([["Today, 6 Nov", ["shortlist:m1|Goldman Sachs|Quantitative Strategist"]]]);
  });
});

describe("cvClosingWithin", () => {
  it("counts what the agenda shows, for the pulse strip", () => {
    const jobs = [
      job("soon", "Soon", { resumeEnd: iso(5) }),
      job("later", "Later", { resumeEnd: iso(30) }),
      job("done", "Done", { resumeEnd: iso(5), applied: true }),
      job("theirs", "Theirs", { resumeEnd: iso(5), forMe: false }),
    ];
    expect(cvClosingWithin(jobs, NOW, 24).map((j) => j.jobKey)).toEqual(["soon"]);
  });
});
