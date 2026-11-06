import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import {
  account,
  actionDone,
  apikey,
  bannedUsers,
  contributorState,
  jobSightings,
  jobStars,
  jobs,
  pushSubscriptions,
  session,
  user,
} from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";

vi.mock("@/lib/session", () => ({
  requireAdmin: async () => ({ id: "admin", email: "admin@kgpian.iitkgp.ac.in", name: "Admin", isAdmin: true }),
}));

const { DELETE: deleteAccount } = await import("./users/[id]/route");
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("admin delete account", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
    setDbForTests(t.db);
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  it("removes everything tied to the user without banning them", async () => {
    const now = new Date();
    await t.db.insert(user).values({ id: "u1", name: "Student", email: "s@kgpian.iitkgp.ac.in", emailVerified: true, createdAt: now, updatedAt: now });
    await t.db.insert(session).values({ id: "s1", userId: "u1", token: "t", expiresAt: now, createdAt: now, updatedAt: now });
    await t.db.insert(account).values({ id: "a1", userId: "u1", accountId: "g", providerId: "google", createdAt: now, updatedAt: now });
    await t.db.insert(apikey).values({ id: "k1", referenceId: "u1", key: "h", createdAt: now, updatedAt: now });
    await t.db.insert(jobs).values({ jobKey: "j1", year: "2026-2027", comId: "1", jnfId: "1", company: "Acme", firstContributorId: "u1", sightings: 1 });
    await t.db.insert(jobSightings).values({ jobKey: "j1", userId: "u1" });
    await t.db.insert(jobStars).values({ jobKey: "j1", userId: "u1" });
    await t.db.insert(pushSubscriptions).values({ userId: "u1", endpoint: "https://fcm.googleapis.com/x", p256dh: "k", auth: "a", kind: "web" });
    await t.db.insert(contributorState).values({ userId: "u1" });
    await t.db.insert(actionDone).values({ userId: "u1", actionKey: "acme|forms.gle/x" });

    const res = await deleteAccount(new Request("http://x/api/admin/users/u1", { method: "DELETE" }), ctx("u1"));
    expect(res.status).toBe(200);

    for (const table of [user, session, account, apikey, jobSightings, jobStars, pushSubscriptions, contributorState, bannedUsers, actionDone]) {
      expect(await t.db.select().from(table)).toHaveLength(0);
    }
    const [job] = await t.db.select().from(jobs);
    expect(job.sightings).toBe(0); // shared job posting stays, its counts are recomputed
  });
});
