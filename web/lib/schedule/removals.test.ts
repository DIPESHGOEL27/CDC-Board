import { describe, expect, it } from "vitest";
import type { ScheduleDay } from "./merge";
import type { ScheduleEvent } from "./parse";
import { removalKey, withoutRemoved } from "./removals";

const session = (company: string, profile: string | null = null): ScheduleEvent => ({
  kind: "test",
  company,
  profile,
  allProfiles: profile === null,
  note: null,
  day: "2026-11-07",
  start: new Date("2026-11-07T06:00:00Z"),
  end: new Date("2026-11-07T06:30:00Z"),
});

describe("schedule removals", () => {
  it("keys a session by kind, company, profile and day, whatever the case", () => {
    expect(removalKey(session("CARS 24"))).toBe("test|cars 24||2026-11-07");
    expect(removalKey(session("Navi", "Tech"))).toBe("test|navi|tech|2026-11-07");
  });

  it("drops removed sessions, and days left empty", () => {
    const days: ScheduleDay[] = [
      { day: "2026-11-07", sessions: [session("CARS 24"), session("PORTER")] },
      { day: "2026-11-08", sessions: [{ ...session("KLA"), day: "2026-11-08" }] },
    ];
    const kept = withoutRemoved(days, new Set(["test|cars 24||2026-11-07", "test|kla||2026-11-08"]));
    expect(kept.map((d) => [d.day, d.sessions.map((s) => s.company)])).toEqual([["2026-11-07", ["PORTER"]]]);
  });
});
