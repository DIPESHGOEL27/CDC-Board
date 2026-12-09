import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { erpApplications, jobDetails, jobListingPages, jobMarks, jobs, notices } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { countNewNotices, getJobPages, listActionNotices, listJobs, listScheduleNotices } from "./board";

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
    await t.db.insert(jobDetails).values({
      jobKey: "2026-2027-1-1",
      formType: "JNF",
      designation: "SDE",
      description: "Build things.",
      fields: { "Written Test": "Yes", "If Yes, Mode": "Online", "CTC Breakup": "Base 20 LPA" },
      contributorId: "u",
      contentHash: "h",
    });
    await t.db.insert(jobListingPages).values({
      jobKey: "2026-2027-1-1",
      cgpaCutoff: "7.5",
      description: "The full JD.",
      departments: [{ name: "Computer Science", programs: ["B.Tech", "Dual Degree"] }],
      fingerprint: "f",
      contributorId: "u",
      contentHash: "h",
    });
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

  it("lists jobs without the long text, keeping what the list shows and filters on", async () => {
    const [job] = (await listJobs(t.db, "me", NOW)).filter((j) => j.jobKey === "2026-2027-1-1");
    expect(job.trimmed).toBe(true);
    expect(job.detail).toEqual({ formType: "JNF", designation: "SDE", description: "", fields: { "Written Test": "Yes", "If Yes, Mode": "Online" } });
    expect(job.listing).toMatchObject({ cgpaCutoff: "7.5", description: "", departments: [{ name: "Computer Science", programs: [] }] });
  });

  it("lists jobs without their pages for the Board and Schedule, keeping each student's state", async () => {
    const slim = await listJobs(t.db, "me", NOW, { slim: true });
    const job = slim.find((j) => j.jobKey === "2026-2027-1-1");
    expect(job).toMatchObject({ company: expect.any(String), applied: true, detail: null, listing: null });
    expect(slim.map((j) => j.jobKey).sort()).toEqual((await listJobs(t.db, "me", NOW)).map((j) => j.jobKey).sort());
  });

  it("lists everything when asked for the full jobs (the Excel export)", async () => {
    const [job] = (await listJobs(t.db, "me", NOW, { full: true })).filter((j) => j.jobKey === "2026-2027-1-1");
    expect(job.trimmed).toBe(false);
    expect(job.detail?.fields["CTC Breakup"]).toBe("Base 20 LPA");
    expect(job.listing?.departments).toEqual([{ name: "Computer Science", programs: ["B.Tech", "Dual Degree"] }]);
  });

  it("returns one job's full pages, and null for a job the board doesn't have", async () => {
    expect(await getJobPages(t.db, "2026-2027-1-1")).toMatchObject({
      detail: { description: "Build things.", fields: { "CTC Breakup": "Base 20 LPA" } },
      listing: { description: "The full JD.", departments: [{ name: "Computer Science", programs: ["B.Tech", "Dual Degree"] }] },
    });
    expect(await getJobPages(t.db, "2026-2027-2-1")).toEqual({ detail: null, listing: null });
    expect(await getJobPages(t.db, "nope")).toBeNull();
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
