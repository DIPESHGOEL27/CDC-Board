import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { apikey, contributorState, jobListingPages, jobs, pushSubscriptions } from "@/lib/db/schema";
import { ingestJobs } from "@/lib/sync/ingest";
import { sha256Hex } from "@/lib/sync/upload";
import { createTestDb, type TestDb } from "@/test/db";

// API keys are verified by Better Auth; here "Bearer key-<user>" authenticates <user>.
vi.mock("@/lib/session", () => {
  const fromKey = async (req: Request) => {
    const user = req.headers.get("authorization")?.match(/^Bearer key-(.+)$/)?.[1];
    return user ? { id: user, keyId: `kid-${user}` } : Response.json({ error: "unauthorized" }, { status: 401 });
  };
  return { requireApiKeyUser: fromKey, requireReader: fromKey };
});
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<object>()), after: () => {} }));

const { POST: checkin } = await import("./checkin/route");
const { POST: upload } = await import("./upload/route");
const { POST: unchanged } = await import("./unchanged/route");
const { GET: cron } = await import("../cron/daily/route");
const { POST: revoke } = await import("../extension/revoke/route");
const { POST: subscribe } = await import("../push/subscribe/route");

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

  it("asks a contributor for listing pages of jobs they can see that don't have one yet", async () => {
    const xml = readFileSync(new URL("../../../test/fixtures/jobs.xml", import.meta.url), "utf8");
    await ingestJobs(t.db, { userId: "a", xml, sha256: "h", now: new Date() });
    const res = await (await checkin(req("/api/sync/checkin", "a", json({ erpSession: true })))).json();
    expect(res.listingsWanted).toHaveLength(15);
    const other = await (await checkin(req("/api/sync/checkin", "b", json({ erpSession: true })))).json();
    expect(other.listingsWanted).toEqual([]);
  });

  it("asks other contributors to re-check listings nobody has confirmed yet", async () => {
    const xml = readFileSync(new URL("../../../test/fixtures/jobs.xml", import.meta.url), "utf8");
    await ingestJobs(t.db, { userId: "a", xml, sha256: "h", now: new Date() });
    await ingestJobs(t.db, { userId: "b", xml, sha256: "h", now: new Date() });
    const first = await (await checkin(req("/api/sync/checkin", "a", json({ erpSession: true })))).json();
    const key = first.listingsWanted[0];
    // Every other job already has a confirmed listing; this one only has a's upload. Missing listings come first,
    // so this isolates the re-check.
    const keys = (await t.db.select({ k: jobs.jobKey }).from(jobs)).map((row) => row.k);
    await t.db
      .insert(jobListingPages)
      .values(keys.map((k) => ({ jobKey: k, contributorId: "a", contentHash: "x", fingerprint: "f", verified: k !== key })));
    const a = await (await checkin(req("/api/sync/checkin", "a", json({ erpSession: true })))).json();
    const b = await (await checkin(req("/api/sync/checkin", "b", json({ erpSession: true })))).json();
    expect(a.listingsWanted).not.toContain(key);
    expect(b.listingsWanted).toContain(key);
  });

  it("doesn't count a check-in without an ERP session toward steering", async () => {
    await checkin(req("/api/sync/checkin", "a", json({ erpSession: false })));
    expect(await t.db.select().from(contributorState)).toHaveLength(0);
  });

  it("lets an extension revoke its own key", async () => {
    const now = new Date();
    await t.db.insert(apikey).values({ id: "kid-a", referenceId: "a", key: "hashed", createdAt: now, updatedAt: now });
    const res = await revoke(req("/api/extension/revoke", "a"));
    expect(res.status).toBe(200);
    expect(await t.db.select().from(apikey)).toHaveLength(0);
  });

  it("only accepts push endpoints on known push services", async () => {
    const keys = { p256dh: "k", auth: "a" };
    const bad = await subscribe(req("/api/push/subscribe", "a", json({ subscription: { endpoint: "https://evil.example/x", keys } })));
    expect(bad.status).toBe(400);
    const good = await subscribe(
      req("/api/push/subscribe", "a", json({ subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys } })),
    );
    expect(good.status).toBe(200);
    expect(await t.db.select().from(pushSubscriptions)).toHaveLength(1);
  });

  it("protects the cron route with CRON_SECRET", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await cron(new Request("http://x/api/cron/daily"))).status).toBe(401);
    const ok = await cron(new Request("http://x/api/cron/daily", { headers: { authorization: "Bearer s3cret" } }));
    expect(ok.status).toBe(200);
  });
});
