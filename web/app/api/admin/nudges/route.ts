import { sendNudges } from "@/lib/admin/nudges";
import { getDb } from "@/lib/db/client";
import { requireAdmin } from "@/lib/session";

/** Sends the setup nudges the admin page previews (each student gets each kind once). */
export async function POST() {
  const admin = await requireAdmin();
  if (admin instanceof Response) return admin;
  return Response.json(await sendNudges(getDb(), new Date()));
}
