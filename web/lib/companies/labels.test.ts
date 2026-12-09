import { describe, expect, it } from "vitest";
import { buildCompanyLabels, intradayDayLabel, parseBasketNotice } from "./labels";

const BASKET_TEXT = [
  "The following is the tentative basket of companies expected to participate in the placement drive till 2nd December 2026. Students are advised to take note of the following list and remain prepared for the upcoming placement process.",
  "",
  "ARCFONT",
  "BREVAN HOWARD",
  "D. E. SHAW INDIA",
  "DB",
  "GOLDMAN SACHS",
  "QUANTBOX RESEARCH",
  "",
  "CDC, IIT Kharagpur",
].join("\n");

describe("parseBasketNotice", () => {
  it("extracts cutoff label and company names from CDC's tentative basket notice", () => {
    const parsed = parseBasketNotice(BASKET_TEXT);
    expect(parsed).toEqual({
      label: "Day 0–2",
      detail: "Tentative basket till 2 Dec",
      companies: ["ARCFONT", "BREVAN HOWARD", "D. E. SHAW INDIA", "DB", "GOLDMAN SACHS", "QUANTBOX RESEARCH"],
    });
  });

  it("ignores non-basket notices", () => {
    expect(parseBasketNotice("PFA the test shortlist for Amazon.")).toBeNull();
  });
});

describe("intradayDayLabel", () => {
  it("maps explicit Day N or Nov 29-30 to Day 0 and Dec D to Day D", () => {
    expect(intradayDayLabel({ company: "INTRADAY", content: "All students note Intraday", postedAt: "2026-11-29T03:43:00.000Z" })).toBe("Day 0");
    expect(intradayDayLabel({ company: "INTRADAY DAY 1", content: "Day 1 schedule", postedAt: "2026-11-30T18:00:00.000Z" })).toBe("Day 1");
    expect(intradayDayLabel({ company: "INTRADAY", content: "For 2nd December 2026", postedAt: "2026-12-01T15:00:00.000Z" })).toBe("Day 2");
  });
});

describe("buildCompanyLabels", () => {
  it("combines tentative basket, explicit interview dates, and Intraday sheets by companyKey", () => {
    const map = buildCompanyLabels({
      jobCompanies: [
        { company: "Arcfront", profile: "MTS" },
        { company: "D. E. Shaw India", profile: "Technology Developer" },
        { company: "DB", profile: "Analyst" },
        { company: "Accenture Solutions Private Limited", profile: "Elite Technology Engineer" },
        { company: "Accenture Japan", profile: "Software Engineer" },
        { company: "Flipkart", profile: "SDE" },
      ],
      notices: [
        {
          noticeKey: "1996-x",
          company: "CDC Placement Process 2026-27",
          category: "General",
          text: BASKET_TEXT,
          noticeAt: new Date("2026-11-29T08:02:00.000Z"),
        },
        {
          noticeKey: "1938-x",
          company: "ACCENTURE AEH",
          category: "Urgent",
          text: "PFA the final Interview shortlist for Accenture AEH - Elite Technology Engineer. Shortlisted students select slots for 30th November.",
          noticeAt: new Date("2026-11-27T10:18:00.000Z"),
        },
        {
          noticeKey: "2002-x",
          company: "PRODIGAL TECHNOLOGIES INC.",
          category: "Shortlist",
          text: "PFA the test shortlist for the Assessment-2 of Prodigal Technologies Inc, scheduled from 6:45 PM onwards on 29th November, 2026.",
          noticeAt: new Date("2026-11-29T10:15:00.000Z"),
        },
      ],
      intraday: [
        {
          company: "INTRADAY",
          content: "All students note Intraday",
          postedAt: "2026-11-29T03:43:00.000Z",
          entries: [
            { mode: "Offline", company: "D. E. SHAW INDIA", profile: "Technology Developer", reportingRoom: "TR 121", allottedRooms: "TR 122 - TR 128" },
          ],
        },
      ],
    });

    expect(map.get("arcfront")).toMatchObject({ day: "Day 0–2", inEarlyBasket: true });
    expect(map.get("deutschebank")).toMatchObject({ day: "Day 0–2", inEarlyBasket: true });
    expect(map.get("deshaw")).toMatchObject({
      day: "Day 0",
      inEarlyBasket: true,
      intraday: { mode: "Offline", reportingRoom: "TR 121", allottedRooms: "TR 122 - TR 128" },
    });
    expect(map.get("accenture")).toMatchObject({ day: "Day 0" });
    expect(map.get("prodigal")).toBeUndefined();
    expect(map.get("accenturejapan")).toBeUndefined();
    expect(map.get("flipkart")).toBeUndefined();
  });
});
