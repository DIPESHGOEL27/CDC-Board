import { describe, expect, it } from "vitest";
import { DEFAULT_PUSH_PREFS, type PushPrefs } from "@/lib/push-prefs";
import type { IngestEvent } from "@/lib/sync/ingest";
import { planFanout, type Sub } from "./fanout";

const sub = (id: number, userId: string, prefs: Partial<PushPrefs> = {}): Sub => ({
  id,
  userId,
  kind: "web",
  prefs: { ...DEFAULT_PUSH_PREFS, ...prefs },
});
const jobEvent = (refKey: string, ctc = 1_700_000, currency = "INR"): IngestEvent => ({
  type: "job.new",
  refKey,
  title: `Job ${refKey}`,
  body: "",
  verified: false,
  meta: { company: "Acme", ctc, currency },
});
const noticeEvent = (i: number): IngestEvent => ({
  type: "notice.new",
  refKey: `n${i}`,
  title: `Notice ${i}`,
  body: "",
  verified: false,
  meta: { company: "Acme", noticeType: "PLACEMENT" },
});
const none = new Map<string, Set<string>>();

describe("planFanout", () => {
  it("sends job alerts in eligible scope only for sighted or starred jobs", () => {
    const eligibility = new Map([["u1", new Set(["j1"])]]);
    const stars = new Map([["u1", new Set(["j3"])]]);
    const messages = planFanout([jobEvent("j1"), jobEvent("j2"), jobEvent("j3")], [sub(1, "u1")], eligibility, stars, new Map(), false);
    expect(messages.map((m) => m.title)).toEqual(["Job j1", "Job j3"]);
  });

  it("applies the minimum CTC filter in all-jobs scope", () => {
    const messages = planFanout([jobEvent("j1", 1_700_000)], [sub(1, "u1", { jobsScope: "all", minCtcLpa: 20 })], none, none, new Map(), false);
    expect(messages).toHaveLength(0);
  });

  it("collapses more than 5 matching events into one summary", () => {
    const evts = Array.from({ length: 7 }, (_, i) => noticeEvent(i));
    const messages = planFanout(evts, [sub(1, "u1")], none, none, new Map(), false);
    expect(messages).toHaveLength(1);
    expect(messages[0].body).toContain("7 new updates");
  });

  it("sends nothing to a recipient already at 20 pushes this hour", () => {
    expect(planFanout([noticeEvent(1)], [sub(1, "u1")], none, none, new Map([[1, 20]]), false)).toHaveLength(0);
  });

  it("in summary mode sends one summary, only to subscribers who want at least one of the events", () => {
    const evts = Array.from({ length: 3 }, (_, i) => noticeEvent(i));
    const deadlinesOnly = sub(2, "u2", { types: ["deadline"] });
    const messages = planFanout(evts, [sub(1, "u1"), deadlinesOnly], none, none, new Map(), true);
    expect(messages.map((m) => m.subId)).toEqual([1]);
    expect(messages[0].body).toContain("3 new updates");
  });

  it("respects a notice-type filter", () => {
    const messages = planFanout([noticeEvent(1)], [sub(1, "u1", { noticeTypes: ["INTERNSHIP"] })], none, none, new Map(), false);
    expect(messages).toHaveLength(0);
  });

  const deadline = (refKey: string): IngestEvent => ({
    type: "deadline.6h",
    refKey,
    title: `Deadline ${refKey}`,
    body: "",
    verified: false,
    meta: { company: "Acme" },
  });
  const eligible = new Map([["u1", new Set(["j1", "j2", "j3"])]]);

  it("skips reminders for jobs the student marked applied or not interested", () => {
    const marked = new Map([["u1", new Set(["j2", "j3"])]]);
    const messages = planFanout([deadline("j1"), deadline("j2"), deadline("j3")], [sub(1, "u1")], eligible, none, new Map(), false, marked);
    expect(messages.map((m) => m.title)).toEqual(["Deadline j1"]);
  });

  // Alerts come from the CDC Board app; extensions up to 3.8 subscribed too and piled alerts up after a laptop woke.
  it("sends alerts to the board app only, never to an extension", () => {
    const extension: Sub = { ...sub(2, "u1"), kind: "extension" };
    const messages = planFanout([deadline("j1"), noticeEvent(1)], [sub(1, "u1"), extension], eligible, none, new Map(), false);
    expect(messages.map((m) => `${m.subId}:${m.title}`)).toEqual(["1:Deadline j1", "1:Notice 1"]);
  });

  it("opens the to-do list from a form reminder", () => {
    const form = { ...deadline("form:itc|forms.gle/abc"), type: "deadline.form.6h" };
    const audience = new Map([["u1", new Set(["form:itc|forms.gle/abc"])]]);
    const [message] = planFanout([form], [sub(1, "u1")], audience, none, new Map(), false);
    expect(message).toMatchObject({ title: "Deadline form:itc|forms.gle/abc", url: "/#todo" });
  });
});
