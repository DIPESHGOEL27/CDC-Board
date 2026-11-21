import { announcedStart } from "@/lib/sync/announced";

// What a room-allocation notice says around its attachment: whether it carries a room list, and the venue and time
// for the push. Notice text from the grid has its line breaks stripped ("…ComplexStudents are…").

const ROOM_LIST = /\broom[\s-]*(?:allocation|allotment)s?\b|\bseating[\s-]*(?:arrangement|plan|allocation)s?\b/i;
/** The same rule for Postgres (`~*`), to narrow candidates in the database ("Classroom" alone doesn't match). */
export const ROOM_LIST_SQL = "room[[:space:]-]*(allocation|allotment)|seating[[:space:]-]*(arrangement|plan|allocation)";
const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december";
const DATE = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS})\\b`, "i");
const TIME = /\b(\d{1,2}[:.]\d{2}\s*[AP]\.?M\.?)/i;
const VENUE = /\bvenue\s*[:-]\s*([^\n]{2,160})/i;
const MAX_VENUE = 60;

/** A notice whose attachment is a room list: "room allocation", "room allotment", "seating arrangement". */
export function isRoomListNotice(content: string): boolean {
  return ROOM_LIST.test(content);
}

// A test shortlist's PDF often has a room column (Urban Company, 9 Nov, posted no separate room list).
const TEST_SHORTLIST = /\btest\s{1,3}shortlists?\b/i;
/** Room lists and test shortlists, for Postgres (`~*`). */
export const ROOMS_SQL = `${ROOM_LIST_SQL}|test[[:space:]]+shortlists?`;

/** A notice whose attachment may name each student's room: a room list, or a test shortlist. */
export function mayCarryRooms(content: string): boolean {
  return ROOM_LIST.test(content) || TEST_SHORTLIST.test(content);
}

/** Which list a notice posts: a room list, or a test shortlist (which may or may not give rooms). */
export type ListKind = "room list" | "shortlist";
export function listKindOf(content: string): ListKind {
  return ROOM_LIST.test(content) ? "room list" : "shortlist";
}

function venueOf(text: string): string {
  const m = VENUE.exec(text);
  if (!m) return "";
  return m[1]
    .split(/\.(?!\d)/)[0] // the end of its sentence
    .split(/(?<=[a-z)])(?=[A-Z][a-z])/)[0] // where the stripped line break joined the next sentence on
    .split(/\s+(?=(?:Students|Candidates|Please|Kindly|All|The)\s)/)[0] // …or left a space before it
    .trim()
    .slice(0, MAX_VENUE);
}

function whenOf(text: string): string {
  const time =
    TIME.exec(text)?.[1]
      ?.replace(/\s+/g, " ")
      .replace(/([AP])\.?M\.?$/i, "$1M")
      .toUpperCase() ?? "";
  const date = DATE.exec(text);
  const day = date ? `${Number(date[1])} ${date[2][0].toUpperCase()}${date[2].slice(1).toLowerCase()}` : "";
  return [time && `from ${time}`, day && `on ${day}`].filter(Boolean).join(" ");
}

/** "Assessment of AMAZON, scheduled…" → "AMAZON", for notices whose company column is empty. */
export function companyFromText(text: string): string {
  return /\b(?:assessment|test|interview|exam)(?:-\d)?\s+of\s+(.{2,60}?)(?=,|\s+for\b|\s+scheduled\b|\.|$)/i.exec(text)?.[1]?.trim() ?? "";
}

const kindOf = (text: string) => (/\binterview/i.test(text) ? "interview" : "test");

export type RoomNotice = { company: string; content: string };

const HOUR_MS = 60 * 60 * 1000;
// Tests run an hour or two; past three hours from the start a room list is of no use and comes off the board.
const TEST_OVER_MS = 3 * HOUR_MS;
// A notice that gives no time: its list stays for a day after it was posted.
const UNDATED_OVER_MS = 24 * HOUR_MS;
// CDC posts room lists before the test, or just after it starts; a start further back is a slip of the date.
const POSTED_LATE_MS = HOUR_MS;

type DatedNotice = { content: string; noticeAt: Date | null };

/**
 * When the test starts, as the notice says ("scheduled from 6:00 PM onwards on 11th November"). A start hours before
 * the notice was posted is read as the next day: Urban Company's room list, posted at 11:51 PM on 9 November, said
 * "12:15 AM on 9th November" for a test on the 10th.
 */
export function testStartOf(notice: DatedNotice): Date | null {
  const start = announcedStart(notice);
  if (!start || !notice.noticeAt) return start;
  return start.getTime() < notice.noticeAt.getTime() - POSTED_LATE_MS ? new Date(start.getTime() + 24 * HOUR_MS) : start;
}

/** The test a room notice is for is over: its list no longer shows, isn't fetched, and is deleted. */
export function isTestOver(notice: DatedNotice, now: Date): boolean {
  const start = testStartOf(notice);
  if (start) return now.getTime() > start.getTime() + TEST_OVER_MS;
  return notice.noticeAt ? now.getTime() > notice.noticeAt.getTime() + UNDATED_OVER_MS : false;
}

/** "AMAZON test" and "At Nalanda Classroom Complex, from 9:30 PM on 5 November." ('' when the notice gives neither). */
export function describeRoomNotice(notice: RoomNotice): { what: string; where: string } {
  const company = notice.company.trim() || companyFromText(notice.content) || "CDC";
  const parts = [venueOf(notice.content), whenOf(notice.content)];
  const where = parts[0] ? `At ${parts.filter(Boolean).join(", ")}` : parts[1];
  return {
    what: `${company} ${kindOf(notice.content)}`,
    where: where ? `${where[0].toUpperCase()}${where.slice(1)}.` : "",
  };
}

/** The push a student gets with their room, or (room "") that they're on a test shortlist without rooms. */
export function roomAlertText(notice: RoomNotice, room: string, name = ""): { title: string; body: string } {
  const { what, where } = describeRoomNotice(notice);
  const first = firstName(name);
  const wish = first ? `All the best, ${first}!` : "All the best!";
  if (!room) return { title: `${what}: you're on the shortlist`, body: `${where || "From CDC's test shortlist on ERP."} ${wish}` };
  return { title: `${what}: your room is ${room}`, body: `${where || "From CDC's room list on ERP."} ${wish}` };
}

/** "DIPESH GOEL" → "Dipesh"; '' for an account name that isn't a name (a roll number, an email). */
export function firstName(name: string): string {
  const word = name.trim().split(/\s+/)[0] ?? "";
  if (!/^[A-Za-z][A-Za-z'-]{1,30}$/.test(word)) return "";
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}
