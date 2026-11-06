import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { actionDone } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";

let signedIn: { id: string } | null = { id: "u1" };
vi.mock("@/lib/session", () => ({ getSessionUser: async () => signedIn }));

const { PUT, DELETE } = await import("./done/route");

const KEY = "itc|forms.gle/abc";
const call = (handler: typeof PUT, body: unknown) =>
  handler(new Request("http://x/api/actions/done", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));

describe("to-dos ticked off", () => {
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

  const doneBy = async (userId: string) =>
    (await t.db.select().from(actionDone).where(eq(actionDone.userId, userId))).map((r) => r.actionKey);

  it("needs a signed-in student", async () => {
    signedIn = null;
    expect((await call(PUT, { key: KEY })).status).toBe(401);
  });

  it("ticks a to-do off once, and back on", async () => {
    await call(PUT, { key: KEY });
    expect(await (await call(PUT, { key: KEY })).json()).toEqual({ done: true });
    expect(await doneBy("u1")).toEqual([KEY]);
    expect(await (await call(DELETE, { key: KEY })).json()).toEqual({ done: false });
    expect(await doneBy("u1")).toEqual([]);
  });

  it("refuses a missing or oversized key", async () => {
    expect((await call(PUT, {})).status).toBe(400);
    expect((await call(PUT, { key: "x".repeat(700) })).status).toBe(400);
  });
});
