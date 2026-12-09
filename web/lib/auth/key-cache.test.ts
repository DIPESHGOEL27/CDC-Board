import { describe, expect, it, vi } from "vitest";
import { createKeyCache } from "./key-cache";

describe("createKeyCache", () => {
  it("answers a repeat key from memory until the time to live runs out", async () => {
    let now = 1_000;
    const cache = createKeyCache({ ttlMs: 60_000, maxEntries: 10, now: () => now });
    const verify = vi.fn(async () => ({ id: "u1", keyId: "k1" }));

    expect(await cache.get("cdc_abc", verify)).toEqual({ id: "u1", keyId: "k1" });
    expect(await cache.get("cdc_abc", verify)).toEqual({ id: "u1", keyId: "k1" });
    expect(verify).toHaveBeenCalledTimes(1);

    now += 60_001;
    await cache.get("cdc_abc", verify);
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it("never remembers a rejected key, so a fixed key works at once", async () => {
    const cache = createKeyCache({ ttlMs: 60_000, maxEntries: 10, now: () => 0 });
    const verify = vi.fn(async () => null);
    expect(await cache.get("cdc_bad", verify)).toBeNull();
    expect(await cache.get("cdc_bad", verify)).toBeNull();
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it("keeps at most maxEntries keys, dropping the oldest", async () => {
    const cache = createKeyCache({ ttlMs: 60_000, maxEntries: 2, now: () => 0 });
    const verify = vi.fn(async (key: string) => ({ id: key, keyId: key }));
    await cache.get("a", verify);
    await cache.get("b", verify);
    await cache.get("c", verify);
    await cache.get("a", verify);
    expect(verify).toHaveBeenCalledTimes(4);
  });
});
