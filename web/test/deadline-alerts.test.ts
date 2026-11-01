import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

type Job = { uniqueKey?: string; year?: string; comId?: string; jnfId?: string; company?: string; designation?: string; resumeStartDate?: string; resumeEndDate?: string; hasApplied?: boolean };
type Alert = { key: string; hours: number; job: Job };
type DeadlineAlerts = {
  dueDeadlineAlerts(jobs: Record<string, Job>, sent: Record<string, number>, now: number, max?: number, marked?: Record<string, string>): { alerts: Alert[]; sent: Record<string, number> };
};
// The extension's plain-JS helper (UMD), tested here because the extension has no test runner.
const { dueDeadlineAlerts } = createRequire(import.meta.url)("../../deadline-alerts.js") as DeadlineAlerts;

const HOUR = 3_600_000;
const NOW = Date.parse("2026-11-01T06:30:00.000Z"); // 12:00 IST
/** ERP's "YYYY-MM-DD HH:MM" in IST, `h` hours from NOW. */
const ist = (h: number) => new Date(NOW + h * HOUR + 5.5 * HOUR).toISOString().slice(0, 16).replace("T", " ");
const job = (key: string, endH: number, over: Job = {}): Job => ({
  uniqueKey: key,
  company: `Co ${key}`,
  designation: "Analyst",
  resumeStartDate: ist(-48),
  resumeEndDate: ist(endH),
  hasApplied: false,
  ...over,
});

describe("dueDeadlineAlerts", () => {
  it("alerts once at the tightest threshold reached, for jobs not applied to", () => {
    const jobs = { a: job("a", 20), b: job("b", 5), c: job("c", 0.5), d: job("d", 30), e: job("e", 3, { hasApplied: true }) };
    const { alerts } = dueDeadlineAlerts(jobs, {}, NOW);
    expect(alerts.map((a) => `${a.key}:${a.hours}`)).toEqual(["c:1", "b:6", "a:24"]);
  });

  it("shows the most urgent first and keeps the rest past the limit for the next check", () => {
    const jobs = { a: job("a", 20), b: job("b", 5), c: job("c", 0.5) };
    const first = dueDeadlineAlerts(jobs, {}, NOW, 2);
    expect(first.alerts.map((a) => `${a.key}:${a.hours}`)).toEqual(["c:1", "b:6"]);
    const next = dueDeadlineAlerts(jobs, first.sent, NOW + 10 * 60_000, 2);
    expect(next.alerts.map((a) => `${a.key}:${a.hours}`)).toEqual(["a:24"]);
  });

  it("alerts again when CDC moves the deadline", () => {
    const first = dueDeadlineAlerts({ b: job("b", 0.5) }, {}, NOW);
    expect(first.alerts.map((a) => a.hours)).toEqual([1]);
    const extended = dueDeadlineAlerts({ b: job("b", 20) }, first.sent, NOW + 10 * 60_000);
    expect(extended.alerts.map((a) => a.hours)).toEqual([24]);
  });

  it("never repeats an alert, and skips larger thresholds a job has already passed", () => {
    const first = dueDeadlineAlerts({ b: job("b", 5) }, {}, NOW);
    expect(dueDeadlineAlerts({ b: job("b", 5) }, first.sent, NOW + 10 * 60_000).alerts).toEqual([]);
    // Later it crosses 1 h: that one fires; 24 h never fires for it.
    const later = dueDeadlineAlerts({ b: job("b", 5) }, first.sent, NOW + 4.5 * HOUR);
    expect(later.alerts.map((a) => a.hours)).toEqual([1]);
    expect(Object.keys(later.sent)).toHaveLength(3);
  });

  it("skips jobs the student marked applied or not interested on the board", () => {
    const jobs = { m: job("m", 5, { year: "2026-2027", comId: "171", jnfId: "3" }), n: job("n", 5, { year: "2026-2027", comId: "172", jnfId: "1" }) };
    const { alerts } = dueDeadlineAlerts(jobs, {}, NOW, Infinity, { "2026-2027-171-3": "not_interested" });
    expect(alerts.map((a) => a.key)).toEqual(["n"]);
  });

  it("ignores closed, not-yet-open and undated jobs", () => {
    const jobs = { x: job("x", -1), y: job("y", 5, { resumeStartDate: ist(2) }), z: job("z", 5, { resumeEndDate: "" }) };
    expect(dueDeadlineAlerts(jobs, {}, NOW).alerts).toEqual([]);
  });

  it("forgets alerts older than a week", () => {
    const { sent } = dueDeadlineAlerts({}, { "old|6": NOW - 8 * 24 * HOUR, "new|6": NOW - HOUR }, NOW);
    expect(Object.keys(sent)).toEqual(["new|6"]);
  });
});
