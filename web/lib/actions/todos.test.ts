import { describe, expect, it } from "vitest";
import type { NoticeAction } from "./extract";
import { buildChecklists, buildTodos, formState, isToFill } from "./todos";

const NOW = new Date("2026-11-05T09:00:00.000Z"); // 14:30 IST
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const action = (key: string, company: string, over: Partial<NoticeAction> = {}): NoticeAction => ({
  key,
  company,
  kind: "form",
  url: null,
  confirmed: false,
  host: "forms.gle",
  deadline: hours(5),
  extended: false,
  onlyIfNoLink: false,
  preference: false,
  noticeKey: key,
  postedAt: hours(-2),
  ...over,
});
const job = (company: string, over: { jobKey?: string; applied?: boolean; sighted?: boolean } = {}) => ({
  jobKey: company,
  company,
  profile: "Analyst",
  applied: false,
  mark: null,
  sighted: false,
  ...over,
});

describe("buildTodos", () => {
  it("lists open to-dos soonest first, saying which companies are the student's", () => {
    const todos = buildTodos(
      [action("a", "ITC LIMITED", { deadline: hours(20) }), action("b", "NAVI", { deadline: hours(2) }), action("c", "AMAZON")],
      [job("ITC Limited", { applied: true }), job("Navi Technologies", { sighted: true })],
      new Map(),
      NOW,
    );
    expect(todos.map((t) => [t.key, t.relevance])).toEqual([
      ["b", "shown"],
      ["c", null],
      ["a", "applied"],
    ]);
  });

  it("drops closed to-dos and old ones without a deadline, and says when the student ticked one off", () => {
    const todos = buildTodos(
      [
        action("closed", "X", { deadline: hours(-1) }),
        action("undated-old", "X", { deadline: null, postedAt: hours(-24 * 4) }),
        action("undated-new", "X", { deadline: null, postedAt: hours(-24) }),
        action("ticked", "X"),
      ],
      [],
      new Map([["ticked", hours(-0.5)]]),
      NOW,
    );
    expect(todos.map((t) => [t.key, t.done, t.doneWhen])).toEqual([
      ["ticked", true, "5 Nov, 2:00 pm"],
      ["undated-new", false, null],
    ]);
  });
});

describe("buildChecklists", () => {
  it("leaves a form for students whose test link didn't arrive off everyone's list, but on the company's checklist", () => {
    const missingLink = action("airbus|forms.gle/x", "Airbus", { onlyIfNoLink: true });
    expect(buildTodos([missingLink], [job("Airbus", { applied: true })], new Map(), NOW)).toEqual([]);
    const lists = buildChecklists([missingLink], [{ jobKey: "a1", company: "Airbus" }], new Map());
    expect(lists.a1.map((t) => t.onlyIfNoLink)).toEqual([true]);
    expect(isToFill(lists.a1[0], false, NOW.getTime())).toBe(false);
  });

  it("gives every job at a company that company's forms, closed ones too, soonest first", () => {
    const lists = buildChecklists(
      [
        action("later", "ITC LIMITED", { deadline: hours(20) }),
        action("closed", "ITC LIMITED", { deadline: hours(-3) }),
        action("undated", "ITC LIMITED", { deadline: null, postedAt: hours(-24 * 10) }),
        action("navi", "NAVI"),
        action("infotech", "ITC INFOTECH"),
      ],
      [job("ITC Limited"), job("ITC Limited", { jobKey: "itc-2" }), job("Amazon")],
      new Map([["closed", hours(-4)]]),
    );
    const keys = Object.fromEntries(Object.entries(lists).map(([jobKey, items]) => [jobKey, items.map((t) => t.key)]));
    expect(keys).toEqual({ "ITC Limited": ["closed", "later", "undated"], "itc-2": ["closed", "later", "undated"] });
    // The notice's date tells apart forms that look alike ("Fill the form · Google Form").
    expect(lists["ITC Limited"][0]).toMatchObject({ done: true, doneWhen: "5 Nov, 10:30 am", posted: "5 Nov" });
    expect(lists["ITC Limited"][2]).toMatchObject({ posted: "26 Oct" });
  });
});

describe("formState", () => {
  const at = NOW.getTime();
  it("is done once ticked, whatever the deadline", () => {
    expect(formState({ deadline: hours(-1).toISOString() }, true, at)).toBe("done");
  });
  it("is open before the deadline and missed after it", () => {
    expect(formState({ deadline: hours(1).toISOString() }, false, at)).toBe("open");
    expect(formState({ deadline: hours(-1).toISOString() }, false, at)).toBe("missed");
  });
  it("is undated when the notice gave no deadline", () => {
    expect(formState({ deadline: null }, false, at)).toBe("undated");
  });
});

describe("isToFill", () => {
  const at = NOW.getTime();
  const form = (deadline: Date | null, postedAt: Date | null = null) => ({
    deadline: deadline?.toISOString() ?? null,
    postedAt: postedAt?.toISOString() ?? null,
  });
  it("counts an unticked form until its deadline", () => {
    expect(isToFill(form(hours(1)), false, at)).toBe(true);
    expect(isToFill(form(hours(-1)), false, at)).toBe(false);
    expect(isToFill(form(hours(1)), true, at)).toBe(false);
  });
  it("counts one without a deadline for three days after its notice, as the home list does", () => {
    expect(isToFill(form(null, hours(-24)), false, at)).toBe(true);
    expect(isToFill(form(null, hours(-24 * 4)), false, at)).toBe(false);
  });
});
