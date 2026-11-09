// CDC's placement schedule notices: day headings ("Monday, 2nd November 2026") followed by numbered sessions such as
// "[TEST] CAPITAL ONE (Profile: SDE 1) (6:00 PM – 8:00 PM)". Works on the notice page's text and on the grid's
// one-line copy. Times are IST.
//
// Notice text comes from students' uploads, so parsing is bounded: the text is capped, each session is read from its
// own "[" chunk, and every pattern has fixed-size repeats (no backtracking blow-up on hostile text).

export type ScheduleEvent = {
  kind: "ppt" | "test";
  company: string;
  /** As CDC wrote it ("SDE 1"); null for all profiles or when none is named. */
  profile: string | null;
  allProfiles: boolean;
  /** Extra word in the tag, e.g. "Offline" from "[PPT : OFFLINE]". */
  note: string | null;
  /** The day CDC listed the session under, "YYYY-MM-DD"; a session after midnight stays with its evening. */
  day: string;
  start: Date;
  end: Date;
};

const MAX_TEXT = 20_000; // a week's schedule is a few thousand characters
const MAX_NAME = 200; // "CAPITAL ONE (Profile: SDE 1) (3rd November) "
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = "(January|February|March|April|May|June|July|August|September|October|November|December)";
const DAY_HEADING = new RegExp(
  `\\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?\\s{1,3}(\\d{1,2})(?:st|nd|rd|th)?\\s{1,3}${MONTH},?\\s{1,3}(\\d{4})\\b`,
  "gi",
);
// CDC's schedule for a single day names the day in its first sentence instead of a heading:
// "take note of the (updated) placement schedule for 7th November 2026."
const DAY_IN_TITLE = new RegExp(`\\bschedule\\s{1,3}for\\s{1,3}(\\d{1,2})(?:st|nd|rd|th)?\\s{1,3}${MONTH},?\\s{1,3}(\\d{4})\\b`, "i");
/** At the start of a "[" chunk: "PPT]", "TEST]", "PPT : OFFLINE]". */
const TAG = /^\s{0,5}(PPT|TEST)\b([^[\]]{0,40})\]/i;
// "(6:00 PM – 7:30 PM)", or with the date inside: "(12:30 AM – 1:30 AM, 10th November)".
const TIME = new RegExp(
  `\\(\\s{0,3}(\\d{1,2})(?:[:.](\\d{2}))?\\s{0,3}(AM|PM)?\\s{0,3}[–—-]\\s{0,3}(\\d{1,2})(?:[:.](\\d{2}))?\\s{0,3}(AM|PM)` +
    `(?:\\s{0,3},\\s{0,3}(\\d{1,2})(?:st|nd|rd|th)?\\s{1,3}${MONTH}(?:,?\\s{0,3}\\d{4})?)?\\s{0,3}\\)`,
  "i",
);
const PROFILE = /\(\s{0,3}Profile\s{0,3}:\s{0,3}([^()]{0,100})\)/i;
const ALL_PROFILES = /\(\s{0,3}All\s{1,3}Profiles?\s{0,3}\)/i;
// "(Tech Profiles)", "(Non-Tech Profiles)": a group of the company's profiles.
const PROFILE_GROUP = /\(\s{0,3}([^():]{1,60}?)\s{1,3}Profiles?\s{0,3}\)/i;
const DATE_ON_SESSION = new RegExp(`\\(\\s{0,3}(\\d{1,2})(?:st|nd|rd|th)?\\s{1,3}${MONTH}\\s{0,3}\\)`, "i");
const DAY_MINUTES = 24 * 60;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

type Day = { year: number; month: number; date: number };

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Day) => `${d.year}-${pad(d.month + 1)}-${pad(d.date)}`;
const istMoment = (d: Day, minutes: number) => new Date(Date.UTC(d.year, d.month, d.date) + minutes * 60_000 - IST_OFFSET_MS);
const clockMinutes = (hour: string, minute: string | undefined) => (Number(hour) % 12) * 60 + Number(minute ?? 0);
const titleCase = (text: string) => text.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

/** Every session in a schedule notice, in the order written; [] for any other notice. */
export function parseSchedule(input: string): ScheduleEvent[] {
  const text = input.slice(0, MAX_TEXT);
  const headings = [...text.matchAll(DAY_HEADING)].map((m) => ({
    at: m.index ?? 0,
    day: { year: Number(m[3]), month: MONTHS.indexOf(m[2].toLowerCase()), date: Number(m[1]) },
  }));
  if (!headings.length) {
    const title = DAY_IN_TITLE.exec(text.slice(0, 600));
    if (title) headings.push({ at: title.index, day: { year: Number(title[3]), month: MONTHS.indexOf(title[2].toLowerCase()), date: Number(title[1]) } });
  }
  const events: ScheduleEvent[] = [];
  headings.forEach(({ at, day }, i) => {
    const section = text.slice(at, i + 1 < headings.length ? headings[i + 1].at : text.length);
    for (const chunk of section.split("[").slice(1)) {
      const event = toEvent(chunk, day);
      if (event) events.push(event);
    }
  });
  return events;
}

/** The end of the day and a start that's missing AM/PM: "10:30 – 12:00 AM" runs to midnight from 10:30 PM. */
function sessionMinutes(time: RegExpExecArray) {
  const [, startHour, startMinute, startMeridiem, endHour, endMinute, endMeridiem] = time;
  let end = clockMinutes(endHour, endMinute) + (endMeridiem.toUpperCase() === "PM" ? 12 * 60 : 0);
  if (end < 60) end += DAY_MINUTES; // 12:xx AM ends at midnight or just after
  const clock = clockMinutes(startHour, startMinute);
  if (startMeridiem) return { start: clock + (startMeridiem.toUpperCase() === "PM" ? 12 * 60 : 0), end };
  // The latest reading before the end: "2:00 - 4:00 PM" is 2 PM; "11:30 - 1:00 PM" is 11:30 AM.
  const before = [clock + 12 * 60, clock].filter((m) => m < end);
  return { start: before.length ? before[0] : clock, end };
}

function toEvent(chunk: string, heading: Day): ScheduleEvent | null {
  const tag = TAG.exec(chunk);
  if (!tag) return null;
  const rest = chunk.slice(tag[0].length, tag[0].length + MAX_NAME + 60);
  const time = TIME.exec(rest);
  if (!time || time.index > MAX_NAME) return null;
  const name = rest.slice(0, time.index);

  // The date can come before the time ("KLA (3rd November) (12:30 AM – 2:00 AM)") or right after it
  // ("EXL (12:00 AM – 01:30 AM) (8th November)").
  // Or inside the time's brackets ("(12:30 AM – 1:30 AM, 10th November)").
  const after = rest.slice(time.index + time[0].length, time.index + time[0].length + 30);
  const inTime = time[7] && time[8] ? ([time[0], time[7], time[8]] as unknown as RegExpExecArray) : null;
  const onSession = DATE_ON_SESSION.exec(name) ?? inTime ?? new RegExp(`^\\s{0,3}${DATE_ON_SESSION.source}`, "i").exec(after);
  const month = onSession ? MONTHS.indexOf(onSession[2].toLowerCase()) : heading.month;
  // A date on the session itself ("(3rd November)") wins; January after a December heading is next year.
  const day: Day = onSession
    ? { year: heading.year + (month < heading.month ? 1 : 0), month, date: Number(onSession[1]) }
    : heading;
  const minutes = sessionMinutes(time);
  const start = istMoment(day, minutes.start);
  let end = istMoment(day, minutes.end);
  if (end <= start) end = new Date(end.getTime() + DAY_MINUTES * 60_000); // runs past midnight

  // "(All Profiles)", or "(Profile : All Profiles )".
  const allProfiles = ALL_PROFILES.test(name) || /^all\s{1,3}profiles?$/i.test(clean(PROFILE.exec(name)?.[1] ?? ""));
  const company = clean(name.replace(/\([^()]*\)/g, " ").replace(/[()]/g, " "));
  if (!company) return null;
  const note = clean(tag[2].replace(/^[\s:]+/, ""));
  return {
    kind: tag[1].toLowerCase() as ScheduleEvent["kind"],
    company,
    profile: allProfiles ? null : clean(PROFILE.exec(name)?.[1] ?? PROFILE_GROUP.exec(name)?.[1] ?? "") || null,
    allProfiles,
    note: note ? titleCase(note) : null,
    day: dayKey(heading),
    start,
    end,
  };
}
