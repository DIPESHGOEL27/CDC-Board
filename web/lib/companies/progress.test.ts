import { describe, expect, it } from "vitest";
import type { BoardJob } from "@/lib/board";
import type { ScheduleEvent } from "@/lib/schedule/parse";
import { companyProgress, type ProgressNotice } from "./progress";

const NOW = new Date("2026-11-09T06:30:00.000Z"); // 12:00 IST, 9 Nov
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const iso = (h: number) => at(h).toISOString();

const job = (jobKey: string, company: string, over: Partial<BoardJob> = {}) =>
  ({
    jobKey,
    company,
    profile: "Analyst",
    status: "closed",
    resumeStart: iso(-24 * 6),
    resumeEnd: iso(-24 * 3),
    applied: false,
    mark: null,
    forMe: true,
    sighted: true,
    starred: false,
    ...over,
  }) as BoardJob;
const notice = (company: string, text: string, hoursAgo: number, category = "Urgent"): ProgressNotice => ({
  noticeKey: `${company}-${hoursAgo}`,
  company,
  category,
  text,
  noticeAt: at(-hoursAgo),
});
const test = (company: string, startH: number): ScheduleEvent => ({
  kind: "test",
  company,
  profile: null,
  allProfiles: true,
  note: null,
  day: "2026-11-09",
  start: at(startH),
  end: at(startH + 2),
});
const phases = (list: ReturnType<typeof companyProgress>) => Object.fromEntries(list.map((c) => [c.name, c.phase]));

describe("companyProgress", () => {
  it("places each company at the furthest stage CDC's notices show", () => {
    const list = companyProgress({
      jobs: [
        job("open", "IQVIA", { status: "open", resumeEnd: iso(20) }),
        job("closed", "Paytm"),
        job("testSoon", "Porter Technologies"),
        job("tested", "Navi Technologies"),
        job("interview", "JSW Group"),
        job("offers", "Walmart Global Tech"),
      ],
      notices: [
        notice("NAVI", "PFA the test shortlist for the Assessment of NAVI for the Tech Profiles is scheduled from 1:30 AM.", 60, "Shortlist"),
        notice("JSW GROUP", "PFB the test shortlist for the Online Assessment of JSW Group.", 90, "Shortlist"),
        notice("JSW GROUP", "PFB the shortlist for the Interview round of JSW Group. Further details would be shared.", 20),
        notice("WALMART", "Walmart has extended the offer to the following students:", 5, "Result"),
      ],
      sessions: [test("PORTER", 5), test("NAVI", -50)],
      now: NOW,
    });
    expect(phases(list)).toEqual({
      IQVIA: "cv_open",
      Paytm: "cv_closed",
      "Porter Technologies": "test_upcoming",
      "Navi Technologies": "test_done",
      "JSW Group": "interviews",
      "Walmart Global Tech": "offers",
    });
  });

  it("doesn't take a PPO offer (an internship conversion) for this season's results", () => {
    const list = companyProgress({
      jobs: [job("ibm", "IBM India Pvt Ltd")],
      notices: [notice("IBM", "IBM has extended the offer to the following students:", 10, "PPO")],
      sessions: [],
      now: NOW,
    });
    expect(list[0].phase).toBe("cv_closed");
  });

  it("ignores an earlier process: notices from before the company's current CV window opened", () => {
    // IBM's interview shortlist of 15 Oct was for other roles; its CV window opened on 2 Nov.
    const list = companyProgress({
      jobs: [job("ibm", "IBM India Pvt Ltd", { resumeStart: iso(-24 * 7), resumeEnd: iso(-24 * 4) })],
      notices: [notice("IBM", "PFB the shortlist for the Interview round of IBM.", 24 * 25, "Shortlist")],
      sessions: [],
      now: NOW,
    });
    expect(list[0].phase).toBe("cv_closed");
    expect(list[0].steps.map((s) => s.stage)).toEqual(["cv"]);
  });

  it("goes by the company's latest CV window when it has jobs from earlier ones", () => {
    const list = companyProgress({
      jobs: [
        job("oct", "IBM India Pvt Ltd", { resumeStart: iso(-24 * 30), resumeEnd: iso(-24 * 27) }),
        job("nov", "IBM India Pvt Ltd", { resumeStart: iso(-24 * 7), resumeEnd: iso(-24 * 4) }),
      ],
      notices: [notice("IBM", "PFB the shortlist for the Interview round of IBM.", 24 * 25, "Shortlist")],
      sessions: [],
      now: NOW,
    });
    expect(list[0].phase).toBe("cv_closed");
  });

  it("doesn't count an interview shortlist or offers posted before the CV window closed", () => {
    // Mastercard's interview shortlist of 16 Oct came before its CV deadline of 22 Oct: another process.
    const list = companyProgress({
      jobs: [job("mc", "Mastercard", { resumeStart: iso(-24 * 26), resumeEnd: iso(-24 * 18) })],
      notices: [notice("MASTERCARD", "PFB the shortlist for the Interview round of Mastercard.", 24 * 24, "Shortlist")],
      sessions: [],
      now: NOW,
    });
    expect(list[0].phase).toBe("cv_closed");
  });

  it("reads CDC's other ways of saying results, and plural shortlists", () => {
    const list = companyProgress({
      jobs: [job("a", "Tiger Analytics"), job("b", "Qualcomm India")],
      notices: [
        notice("Tiger Analytics", "Following candidate has been selected by Tiger Analytics:", 5),
        notice("QUALCOMM", "PFA the test shortlists for the Assessment of Qualcomm.", 50),
      ],
      sessions: [],
      now: NOW,
    });
    expect(phases(list)).toEqual({ "Tiger Analytics": "offers", "Qualcomm India": "test_done" });
  });

  it("keeps a test known only from its room list upcoming for a few hours after the list", () => {
    const [porter] = companyProgress({
      jobs: [job("p", "Porter")],
      notices: [notice("PORTER", "PFA the test room allocation for the Assessment of PORTER.", 1)],
      sessions: [],
      now: NOW,
    });
    expect(porter.phase).toBe("test_upcoming");
  });

  it("doesn't let a notice about one company count for another that shares its first word", () => {
    // Notices name companies as ERP does: "ITC LIMITED" is not "ITC Infotech India Limited".
    const list = companyProgress({
      jobs: [job("inf", "ITC Infotech India Limited")],
      notices: [notice("ITC LIMITED", "PFB the shortlist for the Interview round of ITC.", 5)],
      sessions: [],
      now: NOW,
    });
    expect(list[0].phase).toBe("cv_closed");
  });

  it("lists each stage it saw, oldest first, saying which are past", () => {
    const [navi] = companyProgress({
      jobs: [job("navi", "Navi Technologies")],
      notices: [notice("NAVI", "PFA the test shortlist for the Assessment of NAVI.", 60, "Shortlist")],
      sessions: [test("NAVI", -50)],
      now: NOW,
    });
    expect(navi.steps.map((s) => [s.stage, s.past])).toEqual([
      ["cv", true],
      ["test_shortlist", true],
      ["test", true],
    ]);
  });

  it("says where the student stands at each company", () => {
    const list = companyProgress({
      jobs: [
        job("a", "Applied Co", { applied: true }),
        job("b", "Open Co", { status: "open", resumeEnd: iso(5) }),
        job("c", "Not Mine Co", { forMe: false }),
        job("d", "Skipped Co", { mark: "not_interested" }),
      ],
      notices: [],
      sessions: [],
      now: NOW,
    });
    expect(Object.fromEntries(list.map((c) => [c.name, c.you]))).toEqual({
      "Applied Co": "applied",
      "Open Co": "open_to_you",
      "Not Mine Co": "not_for_you",
      "Skipped Co": "not_interested",
    });
  });

  it("groups a company's jobs and ignores notices about other companies", () => {
    const list = companyProgress({
      jobs: [job("1", "ITC Limited"), job("2", "ITC Limited", { profile: "Engineer" })],
      notices: [notice("ITC INFOTECH", "PFB the shortlist for the Interview round of ITC Infotech.", 5)],
      sessions: [],
      now: NOW,
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "ITC Limited", profiles: ["Analyst", "Engineer"], phase: "cv_closed" });
  });

  it("reads a round 2 from CDC's notices, on a test the schedule already shows too", () => {
    const [cba] = companyProgress({
      jobs: [job("cba", "Commonwealth Bank of Australia")],
      notices: [
        notice("Commonwealth Bank of Australia", "PFA the test shortlist for the Assessment of Commonwealth Bank of Australia.", 70, "Shortlist"),
        notice(
          "Commonwealth Bank of Australia",
          "PFA the test room allocation of shortlisted candidates for the Assessment (Round 2) of Commonwealth Bank of Australia, scheduled from 9:00 AM onwards on 9th November, 2026.",
          5,
        ),
      ],
      sessions: [test("Commonwealth Bank of Australia", -50), test("Commonwealth Bank of Australia", -3)],
      now: NOW,
    });
    expect(cba.steps.map((s) => s.stage)).toEqual(["cv", "test_shortlist", "test", "round2"]);
    expect(cba.phase).toBe("test_done");
  });

  it("lays out each company's track: done, open, waiting, skipped, and what comes next", () => {
    const list = companyProgress({
      jobs: [
        job("navi", "Navi Technologies"),
        job("open", "IQVIA", { status: "open", resumeEnd: iso(20) }),
        job("jsw", "JSW Group"),
      ],
      notices: [
        notice("NAVI", "PFA the test shortlist for the Assessment of NAVI.", 60, "Shortlist"),
        notice("JSW GROUP", "PFB the shortlist for the Interview round of JSW Group.", 20),
      ],
      sessions: [test("NAVI", -50)],
      now: NOW,
    });
    const track = (name: string) => list.find((c) => c.name === name)!.track.map((t) => `${t.stage}:${t.state}`);
    expect(track("Navi Technologies")).toEqual([
      "cv:done",
      "test_shortlist:done",
      "test:done",
      "interview_shortlist:waiting",
      "offers:waiting",
    ]);
    expect(list.find((c) => c.name === "Navi Technologies")!.next).toEqual({ stage: "interview_shortlist", state: "waiting", at: null });
    expect(track("IQVIA")).toEqual(["cv:open", "test:waiting", "interview_shortlist:waiting", "offers:waiting"]);
    // Straight to interviews: no test this time.
    expect(track("JSW Group")).toEqual(["cv:done", "test:skipped", "interview_shortlist:done", "offers:waiting"]);
  });

  it("shows a PPT and a test still to come as upcoming", () => {
    const [porter] = companyProgress({
      jobs: [job("p", "Porter Technologies", { status: "open", resumeStart: iso(-30), resumeEnd: iso(10) })],
      notices: [],
      sessions: [{ ...test("PORTER", -26), kind: "ppt" }, test("PORTER", 30)],
      now: NOW,
    });
    expect(porter.track.map((t) => `${t.stage}:${t.state}`)).toEqual([
      "ppt:done",
      "cv:open",
      "test:upcoming",
      "interview_shortlist:waiting",
      "offers:waiting",
    ]);
    expect(porter.next?.stage).toBe("cv");
  });

  it("handles [PPT + TEST], MULTIPLE COMPANIES shortlists, unique short names, ACCENTURE AEH, and coding/task shortlists", () => {
    const list = companyProgress({
      jobs: [
        job("zanskar", "Zanskar Research LLP"),
        job("itc", "ITC Limited"),
        job("itcinf", "ITC Infotech India Limited"),
        job("goldman", "Goldman Sachs"),
        job("acc", "Accenture Solutions Private Limited", { profile: "Elite Technology Engineer" }),
        job("accjp", "Accenture Japan", { profile: "Software Engineer" }),
        job("idfc", "IDFC FIRST Bank"),
        job("axxela", "Axxela Research & Analytics Private Limited"),
      ],
      notices: [
        notice(
          "MULTIPLE COMPANIES",
          "PFA the shortlist for MULTIPLE COMPANIES for the respective roles as follows: 1.Zanskar 2.ITC 3.Goldman Sachs",
          2,
          "Shortlist",
        ),
        notice("ACCENTURE AEH", "PFA the final Interview shortlist for Accenture AEH - Elite Technology Engineer.", 5, "Urgent"),
        notice("IDFC First Bank", "PFA the shortlist of candidates for the Coding Round of IDFC FIRST Bank.", 30, "Urgent"),
      ],
      sessions: [{ ...test("AXXELA", -10), kind: "test", note: "PPT + Test" }],
      now: NOW,
    });
    expect(phases(list)).toEqual({
      "Zanskar Research LLP": "interviews",
      "ITC Limited": "interviews",
      "ITC Infotech India Limited": "cv_closed",
      "Goldman Sachs": "interviews",
      "Accenture Solutions Private Limited": "interviews",
      "Accenture Japan": "cv_closed",
      "IDFC FIRST Bank": "test_done",
      "Axxela Research & Analytics Private Limited": "test_done",
    });
    const axxela = list.find((c) => c.name.startsWith("Axxela"))!;
    expect(axxela.track.map((t) => `${t.stage}:${t.state}`)).toContain("ppt:done");
    expect(axxela.track.map((t) => `${t.stage}:${t.state}`)).toContain("test:done");
  });

  it("treats inline extended shortlists (without the word interview) as interview_shortlist", () => {
    const list = companyProgress({
      jobs: [job("deshaw", "D. E. Shaw India")],
      notices: [notice("D.E. Shaw", "PFB the extended shortlist for D. E. Shaw for Analyst:22ME3FP4923MA10029CDC, IIT Kharagpur", 1, "Urgent")],
      sessions: [],
      now: NOW,
    });
    expect(phases(list)).toEqual({ "D. E. Shaw India": "interviews" });
  });

  it("treats plain inline Shortlist notices and multi-company shorlist typos as interview_shortlist", () => {
    const list = companyProgress({
      jobs: [job("nw", "Natwest Group"), job("nv", "NVIDIA")],
      notices: [
        notice("Natwest Group", "PFB the shortlist for Natwest.22AE3AI0322CH30005By order,Dean, Career Development", 1, "Shortlist"),
        notice("Multiple Companies", "PFA the shorlist for multiple companies:1. NVIDIA", 2, "Shortlist"),
      ],
      sessions: [],
      now: NOW,
    });
    expect(phases(list)).toEqual({ "Natwest Group": "interviews", NVIDIA: "interviews" });
  });
});
