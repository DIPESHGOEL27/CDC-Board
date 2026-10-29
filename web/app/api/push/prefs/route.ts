import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { pushSubscriptions } from "@/lib/db/schema";
import { sanitizePrefs } from "@/lib/push-prefs";
import { requireReader } from "@/lib/session";

export async function GET(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const endpoint = new URL(req.url).searchParams.get("endpoint") ?? "";
  const [row] = await getDb()
    .select({ prefs: pushSubscriptions.prefs })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)));
  return row ? Response.json({ prefs: row.prefs }) : Response.json({ error: "not_found" }, { status: 404 });
}

export async function PUT(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => ({}))) as { endpoint?: string; prefs?: unknown };
  if (!body.endpoint) return Response.json({ ok: false }, { status: 400 });
  const prefs = sanitizePrefs(body.prefs);
  const rows = await getDb()
    .update(pushSubscriptions)
    .set({ prefs })
    .where(and(eq(pushSubscriptions.endpoint, body.endpoint), eq(pushSubscriptions.userId, user.id)))
    .returning({ id: pushSubscriptions.id });
  return Response.json({ ok: rows.length > 0, prefs }, { status: rows.length ? 200 : 404 });
}
