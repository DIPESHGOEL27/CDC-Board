import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { jobMarks, jobs, type JobMark } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/session";

type Ctx = { params: Promise<{ key: string }> };
const MARKS: readonly JobMark[] = ["applied", "not_interested"];

async function resolve(ctx: Ctx) {
  const user = await getSessionUser();
  const { key } = await ctx.params;
  return { user, jobKey: decodeURIComponent(key) };
}

/** Body {mark: "applied" | "not_interested"}: the student's own note on a job; it stops their reminders for it. */
export async function PUT(req: Request, ctx: Ctx) {
  const { user, jobKey } = await resolve(ctx);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { mark } = (await req.json().catch(() => ({}))) as { mark?: unknown };
  if (!MARKS.includes(mark as JobMark)) return Response.json({ error: "bad_mark" }, { status: 400 });
  const db = getDb();
  const [job] = await db.select({ k: jobs.jobKey }).from(jobs).where(eq(jobs.jobKey, jobKey));
  if (!job) return Response.json({ error: "not_found" }, { status: 404 });
  const row = { mark: mark as JobMark, markedAt: new Date() };
  await db
    .insert(jobMarks)
    .values({ userId: user.id, jobKey, ...row })
    .onConflictDoUpdate({ target: [jobMarks.userId, jobMarks.jobKey], set: row });
  return Response.json({ mark });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { user, jobKey } = await resolve(ctx);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  await getDb().delete(jobMarks).where(and(eq(jobMarks.userId, user.id), eq(jobMarks.jobKey, jobKey)));
  return Response.json({ mark: null });
}
