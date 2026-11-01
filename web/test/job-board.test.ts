import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The extension's job-board reader (a content script on ERP's CDC job page), tested here because the extension
// has no test runner of its own.
const JobBoard = createRequire(import.meta.url)("../../job-board.js");
const SOURCE = readFileSync(new URL("../../job-board.js", import.meta.url), "utf8");
const JOBS_XML = readFileSync(new URL("./fixtures/jobs.xml", import.meta.url), "utf8");

describe("extension job-board reader", () => {
  beforeEach(() => {
    // extractJobsFromGridData reads the roll number from the page and decodes entities with a <textarea>.
    vi.stubGlobal("document", {
      getElementById: () => null,
      body: { textContent: "" },
      createElement: () => ({
        value: "",
        set innerHTML(html: string) {
          this.value = html.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
        },
      }),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("turns every row of ERP's job grid into the named columns the page's jqGrid uses", () => {
    const rows = JobBoard.parseJobGridXml(JOBS_XML);
    expect(rows).toHaveLength(62);
    expect(rows[0]).toMatchObject({ id: "0", ctc: "1815000", Currency: "INR", resumedeadline: "2026-10-22 14:00" });
    expect(rows[0].designation).toContain('TPJNFView("3","171","2026-2027")');
  });

  it("gets the ids, pay and resume window of every job from those rows", () => {
    const jobs = JobBoard.extractJobsFromGridData(JobBoard.parseJobGridXml(JOBS_XML));
    expect(jobs).toHaveLength(62);
    expect(jobs[0]).toMatchObject({
      jnfId: "3",
      comId: "171",
      year: "2026-2027",
      companyName: "Accenture India Private Limited",
      designation: "Elite Technology Engineer",
      ctc: "1815000",
      currency: "INR",
      resumeStartDate: "2026-10-17 13:00",
      resumeEndDate: "2026-10-22 14:00",
    });
  });

  it("returns nothing for ERP's empty grid (job page not opened in this session) or a login page", () => {
    expect(JobBoard.parseJobGridXml("<?xml version='1.0' encoding='utf-8'?>\n<rows><page>1</page>")).toEqual([]);
    expect(JobBoard.parseJobGridXml("<html><form>login</form></html>")).toEqual([]);
  });

  it("updates a saved job's applied status and resume window from a fresh read, keeping fetched details", () => {
    const saved = {
      "job-3-171-2026-2027": {
        uniqueKey: "job-3-171-2026-2027",
        hasApplied: false,
        applicationStatus: "",
        resumeEndDate: "2026-10-22 14:00",
        rollNo: "22XX99999",
        fullDetailsFetched: true,
        description: "Full JD from the details page",
        eligibility: "B.Tech",
      },
    };
    const fresh = [
      {
        uniqueKey: "job-3-171-2026-2027",
        hasApplied: true,
        applicationStatus: "Y",
        resumeEndDate: "2026-10-23 14:00",
        rollNo: "",
        description: "",
      },
      { uniqueKey: "job-4-172-2026-2027", hasApplied: false },
    ];
    const merged = JobBoard.mergeJobs(saved, fresh);
    expect(merged["job-3-171-2026-2027"]).toEqual({
      uniqueKey: "job-3-171-2026-2027",
      hasApplied: true,
      applicationStatus: "Y",
      resumeEndDate: "2026-10-23 14:00",
      rollNo: "22XX99999",
      fullDetailsFetched: true,
      description: "Full JD from the details page",
      eligibility: "B.Tech",
    });
    expect(merged["job-4-172-2026-2027"]).toEqual({ uniqueKey: "job-4-172-2026-2027", hasApplied: false });
    expect(saved["job-3-171-2026-2027"].hasApplied).toBe(false); // the saved object isn't changed in place
  });

  it("works in the extension's background, where there is no page: decodes entities and uses the roll number given", () => {
    vi.unstubAllGlobals();
    const rows = JobBoard.parseJobGridXml(JOBS_XML.replaceAll("Elite Technology Engineer", "R&amp;D Engineer"));
    const jobs = JobBoard.extractJobsFromGridData(rows, "21XX10001");
    expect(jobs[0]).toMatchObject({ designation: "R&D Engineer", rollNo: "21XX10001", jnfId: "3", comId: "171" });
  });

  it("decodes numeric entities in the background too, and leaves impossible ones as they are", () => {
    vi.unstubAllGlobals();
    const xml = JOBS_XML.replaceAll("Elite Technology Engineer", "O&#39;Reilly &#x26; Sons &#99999999;");
    const [job] = JobBoard.extractJobsFromGridData(JobBoard.parseJobGridXml(xml), "21XX10001");
    expect(job.designation).toBe("O'Reilly & Sons &#99999999;");
  });

  // MV3 blocks <script> elements a content script adds to the page; that broke reading the grid (CSP errors).
  it("never injects an inline script into ERP's page", () => {
    expect(SOURCE).not.toMatch(/createElement\(\s*["']script["']\s*\)/);
  });
});
