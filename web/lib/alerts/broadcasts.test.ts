import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ANNOUNCEMENTS } from "@/lib/announcements";
import { apikey, contributorState, pushSubscriptions, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { pickBroadcast, planBroadcasts, sendBroadcasts, slotAt, type StudentState } from "./broadcasts";

// 10:00 IST on 23 Nov is 04:30 UTC; 18:30 IST is 13:00 UTC.
const MORNING = new Date("2026-11-23T04:30:00.000Z");
const EVENING = new Date("2026-11-23T13:00:00.000Z");
const NEXT_MORNING = new Date("2026-11-24T05:00:00.000Z");

describe("slotAt", () => {
  it("names the morning and evening windows in IST, and nothing outside them", () => {
    expect(slotAt(MORNING)).toBe("2026-11-23:morning");
    expect(slotAt(new Date("2026-11-23T04:29:00.000Z"))).toBeNull();
    expect(slotAt(new Date("2026-11-23T07:29:00.000Z"))).toBe("2026-11-23:morning");
    expect(slotAt(new Date("2026-11-23T07:30:00.000Z"))).toBeNull();
    expect(slotAt(EVENING)).toBe("2026-11-23:evening");
    expect(slotAt(new Date("2026-11-23T18:00:00.000Z"))).toBeNull();
  });
});

describe("pickBroadcast", () => {
  const student = (s: Partial<StudentState>): StudentState => ({ first: "Asha", extension: "none", seen: new Set(), ...s });

  it("sends unseen news first, skipping news about the extension for students without it", () => {
    expect(pickBroadcast(student({ extension: "active" }), 0)?.announcementId).toBe("erp-job-list");
    expect(pickBroadcast(student({ extension: "none" }), 0)?.announcementId).toBe("preference-forms");
  });

  it("keeps asking students without the extension to add it, by first name, in turns", () => {
    const seenAll = new Set(ANNOUNCEMENTS.map((a) => a.id));
    const first = pickBroadcast(student({ seen: seenAll }), 0);
    const second = pickBroadcast(student({ seen: seenAll }), 1);
    expect(first?.announcementId).toBeUndefined();
    expect(first?.url).toBe("/extension");
    expect(first?.title).toContain("Asha");
    expect(second?.title).not.toBe(first?.title);
  });

  it("asks idle extensions to sync, and leaves fully set-up students alone once they've seen the news", () => {
    const seenAll = new Set(ANNOUNCEMENTS.map((a) => a.id));
    expect(pickBroadcast(student({ extension: "idle", seen: seenAll }), 0)?.url).toBe("/extension");
    expect(pickBroadcast(student({ extension: "active", seen: seenAll }), 0)).toBeNull();
  });
});

describe("sendBroadcasts", () => {
  let t: TestDb;
  const hoursAgo = (h: number) => new Date(MORNING.getTime() - h * 3_600_000);
  beforeAll(async () => {
    t = await createTestDb();
    const people = ["noExt", "idleExt", "active", "noAlerts"];
    await t.db
      .insert(user)
      .values(people.map((id) => ({ id, email: `${id}@x`, name: `${id.toUpperCase()} KUMAR`, createdAt: hoursAgo(99), updatedAt: hoursAgo(99) })));
    await t.db.insert(pushSubscriptions).values(
      people
        .filter((p) => p !== "noAlerts")
        .map((p, i) => ({ userId: p, endpoint: `https://fcm.googleapis.com/${i}`, p256dh: "p", auth: "a", kind: "web" as const })),
    );
    const key = (id: string) => ({ id: `k-${id}`, configId: "default", key: `h-${id}`, referenceId: id, enabled: true, createdAt: hoursAgo(99), updatedAt: hoursAgo(99) });
    await t.db.insert(apikey).values(["idleExt", "active"].map(key));
    await t.db.insert(contributorState).values([
      { userId: "idleExt", lastCheckinAt: hoursAgo(96) },
      { userId: "active", lastCheckinAt: hoursAgo(1) },
    ]);
  });
  afterAll(async () => {
    await t.close();
  });

  const kinds = async (now: Date) =>
    Object.fromEntries((await planBroadcasts(t.db, now, slotAt(now)!)).map((b) => [b.userId, b.announcementId ?? b.url]));

  it("does nothing outside the two daily windows", async () => {
    expect(await sendBroadcasts(t.db, new Date("2026-11-23T20:00:00.000Z"))).toBeNull();
  });

  it("sends each student with app alerts one push per window, until there's nothing left for them", async () => {
    expect(await kinds(MORNING)).toEqual({ noExt: "preference-forms", idleExt: "erp-job-list", active: "erp-job-list" });
    expect(await sendBroadcasts(t.db, MORNING)).toMatchObject({ students: 3 });
    expect(await sendBroadcasts(t.db, new Date(MORNING.getTime() + 600_000))).toBeNull();

    expect(await kinds(EVENING)).toEqual({ noExt: "my-hub-intraday", idleExt: "preference-forms", active: "preference-forms" });
    expect(await sendBroadcasts(t.db, EVENING)).toMatchObject({ students: 3 });

    expect(await kinds(NEXT_MORNING)).toEqual({ noExt: "/extension", idleExt: "my-hub-intraday", active: "my-hub-intraday" });
    expect(await sendBroadcasts(t.db, NEXT_MORNING)).toMatchObject({ students: 3 });

    const nextEvening = new Date(EVENING.getTime() + 24 * 3_600_000);
    expect(await kinds(nextEvening)).toEqual({ noExt: "/extension", idleExt: "/extension" });
  });
});
