import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { intradaySchedules, notices, roomLists, shortlistEntries, testRooms, uploads } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import { makePdf } from "@/test/pdf";

vi.mock("@/lib/session", () => ({
  requireApiKeyUser: async (req: Request) => {
    const user = req.headers.get("authorization")?.match(/^Bearer key-(.+)$/)?.[1];
    return user ? { id: user, keyId: `kid-${user}` } : Response.json({ error: "unauthorized" }, { status: 401 });
  },
}));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<object>()), after: () => {} }));

const { POST: rooms } = await import("./rooms/route");
const { POST: checkin } = await import("./checkin/route");

const SAMPLE = "../spikes/rooms/Amazon Test Room Allocation.pdf";
const post = (user: string | null, body: BodyInit, headers: Record<string, string> = { "x-year": "2026-2027", "x-notice-id": "901" }) =>
  rooms(
    new Request("http://x/api/sync/rooms", {
      method: "POST",
      body,
      headers: { ...(user ? { authorization: `Bearer key-${user}` } : {}), "content-type": "application/pdf", ...headers },
    }),
  );

describe("room list uploads", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = await createTestDb();
    setDbForTests(t.db);
    await t.db.insert(notices).values({
      noticeKey: "901-x",
      noticeId: "901",
      year: "2026-2027",
      rawDateTime: "x",
      noticeAt: new Date(Date.now() - 3_600_000),
      company: "AMAZON",
      content: "PFA the test room allocation for the Assessment of AMAZON, scheduled from 9:30 PM onwards.",
      hasAttachments: true,
      firstContributorId: "c",
    });
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  it("needs an extension key, and a notice that carries a room list", async () => {
    expect((await post(null, "%PDF-1.4")).status).toBe(401);
    expect((await post("a", "%PDF-1.4", { "x-year": "2026", "x-notice-id": "901" })).status).toBe(400);
    expect((await post("a", "%PDF-1.4", { "x-year": "2026-2027", "x-notice-id": "902" })).status).toBe(404);
  });

  it("refuses something that isn't a PDF, and records the attempt", async () => {
    const res = await post("a", "<html>ERP login</html>");
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ accepted: false, reason: "not_pdf" });
    expect((await t.db.select().from(uploads)).map((u) => [u.kind, u.result, u.reason])).toEqual([["roomList", "rejected", "not_pdf"]]);
  });

  it("asks contributors for the room list in their check-in", async () => {
    const plan = await (await checkin(new Request("http://x/api/sync/checkin", {
      method: "POST",
      body: JSON.stringify({ erpSession: true }),
      headers: { authorization: "Bearer key-a", "content-type": "application/json" },
    }))).json();
    expect(plan.roomListsWanted).toEqual([{ year: "2026-2027", id: "901" }]);
  });

  it("reads a list once per student, and refuses a file over 4 MB", async () => {
    const pdf = makePdf([[
      { x: 100, y: 700, text: "Roll No" },
      { x: 200, y: 700, text: "Room No" },
      { x: 95, y: 685, text: "21CS30018" },
      { x: 205, y: 685, text: "NR 221" },
    ]]);
    expect(await (await post("a", pdf)).json()).toEqual({ accepted: true, status: "new", rows: 1 });
    expect(await (await post("a", "%PDF-1.4 garbage")).json()).toEqual({ accepted: true, status: "already_sent" });
    expect((await post("b", new Uint8Array(4 * 1024 * 1024 + 1))).status).toBe(413);
  });

  it.skipIf(!existsSync(SAMPLE))("stores every row of a real room list and counts a second student's copy", async () => {
    const pdf = new Uint8Array(readFileSync(SAMPLE));
    expect(await (await post("a", pdf)).json()).toEqual({ accepted: true, status: "new", rows: 1179 });
    expect(await (await post("b", pdf)).json()).toEqual({ accepted: true, status: "confirmed", rows: 1179 });
    // A second upload from the same student isn't even read.
    expect(await (await post("b", "not a pdf")).json()).toEqual({ accepted: true, status: "already_sent" });
    expect((await t.db.select().from(roomLists)).map((l) => l.contributorIds)).toEqual([["a", "b"]]);
    expect(await t.db.$count(testRooms)).toBe(1179);
  });

  it("parses and stores a multi-company interview shortlist PDF", async () => {
    await t.db.insert(notices).values({
      noticeKey: "902-x",
      noticeId: "902",
      year: "2026-2027",
      rawDateTime: "x",
      noticeAt: new Date(Date.now() - 3_600_000),
      company: "MULTIPLE COMPANIES",
      content: "PFA the shortlist for MULTIPLE COMPANIES for the respective roles as follows: 1.Brevan Howard 2.Goldman Sachs",
      hasAttachments: true,
      firstContributorId: "c",
    });
    const pdf = makePdf([[
      { x: 50, y: 740, text: "Brevan Howard" },
      { x: 250, y: 740, text: "Goldman Sachs" },
      { x: 50, y: 720, text: "Graduate Trainee" },
      { x: 250, y: 720, text: "Quant Strategist" },
      { x: 55, y: 700, text: "22CS30011" },
      { x: 255, y: 700, text: "22CS30011" },
    ]]);
    const res = await post("a", pdf, { "x-year": "2026-2027", "x-notice-id": "902" });
    expect(await res.json()).toEqual({ accepted: true, status: "new", rows: 2 });
    expect(await t.db.$count(shortlistEntries)).toBe(2);
  });

  it("parses and stores an Intraday venue schedule PDF", async () => {
    await t.db.insert(notices).values({
      noticeKey: "903-x",
      noticeId: "903",
      year: "2026-2027",
      rawDateTime: "x",
      noticeAt: new Date(Date.now() - 3_600_000),
      company: "INTRADAY",
      content: "All students eligible for placement are advised to take note of Intraday in the attached document.",
      hasAttachments: true,
      firstContributorId: "c",
    });
    const pdf = makePdf([[
      { x: 40, y: 740, text: "Mode" },
      { x: 100, y: 740, text: "Company" },
      { x: 240, y: 740, text: "Profile" },
      { x: 360, y: 740, text: "Reporting Room" },
      { x: 460, y: 740, text: "Alloted Rooms" },
      { x: 40, y: 720, text: "Offline" },
      { x: 100, y: 720, text: "D. E. SHAW INDIA" },
      { x: 240, y: 720, text: "Technology Developer" },
      { x: 360, y: 720, text: "TR 121" },
      { x: 460, y: 720, text: "TR 122 - TR 128" },
    ]]);
    const res = await post("a", pdf, { "x-year": "2026-2027", "x-notice-id": "903" });
    expect(await res.json()).toEqual({ accepted: true, status: "new", rows: 1 });
    expect(await t.db.$count(intradaySchedules)).toBe(1);
  });
});
