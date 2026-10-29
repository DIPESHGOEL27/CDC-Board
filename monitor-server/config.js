// =============================================================================
// config.js — Centralized configuration from .env
// =============================================================================
require("dotenv").config();
const path = require("path");

// Parse security Q/A pairs from env: "Q1|A1,Q2|A2,Q3|A3"
function parseSecurityQA(envStr) {
  if (!envStr) return [];
  return envStr.split(",").map((pair) => {
    const [question, answer] = pair.split("|").map((s) => s.trim());
    return { question: question || "", answer: answer || "" };
  });
}

const config = {
  erp: {
    rollno: process.env.ERP_ROLLNO || "22NA30011",
    password: process.env.ERP_PASSWORD || "",
    securityQA: parseSecurityQA(process.env.ERP_SECURITY_QA),
    baseUrl: "https://erp.iitkgp.ac.in",
    loginUrl: "https://erp.iitkgp.ac.in/SSOAdministration/login.htm",
    noticePageUrl: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp",
    noticeApiUrl:
      "https://erp.iitkgp.ac.in/TrainingPlacementSSO/ERPMonitoring.htm",
    jobPageUrl: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/TPStudent.jsp",
  },

  imap: {
    host: process.env.IMAP_HOST || "imap.gmail.com",
    port: parseInt(process.env.IMAP_PORT || "993", 10),
    user: process.env.IMAP_USER || "",
    pass: process.env.IMAP_PASS || "",
    otpSender: process.env.OTP_SENDER || "erpkgp@adm.iitkgp.ac.in",
  },

  smtp: {
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: parseInt(process.env.SMTP_PORT || "587", 10),
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
  },

  alert: {
    email: process.env.ALERT_EMAIL || "",
    // Hours before a deadline to send alerts (sorted descending)
    deadlineHours: (process.env.DEADLINE_ALERT_HOURS || "24,6,1")
      .split(",")
      .map(Number)
      .sort((a, b) => b - a),
  },

  monitor: {
    intervalMinutes: parseInt(process.env.CHECK_INTERVAL_MINUTES || "5", 10),
    autoRelogin: process.env.AUTO_RELOGIN !== "false", // default true
  },

  browser: {
    headless: process.env.HEADLESS !== "false", // default true
  },

  paths: {
    cookieFile: path.resolve(process.env.COOKIE_FILE || "./data/cookies.json"),
    dbFile: path.resolve(process.env.DB_FILE || "./data/monitor.db"),
    dataDir: path.resolve("./data"),
  },

  server: {
    port: parseInt(process.env.PORT || "3000", 10),
  },
};

module.exports = config;
