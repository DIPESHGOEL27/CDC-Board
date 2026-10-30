import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyErpResponse } from "./classify";
import { parseJobListingHtml } from "./listing";

const read = (name: string) => readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), "latin1");
const LISTING = read("job-listing.html");

describe("parseJobListingHtml", () => {
  const page = parseJobListingHtml(LISTING);

  it("reads the job profile table", () => {
    expect(page).toMatchObject({
      company: "Capital One Services India Pvt. Ltd.",
      formType: "PLACEMENT",
      designation: "Associate - BusinessAnalyst",
      ctcText: "3850000 INR",
      bond: "",
      additionalCriteria: "",
      cgpaCutoff: "7.0",
    });
  });

  it("keeps the full job description with its line breaks", () => {
    expect(page?.description.startsWith("At Capital One data is at the center of everything we do.")).toBe(true);
    expect(page?.description).toContain("\n");
    expect(page?.description).not.toMatch(/<[a-z]/i);
  });

  it("groups allowed programmes under their departments as ERP shows them", () => {
    expect(page?.departments).toHaveLength(19);
    expect(page?.departments[0]).toEqual({
      name: "AEROSPACE ENGINEERING",
      programs: [
        "B.TECH --- AEROSPACE ENGINEERING(B.TECH 4Y)",
        "DUAL DEGREE --- AEROSPACE ENGINEERING/ARTIFICIAL INTELLIGENCE MACHINE LEARNING AND APPLICATIONS",
        "DUAL DEGREE --- AEROSPACE ENGINEERING/ENGINEERING ENTREPRENEURSHIP",
        "DUAL DEGREE --- AEROSPACE ENGINEERING/FINANCIAL ENGINEERING",
        "DUAL DEGREE --- AEROSPACE ENGINEERING (M.TECH DUAL 5Y)",
      ],
    });
    expect(page?.departments.flatMap((d) => d.programs)).toHaveLength(105);
    expect(page?.departments.map((d) => d.name)).toContain("OCEAN ENGG AND NAVAL ARCHITECTURE");
  });

  it("returns null for other ERP pages", () => {
    expect(parseJobListingHtml(read("job-detail.html"))).toBeNull();
    expect(parseJobListingHtml(read("login.html"))).toBeNull();
    expect(parseJobListingHtml("")).toBeNull();
  });

  it("is recognised by classifyErpResponse", () => {
    expect(classifyErpResponse(LISTING)).toBe("job_listing");
    expect(classifyErpResponse(read("job-detail.html"))).toBe("job_detail");
  });
  it("reads internship pages, which show a stipend instead of CTC", () => {
    const internship = read("job-listing-internship.html");
    expect(classifyErpResponse(internship)).toBe("job_listing");
    expect(parseJobListingHtml(internship)).toMatchObject({
      company: "Tata Capital Ltd",
      formType: "INTERNSHIP",
      stipend: "45000 INR",
      ctcText: "",
      cgpaCutoff: "0.0",
    });
    expect(parseJobListingHtml(internship)?.departments).toHaveLength(31);
  });

  it("caps sizes so a crafted page can't bloat every visitor's job list", () => {
    const programs = Array.from({ length: 200 }, (_, i) => `<tr><td colspan="6">B.TECH --- ${"P".repeat(500)}${i}</td></tr>`).join("");
    const depts = Array.from(
      { length: 300 },
      (_, i) => `<tr><td colspan="6" style="background-color: lightgrey;">${"D".repeat(500)}${i}</td></tr>${programs}`,
    ).join("");
    const html =
      `<tr><td class="header">Company : X</td></tr><tr><td class="header">Job Profile</td></tr><tr><td><table>` +
      `<tr><th>Form Type</th><th>Cost to Company per year</th></tr><tr><td>PLACEMENT</td><td>${"9".repeat(5000)}</td></tr></table></td></tr>` +
      `<tr><td colspan="6" class="header">Job Description</td></tr><tr><td colspan="6">${"J".repeat(100_000)}</td></tr>` +
      `<tr><td colspan="6" class="header">Allowed Departments and degrees</td></tr>${depts}`;
    const page = parseJobListingHtml(html);
    expect(page?.description.length).toBeLessThanOrEqual(20_000);
    expect(page?.ctcText.length).toBeLessThanOrEqual(200);
    expect(page?.departments.length).toBeLessThanOrEqual(60);
    expect(Math.max(...(page?.departments ?? []).map((d) => d.programs.length))).toBeLessThanOrEqual(80);
    expect(Math.max(...(page?.departments ?? []).map((d) => d.name.length))).toBeLessThanOrEqual(200);
  });
});
