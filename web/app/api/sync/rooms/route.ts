import { createHash } from "node:crypto";
import { after } from "next/server";
import { refreshShared, SHARED } from "@/lib/cache/shared";
import { getDb } from "@/lib/db/client";
import { uploads } from "@/lib/db/schema";
import { isInterviewShortlistNotice, isIntradayNotice } from "@/lib/rooms/notice";
import { parseIntradayPdf, parseRoomPdf, parseShortlistPdf } from "@/lib/rooms/parse";
import { deliverRoomAlerts, findRoomNotice, hasSentRoomList, storeIntradaySchedule, storeRoomList, storeShortlistEntries } from "@/lib/rooms/store";
import { requireApiKeyUser } from "@/lib/session";
import { consumeRateLimit } from "@/lib/sync/ratelimit";
import { readCapped } from "@/lib/sync/upload";

export const maxDuration = 60;

const UPLOADS_PER_HOUR = 20; // a cycle sends at most 3
const MAX_PDF_BYTES = 4 * 1024 * 1024; // under Vercel's 4.5 MB request limit; the extension caps at the same

/**
 * Body: the PDF attached to a room-allocation notice, as ERP served it (AdmFilePDF.htm?type=NOTICE).
 * Headers: X-Year, X-Notice-Id. The rows are kept, the file isn't; a new list in use pushes students their rooms.
 */
export async function POST(req: Request) {
  const user = await requireApiKeyUser(req);
  if (user instanceof Response) return user;

  const db = getDb();
  const now = new Date();
  if (!(await consumeRateLimit(db, `rooms:${user.id}`, UPLOADS_PER_HOUR, 3600, now))) {
    return Response.json({ accepted: false, reason: "rate_limited" }, { status: 429 });
  }

  const year = req.headers.get("x-year") ?? "";
  const id = req.headers.get("x-notice-id") ?? "";
  if (!/^\d{4}-\d{4}$/.test(year) || !/^\d{1,10}$/.test(id)) {
    return Response.json({ accepted: false, reason: "bad_request" }, { status: 400 });
  }
  const notice = await findRoomNotice(db, year, id, now);
  if (!notice) return Response.json({ accepted: false, reason: "not_room_notice" }, { status: 404 });
  // One upload per student per notice, decided before any PDF is read.
  if (await hasSentRoomList(db, notice.noticeKey, user.id)) return Response.json({ accepted: true, status: "already_sent" });

  const bytes = req.body ? await readCapped(req.body, MAX_PDF_BYTES) : null;
  if (!bytes) return Response.json({ accepted: false, reason: "too_large" }, { status: 413 });
  const fileSha256 = createHash("sha256").update(bytes).digest("hex");
  const record = (result: "accepted" | "rejected", reason: string | null, rows = 0) =>
    db.insert(uploads).values({ userId: user.id, kind: "roomList", sha256: fileSha256, bytes: bytes.byteLength, result, reason, counts: { new: rows, updated: 0 } });

  if (isIntradayNotice(notice.content, notice.company)) {
    const parsed = await parseIntradayPdf(bytes);
    if ("error" in parsed) {
      await record("rejected", parsed.error);
      return Response.json({ accepted: false, reason: parsed.error }, { status: 422 });
    }
    const stored = await storeIntradaySchedule(db, { userId: user.id, noticeKey: notice.noticeKey, fileSha256, entries: parsed.entries, now });
    await record("accepted", stored.status === "new" ? null : stored.status, parsed.entries.length);
    if (stored.leaderChanged) {
      await refreshShared(SHARED.rooms);
      after(() => deliverRoomAlerts(db, notice.noticeKey, now));
    }
    return Response.json({ accepted: true, status: stored.status, rows: parsed.entries.length });
  }

  if (isInterviewShortlistNotice(notice.content, notice.company)) {
    const parsed = await parseShortlistPdf(bytes, { fallbackCompany: notice.company });
    if ("error" in parsed) {
      await record("rejected", parsed.error);
      return Response.json({ accepted: false, reason: parsed.error }, { status: 422 });
    }
    const stored = await storeShortlistEntries(db, { userId: user.id, noticeKey: notice.noticeKey, fileSha256, entries: parsed.entries, now });
    await record("accepted", stored.status === "new" ? null : stored.status, parsed.entries.length);
    if (stored.leaderChanged) {
      await refreshShared(SHARED.rooms);
      after(() => deliverRoomAlerts(db, notice.noticeKey, now));
    }
    return Response.json({ accepted: true, status: stored.status, rows: parsed.entries.length });
  }

  const parsed = await parseRoomPdf(bytes);
  if ("error" in parsed) {
    await record("rejected", parsed.error);
    return Response.json({ accepted: false, reason: parsed.error }, { status: 422 });
  }
  const stored = await storeRoomList(db, { userId: user.id, noticeKey: notice.noticeKey, fileSha256, rows: parsed.rows, now });
  await record("accepted", stored.status === "new" ? null : stored.status, parsed.rows.length);
  if (stored.leaderChanged) {
    await refreshShared(SHARED.rooms);
    after(() => deliverRoomAlerts(db, notice.noticeKey, now));
  }
  return Response.json({ accepted: true, status: stored.status, rows: parsed.rows.length });
}
