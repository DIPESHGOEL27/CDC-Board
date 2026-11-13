import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apikey, contributorState, deadlineAlertsSent, pushSubscriptions, session, studentRolls, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { planNudges } from "./nudges";

const NOW = new Date("2026-11-13T12:00:00.000Z");
const days = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const PHONE = "Mozilla/5.0 (Linux; Android 14) Mobile";
const LAPTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

describe("planNudges", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    const people = ["laptopOnly", "noRoll", "idleExt", "noExt", "allSet", "noAlerts"];
    await t.db.insert(user).values(people.map((id) => ({ id, email: `${id}@x`, name: `${id.toUpperCase()} KUMAR`, createdAt: days(5), updatedAt: days(5) })));
    const s = (id: string, ua: string) => ({ id: `s-${id}`, token: `t-${id}`, userId: id, userAgent: ua, expiresAt: days(-9), createdAt: days(1), updatedAt: days(1) });
    await t.db.insert(session).values([s("laptopOnly", LAPTOP), ...people.filter((p) => p !== "laptopOnly").map((p) => s(p, PHONE))]);
    const sub = (i: number, id: string) => ({ userId: id, endpoint: `https://fcm.googleapis.com/${i}`, p256dh: "p", auth: "a", kind: "web" as const });
    await t.db.insert(pushSubscriptions).values(people.filter((p) => p !== "noAlerts").map((p, i) => sub(i, p)));
    await t.db.insert(studentRolls).values(people.filter((p) => p !== "noRoll").map((p, i) => ({ userId: p, rollNo: `22CS1000${i}` })));
    const key = (id: string) => ({ id: `k-${id}`, configId: "default", key: `h-${id}`, referenceId: id, enabled: true, createdAt: days(5), updatedAt: days(5) });
    await t.db.insert(apikey).values(["laptopOnly", "noRoll", "idleExt", "allSet"].map(key));
    await t.db.insert(contributorState).values([
      { userId: "laptopOnly", lastCheckinAt: days(0.1) },
      { userId: "noRoll", lastCheckinAt: days(0.1) },
      { userId: "idleExt", lastCheckinAt: days(4) },
      { userId: "allSet", lastCheckinAt: days(0.1) },
    ]);
  });
  afterAll(async () => {
    await t.close();
  });

  it("picks each reachable student's most useful missing step, by first name", async () => {
    const plan = await planNudges(t.db, NOW);
    expect(Object.fromEntries(plan.map((n) => [n.userId, n.kind]))).toEqual({
      laptopOnly: "phone",
      noRoll: "roll",
      idleExt: "extension_idle",
      noExt: "extension",
    });
    expect(plan.find((n) => n.userId === "noRoll")?.title).toBe("Add your roll number, Noroll");
  });

  it("sends each nudge once", async () => {
    await t.db.insert(deadlineAlertsSent).values({ jobKey: "nudge:extension:noExt", thresholdHours: 0, sentAt: days(1) });
    expect((await planNudges(t.db, NOW)).map((n) => n.userId)).not.toContain("noExt");
  });
});
