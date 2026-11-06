import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  account,
  actionDone,
  apikey,
  contributorState,
  erpApplications,
  jobSightings,
  jobMarks,
  jobStars,
  jobs,
  pushSubscriptions,
  session,
  studentRolls,
  user,
  verification,
} from "@/lib/db/schema";
import { requireAdmin } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Deletes a student's account and everything tied to it (privacy page promise; spec §2:
 * sightings go with the account). Shared notices/jobs they contributed stay on the board.
 */
export async function DELETE(_req: Request, ctx: Ctx) {
  const admin = await requireAdmin();
  if (admin instanceof Response) return admin;

  const userId = (await ctx.params).id;
  const db = getDb();
  const [target] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));

  await db.transaction(async (tx) => {
    await tx.delete(apikey).where(eq(apikey.referenceId, userId));
    await tx.delete(session).where(eq(session.userId, userId));
    await tx.delete(account).where(eq(account.userId, userId));
    if (target) await tx.delete(verification).where(eq(verification.identifier, target.email));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    await tx.delete(jobStars).where(eq(jobStars.userId, userId));
    await tx.delete(jobMarks).where(eq(jobMarks.userId, userId));
    await tx.delete(erpApplications).where(eq(erpApplications.userId, userId));
    await tx.delete(actionDone).where(eq(actionDone.userId, userId));
    await tx.delete(studentRolls).where(eq(studentRolls.userId, userId));
    await tx.delete(contributorState).where(eq(contributorState.userId, userId));
    await tx.delete(jobSightings).where(eq(jobSightings.userId, userId));
    await tx.delete(user).where(eq(user.id, userId));
    await tx.execute(sql`
      update ${jobs} set
        sightings = (select count(*)::int from ${jobSightings} s where s.job_key = ${jobs.jobKey}),
        verified = (select count(*) from ${jobSightings} s where s.job_key = ${jobs.jobKey}) >= 2`);
  });
  return Response.json({ ok: true });
}
