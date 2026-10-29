// =============================================================================
// job-parser.js — Pure parsers for the CDC job board (no network, no DB)
//   parseJobListXML()   : jqGrid XML from ERPMonitoring.htm?jqqueryid=37
//   parseJobDetailHTML(): JnfMoreDet.jsp page (profile, description, details)
// =============================================================================

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(str) {
  return str.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
    if (code[0] === "#") {
      const num =
        code[1].toLowerCase() === "x"
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isNaN(num) ? match : String.fromCodePoint(num);
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function inlineText(html) {
  return htmlToText(html).replace(/\s+/g, " ").trim();
}

function titleAttr(cellHtml) {
  const match = cellHtml.match(/title=(['"])(.*?)\1/s);
  return match ? decodeEntities(match[2]).trim() : "";
}

function cellText(cellHtml) {
  return titleAttr(cellHtml) || inlineText(cellHtml);
}

// "2026-10-17 13:00" -> "2026-10-17 13:00:00"; anything else -> null
function normalizeDateTime(raw) {
  const match = (raw || "").match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:00` : null;
}

/**
 * Parse the job list XML. Cell order (grid37 colNames):
 *  0 Company, 1 Company details, 2 PPT, 3 Designation, 4 Apply, 5 CTC,
 *  6 Currency, 7 JD download, 8 Application status, 9 Resume start,
 *  10 Resume end, 11 Interview date confirmed, 12 Contract
 *
 * @param {string} xml
 * @returns {Array<object>} one entry per (company, JNF)
 */
function parseJobListXML(xml) {
  const jobs = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const cells = [
      ...rowMatch[1].matchAll(/<cell>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/cell>/g),
    ].map((m) => m[1]);
    if (cells.length < 11) continue;

    const company = cellText(cells[0]);
    const profile = cellText(cells[3]);
    const jnfCall = cells[3].match(
      /TPJNFView\(\s*["'](\d+)["']\s*,\s*["'](\d+)["']\s*,\s*["'](\d{4}-\d{4})["']/,
    );
    if (!company || !jnfCall) continue;

    const [, jnfId, comId, year] = jnfCall;
    const ctc = Number(cells[5]);

    jobs.push({
      jobKey: `${year}-${comId}-${jnfId}`,
      year,
      comId,
      jnfId,
      company,
      profile,
      ctc: Number.isFinite(ctc) ? ctc : null,
      currency: inlineText(cells[6]),
      hasCompanyDetails: Boolean(titleAttr(cells[1])),
      hasPPT: Boolean(titleAttr(cells[2])),
      hasJD: Boolean(titleAttr(cells[7])),
      applicationStatus: inlineText(cells[8]),
      resumeStart: normalizeDateTime(cells[9]),
      resumeEnd: normalizeDateTime(cells[10]),
      interviewDate: cells[11] ? inlineText(cells[11]) : "",
      contract: cells[12] ? inlineText(cells[12]) : "",
    });
  }

  return jobs;
}

/**
 * Parse a JnfMoreDet.jsp page.
 * @param {string} html
 * @returns {{formType: string, designation: string, description: string, fields: Record<string,string>} | null}
 *          null when the page isn't a job detail page (e.g. a login redirect)
 */
function parseJobDetailHTML(html) {
  if (!html.includes("Job Profile")) return null;

  const profileRow = html.match(
    /<h4>\s*Job Profile\s*<\/h4>[\s\S]*?<tbody>\s*<tr>([\s\S]*?)<\/tr>/i,
  );
  const profileCells = profileRow
    ? [...profileRow[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
        inlineText(m[1]),
      )
    : [];

  const descMatch = html.match(
    /<h4>\s*Job Description\s*<\/h4>\s*<div>([\s\S]*?)<\/div>\s*(?=<h4>)/i,
  );

  // Label/value pairs: <div class="col-xs-3 text-left"><div>Label :</div></div>
  //                    <div class="col-xs-3"><div><b>Value</b></div></div>
  const fields = {};
  const pairRegex =
    /<div class="col-xs-3 text-left">\s*<div>([\s\S]*?)<\/div>\s*<\/div>\s*<div class="col-xs-3">\s*<div>([\s\S]*?)<\/div>\s*<\/div>/g;
  let pair;
  while ((pair = pairRegex.exec(html)) !== null) {
    const label = inlineText(pair[1]).replace(/\s*:\s*$/, "");
    if (!label) continue;
    let uniqueLabel = label;
    for (let n = 2; uniqueLabel in fields; n++) uniqueLabel = `${label} (${n})`;
    fields[uniqueLabel] = inlineText(pair[2]);
  }

  return {
    formType: profileCells[0] || "",
    designation: profileCells[1] || "",
    description: descMatch ? htmlToText(descMatch[1]) : "",
    fields,
  };
}

module.exports = { parseJobListXML, parseJobDetailHTML, normalizeDateTime };
