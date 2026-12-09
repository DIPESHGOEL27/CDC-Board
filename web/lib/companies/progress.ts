// Where each company's hiring process stands this season, read from the board's jobs, CDC's schedule and its notices:
// CV submission, test shortlist, test, interview shortlist, offers. Plain data: it crosses to the browser.
//
// CDC's wording, from its notices: "PFA the test shortlist for the Assessment of NAVI …", "PFA the test room allocation
// for …", "PFB the shortlist for the Interview round of JSW Group", "Walmart has extended the offer to the following
// students". Offers under the PPO category are internship conversions, not this season's results.

import type { BoardJob } from "@/lib/board";
import { companyNameKey, sameCompany, sameCompanyName } from "@/lib/schedule/match";
import type { ScheduleEvent } from "@/lib/schedule/parse";

export type ProgressNotice = { noticeKey: string; company: string; category: string; text: string; noticeAt: Date | null };

export type Stage = "cv" | "ppt" | "test_shortlist" | "test" | "round2_shortlist" | "round2" | "interview_shortlist" | "offers";
export type Step = { stage: Stage; at: string; past: boolean; noticeKey: string | null };

/**
 * The furthest the company has got: cv_open, cv_closed (waiting for a shortlist), test_upcoming, test_done (waiting for
 * interviews or results), interviews (interview shortlist out), offers (results out).
 */
export type Phase = "cv_open" | "cv_closed" | "test_upcoming" | "test_done" | "interviews" | "offers";
/**
 * The student at this company: applied to a job, marked it not interested, can still apply, ERP doesn't show them its
 * jobs, or didn't apply.
 */
export type You = "applied" | "not_interested" | "open_to_you" | "not_for_you" | "not_applied" | null;

/**
 * One stage on a company's track: done, open (CV submission now), upcoming (scheduled), waiting (not yet), or skipped
 * (a later stage happened without it, e.g. straight to interviews).
 */
export type TrackState = "done" | "open" | "upcoming" | "waiting" | "skipped";
export type TrackStep = { stage: Stage; state: TrackState; at: string | null };

export type CompanyProgress = {
  key: string;
  name: string;
  profiles: string[];
  jobKeys: string[];
  phase: Phase;
  you: You;
  steps: Step[];
  /** Every stage in hiring order, as far as it has got: PPT and round 2 only when the company has them. */
  track: TrackStep[];
  /** The first stage not done yet (open, upcoming or waiting); null when results are out. */
  next: TrackStep | null;
  /** The latest moment anything happened or is set to happen, for sorting. */
  lastAt: string;
};

const MAX_TEXT = 3_000; // the stage is in a notice's first lines
// "has extended the offer", "final selection", "Following candidate has been selected by Tiger Analytics".
const OFFERS =
  /\b(?:extended\s{1,3}(?:the\s{1,3}|an\s{1,3})?offers?|final\s{1,3}(?:selections?|results?|list)|offers?\s{1,3}(?:have|has)\s{1,3}been\s{1,3}(?:made|rolled\s{1,3}out|extended)|(?:has|have)\s{1,3}been\s{1,3}selected\s{1,3}by)\b/i;
const INTERVIEW_SHORTLIST = /\bshortlist(?:ed)?\b[^.\n]{0,60}\binterview|\binterview\b[^.\n]{0,40}\bshortlist/i;
const TEST_SHORTLIST =
  /\btest\s{1,3}shortlists?\b|\btask\s{1,3}shortlists?\b|\bshortlist(?:s|ed)?\b[^.\n]{0,80}\b(?:assessment|test|coding\s+round|ai\s+assessment|online\s+assessment|further\s+process)\b|\bhirevue\s+assessment\b/i;
const MULTI_COMPANY = /^multiple\s+compan/i;
const ROOM_LIST = /\broom[\s-]{0,3}(?:allocation|allotment)/i;
// "the Assessment (Round 2) of Commonwealth Bank of Australia", "Round-II", "second round", "2nd assessment".
const ROUND2 = /\bround[\s-]{0,3}(?:2|ii|two)\b|\b(?:second|2nd)\s{1,3}(?:round|assessment|test)\b/i;
const TEST_SESSION_REACH_MS = 24 * 60 * 60 * 1000; // a room notice within a day of a scheduled test is that test
const SHORTLIST_TO_TEST_MS = 24 * 60 * 60 * 1000; // a test shortlist's test is held within about a day
const BEFORE_CV_MS = 2 * 24 * 60 * 60 * 1000; // a PPT can come shortly before the CV window opens
const ROOM_TO_TEST_MS = 3 * 60 * 60 * 1000; // a room list comes out shortly before its test

const PHASE_RANK: Record<Phase, number> = { cv_closed: 0, cv_open: 1, test_done: 2, test_upcoming: 3, interviews: 4, offers: 5 };

// Notices name companies as ERP does ("ITC LIMITED" isn't ITC Infotech), so they match on companyNameKey exactly;
// the schedule uses CDC's short names ("CARS 24").
const sameFirmInSchedule = (scheduleCompany: string, company: string) =>
  sameCompanyName(scheduleCompany, company) || sameCompany(scheduleCompany, company);

function stageOfNotice(n: ProgressNotice): Stage | null {
  const text = n.text.slice(0, MAX_TEXT);
  if (OFFERS.test(text)) return /\bppo\b/i.test(n.category) ? null : "offers";
  if (INTERVIEW_SHORTLIST.test(text)) return "interview_shortlist";
  // Whichever the notice is about comes first: "PFA the test room allocation of shortlisted candidates…" is a room list,
  // "PFA the test shortlist… The room allocation will be released shortly" a shortlist.
  const shortlistAt = text.search(TEST_SHORTLIST);
  const roomListAt = text.search(ROOM_LIST);
  const round2 = ROUND2.test(text);
  if (roomListAt >= 0 && (shortlistAt < 0 || roomListAt < shortlistAt)) return round2 ? "round2" : "test";
  if (shortlistAt >= 0) return round2 ? "round2_shortlist" : "test_shortlist";
  if (/\bextended\s{1,3}shortlists?\b/i.test(text)) return "interview_shortlist";
  if (MULTI_COMPANY.test(n.company) && /\bshort?lists?\b/i.test(text) && /\bshortlist\b/i.test(n.category)) {
    return "interview_shortlist";
  }
  if (/\bshortlist\b/i.test(n.category) && /\d{2}[A-Z]{2}[0-9A-Z]{5}/.test(text)) return "interview_shortlist";
  return null;
}

/** Company names in "PFA the shortlist for MULTIPLE COMPANIES ... 1.Brevan Howard 2.ITC ...". */
function listedNoticeCompanies(n: ProgressNotice): string[] {
  if (!MULTI_COMPANY.test(n.company)) return [n.company];
  if (/cv\s+submission|date\s+extension/i.test(n.category)) return [];
  const text = n.text.slice(0, MAX_TEXT).replace(/\bCDC,\s*IIT\s*Kharagpur\b.*$/i, "");
  const parts = text.split(/\b\d{1,2}[.)]\s*/).slice(1);
  return parts.map((p) => p.replace(/\([^()]*\)/g, "").trim()).filter((p) => p.length >= 2 && p.length <= 80);
}

const isTest = (stage: Stage) => stage === "test" || stage === "round2";
const isShortlist = (stage: Stage) => stage === "test_shortlist" || stage === "round2_shortlist";

function phaseOf(steps: Step[], jobs: BoardJob[], now: number): Phase {
  const has = (stage: Stage) => steps.some((s) => s.stage === stage);
  const hasTest = (past: boolean) => steps.some((s) => isTest(s.stage) && s.past === past);
  if (has("offers")) return "offers";
  if (has("interview_shortlist")) return "interviews";
  if (hasTest(false)) return "test_upcoming";
  if (hasTest(true)) return "test_done";
  const shortlist = steps.filter((s) => isShortlist(s.stage)).at(-1);
  if (shortlist) return now - new Date(shortlist.at).getTime() > SHORTLIST_TO_TEST_MS ? "test_done" : "test_upcoming";
  return jobs.some((j) => j.status === "open" || j.status === "upcoming") ? "cv_open" : "cv_closed";
}

// Hiring order. PPT, a separate test shortlist and round 2 show only when the company has them; the rest always do.
const ORDER: Stage[] = ["ppt", "cv", "test_shortlist", "test", "round2_shortlist", "round2", "interview_shortlist", "offers"];
const ALWAYS = new Set<Stage>(["cv", "test", "interview_shortlist", "offers"]);

function trackOf(steps: Step[], jobs: BoardJob[]): TrackStep[] {
  const cvOpen = jobs.some((j) => j.status === "open" || j.status === "upcoming");
  const seen = ORDER.map((stage): TrackStep | null => {
    const mine = steps.filter((s) => s.stage === stage);
    const done = mine.filter((s) => s.past).at(-1);
    const coming = mine.find((s) => !s.past);
    if (stage === "cv" && cvOpen) return { stage, state: "open", at: coming?.at ?? done?.at ?? null };
    if (coming) return { stage, state: "upcoming", at: coming.at };
    if (done) return { stage, state: "done", at: done.at };
    return null;
  });
  const furthest = seen.reduce((last, step, i) => (step ? i : last), -1);
  return seen.flatMap((step, i): TrackStep[] => {
    if (step) return [step];
    if (!ALWAYS.has(ORDER[i])) return [];
    return [{ stage: ORDER[i], state: i < furthest ? "skipped" : "waiting", at: null }];
  });
}

function youAt(jobs: BoardJob[]): You {
  if (jobs.some((j) => j.applied || j.mark === "applied")) return "applied";
  if (jobs.some((j) => j.mark === "not_interested")) return "not_interested";
  if (jobs.some((j) => (j.status === "open" || j.status === "upcoming") && j.forMe !== false)) return "open_to_you";
  if (jobs.every((j) => j.forMe === false)) return "not_for_you";
  if (jobs.some((j) => j.forMe === true)) return "not_applied";
  return null;
}

/** The furthest stage of every company with jobs on the board, most recently active first. */
export function companyProgress({
  jobs,
  notices,
  sessions,
  now,
}: {
  jobs: BoardJob[];
  notices: ProgressNotice[];
  sessions: ScheduleEvent[];
  now: Date;
}): CompanyProgress[] {
  const t = now.getTime();
  const groups = new Map<string, BoardJob[]>();
  for (const j of jobs) {
    const key = companyNameKey(j.company) || j.company.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), j]);
  }
  // Each notice's company key once, not once per company: this runs on every By-company view.
  const noticesByFirm = new Map<string, ProgressNotice[]>();
  const groupEntries = [...groups.entries()].map(([key, companyJobs]) => ({
    key,
    name: companyJobs[0].company,
    profiles: [...new Set(companyJobs.map((j) => j.profile).filter(Boolean))],
  }));
  const attachNotice = (firmKey: string, n: ProgressNotice) => {
    noticesByFirm.set(firmKey, [...(noticesByFirm.get(firmKey) ?? []), n]);
  };
  for (const n of notices) {
    for (const listedName of listedNoticeCompanies(n)) {
      const exactKey = companyNameKey(listedName);
      if (!exactKey) continue;
      if (groups.has(exactKey)) {
        attachNotice(exactKey, n);
        continue;
      }
      // Fallback for CDC's short names in "MULTIPLE COMPANIES" ("Zanskar" -> "Zanskar Research LLP") when no exact
      // key matches, and profile-disambiguated names ("ACCENTURE AEH" -> "Accenture Solutions" via profile text).
      if (MULTI_COMPANY.test(n.company)) {
        const prefixMatches = groupEntries.filter((g) => sameCompany(listedName, g.name));
        if (prefixMatches.length === 1) {
          attachNotice(prefixMatches[0].key, n);
          continue;
        }
      }
      const lowerText = n.text.toLowerCase();
      const reverseMatches = groupEntries.filter(
        (g) => (sameCompany(listedName, g.name) || sameCompany(g.name, listedName)) && g.profiles.some((p) => lowerText.includes(p.toLowerCase())),
      );
      if (reverseMatches.length === 1) attachNotice(reverseMatches[0].key, n);
    }
  }

  const list: CompanyProgress[] = [];
  for (const [key, companyJobs] of groups) {
    const name = companyJobs[0].company;
    const steps: Step[] = [];

    // The process starts with the latest CV window; earlier notices were for other roles.
    const starts = companyJobs.map((j) => j.resumeStart).filter((s): s is string => Boolean(s)).sort();
    const since = starts.length ? new Date(starts[starts.length - 1]).getTime() - BEFORE_CV_MS : -Infinity;
    const ends = companyJobs.map((j) => j.resumeEnd).filter((e): e is string => Boolean(e)).sort();
    const cvEnd = ends.at(-1);
    if (cvEnd) steps.push({ stage: "cv", at: cvEnd, past: new Date(cvEnd).getTime() <= t, noticeKey: null });

    const mine = sessions.filter((s) => s.start.getTime() >= since && sameFirmInSchedule(s.company, name));
    const scheduledTests: { step: Step; start: number }[] = [];
    for (const s of mine) {
      if (s.kind === "test" && /\bppt\b/i.test(s.note ?? "")) {
        steps.push({ stage: "ppt", at: s.start.toISOString(), past: s.end.getTime() <= t, noticeKey: null });
      }
      const stage: Stage = s.kind === "ppt" ? "ppt" : ROUND2.test(`${s.profile ?? ""} ${s.note ?? ""}`) ? "round2" : "test";
      const step: Step = { stage, at: s.start.toISOString(), past: s.end.getTime() <= t, noticeKey: null };
      steps.push(step);
      if (s.kind === "test") scheduledTests.push({ step, start: s.start.getTime() });
    }

    for (const n of noticesByFirm.get(key) ?? []) {
      if (!n.noticeAt || n.noticeAt.getTime() < since) continue;
      const stage = stageOfNotice(n);
      if (!stage) continue;
      const when = n.noticeAt.getTime();
      // Interviews and offers come after applications close; one posted before is another process's.
      const cvClosesAt = cvEnd ? new Date(cvEnd).getTime() : -Infinity;
      if ((stage === "interview_shortlist" || stage === "offers") && when < cvClosesAt) continue;
      // A room list belongs to a test the schedule already shows; a round 2 one says which round that test is.
      const scheduled = isTest(stage) ? scheduledTests.filter((s) => Math.abs(s.start - when) <= TEST_SESSION_REACH_MS) : [];
      if (scheduled.length) {
        if (stage === "round2") scheduled.sort((a, b) => Math.abs(a.start - when) - Math.abs(b.start - when))[0].step.stage = "round2";
        continue;
      }
      // A test known only from its room list happens a few hours after the list.
      const past = isTest(stage) ? when + ROOM_TO_TEST_MS <= t : when <= t;
      steps.push({ stage, at: n.noticeAt.toISOString(), past, noticeKey: n.noticeKey });
    }

    steps.sort((a, b) => a.at.localeCompare(b.at));
    const track = trackOf(steps, companyJobs);
    list.push({
      key,
      name,
      profiles: [...new Set(companyJobs.map((j) => j.profile).filter(Boolean))],
      jobKeys: companyJobs.map((j) => j.jobKey),
      phase: phaseOf(steps, companyJobs, t),
      you: youAt(companyJobs),
      steps,
      track,
      next: track.find((s) => s.state === "open" || s.state === "upcoming" || s.state === "waiting") ?? null,
      lastAt: steps.at(-1)?.at ?? "",
    });
  }
  return list.sort((a, b) => b.lastAt.localeCompare(a.lastAt) || PHASE_RANK[b.phase] - PHASE_RANK[a.phase]);
}
