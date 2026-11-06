import { describe, expect, it } from "vitest";
import { canMark, forMe, myJobState } from "./my-state";

const job = (over: Partial<Parameters<typeof myJobState>[0]> = {}) => ({
  applied: false,
  mark: null,
  status: "open" as const,
  forMe: true as boolean | null,
  ...over,
});

describe("forMe", () => {
  const t = (iso: string) => new Date(iso);
  it("is yes when ERP showed the student the job, or they starred it", () => {
    expect(forMe({ sighted: true, starred: false, firstSeenAt: t("2026-11-05T10:00Z") }, t("2026-11-06T10:00Z"))).toBe(true);
    expect(forMe({ sighted: false, starred: true, firstSeenAt: t("2026-11-05T10:00Z") }, t("2026-11-06T10:00Z"))).toBe(true);
  });
  it("is no when their extension read ERP's job list after the job appeared, and it wasn't there", () => {
    expect(forMe({ sighted: false, starred: false, firstSeenAt: t("2026-11-05T10:00Z") }, t("2026-11-06T10:00Z"))).toBe(false);
  });
  it("is unknown for a job newer than their last read, or without an extension", () => {
    expect(forMe({ sighted: false, starred: false, firstSeenAt: t("2026-11-07T10:00Z") }, t("2026-11-06T10:00Z"))).toBeNull();
    expect(forMe({ sighted: false, starred: false, firstSeenAt: t("2026-11-05T10:00Z") }, null)).toBeNull();
  });
});

describe("myJobState", () => {
  it("puts what the student did first: applied, then not interested", () => {
    expect(myJobState(job({ applied: true, forMe: false, status: "closed" }))).toBe("applied");
    expect(myJobState(job({ mark: "applied" }))).toBe("applied");
    expect(myJobState(job({ mark: "not_interested", status: "closed" }))).toBe("not_interested");
  });
  it("says a job ERP doesn't show them isn't open to them, whatever its status", () => {
    expect(myJobState(job({ forMe: false }))).toBe("not_for_you");
    expect(myJobState(job({ forMe: false, status: "closed" }))).toBe("not_for_you");
  });
  it("calls a closed job they never applied to not applied, once their extension tells the board", () => {
    expect(myJobState(job({ status: "closed" }))).toBe("not_applied");
    // Without the extension the board can't know they didn't apply on ERP: no label, and they can still mark it.
    expect(myJobState(job({ status: "closed", forMe: null }))).toBe("to_act");
    expect(canMark(job({ status: "closed", forMe: null }))).toBe(true);
  });
  it("leaves an open or upcoming job theirs to act on, known or not", () => {
    expect(myJobState(job())).toBe("to_act");
    expect(myJobState(job({ status: "upcoming", forMe: null }))).toBe("to_act");
  });
});

describe("canMark", () => {
  it("offers the applied / not interested marks only where the student can act, or to undo their own mark", () => {
    expect(canMark(job())).toBe(true);
    expect(canMark(job({ mark: "not_interested", status: "closed" }))).toBe(true);
    expect(canMark(job({ mark: "applied", status: "closed" }))).toBe(true);
    expect(canMark(job({ forMe: false }))).toBe(false);
    expect(canMark(job({ status: "closed" }))).toBe(false);
    // ERP's own applied status isn't the student's to undo here.
    expect(canMark(job({ applied: true }))).toBe(false);
  });
});
