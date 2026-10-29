import { and, eq, isNull, lt, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { syncState } from "@/lib/db/schema";

export const NOTICES_KIND = "notices";
export const LEASE_TTL_MS = 90_000;

export type LeaseResult = { granted: true; leaseId: string; expiresAt: Date } | { granted: false };

/**
 * Grants the global notices lease only when the board is stale and no unexpired lease exists.
 * A single conditional UPDATE makes this atomic: concurrent callers can't both win.
 */
export async function acquireNoticesLease(
  db: Db,
  userId: string,
  now: Date,
  freshnessMin: number,
): Promise<LeaseResult> {
  await db.insert(syncState).values({ kind: NOTICES_KIND }).onConflictDoNothing();

  const leaseId = crypto.randomUUID();
  const expiresAt = new Date(now.getTime() + LEASE_TTL_MS);
  const staleBefore = new Date(now.getTime() - freshnessMin * 60_000);
  const rows = await db
    .update(syncState)
    .set({ leaseId, leaseHolder: userId, leaseExpiresAt: expiresAt })
    .where(
      and(
        eq(syncState.kind, NOTICES_KIND),
        or(isNull(syncState.leaseExpiresAt), lt(syncState.leaseExpiresAt, now)),
        or(isNull(syncState.lastSuccessAt), lt(syncState.lastSuccessAt, staleBefore)),
      ),
    )
    .returning({ leaseId: syncState.leaseId });

  return rows.length ? { granted: true, leaseId, expiresAt } : { granted: false };
}

/** Holder must still own an unexpired lease. Marks the board fresh and releases the lease. */
export async function completeLease(db: Db, leaseId: string, contentHash: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(syncState)
    .set({ lastSuccessAt: now, contentHash, leaseId: null, leaseHolder: null, leaseExpiresAt: null })
    .where(and(eq(syncState.kind, NOTICES_KIND), eq(syncState.leaseId, leaseId)))
    .returning({ kind: syncState.kind });
  return rows.length > 0;
}

/** True if this user currently holds this unexpired lease. */
export async function ownsLease(db: Db, leaseId: string, userId: string, now: Date): Promise<boolean> {
  const [row] = await db.select().from(syncState).where(eq(syncState.kind, NOTICES_KIND));
  return Boolean(
    row && row.leaseId === leaseId && row.leaseHolder === userId && row.leaseExpiresAt && row.leaseExpiresAt > now,
  );
}

export async function getNoticesState(db: Db) {
  const [row] = await db.select().from(syncState).where(eq(syncState.kind, NOTICES_KIND));
  return row ?? null;
}
