import { describe, expect, it } from "vitest";
import { companyNameKey, matchSession, sameCompany, sameCompanyName, sameProfile, type MatchJob } from "./match";
import type { ScheduleEvent } from "./parse";

const session = (company: string, over: Partial<ScheduleEvent> = {}): ScheduleEvent => ({
  kind: "test",
  company,
  profile: null,
  allProfiles: true,
  note: null,
  day: "2026-11-07",
  start: new Date("2026-11-07T08:30:00.000Z"),
  end: new Date("2026-11-07T10:30:00.000Z"),
  ...over,
});
const job = (company: string, profile: string, over: Partial<MatchJob> = {}): MatchJob => ({
  jobKey: `${company}-${profile}`,
  company,
  profile,
  applied: false,
  mark: null,
  sighted: true,
  ...over,
});

describe("sameCompany", () => {
  it("matches CDC's short names to ERP's company names", () => {
    expect(sameCompany("INDUS INSIGHT", "Indus Insights")).toBe(true);
    expect(sameCompany("CARS 24", "Cars24 Services Private Limited")).toBe(true);
    expect(sameCompany("CAPITAL ONE", "Capital One Services India Pvt. Ltd.")).toBe(true);
    expect(sameCompany("JPMC", "JPMorgan Chase & Co.")).toBe(true);
    expect(sameCompany("TREDENCE ANALYTICS", "Tredence")).toBe(true);
    expect(sameCompany("EXXONMOBIL", "Exxon Mobil Services and Technology")).toBe(true);
  });

  it("never matches a name that only starts the same", () => {
    expect(sameCompany("GE AEROSPACE", "Genpact India")).toBe(false);
    expect(sameCompany("ITC", "ITC Infotech")).toBe(true);
    expect(sameCompany("NAVI", "Navitas Systems")).toBe(false);
    // CDC naming a longer company than the student's job is a different company.
    expect(sameCompany("ITC INFOTECH", "ITC Limited")).toBe(false);
  });
});

describe("sameCompanyName", () => {
  // Notices name companies as ERP's job list does, so the whole name must match.
  it("matches the same company written differently, never a longer name", () => {
    expect(sameCompanyName("ITC LIMITED", "ITC Limited")).toBe(true);
    expect(sameCompanyName("CAPITAL ONE SERVICES INDIA PVT. LTD.", "Capital One Services India Pvt. Ltd.")).toBe(true);
    expect(sameCompanyName("JP MORGANCHASE", "JPMorgan Chase & Co.")).toBe(true);
    expect(sameCompanyName("ITC LIMITED", "ITC Infotech India Limited")).toBe(false);
    expect(sameCompanyName("AMERICAN EXPRESS", "American Express Global Business Travel")).toBe(false);
    expect(sameCompanyName("DB", "Deutsche Bank")).toBe(true);
    expect(sameCompanyName("ARCFONT", "Arcfront")).toBe(true);
  });
});

describe("sameProfile", () => {
  it("expands CDC's abbreviations and ignores test numbers", () => {
    expect(sameProfile("SDE 1", "Software Development Engineer - 1")).toBe(true);
    expect(sameProfile("SDE Test 2", "Software Development Engineer - 1")).toBe(true);
    expect(sameProfile("Member of Technical Staff", "MTS")).toBe(true);
    expect(sameProfile("Product Applications Engineer", "Product Application Engineer")).toBe(true);
  });

  it("reads profiles ERP writes without spaces and comma-separated profile lists", () => {
    expect(sameProfile("Business Analyst", "Associate - BusinessAnalyst")).toBe(true);
    expect(sameProfile("SDE 1", "Associate - BusinessAnalyst")).toBe(false);
    expect(sameProfile("AI", "Graduate Engineer Trainee")).toBe(false);
    expect(sameProfile("Analog Design, Design Verification", "Analog Design")).toBe(true);
    expect(sameProfile("MTS, MTS(US)", "MTS")).toBe(true);
    expect(sameProfile("Analog Design, Design Verification", "Software Engineer")).toBe(false);
  });
});

describe("matchSession", () => {
  it("highlights a session for a job the student applied to, on ERP or marked here", () => {
    const porter = job("Porter", "Software Development Engineer - 1", { applied: true });
    expect(matchSession(session("PORTER"), [porter])).toEqual({ level: "applied", job: porter });
    const indus = job("Indus Insights", "Associate", { mark: "applied" });
    expect(matchSession(session("INDUS INSIGHT", { profile: "Associate", allProfiles: false }), [indus]).level).toBe("applied");
  });

  it("says when the student applied to the company but for another profile", () => {
    const analyst = job("Capital One Services India Pvt. Ltd.", "Associate - BusinessAnalyst", { applied: true });
    const sde = session("CAPITAL ONE", { profile: "SDE 1", allProfiles: false });
    const ba = session("CAPITAL ONE", { profile: "Business Analyst", allProfiles: false });
    expect(matchSession(sde, [analyst]).level).toBe("other-profile");
    expect(matchSession(ba, [analyst]).level).toBe("applied");
  });

  it("counts a group of profiles ('Tech', 'Non-Tech') for any job the student applied to there", () => {
    // Which of the company's jobs are "tech" isn't written anywhere; the student is told to check either way.
    const navi = job("Navi Technologies", "Software Engineer", { applied: true });
    expect(matchSession(session("NAVI", { profile: "Tech", allProfiles: false }), [navi]).level).toBe("applied");
    expect(matchSession(session("NAVI", { profile: "Non-Tech", allProfiles: false }), [navi]).level).toBe("applied");
  });

  it("counts a company's talk (PPT) for every profile", () => {
    const analyst = job("Capital One", "Associate - BusinessAnalyst", { applied: true });
    expect(matchSession(session("CAPITAL ONE", { kind: "ppt", allProfiles: false }), [analyst]).level).toBe("applied");
  });

  it("marks jobs shown on the student's ERP that they haven't applied to", () => {
    expect(matchSession(session("CARS 24"), [job("Cars24", "Generative AI")]).level).toBe("eligible");
    expect(matchSession(session("CARS 24"), [job("Cars24", "Generative AI", { sighted: false })]).level).toBe(null);
  });

  it("leaves out jobs marked not interested", () => {
    expect(matchSession(session("CARS 24"), [job("Cars24", "Generative AI", { mark: "not_interested" })]).level).toBe(null);
  });
});

describe("companyNameKey", () => {
  it("gives the same key on every call, remembered or not", () => {
    expect(companyNameKey("NAVI TECHNOLOGIES PVT LTD")).toBe("navi");
    expect(companyNameKey("NAVI TECHNOLOGIES PVT LTD")).toBe("navi");
    expect(companyNameKey("Navi")).toBe("navi");
  });
});
