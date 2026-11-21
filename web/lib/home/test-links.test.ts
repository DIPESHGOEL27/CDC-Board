import { describe, expect, it } from "vitest";
import type { NoticeAction } from "@/lib/actions/extract";
import type { Agenda, AgendaSession } from "./agenda";
import { attachTestLinks, linkAskSessions } from "./test-links";
import { testLinkKey } from "@/lib/tests/links";

const NOW = new Date("2026-11-15T06:30:00.000Z"); // 12:00 IST
const session = (company: string, startsAt: string, over: Partial<AgendaSession> = {}): AgendaSession => ({
  kind: "session",
  key: `test|${company}|${startsAt}`,
  day: "2026-11-15",
  sort: startsAt,
  time: "6:00 pm",
  type: "test",
  company,
  profile: null,
  note: null,
  startsAt,
  endsAt: startsAt,
  room: null,
  notListed: null,
  ...over,
});
const agenda = (items: AgendaSession[]): Agenda => ({ days: [{ day: "2026-11-15", label: "Today", items }], later: [], others: [], done: [] }) as unknown as Agenda;
const form = (company: string, over: Partial<NoticeAction> = {}): NoticeAction => ({
  key: `${company}|forms.gle/x`,
  company,
  kind: "form",
  url: "https://forms.gle/x",
  confirmed: true,
  host: "forms.gle",
  deadline: null,
  extended: false,
  onlyIfNoLink: true,
  preference: false,
  noticeKey: "n1",
  postedAt: new Date("2026-11-15T03:00:00.000Z"),
  ...over,
});

const TODAY = "2026-11-15T12:30:00.000Z"; // 6:00 PM IST
const TOMORROW_EVENING = "2026-11-16T12:30:00.000Z";

describe("test links on the agenda", () => {
  it("asks about today's tests, not later ones, nor tests whose room list doesn't have the student", () => {
    const a = agenda([session("Airbus", TODAY), session("Paytm", TOMORROW_EVENING), session("Navi", TODAY, { notListed: 120 })]);
    expect(linkAskSessions(a, NOW).map((s) => s.company)).toEqual(["Airbus"]);
  });

  it("attaches the counts, the student's answer and CDC's form for a missing link", () => {
    const a = agenda([session("Airbus", TODAY), session("Paytm", TOMORROW_EVENING)]);
    const key = testLinkKey("Airbus", TODAY);
    const reports = new Map([[key, { got: 5, notYet: 1, mine: null }]]);
    const [airbus, paytm] = attachTestLinks(a, reports, [form("AIRBUS"), form("ITC LIMITED")], NOW).days[0].items as AgendaSession[];
    expect(airbus.link).toEqual({ key, report: { got: 5, notYet: 1, mine: null }, formUrl: "https://forms.gle/x" });
    expect(paytm.link).toBeUndefined();
  });

  it("offers no form CDC posted for an older test", () => {
    const a = agenda([session("Airbus", TODAY)]);
    const old = form("AIRBUS", { postedAt: new Date("2026-11-10T03:00:00.000Z") });
    const [airbus] = attachTestLinks(a, new Map(), [old], NOW).days[0].items as AgendaSession[];
    expect(airbus.link?.formUrl).toBeNull();
    expect(airbus.link?.report).toEqual({ got: 0, notYet: 0, mine: null });
  });
});
