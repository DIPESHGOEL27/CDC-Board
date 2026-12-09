import { createHash } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, like, lt, ne, or, sql } from "drizzle-orm";
import { SHARED, sharedRead } from "@/lib/cache/shared";
import type { Db } from "@/lib/db/client";
import { deadlineAlertsSent, intradaySchedules, notices, pushSubscriptions, roomLists, shortlistEntries, studentRolls, testRooms, user } from "@/lib/db/schema";
import type { PushMessage } from "@/lib/alerts/fanout";
import { sendPushes } from "@/lib/alerts/push";
import { sameCompany, sameCompanyName } from "@/lib/schedule/match";
import {
  describeRoomNotice,
  INTERVIEW_SHORTLIST_SQL,
  INTRADAY_SQL,
  intradayAlertText,
  isInterviewShortlistNotice,
  isIntradayNotice,
  isTestOver,
  listKindOf,
  mayCarryRooms,
  ROOM_LIST_SQL,
  ROOMS_SQL,
  roomAlertText,
  shortlistAlertText,
  type ListKind,
} from "./notice";
import { inlineShortlistFromNotice, stripRoomUrl, type IntradayRow, type RoomRow, type ShortlistEntry } from "./parse";

const cleanIntradayRow = (r: IntradayRow): IntradayRow => ({
  mode: r.mode,
  company: r.company,
  profile: r.profile,
  reportingRoom: stripRoomUrl(r.reportingRoom),
  allottedRooms: stripRoomUrl(r.allottedRooms),
});

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Room lists are about a test within a day or so: notices this old are fetched, lists this old are deleted. */
export const ROOM_WINDOW_MS = 48 * HOUR_MS;
/** Interview shortlists and Intraday sheets are fetched for a week and displayed for three weeks. */
const INTERVIEW_FETCH_WINDOW_MS = 7 * DAY_MS;
export const INTERVIEW_WINDOW_MS = 21 * DAY_MS;
/** A room list that turns up later than this after its notice is shown on the board but not pushed. */
const ALERT_WINDOW_MS = 12 * HOUR_MS;
const SHORTLIST_ALERT_WINDOW_MS = 7 * DAY_MS;
/** Offered per check-in; the extension fetches 3, passing over ones that failed for it recently. */
const MAX_WANTED = 10;
const CANDIDATES = 40;
const REVISION_REACH_MS = 24 * HOUR_MS;
const SEND_CONCURRENCY = 8;
const INSERT_CHUNK = 500;
const CONFIRMED_BY = 2;
/** deadline_alerts_sent keys of room, shortlist, and Intraday pushes (by account, not roll number). */
const ROOM_CLAIM = "room:";
const SHORTLIST_CLAIM = "shortlist:";
const INTRADAY_CLAIM = "intraday:";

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

const isLongWindowSql = sql`(${notices.content} ~* ${INTERVIEW_SHORTLIST_SQL} OR ${notices.content} ~* ${INTRADAY_SQL} OR ${notices.company} ~* ${INTRADAY_SQL})`;

const recentRoomNotices = (now: Date) =>
  and(
    eq(notices.hasAttachments, true),
    ne(notices.year, ""),
    or(sql`${notices.content} ~* ${ROOMS_SQL}`, sql`${notices.company} ~* ${INTRADAY_SQL}`),
    or(
      gt(notices.noticeAt, new Date(now.getTime() - ROOM_WINDOW_MS)),
      and(gt(notices.noticeAt, new Date(now.getTime() - INTERVIEW_FETCH_WINDOW_MS)), isLongWindowSql),
    ),
  );

/**
 * Room lists, shortlists, and Intraday sheets this student's extension should fetch from ERP:
 * room lists first, then test shortlists, then interview shortlists and Intraday sheets; newest first within each.
 */
export async function roomNoticesWanted(db: Db, userId: string, now: Date): Promise<{ year: string; id: string }[]> {
  const seen = new Set<string>();
  const candidates = (
    await db
      .select({
        noticeKey: notices.noticeKey,
        year: notices.year,
        id: notices.noticeId,
        company: notices.company,
        content: notices.content,
        noticeAt: notices.noticeAt,
      })
      .from(notices)
      .where(recentRoomNotices(now))
      // Room lists first, then non-interview shortlists, then interview shortlists / Intraday; newest first within each.
      .orderBy(sql`(${notices.content} ~* ${ROOM_LIST_SQL}) desc`, sql`(${isLongWindowSql}) asc`, desc(notices.noticeAt))
      .limit(CANDIDATES)
  ).filter((n) => {
    const attachment = `${n.year}/${n.id}`;
    if (seen.has(attachment) || !mayCarryRooms(n.content, n.company) || isTestOver(n, now)) return false;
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

/** The notice an upload claims to be the attachment of, if it is a recent room or shortlist notice with one. */
export async function findRoomNotice(db: Db, year: string, id: string, now: Date) {
  const [n] = await db
    .select({ noticeKey: notices.noticeKey, company: notices.company, content: notices.content, noticeAt: notices.noticeAt })
    .from(notices)
    .where(and(eq(notices.year, year), eq(notices.noticeId, id), recentRoomNotices(now)))
    .orderBy(desc(notices.noticeAt))
    .limit(1);
  // A list for a test that's over isn't stored: it would only be deleted again.
  return n && mayCarryRooms(n.content, n.company) && !isTestOver(n, now)
    ? { noticeKey: n.noticeKey, company: n.company, content: n.content }
    : null;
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

/** Same entries in any order → same fingerprint for multi-company shortlist consensus. */
export function fingerprintOfEntries(entries: ShortlistEntry[]): string {
  const lines = entries.map((e) => `${e.company}\t${e.role}\t${e.roll}`).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

/** Same rows in order → same fingerprint for day-wise Intraday consensus. */
export function fingerprintOfIntraday(entries: IntradayRow[]): string {
  const lines = entries.map((e, i) => `${i}\t${e.mode}\t${e.company}\t${e.profile}\t${e.reportingRoom}\t${e.allottedRooms}`);
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export type StoreResult = { status: "new" | "confirmed" | "already_sent"; leaderChanged: boolean };

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function upsertList(
  db: Db,
  args: { userId: string; noticeKey: string; fileSha256: string; fingerprint: string; rowCount: number; now: Date },
  insertRows: (tx: Tx) => Promise<void>,
): Promise<StoreResult> {
  return db.transaction(async (tx) => {
    // One upload of a notice's list at a time: two students sending the same new list both count, neither fails.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${args.noticeKey}))`);
    const existing = await tx.select().from(roomLists).where(eq(roomLists.noticeKey, args.noticeKey));
    if (existing.some((l) => l.contributorIds.includes(args.userId))) return { status: "already_sent", leaderChanged: false };

    const before = leaderOf(existing)?.fingerprint;
    const same = existing.find((l) => l.fingerprint === args.fingerprint);
    let after: ListRow[];
    if (same) {
      await tx
        .update(roomLists)
        .set({ contributorIds: sql`array_append(${roomLists.contributorIds}, ${args.userId})`, updatedAt: args.now })
        .where(and(eq(roomLists.noticeKey, args.noticeKey), eq(roomLists.fingerprint, args.fingerprint)));
      after = existing.map((l) => (l === same ? { ...l, contributorIds: [...l.contributorIds, args.userId] } : l));
    } else {
      const list = {
        noticeKey: args.noticeKey,
        fingerprint: args.fingerprint,
        fileSha256: args.fileSha256,
        rowCount: args.rowCount,
        contributorIds: [args.userId],
        firstSeenAt: args.now,
        updatedAt: args.now,
      };
      await tx.insert(roomLists).values(list);
      await insertRows(tx);
      after = [...existing, list];
    }
    return { status: same ? "confirmed" : "new", leaderChanged: leaderOf(after)?.fingerprint !== before };
  });
}

/** Saves a student's upload of a notice's room list (one per student per notice) and says if the list in use changed. */
export async function storeRoomList(
  db: Db,
  args: { userId: string; noticeKey: string; fileSha256: string; rows: RoomRow[]; now: Date },
): Promise<StoreResult> {
  const fingerprint = fingerprintOf(args.rows);
  return upsertList(db, { ...args, fingerprint, rowCount: args.rows.length }, async (tx) => {
    for (let i = 0; i < args.rows.length; i += INSERT_CHUNK) {
      await tx
        .insert(testRooms)
        .values(args.rows.slice(i, i + INSERT_CHUNK).map((r) => ({ noticeKey: args.noticeKey, fingerprint, rollNo: r.roll, room: r.room })));
    }
  });
}

/** Saves a student's upload of an interview shortlist (single- or multi-company). */
export async function storeShortlistEntries(
  db: Db,
  args: { userId: string; noticeKey: string; fileSha256: string; entries: ShortlistEntry[]; now: Date },
): Promise<StoreResult> {
  const fingerprint = fingerprintOfEntries(args.entries);
  return upsertList(db, { ...args, fingerprint, rowCount: args.entries.length }, async (tx) => {
    for (let i = 0; i < args.entries.length; i += INSERT_CHUNK) {
      await tx.insert(shortlistEntries).values(
        args.entries.slice(i, i + INSERT_CHUNK).map((e) => ({
          noticeKey: args.noticeKey,
          fingerprint,
          company: e.company,
          role: e.role,
          rollNo: e.roll,
        })),
      );
    }
  });
}

/** Saves a student's upload of a day-wise Intraday interview venue schedule. */
export async function storeIntradaySchedule(
  db: Db,
  args: { userId: string; noticeKey: string; fileSha256: string; entries: IntradayRow[]; now: Date },
): Promise<StoreResult> {
  const fingerprint = fingerprintOfIntraday(args.entries);
  return upsertList(db, { ...args, fingerprint, rowCount: args.entries.length }, async (tx) => {
    for (let i = 0; i < args.entries.length; i += INSERT_CHUNK) {
      await tx.insert(intradaySchedules).values(
        args.entries.slice(i, i + INSERT_CHUNK).map((e, k) => ({
          noticeKey: args.noticeKey,
          fingerprint,
          seq: i + k,
          mode: e.mode,
          company: e.company,
          profile: e.profile,
          reportingRoom: e.reportingRoom,
          allottedRooms: e.allottedRooms,
        })),
      );
    }
  });
}

async function planIntradayAlerts(db: Db, noticeKey: string, fingerprint: string, now: Date): Promise<PushMessage[]> {
  const rows = await db
    .select()
    .from(intradaySchedules)
    .where(and(eq(intradaySchedules.noticeKey, noticeKey), eq(intradaySchedules.fingerprint, fingerprint)))
    .orderBy(asc(intradaySchedules.seq));
  if (!rows.length) return [];

  // Alert only students whose roll number is shortlisted for one of the companies on this Intraday sheet.
  const activeLists = await db
    .select()
    .from(roomLists)
    .where(gt(roomLists.firstSeenAt, new Date(now.getTime() - INTERVIEW_WINDOW_MS)));
  const shortlistLeaders = new Map<string, string>();
  for (const [key, group] of groupByNotice(activeLists)) {
    const l = leaderOf(group);
    if (l?.rowCount) shortlistLeaders.set(key, l.fingerprint);
  }
  const rolledShortlists = shortlistLeaders.size
    ? await db
        .select({
          userId: studentRolls.userId,
          name: user.name,
          company: shortlistEntries.company,
          noticeKey: shortlistEntries.noticeKey,
          fingerprint: shortlistEntries.fingerprint,
        })
        .from(shortlistEntries)
        .innerJoin(studentRolls, eq(studentRolls.rollNo, shortlistEntries.rollNo))
        .leftJoin(user, eq(user.id, studentRolls.userId))
        .where(inArray(shortlistEntries.noticeKey, [...shortlistLeaders.keys()]))
    : [];
  const validMatches = rolledShortlists.filter((m) => shortlistLeaders.get(m.noticeKey) === m.fingerprint);
  if (!validMatches.length) return [];

  const subs = await db
    .select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(and(inArray(pushSubscriptions.userId, [...new Set(validMatches.map((m) => m.userId))]), eq(pushSubscriptions.kind, "web")))
    .orderBy(pushSubscriptions.id);
  const subsByUser = new Map<string, number[]>();
  for (const s of subs) subsByUser.set(s.userId, [...(subsByUser.get(s.userId) ?? []), s.id]);

  const toClaim: { key: string; userId: string; name: string; row: typeof rows[number] }[] = [];
  const seenUserRow = new Set<string>();
  for (const m of validMatches) {
    if (!subsByUser.has(m.userId)) continue;
    const row = rows.find((r) => sameCompanyName(r.company, m.company) || sameCompany(r.company, m.company) || sameCompany(m.company, r.company));
    if (!row) continue;
    const dedupe = `${m.userId}|${row.company}`;
    if (seenUserRow.has(dedupe)) continue;
    seenUserRow.add(dedupe);
    toClaim.push({ key: `${INTRADAY_CLAIM}${noticeKey}:${m.userId}:${row.company}`, userId: m.userId, name: m.name ?? "", row });
  }
  if (!toClaim.length) return [];

  const claimed = new Set(
    (
      await db
        .insert(deadlineAlertsSent)
        .values(toClaim.map((c) => ({ jobKey: c.key, thresholdHours: 0, sentAt: now })))
        .onConflictDoNothing()
        .returning({ key: deadlineAlertsSent.jobKey })
    ).map((r) => r.key),
  );
  return toClaim
    .filter((c) => claimed.has(c.key))
    .flatMap((c) =>
      (subsByUser.get(c.userId) ?? []).map((subId) => ({
        subId,
        ...intradayAlertText(cleanIntradayRow(c.row), c.name),
        url: "/my#shortlists",
        urgent: true,
      })),
    );
}

async function planInterviewShortlistAlerts(
  db: Db,
  noticeKey: string,
  fingerprint: string,
  now: Date,
): Promise<PushMessage[]> {
  const matches = await db
    .select({ userId: studentRolls.userId, company: shortlistEntries.company, role: shortlistEntries.role, name: user.name })
    .from(shortlistEntries)
    .innerJoin(studentRolls, eq(studentRolls.rollNo, shortlistEntries.rollNo))
    .leftJoin(user, eq(user.id, studentRolls.userId))
    .where(and(eq(shortlistEntries.noticeKey, noticeKey), eq(shortlistEntries.fingerprint, fingerprint)));
  if (!matches.length) return [];

  const subs = await db
    .select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(and(inArray(pushSubscriptions.userId, [...new Set(matches.map((m) => m.userId))]), eq(pushSubscriptions.kind, "web")))
    .orderBy(pushSubscriptions.id);
  const byUser = new Map<string, { name: string; items: { company: string; role: string }[] }>();
  for (const m of matches) {
    const cur = byUser.get(m.userId) ?? { name: m.name ?? "", items: [] };
    cur.items.push({ company: m.company, role: m.role });
    byUser.set(m.userId, cur);
  }
  const alertable = [...new Set(subs.map((s) => s.userId))].filter((uid) => byUser.has(uid));
  if (!alertable.length) return [];

  const claimKey = (uid: string) => `${SHORTLIST_CLAIM}${noticeKey}:${uid}:${fingerprint}`;
  const claimed = new Set(
    (
      await db
        .insert(deadlineAlertsSent)
        .values(alertable.map((uid) => ({ jobKey: claimKey(uid), thresholdHours: 0, sentAt: now })))
        .onConflictDoNothing()
        .returning({ key: deadlineAlertsSent.jobKey })
    ).map((r) => r.key),
  );
  return subs.flatMap((s) => {
    const hit = byUser.get(s.userId);
    if (!hit || !claimed.has(claimKey(s.userId))) return [];
    return [{ subId: s.id, ...shortlistAlertText(hit.items, hit.name), url: "/my#shortlists", urgent: true }];
  });
}

/**
 * Pushes for a notice's list in use: each student whose typed roll number is on it gets their room or interview
 * shortlist on their CDC Board app. Claims the sends; the caller delivers them.
 */
export async function planRoomAlerts(db: Db, noticeKey: string, now: Date): Promise<PushMessage[]> {
  const [notice] = await db
    .select({ company: notices.company, content: notices.content, noticeAt: notices.noticeAt })
    .from(notices)
    .where(eq(notices.noticeKey, noticeKey));
  const intraday = notice ? isIntradayNotice(notice.content, notice.company) : false;
  const interview = notice ? isInterviewShortlistNotice(notice.content, notice.company) : false;
  const maxAge = intraday || interview ? SHORTLIST_ALERT_WINDOW_MS : ALERT_WINDOW_MS;
  if (!notice?.noticeAt || now.getTime() - notice.noticeAt.getTime() > maxAge) return [];
  // A room is no use once the test is over: not from a late list, a roll number saved late, or alerts turned on late.
  if (isTestOver(notice, now)) return [];
  const leader = leaderOf(await db.select().from(roomLists).where(eq(roomLists.noticeKey, noticeKey)));
  if (!leader?.rowCount) return [];

  if (intraday) return planIntradayAlerts(db, noticeKey, leader.fingerprint, now);
  if (interview) return planInterviewShortlistAlerts(db, noticeKey, leader.fingerprint, now);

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
    return m ? [{ subId: s.id, ...roomAlertText(notice, m.room, m.name ?? ""), url: "/my#rooms", urgent: true }] : [];
  });
}

/** Plans and sends a notice's room pushes, several at a time: they're urgent and one per device. */
export async function deliverRoomAlerts(db: Db, noticeKey: string, now: Date): Promise<void> {
  const messages = await planRoomAlerts(db, noticeKey, now);
  const size = Math.ceil(messages.length / SEND_CONCURRENCY);
  if (!size) return;
  await Promise.all(Array.from({ length: SEND_CONCURRENCY }, (_, i) => sendPushes(db, messages.slice(i * size, (i + 1) * size))));
}

async function inlineShortlistNotices(db: Db, since: Date) {
  return db
    .select({
      noticeKey: notices.noticeKey,
      company: notices.company,
      content: notices.content,
      body: notices.body,
      noticeAt: notices.noticeAt,
      verified: notices.verified,
    })
    .from(notices)
    .where(
      and(
        eq(notices.hasAttachments, false),
        gt(notices.noticeAt, since),
        sql`${notices.content} ~* 'short?list'`,
        sql`${notices.content} ~ '[0-9]{2}[A-Z]{2}'`,
      ),
    );
}

/** Extracts and stores recent inline extended/text shortlists (no PDF attachment) and returns keys with new leaders. */
export async function syncInlineShortlists(db: Db, args: { userId: string; now: Date }): Promise<string[]> {
  const rows = await inlineShortlistNotices(db, new Date(args.now.getTime() - INTERVIEW_FETCH_WINDOW_MS));
  const changed: string[] = [];
  for (const n of rows) {
    if (!isInterviewShortlistNotice(n.content, n.company)) continue;
    const entries = inlineShortlistFromNotice(n);
    if (!entries.length) continue;
    const sha = createHash("sha256").update(n.body || n.content).digest("hex");
    const stored = await storeShortlistEntries(db, { userId: args.userId, noticeKey: n.noticeKey, fileSha256: sha, entries, now: args.now });
    if (stored.leaderChanged) changed.push(n.noticeKey);
  }
  return changed;
}

/** The same for a student by account (when they turn app alerts on): none without a saved roll number. */
export async function roomNoticesForUser(db: Db, userId: string, now: Date): Promise<string[]> {
  const [mine] = await db.select({ roll: studentRolls.rollNo }).from(studentRolls).where(eq(studentRolls.userId, userId));
  return mine ? roomNoticesFor(db, mine.roll, now) : [];
}

export async function roomNoticesFor(db: Db, roll: string, now: Date): Promise<string[]> {
  const [roomRows, shortlistRows] = await Promise.all([
    db
      .select({ noticeKey: testRooms.noticeKey, fingerprint: testRooms.fingerprint })
      .from(testRooms)
      .innerJoin(notices, eq(notices.noticeKey, testRooms.noticeKey))
      .where(and(eq(testRooms.rollNo, roll), gt(notices.noticeAt, new Date(now.getTime() - ALERT_WINDOW_MS)))),
    db
      .selectDistinct({ noticeKey: shortlistEntries.noticeKey, fingerprint: shortlistEntries.fingerprint })
      .from(shortlistEntries)
      .innerJoin(notices, eq(notices.noticeKey, shortlistEntries.noticeKey))
      .where(and(eq(shortlistEntries.rollNo, roll), gt(notices.noticeAt, new Date(now.getTime() - SHORTLIST_ALERT_WINDOW_MS)))),
  ]);
  const rows = [...roomRows, ...shortlistRows];
  if (!rows.length) return [];
  const lists = groupByNotice(await db.select().from(roomLists).where(inArray(roomLists.noticeKey, rows.map((r) => r.noticeKey))));
  return [...new Set(rows.filter((r) => leaderOf(lists.get(r.noticeKey) ?? [])?.fingerprint === r.fingerprint).map((r) => r.noticeKey))];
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
/** An interview shortlist entry for the student's roll number. */
export type MyShortlist = {
  noticeKey: string;
  company: string;
  role: string;
  confirmed: boolean;
  postedAt: string | null;
};
/** A room list or shortlist in use that doesn't have the student's roll number; listed: how many students it does have. */
export type MissingList = { noticeKey: string; what: string; where: string; listed: number; postedAt: string | null; list: ListKind };

/**
 * The student's roll number, their rooms in the room lists in use (newest notice first), the lists in use that
 * don't name them, and their persistent interview shortlists.
 */
export async function roomsForUser(
  db: Db,
  userId: string,
  now: Date,
): Promise<{ roll: string | null; rooms: MyRoom[]; missing: MissingList[]; shortlists: MyShortlist[] }> {
  const [mine] = await db.select({ roll: studentRolls.rollNo }).from(studentRolls).where(eq(studentRolls.userId, userId));
  if (!mine) return { roll: null, rooms: [], missing: [], shortlists: [] };

  const lists = await db.select().from(roomLists).where(gt(roomLists.firstSeenAt, new Date(now.getTime() - INTERVIEW_WINDOW_MS)));
  const leaders = new Map([...groupByNotice(lists)].map(([key, l]) => [key, leaderOf(l)]));
  const keys = [...leaders.keys()];
  const [rows, shortlistRows, info, inlineCandidates] = await Promise.all([
    keys.length ? db.select().from(testRooms).where(and(eq(testRooms.rollNo, mine.roll), inArray(testRooms.noticeKey, keys))) : [],
    keys.length ? db.select().from(shortlistEntries).where(and(eq(shortlistEntries.rollNo, mine.roll), inArray(shortlistEntries.noticeKey, keys))) : [],
    keys.length
      ? db
          .select({ noticeKey: notices.noticeKey, company: notices.company, content: notices.content, noticeAt: notices.noticeAt })
          .from(notices)
          .where(inArray(notices.noticeKey, keys))
      : [],
    inlineShortlistNotices(db, new Date(now.getTime() - INTERVIEW_WINDOW_MS)),
  ]);
  const byKey = new Map(info.map((n) => [n.noticeKey, n]));
  const roomCutoff = now.getTime() - ROOM_WINDOW_MS;

  // Separate interview shortlists & Intraday sheets (kept 21 days) from ephemeral test rooms/shortlists.
  const persistentKeys = new Set(
    info.filter((n) => isInterviewShortlistNotice(n.content, n.company) || isIntradayNotice(n.content, n.company)).map((n) => n.noticeKey),
  );
  const roomLeaders = new Map(leaders);
  for (const n of info) {
    if (persistentKeys.has(n.noticeKey)) {
      roomLeaders.delete(n.noticeKey);
      continue;
    }
    const leader = roomLeaders.get(n.noticeKey);
    if (isTestOver(n, now) || !leader || leader.firstSeenAt.getTime() <= roomCutoff) roomLeaders.delete(n.noticeKey);
  }
  // A "revised" list replaces the earlier lists for the same test (posted within a day before it).
  for (const later of info) {
    if (!later.noticeAt || !/\brevised\b/i.test(later.content)) continue;
    const what = describeRoomNotice(later).what;
    for (const earlier of info) {
      const gap = earlier.noticeAt ? later.noticeAt.getTime() - earlier.noticeAt.getTime() : -1;
      if (gap > 0 && gap <= REVISION_REACH_MS && describeRoomNotice(earlier).what === what) roomLeaders.delete(earlier.noticeKey);
    }
  }
  const rooms: MyRoom[] = rows.flatMap((r) => {
    const leader = roomLeaders.get(r.noticeKey);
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
  const missing: MissingList[] = [...roomLeaders].flatMap(([key, leader]) => {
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
  const shortlists: MyShortlist[] = shortlistRows.flatMap((s) => {
    const leader = leaders.get(s.noticeKey);
    const n = byKey.get(s.noticeKey);
    if (!leader || !n || leader.fingerprint !== s.fingerprint) return [];
    return [
      {
        noticeKey: s.noticeKey,
        company: s.company,
        role: s.role,
        confirmed: leader.contributorIds.length >= CONFIRMED_BY,
        postedAt: n.noticeAt?.toISOString() ?? null,
      },
    ];
  });
  const storedNoticeKeys = new Set(leaders.keys());
  for (const n of inlineCandidates) {
    if (storedNoticeKeys.has(n.noticeKey) || !isInterviewShortlistNotice(n.content, n.company)) continue;
    for (const e of inlineShortlistFromNotice(n)) {
      if (e.roll !== mine.roll) continue;
      shortlists.push({
        noticeKey: n.noticeKey,
        company: e.company,
        role: e.role,
        confirmed: n.verified,
        postedAt: n.noticeAt?.toISOString() ?? null,
      });
    }
  }
  const newest = (a: { postedAt: string | null }, b: { postedAt: string | null }) => (b.postedAt ?? "").localeCompare(a.postedAt ?? "");
  return {
    roll: mine.roll,
    rooms: rooms.sort(newest),
    missing: missing.sort(newest),
    shortlists: shortlists.sort((a, b) => newest(a, b) || a.company.localeCompare(b.company)),
  };
}

export type IntradaySheet = {
  noticeKey: string;
  company: string;
  content: string;
  postedAt: string | null;
  confirmed: boolean;
  entries: IntradayRow[];
};

/** Active day-wise Intraday interview venue sheets from the last 21 days, newest notice first (shared cache). */
export async function intradayForBoard(db: Db, now: Date): Promise<IntradaySheet[]> {
  return sharedRead(db, "rooms:intraday:v2", SHARED.rooms, async (d) => {
    const lists = await d.select().from(roomLists).where(gt(roomLists.firstSeenAt, new Date(now.getTime() - INTERVIEW_WINDOW_MS)));
    if (!lists.length) return [];
    const leaders = new Map([...groupByNotice(lists)].map(([key, l]) => [key, leaderOf(l)]));
    const info = await d
      .select({ noticeKey: notices.noticeKey, company: notices.company, content: notices.content, noticeAt: notices.noticeAt })
      .from(notices)
      .where(inArray(notices.noticeKey, [...leaders.keys()]));
    const intradayNotices = info.filter((n) => isIntradayNotice(n.content, n.company));
    if (!intradayNotices.length) return [];

    const rows = await d
      .select()
      .from(intradaySchedules)
      .where(inArray(intradaySchedules.noticeKey, intradayNotices.map((n) => n.noticeKey)))
      .orderBy(asc(intradaySchedules.seq));

    const byNotice = new Map<string, IntradayRow[]>();
    for (const r of rows) {
      if (leaders.get(r.noticeKey)?.fingerprint !== r.fingerprint) continue;
      byNotice.set(r.noticeKey, [
        ...(byNotice.get(r.noticeKey) ?? []),
        cleanIntradayRow(r),
      ]);
    }
    return intradayNotices
      .flatMap((n): IntradaySheet[] => {
        const entries = byNotice.get(n.noticeKey);
        const leader = leaders.get(n.noticeKey);
        if (!entries?.length || !leader) return [];
        return [
          {
            noticeKey: n.noticeKey,
            company: n.company,
            content: n.content,
            postedAt: n.noticeAt?.toISOString() ?? null,
            confirmed: leader.contributorIds.length >= CONFIRMED_BY,
            entries,
          },
        ];
      })
      .sort((a, b) => (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));
  });
}

/**
 * Room lists are deleted once the test is over or after two days; interview shortlists & Intraday sheets stay for 21 days.
 */
export async function cleanupRooms(db: Db, now: Date): Promise<void> {
  const roomCutoff = new Date(now.getTime() - ROOM_WINDOW_MS);
  const interviewCutoff = new Date(now.getTime() - INTERVIEW_WINDOW_MS);
  const kept = await db
    .selectDistinct({
      noticeKey: roomLists.noticeKey,
      firstSeenAt: roomLists.firstSeenAt,
      company: notices.company,
      content: notices.content,
      noticeAt: notices.noticeAt,
    })
    .from(roomLists)
    .innerJoin(notices, eq(notices.noticeKey, roomLists.noticeKey));
  const over = kept
    .filter((n) =>
      isInterviewShortlistNotice(n.content, n.company) || isIntradayNotice(n.content, n.company)
        ? n.firstSeenAt < interviewCutoff
        : isTestOver(n, now) || n.firstSeenAt < roomCutoff,
    )
    .map((n) => n.noticeKey);
  if (over.length) await db.delete(roomLists).where(inArray(roomLists.noticeKey, over));
  await db.delete(roomLists).where(lt(roomLists.firstSeenAt, interviewCutoff));
  await db.delete(deadlineAlertsSent).where(and(like(deadlineAlertsSent.jobKey, `${ROOM_CLAIM}%`), lt(deadlineAlertsSent.sentAt, roomCutoff)));
  await db.delete(deadlineAlertsSent).where(and(like(deadlineAlertsSent.jobKey, `${SHORTLIST_CLAIM}%`), lt(deadlineAlertsSent.sentAt, interviewCutoff)));
  await db.delete(deadlineAlertsSent).where(and(like(deadlineAlertsSent.jobKey, `${INTRADAY_CLAIM}%`), lt(deadlineAlertsSent.sentAt, interviewCutoff)));
}
