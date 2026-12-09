import { describe, expect, it } from "vitest";
import { extractActions, extractActionsCached, findDeadline, type ActionNotice } from "./extract";

/** The moment of an IST wall-clock time, "2026-11-05 20:00". */
const ist = (text: string) => new Date(`${text.replace(" ", "T")}:00+05:30`);
const notice = (over: Partial<ActionNotice> & Pick<ActionNotice, "text">): ActionNotice => ({
  noticeKey: "2026-2027-100",
  company: "ITC LIMITED",
  category: "Urgent",
  noticeAt: ist("2026-11-04 10:00"),
  linkable: true,
  ...over,
});

const SURVEY = `All eligible students who have applied for ITC LIMITED are required to kindly fill out the survey form given below.

Link: https://survey.zohopublic.in/zs/ZNB5hZ

Deadline: 5th November 2026, 8:00 PM

Kindly ensure you have filled out the form before the deadline. No further extensions will be provided.`;

const PORTAL = `CV Submission for COGNIZANT for both roles has been opened till 11:59 AM, 6th November, 2026.

Its mandatory for all the candidates who are applying for this role, to apply on the portal link attached below:

1. Company Portal: https://app.joinsuperset.com/join/#/signup/student/jobprofiles/abc

NOTE: Students are required to apply using their ERP-registered email ID on the company portal.`;

describe("findDeadline", () => {
  it("reads the deadline line and the 'till' form, in IST", () => {
    expect(findDeadline(SURVEY)).toEqual(ist("2026-11-05 20:00"));
    expect(findDeadline(PORTAL)).toEqual(ist("2026-11-06 11:59"));
  });

  it("takes the new date when a deadline is extended", () => {
    const text = "The deadline to fill the form has been extended from 5th November 2026, 8:00 PM to 7th November 2026, 11:59 PM.";
    expect(findDeadline(text)).toEqual(ist("2026-11-07 23:59"));
  });

  it("reads numeric dates and assumes the end of the day without a time", () => {
    expect(findDeadline("Fill the form on or before 08/11/2026.")).toEqual(ist("2026-11-08 23:59"));
  });

  it("counts a short word like 'by' only right before the date", () => {
    const text = "Students shortlisted by the company are informed that the test is on 7th November 2026, 6:00 PM.";
    expect(findDeadline(text)).toBe(null);
    expect(findDeadline("Fill the form by 7th November 2026, 6:00 PM.")).toEqual(ist("2026-11-07 18:00"));
  });

  it("finds nothing without a deadline", () => {
    expect(findDeadline("The test for X is scheduled from 6:00 PM onwards on 5th November 2026.")).toBe(null);
  });

  it("doesn't take a later date that isn't the deadline", () => {
    const text = "CV submission opened till 11:59 AM, 6th November, 2026 and the test is on 8th November 2026, 6:00 PM.";
    expect(findDeadline(text)).toEqual(ist("2026-11-06 11:59"));
  });

  it("keeps a time in the next sentence away from the date", () => {
    expect(findDeadline("Deadline: 6th November 2026. Test at 6 PM.")).toEqual(ist("2026-11-06 23:59"));
  });

  it("reads dates without a year, month first, or with 'of'", () => {
    const posted = ist("2026-11-04 10:00");
    expect(findDeadline("Deadline: 6th November, 8:00 PM", posted)).toEqual(ist("2026-11-06 20:00"));
    expect(findDeadline("Fill the form by November 6, 2026, 8:00 PM")).toEqual(ist("2026-11-06 20:00"));
    expect(findDeadline("Deadline: 6th of November 2026, 8:00 PM")).toEqual(ist("2026-11-06 20:00"));
  });
});

describe("extractActions", () => {
  it("turns a form notice and a portal notice into to-dos with their deadlines", () => {
    const actions = extractActions([
      notice({ text: SURVEY }),
      notice({ noticeKey: "2026-2027-101", company: "COGNIZANT", category: "CV Submission", text: PORTAL }),
    ]);
    expect(actions.map((a) => [a.company, a.kind, a.host, a.deadline])).toEqual([
      ["ITC LIMITED", "form", "survey.zohopublic.in", ist("2026-11-05 20:00")],
      ["COGNIZANT", "portal", "app.joinsuperset.com", ist("2026-11-06 11:59")],
    ]);
    expect(actions[0].url).toBe("https://survey.zohopublic.in/zs/ZNB5hZ");
  });

  it("moves the deadline when a later notice extends it, with or without the link", () => {
    const again = notice({
      noticeKey: "2026-2027-102",
      noticeAt: ist("2026-11-05 19:00"),
      category: "Date extension",
      text: "The deadline for filling the survey form of ITC LIMITED has been extended till 6th November 2026, 10:00 AM.",
    });
    const [action] = extractActions([notice({ text: SURVEY }), again]);
    expect(action).toMatchObject({ deadline: ist("2026-11-06 10:00"), extended: true, noticeKey: "2026-2027-102" });
  });

  it("treats one link from notices that spell the company differently as one to-do", () => {
    // Two copies of the same form are how a student ends up filling it twice.
    const form = (company: string, noticeKey: string) =>
      notice({ company, noticeKey, text: "All applicants must fill the form: https://forms.gle/navi1 Deadline: 6th November 2026, 8:00 PM" });
    expect(extractActions([form("NAVI", "n1"), form("NAVI TECHNOLOGIES PVT LTD", "n2")])).toHaveLength(1);
  });

  it("keeps a CV extension from moving a form's deadline", () => {
    const cv = notice({
      noticeKey: "2026-2027-103",
      noticeAt: ist("2026-11-05 19:00"),
      category: "Date extension",
      text: "CV submission for ITC LIMITED has been extended till 9th November 2026, 11:59 PM.",
    });
    expect(extractActions([notice({ text: SURVEY }), cv])[0]).toMatchObject({ deadline: ist("2026-11-05 20:00"), extended: false });
  });

  it("ignores meeting links and notices that ask for nothing", () => {
    const ppt = notice({
      text: "Register for the talk of KLA: https://kla.zoom.com/webinar/register/1 and https://gov.teams.microsoft.us/l/x, or https://teams.microsoft.com/l/meetup-join/xyz",
    });
    const info = notice({ text: "Results are out: https://example.com/results" });
    expect(extractActions([ppt, info])).toEqual([]);
  });

  it("doesn't make a to-do of a notice that only shares a document", () => {
    const shortlist = notice({
      text: "Please find the updated list of shortlisted candidates: https://drive.google.com/file/d/abc. Report before 10:00 AM, 7th November 2026.",
    });
    expect(extractActions([shortlist])).toEqual([]);
  });

  it("takes only the links that follow what students are asked to do", () => {
    const text =
      "The JD is at https://company.example/jd. Students must register on the portal: https://portal.example/apply by 7th November 2026.";
    expect(extractActions([notice({ text })]).map((a) => a.host)).toEqual(["portal.example"]);
  });

  it("hides a link to an unknown site until a second student confirms the notice", () => {
    const text = "Students must register on the portal: https://careers.example-company.com/apply by 7th November 2026.";
    const [action] = extractActions([notice({ text, linkable: false })]);
    expect(action).toMatchObject({ url: null, confirmed: false, host: "careers.example-company.com", kind: "portal" });
    expect(extractActions([notice({ text, linkable: true })])[0]).toMatchObject({
      url: "https://careers.example-company.com/apply",
      confirmed: true,
    });
  });

  it("offers links on well-known form and hiring sites at once, marked unconfirmed", () => {
    // Most notices point to Google Forms or a hiring platform; waiting for a second student would hide them all.
    const [form] = extractActions([notice({ text: SURVEY, linkable: false })]);
    expect(form).toMatchObject({ url: "https://survey.zohopublic.in/zs/ZNB5hZ", confirmed: false });
    const [portal] = extractActions([notice({ company: "COGNIZANT", text: PORTAL, linkable: false })]);
    expect(portal).toMatchObject({ host: "app.joinsuperset.com", confirmed: false });
    expect(portal.url).toMatch(/^https:\/\/app\.joinsuperset\.com\//);
    // Sites where anyone can publish a form or test wait for a second student.
    const typeform = "Fill the form: https://acme.typeform.com/to/abc by 7th November 2026.";
    expect(extractActions([notice({ text: typeform, linkable: false })])[0]).toMatchObject({ kind: "form", url: null });
    const test = "Register for the test: https://www.hackerrank.com/acme-test by 7th November 2026.";
    expect(extractActions([notice({ text: test, linkable: false })])[0]).toMatchObject({ url: null });
    // A look-alike host is not the site it imitates.
    const fake = "Fill the form: https://forms.gle.example.net/abc by 7th November 2026.";
    expect(extractActions([notice({ text: fake, linkable: false })])[0]).toMatchObject({ url: null });
  });

  it("marks a form only for students whose test link didn't arrive", () => {
    // Avathon, 14 Nov, and Navi's registration link, 4 Nov (CDC's wording).
    const avathon = notice({
      company: "AVATHON",
      text:
        "The test links have been shared with the shortlisted students on their Institute email IDs. Note: Shortlisted " +
        "candidates who have not received the test link are requested to fill out the following form. Form link: " +
        "https://forms.gle/x4aCNmtBKTSk2dz79 Venue: Nalanda Classroom Complex",
    });
    const navi = notice({
      company: "NAVI",
      noticeKey: "2026-2027-101",
      text:
        "Please fill the following google form if you have applied but have not received the registration link. Form " +
        "Link: https://forms.gle/yjbPCZExgA9TZbW16 Deadline: 4th November 2026, 10:00 PM",
    });
    const actions = extractActions([avathon, navi, notice({ text: SURVEY })]);
    expect(Object.fromEntries(actions.map((a) => [a.company, a.onlyIfNoLink]))).toEqual({
      AVATHON: true,
      NAVI: true,
      "ITC LIMITED": false,
    });
  });

  it("knows a preference form, where students pick the one role they'll be considered for", () => {
    // Eternal, 16 Nov, and Deloitte, 17 Nov (CDC's wording).
    const eternal = notice({
      company: "ETERNAL",
      text:
        "All the eligible students who have applied for Eternal for the roles of (Software Development Engineer, Machine " +
        "Learning Scientist, Product Analyst) are required to kindly fill the preference form given below. Link: " +
        "https://forms.gle/d1FAmp5zCaw7ieiu6 Deadline: 16th November 2026, 11:59 PM",
    });
    const deloitte = notice({
      company: "DELOITTE",
      noticeKey: "2026-2027-102",
      text:
        "Its mandatory for all the candidates who are applying for the roles, to fill the following preference google form " +
        "attached below: Preference Form: https://forms.gle/c9BhwxvbegJnxX1w5",
    });
    const actions = extractActions([eternal, deloitte, notice({ text: SURVEY })]);
    expect(Object.fromEntries(actions.map((a) => [a.company, a.preference]))).toEqual({
      ETERNAL: true,
      DELOITTE: true,
      "ITC LIMITED": false,
    });
  });

  it("knows a preference asked inside another form, or a Preference/Experience form", () => {
    // American Express and Accenture ask for the role in their additional-details form; CDC's own form, 3 Oct.
    const amex = notice({
      company: "AMERICAN EXPRESS",
      text:
        "All students who have applied are required to fill the additional details form: https://forms.gle/AmexForm1 " +
        "3. Select the role(s) you wish to be considered for and submit your preferences.",
    });
    const accenture = notice({
      company: "ACCENTURE",
      noticeKey: "2026-2027-103",
      text:
        "Students from the shortlist are required to fill the form https://forms.gle/AccForm22 and select Elite Technology " +
        "Engineer FTE as their role preference.",
    });
    const cdc = notice({
      company: "IIT Kharagpur",
      noticeKey: "2026-2027-104",
      text: "Students are required to fill the Preference/Experience Form: https://forms.gle/CdcForm333",
    });
    const actions = extractActions([amex, accenture, cdc, notice({ text: SURVEY })]);
    expect(Object.fromEntries(actions.map((a) => [a.company, a.preference]))).toEqual({
      "AMERICAN EXPRESS": true,
      ACCENTURE: true,
      "IIT Kharagpur": true,
      "ITC LIMITED": false,
    });
  });

  it("cuts the next line's first word off a link ERP glued it to", () => {
    // Accordion India, 14 Nov, as the grid has it: no line break after the link.
    const [action] = extractActions([
      notice({
        company: "Accordion India",
        linkable: false,
        text: "All the students are required to fill the following form: https://forms.gle/77zGVjBWqamMuMfS8Deadline: 4:00 PM, 14th November, 2026",
      }),
    ]);
    expect(action.url).toBe("https://forms.gle/77zGVjBWqamMuMfS8");
    expect(action.deadline).toEqual(ist("2026-11-14 16:00"));
  });

  it("attributes each company's form in a Multiple Companies notice and catches 'provide'/'communication'", () => {
    const multi = notice({
      company: "Multiple Companies",
      noticeKey: "multi-1",
      text: [
        "All eligible students who have applied to the following companies are required to fill in the respective Additional Details forms, wherever applicable.",
        "1. ATHER ENERGY – https://forms.gle/JxJNMNYejRY2xp1Y9",
        "2. INTELLIMATION AI – https://forms.gle/bi8CTqAdsUNr2Wod8",
        "3. SLB – https://forms.gle/GN3k8hPjxzKSow117",
        "4. PIRAMAL FINANCE – https://forms.gle/scMdRrkdpNVyeUxw6",
        "5. JAVIS – https://forms.gle/tUWuigtehLBUgtuc7",
        "6. FINARB – https://forms.gle/PUWWMQ6bzRNyxYcn9",
        "7. AURO GROUP – https://forms.gle/hCjiDjPCMyUeK7S78",
        "8. DIAGEO – https://forms.gle/nUAQduS31WAEAGUs5",
        "9. RISA LABS – https://forms.gle/B9qqB7G32HjHJb1H9",
        "10. NOMURA – https://forms.gle/TJrBk3ijQkX823UV8",
        "Deadline: 23rd November 2026, 8:00 PM",
      ].join("\n"),
    });
    const deloitteMulti = notice({
      company: "Multiple Companies",
      noticeKey: "multi-deloitte",
      text: [
        "The following companies are open for CV Submission till 8:00 PM, 25th November, 2026 with revised eligibility",
        "1) DELOITTE (Profile: Analyst)",
        "2) DELOITTE TOUCHE TOHMATSU (Profile: Analyst | GPS)",
        "All interested students are advised to fill in the preference form as well as the job portal:",
        "preference form link: https://forms.gle/8Y4yByoaxU29capr8",
        "portal link: https://usijobs.deloitte.com/careersUSI/HiddenJob?jobId=369832",
      ].join("\n"),
    });
    const yms = notice({
      company: "YMS Financial Private Limited",
      noticeKey: "yms-1",
      text: "All students who have applied are required to provide their Assignment Submission Repository Link through the below google form. Google Form: https://forms.gle/wq24s7MHaeBR3NoX7 Deadline: 28th November 2026, 4:00 PM",
    });
    const accentureNoComm = notice({
      company: "ACCENTURE",
      noticeKey: "acc-1",
      text: "The remaining students in the shortlist who have not received this communication are requested to fill the form: https://forms.gle/AccNoComm1",
    });

    const multiActions = extractActions([multi]);
    expect(multiActions).toHaveLength(10);
    expect(multiActions.map((a) => a.company)).toEqual([
      "ATHER ENERGY",
      "INTELLIMATION AI",
      "SLB",
      "PIRAMAL FINANCE",
      "JAVIS",
      "FINARB",
      "AURO GROUP",
      "DIAGEO",
      "RISA LABS",
      "NOMURA",
    ]);
    expect(multiActions[9].deadline).toEqual(ist("2026-11-23 20:00"));

    const deloitteActions = extractActions([deloitteMulti]);
    expect(deloitteActions.map((a) => [a.company, a.kind])).toEqual([
      ["DELOITTE", "form"],
      ["DELOITTE", "portal"],
    ]);

    expect(extractActions([yms])).toHaveLength(1);
    expect(extractActions([accentureNoComm])[0].onlyIfNoLink).toBe(true);
  });

  it("never turns WhatsApp or Telegram group invite links into portal to-dos", () => {
    const wa = notice({
      company: "DE Shaw",
      noticeKey: "wa-1",
      text: "Shortlisted students must join the WhatsApp group: https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv before 8:00 PM today.",
    });
    expect(extractActions([wa])).toEqual([]);
  });

  it("stays fast on hostile text", () => {
    const hostile = `fill by ${"1st November 2026 ".repeat(5000)} https://${"a".repeat(30_000)}`;
    const started = performance.now();
    extractActions([notice({ text: hostile })]);
    expect(performance.now() - started).toBeLessThan(250);
  });
});

describe("extractActionsCached", () => {
  it("reuses the parse while the notices are the same, and parses again when one changes", () => {
    const first = [notice({ text: SURVEY })];
    const a = extractActionsCached(first);
    expect(a).toEqual(extractActions(first));
    expect(extractActionsCached([notice({ text: SURVEY })])).toBe(a);
    const changed = [notice({ text: SURVEY.replace("8:00 PM", "9:00 PM") })];
    expect(extractActionsCached(changed)).not.toBe(a);
    expect(extractActionsCached(changed)[0]?.deadline).toEqual(extractActions(changed)[0]?.deadline);
  });
});
