# Chrome Web Store Listing — CDC Notice & Job Board Monitor

> Last Updated: 2026-10-30

## Store Listing

**Extension Name**
CDC Notice & Job Board Monitor

**Short Description**
Tracks IIT Kharagpur CDC notices and job openings from your ERP, and helps keep the shared CDC Board fresh for classmates.

**Detailed Description**
Follow IIT Kharagpur CDC (Career Development Centre) notices and job openings without refreshing ERP all day.

While you are logged into ERP, the extension keeps an eye on the CDC notice board and the job board for you. It alerts you on your desktop about new notices, new job openings you are eligible for, and resume-upload deadlines closing in 24 hours, 6 hours and 1 hour. You can browse every notice and job, with full job descriptions, eligibility criteria and salary details, and export job listings to Excel.

Connect to the student-run CDC Board website to share notice and job data with classmates. When it is your browser's turn, the extension reads the notice board and your job list from ERP and shares only the postings themselves. The board takes turns between students, so ERP is visited no more often than a single student would.

How to use it:
1. Log into ERP as usual (an auto-login helper such as EasyERP AutoLogin keeps you logged in).
2. Click the extension icon and choose "Connect to CDC Board", then sign in with your @kgpian.iitkgp.ac.in Google account.
3. Leave "Share what I can see" on (popup settings). Alerts arrive on their own; open the board from the popup any time.

Privacy: your ERP password, security answers, OTPs and session cookies never leave your computer. Your roll number and your personal application status are removed before anything is shared. Only notice and job-posting content, which CDC publishes to all students, is uploaded. You can disconnect at any time.

Feedback and issues: see the support contact below.

**Category**
Productivity

**Single Purpose**
Monitors IIT Kharagpur CDC notices and job openings on ERP and shares the postings with the student-run CDC Board.

**Primary Language**
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon | 128×128 PNG | ✅ Ready | icons/icon128.png |
| Screenshot 1 | 1280×800 | ⬜ Not created | |
| Screenshot 2 | 1280×800 | ⬜ Not created | |
| Small Promo Tile | 440×280 | ⬜ Not created | |

### Screenshot Notes
1. The CDC Board jobs page with filters and an expanded job (eligibility chips, description).
2. A desktop notification for a resume deadline, with the popup's "Closing soon" list visible.
Use demo data; blur any roll numbers or names that appear in notices.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| storage | permissions | Saves the notices and jobs you have seen, your alert settings and the connection to the CDC Board on your computer. |
| notifications | permissions | Shows desktop alerts for new CDC notices, new job openings and resume-upload deadlines. |
| alarms | permissions | Schedules the periodic check of the CDC notice and job boards, and the turn-based sharing with the CDC Board. |
| scripting | permissions | Reads the notice and job tables on the ERP pages you open, and fetches ERP pages from an open ERP tab when needed. |
| tabs | permissions | Finds an open ERP tab to read the boards from, and opens the CDC Board when you click an alert. |
| activeTab | permissions | Lets "Inspect notice table" (popup settings, Troubleshooting) read the ERP page you are looking at when you click it. |
| identity | permissions | Signs you in to the CDC Board with your college Google account when you click "Connect to CDC Board". |
| https://erp.iitkgp.ac.in/* | host_permissions | Reads the CDC notice board, job board and job details from IIT Kharagpur ERP while you are logged in. |
| https://cdc-board.vercel.app/* | host_permissions | Shares notice and job postings with the CDC Board and receives alerts from it. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | Yes (Google account name and email, only when connecting) | Yes, to the CDC Board | Restrict the board to IIT Kharagpur students | No |
| Health info | No | No | | No |
| Financial info | No | No | | No |
| Authentication info | No (ERP credentials and cookies never leave the device; the board issues its own revocable key) | No | | No |
| Personal communications | No | No | | No |
| Location | No | No | | No |
| Web history | No | No | | No |
| User activity | No | No | | No |
| Website content | Yes (CDC notice and job-posting content from ERP, with roll number and application status removed) | Yes, to the CDC Board | Show the shared board and send alerts | No |

The CDC Board also records which job postings a connected student's ERP shows them (their eligibility), to send them only relevant job alerts. This is stated in the privacy policy.

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL**
https://cdc-board.vercel.app/privacy (update if the production domain differs)

## Distribution

**Visibility**: Unlisted (share the link with KGP students)
**Regions**: All regions

## Developer Info

**Publisher Name**
Dipesh Goel

**Contact Email**
(to fill in before submission)

**Support URL / Email**
(to fill in)

**Homepage URL**
https://cdc-board.vercel.app

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 3.5 | 2026-10-30 | Reads every job from ERP's job list directly (no script added to the ERP page, which Chrome blocked), so the popup sees all jobs, not just the 20 on screen. Closing soon marks jobs you've applied to (from ERP, kept on your computer) and no longer flags them as urgent. | Draft |
| 3.4 | 2026-10-30 | Shares ERP's own page for recent notices (up to 10 per sync, in one upload) so the board shows notices with their original line breaks; a page that names you is not shared. | Draft |
| 3.3 | 2026-10-30 | Shares each job's ERP listing page (CGPA cut-off, full JD, allowed departments) with your roll number removed; loads the CDC job list even before you open it; reads ERP pages in their own character set. Popup buttons open the CDC Board. | Draft |
| 3.2 | 2026-10-30 | Redesigned popup: CV deadlines closing soon, latest notices, settings on their own screen. Never follows ERP redirects to logout; pauses while you sign in. | Draft |
| 3.1 | 2026-10-30 | Community CDC Board: connect, turn-based sharing, board alerts | Draft |

## Review Notes

### Known Issues / Limitations
- Remove the development `key` from manifest.json before uploading; the store assigns its own extension ID. Add that ID to the site's ALLOWED_EXTENSION_IDS.
- The site URL in sync-config.js and host_permissions must match the deployed CDC Board domain.
- Before wide rollout, consider informing CDC / the placement committee.
