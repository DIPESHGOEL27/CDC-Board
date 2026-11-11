// When a test is, as CDC's shortlist and room notices say it: "scheduled from 12:15 AM onwards on 10th November, 2026",
// "The Online Assessment is scheduled on 4th November, 08:00 PM". The board checks ERP every couple of minutes around
// these too, so a test the schedule doesn't list (or lists in a form not read yet) still gets its room list fast.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = "(January|February|March|April|May|June|July|August|September|October|November|December)";
const MAX_TEXT = 1_500; // the time is in a notice's first sentence
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// "scheduled from 12:15 AM onwards on 10th November, 2026"
const FROM_TIME_ON_DATE = new RegExp(
  `scheduled\\s{1,3}from\\s{1,3}(\\d{1,2})(?:[:.](\\d{2}))?\\s{0,2}([AP])\\.?M\\.?\\s{1,3}(?:onwards\\s{1,3})?on\\s{1,3}(\\d{1,2})(?:st|nd|rd|th)?\\s{1,3}${MONTH}(?:,?\\s{0,3}(\\d{4}))?`,
  "i",
);
// "scheduled on 4th November, 08:00 PM"
const ON_DATE_AT_TIME = new RegExp(
  `scheduled\\s{1,3}on\\s{1,3}(\\d{1,2})(?:st|nd|rd|th)?\\s{1,3}${MONTH}(?:,?\\s{0,3}(\\d{4}))?,?\\s{0,3}(?:at\\s{1,3})?(\\d{1,2})(?:[:.](\\d{2}))?\\s{0,2}([AP])\\.?M`,
  "i",
);

type Parts = { day: string; month: string; year: string | undefined; hour: string; minute: string | undefined; meridiem: string };

function moment(p: Parts, noticeAt: Date): Date {
  const posted = new Date(noticeAt.getTime() + IST_OFFSET_MS);
  const month = MONTHS.indexOf(p.month.toLowerCase());
  let year = p.year ? Number(p.year) : posted.getUTCFullYear();
  if (!p.year && month < posted.getUTCMonth() - 6) year += 1; // "5th January" in a December notice
  const minutes = (Number(p.hour) % 12) * 60 + Number(p.minute ?? 0) + (p.meridiem.toUpperCase() === "P" ? 12 * 60 : 0);
  return new Date(Date.UTC(year, month, Number(p.day)) + minutes * 60_000 - IST_OFFSET_MS);
}

/** The test start a notice announces, if it gives one. */
export function announcedStart(n: { content: string; noticeAt: Date | null }): Date | null {
  if (!n.noticeAt) return null;
  const text = n.content.slice(0, MAX_TEXT);
  const a = FROM_TIME_ON_DATE.exec(text);
  if (a) return moment({ hour: a[1], minute: a[2], meridiem: a[3], day: a[4], month: a[5], year: a[6] }, n.noticeAt);
  const b = ON_DATE_AT_TIME.exec(text);
  return b ? moment({ day: b[1], month: b[2], year: b[3], hour: b[4], minute: b[5], meridiem: b[6] }, n.noticeAt) : null;
}

/** Test start times announced in notices, one per notice that gives one, in the notices' order. */
export function announcedTestStarts(notices: { content: string; noticeAt: Date | null }[]): Date[] {
  return notices.flatMap((n) => announcedStart(n) ?? []);
}
