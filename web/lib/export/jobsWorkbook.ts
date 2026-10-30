import ExcelJS from "exceljs";
import type { BoardJob } from "@/lib/board";
import { summarizeJob, type JobSummary } from "@/lib/jobs/summary";

const EXCEL_CELL_LIMIT = 32_000;

type Column = { header: string; width: number; value: (s: JobSummary, i: number) => unknown; wrap?: boolean };

const clip = (text: string | undefined) => (text ?? "").slice(0, EXCEL_CELL_LIMIT);
const cell = (value: unknown) => (typeof value === "string" ? clip(value) : value);

/** ERP's own "YYYY-MM-DD HH:MM", in IST. */
const ist = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 5.5 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 16).replace("T", " ");
};

// Same sheets and column order as the students' own CDC_Open_Listings_JD_and_Selection_Details.xlsx.
const SUMMARY: Column[] = [
  { header: "#", width: 5, value: (_, i) => i + 1 },
  { header: "Company", width: 32, value: (s) => s.company },
  { header: "Role", width: 34, value: (s) => s.role },
  { header: "CTC", width: 13, value: (s) => s.ctc },
  { header: "Cur", width: 6, value: (s) => s.currency },
  { header: "CGPA Cut-off", width: 9, value: (s) => s.cgpaCutoff },
  { header: "Shortlist from Resumes", width: 12, value: (s) => s.shortlistFromResumes },
  { header: "Written Test", width: 9, value: (s) => s.writtenTest },
  { header: "Test Mode", width: 9, value: (s) => s.testMode },
  { header: "Resume Upload End", width: 17, value: (s) => ist(s.resumeEnd) },
  { header: "Eligibility / Notes", width: 60, value: (s) => s.eligibility, wrap: true },
];

const LISTINGS: Column[] = [
  { header: "#", width: 5, value: (_, i) => i + 1 },
  { header: "Company", width: 32, value: (s) => s.company },
  { header: "Role / Designation", width: 34, value: (s) => s.role },
  { header: "CTC (grid)", width: 13, value: (s) => s.ctc },
  { header: "Currency", width: 8, value: (s) => s.currency },
  { header: "Resume Upload Start", width: 17, value: (s) => ist(s.resumeStart) },
  { header: "Resume Upload End", width: 17, value: (s) => ist(s.resumeEnd) },
  { header: "Shortlist from Resumes", width: 12, value: (s) => s.shortlistFromResumes },
  { header: "Written Test", width: 9, value: (s) => s.writtenTest },
  { header: "Test Mode", width: 9, value: (s) => s.testMode },
  { header: "CGPA Cut-off", width: 9, value: (s) => s.cgpaCutoff },
  { header: "Backlog Eligibility", width: 14, value: (s) => s.backlog },
  { header: "Open to PwD/DAP", width: 10, value: (s) => s.pwd },
  { header: "Gross (p.a.)", width: 12, value: (s) => s.gross },
  { header: "Base Salary", width: 12, value: (s) => s.base },
  { header: "Joining Bonus", width: 11, value: (s) => s.joiningBonus },
  { header: "Relocation Bonus", width: 11, value: (s) => s.relocationBonus },
  { header: "Retention Bonus", width: 11, value: (s) => s.retentionBonus },
  { header: "1st Year CTC", width: 12, value: (s) => s.firstYearCtc },
  { header: "Bond", width: 14, value: (s) => s.bond },
  { header: "Required Skill Set", width: 30, value: (s) => clip(s.skills), wrap: true },
  { header: "Job Description", width: 80, value: (s) => clip(s.description), wrap: true },
  { header: "CTC Breakup & Other Details (raw)", width: 60, value: (s) => clip(s.ctcBreakup), wrap: true },
  { header: "Eligibility / Notes", width: 60, value: (s) => s.eligibility, wrap: true },
];

function styleHeader(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E78" } };
  header.alignment = { vertical: "middle", wrapText: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
}

function addSheet(workbook: ExcelJS.Workbook, name: string, columns: Column[], summaries: JobSummary[]) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  sheet.columns = columns.map((c) => ({ header: c.header, width: c.width }));
  // Every text cell is clipped: values come from contributor-uploaded pages, and Excel rejects cells over 32,767 chars.
  summaries.forEach((s, i) => sheet.addRow(columns.map((c) => cell(c.value(s, i)))));
  columns.forEach((c, i) => {
    if (c.wrap) sheet.getColumn(i + 1).alignment = { wrapText: true, vertical: "top" };
  });
  sheet.getColumn(4).numFmt = "#,##0";
  styleHeader(sheet);
}

/** Every details-page label as its own column (first-seen order), so nothing ERP shows is lost. */
function addAllFields(workbook: ExcelJS.Workbook, rows: BoardJob[]) {
  const labels = [...new Set(rows.flatMap((r) => Object.keys(r.detail?.fields ?? {})))];
  const sheet = workbook.addWorksheet("All Fields", { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  sheet.columns = [
    { header: "Company", width: 32 },
    { header: "Role", width: 30 },
    { header: "Company ID", width: 11 },
    { header: "JNF ID", width: 8 },
    { header: "Academic Year", width: 12 },
    ...labels.map((label) => ({ header: label, width: Math.min(Math.max(label.length + 2, 14), 40) })),
  ];
  for (const job of rows) {
    sheet.addRow(
      [job.company, job.detail?.designation || job.profile, job.comId, job.jnfId, job.year].map(cell).concat(
        labels.map((label) => clip(job.detail?.fields[label])),
      ),
    );
  }
  styleHeader(sheet);
}

export async function buildJobsWorkbook(rows: BoardJob[], options: { myDepartment?: string } = {}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  const summaries = rows.map((job) => summarizeJob(job, options.myDepartment));
  addSheet(workbook, "Selection Summary", SUMMARY, summaries);
  addSheet(workbook, "Listings", LISTINGS, summaries);
  addAllFields(workbook, rows);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
