// Notices that ask students to do something by a deadline: "fill the form given below … Deadline: 5th November
// 2026, 8:00 PM", "apply on the company portal … opened till 11:59 AM, 6th November 2026". Each becomes a to-do,
// keyed by company and link, whose deadline later notices can extend.
//
// Notice text comes from students' uploads: it is capped and every pattern has fixed-size repeats.

import { createHash } from "node:crypto";
import { companyNameKey } from "@/lib/schedule/match";
import { cleanUrl } from "@/lib/text/url";

export type ActionNotice = {
  noticeKey: string;
  company: string;
  category: string;
  noticeAt: Date | null;
  /** The notice page's text when synced (line breaks keep links whole), else the grid's one-line copy. */
  text: string;
  /** A second student confirmed this notice, so its links can be offered as links. */
  linkable: boolean;
};

export type NoticeAction = {
  /** Company and link: the same to-do across the notice and its extensions. */
  key: string;
  company: string;
  kind: "form" | "portal";
  /**
   * The link, when a second student confirmed the notice or it goes to a well-known form or hiring site; otherwise
   * null and the student opens the notice itself.
   */
  url: string | null;
  /** A second student's copy of the notice has the same text, so the link is as CDC posted it. */
  confirmed: boolean;
  host: string;
  deadline: Date | null;
  /** A later notice moved the deadline later. */
  extended: boolean;
  /**
   * Only for students whose test or registration link didn't arrive ("Shortlisted candidates who have not received the
   * test link are requested to fill out the following form"): not a to-do for everyone.
   */
  onlyIfNoLink: boolean;
  /**
   * A preference form: a student who applied to several of the company's roles picks the one they'll be considered for
   * ("required to kindly fill the preference form given below"). lib/jobs/preferences.ts counts such a company once.
   */
  preference: boolean;
  /** The latest notice about it. */
  noticeKey: string;
  postedAt: Date | null;
};

const MAX_TEXT = 20_000;
const URL_PATTERN = /https?:\/\/[^\s<>"'()[\]{}]{1,500}/gi;
const MEETINGS =
  /(^|\.)(teams\.microsoft\.(com|us)|teams\.live\.com|meet\.google\.com|zoom\.(us|com)|webex\.com|youtube\.com|youtu\.be)$/;
const SOCIAL_CHATS = /(^|\.)(whatsapp\.com|wa\.me|t\.me|telegram\.me)$/;
const FORMS =
  /(^|\.)(forms\.gle|forms\.office\.com|forms\.microsoft\.com|typeform\.com|jotform\.com|qualtrics\.com|surveymonkey\.com)$|^survey\.zoho(public)?\.(com|in|eu)$/;
// Links offered before a second student confirms the notice (CDC's own links are nearly all on these): the big
// form services, and hiring platforms where a page belongs to a company's account. Sites where anyone can publish a
// form or test in minutes (Typeform, Jotform, HackerRank, ...) wait for confirmation. An unconfirmed link is still
// marked as such: a student could plant a Google Form, so it is never shown as CDC's.
const EARLY_FORMS = /(^|\.)(forms\.gle|forms\.office\.com|forms\.microsoft\.com|qualtrics\.com)$|^survey\.zoho(public)?\.(com|in|eu)$/;
const HIRING_SITES =
  /(^|\.)(joinsuperset\.com|myworkdayjobs\.com|greenhouse\.io|lever\.co|hirepro\.in|successfactors\.com|fa\.oraclecloud\.com|recsolu\.com|icims\.com|taleo\.net)$/;
// Shared documents, not something to fill (Google Forms are docs.google.com/forms).
const DOCUMENTS = /^(drive\.google\.com|sheets\.google\.com|docs\.google\.com)$/;
// What students are asked to do; a link counts only if one of these comes shortly before it.
const ASK = /\b(fill(?:ing)?|apply|applying|register|registering|registration|complete|submit(?:ting)?|submission|provide|providing|sign[ -]?up|enrol(?:l|ling)?)\b/i;
const ASK_REACH = 300;
const MULTI_LIST_REACH = 3_000;
// "who have not received the test link", "if you have applied but have not received the registration link",
// "who have not received this communication".
// "fill the preference form given below", "Preference Form: https://…", "Preference/Experience Form: https://…".
const PREFERENCE = /\bpreference(?:\s{0,3}\/\s{0,3}[a-z]{1,20})?\s{0,3}(?:google\s{1,3})?form\b/i;
// The preference asked inside another form (additional details): "Select the role(s) you wish to be considered for
// and submit your preferences" (American Express), "select Elite Technology Engineer FTE as their role preference".
const ASKS_PREFERENCE =
  /\b(?:submit|fill|give|mark|indicate|select|choose)\s{1,3}(?:in\s{1,3})?(?:your|their)\s{1,3}(?:role\s{1,3})?preferences?\b|\bas\s{1,3}(?:your|their)\s{1,3}role\s{1,3}preference\b|\broles?(?:\(s\))?\s{1,3}you\s{1,3}(?:wish|want|would\s{1,3}like)\s{1,3}to\s{1,3}be\s{1,3}considered\s{1,3}for\b/i;
const NO_LINK = /\b(?:not|n't)\s{1,3}(?:yet\s{1,3})?received\s{1,3}(?:the\s{1,3}|their\s{1,3}|any\s{1,3}|this\s{1,3})?(?:test|registration|assessment|exam|interview)?\s{0,3}(?:links?|communications?)\b/i;
// What an extension notice without a link moves: forms ("the survey form … extended") or portals ("CV submission …").
const MOVES_FORMS = /\b(form|forms|link|registration|survey)\b/i;
const MOVES_PORTALS = /\b(portal|cv|application|apply)\b/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]{0,6}\\.?";
// "6th November 2026", "6th of November, 2026", "6th November" (year from the notice); "November 6, 2026"; "06/11/2026".
const DATE_DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s{0,3}(?:of\\s{1,3})?${MONTH}(?:,?\\s{0,3}(\\d{4}))?\\b`, "gi");
const DATE_MONTH_FIRST = new RegExp(`\\b${MONTH}\\s{1,3}(\\d{1,2})(?:st|nd|rd|th)?,?\\s{0,3}(\\d{4})\\b`, "gi");
const DATE_IN_NUMBERS = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g;
const SENTENCE_END = /\.\s|\n/;
const TIME = /(\d{1,2})(?:[:.](\d{2}))?\s{0,2}([AP])\.?\s?M\b/gi;
// "deadline", "till" … within a sentence before the date; a short word like "by" only right before it
// ("fill the form by 7th November", not "shortlisted by the company … test on 7th November").
const DEADLINE_CUE = /deadline|\btill\b|\buntil\b|before|latest|last date|clos(?:e|es|ing)\b|\bdue\b|extended/i;
const NEAR_CUE = /\b(by|to)\s{0,3}(?:\d{1,2}(?:[:.]\d{2})?\s{0,2}[AP]\.?\s?M\.?,?\s{0,3})?$/i;
const CUE_REACH = 60;
const TIME_REACH = 25; // characters around a date in which its time is written
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * The time written next to a date, within its sentence: after it ("6th Nov 2026, 8:00 PM") or else before it
 * ("till 11:59 AM, 6th Nov"). at: where the date-and-time phrase starts.
 */
function timeNear(text: string, start: number, end: number): { minutes: number; at: number } | null {
  const afterText = text.slice(end, end + TIME_REACH).split(SENTENCE_END)[0];
  const after = [...afterText.matchAll(TIME)][0];
  const reach = text.slice(Math.max(0, start - TIME_REACH), start);
  const cut = Math.max(reach.lastIndexOf(". "), reach.lastIndexOf("\n"));
  const beforeText = cut >= 0 ? reach.slice(cut + 1) : reach;
  const before = [...beforeText.matchAll(TIME)].at(-1);
  const m = after ?? before;
  if (!m) return null;
  const minutes = (Number(m[1]) % 12) * 60 + Number(m[2] ?? 0) + (m[3].toUpperCase() === "P" ? 12 * 60 : 0);
  const at = after ? start : start - beforeText.length + (before?.index ?? 0);
  return { minutes, at };
}

type DateMention = { start: number; end: number; day: number; month: number; year: number | null };

function dateMentions(text: string): DateMention[] {
  const at = (m: RegExpMatchArray) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  return [
    ...[...text.matchAll(DATE_DAY_FIRST)].map((m) => ({ ...at(m), day: Number(m[1]), month: month(m[2]), year: m[3] ? Number(m[3]) : null })),
    ...[...text.matchAll(DATE_MONTH_FIRST)].map((m) => ({ ...at(m), day: Number(m[2]), month: month(m[1]), year: Number(m[3]) })),
    ...[...text.matchAll(DATE_IN_NUMBERS)].map((m) => ({ ...at(m), day: Number(m[1]), month: Number(m[2]) - 1, year: Number(m[3]) })),
  ]
    .filter((d) => d.month >= 0 && d.month <= 11 && d.day >= 1 && d.day <= 31)
    .sort((a, b) => a.start - b.start);
}

/**
 * The deadline a notice sets: the latest date written after "deadline", "till", "by", "before" …; null if none.
 * A cue reaches back to the previous date only, so in "open till 6th Nov, and the test is on 8th Nov" the test date
 * isn't a deadline. A date without a year takes the year of `posted` (the next year if that is half a year back).
 */
export function findDeadline(input: string, posted: Date = new Date()): Date | null {
  const text = input.slice(0, MAX_TEXT);
  const postedIst = new Date(posted.getTime() + IST_OFFSET_MS);
  let latest: Date | null = null;
  let previousEnd = 0;
  for (const d of dateMentions(text)) {
    const fromPrevious = Math.max(previousEnd, d.start - CUE_REACH);
    previousEnd = d.end;
    const time = timeNear(text, d.start, d.end);
    const cueFrom = Math.min(d.start, time?.at ?? d.start);
    const strong = cueFrom > fromPrevious && DEADLINE_CUE.test(text.slice(fromPrevious, cueFrom));
    const near = NEAR_CUE.test(text.slice(Math.max(fromPrevious, d.start - 30), d.start));
    if (!strong && !near) continue;
    let year = d.year ?? postedIst.getUTCFullYear();
    if (d.year == null && d.month < postedIst.getUTCMonth() - 6) year += 1; // "5th January" in a December notice
    const minutes = time?.minutes ?? 23 * 60 + 59; // a date alone means the end of that day
    const at = new Date(Date.UTC(year, d.month, d.day) + minutes * 60_000 - IST_OFFSET_MS);
    if (!latest || at > latest) latest = at;
  }
  return latest;
}

/**
 * Links a notice asks students to open: after an ask ("fill", "apply", "register" …), not meeting links or shared
 * documents (Drive files, Docs, Sheets); trailing punctuation dropped.
 */
type FoundLink = {
  url: string;
  host: string;
  key: string;
  kind: NoticeAction["kind"];
  company: string | null;
  wellKnown: boolean;
  onlyIfNoLink: boolean;
  preference: boolean;
};

const MULTI_COMPANY = /^multiple\s+compan/i;
const ITEM_COMPANY = /(?:^|[\s\n])\d{1,2}[.)]\s{0,3}([A-Za-z0-9&.,'()/\- ]{2,80}?)\s{0,3}(?:[–—:\-]|\s){1,4}$/;
const HEADER_ITEM = /(?:^|[\s\n])\d{1,2}[.)]\s{0,3}([A-Za-z0-9&.,'()/\- ]{2,80}?)(?=\s*\(|\s+\d{1,2}[.)]|\n|$)/g;

/** For "Multiple Companies" notices listing "1. ATHER ENERGY – https://…" or "1) DELOITTE … 2) DELOITTE TOUCHE…". */
function sharedHeaderCompany(text: string): string | null {
  const names = [...text.slice(0, 600).matchAll(HEADER_ITEM)].map((m) => m[1].trim()).filter(Boolean);
  if (!names.length) return null;
  const first = companyNameKey(names[0]);
  if (!first) return null;
  return names.every((n) => companyNameKey(n).startsWith(first) || first.startsWith(companyNameKey(n))) ? names[0] : null;
}

function links(text: string, noticeCompany: string): FoundLink[] {
  const found: FoundLink[] = [];
  const multi = MULTI_COMPANY.test(noticeCompany);
  const headerAsk = multi && ASK.test(text.slice(0, 400));
  const fallbackCompany = multi ? sharedHeaderCompany(text) : null;
  let prevEnd = 0;

  for (const m of text.matchAll(URL_PATTERN)) {
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - ASK_REACH), start);
    const wideBefore = headerAsk ? text.slice(Math.max(0, start - MULTI_LIST_REACH), start) : before;
    if (!ASK.test(wideBefore)) {
      prevEnd = start + m[0].length;
      continue;
    }
    const url = cleanUrl(m[0]);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      prevEnd = start + m[0].length;
      continue;
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const googleForm = host === "docs.google.com" && parsed.pathname.startsWith("/forms");
    if (MEETINGS.test(host) || SOCIAL_CHATS.test(host) || host.endsWith("iitkgp.ac.in") || (DOCUMENTS.test(host) && !googleForm)) {
      prevEnd = start + m[0].length;
      continue;
    }
    const itemSlice = text.slice(Math.max(prevEnd, start - 120), start);
    const itemCompany = multi ? (ITEM_COMPANY.exec(itemSlice)?.[1]?.trim() || fallbackCompany) : null;
    prevEnd = start + m[0].length;
    const isForm = FORMS.test(host) || googleForm;
    found.push({
      url,
      host,
      key: `${host}${parsed.pathname.replace(/\/+$/, "")}`,
      kind: isForm ? ("form" as const) : ("portal" as const),
      company: itemCompany,
      wellKnown: googleForm || EARLY_FORMS.test(host) || HIRING_SITES.test(host),
      onlyIfNoLink: NO_LINK.test(before),
      preference: PREFERENCE.test(before),
    });
  }
  return found;
}

/** To-dos from notices, oldest first, so a later notice's deadline (an extension) replaces an earlier one. */
let lastParse: { signature: string; actions: NoticeAction[] } | null = null;

/**
 * extractActions for the board's recent-notice list, reused (per server instance) until a notice is added or its text
 * changes: the Board, the Jobs page and every check-in parse the same list. The result is shared, so read it only.
 */
export function extractActionsCached(notices: ActionNotice[]): NoticeAction[] {
  const hash = createHash("sha1");
  for (const n of notices) hash.update(`${n.noticeKey}\u0000${n.company}\u0000${n.category}\u0000${n.noticeAt?.getTime() ?? ""}\u0000${n.linkable ? 1 : 0}\u0000${n.text}\u0001`);
  const signature = hash.digest("base64");
  if (lastParse?.signature !== signature) lastParse = { signature, actions: extractActions(notices) };
  return lastParse.actions;
}

export function extractActions(notices: ActionNotice[]): NoticeAction[] {
  const actions = new Map<string, NoticeAction>();
  const oldestFirst = [...notices].sort((a, b) => (a.noticeAt?.getTime() ?? 0) - (b.noticeAt?.getTime() ?? 0));
  const moved = (before: Date | null, after: Date | null) => Boolean(before && after && after > before);

  for (const n of oldestFirst) {
    const text = n.text.slice(0, MAX_TEXT);
    const deadline = findDeadline(text, n.noticeAt ?? undefined);
    // The same key for every spelling the board counts as one company, so a form never shows up twice.
    const company = companyNameKey(n.company);
    const found = links(text, n.company);
    const asksPreference = ASKS_PREFERENCE.test(text);
    for (const link of found) {
      const linkCompanyName = link.company || n.company;
      const linkCompany = companyNameKey(linkCompanyName);
      const key = `${linkCompany}|${link.key}`;
      const before = actions.get(key);
      const next = deadline ?? before?.deadline ?? null;
      actions.set(key, {
        key,
        company: linkCompanyName,
        kind: link.kind,
        // A confirmed link stays: an unconfirmed later notice never replaces it.
        url: before?.confirmed ? before.url : n.linkable || link.wellKnown ? link.url : (before?.url ?? null),
        confirmed: Boolean(before?.confirmed || n.linkable),
        host: link.host,
        deadline: next,
        extended: (before?.extended ?? false) || moved(before?.deadline ?? null, next),
        onlyIfNoLink: (before?.onlyIfNoLink ?? false) || link.onlyIfNoLink,
        preference: (before?.preference ?? false) || link.preference || (link.kind === "form" && asksPreference),
        noticeKey: n.noticeKey,
        postedAt: before?.postedAt ?? n.noticeAt,
      });
    }
    // An extension without the link: it moves the company's forms or portals, whichever it talks about.
    if (!found.length && deadline && /extend/i.test(text)) {
      for (const [key, a] of actions) {
        if (!key.startsWith(`${company}|`) || !(a.kind === "form" ? MOVES_FORMS : MOVES_PORTALS).test(text)) continue;
        actions.set(key, { ...a, deadline, extended: a.extended || moved(a.deadline, deadline), noticeKey: n.noticeKey });
      }
    }
  }
  return [...actions.values()];
}
