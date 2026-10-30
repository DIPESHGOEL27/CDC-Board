import { htmlToText, inlineText } from "./html";

/** ERP's listing page for one job (TPJNFView.jsp): the profile table, full JD and allowed departments. */
export type JobListingPage = {
  company: string;
  formType: string;
  designation: string;
  ctcText: string;
  bond: string;
  additionalCriteria: string;
  cgpaCutoff: string;
  description: string;
  departments: { name: string; programs: string[] }[];
};

const PROFILE_COLUMNS: Record<string, keyof JobListingPage> = {
  "form type": "formType",
  designation: "designation",
  "cost to company per year": "ctcText",
  "bond / service contract": "bond",
  "additional criteria": "additionalCriteria",
  "cgpa cut-off": "cgpaCutoff",
};

export function isJobListingPage(html: string): boolean {
  return /class="header"[^>]*>\s*Job Profile\s*</i.test(html) && /Cost to Company per year/i.test(html);
}

function profileTable(html: string): Partial<JobListingPage> {
  const table = html.match(/>\s*Job Profile\s*<\/td>[\s\S]*?<table>([\s\S]*?)<\/table>/i);
  if (!table) return {};
  const heads = [...table[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => inlineText(m[1]).toLowerCase());
  const valueRow = table[1].split(/<\/tr>/i).find((row) => /<td/i.test(row)) ?? "";
  const values = [...valueRow.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => inlineText(m[1]));
  const out: Partial<Record<keyof JobListingPage, string>> = {};
  heads.forEach((head, i) => {
    const key = PROFILE_COLUMNS[head];
    if (key) out[key] = values[i] ?? "";
  });
  return out as Partial<JobListingPage>;
}

/** Department header rows are grey; each programme row ("B.TECH --- …") belongs to the header above it. */
function departments(html: string): JobListingPage["departments"] {
  const start = html.search(/Allowed Departments and degrees/i);
  if (start < 0) return [];
  const groups: JobListingPage["departments"] = [];
  for (const m of html.slice(start).matchAll(/<td colspan="6"( style="background-color:\s*lightgrey;?")?>([\s\S]*?)<\/td>/gi)) {
    const text = inlineText(m[2]);
    if (!text) continue;
    if (m[1]) groups.push({ name: text, programs: [] });
    else if (text.includes(" --- ") && groups.length) groups[groups.length - 1].programs.push(text);
  }
  return groups;
}

export function parseJobListingHtml(html: string): JobListingPage | null {
  if (!isJobListingPage(html ?? "")) return null;
  const company = html.match(/>\s*Company\s*:\s*([^<]*)</i);
  const description = html.match(/class="header">\s*Job Description\s*<\/td>\s*<\/tr>\s*<tr>\s*<td colspan="6">([\s\S]*?)<\/td>/i);
  return {
    company: company ? inlineText(company[1]) : "",
    formType: "",
    designation: "",
    ctcText: "",
    bond: "",
    additionalCriteria: "",
    cgpaCutoff: "",
    ...profileTable(html),
    description: description ? htmlToText(description[1]) : "",
    departments: departments(html),
  };
}
