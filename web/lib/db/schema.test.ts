import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "@/test/db";
import { jobs, notices } from "./schema";

describe("schema", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(async () => {
    await t.close();
  });

  it("round-trips a notice's IST time exactly", async () => {
    const noticeAt = new Date("2026-02-08T15:10:00.000Z");
    await t.db.insert(notices).values({
      noticeKey: "2569-08-02-2026 20:40",
      noticeId: "2569",
      year: "2025-2026",
      type: "PLACEMENT",
      category: "Shortlist",
      company: "SMFG India",
      content: "PFA the Interview Shortlists",
      rawDateTime: "08-02-2026 20:40",
      noticeAt,
      hasAttachments: true,
      firstContributorId: "user-a",
    });
    const [row] = await t.db.select().from(notices).where(eq(notices.noticeId, "2569"));
    expect(row.noticeAt?.toISOString()).toBe(noticeAt.toISOString());
    expect(row.verified).toBe(false);
  });

  it("round-trips a job's resume window exactly", async () => {
    const resumeEnd = new Date("2026-10-22T08:30:00.000Z");
    await t.db.insert(jobs).values({
      jobKey: "2026-2027-171-3",
      year: "2026-2027",
      comId: "171",
      jnfId: "3",
      company: "Accenture India Private Limited",
      profile: "Elite Technology Engineer",
      ctc: 1815000,
      currency: "INR",
      resumeEnd,
      firstContributorId: "user-a",
    });
    const [row] = await t.db.select().from(jobs).where(eq(jobs.jobKey, "2026-2027-171-3"));
    expect(row.resumeEnd?.toISOString()).toBe(resumeEnd.toISOString());
    expect(row.ctc).toBe(1815000);
  });
});
