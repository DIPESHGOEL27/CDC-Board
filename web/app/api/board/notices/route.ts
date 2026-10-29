import { lastSyncedAt, listNotices } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { requireReader } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

export async function GET(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const db = getDb();
  if (!(await consumeRateLimit(db, `board:${user.id}`, 60, 3600, new Date()))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const params = new URL(req.url).searchParams;
  const since = params.get("since") ? new Date(params.get("since") as string) : undefined;
  const limit = Number(params.get("limit") ?? "500");
  const [result, updatedAt] = await Promise.all([
    listNotices(db, {
      since: since && !Number.isNaN(since.getTime()) ? since : undefined,
      pageSize: Number.isFinite(limit) ? limit : 500,
    }),
    lastSyncedAt(db),
  ]);
  return Response.json({ updatedAt, items: result.items, total: result.total });
}
