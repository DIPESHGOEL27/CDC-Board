import { describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { refreshShared, SHARED, sharedRead } from "./shared";

const db = {} as Db;

describe("sharedRead outside a Next server", () => {
  it("reads directly once when there is no data cache", async () => {
    let reads = 0;
    expect(await sharedRead(db, "k", SHARED.jobs, async () => ++reads)).toBe(1);
    expect(reads).toBe(1);
  });

  it("lets a failing read fail, without reading again", async () => {
    let reads = 0;
    const failing = async () => {
      reads += 1;
      throw new Error("db down");
    };
    await expect(sharedRead(db, "k", SHARED.notices, failing)).rejects.toThrow("db down");
    expect(reads).toBe(1);
  });

  it("has nothing to refresh, and says nothing about it", () => {
    expect(() => refreshShared(SHARED.jobs)).not.toThrow();
  });
});
