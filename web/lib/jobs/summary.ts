import type { BoardJob } from "@/lib/board";

/** One job in the shape of the student's "Listings" sheet: grid data plus the details and listing pages. */
export type JobSummary = {
  company: string;
  role: string;
  ctc: number | null;
  currency: string;
  resumeStart: string | null;
  resumeEnd: string | null;
  shortlistFromResumes: string;
  writtenTest: string;
  testMode: string;
  cgpaCutoff: string;
  backlog: string;
  pwd: string;
  gross: string;
  base: string;
  joiningBonus: string;
  relocationBonus: string;
  retentionBonus: string;
  firstYearCtc: string;
  bond: string;
  skills: string;
  description: string;
  ctcBreakup: string;
  eligibility: string;
};

type Departments = { name: string; programs: string[] }[];

const normalize = (label: string) => label.toLowerCase().replace(/\s+/g, " ").replace(/\s*:\s*$/, "").trim();

/** Detail-page value by label, ignoring case, spacing and a trailing colon. */
function field(fields: Record<string, string> | undefined, label: string): string {
  if (!fields) return "";
  const want = normalize(label);
  const key = Object.keys(fields).find((k) => normalize(k) === want);
  return key ? fields[key].trim() : "";
}

/** The detail-page fields the jobs list itself shows (the selection line and the CGPA cut-off); the rest load on open. */
const LIST_FIELD_LABELS = [
  "Shortlist from resumes",
  "Written Test",
  "If Yes, Mode",
  "Is there a CGPA Criteria?",
  "If Yes, minimum CGPA required",
  "Bonds",
  "Bond Duration",
  "Bond Amount",
].map(normalize);

export function listFields(fields: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter(([k]) => LIST_FIELD_LABELS.includes(normalize(k))));
}

function cgpaCutoff(job: BoardJob): string {
  const fromListing = job.listing?.cgpaCutoff.trim();
  if (fromListing) return fromListing;
  const fields = job.detail?.fields;
  const criterion = field(fields, "Is there a CGPA Criteria?");
  if (/^no$/i.test(criterion)) return "None";
  return field(fields, "If Yes, minimum CGPA required");
}

function bond(job: BoardJob): string {
  const fields = job.detail?.fields;
  const has = field(fields, "Bonds") || job.listing?.bond || "";
  if (!/^yes$/i.test(has)) return has;
  const extra = [field(fields, "Bond Duration"), field(fields, "Bond Amount")].filter((v) => v && v !== "0");
  return extra.length ? `Yes (${extra.join(", ")})` : "Yes";
}

// ERP's placeholders for "no description": "-", "NA", "N/A", "Nil". (No regex with two adjacent \W* runs: that
// backtracks quadratically on a long run of punctuation, and descriptions come from uploads.)
const PLACEHOLDERS = new Set(["", "na", "nil"]);
const written = (text: string) => (PLACEHOLDERS.has(text.replace(/\W+/g, "").toLowerCase()) ? "" : text);

/** The listing page usually carries the full JD; the details page sometimes only says "will be shared". */
function description(job: BoardJob): string {
  const a = written(job.listing?.description ?? "");
  const b = written(job.detail?.description ?? "");
  return a.length >= b.length ? a : b;
}

export function eligibilityNote(departments: Departments | null | undefined, myDepartment?: string): string {
  if (!departments || !departments.length) return "";
  if (!myDepartment) return `${departments.length} departments allowed`;
  const mine = departments.find((d) => d.name === myDepartment);
  if (!mine) return `${myDepartment} isn't in the allowed list`;
  return `Allowed for ${mine.name}: ${mine.programs.join("; ")}`;
}

export function summarizeJob(job: BoardJob, myDepartment?: string): JobSummary {
  const fields = job.detail?.fields;
  const writtenTest = field(fields, "Written Test");
  const perks = field(fields, "Any other perks/ benefits/ components");
  return {
    company: job.company,
    role: job.detail?.designation || job.profile,
    ctc: job.ctc,
    currency: job.currency,
    resumeStart: job.resumeStart,
    resumeEnd: job.resumeEnd,
    shortlistFromResumes: field(fields, "Shortlist from resumes"),
    writtenTest,
    testMode: /^no$/i.test(writtenTest) ? "-" : field(fields, "If Yes, Mode"),
    cgpaCutoff: cgpaCutoff(job),
    backlog: field(fields, "Backlog Eligibility"),
    pwd: field(fields, "Is the position also open to PwD/ DAP?"),
    gross: field(fields, "Gross (per Annum)"),
    base: field(fields, "Base Salary"),
    joiningBonus: field(fields, "Joining Bonus, if any"),
    relocationBonus: field(fields, "Relocation Bonus, if any"),
    retentionBonus: field(fields, "Retention Bonus, if any"),
    firstYearCtc: field(fields, "1st Year CTC"),
    bond: bond(job),
    skills: field(fields, "Required Skill Set"),
    description: description(job),
    ctcBreakup: [field(fields, "CTC Breakup"), perks && `Other: ${perks}`].filter(Boolean).join("\n"),
    eligibility: eligibilityNote(job.listing?.departments, myDepartment),
  };
}

/** Every department any listing allows, for the "my department" picker. */
export function departmentOptions(jobs: BoardJob[]): string[] {
  return [...new Set(jobs.flatMap((j) => (j.listing?.departments ?? []).map((d) => d.name)))].sort();
}
