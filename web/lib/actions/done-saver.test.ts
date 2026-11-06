import { describe, expect, it } from "vitest";
import { createDoneSaver, JUST_NOW } from "./done-saver";

/** A board that answers each save with the next result, recording what was sent, in order. */
function board(results: boolean[]) {
  const sent: [string, boolean][] = [];
  return {
    sent,
    send: async (key: string, done: boolean) => {
      sent.push([key, done]);
      await new Promise((r) => setTimeout(r, 1));
      return results.shift() ?? true;
    },
  };
}
/** What the screen shows for each form, as the saver last said. */
function screen(initial: [string, string][]) {
  const shown = new Map(initial);
  return { shown, show: (key: string, when: string | undefined) => (when ? shown.set(key, when) : shown.delete(key)) };
}

describe("createDoneSaver", () => {
  it("shows a tick at once as just now, and keeps it once saved", async () => {
    const b = board([true]);
    const s = screen([]);
    const toggle = createDoneSaver([], b.send, s.show);
    const saving = toggle("k", true);
    expect(s.shown.get("k")).toBe(JUST_NOW);
    await saving;
    expect(s.shown.get("k")).toBe(JUST_NOW);
  });

  it("saves rapid clicks one at a time, in click order", async () => {
    const b = board([true, true, true]);
    const toggle = createDoneSaver([], b.send, screen([]).show);
    await Promise.all([toggle("k", true), toggle("k", false), toggle("k", true)]);
    expect(b.sent).toEqual([
      ["k", true],
      ["k", false],
      ["k", true],
    ]);
  });

  it("puts back what the board holds when saves fail, not what an earlier click showed", async () => {
    // Offline: the untick and the tick both fail, so the board still has the tick from 4 Nov.
    const b = board([false, false]);
    const s = screen([["k", "4 Nov, 10:32 pm"]]);
    const toggle = createDoneSaver([["k", "4 Nov, 10:32 pm"]], b.send, s.show);
    await Promise.all([toggle("k", false), toggle("k", true)]);
    expect(s.shown.get("k")).toBe("4 Nov, 10:32 pm");
  });

  it("shows the time the board kept when an untick failed and the tick after it went through", async () => {
    const b = board([false, true]);
    const s = screen([["k", "4 Nov, 10:32 pm"]]);
    const toggle = createDoneSaver([["k", "4 Nov, 10:32 pm"]], b.send, s.show);
    await Promise.all([toggle("k", false), toggle("k", true)]);
    expect(s.shown.get("k")).toBe("4 Nov, 10:32 pm");
  });

  it("clears the tick when an untick is saved", async () => {
    const s = screen([["k", "4 Nov, 10:32 pm"]]);
    const toggle = createDoneSaver([["k", "4 Nov, 10:32 pm"]], board([true]).send, s.show);
    await toggle("k", false);
    expect(s.shown.has("k")).toBe(false);
  });
});
