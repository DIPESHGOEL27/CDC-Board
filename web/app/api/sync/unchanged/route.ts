import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { contributorState } from "@/lib/db/schema";
import { requireApiKeyUser } from "@/lib/session";
import { completeLease, getNoticesState, ownsLease } from "@/lib/sync/lease";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

/** The contributor fetched ERP and got exactly what the server already has: mark fresh, no upload. */
export async function POST(req: Request) {
  const user = await requireApiKeyUser(req);
  if (user instanceof Response) return user;

  const db = getDb();
  const now = new Date();
  if (!(await consumeRateLimit(db, `upload:${user.id}`, 60, 3600, now))) {
    return Response.json({ accepted: false, reason: "rate_limited" }, { status: 429 });
  }

  const body = (await req.json().catch(() => ({}))) as { kind?: string; leaseId?: string; sha256?: string };
  const sha256 = (body.sha256 ?? "").toLowerCase();

  if (body.kind === "notices") {
    const state = await getNoticesState(db);
    const ok = Boolean(body.leaseId && (await ownsLease(db, body.leaseId, user.id, now)) && state?.contentHash === sha256);
    if (!ok || !body.leaseId) return Response.json({ accepted: false, reason: "hash_or_lease" }, { status: 409 });
    await completeLease(db, body.leaseId, sha256, now);
    return Response.json({ accepted: true });
  }

  if (body.kind === "jobs") {
    const [mine] = await db.select().from(contributorState).where(eq(contributorState.userId, user.id));
    if (!mine?.jobsLastHash || mine.jobsLastHash !== sha256) {
      return Response.json({ accepted: false, reason: "hash" }, { status: 409 });
    }
    await db.update(contributorState).set({ jobsLastUploadAt: now }).where(eq(contributorState.userId, user.id));
    return Response.json({ accepted: true });
  }

  return Response.json({ accepted: false, reason: "bad_request" }, { status: 400 });
}
