import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseNoticesXml } from "./notices";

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
