import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { jobs } from "@/lib/db/schema";
import { companyKeyOf, listPreferences } from "@/lib/jobs/preferences";
import { createTestDb, type TestDb } from "@/test/db";

let signedIn: { id: string } | null = { id: "u1" };
vi.mock("@/lib/session", () => ({ getSessionUser: async () => signedIn }));

const { PUT, DELETE } = await import("./[key]/preference/route");

const ctx = (key: string) => ({ params: Promise.resolve({ key: encodeURIComponent(key) }) });
const call = (handler: typeof PUT, key: string) => handler(new Request("http://x", { method: handler === PUT ? "PUT" : "DELETE" }), ctx(key));

describe("preferred role", () => {
  let t: TestDb;
  beforeEach(async () => {
    signedIn = { id: "u1" };
    t = await createTestDb();
    setDbForTests(t.db);
    const job = (jobKey: string) => ({ jobKey, year: "2026-2027", comId: "9", jnfId: jobKey, company: "ETERNAL", firstContributorId: "x" });
    await t.db.insert(jobs).values([job("e1"), job("e2")]);
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  it("makes a role the student's preference at its company, replacing the last, and clears it", async () => {
    expect((await call(PUT, "e1")).status).toBe(200);
    expect(await (await call(PUT, "e2")).json()).toEqual({ company: companyKeyOf("ETERNAL"), preferred: "e2" });
    expect(await listPreferences(t.db, "u1")).toEqual({ [companyKeyOf("ETERNAL")]: "e2" });
    expect((await call(DELETE, "e2")).status).toBe(200);
    expect(await listPreferences(t.db, "u1")).toEqual({});
  });

  it("needs a signed-in student and a job the board has", async () => {
    expect((await call(PUT, "nope")).status).toBe(404);
    signedIn = null;
    expect((await call(PUT, "e1")).status).toBe(401);
  });
});
