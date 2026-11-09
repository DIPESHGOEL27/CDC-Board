import { eq, inArray, sql } from "drizzle-orm";
import webpush from "web-push";
import type { Db } from "@/lib/db/client";
import { pushSubscriptions } from "@/lib/db/schema";
import type { PushMessage } from "./fanout";

const HOUR_MS = 60 * 60 * 1000;
const PUSH_TTL_SEC = 6 * 60 * 60;

let configured = false;
function configure(): boolean {
  if (configured) return true;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT ?? "mailto:admin@example.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
  return true;
}

/** Sends pushes; removes subscriptions the push service says are gone (404/410). */
export async function sendPushes(db: Db, messages: PushMessage[]): Promise<{ sent: number; removed: number }> {
  if (!messages.length || !configure()) return { sent: 0, removed: 0 };

  const ids = [...new Set(messages.map((m) => m.subId))];
  const subs = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.id, ids));
  const byId = new Map(subs.map((s) => [s.id, s]));
  const removedIds = new Set<number>();
  let sent = 0;

  for (const message of messages) {
    const sub = byId.get(message.subId);
    if (!sub || removedIds.has(sub.id)) continue;
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ title: message.title, body: message.body, url: message.url }),
        // Android holds back normal-urgency pushes while a phone is idle (in a pocket on the way to a test).
        { TTL: PUSH_TTL_SEC, urgency: message.urgent ? "high" : "normal" },
      );
      sent += 1;
      const now = new Date();
      const windowOpen = sub.hourWindowStart && now.getTime() - sub.hourWindowStart.getTime() < HOUR_MS;
      await db
        .update(pushSubscriptions)
        .set({
          lastSuccessAt: now,
          failureCount: 0,
          hourWindowStart: windowOpen ? sub.hourWindowStart : now,
          hourCount: windowOpen ? sql`${pushSubscriptions.hourCount} + 1` : 1,
        })
        .where(eq(pushSubscriptions.id, sub.id));
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        removedIds.add(sub.id);
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
      } else {
        await db
          .update(pushSubscriptions)
          .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
          .where(eq(pushSubscriptions.id, sub.id));
      }
    }
  }
  return { sent, removed: removedIds.size };
}
