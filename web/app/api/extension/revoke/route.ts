import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { apikey } from "@/lib/db/schema";
import { requireApiKeyUser } from "@/lib/session";

/** Called by the extension on Disconnect: deletes the calling key. */
export async function POST(req: Request) {
  const caller = await requireApiKeyUser(req);
  if (caller instanceof Response) return caller;
  await getDb().delete(apikey).where(eq(apikey.id, caller.keyId));
  return Response.json({ ok: true });
}
