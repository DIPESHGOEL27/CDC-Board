import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { jobs } from "@/lib/db/schema";
import { companyKeyOf, setPreference } from "@/lib/jobs/preferences";
import { getSessionUser } from "@/lib/session";

type Ctx = { params: Promise<{ key: string }> };

async function resolve(ctx: Ctx) {
  const user = await getSessionUser();
  const jobKey = decodeURIComponent((await ctx.params).key);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const db = getDb();
  const [job] = await db.select({ company: jobs.company }).from(jobs).where(eq(jobs.jobKey, jobKey));
  if (!job) return Response.json({ error: "not_found" }, { status: 404 });
  return { db, userId: user.id, jobKey, company: companyKeyOf(job.company) };
}

/** This role is the one the student put first on its company's preference form (one per company, private). */
export async function PUT(_req: Request, ctx: Ctx): Promise<Response> {
  const r = await resolve(ctx);
  if (r instanceof Response) return r;
  await setPreference(r.db, r.userId, r.company, r.jobKey);
  return Response.json({ company: r.company, preferred: r.jobKey });
}

/** Clears the student's preference at this role's company. */
export async function DELETE(_req: Request, ctx: Ctx): Promise<Response> {
  const r = await resolve(ctx);
  if (r instanceof Response) return r;
  await setPreference(r.db, r.userId, r.company, null);
  return Response.json({ company: r.company, preferred: null });
}
