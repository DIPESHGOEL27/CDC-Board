import { eq } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/lib/db/client";
import { studentRolls } from "@/lib/db/schema";
import { normalizeRoll, ROLL_NO } from "@/lib/rooms/roll";
import { deliverRoomAlerts, roomNoticesFor } from "@/lib/rooms/store";
import { getSessionUser } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";

const CHANGES_PER_HOUR = 20;

async function signedIn() {
  const user = await getSessionUser();
  return user ?? Response.json({ error: "unauthorized" }, { status: 401 });
}

/** Body {roll}: the student's own roll number, for pushing them their test room from CDC's room lists. */
export async function PUT(req: Request) {
  const user = await signedIn();
  if (user instanceof Response) return user;
  const db = getDb();
  const now = new Date();
  if (!(await consumeRateLimit(db, `roll:${user.id}`, CHANGES_PER_HOUR, 3600, now))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const { roll } = (await req.json().catch(() => ({}))) as { roll?: unknown };
  const rollNo = typeof roll === "string" ? normalizeRoll(roll) : "";
  if (!ROLL_NO.test(rollNo)) return Response.json({ error: "bad_roll" }, { status: 400 });

  await db
    .insert(studentRolls)
    .values({ userId: user.id, rollNo, updatedAt: now })
    .onConflictDoUpdate({ target: studentRolls.userId, set: { rollNo, updatedAt: now } });
  // A room list already posted: their room comes now rather than never (sent records stop repeats).
  after(async () => {
    for (const noticeKey of await roomNoticesFor(db, rollNo, now)) await deliverRoomAlerts(db, noticeKey, now);
  });
  return Response.json({ roll: rollNo });
}

/** Turns room alerts off: forgets the roll number. */
export async function DELETE() {
  const user = await signedIn();
  if (user instanceof Response) return user;
  await getDb().delete(studentRolls).where(eq(studentRolls.userId, user.id));
  return Response.json({ roll: null });
}
