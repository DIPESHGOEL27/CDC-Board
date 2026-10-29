import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "@/test/db";
import { acquireNoticesLease, completeLease, LEASE_TTL_MS } from "./lease";
import { consumeRateLimit } from "./ratelimit";

const T0 = new Date("2026-10-30T06:00:00.000Z");
const later = (ms: number) => new Date(T0.getTime() + ms);
const FRESHNESS = 10;

describe("acquireNoticesLease", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
  });
  afterEach(async () => {
    await t.close();
  });

  it("grants the lease to exactly one of two concurrent contributors", async () => {
    const results = await Promise.all([
      acquireNoticesLease(t.db, "user-a", T0, FRESHNESS),
      acquireNoticesLease(t.db, "user-b", T0, FRESHNESS),
    ]);
    expect(results.filter((r) => r.granted)).toHaveLength(1);
  });

  it("refuses while the board is fresh and grants again once it is stale", async () => {
    const first = await acquireNoticesLease(t.db, "user-a", T0, FRESHNESS);
    expect(first.granted).toBe(true);
    if (!first.granted) return;
    expect(await completeLease(t.db, first.leaseId, "hash-1", later(30_000))).toBe(true);

    expect((await acquireNoticesLease(t.db, "user-b", later(5 * 60_000), FRESHNESS)).granted).toBe(false);
    expect((await acquireNoticesLease(t.db, "user-b", later(11 * 60_000), FRESHNESS)).granted).toBe(true);
  });

  it("lets someone else take over a lease that expired without completing", async () => {
    await acquireNoticesLease(t.db, "user-a", T0, FRESHNESS);
    expect((await acquireNoticesLease(t.db, "user-b", later(30_000), FRESHNESS)).granted).toBe(false);
    expect((await acquireNoticesLease(t.db, "user-b", later(LEASE_TTL_MS + 1000), FRESHNESS)).granted).toBe(true);
  });

  it("does not complete a lease id that isn't current", async () => {
    await acquireNoticesLease(t.db, "user-a", T0, FRESHNESS);
    expect(await completeLease(t.db, "not-the-lease", "hash", later(1000))).toBe(false);
  });
});

describe("consumeRateLimit", () => {
  it("allows `limit` calls in a window, then denies until the next window", async () => {
    const t = await createTestDb();
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await consumeRateLimit(t.db, "k", 3, 3600, T0));
    expect(results).toEqual([true, true, true, false]);
    expect(await consumeRateLimit(t.db, "k", 3, 3600, later(3600_000))).toBe(true);
    await t.close();
  });
});
