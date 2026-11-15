import { getDb } from "@/lib/db/client";
import { getSessionUser } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";
import { linkReports, recordLinkReport } from "@/lib/tests/links";

const MAX_KEY = 200; // "company|ISO start" (lib/tests/links.ts)
const ANSWERS_PER_HOUR = 60;

/**
 * Body {key, received}: whether the student got their link for this test (true), not yet (false), or clear (null).
 * Returns the test's counts with the student's answer.
 */
export async function PUT(req: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { key, received } = (await req.json().catch(() => ({}))) as { key?: unknown; received?: unknown };
  if (typeof key !== "string" || !key.includes("|") || key.length > MAX_KEY) {
    return Response.json({ error: "bad_key" }, { status: 400 });
  }
  if (received !== true && received !== false && received !== null) return Response.json({ error: "bad_answer" }, { status: 400 });

  const db = getDb();
  const now = new Date();
  if (!(await consumeRateLimit(db, `link:${user.id}`, ANSWERS_PER_HOUR, 3600, now))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  await recordLinkReport(db, user.id, key, received, now);
  return Response.json((await linkReports(db, user.id, [key])).get(key));
}
