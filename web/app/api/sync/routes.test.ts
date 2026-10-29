import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { contributorState } from "@/lib/db/schema";
import { sha256Hex } from "@/lib/sync/upload";
import { createTestDb, type TestDb } from "@/test/db";

// API keys are verified by Better Auth; here "Bearer key-<user>" authenticates <user>.
vi.mock("@/lib/session", () => ({
  requireApiKeyUser: async (req: Request) => {
    const user = req.headers.get("authorization")?.match(/^Bearer key-(.+)$/)?.[1];
    return user ? { id: user } : Response.json({ error: "unauthorized" }, { status: 401 });
  },
}));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<object>()), after: () => {} }));

const { POST: checkin } = await import("./checkin/route");
const { POST: upload } = await import("./upload/route");
const { POST: unchanged } = await import("./unchanged/route");
const { GET: cron } = await import("../cron/daily/route");

const req = (url: string, user: string | null, init: RequestInit = {}) =>
  new Request(`http://x${url}`, {
    method: "POST",
    ...init,
    headers: { ...(user ? { authorization: `Bearer key-${user}` } : {}), ...(init.headers as Record<string, string>) },
  });
const json = (body: unknown) => ({ body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("sync routes", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
    setDbForTests(t.db);
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  it("rejects a check-in without an API key", async () => {
    expect((await checkin(req("/api/sync/checkin", null, json({ erpSession: true })))).status).toBe(401);
  });

  it("grants the notices lease to only one of two contributors", async () => {
    const a = await (await checkin(req("/api/sync/checkin", "a", json({ erpSession: true })))).json();
    const b = await (await checkin(req("/api/sync/checkin", "b", json({ erpSession: true })))).json();
    expect([a.notices.granted, b.notices.granted].filter(Boolean)).toHaveLength(1);
    expect(a.nextCheckinSec).toBeGreaterThanOrEqual(300);
  });

  it("never grants work to a contributor without an ERP session", async () => {
    const res = await (await checkin(req("/api/sync/checkin", "a", json({ erpSession: false })))).json();
    expect(res.notices.granted).toBe(false);
    expect(res.jobs.due).toBe(false);
  });

  it("refuses a notices upload with someone else's or a made-up lease", async () => {
    await checkin(req("/api/sync/checkin", "a", json({ erpSession: true })));
    const text = "<rows></rows>";
    const res = await upload(
      req("/api/sync/upload", "b", {
        body: gzipSync(text),
        headers: { "x-kind": "notices", "x-sha256": await sha256Hex(text), "x-lease-id": "made-up" },
      }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ accepted: false, reason: "lease" });
  });

  it("rejects 'unchanged' when the hash doesn't match what the server has", async () => {
    await t.db.insert(contributorState).values({ userId: "a", jobsLastHash: "a".repeat(64) });
    const res = await unchanged(req("/api/sync/unchanged", "a", json({ kind: "jobs", sha256: "b".repeat(64) })));
    expect(res.status).toBe(409);
  });

  it("protects the cron route with CRON_SECRET", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await cron(new Request("http://x/api/cron/daily"))).status).toBe(401);
    const ok = await cron(new Request("http://x/api/cron/daily", { headers: { authorization: "Bearer s3cret" } }));
    expect(ok.status).toBe(200);
  });
});
