import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import { refreshShared, SHARED, sharedRead, type SharedCache } from "./shared";

const db = {} as Db;

/** The Runtime Cache's contract, in memory. */
function fakeCache(): SharedCache & { entries: Map<string, { value: unknown; tags: string[] }> } {
  const entries = new Map<string, { value: unknown; tags: string[] }>();
  return {
    entries,
    get: async (key) => entries.get(key)?.value ?? null,
    set: async (key, value, options) => void entries.set(key, { value, tags: options?.tags ?? [] }),
    expireTag: async (tag) => {
      const tags = Array.isArray(tag) ? tag : [tag];
      for (const [key, e] of entries) if (e.tags.some((t) => tags.includes(t))) entries.delete(key);
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe("sharedRead", () => {
  it("reads the database once, then serves every route from the cache", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const cache = fakeCache();
    let reads = 0;
    const read = async () => ({ n: ++reads });
    expect(await sharedRead(db, "jobs:list", SHARED.jobs, read, cache)).toEqual({ n: 1 });
    expect(await sharedRead(db, "jobs:list", SHARED.jobs, read, cache)).toEqual({ n: 1 });
    expect(reads).toBe(1);
  });

  it("reads again after an upload refreshes that tag, and only that tag", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const cache = fakeCache();
    let reads = 0;
    const read = async () => ++reads;
    await sharedRead(db, "jobs:list", SHARED.jobs, read, cache);
    await sharedRead(db, "notices:latest", SHARED.notices, read, cache);
    await refreshShared(SHARED.notices, cache);
    expect(await sharedRead(db, "jobs:list", SHARED.jobs, read, cache)).toBe(1);
    expect(await sharedRead(db, "notices:latest", SHARED.notices, read, cache)).toBe(3);
  });

  it("reads directly without a cache (tests, local), and when the cache fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sharedRead(db, "k", SHARED.jobs, async () => "direct", null)).toBe("direct");
    const broken: SharedCache = { get: async () => Promise.reject(new Error("down")), set: async () => {}, expireTag: async () => {} };
    expect(await sharedRead(db, "k", SHARED.jobs, async () => "fallback", broken)).toBe("fallback");
  });

  it("lets a failing read fail, without reading again", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    let reads = 0;
    const failing = async () => {
      reads += 1;
      throw new Error("db down");
    };
    await expect(sharedRead(db, "k", SHARED.notices, failing, fakeCache())).rejects.toThrow("db down");
    expect(reads).toBe(1);
  });

  it("serves repeated reads from per-instance memory without calling Runtime Cache get again", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const cache = fakeCache();
    const getSpy = vi.spyOn(cache, "get");
    let reads = 0;
    const read = async () => ({ n: ++reads });

    expect(await sharedRead(db, "jobs:slim", SHARED.jobs, read, cache)).toEqual({ n: 1 });
    expect(await sharedRead(db, "jobs:slim", SHARED.jobs, read, cache)).toEqual({ n: 1 });
    expect(await sharedRead(db, "jobs:slim", SHARED.jobs, read, cache)).toEqual({ n: 1 });
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(reads).toBe(1);

    await refreshShared(SHARED.jobs, cache);
    expect(await sharedRead(db, "jobs:slim", SHARED.jobs, read, cache)).toEqual({ n: 2 });
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(reads).toBe(2);
  });
});
