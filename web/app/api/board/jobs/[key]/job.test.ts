import { describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/session", () => ({
  requireReader: async () => (who.signedIn ? { id: "u1" } : Response.json({ error: "unauthorized" }, { status: 401 })),
}));
vi.mock("@/lib/board", () => ({
  getJobPages: async (_db: unknown, key: string) =>
    key === "2026-2027-1-1" ? { detail: null, listing: { description: "The full JD." } } : null,
}));
vi.mock("@/lib/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/sync/ratelimit", () => ({ consumeRateLimit: async () => true }));

const { GET } = await import("./route");
const open = (key: string) => GET(new Request(`http://x/api/board/jobs/${key}`), { params: Promise.resolve({ key }) });

describe("one job's full pages", () => {
  it("needs a signed-in student", async () => {
    who.signedIn = false;
    expect((await open("2026-2027-1-1")).status).toBe(401);
    who.signedIn = true;
  });

  it("returns the job's pages", async () => {
    const res = await open("2026-2027-1-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ detail: null, listing: { description: "The full JD." } });
  });

  it("refuses a malformed key and says when the job isn't on the board", async () => {
    expect((await open("../../etc")).status).toBe(400);
    expect((await open("2026-2027-9-9")).status).toBe(404);
  });
});
