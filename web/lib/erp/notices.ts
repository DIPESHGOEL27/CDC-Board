import { gridRows, htmlToText, inlineText, titleAttr } from "./html";
import { parseIstDateTime } from "./time";

/**
 * A notice as shared on the board. Deliberately has no `noticeBy`: that hidden ERP column
 * holds the posting student's roll number and must not leave the parser.
 */
export type NoticeRecord = {
  noticeKey: string;
  noticeId: string;
  year: string;
  type: string;
  category: string;
  company: string;
  content: string;
  rawDateTime: string;
  noticeAt: Date | null;
  hasAttachments: boolean;
};

// jqGrid XML cell order (jqqueryid=54): 0 id, 1 type, 2 category, 3 company, 4 notice (anchor),
// 5 noticeBy (hidden, roll number — ignored), 6 date-time, 7 download, 8 upload, 9 deactivate.
const MIN_CELLS = 7;

export function parseNoticesXml(xml: string): NoticeRecord[] {
  const notices: NoticeRecord[] = [];

  for (const cells of gridRows(xml)) {
    if (cells.length < MIN_CELLS) continue;

    const contentCell = cells[4];
    const view = contentCell.match(/ViewNotice\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/);
    const noticeId = view?.[2] ?? htmlToText(cells[0]);
    const rawDateTime = htmlToText(cells[6]);
    if (!noticeId || !rawDateTime) continue;

    const download = cells[7] ?? "";
    notices.push({
      noticeKey: `${noticeId}-${rawDateTime}`,
      noticeId,
      year: view?.[1] ?? "",
      type: htmlToText(cells[1]),
      category: htmlToText(cells[2]),
      company: htmlToText(cells[3]),
      content: htmlToText(titleAttr(contentCell) || contentCell),
      rawDateTime,
      noticeAt: parseIstDateTime(rawDateTime),
      hasAttachments: download.includes("Download") && download.includes("TPNotice"),
    });
  }

  return notices;
}

export type NoticeDetail = { type: string; subject: string; company: string; body: string };

const headerField = (html: string, label: string) =>
  inlineText(html.match(new RegExp(`<b>\\s*${label}\\s*</b>\\s*:([^<]*)<br`, "i"))?.[1] ?? "");

/** Inside of ERP's <div id="printableArea">, found by scanning: a lazy regex rescans hostile pages per start. */
function printableArea(html: string): string | null {
  const lower = html.toLowerCase();
  const id = lower.search(/id=["']?printablearea\b/);
  const start = id < 0 ? -1 : lower.indexOf(">", id);
  const end = start < 0 ? -1 : lower.indexOf("</div>", start);
  return end < 0 ? null : html.slice(start + 1, end);
}

const singleSpaced = (line: string) => line.replace(/\s+/g, " ").trim();

/**
 * ERP's own page for one notice (ShowContent.jsp?year=…&id=…): the Type / Subject / Company header, then the notice
 * with its line breaks, which the notice grid strips. Runs of blank lines become one.
 */
export function parseNoticeDetailHtml(html: string): NoticeDetail | null {
  const area = printableArea(html);
  if (!area) return null;
  const header = area.match(/<b>\s*Company\s*<\/b>\s*:[^<]*<br\s*\/?>/i);
  if (!header || header.index === undefined) return null;
  // Source line breaks are just spacing in HTML; only <br> breaks a line (ERP writes both).
  const lines = htmlToText(area.slice(header.index + header[0].length).replace(/\s+/g, " "))
    .split("\n")
    .map(singleSpaced);
  const body = lines.filter((line, i) => line || lines[i - 1]).join("\n").trim();
  return { type: headerField(area, "Type"), subject: headerField(area, "Subject"), company: headerField(area, "Company"), body };
}

// Characters ERP's notice grid leaves out (or varies) while its notice page keeps them: Latin-1, Windows-1252
// punctuation (’ “ ” • – — … €), straight quotes (stripped by ERP's grid), and Word Joiner (U+2060, WhatsApp copy).
const WORD_JOINER = /\u2060/g;
const GRID_DROPS = /[\u0080-ÿŒœŠšŸŽžƒˆ˜–—‘-‚“-„†-•…‰‹›€™'"\u2060]/;
const SPACE = /\s/;
const skippable = (ch: string) => SPACE.test(ch) || GRID_DROPS.test(ch);

/**
 * True when `body` (from ERP's notice page) is the grid's `content` plus only what the grid drops: line breaks,
 * spaces and the characters above. Nothing in the grid may be missing or changed, and every space in the grid must
 * be a space or line break in the body, so an upload can never join two words or move where a link ends.
 */
export function sameNoticeText(body: string, content: string): boolean {
  const grid = singleSpaced(content.replace(WORD_JOINER, ""));
  if (!grid || !/\S/.test(body)) return false;
  let j = 0;
  for (let i = 0; i < grid.length; i += 1) {
    if (grid[i] === " ") {
      let sawSpace = false;
      while (j < body.length && skippable(body[j]) && body[j] !== grid[i + 1]) {
        sawSpace ||= SPACE.test(body[j]);
        j += 1;
      }
      if (!sawSpace) return false;
      continue;
    }
    while (j < body.length && body[j] !== grid[i] && skippable(body[j])) j += 1;
    if (body[j] !== grid[i]) return false;
    j += 1;
  }
  while (j < body.length && skippable(body[j])) j += 1;
  return j === body.length;
}
