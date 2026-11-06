import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { erpApplications, jobMarks, jobs, notices } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { countNewNotices, listActionNotices, listJobs, listScheduleNotices } from "./board";

const NOW = new Date("2026-11-01T09:00:00.000Z");
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const notice = (key: string, noticeAt: Date, firstSeenAt: Date) => ({
  noticeKey: key,
  noticeId: key,
  rawDateTime: "",
  noticeAt,
  firstSeenAt,
  firstContributorId: "u",
});

describe("countNewNotices", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await t.db.insert(notices).values([
      notice("fresh", hours(-1), hours(-0.5)),
      // A full re-sync stores old notices with a new first-seen time: they aren't new.
      notice("resynced", hours(-72), hours(-0.5)),
      notice("old", hours(-48), hours(-48)),
    ]);
  });
  afterAll(async () => {
    await t.close();
  });

  it("counts notices both posted and first seen since then", async () => {
    expect(await countNewNotices(t.db, hours(-24))).toBe(1);
  });
});

describe("listJobs", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await t.db.insert(jobs).values(
      ["2026-2027-1-1", "2026-2027-2-1", "2026-2027-3-1"].map((jobKey, i) => ({
        jobKey,
        year: "2026-2027",
        comId: String(i + 1),
        jnfId: "1",
        company: `Co ${i + 1}`,
        firstContributorId: "u",
      })),
    );
    await t.db.insert(erpApplications).values([
      { userId: "me", jobKey: "2026-2027-1-1" },
      { userId: "someone-else", jobKey: "2026-2027-2-1" },
    ]);
    await t.db.insert(jobMarks).values({ userId: "me", jobKey: "2026-2027-3-1", mark: "not_interested" });
  });
  afterAll(async () => {
    await t.close();
  });

  it("shows ERP's applied status and marks to their own student only", async () => {
    const mine = Object.fromEntries((await listJobs(t.db, "me", NOW)).map((j) => [j.jobKey, { applied: j.applied, mark: j.mark }]));
    expect(mine).toEqual({
      "2026-2027-1-1": { applied: true, mark: null },
      "2026-2027-2-1": { applied: false, mark: null },
      "2026-2027-3-1": { applied: false, mark: "not_interested" },
    });
  });
});

describe("listScheduleNotices", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    const schedule = "Monday, 2nd November 2026 1. [TEST] PORTER (All Profiles) (2:00 - 4:00 PM)";
    await t.db.insert(notices).values([
      { ...notice("week", hours(-20), hours(-20)), category: "Schedule", content: schedule.replace(" 1.", ""), body: schedule },
      { ...notice("untagged", hours(-5), hours(-5)), category: "Urgent", content: "[PPT] IBM (12:00 PM – 1:00 PM)" },
      { ...notice("cv", hours(-2), hours(-2)), category: "CV Submission", content: "CV submission opened." },
      { ...notice("last-month", hours(-24 * 30), hours(-24 * 30)), category: "Schedule", content: schedule },
    ]);
  });
  afterAll(async () => {
    await t.close();
  });

  it("returns recent schedule notices with their full text", async () => {
    const found = await listScheduleNotices(t.db, NOW);
    expect(found.map((n) => n.text).sort()).toEqual([
      "Monday, 2nd November 2026 1. [TEST] PORTER (All Profiles) (2:00 - 4:00 PM)",
      "[PPT] IBM (12:00 PM – 1:00 PM)",
    ]);
  });
});

describe("listActionNotices", () => {
  let t: TestDb;
  const form = "Fill the form given below. Link: https://forms.gle/abc Deadline: 5th November 2026, 8:00 PM";
  beforeAll(async () => {
    t = await createTestDb();
    await t.db.insert(notices).values([
      // The notice page (line breaks kept) matches the grid's copy, and a second student confirmed it.
      { ...notice("form", hours(-3), hours(-3)), company: "ITC", content: form, body: form.replace(" Deadline", "\nDeadline"), bodyVerified: true },
      { ...notice("unconfirmed", hours(-2), hours(-2)), company: "NAVI", content: form },
      { ...notice("no-link", hours(-1), hours(-1)), content: "CV submission opened till 6th November 2026." },
      { ...notice("old", hours(-24 * 40), hours(-24 * 40)), content: form },
    ]);
  });
  afterAll(async () => {
    await t.close();
  });

  it("returns recent notices with a link, as the board shows them, and whether their links can be offered", async () => {
    const found = await listActionNotices(t.db, NOW);
    expect(found.map((n) => [n.noticeKey, n.company, n.linkable, n.text.includes("\nDeadline")]).sort()).toEqual([
      ["form", "ITC", true, true],
      ["unconfirmed", "NAVI", false, false],
    ]);
  });
});
