import { gridRows, htmlToText, titleAttr } from "./html";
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
