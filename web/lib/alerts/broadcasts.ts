import { and, eq, inArray, like, lt } from "drizzle-orm";
import { sendPushes } from "@/lib/alerts/push";
import type { PushMessage } from "@/lib/alerts/fanout";
import { ANNOUNCEMENTS } from "@/lib/announcements";
import type { Db } from "@/lib/db/client";
import { apikey, contributorState, deadlineAlertsSent, pushSubscriptions, user } from "@/lib/db/schema";
import { firstName } from "@/lib/rooms/notice";

// System pushes, twice a day (10:00 and 18:30 IST): what's new, then the setup step a student still hasn't done.
// They go to every app subscription whatever alert types the student picked, at most one per student per window,
// and stop for a student once they've seen the news and their extension is connected and syncing. Check-ins run
// them (Hobby cron is once a day), so a window is sent by the first check-in inside it.

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_MIN = 180;
const SLOTS = [
  { name: "morning", startMin: 10 * 60 },
  { name: "evening", startMin: 18 * 60 + 30 },
] as const;
const EXTENSION_IDLE_MS = 3 * DAY_MS;
const CLAIM = "bcast:";
const SLOT_RETENTION_DAYS = 7;

export type StudentState = { first: string; extension: "none" | "idle" | "active"; seen: Set<string> };
export type BroadcastCopy = { title: string; body: string; url: string; announcementId?: string };
export type Broadcast = BroadcastCopy & { userId: string };

const by = (first: string) => (first ? `, ${first}` : "");

const ADD_EXTENSION: ((first: string) => Omit<BroadcastCopy, "url">)[] = [
  (f) => ({
    title: `Add the CDC Board extension${by(f)}`,
    body: "It keeps your applied companies, forms and test rooms in sync with ERP, and keeps the board fresh for every student. One minute on your laptop.",
  }),
  (f) => ({
    title: `The board can't see your applications yet${by(f)}`,
    body: "Without the extension, CDC Board doesn't know which companies you applied to, so it can't remind you of their forms and tests. Add it in Chrome on your laptop.",
  }),
  (f) => ({
    title: `Help rooms reach everyone sooner${by(f)}`,
    body: "Every student running the extension brings room lists and notices to the whole batch faster. Add it in Chrome and sign in to ERP once.",
  }),
  (f) => ({
    title: `ERP's job list, sorted for you${by(f)}`,
    body: "The extension puts open jobs you haven't applied to first, closing soonest at the top, right inside ERP. Add it in Chrome on your laptop.",
  }),
];

const WAKE_EXTENSION: ((first: string) => Omit<BroadcastCopy, "url">)[] = [
  (f) => ({
    title: `Your extension has been asleep${by(f)}`,
    body: "Open ERP once on your laptop, so your applied companies and the forms you still owe stay up to date.",
  }),
  (f) => ({
    title: `Open ERP once today${by(f)}`,
    body: "Your CDC Board extension hasn't synced in a few days. Sign in to ERP on your laptop and it catches up on its own.",
  }),
];

/** The broadcast window `now` falls in, as "YYYY-MM-DD:morning|evening" (IST), or null between windows. */
export function slotAt(now: Date): string | null {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const slot = SLOTS.find((s) => minute >= s.startMin && minute < s.startMin + WINDOW_MIN);
  return slot ? `${ist.toISOString().slice(0, 10)}:${slot.name}` : null;
}

/** Which push a student gets this window: unseen news first, then their missing setup step; null when nothing's left. */
export function pickBroadcast(student: StudentState, rotation: number): BroadcastCopy | null {
  const news = ANNOUNCEMENTS.find(
    (a) => !student.seen.has(a.id) && (a.audience === "all" || student.extension !== "none"),
  );
  if (news) return { title: news.title, body: news.body, url: news.url, announcementId: news.id };
  if (student.extension === "active") return null;
  const copies = student.extension === "none" ? ADD_EXTENSION : WAKE_EXTENSION;
  return { ...copies[rotation % copies.length](student.first), url: "/extension" };
}

const onceKey = (id: string, userId: string) => `${CLAIM}once:${id}:${userId}`;

/** Turns a window key into a counter that changes every window, so repeated reminders take turns. */
function rotationOf(slot: string): number {
  const [day, name] = slot.split(":");
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS) * 2 + (name === "evening" ? 1 : 0);
}

/** Every student with app alerts and what they'd get in this window. */
export async function planBroadcasts(db: Db, now: Date, slot: string): Promise<Broadcast[]> {
  const subs = await db.selectDistinct({ userId: pushSubscriptions.userId }).from(pushSubscriptions).where(eq(pushSubscriptions.kind, "web"));
  const ids = subs.map((s) => s.userId);
  if (!ids.length) return [];
  const [people, keys, states, seen] = await Promise.all([
    db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids)),
    db.select({ userId: apikey.referenceId }).from(apikey).where(and(inArray(apikey.referenceId, ids), eq(apikey.enabled, true))),
    db.select({ userId: contributorState.userId, at: contributorState.lastCheckinAt }).from(contributorState).where(inArray(contributorState.userId, ids)),
    db.select({ key: deadlineAlertsSent.jobKey }).from(deadlineAlertsSent).where(like(deadlineAlertsSent.jobKey, `${CLAIM}once:%`)),
  ]);
  const withExtension = new Set(keys.map((k) => k.userId));
  const lastCheckin = new Map(states.map((s) => [s.userId, s.at]));
  const seenKeys = new Set(seen.map((s) => s.key));
  const rotation = rotationOf(slot);

  return people.flatMap((p) => {
    const at = lastCheckin.get(p.id);
    const extension = !withExtension.has(p.id)
      ? "none"
      : !at || now.getTime() - at.getTime() > EXTENSION_IDLE_MS
        ? "idle"
        : "active";
    const seenIds = new Set(ANNOUNCEMENTS.filter((a) => seenKeys.has(onceKey(a.id, p.id))).map((a) => a.id));
    const pick = pickBroadcast({ first: firstName(p.name), extension, seen: seenIds }, rotation);
    return pick ? [{ userId: p.id, ...pick }] : [];
  });
}

/**
 * Sends this window's broadcasts once: the first caller inside a window claims it, records each announcement as
 * seen, and pushes to every app subscription of each student. Null when outside a window or already sent.
 */
export async function sendBroadcasts(db: Db, now: Date): Promise<{ students: number; sent: number } | null> {
  const slot = slotAt(now);
  if (!slot) return null;
  const [won] = await db
    .insert(deadlineAlertsSent)
    .values({ jobKey: `${CLAIM}slot:${slot}`, thresholdHours: 0, sentAt: now })
    .onConflictDoNothing()
    .returning({ key: deadlineAlertsSent.jobKey });
  if (!won) return null;

  const plan = await planBroadcasts(db, now, slot);
  if (!plan.length) return { students: 0, sent: 0 };
  const seen = plan.flatMap((b) => (b.announcementId ? [onceKey(b.announcementId, b.userId)] : []));
  if (seen.length) {
    await db
      .insert(deadlineAlertsSent)
      .values(seen.map((jobKey) => ({ jobKey, thresholdHours: 0, sentAt: now })))
      .onConflictDoNothing();
  }
  const byUser = new Map(plan.map((b) => [b.userId, b]));
  const subs = await db
    .select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(and(inArray(pushSubscriptions.userId, [...byUser.keys()]), eq(pushSubscriptions.kind, "web")));
  const messages: PushMessage[] = subs.flatMap((s) => {
    const b = byUser.get(s.userId);
    return b ? [{ subId: s.id, title: b.title, body: b.body, url: b.url, urgent: true }] : [];
  });
  const { sent } = await sendPushes(db, messages);
  return { students: byUser.size, sent };
}

/** Drops window claims older than a week (announcement claims stay, so news never repeats). */
export async function pruneBroadcastSlots(db: Db, now: Date): Promise<void> {
  await db
    .delete(deadlineAlertsSent)
    .where(and(like(deadlineAlertsSent.jobKey, `${CLAIM}slot:%`), lt(deadlineAlertsSent.sentAt, new Date(now.getTime() - SLOT_RETENTION_DAYS * DAY_MS))));
}
