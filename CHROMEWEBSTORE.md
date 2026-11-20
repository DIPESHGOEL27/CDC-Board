# Chrome Web Store — CDC Board: IIT Kharagpur notices & jobs

> Last Updated: 2026-11-20 · extension version 3.11 · developer account: Dipesh Goel
>
> The second extension, EasyERP AutoLogin, has its own guide: `E:\EasyERP AutoLogin\CHROMEWEBSTORE.md`.

Everything you type into the Chrome Web Store Developer Dashboard is below, in the order the dashboard asks for
it. Text inside code blocks is ready to paste as is (the store shows plain text only).

---

## 1. Before you open the dashboard

1. **Logo — done.** The master is `store-assets/logo.png`; the icons in `icons/` were made from it with
   `node scripts/make-icons.mjs store-assets/logo.png` (the 16 and 32 px toolbar icons drop its transparent margin so
   the tile fills them). To change the logo later, replace the master, run that command again, and bump `"version"`
   in `manifest.json` if the current version is already uploaded. The website's favicon and app icons use the same logo.
2. **Privacy policy is live**: open https://cdc-board.vercel.app/privacy and check it has the section "The CDC Board
   Chrome extension" (it ships with the next site deploy).
3. **Build the upload zip**:
   ```
   node scripts/package-extension.mjs
   ```
   It writes `release/cdc-board-iit-kharagpur-notices-jobs-v<version>.zip` with only the 16 files the extension
   uses (never the ERP captures, docs or website in this folder) and removes the development `"key"`.
4. **Test the zip once**: unzip it to a new folder, load that folder at `chrome://extensions` (Developer mode → Load
   unpacked), open ERP's CDC notice board and job list, open the popup, and connect to CDC Board. Then remove this
   test copy.

## 2. Create the item

Dashboard → **Items** → **+ New item** → upload the zip. The item gets its **ID** right away (shown on the item
page). Copy it: you need it in [step 7](#7-after-the-first-upload-do-this-the-same-day).

## 3. Store listing tab

**Name** — comes from the manifest:
```
CDC Board: IIT Kharagpur notices & jobs
```

**Summary** (132 characters max) — also from the manifest:
```
Unofficial helper for IIT Kharagpur students: CDC notices, CV deadlines and job alerts from your ERP, shared on CDC Board.
```

**Description**:
```
See the IIT Kharagpur CDC notices and job openings from your own ERP in one place, with alerts before CV submissions close.

CDC Board is an unofficial, student-made tool. It is not affiliated with IIT Kharagpur or the Career Development Centre, and it only works for students who can sign in to the institute ERP.

WHAT IT DOES
• Closing soon: the CV submissions that close next, with the ones you have already applied to marked, and deadlines that CDC extended or reopened flagged.
• A clearer ERP job list: on ERP's own job page, open jobs you haven't applied to move to the top, closing soonest first, then open ones you applied to, then ones that open later, then closed ones. Rows are coloured by where they stand, and one click switches back to ERP's order.
• Latest notices: new CDC notices as they are posted.
• No pop-ups: alerts for notices, deadlines and forms to fill come from the CDC Board app on your phone or laptop.
• Test rooms: when CDC attaches a room allocation list to a notice, the extension passes it to the CDC Board, which sends each student who saved their roll number there their own room.
• CDC Board website: every notice with its original formatting and attachments, and every job with its full description, CGPA cut-off, selection process, pay and allowed departments, exportable to Excel.

HOW TO USE
1. Sign in to ERP as usual. The extension notices the sign-in and loads the notices and job list on its own.
2. Click the extension icon to see what closes next and the latest notices.
3. To use the CDC Board website and its alerts, open Settings in the popup and connect with your @kgpian.iitkgp.ac.in Google account.

PRIVACY
• Your ERP password, OTPs and session cookies are never read or sent anywhere.
• Your roll number as ERP shows it stays on your computer. Which jobs you applied to goes only to your own CDC Board account, to mark them, skip their reminders and highlight your tests; turn off "Show my applications on the board" to keep it on your computer.
• Only after you connect does the extension share what CDC shows every student: notices and job postings with your roll number and application status removed, and room allocation lists as CDC published them (with every listed student's roll number and room). Turn off "Share what I can see" in Settings to stop sharing.
• No ads, no analytics, nothing sold.
Privacy policy: https://cdc-board.vercel.app/privacy

PERMISSIONS
• "Read and change your data on erp.iitkgp.ac.in": to read the CDC notice board, job list and job pages in your ERP.
• "Read and change your data on cdc-board.vercel.app": to share postings with the CDC Board and receive its alerts after you connect.

SUPPORT
Help and common fixes: https://cdc-board.vercel.app/support
Email: dipeshgoel@kgpian.iitkgp.ac.in
```

**Category**: Productivity → **Workflow & Planning** (if the dashboard shows the older single list, choose
**Productivity**).

**Language**: English.

**Graphics** (all in `store-assets/`, made from sample data with made-up companies):

| Field | File | Size |
|---|---|---|
| Store icon | `icons/icon128.png` | 128×128 |
| Screenshot 1 | `store-assets/screenshot-1-popup.png` | 1280×800 |
| Screenshot 2 | `store-assets/screenshot-2-job-details.png` | 1280×800 |
| Screenshot 3 | `store-assets/screenshot-3-board.png` | 1280×800 |
| Screenshot 4 | `store-assets/screenshot-4-notices.png` | 1280×800 |
| Small promo tile | `store-assets/promo-small-440x280.png` | 440×280 |
| Marquee tile | not needed (only for featured items) | |

**Official URL**: leave empty (it needs a site verified in Search Console; optional).
**Homepage URL**: `https://cdc-board.vercel.app`
**Support URL**: `https://cdc-board.vercel.app/support` (a public help page with the contact email; the store rejects
`mailto:` links here).
**Mature content**: No.

## 4. Privacy tab

**Single purpose**:
```
Shows IIT Kharagpur students the CDC notices and job openings from their own ERP account, and shares those postings with the student-run CDC Board website.
```

**Permission justifications** (one box per permission):

| Permission | Paste this |
|---|---|
| `storage` | `Keeps the CDC notices and job list read from the user's ERP, their settings (check interval) and the connection to the CDC Board on the user's computer, so the popup works without re-reading ERP.` |
| `alarms` | `Runs the periodic check of the CDC notice board and job list at the interval the user picks (5 to 60 minutes), and the scheduled sync with the CDC Board.` |
| `scripting` | `Reads the notice and job tables in the user's open ERP tab (erp.iitkgp.ac.in only) and, when ERP only answers inside that tab, fetches the CDC pages from it.` |
| `identity` | `Opens the CDC Board sign-in window when the user clicks "Connect to CDC Board"; the board returns a revocable key for the user's account.` |
| Host `https://erp.iitkgp.ac.in/*` | `Reads the CDC notice board, the job list, job pages and the room allocation lists attached to notices from IIT Kharagpur's ERP while the user is signed in, refreshing as soon as an ERP page loads so a new sign-in is picked up without a click. The extension works only on this site.` |
| Host `https://cdc-board.vercel.app/*` | `The extension's own website: after the user connects, it uploads the notices and job postings CDC shows every student (with the user's roll number and application status removed) and the room allocation lists CDC attaches to notices (unchanged, as every student gets them), sends the list of jobs the user applied to to their own account (unless they turn that off), checks in, and receives alerts.` |

**Remote code**: **No, I am not using remote code.** (Everything is in the package; the packager refuses remote
scripts, `eval` and obfuscated code.)

**Data usage** — tick these, leave the rest unticked:

| Type | Tick? | What it is |
|---|---|---|
| Personally identifiable information | ✅ | The user's own roll number (kept on the computer, removed from uploads); roll numbers in the room allocation lists CDC publishes to every student, shared with the board so each student gets their room; the user's college Google account, used by the CDC Board website after they connect. |
| Health information | ⬜ | |
| Financial and payment information | ⬜ | |
| Authentication information | ✅ | The CDC Board connection key (not ERP passwords, which are never read). |
| Personal communications | ⬜ | |
| Location | ⬜ | |
| Web history | ⬜ | Only ERP's CDC pages are read, never browsing history. |
| User activity | ✅ | Which jobs the user applied to on ERP, sent to their own CDC Board account only (a setting turns it off); never shown to anyone else. |
| Website content | ✅ | CDC notices, job postings and room allocation lists (PDFs attached to notices) from ERP, shared with the CDC Board after connecting. |

Tick all three certifications: not sold to third parties; not used for unrelated purposes; not used for
creditworthiness or lending.

**Privacy policy URL**: `https://cdc-board.vercel.app/privacy`

## 5. Test instructions tab (if shown) — notes for the reviewer

```
This extension is for students of IIT Kharagpur. Its features need the student's own account on the institute ERP (erp.iitkgp.ac.in), which reviewers can't sign in to. Without one you can still:
1. Open the popup: it shows the "Closing soon" and "Latest notices" lists (empty until ERP has been opened) and the Settings screen (watching on/off, check interval, a link to the board's alerts, "Connect to CDC Board").
2. Visit https://erp.iitkgp.ac.in: the extension's page scripts run only on ERP's CDC pages (Notice.jsp, TPStudent.jsp) and the ERP menu frame that shows them, and only read the notice and job tables.
The CDC Board website (https://cdc-board.vercel.app) only accepts @kgpian.iitkgp.ac.in Google accounts. Screenshots use sample data with made-up companies. The extension never reads ERP passwords, OTPs or cookies, and never follows ERP redirects (which could sign the user out).
```

## 6. Distribution tab

- **Visibility**: **Unlisted** — only people with the link can install it; share it with KGP students. (Public
  makes it searchable; it only helps IIT Kharagpur students either way.)
- **Regions**: All regions.
- **Pricing**: Free.

Then **Submit for review**. Untick "Publish automatically" if you want to choose the moment it goes live. Reviews
usually take from a day to a few weeks; extensions with host permissions take longer.

## 7. After the first upload

Store IDs: **CDC Board** `fcbohknkjejoflcloieplbjocgbijkhf`, **EasyERP AutoLogin** `efoacjhmilkgflfkkknmjbchijlgcbdd`.
Store pages: https://chromewebstore.google.com/detail/fcbohknkjejoflcloieplbjocgbijkhf and
https://chromewebstore.google.com/detail/efoacjhmilkgflfkkknmjbchijlgcbdd (they open once the items are published).

1. **The store build can connect — done in code.** The website always accepts the published CDC Board extension
   (`web/lib/extensions.ts`); `ALLOWED_EXTENSION_IDS` in Vercel only needs your development copy's ID. If the store
   item is ever replaced by a new one, change the ID in that file.
2. **The website links to both store pages**: the Extension page (install steps and an EasyERP card), a dismissible
   EasyERP tip on the Board page, and the support page.
3. **Optional — give your local copy the store's ID**: on the item's **Package** tab, click **View public key**,
   and paste it as `"key"` in `manifest.json`. Your unpacked copy then has the same ID as the store version. The
   packager removes the key from uploads.
4. Once approved, share the store link with students.

## 8. Logo prompt

The current logo (`store-assets/logo.png`) was made with this prompt; keep it for a future redesign.

Design brief: the extension follows the CDC Board site — warm paper `#F7F4EE`, KGP maroon `#8B1E2D`, ink
`#1C1A17`. The wordmark is "CDC·Board" with a maroon middle dot. The icon must read at 16×16 in the toolbar, so: one
bold symbol, two colours, no text.

**Prompt** (works for ChatGPT / DALL·E, Gemini / Imagen, Ideogram; for Midjourney add `--ar 1:1 --style raw`):
```
A flat vector app icon on a 1024×1024 transparent canvas. A rounded square tile with soft corners (about 22% radius), solid deep maroon #8B1E2D, filling the central 82% of the canvas with even empty margin around it. Centered on the tile: a single off-white #F7F4EE notice card, very slightly tilted, pinned at the top by one round pin in warm near-black #1C1A17. On the card, two short thick horizontal bars in maroon suggest lines of text, and in its lower right corner a small solid maroon circle with a white clock hand hints at a deadline. Bold, geometric, minimal, generous negative space, crisp edges, perfectly centred, readable when shrunk to 16 pixels. No letters, no words, no gradients, no shadows, no 3D, no texture, no photorealism, no border around the canvas.
```

**If the result is too detailed at small size**, ask for: "the same icon, simplified: only the tilted card and the
pin, no bars, no clock".

**Check before using it**: square PNG, transparent outside the tile, nothing touching the edges, still
recognisable when you zoom out to a 16-pixel thumbnail. Then run `node scripts/make-icons.mjs logo.png`.

Don't use the IIT Kharagpur logo or crest anywhere: the store rejects listings that use another organisation's
marks without permission.

---

## Store policy notes

- **Name and trademark**: "IIT Kharagpur" is used only to say who the tool is for, with "Unofficial" in the summary
  and description. Keep it that way; never imply it is official.
- **Removed for review in 3.6**: the unused `tabs` and `activeTab` permissions (no more "Read your browsing history"
  warning at install) and the old options page, whose email settings no longer did anything.
- **Screenshots** show sample data only; real CDC postings and pay figures shouldn't appear on a public listing.
- **Rebuilding store images**: the screenshots were rendered from the popup and site with sample data (scratch
  tooling, not in the repo). After a big UI change, take new 1280×800 screenshots with sample data.

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 3.11 | 2026-11-20 | ERP's job list, ordered and coloured: open jobs you haven't applied to first, closing soonest at the top, then open ones you applied to, then ones opening later, then closed ones. Rows closing within 24 hours without an application are red; a bar above the grid counts each group and switches back to ERP's order, and a column you sort by is left alone. Runs on ERP's job page only, in the page itself (Chrome's "world": "MAIN"), using the grid's own data; nothing is sent anywhere. No new permissions. | Draft |
| 3.10 | 2026-11-06 | Test room alerts: when CDC attaches a room allocation list to a notice (usually half an hour before a test), the extension fetches that PDF from ERP and passes it to the CDC Board in the same sync, so students who saved their roll number get their room on their phone. No new permissions. | Draft |
| 3.9 | 2026-11-06 | No more notifications from the extension: after a laptop woke up, a backlog of notices arrived as a pile of alerts and dialogs. Alerts come from the CDC Board app on phone or laptop. Drops the "notifications" permission. | Draft |
| 3.8 | 2026-11-02 | Notices sync again after a new ERP sign-in (ERP's notice list stays empty until its notice page is opened, so the extension now opens it). The popup's refresh button checks ERP and syncs with the CDC Board in one go ("Sync now" is gone), and says when the board's notices are old. New setting, on by default: "Show my applications on the board" sends which jobs ERP shows you applied to, to your own account only. | Draft |
| 3.7 | 2026-11-01 | Picks up an ERP sign-in on its own and refreshes notices and jobs, with no click (it used to wait up to 6 hours after a signed-out check). Desktop alerts 24, 6 and 1 hour before the CV deadline of each job you haven't applied to, skipping jobs you marked Applied or Not interested on the board, and again when CDC extends a deadline. Once connected, the popup shows the CDC Board's latest notices. | Published |
| 3.6 | 2026-10-30 | Store-ready: renamed to "CDC Board: IIT Kharagpur notices & jobs"; new logo and icons; dropped the unused `tabs` and `activeTab` permissions and the old options page; clearer countdowns ("in 1 h", not "in 60 min"). Store ID fcbohknkjejoflcloieplbjocgbijkhf. | Submitted |
| 3.5 | 2026-10-30 | Reads every job from ERP's job list directly (no script added to the ERP page, which Chrome blocked), so the popup sees all jobs, not just the 20 on screen. Closing soon marks jobs you've applied to (from ERP, kept on your computer) and no longer flags them as urgent. | Draft |
| 3.4 | 2026-10-30 | Shares ERP's own page for recent notices (up to 10 per sync, in one upload) so the board shows notices with their original line breaks; a page that names you is not shared. | Draft |
| 3.3 | 2026-10-30 | Shares each job's ERP listing page (CGPA cut-off, full JD, allowed departments) with your roll number removed; loads the CDC job list even before you open it; reads ERP pages in their own character set. Popup buttons open the CDC Board. | Draft |
| 3.2 | 2026-10-30 | Redesigned popup: CV deadlines closing soon, latest notices, settings on their own screen. Never follows ERP redirects to logout; pauses while you sign in. | Draft |
| 3.1 | 2026-10-30 | Community CDC Board: connect, turn-based sharing, board alerts | Draft |

## Review Notes

- Before wide rollout, consider telling CDC / the placement committee.
- If the site moves to another domain, change `sync-config.js`, `host_permissions` and the privacy URL together, and
  bump the version.
