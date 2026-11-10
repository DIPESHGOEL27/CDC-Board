-- The board is for placements only. Two kinds of internship data got in, and uploads like them are now refused
-- (lib/sync/ingest.ts). This removes what they brought.
--
-- 1. Jobs. 9 Nov 2026, 20:55 IST: one student's ERP job page listed 129 internship JNFs (no role, monthly stipends,
--    July to October windows), and the board took them for placement jobs, nearly doubling the job count
--    (ingestJobs: not_placement_grid). Only that upload's rows with no role go; their sightings, marks and stars go
--    with them (foreign keys cascade), and so do the "new job" log entries they raised.
DELETE FROM "events"
WHERE "type" LIKE 'job.%'
  AND "ref_key" IN (SELECT "job_key" FROM "jobs" WHERE "upload_id" = 964 AND "profile" = '');
--> statement-breakpoint
DELETE FROM "jobs" WHERE "upload_id" = 964 AND "profile" = '';
--> statement-breakpoint
-- 2. Notices. ERP's notice board lists internship notices (type INTERNSHIP) beside placement ones, and every one was
--    stored, alerted and read for schedules (ingestNotices now keeps type PLACEMENT only). Their room lists and
--    "new notice" log entries go too.
DELETE FROM "events"
WHERE "type" = 'notice.new'
  AND "ref_key" IN (SELECT "notice_key" FROM "notices" WHERE upper(trim("type")) <> 'PLACEMENT');
--> statement-breakpoint
DELETE FROM "room_lists"
WHERE "notice_key" IN (SELECT "notice_key" FROM "notices" WHERE upper(trim("type")) <> 'PLACEMENT');
--> statement-breakpoint
DELETE FROM "notices" WHERE upper(trim("type")) <> 'PLACEMENT';
