// =============================================================================
// server.js — Express HTTP server + cron scheduler + status dashboard
// =============================================================================
const express = require("express");
const cron = require("node-cron");
const config = require("./config");
const logger = require("./logger");
const CDCMonitor = require("./monitor");
const db = require("./db");
const path = require("path");
const { JobService } = require("./job-service");
const { jobStatus } = require("./job-status");
const { buildJobWorkbook } = require("./job-export");

const app = express();
const monitor = new CDCMonitor();
const jobService = new JobService(monitor.auth);

const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const EXPORT_DETAIL_WAIT_MS = 90_000;
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function listJobsWithStatus() {
  const now = new Date();
  return db
    .getJobListings()
    .map((job) => ({ ...job, ...jobStatus(job, now) }));
}

function summarizeJobs(jobs) {
  const count = (fn) => jobs.filter(fn).length;
  return {
    total: jobs.length,
    open: count((j) => j.status === "open"),
    closingSoon: count((j) => j.status === "open" && j.hoursLeft <= 48),
    upcoming: count((j) => j.status === "upcoming"),
    closed: count((j) => j.status === "closed"),
    withDetails: count((j) => j.detailsFetchedAt),
  };
}

async function refreshJobsQuietly() {
  try {
    await jobService.refresh();
  } catch (err) {
    logger.warn(`Scheduled job refresh skipped: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Cron-based monitoring loop
// ---------------------------------------------------------------------------

let cronJob = null;

function startCron() {
  if (cronJob) cronJob.stop();

  const interval = config.monitor.intervalMinutes;
  // node-cron expression: every N minutes
  const expr =
    interval >= 60
      ? `0 */${Math.floor(interval / 60)} * * *`
      : `*/${interval} * * * *`;

  cronJob = cron.schedule(expr, async () => {
    logger.info("⏰ Scheduled check triggered");
    await monitor.runOnce();
    await refreshJobsQuietly();
  });

  monitor.isRunning = true;
  logger.info(
    `Cron scheduler started — checking every ${interval} minute(s) [${expr}]`,
  );
}

function stopCron() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
  }
  monitor.isRunning = false;
  logger.info("Cron scheduler stopped");
}

// ---------------------------------------------------------------------------
// API routes
// ---------------------------------------------------------------------------

app.use(express.json());

// Status dashboard (HTML)
app.get("/", (req, res) => {
  const status = monitor.getStatus();
  res.send(renderDashboard(status));
});

// JSON status
app.get("/api/status", (req, res) => {
  res.json(monitor.getStatus());
});

// Trigger manual check
app.post("/api/check", async (req, res) => {
  logger.info("Manual check triggered via API");
  const result = await monitor.runOnce();
  res.json(result);
});

// Start/stop monitoring
app.post("/api/monitor/start", (req, res) => {
  startCron();
  res.json({ ok: true, message: "Monitoring started" });
});

app.post("/api/monitor/stop", (req, res) => {
  stopCron();
  res.json({ ok: true, message: "Monitoring stopped" });
});

// Verify session
app.get("/api/session", async (req, res) => {
  const valid = await monitor.auth.verifySession();
  res.json({
    valid,
    cookieCount: monitor.auth.getCookies().length,
    loginInProgress: monitor.auth.isLoginInProgress(),
  });
});

// Trigger re-login
app.post("/api/relogin", async (req, res) => {
  if (monitor.auth.isLoginInProgress()) {
    return res.json({ ok: false, message: "Login already in progress" });
  }
  logger.info("Re-login triggered via API");
  try {
    const success = await monitor.auth.login();
    res.json({
      ok: success,
      message: success ? "Re-login successful" : "Re-login failed",
    });
  } catch (err) {
    res.json({ ok: false, message: err.message });
  }
});

// Recent notices
app.get("/api/notices", (req, res) => {
  const limit = parseInt(req.query.limit || "50", 10);
  res.json(db.getRecentNotices(limit));
});

// Paginated notice browsing for dashboard
app.get("/api/notices/browse", (req, res) => {
  const page = parseInt(req.query.page || "1", 10);
  const limit = Math.min(parseInt(req.query.limit || "50", 10), 100);
  const type = req.query.type || null;
  const category = req.query.category || null;
  const search = req.query.search || null;
  const sortBy = req.query.sortBy || "notice_date";
  const sortOrder = req.query.sortOrder || "DESC";

  res.json(
    db.getNoticesPaginated({
      page,
      limit,
      type,
      category,
      search,
      sortBy,
      sortOrder,
    }),
  );
});

// Filter options for notice dashboard
app.get("/api/notices/filters", (req, res) => {
  res.json(db.getFilterOptions());
});

// Stats for notice dashboard
app.get("/api/notices/stats", (req, res) => {
  res.json(db.getStats());
});

// Upcoming deadlines
app.get("/api/deadlines", (req, res) => {
  const hours = parseInt(req.query.hours || "48", 10);
  res.json(db.getJobsWithUpcomingDeadlines(hours));
});

// ---------------------------------------------------------------------------
// Job board
// ---------------------------------------------------------------------------

app.get("/jobs", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "jobs.html"));
});

app.get("/api/jobs", (req, res) => {
  const jobs = listJobsWithStatus();
  res.json({ jobs, summary: summarizeJobs(jobs), state: jobService.getState() });
});

// Re-fetch the job list now; details for new listings load in the background
app.post("/api/jobs/refresh", async (req, res) => {
  try {
    const jobs = await jobService.refresh();
    res.json({ ok: true, fetched: jobs.length, state: jobService.getState() });
  } catch (err) {
    const expired = err.code === "SESSION_EXPIRED";
    res.status(expired ? 401 : 500).json({
      ok: false,
      code: err.code || "ERROR",
      message: err.message,
    });
  }
});

app.get("/api/jobs/export.xlsx", async (req, res) => {
  if (!db.getJobListings().length) {
    return res.status(404).json({
      ok: false,
      message: "No job listings yet — refresh from ERP first",
    });
  }

  // Fill in any missing detail pages so the workbook is complete; if the
  // session is gone or it takes too long, export what we already have.
  try {
    await Promise.race([
      jobService.ensureDetails(),
      new Promise((resolve) => setTimeout(resolve, EXPORT_DETAIL_WAIT_MS)),
    ]);
  } catch (err) {
    logger.warn(`Export continuing without all details: ${err.message}`);
  }

  try {
    const buffer = await buildJobWorkbook(listJobsWithStatus());
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", XLSX_MIME);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="cdc_jobs_export_${stamp}.xlsx"`,
    );
    res.send(Buffer.from(buffer));
  } catch (err) {
    logger.error("Excel export failed:", err.message);
    res.status(500).json({ ok: false, message: "Excel export failed" });
  }
});

// Paste a browser Cookie header to (re)establish the ERP session.
// Loopback only: this server may be reachable on a public IP.
app.post("/api/cookies", (req, res) => {
  if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress)) {
    return res.status(403).json({
      ok: false,
      message: "Cookie import is only allowed from the server itself; use `npm run import-cookies`",
    });
  }
  try {
    const count = monitor.auth.setCookiesFromHeader(req.body?.cookie);
    res.json({ ok: true, cookieCount: count });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

// Test email
app.post("/api/test-email", async (req, res) => {
  const Notifier = require("./notifier");
  const notifier = new Notifier();
  const ok = await notifier.sendTestEmail();
  res.json({ ok });
});

// Notice Board Dashboard (browsable notice viewer)
app.get("/notices", (req, res) => {
  res.send(renderNoticeBoardDashboard());
});

// ---------------------------------------------------------------------------
// SSE — Server-Sent Events for live dashboard updates
// ---------------------------------------------------------------------------

app.get("/api/events", (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });

  // Send initial status
  const status = monitor.getStatus();
  res.write(`event: status\ndata: ${JSON.stringify(status)}\n\n`);

  // Register listener for monitor events
  const unsubscribe = monitor.onEvent((event) => {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  });

  // Heartbeat every 30s to keep connection alive
  const heartbeat = setInterval(() => {
    res.write(
      `event: heartbeat\ndata: ${JSON.stringify({ time: new Date().toISOString() })}\n\n`,
    );
  }, 30000);

  // Cleanup on disconnect
  req.on("close", () => {
    unsubscribe();
    clearInterval(heartbeat);
  });
});

// ---------------------------------------------------------------------------
// Dashboard HTML
// ---------------------------------------------------------------------------

function renderDashboard(status) {
  const uptime = process.uptime();
  const uptimeStr = `${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m`;

  const noticeRows = (status.recentNotices || [])
    .slice(0, 15)
    .map(
      (n) => `
    <tr class="notice-row" onclick="window.location='/notices'">
      <td class="company-cell">${n.company || n.id}</td>
      <td><span class="type-badge ${n.type === "PLACEMENT" ? "placement" : "internship"}">${n.type}</span></td>
      <td class="category-cell">${n.category}</td>
      <td class="date-cell">${n.date_time}</td>
      <td class="seen-cell">${n.first_seen ? new Date(n.first_seen).toLocaleString("en-IN") : ""}</td>
    </tr>`,
    )
    .join("");

  const deadlineRows = (status.upcomingDeadlines || [])
    .map((j) => {
      const dl = new Date(j.deadline);
      const hrs = Math.max(0, (dl - Date.now()) / 3600000).toFixed(1);
      const urgency = hrs <= 1 ? "urgent" : hrs <= 6 ? "warning" : "";
      return `
    <tr class="deadline-row ${urgency}">
      <td class="company-cell">${j.company}</td>
      <td class="profile-cell">${j.profile}</td>
      <td class="date-cell">${j.raw_deadline}</td>
      <td class="remaining-cell">${hrs}h</td>
    </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CDC Monitor Dashboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    
    :root {
      --bg-primary: #0a0e17;
      --bg-secondary: #111827;
      --bg-card: rgba(17, 24, 39, 0.9);
      --bg-card-hover: rgba(30, 41, 59, 0.95);
      --border-color: rgba(55, 65, 81, 0.6);
      --text-primary: #f9fafb;
      --text-secondary: #d1d5db;
      --text-muted: #9ca3af;
      --accent-blue: #3b82f6;
      --accent-purple: #8b5cf6;
      --accent-green: #10b981;
      --accent-orange: #f59e0b;
      --accent-red: #ef4444;
      --accent-cyan: #06b6d4;
    }

    body {
      margin: 0;
      padding: 0;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      background: var(--bg-primary);
      color: var(--text-primary);
      min-height: 100vh;
      line-height: 1.6;
    }

    .bg-gradient {
      position: fixed;
      inset: 0;
      background: 
        radial-gradient(ellipse at 20% 0%, rgba(59, 130, 246, 0.15) 0%, transparent 50%),
        radial-gradient(ellipse at 80% 100%, rgba(139, 92, 246, 0.1) 0%, transparent 50%);
      pointer-events: none;
      z-index: -1;
    }

    .container {
      max-width: 1400px;
      margin: 0 auto;
      padding: 24px;
    }

    /* Header */
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 32px;
      flex-wrap: wrap;
      gap: 20px;
    }

    .logo {
      display: flex;
      align-items: center;
      gap: 16px;
    }

    .logo-icon {
      width: 56px;
      height: 56px;
      background: linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%);
      border-radius: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
      box-shadow: 0 0 30px rgba(59, 130, 246, 0.3);
    }

    .logo-text h1 {
      margin: 0;
      font-size: 1.75rem;
      font-weight: 700;
      color: var(--text-primary);
    }

    .logo-text .status-info {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-top: 4px;
      font-size: 0.875rem;
      color: var(--text-muted);
    }

    .status-dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      margin-right: 6px;
    }

    .status-dot.active { background: var(--accent-green); box-shadow: 0 0 10px var(--accent-green); }
    .status-dot.inactive { background: var(--accent-red); box-shadow: 0 0 10px var(--accent-red); }
    .status-dot.login { background: var(--accent-orange); animation: pulse 1.2s infinite; }
    
    @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }

    .live-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      background: rgba(16, 185, 129, 0.15);
      border: 1px solid rgba(16, 185, 129, 0.3);
      border-radius: 20px;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--accent-green);
    }

    .live-badge.disconnected {
      background: rgba(239, 68, 68, 0.15);
      border-color: rgba(239, 68, 68, 0.3);
      color: var(--accent-red);
    }

    .live-badge.connecting {
      background: rgba(245, 158, 11, 0.15);
      border-color: rgba(245, 158, 11, 0.3);
      color: var(--accent-orange);
    }

    /* Navigation & Controls */
    .controls {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
    }

    .btn {
      padding: 10px 18px;
      border: none;
      border-radius: 10px;
      font-family: inherit;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .btn-primary { 
      background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); 
      color: white; 
    }
    .btn-primary:hover { 
      transform: translateY(-2px); 
      box-shadow: 0 8px 20px rgba(59, 130, 246, 0.4); 
    }

    .btn-success { 
      background: linear-gradient(135deg, #10b981 0%, #059669 100%); 
      color: white; 
    }
    .btn-success:hover { 
      transform: translateY(-2px); 
      box-shadow: 0 8px 20px rgba(16, 185, 129, 0.4); 
    }

    .btn-danger { 
      background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); 
      color: white; 
    }
    .btn-danger:hover { 
      transform: translateY(-2px); 
      box-shadow: 0 8px 20px rgba(239, 68, 68, 0.4); 
    }

    .btn-warning { 
      background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); 
      color: white; 
    }
    .btn-warning:hover { 
      transform: translateY(-2px); 
      box-shadow: 0 8px 20px rgba(245, 158, 11, 0.4); 
    }

    .btn-outline {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      color: var(--text-secondary);
    }
    .btn-outline:hover {
      background: var(--bg-card-hover);
      border-color: var(--accent-blue);
      color: var(--text-primary);
    }

    .btn-nav {
      background: linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%);
      color: white;
      text-decoration: none;
    }
    .btn-nav:hover {
      transform: translateY(-2px);
      box-shadow: 0 8px 20px rgba(139, 92, 246, 0.4);
    }

    /* Stats Grid */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 16px;
      margin-bottom: 28px;
    }

    .stat-card {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 16px;
      padding: 20px;
      text-align: center;
      transition: all 0.3s ease;
      position: relative;
      overflow: hidden;
    }

    .stat-card::before {
      content: '';
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 3px;
    }

    .stat-card.blue::before { background: linear-gradient(90deg, #3b82f6, #06b6d4); }
    .stat-card.green::before { background: linear-gradient(90deg, #10b981, #34d399); }
    .stat-card.purple::before { background: linear-gradient(90deg, #8b5cf6, #a78bfa); }
    .stat-card.orange::before { background: linear-gradient(90deg, #f59e0b, #fbbf24); }
    .stat-card.red::before { background: linear-gradient(90deg, #ef4444, #f87171); }
    .stat-card.cyan::before { background: linear-gradient(90deg, #06b6d4, #22d3ee); }

    .stat-card:hover {
      transform: translateY(-4px);
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3);
      border-color: rgba(99, 102, 241, 0.4);
    }

    .stat-value {
      font-size: 2.25rem;
      font-weight: 700;
      color: var(--text-primary);
      margin-bottom: 4px;
    }

    .stat-label {
      font-size: 0.8rem;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-weight: 500;
    }

    .stat-card.session .stat-value {
      font-size: 2rem;
    }

    /* Alert */
    .alert {
      padding: 16px 20px;
      background: rgba(239, 68, 68, 0.1);
      border: 1px solid rgba(239, 68, 68, 0.3);
      border-radius: 12px;
      color: #fca5a5;
      margin-bottom: 24px;
      font-size: 0.9rem;
    }

    .alert.hidden { display: none; }

    /* Cards */
    .card {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 16px;
      margin-bottom: 24px;
      overflow: hidden;
    }

    .card-header {
      padding: 18px 24px;
      border-bottom: 1px solid var(--border-color);
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: rgba(255, 255, 255, 0.02);
    }

    .card-header h3 {
      margin: 0;
      font-size: 1rem;
      font-weight: 600;
      color: var(--text-primary);
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .card-body {
      padding: 0;
    }

    .card-body.padded {
      padding: 16px 24px;
    }

    /* Event Log */
    #eventLog {
      max-height: 220px;
      overflow-y: auto;
      font-family: 'JetBrains Mono', 'Fira Code', monospace;
      font-size: 0.8rem;
      padding: 16px;
    }

    .event-entry {
      padding: 8px 12px;
      margin-bottom: 6px;
      background: rgba(0, 0, 0, 0.2);
      border-radius: 8px;
      border-left: 3px solid var(--border-color);
    }

    .event-entry.system { border-left-color: var(--text-muted); }
    .event-entry.check { border-left-color: var(--accent-blue); }
    .event-entry.ok { border-left-color: var(--accent-green); }
    .event-entry.new { border-left-color: var(--accent-orange); }
    .event-entry.warn { border-left-color: var(--accent-orange); }
    .event-entry.error { border-left-color: var(--accent-red); }
    .event-entry.deadline { border-left-color: var(--accent-orange); }

    .event-time { color: var(--text-muted); margin-right: 8px; }
    .event-type { font-weight: 600; margin-right: 8px; }
    .event-msg { color: var(--text-secondary); }

    /* Tables */
    table {
      width: 100%;
      border-collapse: collapse;
    }

    th {
      padding: 14px 20px;
      text-align: left;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      background: rgba(0, 0, 0, 0.2);
      border-bottom: 1px solid var(--border-color);
    }

    td {
      padding: 16px 20px;
      font-size: 0.9rem;
      color: var(--text-secondary);
      border-bottom: 1px solid rgba(55, 65, 81, 0.3);
    }

    tr:last-child td { border-bottom: none; }

    .notice-row {
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .notice-row:hover {
      background: rgba(59, 130, 246, 0.08);
    }

    .company-cell {
      font-weight: 600;
      color: var(--text-primary);
    }

    .type-badge {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 6px;
      font-size: 0.7rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }

    .type-badge.placement {
      background: rgba(139, 92, 246, 0.15);
      color: #a78bfa;
      border: 1px solid rgba(139, 92, 246, 0.3);
    }

    .type-badge.internship {
      background: rgba(16, 185, 129, 0.15);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.3);
    }

    .category-cell { color: var(--text-muted); }
    .date-cell { color: var(--text-secondary); font-family: monospace; }
    .seen-cell { color: var(--text-muted); font-size: 0.85rem; }

    .deadline-row.urgent td { color: #fca5a5; }
    .deadline-row.urgent .company-cell { color: var(--accent-red); }
    .deadline-row.warning td { color: #fcd34d; }
    .deadline-row.warning .company-cell { color: var(--accent-orange); }
    .remaining-cell { font-weight: 600; font-family: monospace; }

    .empty-state {
      padding: 40px;
      text-align: center;
      color: var(--text-muted);
    }

    /* Toast */
    .toast-container {
      position: fixed;
      top: 24px;
      right: 24px;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .toast {
      padding: 16px 20px;
      border-radius: 12px;
      color: white;
      font-size: 0.9rem;
      font-weight: 500;
      min-width: 300px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
      animation: slideIn 0.3s ease;
    }

    @keyframes slideIn {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }

    .toast.success { background: linear-gradient(135deg, #10b981 0%, #059669 100%); }
    .toast.danger { background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); }
    .toast.warning { background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); }
    .toast.info { background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); }

    .toast-close {
      background: none;
      border: none;
      color: white;
      font-size: 1.2rem;
      cursor: pointer;
      opacity: 0.7;
      transition: opacity 0.2s;
    }

    .toast-close:hover { opacity: 1; }

    /* Footer */
    .footer {
      text-align: center;
      padding: 24px;
      color: var(--text-muted);
      font-size: 0.8rem;
    }

    /* Responsive */
    @media (max-width: 768px) {
      .container { padding: 16px; }
      .header { flex-direction: column; align-items: flex-start; }
      .controls { width: 100%; justify-content: flex-start; }
      .stat-value { font-size: 1.75rem; }
      th, td { padding: 12px 14px; }
    }

    /* Scrollbar */
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: var(--bg-primary); }
    ::-webkit-scrollbar-thumb { background: var(--border-color); border-radius: 4px; }
    ::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }
  </style>
</head>
<body>
  <div class="bg-gradient"></div>
  <div class="toast-container" id="toastContainer"></div>

  <div class="container">
    <!-- Header -->
    <header class="header">
      <div class="logo">
        <div class="logo-icon">🖥️</div>
        <div class="logo-text">
          <h1>CDC Monitor Dashboard</h1>
          <div class="status-info">
            <span>
              <span class="status-dot ${status.isRunning ? "active" : "inactive"}" id="statusDot"></span>
              <span id="monitorStatus">${status.isRunning ? "Running" : "Stopped"}</span>
            </span>
            <span>Uptime: ${uptimeStr}</span>
            <span>Last: <span id="lastCheck">${status.lastCheck ? new Date(status.lastCheck).toLocaleString("en-IN") : "never"}</span></span>
            <span class="live-badge connecting" id="sseBadge">● CONNECTING</span>
          </div>
        </div>
      </div>
      <div class="controls">
        <a href="/notices" class="btn btn-nav">📋 View Notice Board</a>
        <a href="/jobs" class="btn btn-nav">💼 View Job Board</a>
        <button class="btn btn-success" onclick="apiCall('/api/check','POST')">▶️ Check Now</button>
        <button class="btn ${status.isRunning ? "btn-danger" : "btn-primary"}" id="monitorBtn"
                onclick="apiCall('/api/monitor/${status.isRunning ? "stop" : "start"}','POST').then(()=>location.reload())">
          ${status.isRunning ? "⏹️ Stop" : "▶️ Start"} Monitor
        </button>
        <button class="btn btn-warning" id="reloginBtn" onclick="triggerRelogin()">🔐 Re-login</button>
        <button class="btn btn-outline" onclick="apiCall('/api/test-email','POST').then(d=>showToast(d.ok?'Test email sent!':'Email failed',d.ok?'success':'danger'))">📧 Test Email</button>
      </div>
    </header>

    <!-- Stats Grid -->
    <section class="stats-grid">
      <div class="stat-card blue">
        <div class="stat-value" id="statChecks">${status.stats.checks}</div>
        <div class="stat-label">Total Checks</div>
      </div>
      <div class="stat-card green">
        <div class="stat-value" id="statNew">${status.stats.newNotices}</div>
        <div class="stat-label">New Notices</div>
      </div>
      <div class="stat-card orange">
        <div class="stat-value" id="statDeadlines">${status.stats.deadlineAlerts}</div>
        <div class="stat-label">Deadline Alerts</div>
      </div>
      <div class="stat-card purple">
        <div class="stat-value" id="statRelogins">${status.stats.relogins || 0}</div>
        <div class="stat-label">Re-logins</div>
      </div>
      <div class="stat-card red">
        <div class="stat-value" id="statErrors">${status.stats.errors}</div>
        <div class="stat-label">Errors</div>
      </div>
      <div class="stat-card cyan session">
        <div class="stat-value" id="sessionIcon">${status.hasSession ? "✅" : status.loginInProgress ? "🔄" : "❌"}</div>
        <div class="stat-label" id="sessionLabel">${status.hasSession ? "Session Active" : status.loginInProgress ? "Logging In..." : "Session Expired"}</div>
      </div>
    </section>

    ${status.lastError ? `<div class="alert" id="errorAlert">⚠️ Last error: ${status.lastError}</div>` : '<div class="alert hidden" id="errorAlert"></div>'}

    <!-- Live Event Stream -->
    <div class="card">
      <div class="card-header">
        <h3>📡 Live Event Stream</h3>
        <button class="btn btn-outline" style="padding: 6px 12px; font-size: 0.8rem;" onclick="document.getElementById('eventLog').innerHTML=''">Clear</button>
      </div>
      <div class="card-body">
        <div id="eventLog"></div>
      </div>
    </div>

    <!-- Upcoming Deadlines -->
    <div class="card">
      <div class="card-header">
        <h3>⏰ Upcoming Deadlines</h3>
      </div>
      <div class="card-body">
        ${
          deadlineRows
            ? `<table>
                 <thead><tr><th>Company</th><th>Profile</th><th>Deadline</th><th>Remaining</th></tr></thead>
                 <tbody>${deadlineRows}</tbody>
               </table>`
            : '<div class="empty-state">No upcoming deadlines within 48 hours</div>'
        }
      </div>
    </div>

    <!-- Recent Notices -->
    <div class="card">
      <div class="card-header">
        <h3>📋 Recent Notices</h3>
        <a href="/notices" class="btn btn-outline" style="padding: 6px 12px; font-size: 0.8rem;">View All →</a>
      </div>
      <div class="card-body">
        ${
          noticeRows
            ? `<table>
                 <thead><tr><th>Company</th><th>Type</th><th>Category</th><th>Notice Date</th><th>First Seen</th></tr></thead>
                 <tbody>${noticeRows}</tbody>
               </table>`
            : '<div class="empty-state">No notices yet — run a check first</div>'
        }
      </div>
    </div>

    <!-- Footer -->
    <footer class="footer">
      Check interval: ${status.config.intervalMinutes} min · 
      Alert email: ${status.config.alertEmail || "not configured"} · 
      Deadline alerts: ${status.config.deadlineHours.join("h, ")}h · 
      Auto re-login: ${status.config.autoRelogin ? "✅ Enabled" : "❌ Disabled"}
    </footer>
  </div>

  <script>
    let evtSource = null;
    let reconnectTimeout = null;

    function connectSSE() {
      if (evtSource) { try { evtSource.close(); } catch {} }

      evtSource = new EventSource('/api/events');
      const badge = document.getElementById('sseBadge');

      evtSource.onopen = () => {
        badge.textContent = '● LIVE';
        badge.className = 'live-badge';
        logEvent('system', 'Connected to live event stream');
      };

      evtSource.onerror = () => {
        badge.textContent = '● DISCONNECTED';
        badge.className = 'live-badge disconnected';
        evtSource.close();
        reconnectTimeout = setTimeout(connectSSE, 5000);
      };

      evtSource.addEventListener('status', (e) => {
        const data = JSON.parse(e.data);
        updateStats(data.stats);
        updateSession(data.hasSession, data.loginInProgress);
      });

      evtSource.addEventListener('check_start', (e) => {
        const data = JSON.parse(e.data);
        logEvent('check', 'Check #' + data.data.checkNumber + ' started');
        document.getElementById('lastCheck').textContent = new Date().toLocaleString('en-IN');
      });

      evtSource.addEventListener('check_ok', (e) => {
        const data = JSON.parse(e.data);
        logEvent('ok', 'No new notices found (total: ' + data.data.total + ')');
      });

      evtSource.addEventListener('new_notices', (e) => {
        const data = JSON.parse(e.data);
        const count = data.data.count;
        const companies = data.data.notices.slice(0, 3).map(n => n.company).join(', ');
        logEvent('new', count + ' new notice(s): ' + companies + (count > 3 ? '...' : ''));
        showToast(count + ' new notice(s) detected!', 'success');
        setTimeout(() => location.reload(), 3000);
      });

      evtSource.addEventListener('session', (e) => {
        const data = JSON.parse(e.data);
        const st = data.data.status;
        if (st === 'expired') {
          logEvent('warn', 'Session expired — ' + (data.data.action === 'relogin' ? 'attempting auto re-login' : 'manual re-login required'));
          updateSession(false, data.data.action === 'relogin');
        } else if (st === 'restored') {
          logEvent('ok', 'Session restored successfully');
          updateSession(true, false);
          showToast('Session restored!', 'success');
        } else if (st === 'failed') {
          logEvent('error', 'Auto re-login failed');
          showToast('Re-login failed — manual intervention needed', 'danger');
        }
      });

      evtSource.addEventListener('relogin', (e) => {
        const data = JSON.parse(e.data);
        if (data.data.success) {
          logEvent('ok', 'Re-login #' + data.data.count + ' successful');
          document.getElementById('statRelogins').textContent = data.data.count;
        } else {
          logEvent('error', 'Re-login failed: ' + (data.data.error || 'unknown'));
        }
      });

      evtSource.addEventListener('deadline_alert', (e) => {
        const data = JSON.parse(e.data);
        const d = data.data;
        logEvent('deadline', d.company + ' deadline in ' + d.hoursRemaining + 'h');
        showToast('Deadline alert: ' + d.company + ' (' + d.hoursRemaining + 'h left)', 'warning');
      });

      evtSource.addEventListener('check_error', (e) => {
        const data = JSON.parse(e.data);
        logEvent('error', 'Check failed: ' + data.data.error);
      });

      evtSource.addEventListener('first_run', (e) => {
        const data = JSON.parse(e.data);
        logEvent('system', 'First run: seeded ' + data.data.count + ' existing notices');
      });

      evtSource.addEventListener('heartbeat', () => {});
    }

    function logEvent(type, msg) {
      const log = document.getElementById('eventLog');
      const time = new Date().toLocaleTimeString('en-IN');
      const typeColors = {
        system: '#9ca3af', check: '#3b82f6', ok: '#10b981',
        new: '#f59e0b', warn: '#f59e0b', error: '#ef4444', deadline: '#f59e0b'
      };
      const entry = document.createElement('div');
      entry.className = 'event-entry ' + type;
      entry.innerHTML = '<span class="event-time">' + time + '</span>' +
        '<span class="event-type" style="color:' + (typeColors[type] || '#9ca3af') + '">[' + type.toUpperCase() + ']</span>' +
        '<span class="event-msg">' + msg + '</span>';
      log.prepend(entry);
      while (log.children.length > 100) log.removeChild(log.lastChild);
    }

    function showToast(message, type) {
      const container = document.getElementById('toastContainer');
      const id = 'toast-' + Date.now();
      const toast = document.createElement('div');
      toast.id = id;
      toast.className = 'toast ' + type;
      toast.innerHTML = '<span>' + message + '</span><button class="toast-close" onclick="this.parentElement.remove()">×</button>';
      container.appendChild(toast);
      setTimeout(() => { const el = document.getElementById(id); if (el) el.remove(); }, 8000);
    }

    function updateStats(stats) {
      if (!stats) return;
      const map = { statChecks: 'checks', statNew: 'newNotices', statDeadlines: 'deadlineAlerts', statRelogins: 'relogins', statErrors: 'errors' };
      for (const [elId, key] of Object.entries(map)) {
        const el = document.getElementById(elId);
        if (el && stats[key] !== undefined) el.textContent = stats[key];
      }
    }

    function updateSession(hasSession, loginInProgress) {
      const icon = document.getElementById('sessionIcon');
      const label = document.getElementById('sessionLabel');
      const dot = document.getElementById('statusDot');
      if (loginInProgress) {
        icon.textContent = '🔄';
        label.textContent = 'Logging In...';
        if (dot) dot.className = 'status-dot login';
      } else if (hasSession) {
        icon.textContent = '✅';
        label.textContent = 'Session Active';
        if (dot) dot.className = 'status-dot active';
      } else {
        icon.textContent = '❌';
        label.textContent = 'Session Expired';
        if (dot) dot.className = 'status-dot inactive';
      }
    }

    async function apiCall(url, method) {
      try {
        const resp = await fetch(url, { method });
        return await resp.json();
      } catch (err) {
        showToast('API call failed: ' + err.message, 'danger');
        return { ok: false };
      }
    }

    async function triggerRelogin() {
      const btn = document.getElementById('reloginBtn');
      btn.disabled = true;
      btn.textContent = '🔄 Logging in...';
      logEvent('system', 'Manual re-login triggered');
      updateSession(false, true);
      try {
        const result = await apiCall('/api/relogin', 'POST');
        showToast(result.message || (result.ok ? 'Login successful' : 'Login failed'), result.ok ? 'success' : 'danger');
        if (result.ok) updateSession(true, false);
        else updateSession(false, false);
      } finally {
        btn.disabled = false;
        btn.textContent = '🔐 Re-login';
      }
    }

    connectSSE();
  </script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Notice Board Dashboard HTML — Modern UI for browsing all notices
// ---------------------------------------------------------------------------

function renderNoticeBoardDashboard() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CDC Notice Board</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    
    :root {
      --bg-primary: #0a0e17;
      --bg-secondary: #111827;
      --bg-card: rgba(17, 24, 39, 0.8);
      --bg-card-hover: rgba(30, 41, 59, 0.9);
      --border-color: rgba(55, 65, 81, 0.5);
      --text-primary: #f3f4f6;
      --text-secondary: #9ca3af;
      --text-muted: #6b7280;
      --accent-blue: #3b82f6;
      --accent-purple: #8b5cf6;
      --accent-green: #10b981;
      --accent-orange: #f59e0b;
      --accent-red: #ef4444;
      --accent-cyan: #06b6d4;
      --gradient-1: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      --gradient-2: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);
      --gradient-3: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);
      --gradient-4: linear-gradient(135deg, #43e97b 0%, #38f9d7 100%);
      --shadow-lg: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
      --shadow-glow: 0 0 40px rgba(59, 130, 246, 0.15);
    }

    body {
      margin: 0;
      padding: 0;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      background: var(--bg-primary);
      color: var(--text-primary);
      min-height: 100vh;
      line-height: 1.6;
    }

    /* Animated background gradient */
    .bg-gradient {
      position: fixed;
      inset: 0;
      background: 
        radial-gradient(ellipse at 20% 20%, rgba(59, 130, 246, 0.15) 0%, transparent 50%),
        radial-gradient(ellipse at 80% 80%, rgba(139, 92, 246, 0.1) 0%, transparent 50%),
        radial-gradient(ellipse at 50% 50%, rgba(16, 185, 129, 0.05) 0%, transparent 70%);
      pointer-events: none;
      z-index: -1;
    }

    .container {
      max-width: 1400px;
      margin: 0 auto;
      padding: 24px;
    }

    /* Header */
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 32px;
      flex-wrap: wrap;
      gap: 16px;
    }

    .logo {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .logo-icon {
      width: 48px;
      height: 48px;
      background: var(--gradient-1);
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 24px;
      box-shadow: var(--shadow-glow);
    }

    .logo h1 {
      margin: 0;
      font-size: 1.75rem;
      font-weight: 700;
      background: linear-gradient(135deg, #fff 0%, #a5b4fc 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }

    .logo p {
      margin: 0;
      font-size: 0.875rem;
      color: var(--text-muted);
    }

    .nav-links {
      display: flex;
      gap: 12px;
    }

    .nav-links a {
      padding: 10px 20px;
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 10px;
      color: var(--text-secondary);
      text-decoration: none;
      font-size: 0.875rem;
      font-weight: 500;
      transition: all 0.2s ease;
      backdrop-filter: blur(10px);
    }

    .nav-links a:hover {
      background: var(--bg-card-hover);
      color: var(--text-primary);
      border-color: var(--accent-blue);
    }

    /* Stats Grid */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
      margin-bottom: 32px;
    }

    .stat-card {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 16px;
      padding: 24px;
      backdrop-filter: blur(10px);
      transition: all 0.3s ease;
      position: relative;
      overflow: hidden;
    }

    .stat-card::before {
      content: '';
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 3px;
      background: var(--card-accent, var(--gradient-1));
    }

    .stat-card:hover {
      transform: translateY(-4px);
      box-shadow: var(--shadow-lg);
      border-color: rgba(99, 102, 241, 0.3);
    }

    .stat-card.blue { --card-accent: var(--gradient-3); }
    .stat-card.green { --card-accent: var(--gradient-4); }
    .stat-card.purple { --card-accent: var(--gradient-1); }
    .stat-card.orange { --card-accent: linear-gradient(135deg, #f59e0b 0%, #ef4444 100%); }

    .stat-value {
      font-size: 2.5rem;
      font-weight: 700;
      margin-bottom: 4px;
      background: linear-gradient(135deg, #fff 0%, var(--text-secondary) 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .stat-label {
      font-size: 0.875rem;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    /* Search & Filters */
    .controls {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 16px;
      padding: 24px;
      margin-bottom: 24px;
      backdrop-filter: blur(10px);
    }

    .search-row {
      display: flex;
      gap: 16px;
      margin-bottom: 16px;
      flex-wrap: wrap;
    }

    .search-box {
      flex: 1;
      min-width: 280px;
      position: relative;
    }

    .search-box input {
      width: 100%;
      padding: 14px 20px 14px 48px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-color);
      border-radius: 12px;
      color: var(--text-primary);
      font-size: 1rem;
      transition: all 0.2s ease;
    }

    .search-box input:focus {
      outline: none;
      border-color: var(--accent-blue);
      box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.2);
    }

    .search-box::before {
      content: '🔍';
      position: absolute;
      left: 16px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 1.1rem;
    }

    .filter-row {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      align-items: center;
    }

    .filter-label {
      font-size: 0.875rem;
      color: var(--text-muted);
      font-weight: 500;
    }

    .filter-group {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .filter-chip {
      padding: 8px 16px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-color);
      border-radius: 20px;
      color: var(--text-secondary);
      font-size: 0.8rem;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.2s ease;
      user-select: none;
    }

    .filter-chip:hover {
      background: var(--bg-card-hover);
      border-color: var(--accent-blue);
      color: var(--text-primary);
    }

    .filter-chip.active {
      background: var(--accent-blue);
      border-color: var(--accent-blue);
      color: white;
    }

    .filter-chip.placement.active { background: var(--accent-purple); border-color: var(--accent-purple); }
    .filter-chip.internship.active { background: var(--accent-green); border-color: var(--accent-green); }

    select {
      padding: 8px 32px 8px 12px;
      background: var(--bg-secondary) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='%239ca3af' viewBox='0 0 16 16'%3E%3Cpath d='M8 11L3 6h10l-5 5z'/%3E%3C/svg%3E") no-repeat right 12px center;
      border: 1px solid var(--border-color);
      border-radius: 8px;
      color: var(--text-primary);
      font-size: 0.875rem;
      cursor: pointer;
      appearance: none;
    }

    select:focus {
      outline: none;
      border-color: var(--accent-blue);
    }

    /* Notices Grid */
    .notices-container {
      display: grid;
      gap: 16px;
    }

    .notice-card {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 16px;
      padding: 20px 24px;
      backdrop-filter: blur(10px);
      transition: all 0.3s ease;
      cursor: pointer;
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 20px;
      align-items: center;
    }

    .notice-card:hover {
      background: var(--bg-card-hover);
      border-color: rgba(99, 102, 241, 0.4);
      transform: translateX(4px);
      box-shadow: var(--shadow-lg);
    }

    .notice-type {
      padding: 6px 14px;
      border-radius: 8px;
      font-size: 0.7rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      white-space: nowrap;
    }

    .notice-type.PLACEMENT {
      background: linear-gradient(135deg, rgba(139, 92, 246, 0.2) 0%, rgba(139, 92, 246, 0.1) 100%);
      color: #a78bfa;
      border: 1px solid rgba(139, 92, 246, 0.3);
    }

    .notice-type.INTERNSHIP {
      background: linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(16, 185, 129, 0.1) 100%);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.3);
    }

    .notice-content {
      min-width: 0;
    }

    .notice-company {
      font-size: 1.1rem;
      font-weight: 600;
      color: var(--text-primary);
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .notice-category {
      display: inline-block;
      padding: 3px 10px;
      background: rgba(59, 130, 246, 0.15);
      color: var(--accent-blue);
      border-radius: 6px;
      font-size: 0.75rem;
      font-weight: 500;
    }

    .notice-preview {
      font-size: 0.875rem;
      color: var(--text-secondary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 100%;
    }

    .notice-meta {
      text-align: right;
      min-width: 150px;
    }

    .notice-date {
      font-size: 0.875rem;
      color: var(--text-secondary);
      font-weight: 500;
    }

    .notice-new-badge {
      display: inline-block;
      padding: 3px 10px;
      background: linear-gradient(135deg, var(--accent-green), #059669);
      color: white;
      font-size: 0.65rem;
      font-weight: 700;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-top: 6px;
      animation: pulse-badge 2s infinite;
    }

    @keyframes pulse-badge {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.7; }
    }

    /* Pagination */
    .pagination {
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 8px;
      margin-top: 32px;
      flex-wrap: wrap;
    }

    .page-btn {
      padding: 10px 16px;
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 10px;
      color: var(--text-secondary);
      font-size: 0.875rem;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .page-btn:hover:not(:disabled) {
      background: var(--bg-card-hover);
      border-color: var(--accent-blue);
      color: var(--text-primary);
    }

    .page-btn.active {
      background: var(--accent-blue);
      border-color: var(--accent-blue);
      color: white;
    }

    .page-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    .page-info {
      padding: 10px 20px;
      color: var(--text-muted);
      font-size: 0.875rem;
    }

    /* Modal */
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.7);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      opacity: 0;
      visibility: hidden;
      transition: all 0.3s ease;
      padding: 24px;
    }

    .modal-overlay.active {
      opacity: 1;
      visibility: visible;
    }

    .modal {
      background: var(--bg-secondary);
      border: 1px solid var(--border-color);
      border-radius: 20px;
      max-width: 700px;
      width: 100%;
      max-height: 80vh;
      overflow: hidden;
      transform: scale(0.9) translateY(20px);
      transition: all 0.3s ease;
      box-shadow: var(--shadow-lg);
    }

    .modal-overlay.active .modal {
      transform: scale(1) translateY(0);
    }

    .modal-header {
      padding: 24px;
      border-bottom: 1px solid var(--border-color);
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }

    .modal-title {
      font-size: 1.25rem;
      font-weight: 600;
      color: var(--text-primary);
    }

    .modal-subtitle {
      display: flex;
      gap: 12px;
      align-items: center;
      margin-top: 8px;
      flex-wrap: wrap;
    }

    .modal-close {
      width: 36px;
      height: 36px;
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 10px;
      color: var(--text-secondary);
      font-size: 1.2rem;
      cursor: pointer;
      transition: all 0.2s ease;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .modal-close:hover {
      background: var(--accent-red);
      border-color: var(--accent-red);
      color: white;
    }

    .modal-body {
      padding: 24px;
      overflow-y: auto;
      max-height: 50vh;
    }

    .modal-content-text {
      font-size: 0.95rem;
      line-height: 1.8;
      color: var(--text-secondary);
      white-space: pre-wrap;
      word-break: break-word;
    }

    .modal-footer {
      padding: 16px 24px;
      border-top: 1px solid var(--border-color);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }

    .modal-meta {
      font-size: 0.8rem;
      color: var(--text-muted);
    }

    /* Loading */
    .loading {
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 80px;
    }

    .spinner {
      width: 48px;
      height: 48px;
      border: 3px solid var(--border-color);
      border-top-color: var(--accent-blue);
      border-radius: 50%;
      animation: spin 1s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    /* Empty State */
    .empty-state {
      text-align: center;
      padding: 80px 24px;
      color: var(--text-muted);
    }

    .empty-state h3 {
      font-size: 1.25rem;
      margin-bottom: 8px;
      color: var(--text-secondary);
    }

    /* Responsive */
    @media (max-width: 768px) {
      .container { padding: 16px; }
      .header { flex-direction: column; align-items: flex-start; }
      .notice-card {
        grid-template-columns: 1fr;
        gap: 12px;
      }
      .notice-meta { text-align: left; min-width: auto; }
      .notice-type { display: inline-block; margin-bottom: 8px; }
      .stat-value { font-size: 2rem; }
      .modal { border-radius: 16px; }
    }

    /* Scrollbar */
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: var(--bg-primary); }
    ::-webkit-scrollbar-thumb { background: var(--border-color); border-radius: 4px; }
    ::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }
  </style>
</head>
<body>
  <div class="bg-gradient"></div>
  
  <div class="container">
    <!-- Header -->
    <header class="header">
      <div class="logo">
        <div class="logo-icon">📋</div>
        <div>
          <h1>CDC Notice Board</h1>
          <p>IIT Kharagpur Training & Placement</p>
        </div>
      </div>
      <nav class="nav-links">
        <a href="/">🖥️ Monitor Dashboard</a>
        <a href="/notices" class="active">📋 Notice Board</a>
        <a href="/jobs">💼 Job Board</a>
      </nav>
    </header>

    <!-- Stats -->
    <section class="stats-grid" id="statsGrid">
      <div class="stat-card blue">
        <div class="stat-value" id="statTotal">-</div>
        <div class="stat-label">Total Notices</div>
      </div>
      <div class="stat-card purple">
        <div class="stat-value" id="statPlacement">-</div>
        <div class="stat-label">Placement</div>
      </div>
      <div class="stat-card green">
        <div class="stat-value" id="statInternship">-</div>
        <div class="stat-label">Internship</div>
      </div>
      <div class="stat-card orange">
        <div class="stat-value" id="statRecent">-</div>
        <div class="stat-label">Last 24h</div>
      </div>
    </section>

    <!-- Search & Filters -->
    <section class="controls">
      <div class="search-row">
        <div class="search-box">
          <input type="text" id="searchInput" placeholder="Search companies, notices..." autocomplete="off">
        </div>
        <select id="sortSelect">
          <option value="notice_date-DESC">Latest Notice</option>
          <option value="notice_date-ASC">Oldest Notice</option>
          <option value="first_seen-DESC">Recently Added</option>
          <option value="first_seen-ASC">First Added</option>
          <option value="company-ASC">Company (A-Z)</option>
          <option value="company-DESC">Company (Z-A)</option>
        </select>
      </div>
      <div class="filter-row">
        <span class="filter-label">Type:</span>
        <div class="filter-group" id="typeFilters">
          <span class="filter-chip active" data-type="">All</span>
          <span class="filter-chip placement" data-type="PLACEMENT">Placement</span>
          <span class="filter-chip internship" data-type="INTERNSHIP">Internship</span>
        </div>
        <span class="filter-label" style="margin-left: 24px;">Category:</span>
        <select id="categorySelect">
          <option value="">All Categories</option>
        </select>
      </div>
    </section>

    <!-- Notices -->
    <section id="noticesContainer">
      <div class="loading"><div class="spinner"></div></div>
    </section>

    <!-- Pagination -->
    <nav class="pagination" id="pagination"></nav>
  </div>

  <!-- Modal -->
  <div class="modal-overlay" id="modalOverlay" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-header">
        <div>
          <div class="modal-title" id="modalTitle">Notice Title</div>
          <div class="modal-subtitle">
            <span class="notice-type" id="modalType">TYPE</span>
            <span class="notice-category" id="modalCategory">Category</span>
          </div>
        </div>
        <button class="modal-close" onclick="closeModal()">&times;</button>
      </div>
      <div class="modal-body">
        <div class="modal-content-text" id="modalContent">Loading...</div>
      </div>
      <div class="modal-footer">
        <div class="modal-meta" id="modalMeta">Notice Date</div>
        <div class="modal-meta" id="modalSeen">First Seen</div>
      </div>
    </div>
  </div>

  <script>
    // State
    let currentPage = 1;
    let currentType = '';
    let currentCategory = '';
    let currentSearch = '';
    let currentSort = 'notice_date';
    let currentOrder = 'DESC';
    let totalPages = 1;
    let debounceTimer = null;

    // Fetch and render stats
    async function loadStats() {
      try {
        const res = await fetch('/api/notices/stats');
        const stats = await res.json();
        
        document.getElementById('statTotal').textContent = stats.total.toLocaleString();
        document.getElementById('statRecent').textContent = stats.recentCount.toLocaleString();
        
        const placementCount = stats.byType.find(t => t.type === 'PLACEMENT')?.count || 0;
        const internshipCount = stats.byType.find(t => t.type === 'INTERNSHIP')?.count || 0;
        
        document.getElementById('statPlacement').textContent = placementCount.toLocaleString();
        document.getElementById('statInternship').textContent = internshipCount.toLocaleString();
      } catch (err) {
        console.error('Failed to load stats:', err);
      }
    }

    // Fetch and render filter options
    async function loadFilters() {
      try {
        const res = await fetch('/api/notices/filters');
        const filters = await res.json();
        
        const categorySelect = document.getElementById('categorySelect');
        categorySelect.innerHTML = '<option value="">All Categories</option>';
        filters.categories.forEach(cat => {
          const opt = document.createElement('option');
          opt.value = cat;
          opt.textContent = cat;
          categorySelect.appendChild(opt);
        });
      } catch (err) {
        console.error('Failed to load filters:', err);
      }
    }

    // Fetch and render notices
    async function loadNotices() {
      const container = document.getElementById('noticesContainer');
      container.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
      
      try {
        const params = new URLSearchParams({
          page: currentPage,
          limit: 30,
          sortBy: currentSort,
          sortOrder: currentOrder,
        });
        
        if (currentType) params.set('type', currentType);
        if (currentCategory) params.set('category', currentCategory);
        if (currentSearch) params.set('search', currentSearch);
        
        const res = await fetch('/api/notices/browse?' + params);
        const data = await res.json();
        
        totalPages = data.totalPages;
        
        if (data.notices.length === 0) {
          container.innerHTML = '<div class="empty-state"><h3>No notices found</h3><p>Try adjusting your search or filters</p></div>';
          renderPagination(0, 0);
          return;
        }
        
        container.innerHTML = '<div class="notices-container">' + 
          data.notices.map(notice => renderNoticeCard(notice)).join('') + 
        '</div>';
        
        renderPagination(data.page, data.totalPages, data.total);
      } catch (err) {
        console.error('Failed to load notices:', err);
        container.innerHTML = '<div class="empty-state"><h3>Failed to load notices</h3><p>' + err.message + '</p></div>';
      }
    }

    // Render a single notice card
    function renderNoticeCard(notice) {
      const preview = (notice.content || '').substring(0, 120) + (notice.content?.length > 120 ? '...' : '');
      const noticeDate = notice.notice_date ? new Date(notice.notice_date) : null;
      const isNew = noticeDate && (Date.now() - noticeDate.getTime()) < 24 * 60 * 60 * 1000;
      
      return \`
        <article class="notice-card" onclick='showNotice(\${JSON.stringify(notice).replace(/'/g, "&#39;")})'>
          <span class="notice-type \${notice.type}">\${notice.type || 'NOTICE'}</span>
          <div class="notice-content">
            <div class="notice-company">
              \${escapeHtml(notice.company || notice.id)}
              <span class="notice-category">\${escapeHtml(notice.category || 'General')}</span>
            </div>
            <div class="notice-preview">\${escapeHtml(preview)}</div>
          </div>
          <div class="notice-meta">
            <div class="notice-date">\${notice.date_time || ''}</div>
            \${isNew ? '<div class="notice-new-badge">NEW</div>' : ''}
          </div>
        </article>
      \`;
    }

    // Render pagination
    function renderPagination(page, total, totalItems) {
      const pagination = document.getElementById('pagination');
      
      if (total <= 1) {
        pagination.innerHTML = totalItems ? '<span class="page-info">' + totalItems + ' notices</span>' : '';
        return;
      }
      
      let html = '';
      
      // Previous button
      html += '<button class="page-btn" onclick="goToPage(' + (page - 1) + ')" ' + (page <= 1 ? 'disabled' : '') + '>← Prev</button>';
      
      // Page numbers
      const range = 2;
      const showPages = [];
      for (let i = 1; i <= total; i++) {
        if (i === 1 || i === total || (i >= page - range && i <= page + range)) {
          showPages.push(i);
        } else if (showPages[showPages.length - 1] !== '...') {
          showPages.push('...');
        }
      }
      
      showPages.forEach(p => {
        if (p === '...') {
          html += '<span class="page-info">...</span>';
        } else {
          html += '<button class="page-btn ' + (p === page ? 'active' : '') + '" onclick="goToPage(' + p + ')">' + p + '</button>';
        }
      });
      
      // Next button
      html += '<button class="page-btn" onclick="goToPage(' + (page + 1) + ')" ' + (page >= total ? 'disabled' : '') + '>Next →</button>';
      
      // Info
      html += '<span class="page-info">' + totalItems.toLocaleString() + ' notices</span>';
      
      pagination.innerHTML = html;
    }

    function goToPage(page) {
      if (page < 1 || page > totalPages) return;
      currentPage = page;
      loadNotices();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // Show notice modal
    function showNotice(notice) {
      document.getElementById('modalTitle').textContent = notice.company || notice.id;
      document.getElementById('modalType').textContent = notice.type || 'NOTICE';
      document.getElementById('modalType').className = 'notice-type ' + (notice.type || '');
      document.getElementById('modalCategory').textContent = notice.category || 'General';
      document.getElementById('modalContent').textContent = notice.content || 'No content available';
      document.getElementById('modalMeta').textContent = 'Notice: ' + (notice.date_time || 'N/A');
      document.getElementById('modalSeen').textContent = notice.first_seen 
        ? 'First seen: ' + new Date(notice.first_seen).toLocaleString('en-IN')
        : '';
      
      document.getElementById('modalOverlay').classList.add('active');
      document.body.style.overflow = 'hidden';
    }

    function closeModal() {
      document.getElementById('modalOverlay').classList.remove('active');
      document.body.style.overflow = '';
    }

    // Utility functions
    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text || '';
      return div.innerHTML;
    }

    function formatTimeAgo(date) {
      const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
      if (seconds < 60) return 'Just now';
      if (seconds < 3600) return Math.floor(seconds / 60) + 'm ago';
      if (seconds < 86400) return Math.floor(seconds / 3600) + 'h ago';
      if (seconds < 604800) return Math.floor(seconds / 86400) + 'd ago';
      return date.toLocaleDateString('en-IN');
    }

    // Event listeners
    document.getElementById('searchInput').addEventListener('input', (e) => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        currentSearch = e.target.value.trim();
        currentPage = 1;
        loadNotices();
      }, 300);
    });

    document.getElementById('typeFilters').addEventListener('click', (e) => {
      if (!e.target.classList.contains('filter-chip')) return;
      document.querySelectorAll('#typeFilters .filter-chip').forEach(c => c.classList.remove('active'));
      e.target.classList.add('active');
      currentType = e.target.dataset.type;
      currentPage = 1;
      loadNotices();
    });

    document.getElementById('categorySelect').addEventListener('change', (e) => {
      currentCategory = e.target.value;
      currentPage = 1;
      loadNotices();
    });

    document.getElementById('sortSelect').addEventListener('change', (e) => {
      const [sort, order] = e.target.value.split('-');
      currentSort = sort;
      currentOrder = order;
      currentPage = 1;
      loadNotices();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    // Init
    loadStats();
    loadFilters();
    loadNotices();
  </script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

app.listen(config.server.port, () => {
  logger.info(`Dashboard running at http://localhost:${config.server.port}`);

  // Auto-start monitoring if session exists
  if (monitor.auth.hasCookies()) {
    startCron();
    // Run first check immediately
    setTimeout(() => monitor.runOnce(), 3000);
  } else if (config.monitor.autoRelogin) {
    logger.info("No session found — attempting automated login...");
    monitor.auth
      .login()
      .then((success) => {
        if (success) {
          logger.info("Initial automated login successful — starting monitor");
          startCron();
          setTimeout(() => monitor.runOnce(), 3000);
        } else {
          logger.warn(
            "Initial login failed. Use the dashboard Re-login button or run `npm run login`.",
          );
        }
      })
      .catch((err) => {
        logger.warn(
          `Initial login failed: ${err.message}. Use dashboard Re-login button or run \`npm run login\`.`,
        );
      });
  } else {
    logger.warn("No session found. Run `npm run login` to authenticate first.");
  }
});

// Graceful shutdown
process.on("SIGINT", () => {
  logger.info("Shutting down...");
  stopCron();
  db.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  logger.info("Shutting down (SIGTERM)...");
  stopCron();
  db.close();
  process.exit(0);
});
