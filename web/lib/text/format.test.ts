import { describe, expect, it } from "vitest";
import { linkSegments, noticeDisplayText, paragraphs, reflowGridText, unwrapLines } from "./format";

describe("reflowGridText", () => {
  // ERP's notice grid drops every line break, gluing lines together; these are real notices from the board.
  it("breaks lines where ERP glued a sentence to the next one", () => {
    expect(
      reflowGridText(
        "PFA the test shortlist for the Online Assessment of Synopsys, scheduled from 7:00 PM onwards on 30th October, 2026.Venue: Nalanda Classroom ComplexThe Room allocation for the test will be released shortly.Shortlisted students are requested to attend the Pre-Placement Talk without fail.POC: Hardik (+91 81770 18092)CDC, IIT Kharagpur",
      ),
    ).toBe(
      [
        "PFA the test shortlist for the Online Assessment of Synopsys, scheduled from 7:00 PM onwards on 30th October, 2026.",
        "Venue: Nalanda Classroom ComplexThe Room allocation for the test will be released shortly.",
        "Shortlisted students are requested to attend the Pre-Placement Talk without fail.",
        "POC: Hardik (+91 81770 18092)",
        "CDC, IIT Kharagpur",
      ].join("\n"),
    );
  });

  it("puts numbered items on their own lines", () => {
    expect(
      reflowGridText(
        "The CV submission for the following companies have been extended till 4:00 PM, 30th October, 2026.1. EY PARTHENON (Profile: Associate Consultant)2. JP MORGANCHASE (Profile: Research)3. Navi (All Profiles)4. Nvidia (Profile: Hardware)Interested and eligible students are advised to apply within the given deadline.",
      ),
    ).toBe(
      [
        "The CV submission for the following companies have been extended till 4:00 PM, 30th October, 2026.",
        "1. EY PARTHENON (Profile: Associate Consultant)",
        "2. JP MORGANCHASE (Profile: Research)",
        "3. Navi (All Profiles)",
        "4. Nvidia (Profile: Hardware)",
        "Interested and eligible students are advised to apply within the given deadline.",
      ].join("\n"),
    );
  });

  it("leaves times, decimals and links alone", () => {
    const text = "Join at 5.30 PM, CGPA 7.5 and above. Link: https://zoom.us/j/9928?pwd=NY2G.1Join";
    expect(reflowGridText(text)).toBe(text);
  });

  it("breaks after a time and before meeting details glued to numbers", () => {
    expect(reflowGridText("held on 30th October from 6:00 PM.Link: https://teams.microsoft.com/x")).toBe(
      "held on 30th October from 6:00 PM.\nLink: https://teams.microsoft.com/x",
    );
    expect(reflowGridText("Meeting ID: 992 8561 8718Passcode: 032664Note: Attend")).toBe(
      "Meeting ID: 992 8561 8718\nPasscode: 032664\nNote: Attend",
    );
  });

  it("keeps degree names like B.Tech and M.Sc together", () => {
    const text = "Open to B.Tech, M.Tech and M.Sc students.";
    expect(reflowGridText(text)).toBe(text);
  });

  it("separates concatenated roll numbers and trailing signatures in inline shortlists", () => {
    expect(
      reflowGridText(
        "PFB the shortlist for InMobi.23MA1003922AE3AI0322NA30028By order,Dean, Career Development",
      ),
    ).toBe("PFB the shortlist for InMobi.\n23MA10039\n22AE3AI03\n22NA30028\nBy order,\nDean, Career Development");
    expect(reflowGridText("PFB shortlist for CBA22AE3AI0322CH30005By order Dean, CD")).toBe(
      "PFB shortlist for CBA\n22AE3AI03\n22CH30005\nBy order Dean, CD",
    );
  });
});

describe("noticeDisplayText", () => {
  const content = "PFA the list.Venue - CDC officeCDC, IIT Kharagpur";

  const body = "PFA the list.\nVenue - CDC office\n\nCDC, IIT Kharagpur";

  it("shows the synced notice page, with links once a second student's page confirmed it", () => {
    expect(noticeDisplayText({ content, body, bodyVerified: true })).toEqual({ text: body, linkable: true });
  });

  // One upload can still put a line break inside an address, which would change where the link ends.
  it("shows an unconfirmed page's line breaks without making links", () => {
    expect(noticeDisplayText({ content, body, bodyVerified: false })).toEqual({ text: body, linkable: false });
  });

  it("falls back to the grid text with its line breaks guessed", () => {
    const guessed = { text: "PFA the list.\nVenue - CDC office\nCDC, IIT Kharagpur", linkable: false };
    expect(noticeDisplayText({ content, body: "", bodyVerified: false })).toEqual(guessed);
    expect(noticeDisplayText({ content, body: "Something else entirely", bodyVerified: true })).toEqual(guessed);
  });
});

describe("paragraphs", () => {
  // ERP's notice pages put a blank line between almost every line; shown as-is they read double-spaced.
  it("splits text at blank lines, keeping single line breaks inside a paragraph", () => {
    expect(paragraphs("Shortlist below.\n\nVenue: Nalanda\nTime: 7 PM\n\n\nCDC, IIT Kharagpur\n")).toEqual([
      "Shortlist below.",
      "Venue: Nalanda\nTime: 7 PM",
      "CDC, IIT Kharagpur",
    ]);
  });

  it("returns nothing for blank text", () => {
    expect(paragraphs(" \n\n ")).toEqual([]);
  });
});

describe("unwrapLines", () => {
  it("joins lines that were wrapped mid-sentence, keeping real breaks", () => {
    expect(
      unwrapLines(
        "we disrupted the credit card\nindustry by personalizing every offer.\nToday, we are a high-tech company,\nwe dare to dream.\n\nResponsibilities:\n• Build models\n• Ship them",
      ),
    ).toBe(
      "we disrupted the credit card industry by personalizing every offer.\nToday, we are a high-tech company, we dare to dream.\n\nResponsibilities:\n• Build models\n• Ship them",
    );
  });
});

describe("glued links", () => {
  it("puts the word ERP glued to a link back on its own line, and keeps it out of the link", () => {
    const text = "Fill the form: https://forms.gle/77zGVjBWqamMuMfS8Deadline: 4:00 PM, 14th November";
    expect(reflowGridText(text)).toBe("Fill the form: https://forms.gle/77zGVjBWqamMuMfS8\nDeadline: 4:00 PM, 14th November");
    expect(linkSegments("Link: https://forms.gle/4E6ryrdSr9umQsnn6Please fill it")).toEqual([
      { text: "Link: " },
      { text: "https://forms.gle/4E6ryrdSr9umQsnn6", href: "https://forms.gle/4E6ryrdSr9umQsnn6" },
      { text: "Please fill it" },
    ]);
  });
});

describe("linkSegments", () => {
  it("turns http(s) addresses into links and leaves the rest as text", () => {
    expect(linkSegments("Link: https://zoom.us/j/992?pwd=abc. Join early")).toEqual([
      { text: "Link: " },
      { text: "https://zoom.us/j/992?pwd=abc", href: "https://zoom.us/j/992?pwd=abc" },
      { text: ". Join early" },
    ]);
  });

  it("drops closing punctuation that isn't part of the address", () => {
    expect(linkSegments("(see https://forms.gle/AbC1)")).toEqual([
      { text: "(see " },
      { text: "https://forms.gle/AbC1", href: "https://forms.gle/AbC1" },
      { text: ")" },
    ]);
  });

  it("never links other schemes", () => {
    expect(linkSegments("javascript:alert(1) and ftp://x.y")).toEqual([{ text: "javascript:alert(1) and ftp://x.y" }]);
  });

  it("stays fast on an address ending in a long run of punctuation", () => {
    const hostile = `https://x.y/${".".repeat(60_000)}a`;
    const start = performance.now();
    linkSegments(hostile);
    expect(performance.now() - start).toBeLessThan(250);
  });
});
