import { after } from "next/server";
import { getDb } from "@/lib/db/client";
import { pushSubscriptions } from "@/lib/db/schema";
import { isPushServiceEndpoint } from "@/lib/push-prefs";
import { deliverRoomAlerts, roomNoticesForUser } from "@/lib/rooms/store";
import { requireReader } from "@/lib/session";

type Body = {
  subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  kind?: "web" | "extension";
};

/** Website (session) or extension (API key) registers a Web Push subscription. */
export async function POST(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;

  const body = (await req.json().catch(() => ({}))) as Body;
  const endpoint = body.subscription?.endpoint ?? "";
  const { p256dh = "", auth = "" } = body.subscription?.keys ?? {};
  const kind = body.kind === "extension" ? "extension" : "web";
  if (!isPushServiceEndpoint(endpoint) || !p256dh || !auth) {
    return Response.json({ ok: false, error: "invalid subscription" }, { status: 400 });
  }

  const db = getDb();
  await db
    .insert(pushSubscriptions)
    .values({ userId: user.id, endpoint, p256dh, auth, kind })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: user.id, p256dh, auth, kind, failureCount: 0 } });
  // Alerts just turned on: a room list already out for them sends their room now (sent records stop repeats).
  if (kind === "web") {
    after(async () => {
      const now = new Date();
      for (const noticeKey of await roomNoticesForUser(db, user.id, now)) await deliverRoomAlerts(db, noticeKey, now);
    });
  }
  return Response.json({ ok: true });
}
