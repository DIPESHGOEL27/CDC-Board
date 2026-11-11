import { max, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { contributorState, pushSubscriptions, session, user } from "@/lib/db/schema";
import { isOnline } from "@/lib/sync/steering";

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  joinedAt: Date;
  /** Their latest sign-in session activity or extension check-in, whichever is later. */
  lastSeenAt: Date | null;
  /** Their extension is checking in on the board's schedule right now. */
  extensionOnline: boolean;
  hasExtension: boolean;
  /** Push alerts on in the app (a web subscription). */
  hasAlerts: boolean;
};

const later = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));

/** Everyone signed up, most recently active first, for the admin page. */
export async function listUsers(db: Db, now: Date): Promise<AdminUser[]> {
  const [people, sessions, extensions, subscriptions] = await Promise.all([
    db.select({ id: user.id, email: user.email, name: user.name, joinedAt: user.createdAt }).from(user),
    db.select({ userId: session.userId, at: max(session.updatedAt) }).from(session).groupBy(session.userId),
    db
      .select({ userId: contributorState.userId, lastCheckinAt: contributorState.lastCheckinAt, nextCheckinAt: contributorState.nextCheckinAt })
      .from(contributorState),
    db
      .select({ userId: pushSubscriptions.userId, web: sql<number>`count(*) filter (where ${pushSubscriptions.kind} = 'web')`.mapWith(Number) })
      .from(pushSubscriptions)
      .groupBy(pushSubscriptions.userId),
  ]);
  const sessionAt = new Map(sessions.map((s) => [s.userId, s.at]));
  const extension = new Map(extensions.map((e) => [e.userId, e]));
  const alerts = new Map(subscriptions.map((s) => [s.userId, s.web > 0]));

  return people
    .map((p) => {
      const ext = extension.get(p.id);
      return {
        ...p,
        lastSeenAt: later(sessionAt.get(p.id) ?? null, ext?.lastCheckinAt ?? null),
        extensionOnline: isOnline(ext?.nextCheckinAt ?? null, now),
        hasExtension: Boolean(ext),
        hasAlerts: alerts.get(p.id) ?? false,
      };
    })
    .sort((a, b) => (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0));
}
