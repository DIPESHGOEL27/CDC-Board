import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { apikey } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/session";

/** "Revoke all my extension keys" from the website (e.g. a lost laptop). */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const removed = await getDb().delete(apikey).where(eq(apikey.referenceId, user.id)).returning({ id: apikey.id });
  return Response.json({ ok: true, revoked: removed.length });
}
