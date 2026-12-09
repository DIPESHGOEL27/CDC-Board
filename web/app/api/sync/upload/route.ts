import { after } from "next/server";
import { deliverEvents } from "@/lib/alerts/deliver";
import { refreshShared, SHARED } from "@/lib/cache/shared";
import { getDb } from "@/lib/db/client";
import { deliverRoomAlerts, roomNoticesWanted, syncInlineShortlists } from "@/lib/rooms/store";
import { requireApiKeyUser } from "@/lib/session";
import {
  ingestJobDetail,
  ingestJobListing,
  ingestJobs,
  ingestNoticeBodies,
  ingestNotices,
  type IngestResult,
} from "@/lib/sync/ingest";
import { completeLease, ownsLease } from "@/lib/sync/lease";
import { consumeRateLimit } from "@/lib/sync/ratelimit";
import { readUploadBody } from "@/lib/sync/upload";

const UPLOADS_PER_HOUR = 120; // a cycle can send notices, jobs, 5 detail and 5 listing pages, 1 notice-page batch
const KINDS = new Set(["notices", "jobs", "jobDetail", "jobListing", "noticeBodies"]);

/**
 * Body: gzip bytes of the raw ERP response (noticeBodies: JSON {pages: [{year, id, html}]} of ERP notice pages).
 * Headers: X-Kind, X-Sha256 (of the decompressed text), X-Lease-Id (notices), X-Job-Key (jobDetail, jobListing).
 */
export async function POST(req: Request) {
  const user = await requireApiKeyUser(req);
  if (user instanceof Response) return user;

  const db = getDb();
  const now = new Date();
  if (!(await consumeRateLimit(db, `upload:${user.id}`, UPLOADS_PER_HOUR, 3600, now))) {
    return Response.json({ accepted: false, reason: "rate_limited" }, { status: 429 });
  }

  const kind = req.headers.get("x-kind") ?? "";
  const sha256 = req.headers.get("x-sha256") ?? "";
  if (!KINDS.has(kind) || !/^[0-9a-f]{64}$/i.test(sha256)) {
    return Response.json({ accepted: false, reason: "bad_request" }, { status: 400 });
  }

  const leaseId = req.headers.get("x-lease-id") ?? "";
  if (kind === "notices" && !(await ownsLease(db, leaseId, user.id, now))) {
    return Response.json({ accepted: false, reason: "lease" }, { status: 409 });
  }

  const body = await readUploadBody(req, sha256);
  if ("error" in body) {
    return Response.json({ accepted: false, reason: body.error }, { status: body.error === "too_large" ? 413 : 400 });
  }

  let result: IngestResult;
  if (kind === "notices") {
    result = await ingestNotices(db, { userId: user.id, xml: body.text, sha256, bytes: body.bytes, now });
    if (result.result === "accepted") await completeLease(db, leaseId, sha256.toLowerCase(), now);
  } else if (kind === "jobs") {
    result = await ingestJobs(db, { userId: user.id, xml: body.text, sha256: sha256.toLowerCase(), bytes: body.bytes, now });
  } else if (kind === "noticeBodies") {
    result = await ingestNoticeBodies(db, { userId: user.id, json: body.text, sha256, bytes: body.bytes, now });
  } else {
    const jobKey = req.headers.get("x-job-key") ?? "";
    const ingestPage = kind === "jobListing" ? ingestJobListing : ingestJobDetail;
    result = await ingestPage(db, { userId: user.id, jobKey, html: body.text, sha256, bytes: body.bytes, now });
  }

  if (result.events.length) after(() => deliverEvents(db, result.events, result.summaryOnly, now));
  const accepted = result.result === "accepted";
  // The board's shared jobs and notices are cached between page views: an upload that changed them clears that cache.
  // A notice page that only confirms one already synced (most of them: links become clickable) waits for the cache's
  // hourly refresh; each clear costs the next view a fresh read.
  const changed = kind === "noticeBodies" ? result.counts.new > 0 : result.counts.new + result.counts.updated > 0;
  if (accepted && changed) {
    await refreshShared(kind === "notices" || kind === "noticeBodies" ? SHARED.notices : SHARED.jobs);
  }
  if (accepted && changed && (kind === "notices" || kind === "noticeBodies")) {
    after(async () => {
      const inlineChanged = await syncInlineShortlists(db, { userId: user.id, now });
      for (const noticeKey of inlineChanged) await deliverRoomAlerts(db, noticeKey, now);
    });
  }
  // A room list just posted is fetched by this browser in the same cycle, not at the next check-in.
  const roomListsWanted = accepted && kind === "notices" && result.counts.new ? await roomNoticesWanted(db, user.id, now) : [];
  return Response.json(
    { accepted, reason: result.reason, counts: result.counts, roomListsWanted },
    { status: accepted ? 200 : 422 },
  );
}
