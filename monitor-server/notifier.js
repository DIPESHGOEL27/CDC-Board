// =============================================================================
// notifier.js — Email notifications via Nodemailer SMTP
// =============================================================================
const nodemailer = require("nodemailer");
const config = require("./config");
const logger = require("./logger");

class Notifier {
  constructor() {
    this.transporter = null;
    this._init();
  }

  _init() {
    if (!config.smtp.user || !config.smtp.pass) {
      logger.warn("SMTP credentials not configured — email alerts disabled.");
      return;
    }

    this.transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: {
        user: config.smtp.user,
        pass: config.smtp.pass,
      },
    });

    logger.info(
      `SMTP transport ready (${config.smtp.host}:${config.smtp.port})`,
    );
  }

  // ---------------------------------------------------------------------------
  // Send raw email
  // ---------------------------------------------------------------------------

  async _send(subject, html, text) {
    if (!this.transporter) {
      logger.warn("Cannot send email — SMTP not configured");
      return false;
    }

    try {
      const info = await this.transporter.sendMail({
        from: `"CDC Monitor" <${config.smtp.user}>`,
        to: config.alert.email,
        subject,
        text,
        html,
      });
      logger.info(`Email sent: ${subject} — messageId: ${info.messageId}`);
      return true;
    } catch (err) {
      logger.error(`Failed to send email "${subject}":`, err.message);
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // New Notice Alert
  // ---------------------------------------------------------------------------

  async sendNewNoticeAlert(notices) {
    if (!notices.length) return;

    const count = notices.length;
    const subject = `🔔 [CDC] ${count} New Notice${count > 1 ? "s" : ""} on Notice Board`;

    const rows = notices
      .map(
        (n) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #eee;"><b>${n.company || n.title || "—"}</b></td>
        <td style="padding:8px;border-bottom:1px solid #eee;">${n.type || ""}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;">${n.category || ""}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;">${n.dateTime || ""}</td>
      </tr>`,
      )
      .join("");

    const details = notices
      .map(
        (n) => `
      <div style="background:#f8f9fa;padding:12px;margin:10px 0;border-left:4px solid #007bff;border-radius:4px;">
        <h3 style="margin:0 0 6px;">${n.company || n.title || "—"}</h3>
        <p style="margin:0;color:#555;font-size:13px;">${n.type} · ${n.category} · ${n.dateTime}</p>
        <p style="margin:8px 0 0;font-size:14px;">${truncate(n.content, 500)}</p>
        ${n.year && n.id ? `<a href="https://erp.iitkgp.ac.in/TrainingPlacementSSO/ShowContent.jsp?year=${n.year}&id=${n.id}" style="font-size:13px;">View Notice →</a>` : ""}
      </div>`,
      )
      .join("");

    const html = `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family:Arial,sans-serif;max-width:700px;margin:0 auto;padding:20px;">
  <div style="background:linear-gradient(135deg,#007bff,#6610f2);color:white;padding:20px;border-radius:10px 10px 0 0;text-align:center;">
    <h1 style="margin:0;">🔔 New CDC Notice${count > 1 ? "s" : ""}</h1>
    <p style="margin:5px 0 0;opacity:0.9;">${count} new notice${count > 1 ? "s" : ""} detected at ${new Date().toLocaleString("en-IN")}</p>
  </div>

  <div style="padding:20px;background:#fff;border:1px solid #ddd;">
    <table style="width:100%;border-collapse:collapse;">
      <thead>
        <tr style="background:#f1f3f5;">
          <th style="padding:8px;text-align:left;">Company</th>
          <th style="padding:8px;text-align:left;">Type</th>
          <th style="padding:8px;text-align:left;">Category</th>
          <th style="padding:8px;text-align:left;">Date</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <hr style="margin:20px 0;border:none;border-top:1px solid #e0e0e0;">
    <h2 style="font-size:16px;">Notice Details</h2>
    ${details}
  </div>

  <div style="background:#333;color:#aaa;padding:12px;border-radius:0 0 10px 10px;text-align:center;font-size:12px;">
    CDC Notice Monitor · Automated Alert · ${new Date().toISOString()}
  </div>
</body></html>`;

    const text = notices
      .map(
        (n) =>
          `[${n.type}] ${n.company || n.title} — ${n.category} — ${n.dateTime}\n${truncate(n.content, 300)}\n`,
      )
      .join("\n---\n");

    return this._send(subject, html, text);
  }

  // ---------------------------------------------------------------------------
  // Deadline Approaching Alert
  // ---------------------------------------------------------------------------

  async sendDeadlineAlert(job, hoursRemaining) {
    const hrs = Math.round(hoursRemaining);
    const urgency = hrs <= 1 ? "🚨 URGENT" : hrs <= 6 ? "⚠️" : "⏰";
    const subject = `${urgency} [CDC] Resume deadline in ~${hrs}h — ${job.company || "Unknown"}`;

    const html = `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;">
  <div style="background:${hrs <= 1 ? "#dc3545" : hrs <= 6 ? "#fd7e14" : "#ffc107"};color:${hrs <= 6 ? "white" : "#333"};padding:20px;border-radius:10px 10px 0 0;text-align:center;">
    <h1 style="margin:0;">${urgency} Deadline Approaching!</h1>
    <p style="margin:5px 0 0;">~${hrs} hour${hrs !== 1 ? "s" : ""} remaining</p>
  </div>

  <div style="padding:20px;background:#fff;border:1px solid #ddd;">
    <table style="width:100%;">
      <tr><td style="padding:6px;font-weight:bold;">Company</td><td style="padding:6px;">${job.company || "—"}</td></tr>
      <tr><td style="padding:6px;font-weight:bold;">Profile</td><td style="padding:6px;">${job.profile || "—"}</td></tr>
      <tr><td style="padding:6px;font-weight:bold;">Type</td><td style="padding:6px;">${job.type || "—"}</td></tr>
      <tr><td style="padding:6px;font-weight:bold;">Deadline</td><td style="padding:6px;color:${hrs <= 6 ? "#dc3545" : "#333"};font-weight:bold;">${job.raw_deadline || job.deadline || "—"}</td></tr>
    </table>

    <div style="margin-top:16px;padding:12px;background:#fff3cd;border-radius:6px;text-align:center;">
      <b>⏳ Don't forget to upload your resume before the deadline!</b>
    </div>
  </div>

  <div style="background:#333;color:#aaa;padding:12px;border-radius:0 0 10px 10px;text-align:center;font-size:12px;">
    CDC Notice Monitor · Deadline Alert · ${new Date().toISOString()}
  </div>
</body></html>`;

    const text = `DEADLINE ALERT — ~${hrs} hours remaining!\n\nCompany: ${job.company}\nProfile: ${job.profile}\nDeadline: ${job.raw_deadline || job.deadline}\n\nUpload your resume ASAP!`;

    return this._send(subject, html, text);
  }

  // ---------------------------------------------------------------------------
  // Session Expired Alert
  // ---------------------------------------------------------------------------

  async sendSessionExpiredAlert() {
    const subject = "🔑 [CDC Monitor] Session Expired — Re-login Required";

    const html = `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;">
  <div style="background:#dc3545;color:white;padding:20px;border-radius:10px 10px 0 0;text-align:center;">
    <h1 style="margin:0;">🔑 Session Expired</h1>
    <p style="margin:5px 0 0;">The CDC Monitor needs you to log in again</p>
  </div>

  <div style="padding:20px;background:#fff;border:1px solid #ddd;">
    <p>Your ERP session has expired. The monitor cannot fetch new notices until you re-authenticate.</p>

    <h3>How to fix:</h3>
    <ol>
      <li>SSH into your VM (or open terminal on your machine)</li>
      <li>Run: <code>cd monitor-server && npm run login</code></li>
      <li>Complete OTP verification in the opened browser</li>
      <li>The monitor will resume automatically</li>
    </ol>

    <p>Or visit the status dashboard at <code>http://your-vm-ip:${config.server.port}</code></p>
  </div>

  <div style="background:#333;color:#aaa;padding:12px;border-radius:0 0 10px 10px;text-align:center;font-size:12px;">
    CDC Notice Monitor · Session Alert · ${new Date().toISOString()}
  </div>
</body></html>`;

    return this._send(
      subject,
      html,
      "CDC Monitor: Session expired. Run `npm run login` to re-authenticate.",
    );
  }

  // ---------------------------------------------------------------------------
  // Test email
  // ---------------------------------------------------------------------------

  async sendTestEmail() {
    const subject = "✅ [CDC Monitor] Test Email — Connection Working";
    const html = `<h2>✅ CDC Monitor Email Test</h2><p>If you received this, your SMTP configuration is correct!</p><p>Sent at: ${new Date().toLocaleString("en-IN")}</p>`;
    return this._send(
      subject,
      html,
      "CDC Monitor test email — SMTP is working.",
    );
  }
}

// --- Helper ---
function truncate(str, len) {
  if (!str) return "";
  return str.length > len ? str.substring(0, len) + "…" : str;
}

// --- CLI: `node notifier.js --test` ---
if (require.main === module) {
  const notifier = new Notifier();
  notifier
    .sendTestEmail()
    .then((ok) => {
      console.log(ok ? "✅ Test email sent!" : "❌ Failed to send test email");
      process.exit(ok ? 0 : 1);
    })
    .catch((err) => {
      console.error("Error:", err.message);
      process.exit(1);
    });
}

module.exports = Notifier;
