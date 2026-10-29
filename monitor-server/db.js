// =============================================================================
// db.js — SQLite persistence for notices, jobs, and alert tracking
// =============================================================================
const Database = require("better-sqlite3");
const config = require("./config");
const logger = require("./logger");
const fs = require("fs");
const path = require("path");

class NoticeDB {
  constructor() {
    const dir = path.dirname(config.paths.dbFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    this.db = new Database(config.paths.dbFile);
    this.db.pragma("journal_mode = WAL");
    this._migrate();
  }

  // Convert "DD-MM-YYYY HH:MM" to ISO "YYYY-MM-DD HH:MM:SS" for proper sorting
  _parseNoticeDate(dateTimeStr) {
    if (!dateTimeStr) return null;
    // Format: "27-07-2025 13:48" -> "2025-07-27 13:48:00"
    const match = dateTimeStr.match(
      /(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})/,
    );
    if (!match) return null;
    const [, day, month, year, hour, minute] = match;
    return `${year}-${month}-${day} ${hour}:${minute}:00`;
  }

  _migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notices (
        unique_key   TEXT PRIMARY KEY,
        id           TEXT,
        type         TEXT,
        category     TEXT,
        company      TEXT,
        content      TEXT,
        notice_by    TEXT,
        date_time    TEXT,
        notice_date  DATETIME,
        year         TEXT,
        has_attachments INTEGER DEFAULT 0,
        first_seen   DATETIME DEFAULT (datetime('now')),
        alerted      INTEGER DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_notices_date ON notices(notice_date DESC);

      CREATE TABLE IF NOT EXISTS jobs (
        id              TEXT PRIMARY KEY,
        company         TEXT,
        profile         TEXT,
        type            TEXT,
        deadline        DATETIME,
        raw_deadline    TEXT,
        details_json    TEXT,
        first_seen      DATETIME DEFAULT (datetime('now')),
        alerted         INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS job_listings (
        job_key            TEXT PRIMARY KEY,
        year               TEXT,
        com_id             TEXT,
        jnf_id             TEXT,
        company            TEXT,
        profile            TEXT,
        ctc                REAL,
        currency           TEXT,
        has_company_details INTEGER DEFAULT 0,
        has_ppt            INTEGER DEFAULT 0,
        has_jd             INTEGER DEFAULT 0,
        application_status TEXT,
        resume_start       DATETIME,
        resume_end         DATETIME,
        interview_date     TEXT,
        contract           TEXT,
        form_type          TEXT,
        description        TEXT,
        fields_json        TEXT,
        details_fetched_at DATETIME,
        first_seen         DATETIME DEFAULT (datetime('now')),
        updated_at         DATETIME DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_job_listings_end ON job_listings(resume_end DESC);

      CREATE TABLE IF NOT EXISTS deadline_alerts (
        job_id          TEXT,
        hours_before    INTEGER,
        sent_at         DATETIME DEFAULT (datetime('now')),
        PRIMARY KEY (job_id, hours_before)
      );

      CREATE TABLE IF NOT EXISTS auth_state (
        key   TEXT PRIMARY KEY,
        value TEXT
      );
    `);
    logger.info("Database initialized");
  }

  // ---- Notices ----

  upsertNotice(notice) {
    const noticeDate = this._parseNoticeDate(notice.dateTime);
    const stmt = this.db.prepare(`
      INSERT INTO notices (unique_key, id, type, category, company, content, notice_by, date_time, notice_date, year, has_attachments)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(unique_key) DO UPDATE SET
        content       = excluded.content,
        has_attachments = excluded.has_attachments,
        notice_date   = excluded.notice_date
    `);
    stmt.run(
      notice.uniqueKey,
      notice.id,
      notice.type,
      notice.category,
      notice.company || notice.title,
      notice.content,
      notice.noticeBy || "",
      notice.dateTime,
      noticeDate,
      notice.year || "",
      notice.hasAttachments ? 1 : 0,
    );
  }

  isNoticeNew(uniqueKey) {
    const row = this.db
      .prepare("SELECT unique_key FROM notices WHERE unique_key = ?")
      .get(uniqueKey);
    return !row;
  }

  getNoticeCount() {
    const row = this.db.prepare("SELECT COUNT(*) as count FROM notices").get();
    return row ? row.count : 0;
  }

  markNoticeAlerted(uniqueKey) {
    this.db
      .prepare("UPDATE notices SET alerted = 1 WHERE unique_key = ?")
      .run(uniqueKey);
  }

  getRecentNotices(limit = 50) {
    return this.db
      .prepare(
        "SELECT * FROM notices ORDER BY notice_date DESC, first_seen DESC LIMIT ?",
      )
      .all(limit);
  }

  // Advanced query for notice board dashboard
  getNoticesPaginated({
    page = 1,
    limit = 50,
    type = null,
    category = null,
    search = null,
    sortBy = "notice_date",
    sortOrder = "DESC",
  } = {}) {
    const validSortColumns = [
      "notice_date",
      "first_seen",
      "date_time",
      "company",
      "type",
      "category",
    ];
    const validOrders = ["ASC", "DESC"];
    const sortCol = validSortColumns.includes(sortBy) ? sortBy : "notice_date";
    const order = validOrders.includes(sortOrder.toUpperCase())
      ? sortOrder.toUpperCase()
      : "DESC";

    let conditions = [];
    let params = [];

    if (type) {
      conditions.push("type = ?");
      params.push(type);
    }
    if (category) {
      conditions.push("category = ?");
      params.push(category);
    }
    if (search) {
      conditions.push("(company LIKE ? OR content LIKE ? OR category LIKE ?)");
      const searchPattern = `%${search}%`;
      params.push(searchPattern, searchPattern, searchPattern);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const offset = (page - 1) * limit;

    // Get total count
    const countRow = this.db
      .prepare(`SELECT COUNT(*) as count FROM notices ${whereClause}`)
      .get(...params);
    const total = countRow ? countRow.count : 0;

    // Get paginated results
    const notices = this.db
      .prepare(
        `SELECT * FROM notices ${whereClause} ORDER BY ${sortCol} ${order} LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);

    return {
      notices,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Get distinct types and categories for filters
  getFilterOptions() {
    const types = this.db
      .prepare(
        "SELECT DISTINCT type FROM notices WHERE type IS NOT NULL AND type != '' ORDER BY type",
      )
      .all()
      .map((r) => r.type);

    const categories = this.db
      .prepare(
        "SELECT DISTINCT category FROM notices WHERE category IS NOT NULL AND category != '' ORDER BY category",
      )
      .all()
      .map((r) => r.category);

    return { types, categories };
  }

  // Get stats summary
  getStats() {
    const total = this.getNoticeCount();
    const byType = this.db
      .prepare(
        "SELECT type, COUNT(*) as count FROM notices GROUP BY type ORDER BY count DESC",
      )
      .all();
    const byCategory = this.db
      .prepare(
        "SELECT category, COUNT(*) as count FROM notices GROUP BY category ORDER BY count DESC LIMIT 10",
      )
      .all();
    const recentCount =
      this.db
        .prepare(
          "SELECT COUNT(*) as count FROM notices WHERE first_seen > datetime('now', '-24 hours')",
        )
        .get()?.count || 0;

    return { total, byType, byCategory, recentCount };
  }

  // ---- Jobs ----

  upsertJob(job) {
    const stmt = this.db.prepare(`
      INSERT INTO jobs (id, company, profile, type, deadline, raw_deadline, details_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        deadline     = excluded.deadline,
        raw_deadline = excluded.raw_deadline,
        details_json = excluded.details_json
    `);
    stmt.run(
      job.id,
      job.company || "",
      job.profile || "",
      job.type || "",
      job.deadline || null,
      job.rawDeadline || "",
      JSON.stringify(job.details || {}),
    );
  }

  getJobsWithUpcomingDeadlines(hoursAhead = 48) {
    return this.db
      .prepare(
        `SELECT * FROM jobs
         WHERE deadline IS NOT NULL
           AND datetime(deadline) > datetime('now')
           AND datetime(deadline) <= datetime('now', '+' || ? || ' hours')
         ORDER BY deadline ASC`,
      )
      .all(hoursAhead);
  }

  hasDeadlineAlertBeenSent(jobId, hoursBefore) {
    const row = this.db
      .prepare(
        "SELECT 1 FROM deadline_alerts WHERE job_id = ? AND hours_before = ?",
      )
      .get(jobId, hoursBefore);
    return !!row;
  }

  recordDeadlineAlert(jobId, hoursBefore) {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO deadline_alerts (job_id, hours_before) VALUES (?, ?)",
      )
      .run(jobId, hoursBefore);
  }

  // ---- Job listings (scraped from the TPStudent job grid) ----

  upsertJobListing(job) {
    this.db
      .prepare(
        `INSERT INTO job_listings
           (job_key, year, com_id, jnf_id, company, profile, ctc, currency,
            has_company_details, has_ppt, has_jd, application_status,
            resume_start, resume_end, interview_date, contract)
         VALUES (@jobKey, @year, @comId, @jnfId, @company, @profile, @ctc, @currency,
                 @hasCompanyDetails, @hasPPT, @hasJD, @applicationStatus,
                 @resumeStart, @resumeEnd, @interviewDate, @contract)
         ON CONFLICT(job_key) DO UPDATE SET
           company            = excluded.company,
           profile            = excluded.profile,
           ctc                = excluded.ctc,
           currency           = excluded.currency,
           has_company_details = excluded.has_company_details,
           has_ppt            = excluded.has_ppt,
           has_jd             = excluded.has_jd,
           application_status = excluded.application_status,
           resume_start       = excluded.resume_start,
           resume_end         = excluded.resume_end,
           interview_date     = excluded.interview_date,
           contract           = excluded.contract,
           updated_at         = datetime('now')`,
      )
      .run({
        ...job,
        hasCompanyDetails: job.hasCompanyDetails ? 1 : 0,
        hasPPT: job.hasPPT ? 1 : 0,
        hasJD: job.hasJD ? 1 : 0,
      });
  }

  upsertJobListings(jobs) {
    const insertAll = this.db.transaction((rows) => {
      for (const job of rows) this.upsertJobListing(job);
    });
    insertAll(jobs);
  }

  setJobListingDetails(jobKey, detail) {
    this.db
      .prepare(
        `UPDATE job_listings
         SET form_type = ?, description = ?, fields_json = ?,
             details_fetched_at = datetime('now')
         WHERE job_key = ?`,
      )
      .run(
        detail.formType || "",
        detail.description || "",
        JSON.stringify(detail.fields || {}),
        jobKey,
      );
  }

  getJobListingsMissingDetails() {
    return this.db
      .prepare(
        `SELECT job_key AS jobKey, year, com_id AS comId, jnf_id AS jnfId
         FROM job_listings WHERE details_fetched_at IS NULL
         ORDER BY resume_end DESC`,
      )
      .all();
  }

  getJobListings() {
    return this.db
      .prepare(
        `SELECT job_key AS jobKey, year, com_id AS comId, jnf_id AS jnfId,
                company, profile, ctc, currency,
                has_company_details AS hasCompanyDetails, has_ppt AS hasPPT,
                has_jd AS hasJD, application_status AS applicationStatus,
                resume_start AS resumeStart, resume_end AS resumeEnd,
                interview_date AS interviewDate, contract,
                form_type AS formType, description, fields_json AS fieldsJson,
                details_fetched_at AS detailsFetchedAt,
                first_seen AS firstSeen, updated_at AS updatedAt
         FROM job_listings
         ORDER BY resume_end DESC, company ASC`,
      )
      .all()
      .map(({ fieldsJson, ...row }) => ({
        ...row,
        fields: fieldsJson ? JSON.parse(fieldsJson) : {},
      }));
  }

  // ---- Auth State ----

  setAuthState(key, value) {
    this.db
      .prepare("INSERT OR REPLACE INTO auth_state (key, value) VALUES (?, ?)")
      .run(key, JSON.stringify(value));
  }

  getAuthState(key) {
    const row = this.db
      .prepare("SELECT value FROM auth_state WHERE key = ?")
      .get(key);
    return row ? JSON.parse(row.value) : null;
  }

  close() {
    this.db.close();
  }
}

module.exports = new NoticeDB();
