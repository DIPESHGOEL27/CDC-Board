import { getJobPagesWithEnd } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { requireReader } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

// Opening a job loads its full pages; a student browsing quickly opens a few dozen in an hour.
const OPENS_PER_HOUR = 300;
const JOB_KEY = /^[\w-]{1,64}$/;
// A closed job's pages never change; an open one's JD rarely does (CDC extends deadlines in notices, not here).
const CLOSED_JOB_CACHE_SEC = 7 * 24 * 60 * 60;
const OPEN_JOB_CACHE_SEC = 24 * 60 * 60;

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
  const found = await getJobPagesWithEnd(db, key);
  if (!found) return Response.json({ error: "not_found" }, { status: 404 });
  // The browser keeps them, so reopening a job is instant and costs no server time.
  const closed = found.resumeEnd !== null && found.resumeEnd.getTime() < Date.now();
  const maxAge = closed ? CLOSED_JOB_CACHE_SEC : OPEN_JOB_CACHE_SEC;
  return Response.json(found.pages, { headers: { "Cache-Control": `private, max-age=${maxAge}` } });
}
