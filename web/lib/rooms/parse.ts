import { constants, inflateSync } from "node:zlib";
import { getResolvedPDFJS } from "unpdf";
import { normalizeRoll, ROLL_NO } from "./roll";

/** A piece of text on a PDF page: its left edge and baseline in points (y grows upwards), and its size. */
export type TextItem = { str: string; x: number; y: number; w: number; h: number };
/** room is "" for a list without rooms (a test shortlist): the student is on it, room not given. */
export type RoomRow = { roll: string; room: string };
export type RoomList = { rows: RoomRow[]; conflicts: number };
export type ParsedPdf = RoomList & { pages: number };

const ROLL_HEADER = /\broll\b/i;
// "Exam Hall" and "Hall No." are where the test is; a bare "Hall" on a shortlist is the student's hall of residence.
const ROOM_HEADER = /\b(?:room|venue|lab|classroom)\b|\b(?:exam|examination|test)\s+hall\b|\bhall\s*(?:no\.?|number)/i;
const ROOM_WORD = /\broom\b/i; // preferred over a hall (of residence), venue or lab column
/** Without a header, a cell counts as a room only if it looks like one: "NR 221", "S-301", "V1", "Room 7". */
const ROOM_LIKE = /^(?:[A-Z]{1,4}[\s-]?\d{1,4}[A-Z]?|room\s*(?:no\.?\s*)?\d{1,4}[A-Z]?)$/i;
const NOT_A_ROOM = /^(?:slot|panel|batch|group|set|day|round|shift|session|team|sec|div)\b/i;

const MAX_PAGES = 40;
const MAX_ITEMS_PER_PAGE = 20_000;
const MAX_ITEMS = 100_000;
const MAX_ROWS = 10_000;
const MAX_ROOM_LENGTH = 40;
// The real 14-page list unpacks to 1.8 MB, fonts included. This also bounds one page's reading time (about 3 s).
const MAX_INFLATED_BYTES = 8 * 1024 * 1024;
const SAME_ROW_PT = 3; // baselines this close are one row
const SAME_CELL_PT = 6; // items closer than this are words of one cell
const PARSE_TIMEOUT_MS = 10_000;

type Cell = { text: string; left: number; right: number; center: number };
type Column = { center: number; role: "roll" | "room" | "other" };
type Layout = { columns: Column[]; tables: { roll: Column; room: Column }[] };

const isRoll = (text: string) => ROLL_NO.test(normalizeRoll(text));

function validRoom(text: string): string | null {
  const room = text.replace(/\s+/g, " ").trim();
  if (!room || room.length > MAX_ROOM_LENGTH || !/[A-Za-z0-9]/.test(room) || isRoll(room)) return null;
  return room;
}

/** Joins items into cells (words of one cell sit a space apart; columns are further apart). */
function cellsOf(items: TextItem[]): Cell[] {
  const cells: Cell[] = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    const right = item.x + Math.max(item.w, 0);
    const last = cells.at(-1);
    if (last && item.x - last.right <= SAME_CELL_PT) {
      last.text = `${last.text} ${item.str.trim()}`;
      last.right = Math.max(last.right, right);
      last.center = (last.left + last.right) / 2;
    } else {
      cells.push({ text: item.str.trim(), left: item.x, right, center: (item.x + right) / 2 });
    }
  }
  return cells;
}

/** Rows of cells, top to bottom. */
function rowsOf(items: TextItem[]): Cell[][] {
  const live = items
    .filter((i) => i.str.trim() && Number.isFinite(i.x) && Number.isFinite(i.y))
    .slice(0, MAX_ITEMS_PER_PAGE)
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: TextItem[][] = [];
  for (const item of live) {
    const last = rows.at(-1);
    if (last && Math.abs(last[0].y - item.y) <= SAME_ROW_PT) last.push(item);
    else rows.push([item]);
  }
  return rows.map(cellsOf);
}

/**
 * A header row names the roll-number and room columns. Each roll column pairs with a room column after it (before the
 * next roll column): one headed "Room" if there is one, else the first headed venue, hall or lab.
 */
function headerLayout(cells: Cell[]): Layout | null {
  if (cells.some((c) => isRoll(c.text))) return null;
  const columns: (Column & { text: string })[] = cells.map((c) => ({
    center: c.center,
    text: c.text,
    role: ROLL_HEADER.test(c.text) ? "roll" : ROOM_HEADER.test(c.text) ? "room" : "other",
  }));
  const tables: Layout["tables"] = [];
  columns.forEach((col, i) => {
    if (col.role !== "roll") return;
    const end = columns.findIndex((c, j) => j > i && c.role === "roll");
    const rooms = columns.slice(i + 1, end === -1 ? undefined : end).filter((c) => c.role === "room");
    const room = rooms.find((c) => ROOM_WORD.test(c.text)) ?? rooms[0];
    if (room) tables.push({ roll: col, room });
  });
  return tables.length ? { columns, tables } : null;
}

function nearest(columns: Column[], x: number): Column {
  return columns.reduce((best, c) => (Math.abs(c.center - x) < Math.abs(best.center - x) ? c : best));
}

/** Pairs read through the header's columns: each cell belongs to the column whose header it sits closest under. */
function pairsByLayout(cells: Cell[], layout: Layout): RoomRow[] {
  const byColumn = new Map<Column, string[]>();
  for (const cell of cells) {
    const col = nearest(layout.columns, cell.center);
    byColumn.set(col, [...(byColumn.get(col) ?? []), cell.text]);
  }
  const pairs: RoomRow[] = [];
  for (const table of layout.tables) {
    const roll = normalizeRoll((byColumn.get(table.roll) ?? []).join(""));
    const room = validRoom((byColumn.get(table.room) ?? []).join(" "));
    if (ROLL_NO.test(roll) && room) pairs.push({ roll, room });
  }
  return pairs;
}

/** No header seen yet: after each roll number, the first cell that looks like a room (never a panel or a slot). */
function pairsWithoutLayout(cells: Cell[]): RoomRow[] {
  const pairs: RoomRow[] = [];
  cells.forEach((cell, i) => {
    if (!isRoll(cell.text)) return;
    const end = cells.findIndex((c, j) => j > i && isRoll(c.text));
    const span = cells.slice(i + 1, end === -1 ? undefined : end);
    const room = span.map((c) => validRoom(c.text)).find((t) => t && ROOM_LIKE.test(t) && !NOT_A_ROOM.test(t));
    if (room) pairs.push({ roll: normalizeRoll(cell.text), room });
  });
  return pairs;
}

/**
 * Roll number → room from the text of a room-allocation PDF, page by page. A header carries over to later pages. A PDF
 * with roll numbers but no rooms (a test shortlist) gives each roll number with room "".
 */
export function roomsFromPages(pages: TextItem[][], { maxRows = MAX_ROWS } = {}): RoomList {
  const rooms = new Map<string, string>();
  const listed = new Set<string>();
  let conflicts = 0;
  let layout: Layout | null = null;
  for (const page of pages) {
    for (const cells of rowsOf(page)) {
      const header = headerLayout(cells);
      if (header) {
        layout = header;
        continue;
      }
      for (const cell of cells) if (listed.size < maxRows && isRoll(cell.text)) listed.add(normalizeRoll(cell.text));
      for (const { roll, room } of layout ? pairsByLayout(cells, layout) : pairsWithoutLayout(cells)) {
        const seen = rooms.get(roll);
        if (seen === undefined) {
          if (rooms.size >= maxRows) return { rows: toRows(rooms), conflicts };
          rooms.set(roll, room);
        } else if (seen !== room) {
          conflicts += 1;
        }
      }
    }
  }
  if (!rooms.size) return { rows: [...listed].map((roll) => ({ roll, room: "" })), conflicts };
  return { rows: toRows(rooms), conflicts };
}

const toRows = (rooms: Map<string, string>): RoomRow[] => [...rooms].map(([roll, room]) => ({ roll, room }));

/** A PDF starts with "%PDF-" within its first 1 KB. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}

/**
 * Unpacks every Flate stream in the file, stopping once they add up to more than `cap` bytes: a small upload that
 * unpacks to gigabytes is refused before pdf.js holds it in memory. Truncated streams count what they yield.
 */
export function inflatesWithin(bytes: Uint8Array, cap = MAX_INFLATED_BYTES): boolean {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let total = 0;
  for (let at = buf.indexOf("stream", 0, "latin1"); at !== -1; at = buf.indexOf("stream", at, "latin1")) {
    if (at >= 3 && buf.toString("latin1", at - 3, at) === "end") {
      at += 6;
      continue;
    }
    let start = at + 6;
    if (buf[start] === 0x0d) start += 1;
    if (buf[start] === 0x0a) start += 1;
    const end = buf.indexOf("endstream", start, "latin1");
    if (end === -1) break;
    try {
      total += inflateSync(buf.subarray(start, end), { maxOutputLength: cap - total + 1, finishFlush: constants.Z_SYNC_FLUSH }).byteLength;
    } catch (err) {
      if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") return false;
      // Not Flate data (an image, say): pdf.js doesn't unpack it to read text.
    }
    if (total > cap) return false;
    at = end + 9;
  }
  return true;
}

type PdfJs = Awaited<ReturnType<typeof getResolvedPDFJS>>;
type LoadingTask = ReturnType<PdfJs["getDocument"]>;

/**
 * pdf.js reads a page without yielding to timers, so the time limit is checked between pages: the work is bounded by
 * the deadline plus one page, and a page by the unpacked-size cap.
 */
async function readPages(
  task: LoadingTask,
  deadline: number,
): Promise<{ pages: TextItem[][]; total: number } | { error: "timeout" | "too_large" }> {
  const pdf = await task.promise;
  const pages: TextItem[][] = [];
  let items = 0;
  for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n += 1) {
    if (Date.now() > deadline) return { error: "timeout" };
    if (items > MAX_ITEMS) return { error: "too_large" }; // a room list has a few hundred per page
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const text = content.items.flatMap((it) =>
      "str" in it ? [{ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height }] : [],
    );
    items += text.length;
    pages.push(text);
    page.cleanup();
  }
  return { pages, total: pdf.numPages };
}

/** Reads a room-allocation PDF into roll number → room rows. Never throws; a file that takes too long is abandoned. */
export async function parseRoomPdf(
  bytes: Uint8Array,
  { timeoutMs = PARSE_TIMEOUT_MS } = {},
): Promise<ParsedPdf | { error: "not_pdf" | "bad_pdf" | "too_large" | "timeout" }> {
  if (!looksLikePdf(bytes)) return { error: "not_pdf" };
  if (!inflatesWithin(bytes)) return { error: "too_large" };

  const { getDocument } = await getResolvedPDFJS();
  // A copy: pdf.js takes over the buffer. Text only: no font loading, system fonts or XFA forms.
  const task = getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, enableXfa: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<{ error: "timeout" }>((resolve) => {
    timer = setTimeout(() => resolve({ error: "timeout" }), timeoutMs);
  });
  try {
    const read = readPages(task, Date.now() + timeoutMs).catch(() => ({ error: "bad_pdf" as const }));
    const result = await Promise.race([read, expired]);
    if ("error" in result) return result;
    return { ...roomsFromPages(result.pages), pages: result.total };
  } finally {
    clearTimeout(timer);
    // Ends pdf.js's work on this file, including reading still under way after a timeout.
    await task.destroy().catch(() => {});
  }
}
