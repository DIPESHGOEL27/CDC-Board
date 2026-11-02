import { count, eq } from "drizzle-orm";
import { countNewNotices, lastSyncedAt, listJobs, listNotices, listScheduleNotices } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { apikey } from "@/lib/db/schema";
import { mergeSchedules } from "@/lib/schedule/merge";
import { requireUser } from "@/lib/session";
import { HomeView } from "./HomeView";

export const dynamic = "force-dynamic";
const DAY_MS = 24 * 60 * 60 * 1000;

export default async function BoardPage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const [jobs, latest, newNotices, syncedAt, [keys], scheduleNotices] = await Promise.all([
    listJobs(db, user.id, now),
    listNotices(db, { pageSize: 8 }),
    countNewNotices(db, new Date(now.getTime() - DAY_MS)),
    lastSyncedAt(db),
    db.select({ n: count() }).from(apikey).where(eq(apikey.referenceId, user.id)),
    listScheduleNotices(db, now),
  ]);

  return (
    <HomeView
      jobs={jobs}
      notices={latest.items}
      newNotices={newNotices}
      schedule={mergeSchedules(scheduleNotices)}
      syncedAt={syncedAt}
      hasExtension={keys.n > 0}
      now={now}
    />
  );
}
