# CDC Notice Board Monitor — Headless Server

A Node.js server that monitors IIT KGP's CDC notice board using Puppeteer for session management and sends email alerts for new notices and approaching resume upload deadlines.

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    monitor-server                        │
│                                                         │
│  ┌────────┐     ┌──────────┐     ┌───────────┐         │
│  │ auth.js│────▶│monitor.js│────▶│notifier.js│──▶ SMTP │
│  │(Puppet.)│    │(XML parse)│    │(Nodemailer)│         │
│  └────┬───┘     └────┬─────┘     └───────────┘         │
│       │              │                                   │
│     cookies      ┌───▼──┐     ┌──────────┐             │
│     (.json)      │ db.js│     │ server.js│──▶ :3000     │
│                  │(SQLite)│    │(Express) │  Dashboard   │
│                  └───────┘    └──────────┘              │
└─────────────────────────────────────────────────────────┘
```

## Quick Start

### 1. Install

```bash
cd monitor-server
npm install
```

### 2. Configure

```bash
cp .env.example .env
# Edit .env with your credentials:
#   - ERP_ROLLNO, ERP_PASSWORD
#   - SMTP_HOST, SMTP_USER, SMTP_PASS (Gmail App Password)
#   - ALERT_EMAIL
```

**Gmail App Password setup:**

1. Enable 2FA on your Google Account
2. Go to https://myaccount.google.com/apppasswords
3. Generate an app password for "Mail"
4. Use that 16-char password as `SMTP_PASS`

### 3. Authenticate

The ERP uses OTP-based 2FA, so you need to log in manually once:

```bash
npm run login
```

This opens a Chromium window. Log in normally (enter rollno, password, OTP). Once you reach the dashboard, cookies are saved automatically. The window closes and you're done.

### 4. Test Email

```bash
npm run test-email
```

### 5. Start the Monitor

```bash
npm start
```

Open http://localhost:3000 for the status dashboard.

## What It Does

| Feature                | Description                                                                 |
| ---------------------- | --------------------------------------------------------------------------- |
| **New Notice Alerts**  | Checks CDC notice board every 5 min. Emails you when new notices appear.    |
| **Deadline Alerts**    | Parses notice content for dates. Alerts at 24h, 6h, and 1h before deadline. |
| **Session Management** | Saves ERP cookies, reuses them. Emails you when session expires.            |
| **Dashboard**          | Web UI at `:3000` showing status, recent notices, upcoming deadlines.       |
| **Persistent Storage** | SQLite DB tracks all notices + which alerts were sent (no duplicates).      |

## Deployment on a VM

### Option A: Docker (recommended)

```bash
# On your VM
git clone <repo> && cd monitor-server
cp .env.example .env && nano .env

# First-time login (needs a display — use X11 forwarding or VNC):
npm install && npm run login

# Then run with Docker:
docker compose up -d

# Dashboard at http://your-vm-ip:3000
```

### Option B: PM2

```bash
npm install -g pm2
npm install
npm run login   # authenticate first

pm2 start ecosystem.config.js
pm2 save
pm2 startup     # auto-start on boot
```

### Option C: systemd

```bash
sudo cp cdc-monitor.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable cdc-monitor
sudo systemctl start cdc-monitor

# Check logs:
sudo journalctl -u cdc-monitor -f
```

## Re-authentication

When the ERP session expires (typically every few hours), the monitor:

1. Detects the expired session (API returns login page instead of XML)
2. Emails you: "Session expired — please re-login"
3. Pauses monitoring until you run `npm run login` again

**Tip:** On a VM without a display, use SSH X11 forwarding:

```bash
ssh -X user@your-vm
cd monitor-server && npm run login
```

## API Endpoints

| Method | Path                      | Description             |
| ------ | ------------------------- | ----------------------- |
| GET    | `/`                       | Status dashboard (HTML) |
| GET    | `/api/status`             | JSON status             |
| POST   | `/api/check`              | Trigger manual check    |
| POST   | `/api/monitor/start`      | Start cron scheduler    |
| POST   | `/api/monitor/stop`       | Stop cron scheduler     |
| GET    | `/api/session`            | Verify session validity |
| GET    | `/api/notices?limit=50`   | Recent notices          |
| GET    | `/api/deadlines?hours=48` | Upcoming deadlines      |
| POST   | `/api/test-email`         | Send test email         |

## Configuration (.env)

| Variable                 | Default          | Description                      |
| ------------------------ | ---------------- | -------------------------------- |
| `ERP_ROLLNO`             | —                | Your roll number                 |
| `SMTP_HOST`              | `smtp.gmail.com` | SMTP server                      |
| `SMTP_PORT`              | `587`            | SMTP port                        |
| `SMTP_USER`              | —                | SMTP username (your email)       |
| `SMTP_PASS`              | —                | SMTP password (app password)     |
| `ALERT_EMAIL`            | —                | Where to send alerts             |
| `CHECK_INTERVAL_MINUTES` | `5`              | Check frequency                  |
| `DEADLINE_ALERT_HOURS`   | `24,6,1`         | Alert thresholds before deadline |
| `PORT`                   | `3000`           | Dashboard port                   |
| `HEADLESS`               | `true`           | Run Puppeteer headless           |

## Files

```
monitor-server/
├── server.js           # Express server + cron scheduler + dashboard
├── monitor.js          # Core monitoring: fetch, parse, diff, deadlines
├── auth.js             # Puppeteer login + cookie management
├── notifier.js         # Nodemailer email notifications
├── db.js               # SQLite database layer
├── config.js           # .env configuration loader
├── logger.js           # Winston logging
├── package.json
├── .env.example
├── Dockerfile
├── docker-compose.yml
├── ecosystem.config.js # PM2 config
├── cdc-monitor.service # systemd unit file
└── data/               # Auto-created: cookies.json, monitor.db, logs
```
