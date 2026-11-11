import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contributorState, pushSubscriptions, session, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { listUsers } from "./users";

const NOW = new Date("2026-11-11T12:00:00.000Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
const person = (id: string) => ({ id, email: `${id}@kgpian.iitkgp.ac.in`, name: id, createdAt: ago(10_000), updatedAt: ago(10_000) });

describe("listUsers", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await t.db.insert(user).values([person("idle"), person("reader"), person("contributor")]);
    await t.db.insert(session).values({ id: "s1", token: "t1", userId: "reader", expiresAt: ago(-10_000), createdAt: ago(60), updatedAt: ago(30) });
    await t.db.insert(contributorState).values({ userId: "contributor", lastCheckinAt: ago(2), nextCheckinAt: ago(-3) });
    await t.db.insert(pushSubscriptions).values({ userId: "reader", endpoint: "https://push.example/1", p256dh: "p", auth: "a", kind: "web" });
  });
  afterAll(async () => {
    await t.close();
  });

  it("lists everyone, most recently active first, with their extension and alerts", async () => {
    const users = await listUsers(t.db, NOW);
    expect(users.map((u) => u.id)).toEqual(["contributor", "reader", "idle"]);
    expect(users[0]).toMatchObject({ extensionOnline: true, hasExtension: true, hasAlerts: false, lastSeenAt: ago(2) });
    expect(users[1]).toMatchObject({ extensionOnline: false, hasExtension: false, hasAlerts: true, lastSeenAt: ago(30) });
    expect(users[2]).toMatchObject({ lastSeenAt: null, hasAlerts: false });
  });
});
