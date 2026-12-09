import { lastSyncedAt, listNotices } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { requireReader } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

const MAX_NOTICES = 10;

export async function GET(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const db = getDb();
  if (!(await consumeRateLimit(db, `board:${user.id}`, 60, 3600, new Date()))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const params = new URL(req.url).searchParams;
  const since = params.get("since") ? new Date(params.get("since") as string) : undefined;
  // The popup shows the newest few; older notices are on the board's Notices page.
  const limit = Math.min(MAX_NOTICES, Number(params.get("limit") ?? MAX_NOTICES));
  const [result, updatedAt] = await Promise.all([
    listNotices(db, {
      since: since && !Number.isNaN(since.getTime()) ? since : undefined,
      pageSize: Number.isFinite(limit) && limit > 0 ? limit : MAX_NOTICES,
    }),
    lastSyncedAt(db),
  ]);
  // The extension asks every 10 minutes; its browser answers repeats from cache, which keeps them off Vercel's CPU.
  return Response.json(
    { updatedAt, items: result.items, total: result.total },
    { headers: { "Cache-Control": "private, max-age=1800" } },
  );
}
