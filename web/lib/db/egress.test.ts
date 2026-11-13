import { afterEach, describe, expect, it, vi } from "vitest";
import { measureQueries, resultBytes } from "./egress";

afterEach(() => vi.restoreAllMocks());

describe("measureQueries", () => {
  it("logs a large result with its size and query, and passes the result through", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: i, text: "x".repeat(100) }));
    const pool = measureQueries({ query: async () => ({ rows }) });
    expect((await pool.query()).rows).toBe(rows);
    const big = measureQueries({ query: async (text: string) => ({ rows, text }) });
    await big.query("select * from   jobs");
    expect(info).toHaveBeenLastCalledWith(expect.stringMatching(/^\[db-egress\] \d+ KB, 300 rows: select \* from jobs$/));
  });

  it("stays quiet for small results", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await measureQueries({ query: async (text: string) => ({ rows: [{ ok: 1 }], text }) }).query("select 1");
    expect(info).not.toHaveBeenCalled();
    expect(resultBytes(undefined)).toBe(0);
  });
});
