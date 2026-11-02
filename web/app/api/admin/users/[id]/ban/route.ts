import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { apikey, bannedUsers, erpApplications, jobSightings, jobs, pushSubscriptions, session } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

/** Bans a contributor: revokes keys and sessions, drops their sightings, applied list and push subscriptions. */
export async function POST(req: Request, ctx: Ctx) {
  const admin = await requireAdmin();
  if (admin instanceof Response) return admin;

  const userId = (await ctx.params).id;
  const { reason = "" } = (await req.json().catch(() => ({}))) as { reason?: string };
  const db = getDb();

  await db.transaction(async (tx) => {
    await tx
      .insert(bannedUsers)
      .values({ userId, reason: `${reason}`.slice(0, 200) })
      .onConflictDoNothing();
    await tx.delete(apikey).where(eq(apikey.referenceId, userId));
    await tx.delete(erpApplications).where(eq(erpApplications.userId, userId));
    await tx.delete(session).where(eq(session.userId, userId));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    await tx.delete(jobSightings).where(eq(jobSightings.userId, userId));
    await tx.execute(sql`
      update ${jobs} set
        sightings = (select count(*)::int from ${jobSightings} s where s.job_key = ${jobs.jobKey}),
        verified = (select count(*) from ${jobSightings} s where s.job_key = ${jobs.jobKey}) >= 2`);
  });
  return Response.json({ ok: true });
}
