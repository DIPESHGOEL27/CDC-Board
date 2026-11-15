import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { createTestDb, type TestDb } from "@/test/db";
import { linkReports, testLinkKey } from "@/lib/tests/links";

let signedIn: { id: string } | null = { id: "u1" };
vi.mock("@/lib/session", () => ({ getSessionUser: async () => signedIn }));
vi.mock("@/lib/sync/ratelimit", () => ({ consumeRateLimit: async () => true }));

const { PUT } = await import("./route");

const KEY = testLinkKey("Airbus", "2026-11-15T12:30:00.000Z");
const put = (body: unknown) =>
  PUT(new Request("http://x/api/tests/link", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));

describe("Got your test link?", () => {
  let t: TestDb;
  beforeEach(async () => {
    signedIn = { id: "u1" };
    t = await createTestDb();
    setDbForTests(t.db);
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  it("saves the student's answer and returns the test's counts", async () => {
    const res = await put({ key: KEY, received: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ got: 1, notYet: 0, mine: true });
    expect((await put({ key: KEY, received: null })).status).toBe(200);
    expect((await linkReports(t.db, "u1", [KEY])).get(KEY)?.mine).toBeNull();
  });

  it("needs a signed-in student and a real answer", async () => {
    expect((await put({ key: KEY, received: "yes" })).status).toBe(400);
    expect((await put({ key: "", received: true })).status).toBe(400);
    signedIn = null;
    expect((await put({ key: KEY, received: true })).status).toBe(401);
  });
});
