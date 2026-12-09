import { and, count, eq } from "drizzle-orm";
import { extractActionsCached } from "@/lib/actions/extract";
import { buildTodos } from "@/lib/actions/todos";
import { countNewNotices, lastSyncedAt, listActionNotices, listJobs, listNotices } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { actionDone, apikey, pushSubscriptions } from "@/lib/db/schema";
import { buildAgenda } from "@/lib/home/agenda";
import { attachTestLinks, linkAskSessions } from "@/lib/home/test-links";
import { effectiveApplied, listPreferences, preferenceCompanies } from "@/lib/jobs/preferences";
import { roomsForUser } from "@/lib/rooms/store";
import { loadSchedule } from "@/lib/schedule/load";
import { requireUser } from "@/lib/session";
import { linkReports, testLinkKey } from "@/lib/tests/links";
import { HomeView } from "./HomeView";

export const dynamic = "force-dynamic";
const DAY_MS = 24 * 60 * 60 * 1000;

export default async function BoardPage() {
  const user = await requireUser();
  const db = getDb();
  const now = new Date();
  const [jobs, latest, newNotices, syncedAt, [keys], schedule, actionNotices, ticked, mine, [alerts], preferences] = await Promise.all([
    listJobs(db, user.id, now, { slim: true }),
    listNotices(db, { pageSize: 8 }),
    countNewNotices(db, new Date(now.getTime() - DAY_MS)),
    lastSyncedAt(db),
    db.select({ n: count() }).from(apikey).where(eq(apikey.referenceId, user.id)),
    loadSchedule(db, now),
    listActionNotices(db, now),
    db.select({ key: actionDone.actionKey, at: actionDone.doneAt }).from(actionDone).where(eq(actionDone.userId, user.id)),
    roomsForUser(db, user.id, now),
    db.select({ n: count() }).from(pushSubscriptions).where(and(eq(pushSubscriptions.userId, user.id), eq(pushSubscriptions.kind, "web"))),
    listPreferences(db, user.id),
  ]);
  const actions = extractActionsCached(actionNotices);
  const actionNoticeByKey = new Map(actions.map((a) => [a.key, a.noticeKey]));
  const noticeTextByKey = new Map(actionNotices.map((n) => [n.noticeKey, n.text]));
  const todos = buildTodos(actions, jobs, new Map(ticked.map((t) => [t.key, t.at])), now).map((t) => {
    if (
      !t.relevance &&
      mine.shortlists.length > 0 &&
      /shortlist(?:ed)?[^.\n]{0,50}multiple/i.test(noticeTextByKey.get(actionNoticeByKey.get(t.key) ?? "") ?? t.company)
    ) {
      return { ...t, relevance: "applied" as const };
    }
    return t;
  });
  const planned = buildAgenda({
    schedule: schedule.days,
    jobs,
    todos,
    rooms: mine.rooms,
    missing: mine.missing,
    shortlists: mine.shortlists,
    now,
  });
  // Today's tests ask "Got your test link?", with how many others got theirs.
  const asking = linkAskSessions(planned, now).map((s) => testLinkKey(s.company, s.startsAt));
  const agenda = attachTestLinks(planned, await linkReports(db, user.id, asking), actions, now);
  const applied = jobs.filter((j) => j.applied || j.mark === "applied");
  const appliedEffective = effectiveApplied(applied, { preferenceCompanies: new Set(preferenceCompanies(actions)), preferences });

  return (
    <HomeView
      jobs={jobs}
      notices={latest.items}
      newNotices={newNotices}
      appliedEffective={appliedEffective}
      agenda={agenda}
      hasRoll={mine.roll !== null}
      syncedAt={syncedAt}
      hasExtension={keys.n > 0}
      hasAlerts={alerts.n > 0}
      now={now}
    />
  );
}
