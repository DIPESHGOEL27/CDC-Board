import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contributorState, deadlineAlertsSent, events, jobListingPages, jobs, jobSightings, notices, syncState } from "@/lib/db/schema";
import { parseNoticesXml } from "@/lib/erp/notices";
import { createTestDb, type TestDb } from "@/test/db";
import { ingestJobDetail, ingestJobListing, ingestJobs, ingestNoticeBodies, ingestNotices } from "./ingest";

const read = (name: string) => readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), "utf8");
const NOTICES = read("notices.xml");
const JOBS = read("jobs.xml");
const LOGIN = read("login.html");
const DETAIL = read("job-detail.html");
const LISTING = readFileSync(new URL("../../test/fixtures/job-listing.html", import.meta.url), "latin1");
const NOW = new Date("2026-10-30T06:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const rows = (xml: string) => [...xml.matchAll(/<row\b[^>]*>[\s\S]*?<\/row>/g)].map((m) => m[0]);
// The fixture board has 110 placement and 40 internship notices; only the placement ones are stored.
const placementRows = (xml: string) => rows(xml).filter((r) => r.includes("CDATA[PLACEMENT]"));
const grid = (rowXml: string[]) => `<?xml version='1.0' encoding='utf-8'?>\n<rows><page>1</page>${rowXml.join("")}</rows>`;
const extraNotice = `<row id='x'><cell><![CDATA[99999]]></cell><cell><![CDATA[PLACEMENT]]></cell>
  <cell><![CDATA[Urgent]]></cell><cell><![CDATA[Acme]]></cell>
  <cell><![CDATA[<a title='Brand new notice' onclick='ViewNotice("2026-2027","99999");'>Brand new</a>]]></cell>
  <cell><![CDATA[X]]></cell><cell><![CDATA[30-10-2026 11:00]]></cell><cell><![CDATA[]]></cell>
  <cell><![CDATA[]]></cell><cell><![CDATA[]]></cell></row>`;

describe("ingestNotices", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
  });
  afterEach(async () => {
    await t.close();
  });

  const ingest = (xml: string, userId = "user-a", now = NOW) => ingestNotices(t.db, { userId, xml, sha256: "x", now });

  it("rejects a login page without changing anything", async () => {
    const result = await ingest(LOGIN);
    expect(result).toMatchObject({ result: "rejected", reason: "not_erp_grid" });
    expect(await t.db.select().from(notices)).toHaveLength(0);
  });

  it("stores only placement notices: the internship notices on the same ERP board are left out", async () => {
    const internship = extraNotice.replace("PLACEMENT", "INTERNSHIP").replace(/99999/g, "88888");
    await ingest(NOTICES);
    const result = await ingest(grid([...rows(NOTICES), internship]), "user-a", at(1));
    expect(result.events).toEqual([]);
    const stored = await t.db.select({ type: notices.type }).from(notices);
    expect(stored).toHaveLength(110);
    expect(new Set(stored.map((n) => n.type))).toEqual(new Set(["PLACEMENT"]));
  });

  it("rejects a board with no placement notices on it", async () => {
    const internshipOnly = rows(NOTICES).filter((r) => !placementRows(NOTICES).includes(r));
    expect(await ingest(grid(internshipOnly))).toMatchObject({ result: "rejected", reason: "no_placement_notices" });
    expect(await t.db.select().from(notices)).toHaveLength(0);
  });

  it("seeds an empty board in summary mode, then sees no change on an identical upload", async () => {
    const first = await ingest(NOTICES);
    expect(first).toMatchObject({ result: "accepted", summaryOnly: true, counts: { new: 110, updated: 0 } });
    expect(await t.db.select().from(notices)).toHaveLength(110);

    const second = await ingest(NOTICES, "user-a", at(1));
    expect(second.counts.new).toBe(0);
    expect(second.events).toHaveLength(0);
  });

  it("emits one notice.new event for one new row", async () => {
    await ingest(NOTICES);
    const result = await ingest(grid([...rows(NOTICES), extraNotice]), "user-a", at(1));
    expect(result.events.map((e) => e.type)).toEqual(["notice.new"]);
    expect(result.events[0].refKey).toBe("99999-30-10-2026 11:00");
    expect(result.summaryOnly).toBe(false);
  });

  it("keeps notices that disappeared from ERP instead of deleting them", async () => {
    await ingest(NOTICES);
    const kept = placementRows(NOTICES).slice(5);
    const result = await ingest(grid(kept), "user-a", at(5));
    expect(result.result).toBe("accepted");
    const all = await t.db.select().from(notices);
    expect(all).toHaveLength(110);
    const missing = all.filter((n) => n.lastSeenAt.getTime() === NOW.getTime());
    expect(missing).toHaveLength(5);
  });

  it("rejects an upload that covers too little of the known board", async () => {
    await ingest(NOTICES);
    const result = await ingest(grid(rows(NOTICES).slice(0, 50)), "user-a", at(5));
    expect(result).toMatchObject({ result: "rejected", reason: "coverage" });
  });

  it("measures coverage against the latest accepted board, so removed notices don't block sync forever", async () => {
    await ingest(NOTICES); // 110 placement notices stored
    expect((await ingest(grid(placementRows(NOTICES).slice(8)), "user-a", at(5))).result).toBe("accepted"); // 102
    // 94 is 92% of the latest board (102) but only 85% of everything ever stored (110).
    expect((await ingest(grid(placementRows(NOTICES).slice(16)), "user-a", at(10))).result).toBe("accepted");
  });

  it("ignores an upload older than the last successful sync", async () => {
    await t.db.insert(syncState).values({ kind: "notices", lastSuccessAt: at(10) });
    const result = await ingest(NOTICES, "user-a", NOW);
    expect(result).toMatchObject({ result: "rejected", reason: "stale" });
    expect(await t.db.select().from(notices)).toHaveLength(0);
  });

  it("rewrites only the last two days of notices once the board syncs regularly", async () => {
    await ingest(NOTICES); // January notices, stored at NOW
    await t.db.insert(syncState).values({ kind: "notices", lastSuccessAt: at(1) });
    const [first, ...rest] = placementRows(NOTICES);
    const key = parseNoticesXml(grid([first]))[0].noticeKey;
    const edited = first.replace(/title='[^']*'/, "title='Edited long after'");
    // extraNotice is from 30 Oct, 11:00 IST: half an hour before NOW.
    const result = await ingest(grid([edited, ...rest, extraNotice]), "user-a", at(10));
    expect(result).toMatchObject({ result: "accepted", counts: { new: 1, updated: 0 } });
    const [old] = await t.db.select().from(notices).where(eq(notices.noticeKey, key));
    expect(old.lastSeenAt).toEqual(NOW);
    expect(old.content).not.toContain("Edited long after");
    // The same board again: nothing new, nothing changed, so nothing for the cache to refresh.
    const again = await ingest(grid([edited, ...rest, extraNotice]), "user-a", at(20));
    expect(again.counts).toEqual({ new: 0, updated: 0 });
  });

  it("still takes every notice from a gap when the board hasn't synced for days", async () => {
    await ingest(NOTICES);
    await t.db.insert(syncState).values({ kind: "notices", lastSuccessAt: at(-4 * 24 * 60) });
    const threeDaysOld = extraNotice.replace(/99999/g, "77777").replace("30-10-2026 11:00", "27-10-2026 10:00");
    const result = await ingest(grid([...placementRows(NOTICES), threeDaysOld]), "user-a", at(5));
    expect(result.counts.new).toBe(1);
  });

  it("marks a notice verified once a second contributor's board contains it", async () => {
    await ingest(NOTICES, "user-a");
    await ingest(NOTICES, "user-b", at(1));
    const unverified = await t.db.select().from(notices).where(eq(notices.verified, false));
    expect(unverified).toHaveLength(0);
  });
});

describe("ingestJobs", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
  });
  afterEach(async () => {
    await t.close();
  });

  const ingest = (xml: string, userId: string, now = NOW) => ingestJobs(t.db, { userId, xml, sha256: "h", now });
  const seedUnrelated = () =>
    t.db.insert(jobs).values({ jobKey: "2026-2027-1-1", year: "2026-2027", comId: "1", jnfId: "1", company: "Seed", firstContributorId: "seed" });

  it("refuses an internship grid: every listing without a role, which a placement grid never has", async () => {
    // A pre-final-year student's ERP lists internship JNFs (no designation, a monthly stipend) on the same page.
    const internships = JOBS.replace(
      /<a title='[^']*'( href='javascript:void\(0\);' onclick='TPJNFView\([^)]*\);')>[^<]*<\/a>/g,
      "<a title=''$1></a>",
    );
    expect(await ingest(internships, "junior")).toMatchObject({ result: "rejected", reason: "not_placement_grid" });
    expect(await t.db.select().from(jobs)).toEqual([]);
  });

  it("rejects an empty job grid so it can't mark the job list fresh", async () => {
    // ERP returns an empty grid until the CDC job page has been opened in the session.
    const result = await ingest("<?xml version='1.0' encoding='utf-8'?>\n<rows><page>1</page><total>0</total></rows>", "user-a");
    expect(result).toMatchObject({ result: "rejected", reason: "empty_grid" });
    expect(await t.db.select().from(contributorState)).toHaveLength(0);
  });

  it("seeds an empty jobs table in summary mode", async () => {
    expect((await ingest(JOBS, "user-a")).summaryOnly).toBe(true);
  });

  it("caps alerting new jobs at 15 per contributor, then verifies on a second contributor", async () => {
    await seedUnrelated();
    const a = await ingest(JOBS, "user-a");
    expect(a.counts.new).toBe(62);
    expect(a.events.filter((e) => e.type === "job.new")).toHaveLength(15);
    expect(await t.db.select().from(jobs)).toHaveLength(63);
    expect(await t.db.select().from(jobSightings)).toHaveLength(62);
    expect((await t.db.select().from(jobs).where(eq(jobs.verified, true))).length).toBe(0);

    const b = await ingest(JOBS, "user-b", at(1));
    expect(b.events).toHaveLength(0);
    expect((await t.db.select().from(jobs).where(eq(jobs.verified, true))).length).toBe(62);
  });

  it("rewrites only jobs that are new or that CDC changed, old ones included", async () => {
    await seedUnrelated();
    await ingest(JOBS, "user-a");
    // The same list again: nothing new, nothing changed, nothing rewritten.
    const again = await ingest(JOBS, "user-a", at(30));
    expect(again.counts).toEqual({ new: 0, updated: 0 });
    const [untouched] = await t.db.select().from(jobs).where(eq(jobs.jobKey, "2026-2027-171-3"));
    expect(untouched.lastSeenAt).toEqual(NOW);
    // CDC moves an older job's deadline: that one job is rewritten.
    const moved = await ingest(JOBS.replace("2026-10-22 14:00", "2026-10-23 14:00"), "user-a", at(60));
    expect(moved.counts).toEqual({ new: 0, updated: 1 });
    const [rewritten] = await t.db.select().from(jobs).where(eq(jobs.jobKey, "2026-2027-171-3"));
    expect(rewritten.lastSeenAt).toEqual(at(60));
  });

  it("records a new student's sightings of jobs already on the board, however old", async () => {
    await seedUnrelated();
    await ingest(JOBS, "user-a");
    const b = await ingest(JOBS, "user-b", at(30));
    expect(b.counts).toEqual({ new: 0, updated: 0 });
    expect(await t.db.select().from(jobSightings).where(eq(jobSightings.userId, "user-b"))).toHaveLength(62);
  });

  it("emits job.window_changed when a resume deadline moves", async () => {
    await seedUnrelated();
    await ingest(JOBS, "user-a");
    const moved = JOBS.replace("2026-10-22 14:00", "2026-10-23 14:00");
    const result = await ingest(moved, "user-a", at(30));
    expect(result.events.map((e) => [e.type, e.refKey])).toEqual([["job.window_changed", "2026-2027-171-3"]]);
  });

  it("lets a moved deadline get its reminders again", async () => {
    await seedUnrelated();
    await ingest(JOBS, "user-a");
    await t.db.insert(deadlineAlertsSent).values(
      ["2026-2027-171-3", "2026-2027-1-1"].flatMap((jobKey) => [24, 6, 1].map((thresholdHours) => ({ jobKey, thresholdHours, sentAt: NOW }))),
    );
    await ingest(JOBS.replace("2026-10-22 14:00", "2026-10-23 14:00"), "user-a", at(30));
    const left = await t.db.select({ jobKey: deadlineAlertsSent.jobKey }).from(deadlineAlertsSent);
    expect(new Set(left.map((r) => r.jobKey))).toEqual(new Set(["2026-2027-1-1"]));
  });

  it("rejects job details for a job the contributor never saw", async () => {
    await ingest(JOBS, "user-a");
    const result = await ingestJobDetail(t.db, { userId: "user-b", jobKey: "2026-2027-171-3", html: DETAIL, sha256: "d", now: NOW });
    expect(result).toMatchObject({ result: "rejected", reason: "not_sighted" });
    const ok = await ingestJobDetail(t.db, { userId: "user-a", jobKey: "2026-2027-171-3", html: DETAIL, sha256: "d", now: NOW });
    expect(ok.result).toBe("accepted");
  });

  it("stores events for new jobs", async () => {
    await seedUnrelated();
    await ingest(JOBS, "user-a");
    expect((await t.db.select().from(events)).length).toBe(15);
  });
});

describe("ingestJobListing", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
    await ingestJobs(t.db, { userId: "user-a", xml: JOBS, sha256: "h", now: NOW });
  });
  afterEach(async () => {
    await t.close();
  });

  const KEY = "2026-2027-92-2"; // Capital One, the job the listing fixture shows
  const ingest = (html: string, userId = "user-a", jobKey = KEY) =>
    ingestJobListing(t.db, { userId, jobKey, html, sha256: "l", now: NOW });

  it("stores the cut-off, JD and allowed departments for a job the contributor can see", async () => {
    const result = await ingest(LISTING);
    expect(result.result).toBe("accepted");
    const [row] = await t.db.select().from(jobListingPages).where(eq(jobListingPages.jobKey, KEY));
    expect(row.cgpaCutoff).toBe("7.0");
    expect(row.departments).toHaveLength(19);
    expect(row.description.startsWith("At Capital One")).toBe(true);
  });

  it("refuses contributors whose ERP doesn't show the job", async () => {
    expect(await ingest(LISTING, "user-b")).toMatchObject({ result: "rejected", reason: "not_sighted" });
  });

  it("refuses a page for a different company than the job", async () => {
    const accenture = "2026-2027-171-3";
    expect(await ingest(LISTING, "user-a", accenture)).toMatchObject({ result: "rejected", reason: "company_mismatch" });
  });

  it("accepts a page that writes the company's legal suffix differently", async () => {
    const spelled = LISTING.replace("Company : Capital One Services India Pvt. Ltd.", "Company : Capital One Services India Private Limited");
    expect((await ingest(spelled)).result).toBe("accepted");
  });

  it("refuses a page whose company only partly matches the job's", async () => {
    const partial = LISTING.replace("Company : Capital One Services India Pvt. Ltd.", "Company : Capital");
    expect(await ingest(partial)).toMatchObject({ result: "rejected", reason: "company_mismatch" });
  });

  it("confirms a listing when a second contributor's page says the same", async () => {
    await ingestJobs(t.db, { userId: "user-b", xml: JOBS, sha256: "h", now: NOW });
    await ingest(LISTING, "user-a");
    await ingest(LISTING, "user-b");
    const [row] = await t.db.select().from(jobListingPages).where(eq(jobListingPages.jobKey, KEY));
    expect(row.verified).toBe(true);
    expect(row.contributorId).toBe("user-a");
  });

  it("replaces an unconfirmed listing that a second contributor's page contradicts", async () => {
    await ingestJobs(t.db, { userId: "user-b", xml: JOBS, sha256: "h", now: NOW });
    const forged = LISTING.replace("<td>7.0</td>", "<td>9.5</td>");
    await ingest(forged, "user-a");
    expect((await t.db.select().from(jobListingPages))[0].cgpaCutoff).toBe("9.5");
    await ingest(LISTING, "user-b");
    const [row] = await t.db.select().from(jobListingPages).where(eq(jobListingPages.jobKey, KEY));
    expect(row).toMatchObject({ cgpaCutoff: "7.0", verified: false, contributorId: "user-b" });
  });

  it("refuses anything that isn't a listing page", async () => {
    expect(await ingest(DETAIL)).toMatchObject({ result: "rejected", reason: "not_erp_page" });
    expect(await ingest(LOGIN)).toMatchObject({ result: "rejected", reason: "not_erp_page" });
    expect(await t.db.select().from(jobListingPages)).toHaveLength(0);
  });
});

describe("ingestNoticeBodies", () => {
  const PAGE = read("notice-detail.html");
  // Same words, one more line break: a valid page that parses to a different body.
  const OTHER_PAGE = PAGE.replace("Venue - Infront of CDC office", "Venue - Infront<br>of CDC office");
  const NOTICE = { year: "2025-2026", id: "2569" };
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
    await ingestNotices(t.db, { userId: "user-a", xml: NOTICES, sha256: "x", now: NOW });
  });
  afterEach(async () => {
    await t.close();
  });

  const ingest = (pages: unknown, userId = "user-b", now = at(1)) =>
    ingestNoticeBodies(t.db, { userId, json: JSON.stringify({ pages }), sha256: "s", now });
  const stored = async (id = "2569") =>
    (
      await t.db
        .select({ body: notices.body, verified: notices.bodyVerified, by: notices.bodyContributorId, checkedAt: notices.bodyCheckedAt })
        .from(notices)
        .where(eq(notices.noticeId, id))
    )[0];

  it("stores the notice's own line breaks, unconfirmed, when its page says the same as the grid", async () => {
    const result = await ingest([{ ...NOTICE, html: PAGE }]);
    expect(result).toMatchObject({ result: "accepted", counts: { new: 1, updated: 0 } });
    expect(await stored()).toMatchObject({ verified: false, by: "user-b", checkedAt: at(1) });
    expect((await stored()).body).toContain("analytics.\nVenue - Infront of CDC office\nDate & Time");
  });

  it("confirms the page when a second student's page parses the same", async () => {
    await ingest([{ ...NOTICE, html: PAGE }], "user-b");
    await ingest([{ ...NOTICE, html: PAGE }], "user-b", at(2));
    expect((await stored()).verified).toBe(false); // the same student twice proves nothing
    expect(await ingest([{ ...NOTICE, html: PAGE }], "user-c", at(3))).toMatchObject({ counts: { updated: 1 } });
    expect(await stored()).toMatchObject({ verified: true, by: "user-b" });
  });

  it("replaces an unconfirmed page that a second student's page contradicts", async () => {
    await ingest([{ ...NOTICE, html: OTHER_PAGE }], "user-b");
    await ingest([{ ...NOTICE, html: PAGE }], "user-c", at(2));
    expect(await stored()).toMatchObject({ verified: false, by: "user-c" });
    expect((await stored()).body).toContain("Venue - Infront of CDC office");
  });

  it("never changes a confirmed page", async () => {
    await ingest([{ ...NOTICE, html: PAGE }], "user-b");
    await ingest([{ ...NOTICE, html: PAGE }], "user-c", at(2));
    expect(await ingest([{ ...NOTICE, html: OTHER_PAGE }], "user-d", at(3))).toMatchObject({ reason: "no_match" });
    expect(await stored()).toMatchObject({ verified: true, by: "user-b" });
  });

  it("refuses a page whose words differ, and sends that notice to the back of the queue", async () => {
    const edited = PAGE.replace("Infront of CDC office", "Main building");
    expect(await ingest([{ ...NOTICE, html: edited }])).toMatchObject({ result: "rejected", reason: "no_match" });
    expect(await stored()).toMatchObject({ body: "", checkedAt: at(1) });
  });

  it("refuses a page filed under a different notice", async () => {
    const other = (await t.db.select().from(notices)).find((n) => n.noticeId !== "2569")!;
    const result = await ingest([{ year: other.year, id: other.noticeId, html: PAGE }]);
    expect(result).toMatchObject({ result: "rejected", reason: "no_match" });
  });

  it("refuses a page that breaks the notice into far more lines than it has words", async () => {
    const shredded = PAGE.replace(/(PFA the Interview Shortlists[^<]*)/, (text) => text.split("").join("<br>"));
    expect(await ingest([{ ...NOTICE, html: shredded }])).toMatchObject({ reason: "no_match" });
  });

  it("refuses malformed uploads, oversized pages and oversized batches", async () => {
    expect(await ingestNoticeBodies(t.db, { userId: "u", json: "not json", sha256: "s", now: NOW })).toMatchObject({
      result: "rejected",
      reason: "bad_format",
    });
    expect(await ingest([{ year: "2025-26", id: "2569", html: PAGE }])).toMatchObject({ reason: "bad_format" });
    expect(await ingest([{ ...NOTICE, html: PAGE + " ".repeat(100_000) }])).toMatchObject({ reason: "bad_format" });
    expect(await ingest(Array.from({ length: 21 }, () => ({ ...NOTICE, html: PAGE })))).toMatchObject({
      reason: "bad_format",
    });
  });

  it("clears a stored page when ERP edits the notice's text", async () => {
    await ingest([{ ...NOTICE, html: PAGE }], "user-b");
    await ingest([{ ...NOTICE, html: PAGE }], "user-c", at(2));
    const editedGrid = NOTICES.replace("PFA the Interview Shortlists for SMFG India", "PFA the revised Interview Shortlists for SMFG India");
    expect(editedGrid).not.toBe(NOTICES);
    await ingestNotices(t.db, { userId: "user-a", xml: editedGrid, sha256: "y", now: at(3) });
    expect(await stored()).toMatchObject({ body: "", verified: false, by: null, checkedAt: null });
  });
});
