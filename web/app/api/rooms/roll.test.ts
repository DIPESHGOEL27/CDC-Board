import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDbForTests } from "@/lib/db/client";
import { deadlineAlertsSent, notices, pushSubscriptions, studentRolls } from "@/lib/db/schema";
import { storeRoomList } from "@/lib/rooms/store";
import { createTestDb, type TestDb } from "@/test/db";

let signedIn: { id: string } | null = { id: "u1" };
const afterTasks: Promise<unknown>[] = [];
vi.mock("@/lib/session", () => ({ getSessionUser: async () => signedIn }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  after: (task: () => Promise<unknown>) => afterTasks.push(task()),
}));

const { PUT, DELETE } = await import("./roll/route");

const put = (body: unknown) =>
  PUT(new Request("http://x/api/rooms/roll", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));

describe("roll number for room alerts", () => {
  let t: TestDb;
  beforeEach(async () => {
    signedIn = { id: "u1" };
    afterTasks.length = 0;
    t = await createTestDb();
    setDbForTests(t.db);
  });
  afterEach(async () => {
    setDbForTests(null);
    await t.close();
  });

  it("needs a signed-in student", async () => {
    signedIn = null;
    expect((await put({ roll: "21CS30018" })).status).toBe(401);
    expect((await DELETE()).status).toBe(401);
  });

  it("saves the roll number in capitals, replaces it, and forgets it", async () => {
    expect(await (await put({ roll: " 22ae3ai03 " })).json()).toEqual({ roll: "22AE3AI03" });
    await put({ roll: "21CS30018" });
    expect(await t.db.select({ userId: studentRolls.userId, rollNo: studentRolls.rollNo }).from(studentRolls)).toEqual([
      { userId: "u1", rollNo: "21CS30018" },
    ]);
    expect(await (await DELETE()).json()).toEqual({ roll: null });
    expect(await t.db.select().from(studentRolls)).toEqual([]);
  });

  it("refuses anything that isn't a roll number", async () => {
    for (const roll of ["", "21CS3001", "21CS300189", "CS21300018", 21, null]) {
      expect((await put({ roll })).status).toBe(400);
    }
  });

  it("sends the room right away when that roll number is on a list already posted", async () => {
    await t.db.insert(notices).values({
      noticeKey: "901-x",
      noticeId: "901",
      year: "2026-2027",
      rawDateTime: "x",
      noticeAt: new Date(Date.now() - 3_600_000),
      company: "AMAZON",
      content: "PFA the test room allocation for the Assessment of AMAZON.",
      hasAttachments: true,
      firstContributorId: "c",
    });
    await storeRoomList(t.db, { userId: "c", noticeKey: "901-x", fileSha256: "f", rows: [{ roll: "21CS30018", room: "NR 221" }], now: new Date() });
    // Room alerts go to students with app alerts on.
    await t.db.insert(pushSubscriptions).values({ userId: "u1", endpoint: "https://fcm.googleapis.com/u1", p256dh: "p", auth: "a", kind: "web" });
    await put({ roll: "21CS30018" });
    await Promise.all(afterTasks);
    expect((await t.db.select().from(deadlineAlertsSent)).map((r) => r.jobKey)).toEqual(["room:901-x:u1:NR 221"]);
  });
});
