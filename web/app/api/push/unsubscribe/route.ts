import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { pushSubscriptions } from "@/lib/db/schema";
import { requireReader } from "@/lib/session";

export async function POST(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (!endpoint) return Response.json({ ok: false }, { status: 400 });
  await getDb()
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)));
  return Response.json({ ok: true });
}
