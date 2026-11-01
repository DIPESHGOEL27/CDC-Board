import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { jobMarks } from "@/lib/db/schema";
import { requireReader } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

/** This student's job marks, {jobKey: mark}. The extension reads them to skip its desktop alerts for marked jobs. */
export async function GET(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const db = getDb();
  if (!(await consumeRateLimit(db, `board:${user.id}`, 60, 3600, new Date()))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const rows = await db.select({ jobKey: jobMarks.jobKey, mark: jobMarks.mark }).from(jobMarks).where(eq(jobMarks.userId, user.id));
  return Response.json({ marks: Object.fromEntries(rows.map((r) => [r.jobKey, r.mark])) });
}
