import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { pushSubscriptions } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";

const sendNotification = vi.fn();
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification } }));

describe("sendPushes", () => {
  let t: TestDb;
  beforeAll(async () => {
    process.env.VAPID_PUBLIC_KEY = "pub";
    process.env.VAPID_PRIVATE_KEY = "priv";
    t = await createTestDb();
  });
  afterAll(async () => {
    await t.close();
  });

  it("removes subscriptions on 410 and counts successful sends", async () => {
    const [gone, alive] = await t.db
      .insert(pushSubscriptions)
      .values([
        { userId: "u1", endpoint: "https://push.example/gone", p256dh: "k", auth: "a", kind: "web" },
        { userId: "u2", endpoint: "https://push.example/alive", p256dh: "k", auth: "a", kind: "web" },
      ])
      .returning({ id: pushSubscriptions.id });
    sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint.endsWith("/gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
      return { statusCode: 201 };
    });

    const { sendPushes } = await import("./push");
    const result = await sendPushes(t.db, [
      { subId: gone.id, title: "a", body: "", url: "/" },
      { subId: alive.id, title: "b", body: "", url: "/" },
    ]);

    expect(result).toEqual({ sent: 1, removed: 1 });
    const left = await t.db.select().from(pushSubscriptions);
    expect(left.map((s) => s.endpoint)).toEqual(["https://push.example/alive"]);
    expect(left[0].hourCount).toBe(1);
  });

  it("sends room and deadline alerts at high urgency, so an idle phone shows them at once", async () => {
    const [sub] = await t.db
      .insert(pushSubscriptions)
      .values({ userId: "u3", endpoint: "https://push.example/phone", p256dh: "k", auth: "a", kind: "web" })
      .returning({ id: pushSubscriptions.id });
    sendNotification.mockReset();
    sendNotification.mockResolvedValue({ statusCode: 201 });

    const { sendPushes } = await import("./push");
    await sendPushes(t.db, [
      { subId: sub.id, title: "room", body: "", url: "/", urgent: true },
      { subId: sub.id, title: "notice", body: "", url: "/" },
    ]);

    expect(sendNotification.mock.calls.map((call) => call[2].urgency)).toEqual(["high", "normal"]);
  });
});
