import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { jobMarks, jobs } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";

let signedIn: { id: string } | null = { id: "u1" };
vi.mock("@/lib/session", () => ({
  getSessionUser: async () => signedIn,
  requireReader: async () => signedIn ?? Response.json({ error: "unauthorized" }, { status: 401 }),
}));

const { PUT, DELETE } = await import("./[key]/mark/route");
const { GET: listMarks } = await import("../board/marks/route");

const KEY = "2026-2027-101-1";
const ctx = (key = KEY) => ({ params: Promise.resolve({ key: encodeURIComponent(key) }) });
const put = (body: unknown, key = KEY) =>
  PUT(new Request("http://x", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), ctx(key));

describe("job marks", () => {
  let t: TestDb;
  beforeEach(async () => {
    signedIn = { id: "u1" };
    t = await createTestDb();
    setDbForTests(t.db);
    await t.db.insert(jobs).values({ jobKey: KEY, year: "2026-2027", comId: "101", jnfId: "1", company: "Acme", firstContributorId: "x" });
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  const marksOf = (userId: string) => t.db.select().from(jobMarks).where(eq(jobMarks.userId, userId));

  it("needs a signed-in student", async () => {
    signedIn = null;
    expect((await put({ mark: "applied" })).status).toBe(401);
  });

  it("keeps one mark per job, replaced when the student changes it", async () => {
    expect(await (await put({ mark: "applied" })).json()).toEqual({ mark: "applied" });
    expect(await (await put({ mark: "not_interested" })).json()).toEqual({ mark: "not_interested" });
    expect((await marksOf("u1")).map((m) => m.mark)).toEqual(["not_interested"]);
  });

  it("refuses unknown marks and jobs", async () => {
    expect((await put({ mark: "maybe" })).status).toBe(400);
    expect((await put({ mark: "applied" }, "2026-2027-999-9")).status).toBe(404);
  });

  it("clears the mark", async () => {
    await put({ mark: "applied" });
    const res = await DELETE(new Request("http://x", { method: "DELETE" }), ctx());
    expect(await res.json()).toEqual({ mark: null });
    expect(await t.db.select().from(jobMarks).where(and(eq(jobMarks.userId, "u1"), eq(jobMarks.jobKey, KEY)))).toEqual([]);
  });

  // The extension reads them (with its key) so its own desktop deadline alerts skip jobs marked on the board.
  it("lists only this student's marks", async () => {
    await put({ mark: "not_interested" });
    await t.db.insert(jobMarks).values({ userId: "u2", jobKey: KEY, mark: "applied" });
    const res = await listMarks(new Request("http://x/api/board/marks"));
    expect(await res.json()).toEqual({ marks: { [KEY]: "not_interested" } });
    signedIn = null;
    expect((await listMarks(new Request("http://x/api/board/marks"))).status).toBe(401);
  });
});
