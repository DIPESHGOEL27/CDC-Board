import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { jobStars, jobs } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/session";

type Ctx = { params: Promise<{ key: string }> };

async function resolve(ctx: Ctx) {
  const user = await getSessionUser();
  const { key } = await ctx.params;
  return { user, jobKey: decodeURIComponent(key) };
}

export async function PUT(_req: Request, ctx: Ctx) {
  const { user, jobKey } = await resolve(ctx);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const db = getDb();
  const [job] = await db.select({ k: jobs.jobKey }).from(jobs).where(eq(jobs.jobKey, jobKey));
  if (!job) return Response.json({ error: "not_found" }, { status: 404 });
  await db.insert(jobStars).values({ userId: user.id, jobKey }).onConflictDoNothing();
  return Response.json({ starred: true });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { user, jobKey } = await resolve(ctx);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  await getDb().delete(jobStars).where(and(eq(jobStars.userId, user.id), eq(jobStars.jobKey, jobKey)));
  return Response.json({ starred: false });
}
