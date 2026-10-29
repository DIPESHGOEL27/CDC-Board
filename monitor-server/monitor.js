// =============================================================================
// monitor.js — Core monitoring loop: fetch notices, detect changes, check deadlines
// =============================================================================
const config = require("./config");
const logger = require("./logger");
const db = require("./db");
const AuthManager = require("./auth");
const Notifier = require("./notifier");

class CDCMonitor {
  constructor() {
    this.auth = new AuthManager();
    this.notifier = new Notifier();
    this.isRunning = false;
    this.lastCheck = null;
    this.lastError = null;
    this.stats = {
      checks: 0,
      newNotices: 0,
      deadlineAlerts: 0,
      errors: 0,
      relogins: 0,
    };
    // SSE event emitter — server.js attaches listeners via onEvent()
    this._eventListeners = [];
  }

  /** Register an SSE event listener (called by server.js) */
  onEvent(listener) {
    this._eventListeners.push(listener);
    return () => {
      this._eventListeners = this._eventListeners.filter((l) => l !== listener);
    };
  }

  /** Emit an SSE event to all connected dashboard clients */
  _emit(type, data) {
    const event = { type, data, timestamp: new Date().toISOString() };
    for (const listener of this._eventListeners) {
      try {
        listener(event);
      } catch {}
    }
  }

  // ---------------------------------------------------------------------------
  // Main check cycle
  // ---------------------------------------------------------------------------

  async runOnce() {
    this.stats.checks++;
    this.lastCheck = new Date();
    this._emit("check_start", { checkNumber: this.stats.checks });

    try {
      // 1. Verify session — auto re-login if expired
      if (!this.auth.hasCookies()) {
        logger.warn("No session cookies — attempting auto login...");
        this._emit("session", { status: "expired", action: "relogin" });

        if (config.monitor.autoRelogin) {
          const loggedIn = await this._attemptRelogin();
          if (!loggedIn) {
            this.lastError = "No session — auto re-login failed";
            await this.notifier.sendSessionExpiredAlert();
            this._emit("session", { status: "failed" });
            return { ok: false, reason: "no_session" };
          }
        } else {
          this.lastError = "No session cookies";
          await this.notifier.sendSessionExpiredAlert();
          this._emit("session", { status: "expired" });
          return { ok: false, reason: "no_session" };
        }
      }

      // 2. Fetch notices from API
      const notices = await this.fetchNotices();

      // 3. Detect new notices
      //    FIRST RUN GUARD: If the DB is empty, seed all notices without alerting.
      //    This prevents the "2495 new notices" email bomb on first startup.
      const isFirstRun = db.getNoticeCount() === 0;

      if (isFirstRun && notices.length > 0) {
        logger.info(
          `📦 First run: seeding ${notices.length} existing notices into DB (no alerts)`,
        );
        this._emit("first_run", { seeded: notices.length });
        for (const notice of notices) {
          db.upsertNotice(notice);
          db.markNoticeAlerted(notice.uniqueKey); // Mark as already alerted
        }
        this.lastError = null;
        return { ok: true, total: notices.length, new: 0, firstRun: true };
      }

      const newNotices = [];
      for (const notice of notices) {
        if (db.isNoticeNew(notice.uniqueKey)) {
          newNotices.push(notice);
        }
        db.upsertNotice(notice);
      }

      if (newNotices.length > 0) {
        logger.info(`🆕 ${newNotices.length} new notice(s) detected!`);
        this.stats.newNotices += newNotices.length;

        this._emit("new_notices", {
          count: newNotices.length,
          notices: newNotices.map((n) => ({
            company: n.company,
            type: n.type,
            category: n.category,
            dateTime: n.dateTime,
          })),
        });

        await this.notifier.sendNewNoticeAlert(newNotices);

        for (const n of newNotices) {
          db.markNoticeAlerted(n.uniqueKey);
        }
      } else {
        logger.info(`✓ No new notices (total: ${notices.length})`);
        this._emit("check_ok", { total: notices.length, new: 0 });
      }

      // 4. Parse deadlines from notice content and check proximity
      await this.checkDeadlines(notices);

      this.lastError = null;
      return { ok: true, total: notices.length, new: newNotices.length };
    } catch (err) {
      this.stats.errors++;
      this.lastError = err.message;
      logger.error("Monitor check failed:", err.message);

      // If we get a login-related error, try auto re-login
      const isSessionError =
        err.message.includes("302") ||
        err.message.includes("login") ||
        err.message.includes("redirect") ||
        err.message.includes("session") ||
        err.message.includes("Session expired");

      if (isSessionError && config.monitor.autoRelogin) {
        logger.info("🔄 Session error detected — attempting auto re-login...");
        this._emit("session", { status: "expired", action: "relogin" });

        const loggedIn = await this._attemptRelogin();
        if (loggedIn) {
          // Retry the check once after re-login
          logger.info("🔄 Re-login successful — retrying check...");
          this._emit("session", { status: "restored" });
          try {
            const retryResult = await this._retryFetchAfterRelogin();
            return retryResult;
          } catch (retryErr) {
            logger.error("Retry after re-login also failed:", retryErr.message);
          }
        } else {
          await this.notifier.sendSessionExpiredAlert();
          this._emit("session", { status: "failed" });
        }
      } else if (isSessionError) {
        await this.notifier.sendSessionExpiredAlert();
        this._emit("session", { status: "expired" });
      }

      this._emit("check_error", { error: err.message });
      return { ok: false, reason: err.message };
    }
  }

  // ---------------------------------------------------------------------------
  // Auto re-login logic
  // ---------------------------------------------------------------------------

  async _attemptRelogin() {
    if (this.auth.isLoginInProgress()) {
      logger.warn("Login already in progress — waiting...");
      // Wait up to 3 minutes for the in-progress login to finish
      for (let i = 0; i < 36; i++) {
        await new Promise((r) => setTimeout(r, 5000));
        if (!this.auth.isLoginInProgress()) {
          return this.auth.hasCookies();
        }
      }
      return false;
    }

    try {
      const success = await this.auth.login();
      if (success) {
        this.stats.relogins++;
        logger.info("🔑 Auto re-login successful");
        this._emit("relogin", { success: true, count: this.stats.relogins });
        return true;
      }
    } catch (err) {
      logger.error("Auto re-login failed:", err.message);
      this._emit("relogin", { success: false, error: err.message });
    }
    return false;
  }

  async _retryFetchAfterRelogin() {
    const notices = await this.fetchNotices();
    const newNotices = [];
    for (const notice of notices) {
      if (db.isNoticeNew(notice.uniqueKey)) {
        newNotices.push(notice);
      }
      db.upsertNotice(notice);
    }

    if (newNotices.length > 0) {
      this.stats.newNotices += newNotices.length;
      this._emit("new_notices", {
        count: newNotices.length,
        notices: newNotices.map((n) => ({
          company: n.company,
          type: n.type,
          category: n.category,
          dateTime: n.dateTime,
        })),
      });
      await this.notifier.sendNewNoticeAlert(newNotices);
      for (const n of newNotices) db.markNoticeAlerted(n.uniqueKey);
    }

    await this.checkDeadlines(notices);
    this.lastError = null;
    return { ok: true, total: notices.length, new: newNotices.length };
  }

  // ---------------------------------------------------------------------------
  // Fetch notices via the ERPMonitoring.htm API using saved cookies
  // ---------------------------------------------------------------------------

  async fetchNotices() {
    const timestamp = Date.now();
    const apiUrl = `${config.erp.noticeApiUrl}?action=fetchData&jqqueryid=54&_search=false&nd=${timestamp}&rows=500&page=1&sidx=&sord=asc&totalrows=500`;

    logger.info(`Fetching notices from API...`);

    const response = await this.auth.authenticatedFetch(apiUrl);

    if (!response.ok) {
      throw new Error(`API returned ${response.status} ${response.statusText}`);
    }

    const xmlText = await response.text();

    if (!xmlText || xmlText.length === 0) {
      throw new Error("Empty response from API");
    }

    // Check if response is a login redirect (HTML instead of XML)
    if (
      xmlText.includes("<form") &&
      xmlText.includes("login") &&
      !xmlText.includes("<row")
    ) {
      throw new Error("Session expired — received login page instead of data");
    }

    const notices = this.parseXMLNotices(xmlText);
    logger.info(`Parsed ${notices.length} notices from API response`);
    return notices;
  }

  // ---------------------------------------------------------------------------
  // XML Parser (same logic as background.js but for Node.js)
  // ---------------------------------------------------------------------------

  parseXMLNotices(xmlText) {
    const notices = [];

    const rowMatches = xmlText.match(/<row[^>]*>[\s\S]*?<\/row>/g);
    if (!rowMatches) return notices;

    for (let i = 0; i < rowMatches.length; i++) {
      try {
        const rowXml = rowMatches[i];
        const cellMatches = rowXml.match(/<cell[^>]*>([\s\S]*?)<\/cell>/g);

        if (!cellMatches || cellMatches.length < 7) continue;

        const cells = cellMatches.map((cellXml) =>
          cellXml
            .replace(/<cell[^>]*>/, "")
            .replace(/<\/cell>/, "")
            .replace(/<!\[CDATA\[/, "")
            .replace(/\]\]>/, "")
            .trim(),
        );

        // Cell mapping (same as background.js):
        // 0=id, 1=type, 2=category, 3=company, 4=content(HTML), 5=noticeBy, 6=dateTime
        const noticeId = stripHTML(cells[0]);
        const type = stripHTML(cells[1]);
        const category = stripHTML(cells[2]);
        const company = stripHTML(cells[3]);
        const contentCell = cells[4];
        const noticeBy = stripHTML(cells[5]);
        const dateTime = stripHTML(cells[6]);

        // Extract full content from anchor's title attribute or text
        const fullContent = extractContentFromHTML(contentCell);

        // Extract ViewNotice year and ID
        const viewMatch = contentCell.match(
          /ViewNotice\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
        );
        const year = viewMatch ? viewMatch[1] : "";
        const viewNoticeId = viewMatch ? viewMatch[2] : noticeId;

        // Check for attachments
        const downloadCell = cells[7] || "";
        const hasAttachments =
          downloadCell.includes("Download") &&
          downloadCell.includes("TPNotice");

        notices.push({
          id: viewNoticeId || noticeId,
          type,
          category,
          company,
          title: company,
          content: fullContent,
          noticeBy,
          dateTime,
          year,
          hasAttachments,
          uniqueKey: `${viewNoticeId || noticeId}-${dateTime}`,
        });
      } catch (err) {
        logger.warn(`Error parsing row ${i}:`, err.message);
      }
    }

    return notices;
  }

  // ---------------------------------------------------------------------------
  // Deadline detection & alerting
  // ---------------------------------------------------------------------------

  async checkDeadlines(notices) {
    // Extract deadlines from notice content
    // Patterns:  "last date ... DD-MM-YYYY HH:MM", "deadline: DD/MM/YYYY",
    //            "resume upload end time", "before DD-MM-YYYY"
    const deadlinePatterns = [
      // "DD-MM-YYYY HH:MM" or "DD/MM/YYYY HH:MM"
      /(?:last\s*date|deadline|end\s*(?:date|time)|before|by)\s*[:\-–]?\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{4})\s*(\d{1,2}:\d{2})?/gi,
      // "YYYY-MM-DD HH:MM"
      /(?:last\s*date|deadline|end\s*(?:date|time)|before|by)\s*[:\-–]?\s*(\d{4}[\/-]\d{1,2}[\/-]\d{1,2})\s*(\d{1,2}:\d{2})?/gi,
    ];

    for (const notice of notices) {
      const text = notice.content || "";
      let deadline = null;

      for (const pattern of deadlinePatterns) {
        pattern.lastIndex = 0;
        const match = pattern.exec(text);
        if (match) {
          deadline = parseFlexibleDate(match[1], match[2]);
          if (deadline) break;
        }
      }

      if (deadline && deadline > new Date()) {
        // Store as a "job" entry for deadline tracking
        db.upsertJob({
          id: notice.uniqueKey,
          company: notice.company,
          profile: notice.category,
          type: notice.type,
          deadline: deadline.toISOString(),
          rawDeadline: `${notice.dateTime} (extracted from notice)`,
          details: { noticeContent: notice.content },
        });
      }
    }

    // Check all upcoming deadlines and send alerts
    const maxHours = Math.max(...config.alert.deadlineHours);
    const upcoming = db.getJobsWithUpcomingDeadlines(maxHours);

    for (const job of upcoming) {
      const deadlineDate = new Date(job.deadline);
      const hoursRemaining = (deadlineDate - Date.now()) / (1000 * 60 * 60);

      // Find the appropriate alert threshold
      for (const threshold of config.alert.deadlineHours) {
        if (
          hoursRemaining <= threshold &&
          !db.hasDeadlineAlertBeenSent(job.id, threshold)
        ) {
          logger.info(
            `⏰ Sending ${threshold}h deadline alert for ${job.company}`,
          );
          const sent = await this.notifier.sendDeadlineAlert(
            job,
            hoursRemaining,
          );
          if (sent) {
            db.recordDeadlineAlert(job.id, threshold);
            this.stats.deadlineAlerts++;
            this._emit("deadline_alert", {
              company: job.company,
              profile: job.profile,
              hoursRemaining: hoursRemaining.toFixed(1),
              threshold,
            });
          }
          break; // Only send the most urgent undelivered alert
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Status for the dashboard
  // ---------------------------------------------------------------------------

  getStatus() {
    return {
      isRunning: this.isRunning,
      lastCheck: this.lastCheck,
      lastError: this.lastError,
      hasSession: this.auth.hasCookies(),
      loginInProgress: this.auth.isLoginInProgress(),
      stats: this.stats,
      recentNotices: db.getRecentNotices(20),
      upcomingDeadlines: db.getJobsWithUpcomingDeadlines(48),
      config: {
        intervalMinutes: config.monitor.intervalMinutes,
        alertEmail: config.alert.email,
        deadlineHours: config.alert.deadlineHours,
        autoRelogin: config.monitor.autoRelogin,
      },
    };
  }
}

// =============================================================================
// Helpers
// =============================================================================

function stripHTML(html) {
  if (!html) return "";
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function extractContentFromHTML(html) {
  if (!html) return "";

  // Try to extract title attribute from anchor tag (full notice content)
  const titleMatch = html.match(/title\s*=\s*["']([^"']+)["']/i);
  if (titleMatch) return stripHTML(titleMatch[1]);

  // Fall back to text content
  return stripHTML(html);
}

function parseFlexibleDate(dateStr, timeStr) {
  if (!dateStr) return null;

  try {
    const sep = dateStr.includes("/") ? "/" : "-";
    const parts = dateStr.split(sep).map(Number);

    let year, month, day;

    if (parts[0] > 999) {
      // YYYY-MM-DD
      [year, month, day] = parts;
    } else {
      // DD-MM-YYYY
      [day, month, year] = parts;
    }

    let hours = 0,
      minutes = 0;
    if (timeStr) {
      const tp = timeStr.split(":").map(Number);
      hours = tp[0] || 0;
      minutes = tp[1] || 0;
    }

    return new Date(year, month - 1, day, hours, minutes);
  } catch {
    return null;
  }
}

// --- CLI: `node monitor.js --once` ---
if (require.main === module) {
  const monitor = new CDCMonitor();
  monitor
    .runOnce()
    .then((result) => {
      console.log("Result:", JSON.stringify(result, null, 2));
      process.exit(result.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error("Fatal:", err.message);
      process.exit(1);
    });
}

module.exports = CDCMonitor;
