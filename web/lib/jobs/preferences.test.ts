import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobs } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { companyKeyOf, effectiveApplied, listPreferences, setPreference } from "./preferences";

const applied = (jobKey: string, company: string) => ({ jobKey, company });

describe("effectiveApplied", () => {
  const roles = [
    applied("e1", "ETERNAL"),
    applied("e2", "Eternal Limited"),
    applied("e3", "ETERNAL"),
    applied("n1", "Navi"),
    applied("n2", "Navi"),
    applied("p1", "Paytm"),
  ];

  it("counts a company once when CDC asked for a preference form there", () => {
    expect(effectiveApplied(roles, { preferenceCompanies: new Set([companyKeyOf("Eternal")]), preferences: {} })).toBe(4);
  });

  it("counts a company once when the student marked their preference there", () => {
    const preferences = { [companyKeyOf("Navi")]: "n2" };
    expect(effectiveApplied(roles, { preferenceCompanies: new Set([companyKeyOf("Eternal")]), preferences })).toBe(3);
  });

  it("counts every role at companies with neither", () => {
    expect(effectiveApplied(roles, { preferenceCompanies: new Set(), preferences: {} })).toBe(6);
  });
});

describe("preferences", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    const job = (jobKey: string, company: string) => ({ jobKey, year: "2026-2027", comId: "1", jnfId: jobKey, company, firstContributorId: "c" });
    await t.db.insert(jobs).values([job("e1", "ETERNAL"), job("e2", "ETERNAL"), job("p1", "Paytm")]);
  });
  afterAll(async () => {
    await t.close();
  });

  it("keeps one preferred role per company, changes it, and clears it", async () => {
    const eternal = companyKeyOf("Eternal");
    expect(await setPreference(t.db, "u1", eternal, "e1")).toBe(true);
    expect(await setPreference(t.db, "u1", eternal, "e2")).toBe(true);
    expect(await listPreferences(t.db, "u1")).toEqual({ [eternal]: "e2" });
    expect(await listPreferences(t.db, "u2")).toEqual({});
    expect(await setPreference(t.db, "u1", eternal, null)).toBe(true);
    expect(await listPreferences(t.db, "u1")).toEqual({});
  });

  it("refuses a role from another company, or one the board doesn't have", async () => {
    expect(await setPreference(t.db, "u1", companyKeyOf("Eternal"), "p1")).toBe(false);
    expect(await setPreference(t.db, "u1", companyKeyOf("Eternal"), "nope")).toBe(false);
  });
});
