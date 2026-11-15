import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testLinkReports } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { asksForLink, linkReports, pruneLinkReports, recordLinkReport, testLinkKey } from "./links";

const START = "2026-11-15T12:30:00.000Z"; // 6:00 PM IST
const at = (h: number) => new Date(new Date(START).getTime() + h * 3_600_000);

describe("testLinkKey", () => {
  it("is the same for every spelling of the company", () => {
    expect(testLinkKey("MathWorks", START)).toBe(testLinkKey("Mathworks india private limited", START));
    expect(testLinkKey("MathWorks", START)).not.toBe(testLinkKey("MathWorks", at(24).toISOString()));
  });
});

describe("asksForLink", () => {
  it("asks on the test's day: from 18 hours before until an hour after it starts", () => {
    expect(asksForLink(START, at(-19))).toBe(false);
    expect(asksForLink(START, at(-6))).toBe(true);
    expect(asksForLink(START, at(0.5))).toBe(true);
    expect(asksForLink(START, at(1.5))).toBe(false);
  });
});

describe("link reports", () => {
  let t: TestDb;
  const key = testLinkKey("Airbus", START);
  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(async () => {
    await t.close();
  });

  it("counts who got their link and who hasn't, and remembers each student's own answer", async () => {
    await recordLinkReport(t.db, "a", key, true, at(-5));
    await recordLinkReport(t.db, "b", key, true, at(-4));
    await recordLinkReport(t.db, "c", key, false, at(-4));
    const reports = await linkReports(t.db, "c", [key, "other|x"]);
    expect(reports.get(key)).toEqual({ got: 2, notYet: 1, mine: false });
    expect(reports.get("other|x")).toEqual({ got: 0, notYet: 0, mine: null });
  });

  it("changes a student's answer when the link turns up, and forgets it when cleared", async () => {
    await recordLinkReport(t.db, "c", key, true, at(-1));
    expect((await linkReports(t.db, "c", [key])).get(key)).toEqual({ got: 3, notYet: 0, mine: true });
    await recordLinkReport(t.db, "c", key, null, at(-1));
    expect((await linkReports(t.db, "c", [key])).get(key)).toEqual({ got: 2, notYet: 0, mine: null });
  });

  it("forgets reports a few days after the test", async () => {
    await pruneLinkReports(t.db, at(24 * 4));
    expect(await t.db.select().from(testLinkReports)).toEqual([]);
  });
});
