import { htmlToText, inlineText } from "./html";

/** ERP's listing page for one job (TPJNFView.jsp): the profile table, full JD and allowed departments. */
export type JobListingPage = {
  company: string;
  formType: string;
  designation: string;
  ctcText: string;
  stipend: string; // internship pages show "Stipend per month" instead of CTC
  bond: string;
  additionalCriteria: string;
  cgpaCutoff: string;
  description: string;
  departments: { name: string; programs: string[] }[];
};

type TextField = Exclude<keyof JobListingPage, "departments">;

// Contributors upload these pages, so every field is capped: one crafted page must not bloat every visitor's job list.
const MAX_FIELD = 200;
const MAX_DESCRIPTION = 20_000;
const MAX_DEPARTMENTS = 60;
const MAX_PROGRAMS = 80;

const PROFILE_COLUMNS: Record<string, TextField> = {
  "form type": "formType",
  designation: "designation",
  "cost to company per year": "ctcText",
  "stipend per month": "stipend",
  "bond / service contract": "bond",
  "additional criteria": "additionalCriteria",
  "cgpa cut-off": "cgpaCutoff",
};

const cap = (text: string, max = MAX_FIELD) => text.slice(0, max);

export function isJobListingPage(html: string): boolean {
  return (
    /class="header"[^>]*>\s*Job Profile\s*</i.test(html) && /Cost to Company per year|Stipend per month/i.test(html)
  );
}

function profileTable(html: string): Partial<Record<TextField, string>> {
  const table = html.match(/>\s*Job Profile\s*<\/td>[\s\S]*?<table>([\s\S]*?)<\/table>/i);
  if (!table) return {};
  const heads = [...table[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => inlineText(m[1]).toLowerCase());
  const valueRow = table[1].split(/<\/tr>/i).find((row) => /<td/i.test(row)) ?? "";
  const values = [...valueRow.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => inlineText(m[1]));
  const out: Partial<Record<TextField, string>> = {};
  heads.forEach((head, i) => {
    const key = PROFILE_COLUMNS[head];
    if (key) out[key] = cap(values[i] ?? "");
  });
  return out;
}

/** Department header rows are grey; each programme row ("B.TECH --- …") belongs to the header above it. */
function departments(html: string): JobListingPage["departments"] {
  const start = html.search(/Allowed Departments and degrees/i);
  if (start < 0) return [];
  const groups: JobListingPage["departments"] = [];
  for (const m of html.slice(start).matchAll(/<td colspan="6"( style="background-color:\s*lightgrey;?")?>([\s\S]*?)<\/td>/gi)) {
    const text = cap(inlineText(m[2]));
    if (!text) continue;
    const current = groups[groups.length - 1];
    if (m[1]) {
      if (groups.length >= MAX_DEPARTMENTS) break;
      groups.push({ name: text, programs: [] });
    } else if (text.includes(" --- ") && current && current.programs.length < MAX_PROGRAMS) {
      current.programs.push(text);
    }
  }
  return groups;
}

export function parseJobListingHtml(html: string): JobListingPage | null {
  if (!isJobListingPage(html ?? "")) return null;
  const company = html.match(/>\s*Company\s*:\s*([^<]*)</i);
  const description = html.match(/class="header">\s*Job Description\s*<\/td>\s*<\/tr>\s*<tr>\s*<td colspan="6">([\s\S]*?)<\/td>/i);
  return {
    company: company ? cap(inlineText(company[1])) : "",
    formType: "",
    designation: "",
    ctcText: "",
    stipend: "",
    bond: "",
    additionalCriteria: "",
    cgpaCutoff: "",
    ...profileTable(html),
    description: description ? cap(htmlToText(description[1]), MAX_DESCRIPTION) : "",
    departments: departments(html),
  };
}
