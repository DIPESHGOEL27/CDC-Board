// Personalized "My" hub builder: enriches interview shortlists with Intraday venues & Day labels,
// restricts personal Intraday matches to verified interview shortlists, keeps only applied/shortlisted forms,
// and removes redundant "Not on these lists" tests from upcoming sessions.

import type { ActionNotice, NoticeAction } from "@/lib/actions/extract";
import { buildTodos, type Todo } from "@/lib/actions/todos";
import type { BoardJob } from "@/lib/board";
import { intradayDayLabel, type CompanyDriveLabel } from "@/lib/companies/labels";
import type { IntradaySheet, MissingList, MyShortlist } from "@/lib/rooms/store";
import { companyNameKey, sameCompany, sameCompanyName, sameProfile } from "@/lib/schedule/match";
import type { ScheduleDay } from "@/lib/schedule/merge";

export type EnrichedShortlist = MyShortlist & {
  day: string | null;
  intraday: { mode: string; reportingRoom: string; allottedRooms: string; profile: string; day: string } | null;
};

export type MyIntradayRow = {
  noticeKey: string;
  day: string;
  mode: string;
  company: string;
  profile: string;
  reportingRoom: string;
  allottedRooms: string;
  relation: "shortlisted";
};

export type MyFeed = {
  shortlists: EnrichedShortlist[];
  intradayMine: MyIntradayRow[];
  forms: (Todo & { shortlistPref?: boolean })[];
};

const HOUR_MS = 3_600_000;
const MISSING_BEFORE_MS = 6 * HOUR_MS;
const MISSING_AFTER_MS = 36 * HOUR_MS;

function matchKnownName(rawName: string, firms: { name: string; key: string }[]): string | null {
  const k = companyNameKey(rawName);
  if (!k) return null;
  const exact = firms.find((f) => f.key === k || sameCompanyName(rawName, f.name));
  if (exact) return exact.name;
  const prefix = firms.filter((f) => sameCompany(rawName, f.name) || sameCompany(f.name, rawName));
  return prefix.length === 1 ? prefix[0].name : null;
}

export function buildMyFeed({
  jobs,
  shortlists,
  intraday,
  actionNotices,
  actions,
  done,
  labels,
  now,
}: {
  jobs: BoardJob[];
  shortlists: MyShortlist[];
  intraday: IntradaySheet[];
  actionNotices: Pick<ActionNotice, "noticeKey" | "text">[];
  actions: NoticeAction[];
  done: Map<string, Date>;
  labels: Map<string, CompanyDriveLabel>;
  now: Date;
}): MyFeed {
  const uniqueFirms = (names: string[]) => {
    const map = new Map<string, { name: string; key: string }>();
    for (const n of names) {
      const key = companyNameKey(n);
      if (key && !map.has(key)) map.set(key, { name: n, key });
    }
    return [...map.values()];
  };

  const shortlistedFirms = uniqueFirms(shortlists.map((s) => s.company));

  const labelFor = (company: string): CompanyDriveLabel | undefined => {
    const k = companyNameKey(company);
    if (k && labels.has(k)) return labels.get(k);
    for (const [lk, lv] of labels) {
      if (k && (lk.startsWith(k) || k.startsWith(lk))) return lv;
    }
    return undefined;
  };

  const findIntradayFor = (company: string, role: string) => {
    for (const sheet of intraday) {
      const sameFirm = sheet.entries.filter(
        (e) => sameCompanyName(e.company, company) || sameCompany(e.company, company) || sameCompany(company, e.company),
      );
      if (!sameFirm.length) continue;
      const hit = (role && sameFirm.length > 1 && sameFirm.find((e) => e.profile && sameProfile(role, e.profile))) || sameFirm[0];
      return {
        mode: hit.mode,
        reportingRoom: hit.reportingRoom,
        allottedRooms: hit.allottedRooms,
        profile: hit.profile,
        day: intradayDayLabel(sheet),
      };
    }
    return null;
  };

  const enrichedShortlists: EnrichedShortlist[] = shortlists
    .map((s) => {
      const iv = findIntradayFor(s.company, s.role);
      const lbl = labelFor(s.company);
      return { ...s, day: iv?.day ?? lbl?.day ?? null, intraday: iv };
    })
    .sort((a, b) => Number(Boolean(b.intraday)) - Number(Boolean(a.intraday)) || (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));

  // Require a matching interview shortlist before treating an Intraday row as the student's own.
  const intradayMine: MyIntradayRow[] = [];
  for (const sheet of intraday) {
    const day = intradayDayLabel(sheet);
    for (const row of sheet.entries) {
      if (!matchKnownName(row.company, shortlistedFirms)) continue;
      intradayMine.push({
        noticeKey: sheet.noticeKey,
        day,
        mode: row.mode,
        company: row.company,
        profile: row.profile,
        reportingRoom: row.reportingRoom,
        allottedRooms: row.allottedRooms,
        relation: "shortlisted",
      });
    }
  }

  const noticeTextByKey = new Map(actionNotices.map((n) => [n.noticeKey, n.text]));
  const actionNoticeByKey = new Map(actions.map((a) => [a.key, a.noticeKey]));
  const todos = buildTodos(actions, jobs, done, now);
  const myForms = todos.flatMap((t): (Todo & { shortlistPref?: boolean })[] => {
    if (t.relevance === "applied") return [t];
    const isCdcPref =
      shortlists.length > 0 &&
      /shortlist(?:ed)?[^.\n]{0,50}multiple/i.test(noticeTextByKey.get(actionNoticeByKey.get(t.key) ?? "") ?? t.company);
    if (isCdcPref) return [{ ...t, relevance: "applied", shortlistPref: true }];
    return [];
  });

  return {
    shortlists: enrichedShortlists,
    intradayMine,
    forms: myForms,
  };
}

/** Removes tests already shown under "Not on these lists" so the student isn't shown rejected tests below. */
export function filterScheduleForMine(days: ScheduleDay[], missing: MissingList[]): ScheduleDay[] {
  if (!missing.length) return days;
  const targets = missing.map((m) => ({
    company: m.what.replace(/\s+(test|interview)$/i, "").trim(),
    postedMs: m.postedAt ? new Date(m.postedAt).getTime() : null,
  }));
  return days
    .map((d) => ({
      ...d,
      sessions: d.sessions.filter((s) => {
        if (s.kind !== "test") return true;
        const startMs = s.start.getTime();
        return !targets.some((t) => {
          const same = sameCompanyName(t.company, s.company) || sameCompany(t.company, s.company) || sameCompany(s.company, t.company);
          if (!same) return false;
          if (t.postedMs == null) return true;
          return startMs >= t.postedMs - MISSING_BEFORE_MS && startMs <= t.postedMs + MISSING_AFTER_MS;
        });
      }),
    }))
    .filter((d) => d.sessions.length > 0);
}
