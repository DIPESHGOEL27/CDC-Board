import { createHash } from "node:crypto";
import { and, desc, eq, gt, inArray, like, lt, ne, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { deadlineAlertsSent, notices, pushSubscriptions, roomLists, studentRolls, testRooms, user } from "@/lib/db/schema";
import type { PushMessage } from "@/lib/alerts/fanout";
import { sendPushes } from "@/lib/alerts/push";
import { describeRoomNotice, isTestOver, listKindOf, mayCarryRooms, ROOM_LIST_SQL, ROOMS_SQL, roomAlertText, type ListKind } from "./notice";
import type { RoomRow } from "./parse";

const HOUR_MS = 60 * 60 * 1000;
/** Room lists are about a test within a day or so: notices this old are fetched, lists this old are deleted. */
export const ROOM_WINDOW_MS = 48 * HOUR_MS;
/** A list that turns up later than this after its notice is shown on the board but not pushed. */
const ALERT_WINDOW_MS = 12 * HOUR_MS;
/** Offered per check-in; the extension fetches 3, passing over ones that failed for it recently. */
const MAX_WANTED = 10;
const CANDIDATES = 40;
const REVISION_REACH_MS = 24 * HOUR_MS;
const SEND_CONCURRENCY = 8;
const INSERT_CHUNK = 500;
const CONFIRMED_BY = 2;
/** deadline_alerts_sent keys of room pushes: "room:<notice key>:<user id>:<room>" (an account, not a roll number). */
const ROOM_CLAIM = "room:";

type ListRow = typeof roomLists.$inferSelect;

/** The list in use for a notice: the one most students uploaded; then one with rows; then the first. */
export function leaderOf<T extends Pick<ListRow, "contributorIds" | "rowCount" | "firstSeenAt">>(lists: T[]): T | null {
  const rank = (l: T) => [l.contributorIds.length, l.rowCount > 0 ? 1 : 0, -l.firstSeenAt.getTime()];
  return lists.reduce<T | null>((best, l) => {
    if (!best) return l;
    const [a, b] = [rank(l), rank(best)];
    const i = a.findIndex((v, k) => v !== b[k]);
    return i !== -1 && a[i] > b[i] ? l : best;
  }, null);
}

function groupByNotice(lists: ListRow[]): Map<string, ListRow[]> {
  const map = new Map<string, ListRow[]>();
  for (const l of lists) map.set(l.noticeKey, [...(map.get(l.noticeKey) ?? []), l]);
  return map;
}

const recentRoomNotices = (now: Date) =>
  and(
    eq(notices.hasAttachments, true),
    ne(notices.year, ""),
    gt(notices.noticeAt, new Date(now.getTime() - ROOM_WINDOW_MS)),
    sql`${notices.content} ~* ${ROOMS_SQL}`,
  );

/**
 * Room lists this student's extension should fetch from ERP: recent room-allocation notices with an attachment that
 * they haven't sent yet and that two students haven't already agreed on. Newest first; a notice ERP re-dated (two
 * rows, one attachment) counts once, under its newest row, which is where uploads are stored.
 */
export async function roomNoticesWanted(db: Db, userId: string, now: Date): Promise<{ year: string; id: string }[]> {
  const seen = new Set<string>();
  const candidates = (
    await db
      .select({ noticeKey: notices.noticeKey, year: notices.year, id: notices.noticeId, content: notices.content, noticeAt: notices.noticeAt })
      .from(notices)
      .where(recentRoomNotices(now))
      // Room lists first, then test shortlists (which may carry rooms); newest first within each.
      .orderBy(sql`(${notices.content} ~* ${ROOM_LIST_SQL}) desc`, desc(notices.noticeAt))
      .limit(CANDIDATES)
  ).filter((n) => {
    const attachment = `${n.year}/${n.id}`;
    if (seen.has(attachment) || !mayCarryRooms(n.content) || isTestOver(n, now)) return false;
    seen.add(attachment);
    return true;
  });
  if (!candidates.length) return [];

  const lists = groupByNotice(
    await db.select().from(roomLists).where(inArray(roomLists.noticeKey, candidates.map((n) => n.noticeKey))),
  );
  return candidates
    .filter((n) => {
      const mine = lists.get(n.noticeKey) ?? [];
      if (mine.some((l) => l.contributorIds.includes(userId))) return false;
      return (leaderOf(mine)?.contributorIds.length ?? 0) < CONFIRMED_BY;
    })
    .slice(0, MAX_WANTED)
    .map(({ year, id }) => ({ year, id }));
}

/** The notice an upload claims to be the attachment of, if it is a recent room-allocation notice with one. */
export async function findRoomNotice(db: Db, year: string, id: string, now: Date) {
  const [n] = await db
    .select({ noticeKey: notices.noticeKey, content: notices.content, noticeAt: notices.noticeAt })
    .from(notices)
    .where(and(eq(notices.year, year), eq(notices.noticeId, id), recentRoomNotices(now)))
    .orderBy(desc(notices.noticeAt))
    .limit(1);
  // A list for a test that's over isn't stored: it would only be deleted again.
  return n && mayCarryRooms(n.content) && !isTestOver(n, now) ? { noticeKey: n.noticeKey } : null;
}

/** Whether this student already sent this notice's list (one upload each: checked before reading another). */
export async function hasSentRoomList(db: Db, noticeKey: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ noticeKey: roomLists.noticeKey })
    .from(roomLists)
    .where(and(eq(roomLists.noticeKey, noticeKey), sql`${userId} = any(${roomLists.contributorIds})`))
    .limit(1);
  return Boolean(row);
}

/** Same rows in any order → same fingerprint, so two students' copies of one list match. */
export function fingerprintOf(rows: RoomRow[]): string {
  const lines = rows.map((r) => `${r.roll}\t${r.room}`).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export type StoreResult = { status: "new" | "confirmed" | "already_sent"; leaderChanged: boolean };

/** Saves a student's upload of a notice's room list (one per student per notice) and says if the list in use changed. */
export async function storeRoomList(
  db: Db,
  args: { userId: string; noticeKey: string; fileSha256: string; rows: RoomRow[]; now: Date },
): Promise<StoreResult> {
  const fingerprint = fingerprintOf(args.rows);
  return db.transaction(async (tx) => {
    // One upload of a notice's list at a time: two students sending the same new list both count, neither fails.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${args.noticeKey}))`);
    const existing = await tx.select().from(roomLists).where(eq(roomLists.noticeKey, args.noticeKey));
    if (existing.some((l) => l.contributorIds.includes(args.userId))) return { status: "already_sent", leaderChanged: false };

    const before = leaderOf(existing)?.fingerprint;
    const same = existing.find((l) => l.fingerprint === fingerprint);
    let after: ListRow[];
    if (same) {
      await tx
        .update(roomLists)
        .set({ contributorIds: sql`array_append(${roomLists.contributorIds}, ${args.userId})`, updatedAt: args.now })
        .where(and(eq(roomLists.noticeKey, args.noticeKey), eq(roomLists.fingerprint, fingerprint)));
      after = existing.map((l) => (l === same ? { ...l, contributorIds: [...l.contributorIds, args.userId] } : l));
    } else {
      const list = {
        noticeKey: args.noticeKey,
        fingerprint,
        fileSha256: args.fileSha256,
        rowCount: args.rows.length,
        contributorIds: [args.userId],
        firstSeenAt: args.now,
        updatedAt: args.now,
      };
      await tx.insert(roomLists).values(list);
      for (let i = 0; i < args.rows.length; i += INSERT_CHUNK) {
        await tx
          .insert(testRooms)
          .values(args.rows.slice(i, i + INSERT_CHUNK).map((r) => ({ noticeKey: args.noticeKey, fingerprint, rollNo: r.roll, room: r.room })));
      }
      after = [...existing, list];
    }
    return { status: same ? "confirmed" : "new", leaderChanged: leaderOf(after)?.fingerprint !== before };
  });
}

/**
 * Pushes for a notice's list in use: each student whose typed roll number is on it gets their room on their CDC Board
 * app, once per room (a list that changes their room pushes again). Claims the sends; the caller delivers them.
 */
export async function planRoomAlerts(db: Db, noticeKey: string, now: Date): Promise<PushMessage[]> {
  const [notice] = await db
    .select({ company: notices.company, content: notices.content, noticeAt: notices.noticeAt })
    .from(notices)
    .where(eq(notices.noticeKey, noticeKey));
  if (!notice?.noticeAt || now.getTime() - notice.noticeAt.getTime() > ALERT_WINDOW_MS) return [];
  // A room is no use once the test is over: not from a late list, a roll number saved late, or alerts turned on late.
  if (isTestOver(notice, now)) return [];
  const leader = leaderOf(await db.select().from(roomLists).where(eq(roomLists.noticeKey, noticeKey)));
  if (!leader?.rowCount) return [];

  const matches = await db
    .select({ userId: studentRolls.userId, roll: testRooms.rollNo, room: testRooms.room, name: user.name })
    .from(testRooms)
    .innerJoin(studentRolls, eq(studentRolls.rollNo, testRooms.rollNo))
    .leftJoin(user, eq(user.id, studentRolls.userId))
    .where(and(eq(testRooms.noticeKey, noticeKey), eq(testRooms.fingerprint, leader.fingerprint)));
  if (!matches.length) return [];

  // Only students with app alerts on are marked as sent: one who turns them on later still gets their room (the
  // subscribe route sends it), instead of the room showing in the app with no alert ever.
  const subs = await db
    .select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(and(inArray(pushSubscriptions.userId, [...new Set(matches.map((m) => m.userId))]), eq(pushSubscriptions.kind, "web")))
    .orderBy(pushSubscriptions.id);
  const alertable = new Set(subs.map((s) => s.userId));
  const reachable = matches.filter((m) => alertable.has(m.userId));
  if (!reachable.length) return [];

  const claimKey = (m: { userId: string; room: string }) => `${ROOM_CLAIM}${noticeKey}:${m.userId}:${m.room}`;
  const claimed = new Set(
    (
      await db
        .insert(deadlineAlertsSent)
        .values(reachable.map((m) => ({ jobKey: claimKey(m), thresholdHours: 0, sentAt: now })))
        .onConflictDoNothing()
        .returning({ key: deadlineAlertsSent.jobKey })
    ).map((r) => r.key),
  );
  const matchOf = new Map(reachable.filter((m) => claimed.has(claimKey(m))).map((m) => [m.userId, m]));
  return subs.flatMap((s) => {
    const m = matchOf.get(s.userId);
    return m ? [{ subId: s.id, ...roomAlertText(notice, m.room, m.name ?? ""), url: "/schedule#rooms", urgent: true }] : [];
  });
}

/** Plans and sends a notice's room pushes, several at a time: they're urgent and one per device. */
export async function deliverRoomAlerts(db: Db, noticeKey: string, now: Date): Promise<void> {
  const messages = await planRoomAlerts(db, noticeKey, now);
  const size = Math.ceil(messages.length / SEND_CONCURRENCY);
  if (!size) return;
  await Promise.all(Array.from({ length: SEND_CONCURRENCY }, (_, i) => sendPushes(db, messages.slice(i * size, (i + 1) * size))));
}

/** Notices (in the alert window) whose list in use names this roll number: for a student who just saved it. */
/** The same for a student by account (when they turn app alerts on): none without a saved roll number. */
export async function roomNoticesForUser(db: Db, userId: string, now: Date): Promise<string[]> {
  const [mine] = await db.select({ roll: studentRolls.rollNo }).from(studentRolls).where(eq(studentRolls.userId, userId));
  return mine ? roomNoticesFor(db, mine.roll, now) : [];
}

export async function roomNoticesFor(db: Db, roll: string, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - ALERT_WINDOW_MS);
  const rows = await db
    .select({ noticeKey: testRooms.noticeKey, fingerprint: testRooms.fingerprint })
    .from(testRooms)
    .innerJoin(notices, eq(notices.noticeKey, testRooms.noticeKey))
    .where(and(eq(testRooms.rollNo, roll), gt(notices.noticeAt, since)));
  if (!rows.length) return [];
  const lists = groupByNotice(await db.select().from(roomLists).where(inArray(roomLists.noticeKey, rows.map((r) => r.noticeKey))));
  return rows.filter((r) => leaderOf(lists.get(r.noticeKey) ?? [])?.fingerprint === r.fingerprint).map((r) => r.noticeKey);
}

/** room "" when the list names no rooms: the student is on a test shortlist. */
export type MyRoom = {
  noticeKey: string;
  what: string;
  where: string;
  room: string;
  confirmed: boolean;
  postedAt: string | null;
  list: ListKind;
};
/** A room list or shortlist in use that doesn't have the student's roll number; listed: how many students it does have. */
export type MissingList = { noticeKey: string; what: string; where: string; listed: number; postedAt: string | null; list: ListKind };

/**
 * The student's roll number, their rooms in the room lists in use (newest notice first), and the lists in use that
 * don't name them. A list that came out empty (a PDF that wasn't a room list) is never one they're missing from.
 */
export async function roomsForUser(
  db: Db,
  userId: string,
  now: Date,
): Promise<{ roll: string | null; rooms: MyRoom[]; missing: MissingList[] }> {
  const [mine] = await db.select({ roll: studentRolls.rollNo }).from(studentRolls).where(eq(studentRolls.userId, userId));
  if (!mine) return { roll: null, rooms: [], missing: [] };

  const lists = await db.select().from(roomLists).where(gt(roomLists.firstSeenAt, new Date(now.getTime() - ROOM_WINDOW_MS)));
  const leaders = new Map([...groupByNotice(lists)].map(([key, l]) => [key, leaderOf(l)]));
  const keys = [...leaders.keys()];
  if (!keys.length) return { roll: mine.roll, rooms: [], missing: [] };
  const [rows, info] = await Promise.all([
    db.select().from(testRooms).where(and(eq(testRooms.rollNo, mine.roll), inArray(testRooms.noticeKey, keys))),
    db
      .select({ noticeKey: notices.noticeKey, company: notices.company, content: notices.content, noticeAt: notices.noticeAt })
      .from(notices)
      .where(inArray(notices.noticeKey, keys)),
  ]);
  const byKey = new Map(info.map((n) => [n.noticeKey, n]));
  // Once the test is over its room no longer shows (cleanupRooms deletes the list soon after).
  for (const n of info) if (isTestOver(n, now)) leaders.delete(n.noticeKey);
  // A "revised" list replaces the earlier lists for the same test (posted within a day before it).
  for (const later of info) {
    if (!later.noticeAt || !/\brevised\b/i.test(later.content)) continue;
    const what = describeRoomNotice(later).what;
    for (const earlier of info) {
      const gap = earlier.noticeAt ? later.noticeAt.getTime() - earlier.noticeAt.getTime() : -1;
      if (gap > 0 && gap <= REVISION_REACH_MS && describeRoomNotice(earlier).what === what) leaders.delete(earlier.noticeKey);
    }
  }
  const rooms: MyRoom[] = rows.flatMap((r) => {
    const leader = leaders.get(r.noticeKey);
    const n = byKey.get(r.noticeKey);
    if (!leader || !n || leader.fingerprint !== r.fingerprint) return [];
    return [
      {
        noticeKey: r.noticeKey,
        ...describeRoomNotice(n),
        room: r.room,
        confirmed: leader.contributorIds.length >= CONFIRMED_BY,
        postedAt: n.noticeAt?.toISOString() ?? null,
        list: listKindOf(n.content),
      },
    ];
  });
  const found = new Set(rooms.map((r) => r.noticeKey));
  const missing: MissingList[] = [...leaders].flatMap(([key, leader]) => {
    const n = byKey.get(key);
    if (!leader?.rowCount || !n || found.has(key)) return [];
    return [
      {
        noticeKey: key,
        ...describeRoomNotice(n),
        listed: leader.rowCount,
        postedAt: n.noticeAt?.toISOString() ?? null,
        list: listKindOf(n.content),
      },
    ];
  });
  const newest = (a: { postedAt: string | null }, b: { postedAt: string | null }) => (b.postedAt ?? "").localeCompare(a.postedAt ?? "");
  return { roll: mine.roll, rooms: rooms.sort(newest), missing: missing.sort(newest) };
}

/**
 * Room lists are only useful around their test: delete them (their rows go with them) once the test is over, and
 * anything left after two days, with their push records.
 */
export async function cleanupRooms(db: Db, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - ROOM_WINDOW_MS);
  const kept = await db
    .selectDistinct({ noticeKey: roomLists.noticeKey, content: notices.content, noticeAt: notices.noticeAt })
    .from(roomLists)
    .innerJoin(notices, eq(notices.noticeKey, roomLists.noticeKey));
  const over = kept.filter((n) => isTestOver(n, now)).map((n) => n.noticeKey);
  if (over.length) await db.delete(roomLists).where(inArray(roomLists.noticeKey, over));
  await db.delete(roomLists).where(lt(roomLists.firstSeenAt, cutoff));
  await db.delete(deadlineAlertsSent).where(and(like(deadlineAlertsSent.jobKey, `${ROOM_CLAIM}%`), lt(deadlineAlertsSent.sentAt, cutoff)));
}
