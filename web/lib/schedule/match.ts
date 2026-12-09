import type { BoardJob } from "@/lib/board";
import type { ScheduleEvent } from "./parse";

// Matches CDC's schedule ("[TEST] CAPITAL ONE (Profile: SDE 1)") to the student's jobs on the board, whose names come
// from ERP ("Capital One Services India Pvt. Ltd.", "Associate - BusinessAnalyst").

export type MatchJob = Pick<BoardJob, "jobKey" | "company" | "profile" | "applied" | "mark" | "sighted">;
/** applied: a job they applied to (on ERP or marked here); other-profile: applied there, another profile; eligible: shown on their ERP. */
export type SessionMatch = { level: "applied" | "other-profile" | "eligible" | null; job: MatchJob | null };

const LEGAL_WORDS = new Set(["private", "pvt", "ltd", "limited", "llp", "inc", "incorporated", "co", "corp", "corporation", "company", "india", "the"]);
// Words that name what a company does rather than who it is: "TREDENCE ANALYTICS" is ERP's "Tredence".
const GENERIC_WORDS = new Set(["analytics", "technologies", "technology", "tech", "solutions", "services", "systems", "labs", "consulting", "group", "global", "international"]);
const COMPANY_ALIASES: Record<string, string> = { jpmc: "jpmorgan", jpm: "jpmorgan", db: "deutschebank", arcfont: "arcfront" };
const PROFILE_ABBREVIATIONS: Record<string, string[]> = {
  sde: ["software", "development", "engineer"],
  swe: ["software", "engineer"],
  mts: ["member", "technical", "staff"],
  ba: ["business", "analyst"],
  ds: ["data", "scientist"],
  get: ["graduate", "engineer", "trainee"],
  apm: ["associate", "product", "manager"],
  pm: ["product", "manager"],
  ml: ["machine", "learning"],
};
// "SDE Test 2" is the second test for the SDE profile, not another profile.
const PROFILE_FILLER = new Set(["profile", "profiles", "test", "role", "roles", "of", "the", "and", "for", "in", "ii", "iii"]);

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
// "insights" → "insight"; "business" stays.
const singular = (word: string) => (word.length > 3 ? word.replace(/([^s])s$/, "$1") : word);
/** A company name's words that tell firms apart. Remembered per name; the array is shared, so callers only read it. */
function companyWords(name: string): readonly string[] {
  const known = nameWords.get(name);
  if (known) return known;
  const named = words(name).filter((w) => !LEGAL_WORDS.has(w)).map((w) => COMPANY_ALIASES[w] ?? w);
  const distinctive = named.filter((w) => !GENERIC_WORDS.has(w));
  const result = distinctive.length ? distinctive : named;
  if (nameWords.size >= MAX_NAME_KEYS) nameWords.clear();
  nameWords.set(name, result);
  return result;
}
const nameWords = new Map<string, readonly string[]>();

/** CDC's name starts the company's ("INDUS INSIGHT", "Indus Insights"), or does once spaces go ("CARS 24", "Cars24"). */
function startsName(short: readonly string[], long: readonly string[]): boolean {
  if (short.length <= long.length && short.every((w, i) => singular(w) === singular(long[i]))) return true;
  const joined = short.join("");
  let prefix = "";
  for (const w of long) {
    prefix += w;
    if (prefix === joined) return true;
    if (prefix.length > joined.length) return false;
  }
  return false;
}

export function sameCompany(scheduleName: string, company: string): boolean {
  const a = companyWords(scheduleName);
  const b = companyWords(company);
  // Only that way round: "ITC INFOTECH" in the schedule isn't a job at "ITC Limited".
  return a.length > 0 && b.length > 0 && startsName(a, b);
}

/**
 * Notices name a company as ERP's job list does, so the whole name must match (spacing, "&", plurals, legal and
 * generic words aside): "ITC LIMITED" is "ITC Limited", never "ITC Infotech India Limited".
 */
export function sameCompanyName(a: string, b: string): boolean {
  const x = companyNameKey(a);
  return x.length > 0 && x === companyNameKey(b);
}

/** The name sameCompanyName compares: "NAVI TECHNOLOGIES PVT LTD" and "Navi" are both "navi". */
export function companyNameKey(name: string): string {
  const known = nameKeys.get(name);
  if (known !== undefined) return known;
  const key = companyWords(name).filter((w) => w !== "and").map(singular).join("");
  // Pages compare the same few hundred names thousands of times per view; remembering them saves that CPU.
  if (nameKeys.size >= MAX_NAME_KEYS) nameKeys.clear();
  nameKeys.set(name, key);
  return key;
}
const nameKeys = new Map<string, string>();
const MAX_NAME_KEYS = 5_000;

const profileWords = (text: string) =>
  words(text)
    .flatMap((w) => PROFILE_ABBREVIATIONS[w] ?? [w])
    .filter((w) => !PROFILE_FILLER.has(w) && !/^\d+$/.test(w))
    .map(singular);

function matchesProfile(scheduleProfile: string, have: readonly string[]): boolean {
  const want = profileWords(scheduleProfile);
  if (!want.length) return true;
  return want.every((w) => have.includes(w)) || (want.length > 1 && have.join("").includes(want.join("")));
}

/**
 * Every word of CDC's profile is in the job's (after expanding abbreviations), or, for a profile of several words,
 * in it once spaces go ("Business Analyst" in "BusinessAnalyst"; a lone "AI" is never looked for inside words).
 * Comma- or "and"-separated profile lists ("Analog Design, Design Verification") match if any listed profile does.
 */
export function sameProfile(scheduleProfile: string, jobProfile: string): boolean {
  const have = profileWords(jobProfile);
  if (matchesProfile(scheduleProfile, have)) return true;
  const parts = scheduleProfile.split(/\s{0,3},\s{0,3}|\s{1,3}and\s{1,3}/i).map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 && parts.some((part) => matchesProfile(part, have));
}

/** How a schedule session relates to the student's jobs, most relevant first. */
/** CDC's names for a group of a company's profiles, which say nothing about which job is in it. */
const PROFILE_GROUP = /^(non[-\s]?)?(tech|technical|core|non-core)$/i;

export function matchSession(session: ScheduleEvent, jobs: MatchJob[]): SessionMatch {
  const atCompany = jobs.filter((j) => j.mark !== "not_interested" && sameCompany(session.company, j.company));
  // A company's talk (PPT) is for every profile; so, as far as anyone can tell, is a group like "Tech Profiles".
  const fits = (j: MatchJob) =>
    session.kind === "ppt" ||
    session.allProfiles ||
    !session.profile ||
    PROFILE_GROUP.test(session.profile) ||
    sameProfile(session.profile, j.profile);
  const applied = atCompany.filter((j) => j.applied || j.mark === "applied");
  const appliedHere = applied.find(fits);
  if (appliedHere) return { level: "applied", job: appliedHere };
  if (applied.length) return { level: "other-profile", job: applied[0] };
  const shown = atCompany.find((j) => j.sighted && fits(j));
  return shown ? { level: "eligible", job: shown } : { level: null, job: null };
}
