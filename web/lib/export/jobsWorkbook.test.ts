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
  resumeStart: "2026-10-29T11:30:00.000Z",
  resumeEnd: "2026-10-31T10:30:00.000Z",
  status: "open",
  verified: i % 2 === 0,
  sightings: 1,
  sighted: true,
  starred: false,
  detail: { formType: "PLACEMENT", designation: "Analyst", description: "Do things", fields },
});

describe("buildJobsWorkbook", () => {
  it("writes one row per job with fixed and detail-label columns", async () => {
    const buffer = await buildJobsWorkbook([job(1, { Bonds: "No" }), job(2, { "Minimum CGPA": "7.0" })]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(buffer).buffer);
    const sheet = wb.getWorksheet("Job Listings");
    expect(sheet?.rowCount).toBe(3);
    const header = (sheet?.getRow(1).values as string[]).slice(1);
    expect(header).toContain("Verified");
    expect(header).toContain("Bonds");
    expect(header).toContain("Minimum CGPA");
    expect(sheet?.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(sheet?.getRow(2).getCell(6).value).toBe(17); // CTC (LPA)
  });
});
