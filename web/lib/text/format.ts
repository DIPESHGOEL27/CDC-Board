// Display helpers for text copied out of ERP. Pure functions; the board renders their output as React text,
// never as HTML.
import { sameNoticeText } from "@/lib/erp/notices";
import { cleanUrl } from "./url";

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/g;
const SIGNATURE = /([^\s\n])(CDC,\s*IIT\s*Kharagpur)/g;
// A sentence end or closing bracket glued to a capitalised word: "2026.Venue", "fail.POC", "6:00 PM.Link",
// "Hardware)Interested". An upper-case letter before the dot doesn't count ("B.Tech"), except in AM / PM.
const GLUED_SENTENCE = /((?:[a-z0-9)\]]|\b[AP]M)[.!?]|\))(?=[A-Z][A-Za-z])/g;
// A numbered item glued to the text before it: "2026.1. EY", "Analyst)3. Navi".
const GLUED_ITEM = /([^\s\d])(?=\d{1,2}\.\s+[A-Z])/g;
// Labels CDC notices start lines with, glued to the end of the previous line: "officeDate & Time -", "8718Passcode:".
const GLUED_LABEL = /([a-z0-9.)])(?=(?:POC|Venue|Date & Time|Meeting ID|Passcode|Note)\s*[:\-–])/g;
const ROLL_RUN = /\d{2}[A-Z]{2}[0-9A-Z]{5}/g;
const TWO_ROLLS = /(?<!\d)\d{2}[A-Z]{2}[0-9A-Z]{5}\d{2}[A-Z]{2}[0-9A-Z]{5}/;
const ROLL_SIGNAL = /\bshort?lists?\b/i;

function formatInlineRolls(text: string): string {
  if (!ROLL_SIGNAL.test(text) && !TWO_ROLLS.test(text)) return text;
  let out = "";
  let cursor = 0;
  let prevEnd = -1;
  for (const m of text.matchAll(ROLL_RUN)) {
    const start = m.index ?? 0;
    if (start > 0 && /\d/.test(text[start - 1]) && start !== prevEnd) continue;
    if (prevEnd > 0 && start > prevEnd && !/[\s\n]/.test(text[prevEnd])) out += "\n";
    const end = start + m[0].length;
    out += text.slice(cursor, start);
    if (start > 0 && !/[\s\n]/.test(text[start - 1])) out += "\n";
    out += m[0];
    cursor = end;
    prevEnd = end;
  }
  if (prevEnd > 0 && prevEnd < text.length && !/[\s\n]/.test(text[prevEnd])) out += "\n";
  return out + text.slice(cursor);
}

function reflowPlain(text: string): string {
  return formatInlineRolls(text)
    .replace(SIGNATURE, "$1\n$2")
    .replace(/([^\s\n])(By\s+order\b)/g, "$1\n$2")
    .replace(/(By\s+order\s*,)\s*(?=Dean\b)/g, "$1\n")
    .replace(GLUED_SENTENCE, "$1\n")
    .replace(GLUED_ITEM, "$1\n")
    .replace(GLUED_LABEL, "$1\n");
}

/**
 * ERP's notice grid has every line break removed. Puts the obvious ones back (sentence ends glued to the next line,
 * numbered items, the CDC signature) without touching links. Shown only until the notice's own page is synced.
 */
export function reflowGridText(text: string): string {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    // "…/77zGVjBWqamMuMfS8Deadline: 4:00 PM": the glued word starts the next line.
    const clean = cleanUrl(match[0]);
    const glued = clean.length < trimTrailing(match[0]).length;
    out += reflowPlain(text.slice(last, match.index)) + (glued ? `${clean}\n` : match[0]);
    last = match.index + (glued ? clean.length : match[0].length);
  }
  return (out + reflowPlain(text.slice(last))).replace(/[ \t]*\n[ \t]*/g, "\n").trim();
}

/**
 * A notice as ERP's own page shows it once synced (and still matching), else the grid text with breaks guessed.
 * Links only when a second student's page confirmed the first: in grid text links run into the next word, and a
 * single upload could put a line break inside an address.
 */
export function noticeDisplayText(n: { content: string; body: string; bodyVerified: boolean }): {
  text: string;
  linkable: boolean;
} {
  return n.body && sameNoticeText(n.body, n.content)
    ? { text: n.body, linkable: n.bodyVerified }
    : { text: reflowGridText(n.content), linkable: false };
}

/** Text split at blank lines; single line breaks stay inside a paragraph. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n[ \t]*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Job descriptions pasted from PDFs keep the PDF's line wrapping; joins lines that continue mid-sentence. */
export function unwrapLines(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    const continues = prev && /\S/.test(prev) && !/[.:;!?]\s*$/.test(prev) && /^\s*[a-z]/.test(line);
    if (continues) out[out.length - 1] = `${prev.trimEnd()} ${line.trimStart()}`;
    else out.push(line);
  }
  return out.join("\n");
}

export type Segment = { text: string; href?: string };

const TRAILING = new Set([".", ",", ";", ":", "!", "?", "'", '"']);

/** Drops sentence punctuation after an address, and a closing bracket it never opened. A loop, not a `+$` regex. */
function trimTrailing(url: string): string {
  let end = url.length;
  const opensBracket = url.includes("(");
  while (end > 0 && (TRAILING.has(url[end - 1]) || (url[end - 1] === ")" && !opensBracket))) end -= 1;
  return url.slice(0, end);
}

/** Splits text into plain runs and http(s) links. Trailing punctuation stays outside the link. */
export function linkSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimTrailing(cleanUrl(match[0]));
    const start = match.index;
    if (start > last) segments.push({ text: text.slice(last, start) });
    segments.push({ text: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments;
}
