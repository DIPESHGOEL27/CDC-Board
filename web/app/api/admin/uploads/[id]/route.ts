import { and, eq } from "drizzle-orm";
import { refreshShared, SHARED } from "@/lib/cache/shared";
import { getDb } from "@/lib/db/client";
import { jobDetails, jobs, notices, uploads } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

/** Removes rows an upload introduced (rows it merely re-confirmed are kept). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const admin = await requireAdmin();
  if (admin instanceof Response) return admin;

  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return Response.json({ error: "bad_id" }, { status: 400 });

  const db = getDb();
  const [upload] = await db.select().from(uploads).where(eq(uploads.id, id));
  if (!upload) return Response.json({ error: "not_found" }, { status: 404 });

  const result = await db.transaction(async (tx) => {
    const removedNotices = await tx
      .delete(notices)
      .where(and(eq(notices.uploadId, id), eq(notices.firstContributorId, upload.userId)))
      .returning({ k: notices.noticeKey });
    const removedJobs = await tx
      .delete(jobs)
      .where(and(eq(jobs.uploadId, id), eq(jobs.firstContributorId, upload.userId)))
      .returning({ k: jobs.jobKey });
    const removedDetails = await tx.delete(jobDetails).where(eq(jobDetails.uploadId, id)).returning({ k: jobDetails.jobKey });
    await tx.update(uploads).set({ result: "reverted", reason: `reverted by ${admin.email}` }).where(eq(uploads.id, id));
    return { notices: removedNotices.length, jobs: removedJobs.length, details: removedDetails.length };
  });
  await Promise.all([refreshShared(SHARED.notices), refreshShared(SHARED.jobs)]);
  return Response.json({ ok: true, removed: result });
}
