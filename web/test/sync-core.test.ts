import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseJobListXml } from "@/lib/erp/jobs";
import { parseNoticesXml } from "@/lib/erp/notices";

// The extension's plain-JS helpers (UMD), tested here because the extension has no test runner.
const SyncCore = createRequire(import.meta.url)("../../sync-core.js");
const read = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("extension sync-core", () => {
  it("lists the board keys of the jobs ERP shows as applied, once each and sorted", () => {
    const jobs = {
      a: { year: "2026-2027", comId: "171", jnfId: "3", hasApplied: true },
      b: { year: "2026-2027", comId: "92", jnfId: "2", hasApplied: true },
      c: { year: "2026-2027", comId: "50", jnfId: "1", hasApplied: false },
      dup: { year: "2026-2027", comId: "92", jnfId: "2", hasApplied: true },
      broken: { year: "", comId: "7", jnfId: "1", hasApplied: true },
    };
    expect(SyncCore.appliedJobKeys(jobs)).toEqual(["2026-2027-171-3", "2026-2027-92-2"]);
    expect(SyncCore.appliedJobKeys(undefined)).toEqual([]);
  });

  it("blanks the application status cell and nothing else", () => {
    // Fixtures already have cell 8 blank; put a student's status back to prove it gets removed.
    const withStatus = read("jobs.xml").replace(/<row\b[^>]*>[\s\S]*?<\/row>/g, (row) => {
      let i = -1;
      return row.replace(/<cell>[\s\S]*?<\/cell>/g, (cell) => (++i === 8 ? "<cell><![CDATA[Y]]></cell>" : cell));
    });
    expect(withStatus).toContain("CDATA[Y]");

    const redacted = SyncCore.redactJobListXml(withStatus);
    expect(redacted).not.toContain("CDATA[Y]");
    expect(redacted).toBe(read("jobs.xml"));
    expect(parseJobListXml(redacted)).toHaveLength(62);
  });

  it("blanks the hidden noticeBy roll number in notice rows", () => {
    const withRoll = read("notices.xml").replaceAll("<cell><![CDATA[REDACTED]]></cell>", "<cell><![CDATA[22CE3FP26]]></cell>");
    expect(withRoll).toContain("22CE3FP26");
    const redacted = SyncCore.redactNoticesXml(withRoll);
    expect(redacted).not.toContain("22CE3FP26");
    expect(parseNoticesXml(redacted)).toHaveLength(150);
  });

  it("classifies ERP responses like the server does", () => {
    expect(SyncCore.classifyErpResponse(read("login.html"))).toBe("no_session");
    expect(SyncCore.classifyErpResponse(read("jobs.xml"))).toBe("jobs_grid");
    expect(SyncCore.classifyErpResponse("<rows><page>1</page></rows>")).toBe("empty_grid");
  });

  it("detects the student's roll number in a body", () => {
    expect(SyncCore.containsRollNumber("…99XX99999…", "99XX99999")).toBe(true);
    expect(SyncCore.containsRollNumber("nothing here", "99XX99999")).toBe(false);
    expect(SyncCore.containsRollNumber("anything", "")).toBe(false);
  });

  it("gzips text the server can read back and hashes it consistently", async () => {
    const text = read("jobs.xml");
    expect(gunzipSync(await SyncCore.gzip(text)).toString("utf8")).toBe(text);
    expect(await SyncCore.sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("splits a job key into its ERP parameters", () => {
    expect(SyncCore.parseJobKey("2026-2027-171-3")).toEqual({ year: "2026-2027", comId: "171", jnfId: "3" });
    expect(SyncCore.parseJobKey("bogus")).toBeNull();
  });
  it("never follows ERP redirects, which can land on logout.htm and end the whole ERP session", async () => {
    expect(SyncCore.ERP_FETCH_INIT).toEqual({ credentials: "include", redirect: "manual" });
    let bodyRead = false;
    const opaque = { type: "opaqueredirect", status: 0, text: async () => ((bodyRead = true), "<html>login</html>") };
    expect(await SyncCore.readErpResponse(opaque)).toEqual({ kind: "no_session", text: "" });
    expect(bodyRead).toBe(false);
    const redirect = { type: "basic", status: 302, text: async () => "" };
    expect((await SyncCore.readErpResponse(redirect)).kind).toBe("no_session");
    const grid = { type: "basic", status: 200, text: async () => read("jobs.xml") };
    expect((await SyncCore.readErpResponse(grid)).kind).toBe("jobs_grid");
  });
  it("recognises the ERP sign-in page from its path, not its requestedUrl", () => {
    expect(
      SyncCore.isErpLoginUrl("https://erp.iitkgp.ac.in/SSOAdministration/login.htm?sessionToken=T&requestedUrl=https://erp.iitkgp.ac.in/IIT_ERP3/home.htm"),
    ).toBe(true);
    expect(SyncCore.isErpLoginUrl("https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp?next=/SSOAdministration/login.htm")).toBe(false);
    expect(SyncCore.isErpLoginUrl("https://evil.example/SSOAdministration/login.htm")).toBe(false);
    expect(SyncCore.isErpLoginUrl(undefined)).toBe(false);
  });
  it("recognises ERP's job listing page", () => {
    const listing = readFileSync(new URL("./fixtures/job-listing.html", import.meta.url), "latin1");
    expect(SyncCore.classifyErpResponse(listing)).toBe("job_listing");
    expect(SyncCore.classifyErpResponse(read("job-detail.html"))).toBe("job_detail");
  });

  it("decodes ERP pages with the charset ERP declares", async () => {
    const bytes = new Uint8Array([0x41, 0x96, 0x42]); // "A–B" in windows-1252
    const response = {
      type: "basic",
      status: 200,
      headers: { get: (name: string) => (name.toLowerCase() === "content-type" ? "text/html;charset=ISO-8859-1" : null) },
      arrayBuffer: async () => bytes.buffer,
      text: async () => "wrong decoder",
    };
    expect((await SyncCore.readErpResponse(response)).text).toBe("A–B");
  });

  it("strips the student's roll number from a page before upload", () => {
    const html = "<a onclick=\"jnfMoreDet('2026-2027', '22NA30011', '92', '2')\">x</a> rollno=22na30011";
    const clean = SyncCore.stripRollNumber(html, "22NA30011");
    expect(SyncCore.containsRollNumber(clean, "22NA30011")).toBe(false);
    expect(clean).toContain("jnfMoreDet('2026-2027', '', '92', '2')");
  });
  it("uploads only the listing section, never the apply or applied-resume buttons", () => {
    for (const name of ["job-listing.html", "job-listing-internship.html"]) {
      const page = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "latin1");
      const section = SyncCore.listingSection(page);
      expect(section).toMatch(/Company\s*:/);
      expect(section).toContain("Allowed Departments and degrees");
      expect(section).not.toMatch(/Apply with CV|View applied Resume|TPStudentResume/i);
      expect(section).not.toMatch(/<script/i);
      expect(SyncCore.classifyErpResponse(section)).toBe("job_listing");
    }
    expect(SyncCore.listingSection("<html>nothing here</html>")).toBe("");
  });

  it("recognises ERP's notice page and uploads only the notice itself", () => {
    const page = read("notice-detail.html");
    expect(SyncCore.classifyErpResponse(page)).toBe("notice_detail");
    const section = SyncCore.noticeSection(page);
    expect(section).toMatch(/^<div id="printableArea">/);
    expect(section).toContain("CDC, IIT Kharagpur");
    expect(section).not.toMatch(/Print This Page|<script/i);
    expect(SyncCore.classifyErpResponse(section)).toBe("notice_detail");
    expect(SyncCore.noticeSection(read("login.html"))).toBe("");
  });

  it("tells a signed-in ERP page from the sign-in pages and other sites", () => {
    expect(SyncCore.isErpSignedInPage("https://erp.iitkgp.ac.in/IIT_ERP3/showmenu.htm")).toBe(true);
    expect(SyncCore.isErpSignedInPage("https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp")).toBe(true);
    expect(SyncCore.isErpSignedInPage("https://erp.iitkgp.ac.in/SSOAdministration/login.htm?sessionToken=x")).toBe(false);
    expect(SyncCore.isErpSignedInPage("https://erp.iitkgp.ac.in/SSOAdministration/logout.htm")).toBe(false);
    expect(SyncCore.isErpSignedInPage("https://evil.example/IIT_ERP3/showmenu.htm")).toBe(false);
    expect(SyncCore.isErpSignedInPage(undefined)).toBe(false);
  });

  it("turns a board notice into the popup's notice shape, with ERP's IST date format", () => {
    const item = {
      noticeId: "2933",
      company: "IBM",
      category: "CV Submission",
      type: "PLACEMENT",
      content: "The CV submission of IBM has been extended till 4 PM.",
      noticeAt: "2026-10-30T13:03:00.000Z",
    };
    expect(SyncCore.boardNoticeToLocal(item)).toEqual({
      id: "2933",
      company: "IBM",
      category: "CV Submission",
      type: "PLACEMENT",
      content: "The CV submission of IBM has been extended till 4 PM.",
      dateTime: "30-10-2026 18:33",
    });
    expect(SyncCore.boardNoticeToLocal({ ...item, noticeAt: null }).dateTime).toBe("");
  });

  it("finds the notice quickly even on a page that never closes it", () => {
    const start = performance.now();
    expect(SyncCore.noticeSection('<div id="printableArea">'.repeat(16_000))).toBe("");
    expect(performance.now() - start).toBeLessThan(250);
  });
});
