import { describe, expect, it } from "vitest";
import type { NoticeAction } from "./extract";
import { buildTodos } from "./todos";

const NOW = new Date("2026-11-05T09:00:00.000Z");
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const action = (key: string, company: string, over: Partial<NoticeAction> = {}): NoticeAction => ({
  key,
  company,
  kind: "form",
  url: null,
  host: "forms.gle",
  deadline: hours(5),
  extended: false,
  noticeKey: key,
  postedAt: hours(-2),
  ...over,
});
const job = (company: string, over: { applied?: boolean; sighted?: boolean } = {}) => ({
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
      new Set(),
      NOW,
    );
    expect(todos.map((t) => [t.key, t.relevance])).toEqual([
      ["b", "shown"],
      ["c", null],
      ["a", "applied"],
    ]);
  });

  it("drops closed to-dos and old ones without a deadline, and marks what the student ticked off", () => {
    const todos = buildTodos(
      [
        action("closed", "X", { deadline: hours(-1) }),
        action("undated-old", "X", { deadline: null, postedAt: hours(-24 * 4) }),
        action("undated-new", "X", { deadline: null, postedAt: hours(-24) }),
        action("ticked", "X"),
      ],
      [],
      new Set(["ticked"]),
      NOW,
    );
    expect(todos.map((t) => [t.key, t.done])).toEqual([
      ["ticked", true],
      ["undated-new", false],
    ]);
  });
});
