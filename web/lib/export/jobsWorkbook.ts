import ExcelJS from "exceljs";
import type { BoardJob } from "@/lib/board";

const EXCEL_CELL_LIMIT = 32_000;
const INR_PER_LPA = 100_000;

const FIXED_COLUMNS: Partial<ExcelJS.Column>[] = [
  { header: "Company", key: "company", width: 32 },
  { header: "Profile", key: "profile", width: 30 },
  { header: "Form Type", key: "formType", width: 13 },
  { header: "CTC", key: "ctc", width: 13, style: { numFmt: "#,##0" } },
  { header: "Currency", key: "currency", width: 9 },
  { header: "CTC (LPA, INR only)", key: "ctcLpa", width: 12, style: { numFmt: "0.0" } },
  { header: "Status", key: "status", width: 10 },
  { header: "Resume Upload Start (IST)", key: "resumeStart", width: 18 },
  { header: "Resume Upload End (IST)", key: "resumeEnd", width: 18 },
  { header: "Verified", key: "verified", width: 9 },
  { header: "JD Available", key: "hasJD", width: 11 },
  { header: "PPT Available", key: "hasPPT", width: 12 },
  { header: "Company ID", key: "comId", width: 11 },
  { header: "JNF ID", key: "jnfId", width: 8 },
  { header: "Academic Year", key: "year", width: 12 },
  { header: "Job Description", key: "description", width: 70 },
];

const clip = (text: string | undefined) => (text ?? "").slice(0, EXCEL_CELL_LIMIT);
const yesNo = (flag: boolean) => (flag ? "Yes" : "No");
const ist = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }) : "";

/** Fixed columns, then one column per detail label seen across all jobs (first-seen order). */
export async function buildJobsWorkbook(rows: BoardJob[]): Promise<Buffer> {
  const labels = [...new Set(rows.flatMap((r) => Object.keys(r.detail?.fields ?? {})))];
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("Job Listings", { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  sheet.columns = [
    ...FIXED_COLUMNS,
    ...labels.map((label, i) => ({ header: label, key: `field${i}`, width: Math.min(Math.max(label.length + 2, 14), 40) })),
  ];

  for (const job of rows) {
    const row: Record<string, unknown> = {
      company: job.company,
      profile: job.profile,
      formType: job.detail?.formType ?? "",
      ctc: job.ctc,
      currency: job.currency,
      ctcLpa: job.currency === "INR" && job.ctc != null ? job.ctc / INR_PER_LPA : null,
      status: job.status,
      resumeStart: ist(job.resumeStart),
      resumeEnd: ist(job.resumeEnd),
      verified: yesNo(job.verified),
      hasJD: yesNo(job.hasJD),
      hasPPT: yesNo(job.hasPPT),
      comId: job.comId,
      jnfId: job.jnfId,
      year: job.year,
      description: clip(job.detail?.description),
    };
    labels.forEach((label, i) => {
      row[`field${i}`] = clip(job.detail?.fields[label]);
    });
    sheet.addRow(row);
  }

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E78" } };
  header.alignment = { vertical: "middle", wrapText: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
