import { describe, expect, it, vi } from "vitest";

const asked = vi.hoisted(() => ({ pageSize: 0 }));
vi.mock("@/lib/session", () => ({ requireReader: async () => ({ id: "u1" }) }));
vi.mock("@/lib/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/sync/ratelimit", () => ({ consumeRateLimit: async () => true }));
vi.mock("@/lib/board", () => ({
  listNotices: async (_db: unknown, q: { pageSize: number }) => {
    asked.pageSize = q.pageSize;
    return { items: [], total: 0 };
  },
  lastSyncedAt: async () => null,
}));

const { GET } = await import("./route");

describe("the board's latest notices, for the extension", () => {
  it("sends at most the newest 10, and lets the browser reuse them for half an hour", async () => {
    const res = await GET(new Request("http://x/api/board/notices?limit=30"));
    expect(asked.pageSize).toBe(10);
    expect(res.headers.get("cache-control")).toBe("private, max-age=1800");
    await GET(new Request("http://x/api/board/notices?limit=5"));
    expect(asked.pageSize).toBe(5);
  });
});
