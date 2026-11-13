import { and, eq, inArray, like } from "drizzle-orm";
import type { PushMessage } from "@/lib/alerts/fanout";
import { sendPushes } from "@/lib/alerts/push";
import type { Db } from "@/lib/db/client";
import { apikey, contributorState, deadlineAlertsSent, pushSubscriptions, session, studentRolls, user } from "@/lib/db/schema";
import { firstName } from "@/lib/rooms/notice";

// Setup nudges an admin sends to students who have app alerts on but are missing a step. One per student (the most
// useful step first), each kind once ever. Students without alerts can't be pushed: the alerts bar asks them.

export type NudgeKind = "phone" | "roll" | "extension_idle" | "extension";
export type Nudge = { userId: string; kind: NudgeKind; title: string; body: string; url: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const EXTENSION_IDLE_MS = 3 * DAY_MS;
const PHONE_UA = /android|iphone|ipad|mobile/i;
const CLAIM = "nudge:";

const COPY: Record<NudgeKind, (first: string) => Omit<Nudge, "userId" | "kind">> = {
  phone: (first) => ({
    title: `Get these alerts on your phone${first && `, ${first}`}`,
    body: "Your test room and CV deadlines, on the way to the test. Open cdc-board.vercel.app on your phone and tap Turn on alerts.",
    url: "/setup",
  }),
  roll: (first) => ({
    title: `Add your roll number${first && `, ${first}`}`,
    body: "Get your test room the minute CDC posts the list. No more hunting through PDFs.",
    url: "/alerts",
  }),
  extension_idle: (first) => ({
    title: `Your extension has been asleep${first && `, ${first}`}`,
    body: "Open ERP once on your laptop, so your applied companies and the forms you still owe stay up to date.",
    url: "/extension",
  }),
  extension: (first) => ({
    title: `Alerts for the companies you applied to${first && `, ${first}`}`,
    body: "Connect the CDC Board extension on your laptop: reminders for forms you haven't filled, and tests at your companies. One minute.",
    url: "/extension",
  }),
};
const ORDER: NudgeKind[] = ["phone", "roll", "extension_idle", "extension"];

const claimKey = (n: { kind: NudgeKind; userId: string }) => `${CLAIM}${n.kind}:${n.userId}`;

/** Who gets which nudge now: students with app alerts, their first missing step not already sent. */
export async function planNudges(db: Db, now: Date): Promise<Nudge[]> {
  const subs = await db.selectDistinct({ userId: pushSubscriptions.userId }).from(pushSubscriptions).where(eq(pushSubscriptions.kind, "web"));
  const ids = subs.map((s) => s.userId);
  if (!ids.length) return [];
  const [people, agents, rolls, keys, states, sent] = await Promise.all([
    db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids)),
    db.select({ userId: session.userId, ua: session.userAgent }).from(session).where(inArray(session.userId, ids)),
    db.select({ userId: studentRolls.userId }).from(studentRolls).where(inArray(studentRolls.userId, ids)),
    db.select({ userId: apikey.referenceId }).from(apikey).where(and(inArray(apikey.referenceId, ids), eq(apikey.enabled, true))),
    db.select({ userId: contributorState.userId, at: contributorState.lastCheckinAt }).from(contributorState).where(inArray(contributorState.userId, ids)),
    db.select({ key: deadlineAlertsSent.jobKey }).from(deadlineAlertsSent).where(like(deadlineAlertsSent.jobKey, `${CLAIM}%`)),
  ]);
  const onPhone = new Set(agents.filter((a) => PHONE_UA.test(a.ua ?? "")).map((a) => a.userId));
  const withRoll = new Set(rolls.map((r) => r.userId));
  const withExtension = new Set(keys.map((k) => k.userId));
  const lastCheckin = new Map(states.map((s) => [s.userId, s.at]));
  const done = new Set(sent.map((s) => s.key));

  return people.flatMap((p) => {
    const at = lastCheckin.get(p.id);
    const missing: Record<NudgeKind, boolean> = {
      phone: !onPhone.has(p.id),
      roll: !withRoll.has(p.id),
      extension_idle: withExtension.has(p.id) && (!at || now.getTime() - at.getTime() > EXTENSION_IDLE_MS),
      extension: !withExtension.has(p.id),
    };
    const kind = ORDER.find((k) => missing[k] && !done.has(claimKey({ kind: k, userId: p.id })));
    return kind ? [{ userId: p.id, kind, ...COPY[kind](firstName(p.name)) }] : [];
  });
}

/** Sends the planned nudges to every app subscription of each student, and records them so none repeats. */
export async function sendNudges(db: Db, now: Date): Promise<{ students: number; sent: number }> {
  const plan = await planNudges(db, now);
  if (!plan.length) return { students: 0, sent: 0 };
  const claimed = new Set(
    (
      await db
        .insert(deadlineAlertsSent)
        .values(plan.map((n) => ({ jobKey: claimKey(n), thresholdHours: 0, sentAt: now })))
        .onConflictDoNothing()
        .returning({ key: deadlineAlertsSent.jobKey })
    ).map((r) => r.key),
  );
  const byUser = new Map(plan.filter((n) => claimed.has(claimKey(n))).map((n) => [n.userId, n]));
  const subs = await db
    .select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(and(inArray(pushSubscriptions.userId, [...byUser.keys()]), eq(pushSubscriptions.kind, "web")));
  const messages: PushMessage[] = subs.flatMap((s) => {
    const n = byUser.get(s.userId);
    return n ? [{ subId: s.id, title: n.title, body: n.body, url: n.url }] : [];
  });
  const { sent } = await sendPushes(db, messages);
  return { students: byUser.size, sent };
}
