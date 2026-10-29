// =============================================================================
// job-export.js — Build the "Job Listings" Excel workbook
// =============================================================================
const ExcelJS = require("exceljs");

const EXCEL_CELL_LIMIT = 32000;
const INR_PER_LPA = 100000;

const FIXED_COLUMNS = [
  { header: "Company", key: "company", width: 32 },
  { header: "Profile", key: "profile", width: 30 },
  { header: "Form Type", key: "formType", width: 13 },
  { header: "CTC", key: "ctc", width: 13, style: { numFmt: "#,##0" } },
  { header: "Currency", key: "currency", width: 9 },
  { header: "CTC (LPA, INR only)", key: "ctcLpa", width: 12, style: { numFmt: "0.0" } },
  { header: "Status", key: "status", width: 10 },
  { header: "Resume Upload Start", key: "resumeStart", width: 18 },
  { header: "Resume Upload End", key: "resumeEnd", width: 18 },
  { header: "Application Status", key: "applicationStatus", width: 12 },
  { header: "JD Available", key: "hasJD", width: 11 },
  { header: "PPT Available", key: "hasPPT", width: 12 },
  { header: "Company ID", key: "comId", width: 11 },
  { header: "JNF ID", key: "jnfId", width: 8 },
  { header: "Academic Year", key: "year", width: 12 },
  { header: "Job Description", key: "description", width: 70 },
];

const clip = (text) => (text || "").slice(0, EXCEL_CELL_LIMIT);
const shortDate = (dateTime) => (dateTime ? dateTime.slice(0, 16) : "");
const yesNo = (flag) => (flag ? "Yes" : "No");

/** Detail-page labels across all jobs, in first-seen order. */
function collectFieldLabels(jobs) {
  const labels = new Set();
  for (const job of jobs) {
    for (const label of Object.keys(job.fields || {})) labels.add(label);
  }
  return [...labels];
}

/**
 * @param {Array<object>} jobs listings with `status` and `fields` populated
 * @returns {Promise<Buffer>} .xlsx bytes
 */
async function buildJobWorkbook(jobs) {
  const fieldLabels = collectFieldLabels(jobs);
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Job Listings", {
    views: [{ state: "frozen", ySplit: 1, xSplit: 2 }],
  });
  sheet.columns = [
    ...FIXED_COLUMNS,
    ...fieldLabels.map((label, i) => ({
      header: label,
      key: `field${i}`,
      width: Math.min(Math.max(label.length + 2, 14), 40),
    })),
  ];

  for (const job of jobs) {
    const row = {
      company: job.company,
      profile: job.profile,
      formType: job.formType,
      ctc: job.ctc,
      currency: job.currency,
      ctcLpa: job.currency === "INR" && job.ctc != null ? job.ctc / INR_PER_LPA : null,
      status: job.status,
      resumeStart: shortDate(job.resumeStart),
      resumeEnd: shortDate(job.resumeEnd),
      applicationStatus: job.applicationStatus,
      hasJD: yesNo(job.hasJD),
      hasPPT: yesNo(job.hasPPT),
      comId: job.comId,
      jnfId: job.jnfId,
      year: job.year,
      description: clip(job.description),
    };
    fieldLabels.forEach((label, i) => {
      row[`field${i}`] = clip(job.fields?.[label]);
    });
    sheet.addRow(row);
  }

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E78" } };
  header.alignment = { vertical: "middle", wrapText: true };
  header.height = 30;

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    row.alignment = { vertical: "top", wrapText: true };
    row.height = 45;
  });
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };

  return workbook.xlsx.writeBuffer();
}

module.exports = { buildJobWorkbook };
