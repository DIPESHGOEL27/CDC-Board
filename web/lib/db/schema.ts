// Shared tables hold only data that is identical for every student (spec §7).
// Never add: ERP cookies, passwords, application status, raw upload bodies. Roll numbers only where a student typed
// their own (studentRolls) or CDC published them to everyone (testRooms, read from a notice's room list).
import {
  bigint,
  bigserial,
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { DEFAULT_PUSH_PREFS, type PushPrefs } from "@/lib/push-prefs";

export { DEFAULT_PUSH_PREFS, type PushPrefs };

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdNow = (name: string) => tstz(name).notNull().defaultNow();

export const notices = pgTable(
  "notices",
  {
    noticeKey: text("notice_key").primaryKey(),
    noticeId: text("notice_id").notNull(),
    year: text("year").notNull().default(""),
    type: text("type").notNull().default(""),
    category: text("category").notNull().default(""),
    company: text("company").notNull().default(""),
    content: text("content").notNull().default(""),
    rawDateTime: text("raw_date_time").notNull(),
    noticeAt: tstz("notice_at"),
    hasAttachments: boolean("has_attachments").notNull().default(false),
    /** The notice with its line breaks, from ERP's own notice page; '' until a contributor syncs it. */
    body: text("body").notNull().default(""),
    /** A second contributor's page parsed to the same body. Links in the body are shown only then. */
    bodyVerified: boolean("body_verified").notNull().default(false),
    bodyContributorId: text("body_contributor_id"),
    /** Last time any contributor's page for this notice was checked, matched or not (sorts retries last). */
    bodyCheckedAt: tstz("body_checked_at"),
    firstSeenAt: createdNow("first_seen_at"),
    lastSeenAt: createdNow("last_seen_at"),
    firstContributorId: text("first_contributor_id").notNull(),
    uploadId: bigint("upload_id", { mode: "number" }),
    verified: boolean("verified").notNull().default(false),
  },
  (t) => [index("notices_notice_at_idx").on(t.noticeAt.desc())],
);

export const jobs = pgTable(
  "jobs",
  {
    jobKey: text("job_key").primaryKey(),
    year: text("year").notNull(),
    comId: text("com_id").notNull(),
    jnfId: text("jnf_id").notNull(),
    company: text("company").notNull(),
    profile: text("profile").notNull().default(""),
    ctc: doublePrecision("ctc"),
    currency: text("currency").notNull().default(""),
    hasCompanyDetails: boolean("has_company_details").notNull().default(false),
    hasPPT: boolean("has_ppt").notNull().default(false),
    hasJD: boolean("has_jd").notNull().default(false),
    resumeStart: tstz("resume_start"),
    resumeEnd: tstz("resume_end"),
    interviewDate: text("interview_date").notNull().default(""),
    contract: text("contract").notNull().default(""),
    firstSeenAt: createdNow("first_seen_at"),
    lastSeenAt: createdNow("last_seen_at"),
    firstContributorId: text("first_contributor_id").notNull(),
    uploadId: bigint("upload_id", { mode: "number" }),
    sightings: integer("sightings").notNull().default(0),
    verified: boolean("verified").notNull().default(false),
  },
  (t) => [index("jobs_resume_end_idx").on(t.resumeEnd.desc())],
);

export const jobDetails = pgTable("job_details", {
  jobKey: text("job_key")
    .primaryKey()
    .references(() => jobs.jobKey, { onDelete: "cascade" }),
  formType: text("form_type").notNull().default(""),
  designation: text("designation").notNull().default(""),
  description: text("description").notNull().default(""),
  fields: jsonb("fields").$type<Record<string, string>>().notNull().default({}),
  fetchedAt: createdNow("fetched_at"),
  contributorId: text("contributor_id").notNull(),
  contentHash: text("content_hash").notNull(),
  uploadId: bigint("upload_id", { mode: "number" }),
});

/** ERP's listing page per job (TPJNFView.jsp): CGPA cut-off, bond, full JD and allowed departments. */
export const jobListingPages = pgTable("job_listing_pages", {
  jobKey: text("job_key")
    .primaryKey()
    .references(() => jobs.jobKey, { onDelete: "cascade" }),
  cgpaCutoff: text("cgpa_cutoff").notNull().default(""),
  bond: text("bond").notNull().default(""),
  additionalCriteria: text("additional_criteria").notNull().default(""),
  description: text("description").notNull().default(""),
  departments: jsonb("departments").$type<{ name: string; programs: string[] }[]>().notNull().default([]),
  /** Hash of the parsed content; a second contributor's identical parse sets `verified`. */
  fingerprint: text("fingerprint").notNull(),
  verified: boolean("verified").notNull().default(false),
  fetchedAt: createdNow("fetched_at"),
  contributorId: text("contributor_id").notNull(),
  contentHash: text("content_hash").notNull(),
  uploadId: bigint("upload_id", { mode: "number" }),
});

/** Which students' extensions have seen a job (= their eligibility). User-approved exception. */
export const jobSightings = pgTable(
  "job_sightings",
  {
    jobKey: text("job_key")
      .notNull()
      .references(() => jobs.jobKey, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    firstSeenAt: createdNow("first_seen_at"),
  },
  (t) => [primaryKey({ columns: [t.jobKey, t.userId] }), index("job_sightings_user_idx").on(t.userId)],
);

export const jobStars = pgTable(
  "job_stars",
  {
    userId: text("user_id").notNull(),
    jobKey: text("job_key")
      .notNull()
      .references(() => jobs.jobKey, { onDelete: "cascade" }),
    createdAt: createdNow("created_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobKey] })],
);

export type JobMark = "applied" | "not_interested";

/**
 * A student's own note on a job, set by hand on the website: applied, or not interested. Private (never shown to
 * other students); used to skip that student's reminders. ERP's own application status is in erpApplications.
 */
export const jobMarks = pgTable(
  "job_marks",
  {
    userId: text("user_id").notNull(),
    jobKey: text("job_key")
      .notNull()
      .references(() => jobs.jobKey, { onDelete: "cascade" }),
    mark: text("mark").$type<JobMark>().notNull(),
    markedAt: createdNow("marked_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobKey] })],
);

/**
 * The jobs ERP shows a student as applied to, sent by their extension (a setting they can turn off) and replaced
 * wholesale on each send. Private to that student: it marks the jobs applied for them and skips their reminders.
 */
export const erpApplications = pgTable(
  "erp_applications",
  {
    userId: text("user_id").notNull(),
    jobKey: text("job_key")
      .notNull()
      .references(() => jobs.jobKey, { onDelete: "cascade" }),
    syncedAt: createdNow("synced_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobKey] })],
);

/**
 * To-dos from notices (a form or portal to fill by a deadline) a student ticked off. The to-dos themselves are read
 * from notices on the fly; the key is "company|link" (lib/actions/extract.ts). Private to the student.
 */
export const actionDone = pgTable(
  "action_done",
  {
    userId: text("user_id").notNull(),
    actionKey: text("action_key").notNull(),
    doneAt: createdNow("done_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.actionKey] })],
);

/**
 * Whether a student got their link for a test (asked on the test's day), so others can see how many have: "5 got
 * theirs, have you?". Keyed by test (company and start, lib/tests/links.ts); only counts are ever shown to others.
 */
export const testLinkReports = pgTable(
  "test_link_reports",
  {
    testKey: text("test_key").notNull(),
    userId: text("user_id").notNull(),
    received: boolean("received").notNull(),
    reportedAt: createdNow("reported_at"),
  },
  (t) => [primaryKey({ columns: [t.testKey, t.userId] }), index("test_link_reports_reported_idx").on(t.reportedAt)],
);

/**
 * The role a student put first on a company's preference form (CDC asks those who applied to several of its roles to
 * pick one). One per company, keyed by the company's name key (lib/jobs/preferences.ts). Private to the student.
 */
export const jobPreferences = pgTable(
  "job_preferences",
  {
    userId: text("user_id").notNull(),
    companyKey: text("company_key").notNull(),
    jobKey: text("job_key")
      .notNull()
      .references(() => jobs.jobKey, { onDelete: "cascade" }),
    setAt: createdNow("set_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.companyKey] })],
);

/** The roll number a student typed on the Alerts page, so their test room can be pushed to them. Removable there. */
export const studentRolls = pgTable(
  "student_rolls",
  {
    userId: text("user_id").primaryKey(),
    rollNo: text("roll_no").notNull(),
    updatedAt: createdNow("updated_at"),
  },
  (t) => [index("student_rolls_roll_no_idx").on(t.rollNo)],
);

/**
 * A room list read from a room-allocation notice's PDF. One row per distinct content (fingerprint: hash of the
 * sorted rows), with the students whose extensions uploaded it; the one most of them saw is used. Kept 2 days.
 */
export const roomLists = pgTable(
  "room_lists",
  {
    noticeKey: text("notice_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    fileSha256: text("file_sha256").notNull(),
    rowCount: integer("row_count").notNull().default(0),
    contributorIds: text("contributor_ids").array().notNull().default([]),
    firstSeenAt: createdNow("first_seen_at"),
    updatedAt: createdNow("updated_at"),
  },
  (t) => [primaryKey({ columns: [t.noticeKey, t.fingerprint] }), index("room_lists_first_seen_idx").on(t.firstSeenAt)],
);

/** The rows of a room list: roll number → room, as CDC published them to every student. */
export const testRooms = pgTable(
  "test_rooms",
  {
    noticeKey: text("notice_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    rollNo: text("roll_no").notNull(),
    room: text("room").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.noticeKey, t.fingerprint, t.rollNo] }),
    foreignKey({ columns: [t.noticeKey, t.fingerprint], foreignColumns: [roomLists.noticeKey, roomLists.fingerprint] }).onDelete(
      "cascade",
    ),
    index("test_rooms_roll_no_idx").on(t.rollNo),
  ],
);

/** Multi-company or persistent interview shortlists: which company and role each roll number is shortlisted for. */
export const shortlistEntries = pgTable(
  "shortlist_entries",
  {
    noticeKey: text("notice_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    company: text("company").notNull(),
    role: text("role").notNull().default(""),
    rollNo: text("roll_no").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.noticeKey, t.fingerprint, t.company, t.role, t.rollNo] }),
    foreignKey({ columns: [t.noticeKey, t.fingerprint], foreignColumns: [roomLists.noticeKey, roomLists.fingerprint] }).onDelete(
      "cascade",
    ),
    index("shortlist_entries_roll_no_idx").on(t.rollNo),
  ],
);

/** Day-wise intraday interview venue schedules: Mode, Company, Profile, Reporting Room, Allotted Rooms. */
export const intradaySchedules = pgTable(
  "intraday_schedules",
  {
    noticeKey: text("notice_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    seq: integer("seq").notNull(),
    mode: text("mode").notNull().default(""),
    company: text("company").notNull(),
    profile: text("profile").notNull().default(""),
    reportingRoom: text("reporting_room").notNull().default(""),
    allottedRooms: text("allotted_rooms").notNull().default(""),
  },
  (t) => [
    primaryKey({ columns: [t.noticeKey, t.fingerprint, t.seq] }),
    foreignKey({ columns: [t.noticeKey, t.fingerprint], foreignColumns: [roomLists.noticeKey, roomLists.fingerprint] }).onDelete(
      "cascade",
    ),
  ],
);

/**
 * Schedule sessions an admin took off the board: CDC cancelled them without a notice saying so, or a notice was read
 * wrongly. Keyed by kind, company, profile and day (lib/schedule/removals.ts), so a later notice listing the same
 * session again keeps it removed until an admin restores it.
 */
export const scheduleRemovals = pgTable("schedule_removals", {
  sessionKey: text("session_key").primaryKey(),
  /** What it was, for the admin's list: "TEST CARS 24 · Sat 7 Nov, 11:30 am". */
  label: text("label").notNull().default(""),
  removedBy: text("removed_by").notNull(),
  removedAt: createdNow("removed_at"),
});

/** Global notices lease (one row, kind = 'notices'). */
export const syncState = pgTable("sync_state", {
  kind: text("kind").primaryKey(),
  lastSuccessAt: tstz("last_success_at"),
  contentHash: text("content_hash"),
  leaseId: text("lease_id"),
  leaseHolder: text("lease_holder"),
  leaseExpiresAt: tstz("lease_expires_at"),
});

export const contributorState = pgTable("contributor_state", {
  userId: text("user_id").primaryKey(),
  lastCheckinAt: tstz("last_checkin_at"),
  /** When this contributor was told to check in next (with an ERP session); online until then plus a grace. */
  nextCheckinAt: tstz("next_checkin_at"),
  jobsLastHash: text("jobs_last_hash"),
  jobsLastUploadAt: tstz("jobs_last_upload_at"),
});

/** Provenance/audit. Never stores the uploaded body. */
export const uploads = pgTable(
  "uploads",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    sha256: text("sha256").notNull(),
    bytes: integer("bytes").notNull().default(0),
    receivedAt: createdNow("received_at"),
    result: text("result").notNull(),
    reason: text("reason"),
    counts: jsonb("counts").$type<{ new: number; updated: number }>().notNull().default({ new: 0, updated: 0 }),
  },
  (t) => [index("uploads_received_at_idx").on(t.receivedAt.desc())],
);

export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    type: text("type").notNull(),
    refKey: text("ref_key").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    verified: boolean("verified").notNull().default(false),
    createdAt: createdNow("created_at"),
  },
  (t) => [index("events_created_at_idx").on(t.createdAt.desc())],
);

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull(),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  kind: text("kind").$type<"web" | "extension">().notNull(),
  prefs: jsonb("prefs").$type<PushPrefs>().notNull().default(DEFAULT_PUSH_PREFS),
  createdAt: createdNow("created_at"),
  lastSuccessAt: tstz("last_success_at"),
  failureCount: integer("failure_count").notNull().default(0),
  // Per-recipient circuit breaker: pushes sent in the current rolling hour window.
  hourWindowStart: tstz("hour_window_start"),
  hourCount: integer("hour_count").notNull().default(0),
});

export const deadlineAlertsSent = pgTable(
  "deadline_alerts_sent",
  {
    jobKey: text("job_key").notNull(),
    thresholdHours: integer("threshold_hours").notNull(),
    sentAt: createdNow("sent_at"),
  },
  (t) => [primaryKey({ columns: [t.jobKey, t.thresholdHours] })],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: tstz("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

/** Users removed by an admin: their keys are revoked and they can't sign in or upload again. */
export const bannedUsers = pgTable("banned_users", {
  userId: text("user_id").primaryKey(),
  bannedAt: createdNow("banned_at"),
  reason: text("reason").notNull().default(""),
});

export * from "./auth-schema";
