import { and, eq, inArray, notInArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { erpApplications, jobs } from "@/lib/db/schema";
import { requireApiKeyUser } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

const JOB_KEY = /^\d{4}-\d{4}-\d{1,10}-\d{1,10}$/;
const MAX_KEYS = 2000;

/**
 * Body {jobKeys}: every job ERP shows this student as applied to. Replaces their list; keys the board doesn't know
 * yet are dropped (the next send after the job list syncs stores them). Private to the student.
 */
export async function PUT(req: Request) {
  const user = await requireApiKeyUser(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => null)) as { jobKeys?: unknown } | null;
  const keys = body?.jobKeys;
  if (!Array.isArray(keys) || keys.length > MAX_KEYS || !keys.every((k) => typeof k === "string" && JOB_KEY.test(k))) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  if (!(await consumeRateLimit(db, `applied:${user.id}`, 30, 3600, now))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const unique = [...new Set(keys as string[])];
  const known = unique.length
    ? (await db.select({ key: jobs.jobKey }).from(jobs).where(inArray(jobs.jobKey, unique))).map((r) => r.key)
    : [];
  await db.transaction(async (tx) => {
    const mine = eq(erpApplications.userId, user.id);
    await tx.delete(erpApplications).where(known.length ? and(mine, notInArray(erpApplications.jobKey, known)) : mine);
    if (known.length) {
      await tx
        .insert(erpApplications)
        .values(known.map((jobKey) => ({ userId: user.id, jobKey, syncedAt: now })))
        .onConflictDoNothing();
    }
  });
  return Response.json({ stored: known.length });
}

/** The student turned the setting off: forget their list. */
export async function DELETE(req: Request) {
  const user = await requireApiKeyUser(req);
  if (user instanceof Response) return user;
  await getDb().delete(erpApplications).where(eq(erpApplications.userId, user.id));
  return Response.json({ stored: 0 });
}
