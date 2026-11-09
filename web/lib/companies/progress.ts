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

export type Stage = "cv" | "ppt" | "test_shortlist" | "test" | "interview_shortlist" | "offers";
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

export type CompanyProgress = {
  key: string;
  name: string;
  profiles: string[];
  jobKeys: string[];
  phase: Phase;
  you: You;
  steps: Step[];
  /** The latest moment anything happened or is set to happen, for sorting. */
  lastAt: string;
};

const MAX_TEXT = 3_000; // the stage is in a notice's first lines
// "has extended the offer", "final selection", "Following candidate has been selected by Tiger Analytics".
const OFFERS =
  /\b(?:extended\s{1,3}(?:the\s{1,3}|an\s{1,3})?offers?|final\s{1,3}(?:selections?|results?|list)|offers?\s{1,3}(?:have|has)\s{1,3}been\s{1,3}(?:made|rolled\s{1,3}out|extended)|(?:has|have)\s{1,3}been\s{1,3}selected\s{1,3}by)\b/i;
const INTERVIEW_SHORTLIST = /\bshortlist(?:ed)?\b[^.\n]{0,60}\binterview|\binterview\b[^.\n]{0,40}\bshortlist/i;
const TEST_SHORTLIST = /\btest\s{1,3}shortlists?\b|\bshortlist(?:s|ed)?\b[^.\n]{0,80}\b(?:assessment|test)\b/i;
const ROOM_LIST = /\broom[\s-]{0,3}(?:allocation|allotment)/i;
const TEST_SESSION_REACH_MS = 24 * 60 * 60 * 1000; // a room notice within a day of a scheduled test is that test
const SHORTLIST_TO_TEST_MS = 24 * 60 * 60 * 1000; // a test shortlist's test is held within about a day
const BEFORE_CV_MS = 2 * 24 * 60 * 60 * 1000; // a PPT can come shortly before the CV window opens
const ROOM_TO_TEST_MS = 3 * 60 * 60 * 1000; // a room list comes out shortly before its test

const PHASE_RANK: Record<Phase, number> = { cv_closed: 0, cv_open: 1, test_done: 2, test_upcoming: 3, interviews: 4, offers: 5 };

// Notices name companies as ERP does ("ITC LIMITED" isn't ITC Infotech); the schedule uses CDC's short names ("CARS 24").
const sameFirmInNotice = (noticeCompany: string, company: string) => sameCompanyName(noticeCompany, company);
const sameFirmInSchedule = (scheduleCompany: string, company: string) =>
  sameCompanyName(scheduleCompany, company) || sameCompany(scheduleCompany, company);

function stageOfNotice(n: ProgressNotice): Stage | null {
  const text = n.text.slice(0, MAX_TEXT);
  if (OFFERS.test(text)) return /\bppo\b/i.test(n.category) ? null : "offers";
  if (INTERVIEW_SHORTLIST.test(text)) return "interview_shortlist";
  if (TEST_SHORTLIST.test(text)) return "test_shortlist";
  if (ROOM_LIST.test(text)) return "test";
  return null;
}

function phaseOf(steps: Step[], jobs: BoardJob[], now: number): Phase {
  const has = (stage: Stage, past?: boolean) => steps.some((s) => s.stage === stage && (past === undefined || s.past === past));
  if (has("offers")) return "offers";
  if (has("interview_shortlist")) return "interviews";
  if (has("test", false)) return "test_upcoming";
  if (has("test", true)) return "test_done";
  const shortlist = steps.filter((s) => s.stage === "test_shortlist").at(-1);
  if (shortlist) return now - new Date(shortlist.at).getTime() > SHORTLIST_TO_TEST_MS ? "test_done" : "test_upcoming";
  return jobs.some((j) => j.status === "open" || j.status === "upcoming") ? "cv_open" : "cv_closed";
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
    for (const s of mine) {
      steps.push({ stage: s.kind === "ppt" ? "ppt" : "test", at: s.start.toISOString(), past: s.end.getTime() <= t, noticeKey: null });
    }
    const testTimes = mine.filter((s) => s.kind === "test").map((s) => s.start.getTime());

    for (const n of notices) {
      if (!n.noticeAt || n.noticeAt.getTime() < since || !sameFirmInNotice(n.company, name)) continue;
      const stage = stageOfNotice(n);
      if (!stage) continue;
      const when = n.noticeAt.getTime();
      // Interviews and offers come after applications close; one posted before is another process's.
      const cvClosesAt = cvEnd ? new Date(cvEnd).getTime() : -Infinity;
      if ((stage === "interview_shortlist" || stage === "offers") && when < cvClosesAt) continue;
      // A room list belongs to a test the schedule already shows.
      if (stage === "test" && testTimes.some((start) => Math.abs(start - when) <= TEST_SESSION_REACH_MS)) continue;
      // A test known only from its room list happens a few hours after the list.
      const past = stage === "test" ? when + ROOM_TO_TEST_MS <= t : when <= t;
      steps.push({ stage, at: n.noticeAt.toISOString(), past, noticeKey: n.noticeKey });
    }

    steps.sort((a, b) => a.at.localeCompare(b.at));
    list.push({
      key,
      name,
      profiles: [...new Set(companyJobs.map((j) => j.profile).filter(Boolean))],
      jobKeys: companyJobs.map((j) => j.jobKey),
      phase: phaseOf(steps, companyJobs, t),
      you: youAt(companyJobs),
      steps,
      lastAt: steps.at(-1)?.at ?? "",
    });
  }
  return list.sort((a, b) => b.lastAt.localeCompare(a.lastAt) || PHASE_RANK[b.phase] - PHASE_RANK[a.phase]);
}
