import { describe, expect, it } from "vitest";
import type { NoticeAction } from "@/lib/actions/extract";
import type { BoardJob } from "@/lib/board";
import type { ScheduleDay } from "@/lib/schedule/merge";
import { buildMyFeed, filterScheduleForMine } from "./feed";

const NOW = new Date("2026-11-29T10:30:00.000Z"); // 4:00 PM IST

const job = (company: string, over: Partial<BoardJob> = {}): BoardJob => ({
  jobKey: `2026-${company}`,
  year: "2026-2027",
  comId: company,
  jnfId: "1",
  company,
  profile: "Engineer",
  ctc: 2_000_000,
  currency: "INR",
  hasPPT: false,
  hasJD: false,
  documents: [],
  resumeStart: null,
  resumeEnd: null,
  status: "closed",
  verified: true,
  sightings: 2,
  sighted: true,
  starred: false,
  forMe: true,
  mark: null,
  applied: false,
  trimmed: true,
  detail: null,
  listing: null,
  ...over,
});

const action = (key: string, company: string, over: Partial<NoticeAction> = {}): NoticeAction => ({
  key,
  company,
  kind: "form",
  url: `https://forms.gle/${key}`,
  confirmed: true,
  host: "forms.gle",
  deadline: new Date(NOW.getTime() + 4 * 3_600_000),
  extended: false,
  onlyIfNoLink: false,
  preference: false,
  noticeKey: `n-${key}`,
  postedAt: new Date(NOW.getTime() - 3_600_000),
  ...over,
});

describe("buildMyFeed", () => {
  it("enriches interview shortlists with Intraday venues, requires interview SL for Intraday mine, and keeps only applied/shortlisted forms", () => {
    const jobs = [
      job("D. E. Shaw India", { applied: true, profile: "Technology Developer" }),
      job("Quantbox Research", { applied: true, profile: "Quant Analyst" }),
      job("Flipkart", { applied: false, sighted: true, profile: "AI Engineer" }),
    ];

    const feed = buildMyFeed({
      jobs,
      shortlists: [
        { noticeKey: "1987-x", company: "D. E. SHAW INDIA", role: "Technology Developer", confirmed: true, postedAt: "2026-11-28T17:38:00.000Z" },
      ],
      intraday: [
        {
          noticeKey: "1992-x",
          company: "INTRADAY",
          content: "Take note of Intraday",
          postedAt: "2026-11-29T03:43:00.000Z",
          confirmed: true,
          entries: [
            { mode: "Offline", company: "D. E. SHAW INDIA", profile: "Technology Developer", reportingRoom: "TR 121", allottedRooms: "TR 122 - TR 128" },
            { mode: "Online", company: "QUANTBOX RESEARCH", profile: "Quant Analyst", reportingRoom: "TR 321", allottedRooms: "TR 322 - TR 328" },
            { mode: "Offline", company: "SQUAREPOINT CAPITAL", profile: "Desk Quant Analyst", reportingRoom: "TR 221", allottedRooms: "TR 222 - TR 228" },
          ],
        },
      ],
      actionNotices: [
        {
          noticeKey: "2001-x",
          text: "Student who got shortlisted in multiple companies are advised to fill out their preferences today by 8 PM.",
        },
      ],
      actions: [
        action("pref", "CDC Placement Process 2026-27", { noticeKey: "2001-x", preference: true }),
        action("qbox", "Quantbox Research"),
        action("flip", "Flipkart"),
      ],
      done: new Map(),
      labels: new Map([
        ["deshaw", { day: "Day 0", detail: "Day 0", inEarlyBasket: true, intraday: null }],
        ["quantbox", { day: "Day 0", detail: "Day 0", inEarlyBasket: true, intraday: null }],
      ]),
      now: NOW,
    });

    expect(feed.shortlists).toHaveLength(1);
    expect(feed.shortlists[0]).toMatchObject({
      company: "D. E. SHAW INDIA",
      day: "Day 0",
      intraday: { mode: "Offline", reportingRoom: "TR 121", allottedRooms: "TR 122 - TR 128" },
    });

    // QUANTBOX RESEARCH was only applied (not in interview shortlists), so it must NOT appear in intradayMine.
    expect(feed.intradayMine).toEqual([
      {
        noticeKey: "1992-x",
        day: "Day 0",
        mode: "Offline",
        company: "D. E. SHAW INDIA",
        profile: "Technology Developer",
        reportingRoom: "TR 121",
        allottedRooms: "TR 122 - TR 128",
        relation: "shortlisted",
      },
    ]);

    // Unapplied "Flipkart" form omitted; shortlisted multi-company preference + applied "Quantbox" kept.
    expect(feed.forms.map((f) => f.company)).toEqual(["CDC Placement Process 2026-27", "Quantbox Research"]);
  });
});

describe("filterScheduleForMine", () => {
  it("drops tests already shown in 'Not on these lists' from upcoming sessions", () => {
    const days: ScheduleDay[] = [
      {
        day: "2026-11-29",
        sessions: [
          {
            kind: "test",
            company: "PRODIGAL TECHNOLOGIES",
            profile: "Associate Consultant",
            allProfiles: false,
            note: null,
            day: "2026-11-29",
            start: new Date("2026-11-29T13:15:00.000Z"), // 6:45 PM IST
            end: new Date("2026-11-29T14:45:00.000Z"),
          },
          {
            kind: "test",
            company: "ATHER ENERGY",
            profile: null,
            allProfiles: true,
            note: null,
            day: "2026-11-29",
            start: new Date("2026-11-29T15:00:00.000Z"),
            end: new Date("2026-11-29T16:30:00.000Z"),
          },
        ],
      },
    ];

    const filtered = filterScheduleForMine(days, [
      {
        noticeKey: "2002-x",
        what: "PRODIGAL TECHNOLOGIES INC. test",
        where: "At Nalanda Classroom Complex, from 6:45 PM on 29 November.",
        listed: 45,
        postedAt: "2026-11-29T10:15:00.000Z", // 3h before 6:45 PM IST
        list: "shortlist",
      },
    ]);

    expect(filtered).toHaveLength(1);
    expect(filtered[0].sessions.map((s) => s.company)).toEqual(["ATHER ENERGY"]);
  });
});
