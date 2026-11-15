import { and, count, eq, inArray, lt } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { testLinkReports } from "@/lib/db/schema";
import { companyNameKey } from "@/lib/schedule/match";

// "Got your test link?" On a test's day CDC mails the links to shortlisted students, anywhere from 12 hours to 15
// minutes before; students used to find out whether theirs was late by asking each other. Each student says yes or not
// yet, and everyone on that test sees how many got theirs. Only the counts are shown to others.

const HOUR_MS = 60 * 60 * 1000;
const ASK_BEFORE_MS = 18 * HOUR_MS;
const ASK_AFTER_MS = HOUR_MS;
const KEEP_MS = 3 * 24 * HOUR_MS;

export type LinkReport = { got: number; notYet: number; mine: boolean | null };

/** One test: the company (however it's spelled) and when it starts. */
export function testLinkKey(company: string, startsAt: string): string {
  return `${companyNameKey(company) || company.trim().toLowerCase()}|${startsAt}`;
}

/** The test's day: from 18 hours before it until an hour after it starts. */
export function asksForLink(startsAt: string, now: Date): boolean {
  const start = new Date(startsAt).getTime();
  return now.getTime() >= start - ASK_BEFORE_MS && now.getTime() <= start + ASK_AFTER_MS;
}

/** Saves a student's answer (true: got it, false: not yet), or clears it with null. */
export async function recordLinkReport(db: Db, userId: string, testKey: string, received: boolean | null, now: Date): Promise<void> {
  if (received === null) {
    await db.delete(testLinkReports).where(and(eq(testLinkReports.testKey, testKey), eq(testLinkReports.userId, userId)));
    return;
  }
  await db
    .insert(testLinkReports)
    .values({ testKey, userId, received, reportedAt: now })
    .onConflictDoUpdate({ target: [testLinkReports.testKey, testLinkReports.userId], set: { received, reportedAt: now } });
}

/** For each test: how many got their link, how many haven't yet, and this student's own answer. */
export async function linkReports(db: Db, userId: string, testKeys: string[]): Promise<Map<string, LinkReport>> {
  const result = new Map<string, LinkReport>(testKeys.map((k) => [k, { got: 0, notYet: 0, mine: null }]));
  if (!testKeys.length) return result;
  const [counts, mine] = await Promise.all([
    db
      .select({ testKey: testLinkReports.testKey, received: testLinkReports.received, n: count() })
      .from(testLinkReports)
      .where(inArray(testLinkReports.testKey, testKeys))
      .groupBy(testLinkReports.testKey, testLinkReports.received),
    db
      .select({ testKey: testLinkReports.testKey, received: testLinkReports.received })
      .from(testLinkReports)
      .where(and(inArray(testLinkReports.testKey, testKeys), eq(testLinkReports.userId, userId))),
  ]);
  for (const c of counts) {
    const r = result.get(c.testKey);
    if (r) result.set(c.testKey, c.received ? { ...r, got: c.n } : { ...r, notYet: c.n });
  }
  for (const m of mine) {
    const r = result.get(m.testKey);
    if (r) result.set(m.testKey, { ...r, mine: m.received });
  }
  return result;
}

/** Reports are only useful on the day: drop them a few days on. */
export async function pruneLinkReports(db: Db, now: Date): Promise<void> {
  await db.delete(testLinkReports).where(lt(testLinkReports.reportedAt, new Date(now.getTime() - KEEP_MS)));
}
