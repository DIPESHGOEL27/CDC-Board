import { count, eq } from "drizzle-orm";
import { extractActions } from "@/lib/actions/extract";
import { buildTodos } from "@/lib/actions/todos";
import { countNewNotices, lastSyncedAt, listActionNotices, listJobs, listNotices, listScheduleNotices } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { actionDone, apikey } from "@/lib/db/schema";
import { mergeSchedules } from "@/lib/schedule/merge";
import { requireUser } from "@/lib/session";
import { HomeView } from "./HomeView";

export const dynamic = "force-dynamic";
const DAY_MS = 24 * 60 * 60 * 1000;

export default async function BoardPage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const [jobs, latest, newNotices, syncedAt, [keys], scheduleNotices, actionNotices, ticked] = await Promise.all([
    listJobs(db, user.id, now),
    listNotices(db, { pageSize: 8 }),
    countNewNotices(db, new Date(now.getTime() - DAY_MS)),
    lastSyncedAt(db),
    db.select({ n: count() }).from(apikey).where(eq(apikey.referenceId, user.id)),
    listScheduleNotices(db, now),
    listActionNotices(db, now),
    db.select({ key: actionDone.actionKey, at: actionDone.doneAt }).from(actionDone).where(eq(actionDone.userId, user.id)),
  ]);
  const todos = buildTodos(extractActions(actionNotices), jobs, new Map(ticked.map((t) => [t.key, t.at])), now);

  return (
    <HomeView
      jobs={jobs}
      notices={latest.items}
      newNotices={newNotices}
      schedule={mergeSchedules(scheduleNotices)}
      todos={todos}
      syncedAt={syncedAt}
      hasExtension={keys.n > 0}
      now={now}
    />
  );
}
