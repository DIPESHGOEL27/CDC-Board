import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { parseNoticesXml } from "@/lib/erp/notices";

// The extension's plain-JS notice parser (UMD), tested here because the extension has no test runner.
const NoticeInsights = createRequire(import.meta.url)("../../notice-insights.js");

const ist = (iso: string) => new Date(`${iso}+05:30`).toISOString();
const posted = (ddmmyyyy: string) => NoticeInsights.parseErpDateTime(ddmmyyyy);
const deadline = (text: string, postedAt = "19-11-2025 10:00") => {
  const found = NoticeInsights.findDeadline(text, posted(postedAt));
  return found ? { at: found.at.toISOString(), ambiguous: found.ambiguous } : null;
};

describe("parseErpDateTime", () => {
  it("reads ERP's DD-MM-YYYY HH:MM as IST", () => {
    expect(posted("19-11-2025 10:00").toISOString()).toBe(ist("2025-11-19T10:00"));
    expect(posted("31-02-2026 10:00")).toBeNull();
    expect(posted("")).toBeNull();
  });
});

describe("findDeadline", () => {
  it.each([
    ["has been extended till 11:59 PM, 20th November 2025.", "2025-11-20T23:59"],
    ["has been extended till 11:59 am, 20th November 2025.", "2025-11-20T11:59"],
    ["extended till 11:59 PM, 20 th November 2025.", "2025-11-20T23:59"],
    ["is open till 11.59 pm, 20th Nov 2025", "2025-11-20T23:59"],
    ["apply by 5:00PM, 21st November 2025", "2025-11-21T17:00"],
    ["opened till 10 AM, 21st NOVEMBER 2025", "2025-11-21T10:00"],
    ["Deadline : 28th November 2025, 11:59 PM", "2025-11-28T23:59"],
    ["Deadline to apply: November 23, 2025 by 5 PM", "2025-11-23T17:00"],
    ["submit before 11:59 PM, 20-11-2025", "2025-11-20T23:59"],
    ["till 12 Noon, 22nd November 2025", "2025-11-22T12:00"],
    ["till 11:59 PM (Saturday), 22nd November 2025", "2025-11-22T23:59"],
    ["till 22nd November 2025 (Saturday), 11:59 PM", "2025-11-22T23:59"],
    ["till 12:30 AM, 21st November 2025", "2025-11-21T00:30"],
    ["till 11:59 PM, 21st November", "2025-11-21T23:59"],
  ])("%s", (text, expected) => {
    expect(deadline(`The CV submission of ACME ${text} No further extensions will be given.`)).toEqual({
      at: ist(expected),
      ambiguous: false,
    });
  });

  // Shapes that last season's notices really used (docs/research/2025-26-cdc-content.md).
  it("reads a deadline split across line breaks", () => {
    expect(deadline("has been extended till 11:59PM,\n\n7th December.\n\n\nInterested", "07-12-2025 13:10")?.at).toBe(
      ist("2025-12-07T23:59"),
    );
  });

  it("ignores invisible characters such as word joiners", () => {
    expect(deadline("extended till 11:59⁠ PM, 20th‪ November 2025")?.at).toBe(ist("2025-11-20T23:59"));
  });

  it("reads a 24-hour time written with PM", () => {
    expect(deadline("has been extended till 16:00 PM, 19th March, 2026", "19-03-2026 12:56")?.at).toBe(
      ist("2026-03-19T16:00"),
    );
  });

  it("reads two-digit years", () => {
    expect(deadline("Deadline to fill the form: 11:59 PM, 8/12/25", "08-12-2025 12:03")?.at).toBe(ist("2025-12-08T23:59"));
  });

  it("reads 'the deadline to ... is' phrasing", () => {
    const text = "As mentioned earlier the deadline to complete the registeration is 11:59 PM 25 November 2025.";
    expect(deadline(text, "25-11-2025 18:08")?.at).toBe(ist("2025-11-25T23:59"));
  });

  it("reads the structured CGPA cut-off form's end date as 23:59 that day", () => {
    const text = "CV Submission Starting From (yyyy-mm-dd): 2025-11-19 Ending At (yyyy-mm-dd): 2025-11-21 CGPA Cut Off: 7.0";
    expect(deadline(text)).toEqual({ at: ist("2025-11-21T23:59"), ambiguous: false });
  });

  it("rolls a year-less date into the next year across New Year", () => {
    expect(deadline("extended till 11:59 PM, 3rd January", "28-12-2025 18:00")).toEqual({
      at: ist("2026-01-03T23:59"),
      ambiguous: false,
    });
  });

  it("resolves today, tonight and tomorrow against the posting time", () => {
    expect(deadline("apply till 11:59 PM today", "19-11-2025 10:00")?.at).toBe(ist("2025-11-19T23:59"));
    expect(deadline("apply by 11:59 PM tonight", "19-11-2025 10:00")?.at).toBe(ist("2025-11-19T23:59"));
    expect(deadline("open till 10 AM tomorrow", "19-11-2025 22:00")?.at).toBe(ist("2025-11-20T10:00"));
  });

  it("flags a deadline before the posting time as ambiguous instead of closed", () => {
    expect(deadline("extended till 11:59 PM, 10th November 2025", "19-11-2025 10:00")?.ambiguous).toBe(true);
  });

  it("flags a deadline more than 60 days out as ambiguous", () => {
    expect(deadline("apply till 11:59 PM, 10th March 2026", "19-11-2025 10:00")?.ambiguous).toBe(true);
  });

  it("returns null when there is no deadline", () => {
    expect(deadline("Shortlisted students for the interview are attached.")).toBeNull();
    expect(deadline("")).toBeNull();
  });
});

describe("detectChange", () => {
  it.each([
    ["The CV submission of ACME has been extended till 11:59 PM, 20th November 2025.", "extended"],
    ["The test for ACME has been postponed until further notice.", "postponed"],
    ["The PPT of ACME has been preponed to 10 AM.", "rescheduled"],
    ["The interviews of ACME have been rescheduled to tomorrow.", "rescheduled"],
    ["The test of ACME stands cancelled.", "cancelled"],
    ["The CV submission of ACME has been reopened.", "reopened"],
    ["Revised eligibility for ACME is given below.", "revised"],
  ])("%s", (text, expected) => {
    expect(NoticeInsights.detectChange(text)).toBe(expected);
  });

  it("ignores the boilerplate 'No further extensions will be given'", () => {
    expect(
      NoticeInsights.detectChange("CV submission is open till 11:59 PM. No further extensions will be given."),
    ).toBeNull();
  });
});

describe("normalizeCompany", () => {
  it("matches spelling and suffix variants of the same company", () => {
    const key = NoticeInsights.normalizeCompany;
    expect(key("WIPRO Ltd.")).toBe(key("Wipro Limited"));
    expect(key("Airbus India Private Limited")).toBe(key("AIRBUS"));
    expect(key("Procter & Gamble")).toBe(key("Procter and Gamble"));
    expect(key("Texas Instruments")).not.toBe(key("Texas Capital"));
  });
});

describe("latestDeadlines", () => {
  const notice = (id: string, company: string, content: string, dateTime = "19-11-2025 10:00") => ({
    id,
    company,
    content,
    dateTime,
  });

  it("keeps each company's latest CV deadline and marks it extended when it moved", () => {
    const result = NoticeInsights.latestDeadlines([
      notice("10", "ACME Pvt Ltd", "CV submission of ACME is open till 11:59 PM, 20th November 2025."),
      notice("12", "Acme", "The CV submission of ACME has been extended till 11:59 PM, 22nd November 2025.", "20-11-2025 18:00"),
      notice("11", "Beta Corp", "Students can apply till 5 PM, 21st November 2025."),
    ]);
    const acme = result.find((d: { company: string }) => d.company === "Acme");
    expect(acme.at.toISOString()).toBe(ist("2025-11-22T23:59"));
    expect(acme.extended).toBe(true);
    expect(acme.noticeId).toBe("12");
    const beta = result.find((d: { company: string }) => d.company === "Beta Corp");
    expect(beta.extended).toBe(false);
  });

  it("ignores schedules and other non-CV deadlines", () => {
    const result = NoticeInsights.latestDeadlines([
      notice("20", "Gamma", "Shortlisted students must report to NR 121 by 9 AM, 21st November 2025 for the test."),
    ]);
    expect(result).toEqual([]);
  });

  it("drops ambiguous deadlines", () => {
    const result = NoticeInsights.latestDeadlines([
      notice("30", "Delta", "CV submission is open till 11:59 PM, 10th November 2025.", "19-11-2025 10:00"),
    ]);
    expect(result).toEqual([]);
  });

  it("finds deadlines in most CV notices of the real fixture", () => {
    const xml = readFileSync(new URL("./fixtures/notices.xml", import.meta.url), "utf8");
    const records = parseNoticesXml(xml);
    const cv = records.filter((r) => NoticeInsights.isCvNotice(r.content) && /till|until|by|before|deadline/i.test(r.content));
    const found = cv.filter((r) => NoticeInsights.findDeadline(r.content, NoticeInsights.parseErpDateTime(r.rawDateTime)));
    expect(cv.length).toBeGreaterThan(10);
    expect(found.length / cv.length).toBeGreaterThanOrEqual(0.9);
  });
});

// Cases found by reviewing last season's notices.
describe("review fixes", () => {
  const change = (t: string) => NoticeInsights.detectChange(t);

  it("does not call an extended offer an extended deadline", () => {
    expect(change("GOOGLE has extended the offer to the following students.")).toBeNull();
    expect(change("The offer has been extended to the following students.")).toBeNull();
    expect(change("The deadline has been extended to 5 PM, 20th November 2025.")).toBe("extended");
  });

  it("does not treat 'your application stands cancelled' warnings as a cancellation", () => {
    expect(change("Fill the form by 5 PM, failing which your application stands cancelled.")).toBeNull();
    expect(change("Otherwise your candidature shall be cancelled.")).toBeNull();
    expect(change("The test for ACME scheduled today has been cancelled.")).toBe("cancelled");
    const both = "The CV submission of ACME has been extended till 11:59 PM, 22nd November 2025, failing which your application stands cancelled.";
    expect(change(both)).toBe("extended");
  });

  it("does not read the verb 'resume' as a CV notice", () => {
    expect(NoticeInsights.isCvNotice("The placement process is paused till 3rd October and will resume after that.")).toBe(false);
  });

  it("needs a whole month name", () => {
    expect(deadline("Apply by 11:59 PM, 3 marks are for the test")).toBeNull();
    expect(deadline("open till 11:59 PM for 2 Junior roles")).toBeNull();
  });

  it("reads a bare 24-hour time", () => {
    expect(deadline("open till 18:00, 20th November 2025")?.at).toBe(ist("2025-11-20T18:00"));
  });

  it("only treats 'by' and 'before' as a deadline when the time or date follows directly", () => {
    expect(deadline("Please register before the PPT on 21st November 2025 at 6 PM.")).toBeNull();
    expect(deadline("The PPT is organised by Google on 21st November at 6 PM.")).toBeNull();
    expect(deadline("Apply by 6 PM, 21st November 2025.")?.at).toBe(ist("2025-11-21T18:00"));
  });

  it("prefers the new deadline when a notice restates the old one", () => {
    const text = "The deadline was 11:59 PM, 20th November 2025, now extended till 11:59 PM, 22nd November 2025.";
    expect(deadline(text)?.at).toBe(ist("2025-11-22T23:59"));
  });

  it("marks tentative deadlines as ambiguous", () => {
    expect(deadline("Application deadline: 30th November 2025 (tentative)")?.ambiguous).toBe(true);
  });

  const notice = (id: string, company: string, content: string, dateTime: string) => ({ id, company, content, dateTime });

  it("does not call a new round 'extended' when the previous deadline had already passed", () => {
    const [wipro] = NoticeInsights.latestDeadlines([
      notice("2843", "WIPRO", "CV submission of WIPRO is open till 11:59 PM, 13th April 2026.", "12-04-2026 10:00"),
      notice("2851", "WIPRO", "CV submission of WIPRO is open till 11:59 PM, 15th April 2026.", "14-04-2026 10:00"),
    ]);
    expect(wipro.extended).toBe(false);
  });

  it("orders by posting time when ids are missing", () => {
    const [acme] = NoticeInsights.latestDeadlines([
      notice("500", "ACME", "CV submission of ACME is open till 11:59 PM, 21st November 2025.", "19-11-2025 10:00"),
      notice("", "ACME", "The CV submission of ACME has been extended till 11:59 PM, 23rd November 2025.", "21-11-2025 20:00"),
    ]);
    expect(acme.at.toISOString()).toBe(ist("2025-11-23T23:59"));
  });

  it("skips pseudo-companies such as 'Multiple Companies'", () => {
    const result = NoticeInsights.latestDeadlines([
      notice("1", "Multiple Companies", "CV submission is open till 11:59 PM, 21st November 2025.", "19-11-2025 10:00"),
    ]);
    expect(result).toEqual([]);
  });

  it("drops a deadline when a later notice cancels that company's CV submission", () => {
    const result = NoticeInsights.latestDeadlines([
      notice("1", "ACME", "CV submission of ACME is open till 11:59 PM, 21st November 2025.", "19-11-2025 10:00"),
      notice("2", "ACME", "The CV submission of ACME has been cancelled.", "20-11-2025 10:00"),
    ]);
    expect(result).toEqual([]);
  });
});
