import { getJobPages } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { requireReader } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

// Opening a job loads its full pages; a student browsing quickly opens a few dozen in an hour.
const OPENS_PER_HOUR = 300;
const JOB_KEY = /^[\w-]{1,64}$/;

/** One job's full details and listing pages (JD, every detail field, departments with degrees), for the jobs list. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const { key } = await params;
  if (!JOB_KEY.test(key)) return Response.json({ error: "bad_key" }, { status: 400 });
  const db = getDb();
  if (!(await consumeRateLimit(db, `job:${user.id}`, OPENS_PER_HOUR, 3600, new Date()))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const pages = await getJobPages(db, key);
  if (!pages) return Response.json({ error: "not_found" }, { status: 404 });
  // The pages change only when a contributor re-syncs them; a few minutes' reuse keeps reopening a job instant.
  return Response.json(pages, { headers: { "Cache-Control": "private, max-age=300" } });
}
