import type { NoticeAction } from "@/lib/actions/extract";
import { sameCompany, sameCompanyName } from "@/lib/schedule/match";
import { asksForLink, testLinkKey, type LinkReport } from "@/lib/tests/links";
import type { Agenda, AgendaSession } from "./agenda";

// The agenda's tests of the day ask "Got your test link?" (lib/tests/links.ts): with how many others got theirs, and
// CDC's form for students whose link didn't arrive ("Shortlisted candidates who have not received the test link are
// requested to fill out the following form") when its notice posted one.

const FORM_REACH_MS = 3 * 24 * 60 * 60 * 1000; // the form comes with the test's shortlist or room list, days at most

export type TestLink = { key: string; report: LinkReport; formUrl: string | null };

/** Today's tests on the student's agenda, except ones whose room list doesn't have them (not shortlisted). */
export function linkAskSessions(agenda: Agenda, now: Date): AgendaSession[] {
  return agenda.days
    .flatMap((d) => d.items)
    .filter((i): i is AgendaSession => i.kind === "session" && i.type === "test" && i.notListed === null && asksForLink(i.startsAt, now));
}

function missingLinkForm(session: AgendaSession, actions: NoticeAction[]): string | null {
  const start = new Date(session.startsAt).getTime();
  const forms = actions.filter(
    (a) =>
      a.onlyIfNoLink &&
      (sameCompanyName(a.company, session.company) || sameCompany(session.company, a.company)) &&
      a.postedAt !== null &&
      Math.abs(start - a.postedAt.getTime()) <= FORM_REACH_MS,
  );
  const latest = forms.sort((a, b) => (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0))[0];
  return latest?.url ?? null;
}

/** The agenda with each of today's tests carrying its link question. */
export function attachTestLinks(agenda: Agenda, reports: Map<string, LinkReport>, actions: NoticeAction[], now: Date): Agenda {
  const asking = new Set(linkAskSessions(agenda, now));
  return {
    ...agenda,
    days: agenda.days.map((d) => ({
      ...d,
      items: d.items.map((item) => {
        if (item.kind !== "session" || !asking.has(item)) return item;
        const key = testLinkKey(item.company, item.startsAt);
        const report = reports.get(key) ?? { got: 0, notYet: 0, mine: null };
        return { ...item, link: { key, report, formUrl: missingLinkForm(item, actions) } };
      }),
    })),
  };
}
