-- 9 Nov 2026, 20:55 IST: one student's ERP job page listed 129 internship JNFs (no role, monthly stipends, July to
-- October windows), and the board took them for placement jobs, nearly doubling the job count. Uploads like it are
-- now refused (ingestJobs: not_placement_grid). This removes the rows that upload brought in, and only those with no
-- role; their sightings, marks and stars go with them (foreign keys cascade).
DELETE FROM "jobs" WHERE "upload_id" = 964 AND "profile" = '';
