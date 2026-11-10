import { listJobs, lastSyncedAt } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { requireReader } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

/** Jobs for the website and for connected extensions (personal mode reads this instead of ERP). */
export async function GET(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const db = getDb();
  if (!(await consumeRateLimit(db, `board:${user.id}`, 60, 3600, new Date()))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const [items, updatedAt] = await Promise.all([listJobs(db, user.id, new Date(), { full: true }), lastSyncedAt(db)]);
  return Response.json({ updatedAt, items });
}
