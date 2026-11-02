import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { erpApplications, jobs } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";

// API keys are verified by Better Auth; here "Bearer key-<user>" authenticates <user>.
let signedIn: { id: string } | null = null;
vi.mock("@/lib/session", () => ({
  getSessionUser: async () => signedIn,
  requireAdmin: async () => ({ id: "admin" }),
  requireApiKeyUser: async (req: Request) => {
    const user = req.headers.get("authorization")?.match(/^Bearer key-(.+)$/)?.[1];
    return user ? { id: user, keyId: `kid-${user}` } : Response.json({ error: "unauthorized" }, { status: 401 });
  },
}));

const { PUT, DELETE } = await import("./applied/route");
const { POST: revoke } = await import("../extension/revoke/route");
const { POST: revokeAll } = await import("../extension/revoke-all/route");
const { POST: ban } = await import("../admin/users/[id]/ban/route");

const KEYS = ["2026-2027-101-1", "2026-2027-102-1", "2026-2027-103-2"];
const put = (user: string | null, body: unknown) =>
  PUT(
    new Request("http://x/api/sync/applied", {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer key-${user}` } : {}) },
    }),
  );

describe("applied status from the extension", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
    setDbForTests(t.db);
    await t.db.insert(jobs).values(
      KEYS.map((jobKey) => {
        const [, , comId, jnfId] = jobKey.match(/^(\d{4}-\d{4})-(\d+)-(\d+)$/) ?? [];
        return { jobKey, year: "2026-2027", comId, jnfId, company: `Co ${comId}`, firstContributorId: "x" };
      }),
    );
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  const appliedOf = async (userId: string) =>
    (await t.db.select().from(erpApplications).where(eq(erpApplications.userId, userId))).map((r) => r.jobKey).sort();

  it("needs the extension's key", async () => {
    expect((await put(null, { jobKeys: [KEYS[0]] })).status).toBe(401);
  });

  it("replaces the student's list with ERP's, keeping only jobs the board knows", async () => {
    await put("u1", { jobKeys: [KEYS[0], KEYS[1]] });
    const res = await put("u1", { jobKeys: [KEYS[1], KEYS[2], "2026-2027-999-9"] });
    expect(await res.json()).toEqual({ stored: 2 });
    expect(await appliedOf("u1")).toEqual([KEYS[1], KEYS[2]]);
  });

  it("keeps each student's list to themselves", async () => {
    await put("u1", { jobKeys: [KEYS[0]] });
    await put("u2", { jobKeys: [KEYS[2]] });
    expect(await appliedOf("u1")).toEqual([KEYS[0]]);
    expect(await appliedOf("u2")).toEqual([KEYS[2]]);
  });

  it("refuses anything that isn't a list of job keys", async () => {
    expect((await put("u1", { jobKeys: "2026-2027-101-1" })).status).toBe(400);
    expect((await put("u1", { jobKeys: ["../etc"] })).status).toBe(400);
    expect((await put("u1", { jobKeys: Array.from({ length: 2001 }, (_, i) => `2026-2027-${i}-1`) })).status).toBe(400);
  });

  it("forgets the list when the extension disconnects, the student revokes their keys, or an admin bans them", async () => {
    for (const u of ["u1", "u2", "u3"]) await put(u, { jobKeys: [KEYS[0]] });
    await revoke(new Request("http://x/api/extension/revoke", { method: "POST", headers: { authorization: "Bearer key-u1" } }));
    signedIn = { id: "u2" };
    await revokeAll();
    await ban(new Request("http://x", { method: "POST", body: "{}" }), { params: Promise.resolve({ id: "u3" }) });
    expect([await appliedOf("u1"), await appliedOf("u2"), await appliedOf("u3")]).toEqual([[], [], []]);
  });

  it("forgets the list when the student turns it off", async () => {
    await put("u1", { jobKeys: [KEYS[0], KEYS[1]] });
    const res = await DELETE(new Request("http://x/api/sync/applied", { method: "DELETE", headers: { authorization: "Bearer key-u1" } }));
    expect(await res.json()).toEqual({ stored: 0 });
    expect(await appliedOf("u1")).toEqual([]);
  });
});
