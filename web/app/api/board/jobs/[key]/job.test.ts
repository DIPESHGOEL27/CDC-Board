import { describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/session", () => ({
  requireReader: async () => (who.signedIn ? { id: "u1" } : Response.json({ error: "unauthorized" }, { status: 401 })),
}));
vi.mock("@/lib/board", () => ({
  getJobPagesWithEnd: async (_db: unknown, key: string) =>
    key === "2026-2027-1-1"
      ? { pages: { detail: null, listing: { description: "The full JD." } }, resumeEnd: new Date("2020-01-01T00:00:00Z") }
      : key === "2026-2027-2-1"
        ? { pages: { detail: null, listing: null }, resumeEnd: new Date("2999-01-01T00:00:00Z") }
        : null,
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

  it("lets the browser keep a closed job's pages for a week, and an open one's for a day", async () => {
    expect((await open("2026-2027-1-1")).headers.get("cache-control")).toBe("private, max-age=604800");
    expect((await open("2026-2027-2-1")).headers.get("cache-control")).toBe("private, max-age=86400");
  });

  it("refuses a malformed key and says when the job isn't on the board", async () => {
    expect((await open("../../etc")).status).toBe(400);
    expect((await open("2026-2027-9-9")).status).toBe(404);
  });
});
