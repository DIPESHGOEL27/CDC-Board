import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BoardJob } from "@/lib/board";
import { parseJobDetailHtml } from "@/lib/erp/jobs";
import { parseJobListingHtml } from "@/lib/erp/listing";
import { departmentOptions, eligibilityNote, summarizeJob } from "./summary";

const read = (name: string, enc: BufferEncoding = "utf8") =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), enc);
const detail = parseJobDetailHtml(read("job-detail.html"));
const listing = parseJobListingHtml(read("job-listing.html", "latin1"));

const job = (over: Partial<BoardJob> = {}): BoardJob => ({
  jobKey: "2026-2027-92-2",
  year: "2026-2027",
  comId: "92",
  jnfId: "2",
  company: "Capital One Services India Pvt. Ltd.",
  profile: "Associate - BusinessAnalyst",
  ctc: 3850000,
  currency: "INR",
  hasPPT: false,
  hasJD: true,
  documents: [],
  resumeStart: "2026-10-28T04:30:00.000Z",
  resumeEnd: "2026-10-29T11:30:00.000Z",
  status: "open",
  verified: true,
  sightings: 2,
  sighted: true,
  forMe: true,
  starred: false,
  mark: null,
  applied: false,
  trimmed: false,
  detail,
  listing: listing && {
    cgpaCutoff: listing.cgpaCutoff,
    bond: listing.bond,
    additionalCriteria: listing.additionalCriteria,
    description: listing.description,
    departments: listing.departments,
  },
  ...over,
});

describe("summarizeJob", () => {
  it("fills the Listings columns from the details and listing pages", () => {
    const s = summarizeJob(job(), "OCEAN ENGG AND NAVAL ARCHITECTURE");
    expect(s).toMatchObject({
      company: "Capital One Services India Pvt. Ltd.",
      role: "Associate - BusinessAnalyst",
      ctc: 3850000,
      currency: "INR",
      shortlistFromResumes: "Yes",
      writtenTest: "Yes",
      testMode: "",
      cgpaCutoff: "7.0",
      backlog: "No",
      pwd: "Yes",
      gross: "3850000",
      base: "2700000",
      joiningBonus: "100000",
      relocationBonus: "250000",
      retentionBonus: "100000",
      firstYearCtc: "3750000",
      bond: "No",
      skills: "Mentioned in JD",
    });
    expect(s.ctcBreakup.startsWith("Total- 38.5 LPA")).toBe(true);
    expect(s.ctcBreakup).toContain("Group Medical Insurance");
    expect(s.description.startsWith("At Capital One data is at the center")).toBe(true);
    expect(s.eligibility).toMatch(/^Allowed for OCEAN ENGG AND NAVAL ARCHITECTURE: /);
  });

  it("works before the details or listing page has been fetched", () => {
    const s = summarizeJob(job({ detail: null, listing: null }));
    expect(s).toMatchObject({ cgpaCutoff: "", writtenTest: "", description: "", eligibility: "" });
  });

  it("treats ERP's '-' placeholder as no written description", () => {
    const blank = (text: string) => ({ ...listing!, departments: [], description: text });
    expect(summarizeJob(job({ detail: detail && { ...detail, description: "-" }, listing: blank(" - ") })).description).toBe("");
    expect(summarizeJob(job({ detail: null, listing: blank("N/A") })).description).toBe("");
  });

  it("stays fast on a description that is a huge run of punctuation", () => {
    const hostile = `${"-".repeat(40_000)}x`;
    const start = performance.now();
    summarizeJob(job({ detail: null, listing: { ...listing!, departments: [], description: hostile } }));
    expect(performance.now() - start).toBeLessThan(250);
  });

  it("says 'None' when the job has no CGPA criterion", () => {
    const noCgpa = detail && { ...detail, fields: { ...detail.fields, "Is there a CGPA Criteria?": "No", "If Yes, minimum CGPA required": "" } };
    expect(summarizeJob(job({ detail: noCgpa, listing: null })).cgpaCutoff).toBe("None");
  });

  it("shows bond duration and amount when there is a bond", () => {
    const bonded = detail && {
      ...detail,
      fields: { ...detail.fields, Bonds: "Yes", "Bond Duration": "2 years", "Bond Amount": "200000" },
    };
    expect(summarizeJob(job({ detail: bonded })).bond).toBe("Yes (2 years, 200000)");
  });

  it("marks the written test mode as not applicable when there's no test", () => {
    const noTest = detail && { ...detail, fields: { ...detail.fields, "Written Test": "No" } };
    expect(summarizeJob(job({ detail: noTest })).testMode).toBe("-");
  });
});

describe("eligibilityNote", () => {
  const departments = listing?.departments ?? [];
  it("lists the student's allowed programmes", () => {
    const note = eligibilityNote(departments, "AEROSPACE ENGINEERING");
    expect(note).toBe(
      "Allowed for AEROSPACE ENGINEERING: B.TECH --- AEROSPACE ENGINEERING(B.TECH 4Y); " +
        "DUAL DEGREE --- AEROSPACE ENGINEERING/ARTIFICIAL INTELLIGENCE MACHINE LEARNING AND APPLICATIONS; " +
        "DUAL DEGREE --- AEROSPACE ENGINEERING/ENGINEERING ENTREPRENEURSHIP; " +
        "DUAL DEGREE --- AEROSPACE ENGINEERING/FINANCIAL ENGINEERING; " +
        "DUAL DEGREE --- AEROSPACE ENGINEERING (M.TECH DUAL 5Y)",
    );
  });
  it("says when the department isn't allowed", () => {
    expect(eligibilityNote(departments.slice(0, 2), "PHYSICS")).toBe("PHYSICS isn't in the allowed list");
  });
  it("counts departments when none is chosen, and says when the list isn't loaded", () => {
    expect(eligibilityNote(departments, "")).toBe("19 departments allowed");
    expect(eligibilityNote(null, "PHYSICS")).toBe("");
  });
});

describe("departmentOptions", () => {
  it("lists every department seen, sorted", () => {
    const options = departmentOptions([job(), job({ listing: null })]);
    expect(options).toHaveLength(19);
    expect(options[0]).toBe("AEROSPACE ENGINEERING");
  });
});
