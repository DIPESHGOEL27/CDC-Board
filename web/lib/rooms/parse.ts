import { constants, inflateSync } from "node:zlib";
import { getResolvedPDFJS } from "unpdf";
import { normalizeRoll, ROLL_NO } from "./roll";

/** A piece of text on a PDF page: its left edge and baseline in points (y grows upwards), and its size. */
export type TextItem = { str: string; x: number; y: number; w: number; h: number };
/** room is "" for a list without rooms (a test shortlist): the student is on it, room not given. */
export type RoomRow = { roll: string; room: string };
export type RoomList = { rows: RoomRow[]; conflicts: number };
export type ParsedPdf = RoomList & { pages: number };
export type ShortlistEntry = { company: string; role: string; roll: string };
export type ParsedShortlist = { entries: ShortlistEntry[]; pages: number };
export type IntradayRow = { mode: string; company: string; profile: string; reportingRoom: string; allottedRooms: string };
export type ParsedIntraday = { entries: IntradayRow[]; pages: number };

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

/** Rows of raw text items, top to bottom, left to right within each row. */
function itemRowsOf(items: TextItem[]): TextItem[][] {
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
  return rows.map((r) => [...r].sort((a, b) => a.x - b.x));
}

/** Rows of cells, top to bottom. */
function rowsOf(items: TextItem[]): Cell[][] {
  return itemRowsOf(items).map(cellsOf);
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

const COL_BUCKET_PT = 28;
const ROLE_HEADER = /\b(?:role|profile|designation|position)\b/i;

type ShortlistCol = { center: number; company: string; role: string };

/** Clusters roll-number x-centers into ordered column centers. */
function rollColumnCenters(xs: number[]): number[] {
  const sorted = [...xs].sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const x of sorted) {
    const last = clusters.at(-1);
    if (last && x - last[last.length - 1] <= COL_BUCKET_PT) last.push(x);
    else clusters.push([x]);
  }
  return clusters.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

function nearestCell(cells: Cell[], x: number, maxDist: number): Cell | null {
  if (!cells.length) return null;
  const best = cells.reduce((a, b) => (Math.abs(a.center - x) <= Math.abs(b.center - x) ? a : b));
  return Math.abs(best.center - x) <= maxDist ? best : null;
}

/**
 * Extracts multi-column (company + role per column) or single-company shortlist entries from PDF pages.
 * Handles merged company headers spanning adjacent role columns (e.g. "Plutus Research" over 2 roles).
 */
export function shortlistFromPages(pages: TextItem[][], fallbackCompany = "", { maxRows = MAX_ROWS } = {}): ShortlistEntry[] {
  const entries: ShortlistEntry[] = [];
  const seen = new Set<string>();
  const add = (company: string, role: string, roll: string) => {
    const c = company.replace(/\s+/g, " ").trim() || fallbackCompany;
    const r = role.replace(/\s+/g, " ").trim();
    const key = `${c}\t${r}\t${roll}`;
    if (seen.has(key) || entries.length >= maxRows) return;
    seen.add(key);
    entries.push({ company: c, role: r, roll });
  };

  let activeCols: ShortlistCol[] | null = null;
  for (const page of pages) {
    const rawRows = itemRowsOf(page);
    const rows = rawRows.map(cellsOf);
    const hasRollHeader = rows.some((cells) => !cells.some((c) => isRoll(c.text)) && cells.some((c) => ROLL_HEADER.test(c.text)));
    const rollCells = rows.flatMap((cells) => cells.filter((c) => isRoll(c.text)));
    const centers = hasRollHeader ? [] : rollColumnCenters(rollCells.map((c) => c.center));

    if (centers.length >= 2) {
      const firstRollRow = rows.findIndex((cells) => cells.some((c) => isRoll(c.text)));
      const headerIndices = Array.from({ length: Math.max(0, firstRollRow) }, (_, i) => i).filter((i) => rawRows[i].length >= 2);
      const avgGap = (centers[centers.length - 1] - centers[0]) / (centers.length - 1);
      if (headerIndices.length) {
        const companyRow = rows[headerIndices[0]];
        const roleRowIndices = headerIndices.slice(1);
        activeCols = centers.map((center, j) => {
          const leftBound = j === 0 ? -Infinity : (centers[j - 1] + center) / 2;
          const rightBound = j === centers.length - 1 ? Infinity : (center + centers[j + 1]) / 2;
          const compCell =
            companyRow.find((c) => c.left - 8 <= center && center <= c.right + 8) ?? nearestCell(companyRow, center, avgGap * 0.9);
          // Assign role items by column midpoint bounds so adjacent wide role names never merge across columns.
          const role = roleRowIndices
            .map((ri) =>
              rawRows[ri]
                .filter((it) => {
                  const cx = it.x + Math.max(it.w, 0) / 2;
                  return cx >= leftBound && cx < rightBound;
                })
                .map((it) => it.str.trim())
                .join(" "),
            )
            .filter(Boolean)
            .join(" ");
          return { center, company: compCell?.text ?? fallbackCompany, role };
        });
      } else if (!activeCols) {
        activeCols = centers.map((center) => ({ center, company: fallbackCompany, role: "" }));
      }
      const cols = activeCols;
      for (const cells of rows.slice(Math.max(0, firstRollRow))) {
        for (const cell of cells) {
          if (!isRoll(cell.text)) continue;
          const col = cols.reduce((a, b) => (Math.abs(a.center - cell.center) <= Math.abs(b.center - cell.center) ? a : b));
          if (Math.abs(col.center - cell.center) <= Math.max(COL_BUCKET_PT, avgGap * 0.55)) {
            add(col.company, col.role, normalizeRoll(cell.text));
          }
        }
      }
      continue;
    }

    // Single-company shortlist (or table with an explicit Roll No header): check for an optional Role column.
    let roleCol: Cell | null = null;
    for (const cells of rows) {
      if (!cells.some((c) => isRoll(c.text)) && cells.some((c) => ROLL_HEADER.test(c.text))) {
        roleCol = cells.find((c) => ROLE_HEADER.test(c.text)) ?? null;
        continue;
      }
      const rollCell = cells.find((c) => isRoll(c.text));
      if (!rollCell) continue;
      const role = roleCol ? nearestCell(cells.filter((c) => !isRoll(c.text)), roleCol.center, 80)?.text ?? "" : "";
      for (const cell of cells) {
        if (isRoll(cell.text)) add(fallbackCompany, role, normalizeRoll(cell.text));
      }
    }
  }
  return entries;
}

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

type PdfReadError = "not_pdf" | "bad_pdf" | "too_large" | "timeout";

async function readPdfPages(
  bytes: Uint8Array,
  timeoutMs: number,
): Promise<{ pages: TextItem[][]; total: number } | { error: PdfReadError }> {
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
    return await Promise.race([read, expired]);
  } finally {
    clearTimeout(timer);
    // Ends pdf.js's work on this file, including reading still under way after a timeout.
    await task.destroy().catch(() => {});
  }
}

/** Reads a room-allocation PDF into roll number → room rows. Never throws; a file that takes too long is abandoned. */
export async function parseRoomPdf(
  bytes: Uint8Array,
  { timeoutMs = PARSE_TIMEOUT_MS } = {},
): Promise<ParsedPdf | { error: PdfReadError }> {
  const result = await readPdfPages(bytes, timeoutMs);
  if ("error" in result) return result;
  return { ...roomsFromPages(result.pages), pages: result.total };
}

/** Reads a single- or multi-company shortlist PDF into (company, role, roll) entries. */
export async function parseShortlistPdf(
  bytes: Uint8Array,
  { fallbackCompany = "", timeoutMs = PARSE_TIMEOUT_MS } = {},
): Promise<ParsedShortlist | { error: PdfReadError }> {
  const result = await readPdfPages(bytes, timeoutMs);
  if ("error" in result) return result;
  return { entries: shortlistFromPages(result.pages, fallbackCompany), pages: result.total };
}

/** Removes stray URLs (e.g. WhatsApp group invites bleeding from adjacent PDF columns) from room fields. */
export function stripRoomUrl(text: string): string {
  return text
    .replace(/\bhttps?:\/\/\S+/gi, "")
    .replace(/\bwa\.me\/\S+/gi, "")
    .replace(/(?:^|,\s*)(?:whatsapp|group|link|url)\s*:?\s*(?=,|$)/gi, "")
    .replace(/(?:,\s*)+/g, ", ")
    .replace(/^[\s,]+|[\s,:]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

type IntradayKind = "mode" | "company" | "profile" | "reporting" | "allotted" | "ignore";
type IntradayCol = { leftBound: number; rightBound: number; center: number; kind: IntradayKind };

function intradayKindOf(text: string): IntradayKind | null {
  if (/^\s*mode\s*$/i.test(text) || /\bmode\b/i.test(text)) return "mode";
  if (/\bcompany\b/i.test(text)) return "company";
  if (/\b(?:profile|role|designation)\b/i.test(text)) return "profile";
  if (/\breporting\b/i.test(text)) return "reporting";
  if (/\ballott?ed\b/i.test(text) || /\ballot+ment\b/i.test(text)) return "allotted";
  if (/\bpoc\b|phone|mobile|contact|whatsapp|wa\.me|chat|group|link|\burl\b/i.test(text)) return "ignore";
  return null;
}

function detectIntradayCols(items: TextItem[]): IntradayCol[] | null {
  // Merge split fragments of one header ("Reporting" + "Room") only when they sit close and stay one header kind.
  const merged: Cell[] = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    const right = item.x + Math.max(item.w, 0);
    const text = item.str.trim();
    if (!text) continue;
    const last = merged.at(-1);
    const gap = last ? item.x - last.right : Infinity;
    const bothDistinct = last && intradayKindOf(last.text) !== null && intradayKindOf(text) !== null;
    if (last && gap <= SAME_CELL_PT && !bothDistinct) {
      last.text = `${last.text} ${text}`;
      last.right = Math.max(last.right, right);
      last.center = (last.left + last.right) / 2;
    } else {
      merged.push({ text, left: item.x, right, center: (item.x + right) / 2 });
    }
  }
  const matched = merged.map((c) => ({ c, kind: intradayKindOf(c.text) }));
  if (!matched.some((m) => m.kind === "company")) return null;
  if (!matched.some((m) => m.kind === "reporting" || m.kind === "allotted" || m.kind === "profile")) return null;
  // Keep unrecognized header columns as "ignore" before dividing horizontal bounds so adjacent columns (like WhatsApp links) don't bleed into Reporting/Allotted.
  const cols = matched
    .map((m) => ({ c: m.c, kind: m.kind ?? "ignore" }))
    .sort((a, b) => a.c.center - b.c.center);
  return cols.map((col, i) => ({
    center: col.c.center,
    leftBound: i === 0 ? -Infinity : (cols[i - 1].c.center + col.c.center) / 2,
    rightBound: i === cols.length - 1 ? Infinity : (col.c.center + cols[i + 1].c.center) / 2,
    kind: col.kind,
  }));
}

/** Groups items on similar baseline y (within SAME_ROW_PT) into joined lines ordered top-to-bottom. */
function joinVisualLines(items: TextItem[], separator: string): string {
  if (!items.length) return "";
  const lines: TextItem[][] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const last = lines.at(-1);
    if (last && Math.abs(last[0].y - it.y) <= SAME_ROW_PT) last.push(it);
    else lines.push([it]);
  }
  return lines
    .map((line) => [...line].sort((a, b) => a.x - b.x).map((i) => i.str.trim()).join(" ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(separator);
}

/**
 * Extracts day-wise Intraday interview venue rows (Mode, Company, Profile, Reporting Room, Allotted Rooms)
 * from PDF pages, ignoring POC names/numbers and handling both vertically-centered and top-aligned multi-line cells.
 */
export function intradayFromPages(pages: TextItem[][], { maxRows = MAX_ROWS } = {}): IntradayRow[] {
  const entries: IntradayRow[] = [];
  let cols: IntradayCol[] | null = null;

  for (const page of pages) {
    const rawRows = itemRowsOf(page);
    let bodyStart = 0;
    for (let i = 0; i < rawRows.length; i += 1) {
      const detected = detectIntradayCols(rawRows[i]);
      if (detected) {
        cols = detected;
        bodyStart = i + 1;
        break;
      }
    }
    if (!cols) continue;

    const buckets = new Map<IntradayKind, TextItem[]>([
      ["mode", []],
      ["company", []],
      ["profile", []],
      ["reporting", []],
      ["allotted", []],
    ]);
    for (const rowItems of rawRows.slice(bodyStart)) {
      for (const it of rowItems) {
        if (!it.str.trim()) continue;
        const cx = it.x + Math.max(it.w, 0) / 2;
        const col = cols.find((c) => cx >= c.leftBound && cx < c.rightBound);
        if (!col || col.kind === "ignore") continue;
        buckets.get(col.kind)?.push(it);
      }
    }

    const clusterCenters = (items: TextItem[], maxGap: number) => {
      const centers: number[] = [];
      for (const it of [...items].sort((a, b) => b.y - a.y)) {
        const last = centers.at(-1);
        if (last === undefined || last - it.y > maxGap) centers.push(it.y);
      }
      return centers;
    };

    const reportingAnchors = clusterCenters(buckets.get("reporting") ?? [], SAME_ROW_PT);
    const modeAnchors = clusterCenters(buckets.get("mode") ?? [], SAME_ROW_PT);
    const companyAnchors = clusterCenters(buckets.get("company") ?? [], 14);
    const anchors =
      reportingAnchors.length >= modeAnchors.length && reportingAnchors.length >= 1
        ? reportingAnchors
        : modeAnchors.length >= 1
          ? modeAnchors
          : companyAnchors;
    if (!anchors.length) continue;

    const allSpanItems = [...(buckets.get("profile") ?? []), ...(buckets.get("company") ?? [])];
    // Vertically-centered rows (Google Sheets / Excel exports) have at least one row with text straddling its anchor.
    const middleAligned = anchors.some((cy, r) => {
      const prevCy = r > 0 ? anchors[r - 1] : Infinity;
      const nextCy = r + 1 < anchors.length ? anchors[r + 1] : -Infinity;
      const hasAbove = allSpanItems.some((it) => it.y > cy + 2 && it.y < (r > 0 ? cy + (prevCy - cy) * 0.45 : Infinity));
      const hasBelow = allSpanItems.some((it) => it.y < cy - 2 && it.y > (r + 1 < anchors.length ? cy - (cy - nextCy) * 0.45 : -Infinity));
      return hasAbove && (r === 0 || hasBelow);
    });

    let prevBottom = Infinity;
    for (let r = 0; r < anchors.length && entries.length < maxRows; r += 1) {
      const cy = anchors[r];
      const nextCy = anchors[r + 1] ?? -Infinity;
      let bottomBound: number;
      if (!middleAligned) {
        bottomBound = r === anchors.length - 1 ? -Infinity : nextCy + 5;
      } else {
        const aboveMax = allSpanItems.reduce(
          (best, it) => (it.y <= prevBottom && it.y > cy ? Math.max(best, it.y) : best),
          cy,
        );
        const halfTop = Math.max(0, aboveMax - cy);
        bottomBound = Math.max(cy - Math.max(halfTop, 2) - 4, nextCy + 2);
      }

      const slice = (kind: IntradayKind) =>
        (buckets.get(kind) ?? []).filter((it) => it.y <= prevBottom && it.y >= bottomBound);
      const company = joinVisualLines(slice("company"), " ");
      const mode = joinVisualLines(slice("mode"), " ");
      const profile = joinVisualLines(slice("profile"), " · ");
      const reportingRoom = stripRoomUrl(joinVisualLines(slice("reporting"), ", "));
      const allottedRooms = stripRoomUrl(joinVisualLines(slice("allotted"), ", "));
      prevBottom = bottomBound - 0.01;

      if (!company) continue;
      entries.push({ mode, company, profile, reportingRoom, allottedRooms });
    }
  }
  return entries;
}

const ROLL_TOKEN = /\d{2}[A-Z]{2}[0-9A-Z]{5}/g;

/** Extracts IIT KGP roll numbers from notice text, even when ERP concatenated them without spaces. */
export function extractInlineRolls(text: string): string[] {
  const cleaned = text.replace(/https?:\/\/\S+/gi, " ").replace(/\bCDC,\s*IIT\s*Kharagpur\b[\s\S]*$/i, "");
  const rolls: string[] = [];
  const seen = new Set<string>();
  let prevEnd = -1;
  for (const m of cleaned.matchAll(ROLL_TOKEN)) {
    const start = m.index ?? 0;
    if (start > 0 && /\d/.test(cleaned[start - 1]) && start !== prevEnd) continue;
    prevEnd = start + m[0].length;
    const roll = m[0].toUpperCase();
    if (!seen.has(roll)) {
      seen.add(roll);
      rolls.push(roll);
    }
  }
  return rolls;
}

/** Parses an inline text shortlist notice ("PFB the extended shortlist for D. E. Shaw for Analyst: 22ME..."). */
export function inlineShortlistFromNotice(notice: { company: string; content: string; body?: string }): ShortlistEntry[] {
  const text = notice.body || notice.content;
  const rolls = extractInlineRolls(text);
  if (!rolls.length) return [];

  const firstMatch = ROLL_TOKEN.exec(text);
  ROLL_TOKEN.lastIndex = 0;
  const head = firstMatch ? text.slice(0, firstMatch.index) : text;
  const company = notice.company.trim() || "CDC";
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const companyKey = norm(company);

  let role = "";
  const fors = [...head.matchAll(/\bfor\s+(?:the\s+(?:role|profile)\s+of\s+)?([^:\n]{2,60}?)(?=\s*(?:\bfor\b|\brole\b\s*[:\n]|:|\n|$))/gi)];
  for (let i = fors.length - 1; i >= 0; i -= 1) {
    const candidate = fors[i][1].replace(/\s+/g, " ").trim();
    const ck = norm(candidate);
    if (!ck || ck === companyKey || ck.includes(companyKey) || companyKey.includes(ck)) continue;
    role = candidate;
    break;
  }
  if (!role) {
    const paren = /\(([^()\n]{2,60})\)\s*[.:\-\u2013\u2014]?\s*$/.exec(head.trim());
    if (paren) {
      const candidate = paren[1].replace(/\s+/g, " ").trim();
      const ck = norm(candidate);
      if (ck && ck !== companyKey && !ck.includes(companyKey) && !companyKey.includes(ck)) role = candidate;
    }
  }

  return rolls.map((roll) => ({ company, role, roll }));
}

/** Reads an Intraday interview venue schedule PDF cleanly. */
export async function parseIntradayPdf(
  bytes: Uint8Array,
  { timeoutMs = PARSE_TIMEOUT_MS } = {},
): Promise<ParsedIntraday | { error: PdfReadError }> {
  const result = await readPdfPages(bytes, timeoutMs);
  if ("error" in result) return result;
  return { entries: intradayFromPages(result.pages), pages: result.total };
}
