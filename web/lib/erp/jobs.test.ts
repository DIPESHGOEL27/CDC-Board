import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseJobDetailHtml, parseJobListXml } from "./jobs";

const read = (name: string) =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), "utf8");

describe("parseJobListXml", () => {
  const jobs = parseJobListXml(read("jobs.xml"));

  it("parses all 62 listings with unique keys", () => {
    expect(jobs).toHaveLength(62);
    expect(new Set(jobs.map((j) => j.jobKey)).size).toBe(62);
  });

  it("maps the first listing", () => {
    expect(jobs[0]).toMatchObject({
      company: "Accenture India Private Limited",
      profile: "Elite Technology Engineer",
      ctc: 1815000,
      currency: "INR",
      jobKey: "2026-2027-171-3",
      year: "2026-2027",
      comId: "171",
      jnfId: "3",
    });
    expect(jobs[0].resumeEnd?.toISOString()).toBe("2026-10-22T08:30:00.000Z");
  });

  it("never carries the student's application status", () => {
    for (const j of jobs) expect(j).not.toHaveProperty("applicationStatus");
  });

  it("returns an empty list for a login page", () => {
    expect(parseJobListXml(read("login.html"))).toEqual([]);
  });
});

describe("parseJobDetailHtml", () => {
  it("extracts the profile, description and label/value fields", () => {
    const detail = parseJobDetailHtml(read("job-detail.html"));
    expect(detail).not.toBeNull();
    expect(detail?.formType).toBe("PLACEMENT");
    expect(detail?.designation).toBe("Associate - BusinessAnalyst");
    expect(Object.keys(detail?.fields ?? {})).toHaveLength(23);
    expect(detail?.fields["If Yes, minimum CGPA required"]).toBe("7.0");
    expect(detail?.description.length).toBeGreaterThan(1000);
  });

  it("returns null for a page that is not a job detail page", () => {
    expect(parseJobDetailHtml(read("login.html"))).toBeNull();
  });
});
