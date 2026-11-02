import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { apikey, erpApplications } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/session";

/** "Revoke all my extension keys" from the website (e.g. a lost laptop); the applied list they sent goes too. */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const removed = await getDb().transaction(async (tx) => {
    await tx.delete(erpApplications).where(eq(erpApplications.userId, user.id));
    return tx.delete(apikey).where(eq(apikey.referenceId, user.id)).returning({ id: apikey.id });
  });
  return Response.json({ ok: true, revoked: removed.length });
}
