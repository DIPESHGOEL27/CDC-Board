import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseNoticeDetailHtml, parseNoticesXml, sameNoticeText } from "./notices";

const fixture = readFileSync(new URL("../../test/fixtures/notices.xml", import.meta.url), "utf8");

describe("parseNoticesXml", () => {
  const notices = parseNoticesXml(fixture);

  it("parses every row of the capture", () => {
    expect(notices).toHaveLength(150);
    expect(new Set(notices.map((n) => n.noticeKey)).size).toBe(150);
  });

  it("maps the first row's cells to fields", () => {
    expect(notices[0]).toMatchObject({
      noticeId: "2569",
      year: "2025-2026",
      type: "PLACEMENT",
      category: "Shortlist",
      company: "SMFG India",
      rawDateTime: "08-02-2026 20:40",
      noticeKey: "2569-08-02-2026 20:40",
      hasAttachments: true,
    });
    expect(notices[0].noticeAt?.toISOString()).toBe("2026-02-08T15:10:00.000Z");
    expect(notices[0].content.startsWith("PFA the Interview Shortlists for SMFG India")).toBe(true);
  });

  it("gives every notice a key and a parsed time", () => {
    for (const n of notices) {
      expect(n.noticeKey).not.toBe("");
      expect(n.noticeAt).not.toBeNull();
    }
  });

  it("never exposes the hidden noticeBy column (it holds the poster's roll number)", () => {
    for (const n of notices) expect(n).not.toHaveProperty("noticeBy");
  });

  it("keeps notice text that contains a double quote intact", () => {
    const xml = `<rows><row id='0'><cell><![CDATA[7]]></cell><cell><![CDATA[PLACEMENT]]></cell>
      <cell><![CDATA[Urgent]]></cell><cell><![CDATA[Acme]]></cell>
      <cell><![CDATA[<a title='Bring your "student ID" card to the test' onclick='ViewNotice("2026-2027","7");'>Bring</a>]]></cell>
      <cell><![CDATA[X]]></cell><cell><![CDATA[01-11-2026 09:00]]></cell><cell><![CDATA[]]></cell>
      <cell><![CDATA[]]></cell><cell><![CDATA[]]></cell></row></rows>`;
    const [n] = parseNoticesXml(xml);
    expect(n.content).toBe('Bring your "student ID" card to the test');
    expect(n.hasAttachments).toBe(false);
  });

  it("returns an empty list for a login page", () => {
    expect(parseNoticesXml("<html><form>login</form></html>")).toEqual([]);
  });
});

describe("parseNoticeDetailHtml", () => {
  const detail = readFileSync(new URL("../../test/fixtures/notice-detail.html", import.meta.url), "utf8");
  const login = readFileSync(new URL("../../test/fixtures/login.html", import.meta.url), "utf8");

  it("reads the header and keeps the notice's line breaks", () => {
    expect(parseNoticeDetailHtml(detail)).toEqual({
      type: "PLACEMENT",
      subject: "Shortlist",
      company: "SMFG India",
      body: [
        "PFA the Interview Shortlists for SMFG India - MT Technology and MT analytics.",
        "Venue - Infront of CDC office",
        "Date & Time - 09/02/2026 ; 5:00 PM",
        "",
        "POC : Aditya (9999999999), Nikita (9999999999)",
        "",
        "CDC, IIT Kharagpur",
      ].join("\n"),
    });
  });

  it("returns null for anything that isn't a notice page", () => {
    expect(parseNoticeDetailHtml(login)).toBeNull();
    expect(parseNoticeDetailHtml("")).toBeNull();
    expect(parseNoticeDetailHtml('<div id="printableArea">no header here</div>')).toBeNull();
  });

  it("says the same as the notice grid's copy of the same notice", () => {
    const grid = parseNoticesXml(fixture).find((n) => n.noticeId === "2569")!;
    expect(sameNoticeText(parseNoticeDetailHtml(detail)!.body, grid.content)).toBe(true);
  });

  it("keeps at most one blank line, however many ERP (or an upload) has", () => {
    const stuffed = detail.replace("<br>CDC, IIT Kharagpur", "<br>&#160;<br>&#160;<br> <br>&nbsp;<br>CDC, IIT Kharagpur");
    expect(parseNoticeDetailHtml(stuffed)!.body).toMatch(/Nikita \(9999999999\)\n\nCDC, IIT Kharagpur$/);
  });

  it("stays fast on a page that never closes its notice", () => {
    const hostile = '<div id="printableArea">'.repeat(16_000);
    const start = performance.now();
    parseNoticeDetailHtml(hostile);
    expect(performance.now() - start).toBeLessThan(250);
  });
});

describe("sameNoticeText", () => {
  const flat = "PFA the list.Venue - CDC officeDate & Time - 5:00 PM CDC, IIT Kharagpur";

  it("matches the grid text once the page's line breaks are taken out", () => {
    const broken = "PFA the list.\nVenue - CDC office\nDate & Time - 5:00 PM\n\nCDC, IIT Kharagpur";
    expect(sameNoticeText(broken, flat)).toBe(true);
  });

  it("rejects changed words and empty text", () => {
    expect(sameNoticeText("PFA the list.\nVenue - Main building\nDate & Time - 5:00 PM\nCDC, IIT Kharagpur", flat)).toBe(false);
    expect(sameNoticeText("", flat)).toBe(false);
    expect(sameNoticeText(" \n ", "")).toBe(false);
  });

  // The grid drops line breaks, non-breaking spaces and Windows-1252 punctuation (’ • – …); the page keeps them.
  it("accepts what ERP's grid drops: line breaks, spaces, quotes, joiners, bullets, dashes", () => {
    expect(sameNoticeText("POC: Aryan (81003 03122)\n\nCDC, IIT Kharagpur", "POC: Aryan (81003 03122)CDC,IITKharagpur")).toBe(true);
    expect(sameNoticeText("the Founder’s office role", "the Founders office role")).toBe(true);
    expect(sameNoticeText("the company's portal, haven't received", "the companys portal, havent received")).toBe(true);
    expect(sameNoticeText("2. MPHASIS", "2. \u2060MPHASIS")).toBe(true);
    expect(sameNoticeText("Outline :\n• Date: May 8\n• Time: 9:00 – 10:00", "Outline : Date: May 8 Time: 9:00 10:00")).toBe(true);
  });

  // Removing or moving a space could join two words into one address or change where a link ends.
  it("rejects a space taken out or moved", () => {
    expect(sameNoticeText("Link: https://tinyurl.com/xDeadline", "Link: https://tinyurl.com/x Deadline")).toBe(false);
    expect(sameNoticeText("Apply: https://acme.co .in/apply", "Apply: https://acme.co.in /apply")).toBe(false);
  });

  it("rejects characters the grid would have kept", () => {
    expect(sameNoticeText("PFA the​ list.", "PFA the list.")).toBe(false);
    expect(sameNoticeText("PFA the lists.", "PFA the list.")).toBe(false);
    expect(sameNoticeText("PFA the list", "PFA the list.")).toBe(false);
  });
});

