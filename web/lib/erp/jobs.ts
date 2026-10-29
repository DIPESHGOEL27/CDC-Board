import { gridRows, htmlToText, inlineText, titleAttr } from "./html";
import { parseIstDateTime } from "./time";

/** A job listing as shared on the board. Has no application status: that column is per student. */
export type JobListing = {
  jobKey: string;
  year: string;
  comId: string;
  jnfId: string;
  company: string;
  profile: string;
  ctc: number | null;
  currency: string;
  hasCompanyDetails: boolean;
  hasPPT: boolean;
  hasJD: boolean;
  resumeStart: Date | null;
  resumeEnd: Date | null;
  interviewDate: string;
  contract: string;
};

export type JobDetail = {
  formType: string;
  designation: string;
  description: string;
  fields: Record<string, string>;
};

const cellText = (cell: string) => titleAttr(cell) || inlineText(cell);

/**
 * Job grid XML (jqqueryid=37). Cell order: 0 company, 1 company details, 2 PPT, 3 designation,
 * 4 apply, 5 CTC, 6 currency, 7 JD, 8 application status (ignored), 9 resume start,
 * 10 resume end, 11 interview date, 12 contract.
 */
export function parseJobListXml(xml: string): JobListing[] {
  const jobs: JobListing[] = [];

  for (const cells of gridRows(xml)) {
    if (cells.length < 11) continue;
    const company = cellText(cells[0]);
    const jnfCall = cells[3].match(
      /TPJNFView\(\s*["'](\d+)["']\s*,\s*["'](\d+)["']\s*,\s*["'](\d{4}-\d{4})["']/,
    );
    if (!company || !jnfCall) continue;

    const [, jnfId, comId, year] = jnfCall;
    const ctc = Number(inlineText(cells[5]));
    jobs.push({
      jobKey: `${year}-${comId}-${jnfId}`,
      year,
      comId,
      jnfId,
      company,
      profile: cellText(cells[3]),
      ctc: inlineText(cells[5]) !== "" && Number.isFinite(ctc) ? ctc : null,
      currency: inlineText(cells[6]),
      hasCompanyDetails: Boolean(titleAttr(cells[1])),
      hasPPT: Boolean(titleAttr(cells[2])),
      hasJD: Boolean(titleAttr(cells[7])),
      resumeStart: parseIstDateTime(inlineText(cells[9])),
      resumeEnd: parseIstDateTime(inlineText(cells[10])),
      interviewDate: cells[11] ? inlineText(cells[11]) : "",
      contract: cells[12] ? inlineText(cells[12]) : "",
    });
  }

  return jobs;
}

/** JnfMoreDet.jsp page. Returns null when the page is not a job detail page (e.g. a login redirect). */
export function parseJobDetailHtml(html: string): JobDetail | null {
  if (!/<h4>\s*Job Profile\s*<\/h4>/i.test(html)) return null;

  const profileRow = html.match(/<h4>\s*Job Profile\s*<\/h4>[\s\S]*?<tbody>\s*<tr>([\s\S]*?)<\/tr>/i);
  const profileCells = profileRow
    ? [...profileRow[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => inlineText(m[1]))
    : [];
  const description = html.match(/<h4>\s*Job Description\s*<\/h4>\s*<div>([\s\S]*?)<\/div>\s*(?=<h4>)/i);

  // Label/value pairs: <div class="col-xs-3 text-left"><div>Label :</div></div>
  //                    <div class="col-xs-3"><div><b>Value</b></div></div>
  const fields: Record<string, string> = {};
  const pairs = html.matchAll(
    /<div class="col-xs-3 text-left">\s*<div>([\s\S]*?)<\/div>\s*<\/div>\s*<div class="col-xs-3">\s*<div>([\s\S]*?)<\/div>\s*<\/div>/g,
  );
  for (const [, rawLabel, rawValue] of pairs) {
    const label = inlineText(rawLabel).replace(/\s*:\s*$/, "");
    if (!label) continue;
    let unique = label;
    for (let n = 2; unique in fields; n++) unique = `${label} (${n})`;
    fields[unique] = inlineText(rawValue);
  }

  return {
    formType: profileCells[0] ?? "",
    designation: profileCells[1] ?? "",
    description: description ? htmlToText(description[1]) : "",
    fields,
  };
}
