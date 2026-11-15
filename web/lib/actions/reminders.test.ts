import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actionDone, erpApplications, jobMarks, jobSightings, jobs, notices } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { findDueActionReminders, formAudience } from "./reminders";

const NOW = new Date("2026-11-05T09:00:00.000Z"); // 14:30 IST
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const form = (deadline: string) =>
  `All students who applied for ITC LIMITED are required to fill the form given below. Link: https://forms.gle/abc Deadline: ${deadline}`;
const notice = (key: string, at: Date, content: string) => ({
  noticeKey: key,
  noticeId: key,
  rawDateTime: "",
  noticeAt: at,
  company: "ITC LIMITED",
  category: "Urgent",
  content,
  firstContributorId: "c",
});

describe("form reminders", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    // Due at 19:30 IST, five hours from NOW.
    await t.db.insert(notices).values(notice("n1", hours(-2), form("5th November 2026, 7:30 PM")));
    // Only for students whose registration link didn't arrive: no reminder to everyone.
    await t.db.insert(notices).values({
      ...notice("n9", hours(-2), "Please fill the following google form if you have applied but have not received the registration link. Form Link: https://forms.gle/navi Deadline: 5th November 2026, 7:30 PM"),
      company: "NAVI",
    });
  });
  afterAll(async () => {
    await t.close();
  });

  it("fires 6 h before the deadline once, then 1 h before", async () => {
    expect((await findDueActionReminders(t.db, NOW)).map((e) => [e.type, e.refKey])).toEqual([
      ["deadline.form.6h", "form:itc|forms.gle/abc"],
    ]);
    expect(await findDueActionReminders(t.db, hours(1))).toEqual([]);
    expect((await findDueActionReminders(t.db, hours(4.5))).map((e) => e.type)).toEqual(["deadline.form.1h"]);
  });

  it("reminds again for a deadline CDC extended", async () => {
    await t.db.insert(notices).values(
      notice("n2", hours(4.6), "The deadline to fill the form of ITC LIMITED has been extended till 6th November 2026, 10:00 AM."),
    );
    // 10:00 IST on the 6th; 5.5 hours before it.
    expect((await findDueActionReminders(t.db, new Date("2026-11-05T23:00:00.000Z"))).map((e) => e.type)).toEqual(["deadline.form.6h"]);
  });
});

describe("formAudience", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    const job = (jobKey: string, company: string) => ({ jobKey, year: "2026-2027", comId: jobKey, jnfId: "1", company, firstContributorId: "c" });
    await t.db.insert(jobs).values([job("1", "ITC Limited"), job("2", "Navi Technologies")]);
    await t.db.insert(erpApplications).values({ userId: "applied", jobKey: "1" });
    await t.db.insert(jobMarks).values([
      { userId: "marked", jobKey: "1", mark: "applied" },
      { userId: "dismissed", jobKey: "1", mark: "not_interested" },
    ]);
    await t.db.insert(jobSightings).values([
      { userId: "eligible", jobKey: "1" },
      { userId: "elsewhere", jobKey: "2" },
      { userId: "dismissed", jobKey: "1" },
    ]);
    await t.db.insert(actionDone).values({ userId: "eligible", actionKey: "itc|forms.gle/abc" });
  });
  afterAll(async () => {
    await t.close();
  });

  it("reaches students who applied there or whom ERP shows the job, not those not interested, and knows who filled it", async () => {
    const event = { type: "deadline.form.6h", refKey: "form:itc|forms.gle/abc", title: "", body: "", verified: true, meta: { company: "ITC LIMITED" } };
    const { audience, done } = await formAudience(t.db, [event]);
    expect([...audience.keys()].sort()).toEqual(["applied", "eligible", "marked"]);
    expect([...(done.get("eligible") ?? [])]).toEqual(["form:itc|forms.gle/abc"]);
  });
});
