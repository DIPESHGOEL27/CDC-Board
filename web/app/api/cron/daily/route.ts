import { lt } from "drizzle-orm";
import { pruneBroadcastSlots } from "@/lib/alerts/broadcasts";
import { deliverEvents } from "@/lib/alerts/deliver";
import { findDueActionReminders } from "@/lib/actions/reminders";
import { findDueReminders } from "@/lib/alerts/reminders";
import { getDb } from "@/lib/db/client";
import { events, rateLimits, uploads } from "@/lib/db/schema";
import { cleanupRooms } from "@/lib/rooms/store";
import { pruneLinkReports } from "@/lib/tests/links";

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 60;

/** Once-a-day backstop (Hobby limit): deadline reminders nobody's check-in triggered, plus pruning. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const now = new Date();
  const reminders = [...(await findDueReminders(db, now)), ...(await findDueActionReminders(db, now))];
  const delivery = await deliverEvents(db, reminders, false, now);

  const cutoff = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
  await db.delete(events).where(lt(events.createdAt, cutoff));
  await db.delete(uploads).where(lt(uploads.receivedAt, cutoff));
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now.getTime() - DAY_MS)));
  await cleanupRooms(db, now);
  await pruneLinkReports(db, now);
  await pruneBroadcastSlots(db, now);

  return Response.json({ ok: true, reminders: reminders.length, ...delivery });
}
