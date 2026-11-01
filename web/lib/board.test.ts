import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notices } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { countNewNotices } from "./board";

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
