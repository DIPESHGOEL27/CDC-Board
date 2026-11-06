import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { scheduleRemovals } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";

const admin = vi.hoisted(() => ({ allowed: true }));
vi.mock("@/lib/session", () => ({
  requireAdmin: async () =>
    admin.allowed
      ? { id: "admin", email: "admin@kgpian.iitkgp.ac.in", name: "Admin", isAdmin: true }
      : Response.json({ error: "forbidden" }, { status: 403 }),
}));

const { PUT, DELETE } = await import("./route");
const call = (method: "PUT" | "DELETE", body: unknown) =>
  (method === "PUT" ? PUT : DELETE)(
    new Request("http://x/api/admin/schedule", { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  );
const KEY = "test|cars 24||2026-11-07";

describe("admin schedule removals", () => {
  let t: TestDb;
  beforeEach(async () => {
    admin.allowed = true;
    t = await createTestDb();
    setDbForTests(t.db);
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  it("removes a session and puts it back", async () => {
    expect((await call("PUT", { key: KEY, label: "TEST CARS 24 · 7 Nov" })).status).toBe(200);
    expect(await t.db.select().from(scheduleRemovals)).toMatchObject([{ sessionKey: KEY, removedBy: "admin@kgpian.iitkgp.ac.in" }]);
    expect((await call("DELETE", { key: KEY })).status).toBe(200);
    expect(await t.db.select().from(scheduleRemovals)).toEqual([]);
  });

  it("refuses keys that aren't a session", async () => {
    expect((await call("PUT", { key: "anything" })).status).toBe(400);
    expect((await call("PUT", {})).status).toBe(400);
  });

  it("is for admins only", async () => {
    admin.allowed = false;
    expect((await call("PUT", { key: KEY })).status).toBe(403);
    expect(await t.db.select().from(scheduleRemovals)).toEqual([]);
  });
});
