import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contributorState, events, jobs, jobSightings, notices, syncState } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { ingestJobDetail, ingestJobs, ingestNotices } from "./ingest";

const read = (name: string) => readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), "utf8");
const NOTICES = read("notices.xml");
const JOBS = read("jobs.xml");
const LOGIN = read("login.html");
const DETAIL = read("job-detail.html");
const NOW = new Date("2026-10-30T06:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const rows = (xml: string) => [...xml.matchAll(/<row\b[^>]*>[\s\S]*?<\/row>/g)].map((m) => m[0]);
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

  it("seeds an empty board in summary mode, then sees no change on an identical upload", async () => {
    const first = await ingest(NOTICES);
    expect(first).toMatchObject({ result: "accepted", summaryOnly: true, counts: { new: 150, updated: 0 } });
    expect(await t.db.select().from(notices)).toHaveLength(150);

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
    const kept = rows(NOTICES).slice(5);
    const result = await ingest(grid(kept), "user-a", at(5));
    expect(result.result).toBe("accepted");
    const all = await t.db.select().from(notices);
    expect(all).toHaveLength(150);
    const missing = all.filter((n) => n.lastSeenAt.getTime() === NOW.getTime());
    expect(missing).toHaveLength(5);
  });

  it("rejects an upload that covers too little of the known board", async () => {
    await ingest(NOTICES);
    const result = await ingest(grid(rows(NOTICES).slice(0, 50)), "user-a", at(5));
    expect(result).toMatchObject({ result: "rejected", reason: "coverage" });
  });

  it("measures coverage against the latest accepted board, so removed notices don't block sync forever", async () => {
    await ingest(NOTICES); // 150 stored
    expect((await ingest(grid(rows(NOTICES).slice(10)), "user-a", at(5))).result).toBe("accepted"); // 140
    // 130 is 93% of the latest board (140) but only 87% of everything ever stored (150).
    expect((await ingest(grid(rows(NOTICES).slice(20)), "user-a", at(10))).result).toBe("accepted");
  });

  it("ignores an upload older than the last successful sync", async () => {
    await t.db.insert(syncState).values({ kind: "notices", lastSuccessAt: at(10) });
    const result = await ingest(NOTICES, "user-a", NOW);
    expect(result).toMatchObject({ result: "rejected", reason: "stale" });
    expect(await t.db.select().from(notices)).toHaveLength(0);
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

  it("emits job.window_changed when a resume deadline moves", async () => {
    await seedUnrelated();
    await ingest(JOBS, "user-a");
    const moved = JOBS.replace("2026-10-22 14:00", "2026-10-23 14:00");
    const result = await ingest(moved, "user-a", at(30));
    expect(result.events.map((e) => [e.type, e.refKey])).toEqual([["job.window_changed", "2026-2027-171-3"]]);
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
