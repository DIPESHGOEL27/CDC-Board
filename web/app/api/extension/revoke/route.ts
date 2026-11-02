import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { apikey, erpApplications } from "@/lib/db/schema";
import { requireApiKeyUser } from "@/lib/session";

/** Called by the extension on Disconnect: deletes the calling key and the applied list it sent. */
export async function POST(req: Request) {
  const caller = await requireApiKeyUser(req);
  if (caller instanceof Response) return caller;
  await getDb().transaction(async (tx) => {
    await tx.delete(erpApplications).where(eq(erpApplications.userId, caller.id));
    await tx.delete(apikey).where(eq(apikey.id, caller.keyId));
  });
  return Response.json({ ok: true });
}
