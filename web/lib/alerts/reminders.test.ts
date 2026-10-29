import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobs } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { findDueReminders } from "./reminders";

const NOW = new Date("2026-10-30T06:00:00.000Z");
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);

describe("findDueReminders", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await t.db.insert(jobs).values({
      jobKey: "2026-2027-9-1",
      year: "2026-2027",
      comId: "9",
      jnfId: "1",
      company: "Acme",
      resumeEnd: hours(20),
      firstContributorId: "u",
    });
  });
  afterAll(async () => {
    await t.close();
  });

  it("fires 24h once, then 6h, and never repeats a threshold", async () => {
    expect((await findDueReminders(t.db, NOW)).map((e) => e.type)).toEqual(["deadline.24h"]);
    expect(await findDueReminders(t.db, hours(1))).toHaveLength(0);
    expect((await findDueReminders(t.db, hours(15))).map((e) => e.type)).toEqual(["deadline.6h"]);
    expect(await findDueReminders(t.db, hours(16))).toHaveLength(0);
    expect((await findDueReminders(t.db, hours(19.5))).map((e) => e.type)).toEqual(["deadline.1h"]);
    expect(await findDueReminders(t.db, hours(21))).toHaveLength(0);
  });
});
