import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { BoardJob } from "@/lib/board";
import { buildJobsWorkbook } from "./jobsWorkbook";

const job = (i: number, fields: Record<string, string> = {}): BoardJob => ({
  jobKey: `2026-2027-${i}-1`,
  year: "2026-2027",
  comId: String(i),
  jnfId: "1",
  company: `Company ${i}`,
  profile: "Analyst",
  ctc: 1_700_000,
  currency: "INR",
  hasPPT: false,
  hasJD: true,
  documents: [],
  resumeStart: "2026-10-29T11:30:00.000Z",
  resumeEnd: "2026-10-31T10:30:00.000Z",
  status: "open",
  verified: i % 2 === 0,
  sightings: 1,
  sighted: true,
  forMe: true,
  starred: false,
  mark: null,
  applied: false,
  trimmed: false,
  detail: { formType: "PLACEMENT", designation: "Analyst", description: "Do things", fields },
  listing: {
    cgpaCutoff: "7.0",
    bond: "",
    additionalCriteria: "",
    description: "Do things, in full.",
    departments: [{ name: "OCEAN ENGG AND NAVAL ARCHITECTURE", programs: ["B.TECH --- OCEAN ENGG & NAVAL ARCH(B.TECH 4Y)"] }],
  },
});

const load = async (buffer: Buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(buffer).buffer);
  return wb;
};
const headers = (sheet: ExcelJS.Worksheet | undefined) => (sheet?.getRow(1).values as string[]).slice(1);

describe("buildJobsWorkbook", () => {
  it("writes the Selection Summary and Listings sheets in the student's column order", async () => {
    const wb = await load(
      await buildJobsWorkbook([job(1, { "Written Test": "Yes", "If Yes, Mode": "Online", "Shortlist from resumes": "No" })], {
        myDepartment: "OCEAN ENGG AND NAVAL ARCHITECTURE",
      }),
    );
    expect(wb.worksheets.map((s) => s.name)).toEqual(["Selection Summary", "Listings", "All Fields"]);

    const summary = wb.getWorksheet("Selection Summary");
    expect(headers(summary)).toEqual([
      "#",
      "Company",
      "Role",
      "CTC",
      "Cur",
      "CGPA Cut-off",
      "Shortlist from Resumes",
      "Written Test",
      "Test Mode",
      "Resume Upload End",
      "Eligibility / Notes",
    ]);
    const row = (summary?.getRow(2).values as unknown[]).slice(1);
    expect(row).toEqual([
      1,
      "Company 1",
      "Analyst",
      1_700_000,
      "INR",
      "7.0",
      "No",
      "Yes",
      "Online",
      "2026-10-31 16:00",
      "Allowed for OCEAN ENGG AND NAVAL ARCHITECTURE: B.TECH --- OCEAN ENGG & NAVAL ARCH(B.TECH 4Y)",
    ]);

    expect(headers(wb.getWorksheet("Listings"))).toEqual([
      "#",
      "Company",
      "Role / Designation",
      "CTC (grid)",
      "Currency",
      "Resume Upload Start",
      "Resume Upload End",
      "Shortlist from Resumes",
      "Written Test",
      "Test Mode",
      "CGPA Cut-off",
      "Backlog Eligibility",
      "Open to PwD/DAP",
      "Gross (p.a.)",
      "Base Salary",
      "Joining Bonus",
      "Relocation Bonus",
      "Retention Bonus",
      "1st Year CTC",
      "Bond",
      "Required Skill Set",
      "Job Description",
      "CTC Breakup & Other Details (raw)",
      "Eligibility / Notes",
    ]);
    expect(wb.getWorksheet("Listings")?.getRow(2).getCell(22).value).toBe("Do things, in full.");
  });

  it("keeps every details-page label on the All Fields sheet", async () => {
    const wb = await load(await buildJobsWorkbook([job(1, { Bonds: "No" }), job(2, { "Minimum CGPA": "7.0" })]));
    const sheet = wb.getWorksheet("All Fields");
    expect(sheet?.rowCount).toBe(3);
    expect(headers(sheet)).toContain("Bonds");
    expect(headers(sheet)).toContain("Minimum CGPA");
    expect(sheet?.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
  });
});
