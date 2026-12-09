import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deadlineAlertsSent, intradaySchedules, notices, pushSubscriptions, roomLists, shortlistEntries, studentRolls, testRooms } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/test/db";
import {
  cleanupRooms,
  findRoomNotice,
  hasSentRoomList,
  intradayForBoard,
  planRoomAlerts,
  roomNoticesFor,
  roomNoticesForUser,
  roomNoticesWanted,
  roomsForUser,
  storeIntradaySchedule,
  storeRoomList,
  storeShortlistEntries,
  syncInlineShortlists,
} from "./store";

const NOW = new Date("2026-11-05T15:30:00.000Z"); // 21:00 IST
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const AMAZON =
  "PFA the test room allocation for the Assessment of AMAZON, scheduled from 9:30 PM onwards on 5th November, 2026." +
  "Venue: Nalanda Classroom ComplexStudents are required to carry their original Institute ID card.";

const notice = (id: string, at: Date, content: string, hasAttachments = true) => ({
  noticeKey: `${id}-05-11-2026 20:30`,
  noticeId: id,
  year: "2026-2027",
  rawDateTime: "05-11-2026 20:30",
  noticeAt: at,
  company: "AMAZON",
  content,
  hasAttachments,
  firstContributorId: "c",
});
const KEY = "901-05-11-2026 20:30";
const rows = [
  { roll: "21CS30018", room: "NR 221" },
  { roll: "22AE30002", room: "NC 341" },
];

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  for (const table of [intradaySchedules, shortlistEntries, testRooms, roomLists, notices, studentRolls, pushSubscriptions, deadlineAlertsSent]) {
    await t.db.delete(table);
  }
  await t.db.insert(notices).values([
    notice("901", ago(1), AMAZON),
    notice("902", ago(1), "PFA the test shortlist for the Assessment of JPMC."),
    notice("903", ago(1), "The room allocation will be shared shortly.", false),
    notice("904", ago(60), "PFA the room allocation for the Interview of Sedemac."),
  ]);
});

describe("which room lists to fetch", () => {
  it("asks for recent room-allocation notices with an attachment", async () => {
    expect((await roomNoticesWanted(t.db, "u1", NOW))[0]).toEqual({ year: "2026-2027", id: "901" });
    expect((await findRoomNotice(t.db, "2026-2027", "901", NOW))?.noticeKey).toBe(KEY);
    expect(await findRoomNotice(t.db, "2026-2027", "904", NOW)).toBeNull();
  });

  it("asks once for a notice ERP re-dated, and stops once it has been sent", async () => {
    await t.db.insert(notices).values({ ...notice("901", ago(3), AMAZON), noticeKey: "901-05-11-2026 18:30" });
    const amazon = async (user: string) => (await roomNoticesWanted(t.db, user, NOW)).filter((n) => n.id === "901");
    expect(await amazon("u1")).toEqual([{ year: "2026-2027", id: "901" }]);
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    await storeRoomList(t.db, { userId: "u2", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await amazon("u1")).toEqual([]);
    expect(await amazon("u3")).toEqual([]);
  });

  it("asks for room lists before test shortlists, however many shortlists are newer", async () => {
    await t.db.insert(notices).values(
      Array.from({ length: 40 }, (_, i) => notice(`7${i}`, ago(0.5), "PFA the test shortlist. Venue: Nalanda Classroom Complex")),
    );
    const wanted = await roomNoticesWanted(t.db, "u1", NOW);
    expect(wanted[0]).toEqual({ year: "2026-2027", id: "901" });
    expect(wanted).toHaveLength(10);
  });

  it("asks for a test shortlist's PDF too, since it often carries the rooms", async () => {
    // 902 is "PFA the test shortlist for the Assessment of JPMC." with an attachment.
    expect((await roomNoticesWanted(t.db, "u1", NOW)).map((n) => n.id)).toEqual(["901", "902"]);
    expect((await findRoomNotice(t.db, "2026-2027", "902", NOW))?.noticeKey).toBe("902-05-11-2026 20:30");
  });

  it("offers up to ten, so an extension can pass over ones that failed for it", async () => {
    await t.db.insert(notices).values(Array.from({ length: 12 }, (_, i) => notice(`8${i}`, ago(2), AMAZON)));
    expect(await roomNoticesWanted(t.db, "u1", NOW)).toHaveLength(10);
  });

  it("knows who already sent a notice's list", async () => {
    expect(await hasSentRoomList(t.db, KEY, "u1")).toBe(false);
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await hasSentRoomList(t.db, KEY, "u1")).toBe(true);
    expect(await hasSentRoomList(t.db, KEY, "u2")).toBe(false);
  });

  it("stops asking a student who sent it, and everyone once two students agree", async () => {
    const amazon = async (user: string) => (await roomNoticesWanted(t.db, user, NOW)).filter((n) => n.id === "901");
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await amazon("u1")).toEqual([]);
    expect(await amazon("u2")).toHaveLength(1);
    await storeRoomList(t.db, { userId: "u2", noticeKey: KEY, fileSha256: "f2", rows: [...rows].reverse(), now: NOW });
    expect(await amazon("u3")).toEqual([]);
  });
});

describe("storeRoomList", () => {
  it("keeps one list per content, counts who sent it, and takes one send per student", async () => {
    expect(await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW })).toMatchObject({
      status: "new",
      leaderChanged: true,
    });
    expect(await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW })).toMatchObject({
      status: "already_sent",
      leaderChanged: false,
    });
    expect(await storeRoomList(t.db, { userId: "u2", noticeKey: KEY, fileSha256: "f1", rows, now: NOW })).toMatchObject({
      status: "confirmed",
      leaderChanged: false,
    });
    const [list] = await t.db.select().from(roomLists);
    expect(list.contributorIds).toEqual(["u1", "u2"]);
    expect(await t.db.select().from(testRooms)).toHaveLength(2);
  });

  it("uses the list most students sent; on a tie the first one, and never an empty one over rows", async () => {
    const forged = [{ roll: "21CS30018", room: "NR 999" }];
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "fx", rows: [], now: ago(0.5) });
    expect((await storeRoomList(t.db, { userId: "u2", noticeKey: KEY, fileSha256: "f0", rows: forged, now: ago(0.4) })).leaderChanged).toBe(true);
    expect((await storeRoomList(t.db, { userId: "u3", noticeKey: KEY, fileSha256: "f1", rows, now: ago(0.3) })).leaderChanged).toBe(false);
    expect((await storeRoomList(t.db, { userId: "u4", noticeKey: KEY, fileSha256: "f1", rows, now: ago(0.2) })).leaderChanged).toBe(true);
    await t.db.insert(studentRolls).values({ userId: "s1", rollNo: "21CS30018" });
    expect((await roomsForUser(t.db, "s1", NOW)).rooms.map((r) => r.room)).toEqual(["NR 221"]);
  });
});

describe("room alerts", () => {
  beforeEach(async () => {
    await t.db.insert(studentRolls).values([
      { userId: "s1", rollNo: "21CS30018" },
      { userId: "s2", rollNo: "23CS10040" },
    ]);
    const sub = (id: number, userId: string, kind: "web" | "extension") => ({
      id,
      userId,
      endpoint: `https://fcm.googleapis.com/${id}`,
      p256dh: "p",
      auth: "a",
      kind,
    });
    await t.db.insert(pushSubscriptions).values([sub(1, "s1", "web"), sub(2, "s1", "extension"), sub(3, "s2", "web")]);
  });

  it("pushes each listed student their room on their app, once per room", async () => {
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await planRoomAlerts(t.db, KEY, NOW)).toEqual([
      {
        subId: 1,
        title: "AMAZON test: your room is NR 221",
        body: "At Nalanda Classroom Complex, from 9:30 PM on 5 November. All the best!",
        url: "/my#rooms",
        urgent: true,
      },
    ]);
    expect(await planRoomAlerts(t.db, KEY, NOW)).toEqual([]);
    // Sent records name the student's account, not their roll number.
    expect((await t.db.select().from(deadlineAlertsSent)).map((r) => r.jobKey)).toEqual([`room:${KEY}:s1:NR 221`]);
  });

  it("pushes again when the list in use gives the student another room", async () => {
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    await planRoomAlerts(t.db, KEY, NOW);
    const moved = [{ roll: "21CS30018", room: "NR 122" }, rows[1]];
    await storeRoomList(t.db, { userId: "u2", noticeKey: KEY, fileSha256: "f2", rows: moved, now: NOW });
    await storeRoomList(t.db, { userId: "u3", noticeKey: KEY, fileSha256: "f2", rows: moved, now: NOW });
    expect((await planRoomAlerts(t.db, KEY, NOW)).map((m) => m.title)).toEqual(["AMAZON test: your room is NR 122"]);
  });

  it("reaches a student who saves their roll number after the list arrived", async () => {
    await t.db.delete(studentRolls);
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await planRoomAlerts(t.db, KEY, NOW)).toEqual([]);
    await t.db.insert(studentRolls).values({ userId: "s1", rollNo: "21CS30018" });
    expect(await roomNoticesFor(t.db, "21CS30018", NOW)).toEqual([KEY]);
    expect(await roomNoticesFor(t.db, "23CS10040", NOW)).toEqual([]);
    expect((await planRoomAlerts(t.db, KEY, NOW)).map((m) => m.subId)).toEqual([1]);
  });

  it("keeps a room alert for a student whose app alerts are off, and sends it once they turn them on", async () => {
    await t.db.delete(pushSubscriptions);
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await planRoomAlerts(t.db, KEY, NOW)).toEqual([]);
    expect(await t.db.select().from(deadlineAlertsSent)).toEqual([]);
    await t.db.insert(pushSubscriptions).values({ id: 9, userId: "s1", endpoint: "https://fcm.googleapis.com/9", p256dh: "p", auth: "a", kind: "web" });
    expect(await roomNoticesForUser(t.db, "s1", NOW)).toEqual([KEY]);
    expect((await planRoomAlerts(t.db, KEY, NOW)).map((m) => m.subId)).toEqual([9]);
  });

  it("sends no room once the test is over, however the alert comes about", async () => {
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    const after = new Date(NOW.getTime() + 4 * 3_600_000); // the 9:30 PM test started 3.5 hours ago
    expect(await planRoomAlerts(t.db, KEY, after)).toEqual([]);
    expect(await t.db.select().from(deadlineAlertsSent)).toEqual([]);
  });

  it("sends nothing for a room list that turns up long after its notice", async () => {
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await planRoomAlerts(t.db, KEY, new Date(NOW.getTime() + 13 * 3_600_000))).toEqual([]);
  });
});

describe("revised lists", () => {
  const URBAN = (revised: boolean) =>
    `PFA the ${revised ? "revised " : ""}test shortlist for the Assessment of Urban Company for the Senior Category Manager role, scheduled from 12:15 AM onwards on 10th November, 2026.`;
  const urban = (id: string, at: Date, revised: boolean) => ({ ...notice(id, at, URBAN(revised)), noticeKey: `u${id}`, company: "URBAN COMPANY" });

  it("goes by the revised list for the same test, not the earlier one", async () => {
    await t.db.insert(notices).values([urban("1", ago(3), false), urban("2", ago(1.5), true)]);
    await t.db.insert(studentRolls).values([{ userId: "moved", rollNo: "21CS30018" }, { userId: "dropped", rollNo: "22AE30002" }]);
    await storeRoomList(t.db, { userId: "u1", noticeKey: "u1", fileSha256: "a", rows, now: NOW });
    await storeRoomList(t.db, { userId: "u1", noticeKey: "u2", fileSha256: "b", rows: [{ roll: "21CS30018", room: "NR 222" }], now: NOW });
    const moved = await roomsForUser(t.db, "moved", NOW);
    expect(moved.rooms.map((r) => r.room)).toEqual(["NR 222"]);
    expect(moved.missing).toEqual([]);
    const dropped = await roomsForUser(t.db, "dropped", NOW);
    expect(dropped.rooms).toEqual([]);
    expect(dropped.missing.map((m) => m.noticeKey)).toEqual(["u2"]);
  });
});

describe("room lists a student isn't on", () => {
  it("names the lists in use that don't have their roll number, so they know to check", async () => {
    await t.db.insert(studentRolls).values({ userId: "s2", rollNo: "23CS10099" });
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect((await roomsForUser(t.db, "s2", NOW)).missing).toEqual([
      {
        noticeKey: KEY,
        what: "AMAZON test",
        where: "At Nalanda Classroom Complex, from 9:30 PM on 5 November.",
        listed: 2,
        postedAt: ago(1).toISOString(),
        list: "room list",
      },
    ]);
  });

  it("never says so about a list that came out empty (a PDF that wasn't a room list)", async () => {
    await t.db.insert(studentRolls).values({ userId: "s2", rollNo: "23CS10099" });
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows: [], now: NOW });
    expect((await roomsForUser(t.db, "s2", NOW)).missing).toEqual([]);
  });
});

describe("roomsForUser and cleanup", () => {
  it("lists the student's rooms, then forgets lists after two days", async () => {
    await t.db.insert(studentRolls).values({ userId: "s1", rollNo: "21CS30018" });
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    expect(await roomsForUser(t.db, "s1", NOW)).toEqual({
      roll: "21CS30018",
      rooms: [
        {
          noticeKey: KEY,
          what: "AMAZON test",
          where: "At Nalanda Classroom Complex, from 9:30 PM on 5 November.",
          room: "NR 221",
          confirmed: false,
          postedAt: ago(1).toISOString(),
          list: "room list",
        },
      ],
      missing: [],
      shortlists: [],
    });
    expect(await roomsForUser(t.db, "nobody", NOW)).toEqual({ roll: null, rooms: [], missing: [], shortlists: [] });

    await t.db.insert(deadlineAlertsSent).values({ jobKey: `room:${KEY}:s1:NR 221`, thresholdHours: 0, sentAt: NOW });
    await cleanupRooms(t.db, new Date(NOW.getTime() + 49 * 3_600_000));
    expect(await t.db.select().from(roomLists)).toEqual([]);
    expect(await t.db.select().from(testRooms)).toEqual([]);
    expect(await t.db.select().from(deadlineAlertsSent)).toEqual([]);
  });

  it("takes a list off the board, stops fetching it and deletes it once its test is over", async () => {
    await t.db.insert(studentRolls).values({ userId: "s1", rollNo: "21CS30018" });
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    const after = new Date(NOW.getTime() + 4 * 3_600_000); // 1:00 AM; the 9:30 PM test ended its three hours at 12:30
    expect(await roomsForUser(t.db, "s1", after)).toEqual({ roll: "21CS30018", rooms: [], missing: [], shortlists: [] });
    expect((await roomNoticesWanted(t.db, "u9", after)).map((n) => n.id)).not.toContain("901");
    expect(await findRoomNotice(t.db, "2026-2027", "901", after)).toBeNull();
    await cleanupRooms(t.db, after);
    expect(await t.db.select().from(roomLists)).toEqual([]);
    expect(await t.db.select().from(testRooms)).toEqual([]);
  });

  it("keeps the list while the test is on", async () => {
    await t.db.insert(studentRolls).values({ userId: "s1", rollNo: "21CS30018" });
    await storeRoomList(t.db, { userId: "u1", noticeKey: KEY, fileSha256: "f1", rows, now: NOW });
    const during = new Date(NOW.getTime() + 2 * 3_600_000);
    expect((await roomsForUser(t.db, "s1", during)).rooms).toHaveLength(1);
    await cleanupRooms(t.db, during);
    expect(await t.db.select().from(roomLists)).toHaveLength(1);
  });
});

describe("interview shortlists", () => {
  const MULTI = "PFA the shortlist for MULTIPLE COMPANIES for the respective roles as follows: 1.Brevan Howard 2.Plutus Research";
  const entries = [
    { company: "Brevan Howard", role: "Graduate Trainee", roll: "21CS30018" },
    { company: "Plutus Research", role: "Quant Analyst", roll: "21CS30018" },
    { company: "Plutus Research", role: "Trading Systems", roll: "22AE30002" },
  ];

  it("asks for interview shortlists, stores multi-company entries, pushes alerts, and keeps them beyond 48h", async () => {
    await t.db.insert(notices).values({ ...notice("950", ago(60), MULTI), noticeKey: "950-multi", company: "MULTIPLE COMPANIES" });
    await t.db.insert(studentRolls).values({ userId: "s1", rollNo: "21CS30018" });
    await t.db.insert(pushSubscriptions).values({ id: 1, userId: "s1", endpoint: "https://fcm.googleapis.com/1", p256dh: "p", auth: "a", kind: "web" });

    expect((await roomNoticesWanted(t.db, "u1", NOW)).map((n) => n.id)).toContain("950");
    expect((await findRoomNotice(t.db, "2026-2027", "950", NOW))?.noticeKey).toBe("950-multi");

    const stored = await storeShortlistEntries(t.db, { userId: "u1", noticeKey: "950-multi", fileSha256: "s1", entries, now: NOW });
    expect(stored).toEqual({ status: "new", leaderChanged: true });

    const alerts = await planRoomAlerts(t.db, "950-multi", NOW);
    expect(alerts).toEqual([
      {
        subId: 1,
        title: "Interview shortlist: Brevan Howard, Plutus Research",
        body: "Shortlisted for Brevan Howard, Plutus Research. All the best!",
        url: "/my#shortlists",
        urgent: true,
      },
    ]);
    expect(await planRoomAlerts(t.db, "950-multi", NOW)).toEqual([]);

    // Still present after 5 days, cleaned up after 22 days.
    const day5 = new Date(NOW.getTime() + 5 * 24 * 3_600_000);
    await cleanupRooms(t.db, day5);
    expect((await roomsForUser(t.db, "s1", day5)).shortlists).toEqual([
      {
        noticeKey: "950-multi",
        company: "Brevan Howard",
        role: "Graduate Trainee",
        confirmed: false,
        postedAt: ago(60).toISOString(),
      },
      {
        noticeKey: "950-multi",
        company: "Plutus Research",
        role: "Quant Analyst",
        confirmed: false,
        postedAt: ago(60).toISOString(),
      },
    ]);
    await cleanupRooms(t.db, new Date(NOW.getTime() + 22 * 24 * 3_600_000));
    expect(await t.db.select().from(shortlistEntries)).toEqual([]);
  });

  it("asks for Intraday notices, stores rows cleanly, pushes venue alerts to shortlisted users, and reads board rows", async () => {
    await t.db.insert(notices).values([
      {
        ...notice("960", ago(2), "PFA shortlist for MULTIPLE COMPANIES: 1. D. E. SHAW INDIA"),
        noticeKey: "960-sl",
        company: "MULTIPLE COMPANIES",
      },
      {
        ...notice("961", ago(1), "All students eligible for placement are advised to take note of Intraday in the attached document.CDC,IITKharagpur"),
        noticeKey: "961-intra",
        company: "INTRADAY",
      },
    ]);
    await t.db.insert(studentRolls).values({ userId: "s1", rollNo: "21CS30018" });
    await t.db.insert(pushSubscriptions).values({ id: 1, userId: "s1", endpoint: "https://fcm.googleapis.com/1", p256dh: "p", auth: "a", kind: "web" });

    await storeShortlistEntries(t.db, {
      userId: "u1",
      noticeKey: "960-sl",
      fileSha256: "sl1",
      entries: [{ company: "D. E. SHAW INDIA", role: "Technology Developer", roll: "21CS30018" }],
      now: NOW,
    });

    expect((await roomNoticesWanted(t.db, "u1", NOW)).map((n) => n.id)).toContain("961");
    expect((await findRoomNotice(t.db, "2026-2027", "961", NOW))?.noticeKey).toBe("961-intra");

    const stored = await storeIntradaySchedule(t.db, {
      userId: "u1",
      noticeKey: "961-intra",
      fileSha256: "in1",
      entries: [
        { mode: "Offline", company: "D. E. SHAW INDIA", profile: "Technology Developer", reportingRoom: "TR 121 https://chat.whatsapp.com/FooBar", allottedRooms: "TR 122 - TR 128" },
        { mode: "Online", company: "QUANTBOX RESEARCH", profile: "Quant Analyst", reportingRoom: "TR 321", allottedRooms: "TR 322 - TR 328" },
      ],
      now: NOW,
    });
    expect(stored).toEqual({ status: "new", leaderChanged: true });

    const alerts = await planRoomAlerts(t.db, "961-intra", NOW);
    expect(alerts).toEqual([
      {
        subId: 1,
        title: "D. E. SHAW INDIA (Offline): report at TR 121",
        body: "Allotted: TR 122 - TR 128. All the best!",
        url: "/my#shortlists",
        urgent: true,
      },
    ]);
    expect(await planRoomAlerts(t.db, "961-intra", NOW)).toEqual([]);

    const sheets = await intradayForBoard(t.db, NOW);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].entries.map((e) => [e.company, e.reportingRoom])).toEqual([
      ["D. E. SHAW INDIA", "TR 121"],
      ["QUANTBOX RESEARCH", "TR 321"],
    ]);
  });

  it("picks up inline extended shortlists without PDF attachments in roomsForUser and pushes alerts on sync", async () => {
    await t.db.insert(notices).values({
      ...notice("2010", ago(0.5), "PFB the extended shortlist for D. E. Shaw for Analyst:22ME3FP4923MA10029CDC, IIT Kharagpur", false),
      noticeKey: "2010-deshaw",
      company: "D.E. Shaw",
      verified: true,
    });
    await t.db.insert(studentRolls).values({ userId: "s2", rollNo: "22ME3FP49" });
    await t.db.insert(pushSubscriptions).values({ id: 2, userId: "s2", endpoint: "https://fcm.googleapis.com/2", p256dh: "p", auth: "a", kind: "web" });

    // Even before syncInlineShortlists runs, roomsForUser reads already-stored inline notices.
    const before = await roomsForUser(t.db, "s2", NOW);
    expect(before.shortlists).toEqual([
      {
        noticeKey: "2010-deshaw",
        company: "D.E. Shaw",
        role: "Analyst",
        confirmed: true,
        postedAt: ago(0.5).toISOString(),
      },
    ]);

    const notified = await syncInlineShortlists(t.db, { userId: "u1", now: NOW });
    expect(notified).toEqual(["2010-deshaw"]);
    const alerts = await planRoomAlerts(t.db, "2010-deshaw", NOW);
    expect(alerts).toEqual([
      {
        subId: 2,
        title: "D.E. Shaw interviews: you're shortlisted!",
        body: "Role: Analyst. Check CDC Board for details. All the best!",
        url: "/my#shortlists",
        urgent: true,
      },
    ]);
  });
});
