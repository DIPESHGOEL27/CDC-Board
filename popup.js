// Toolbar popup: what's closing soon, the latest notices, and settings. All text from ERP goes through textContent.
(() => {
  const $ = (id) => document.getElementById(id);
  const DEFAULT_BOARD_URL = "https://cdc-board.vercel.app";
  const STATUS_TIMEOUT_MS = 8000; // quick reads only; checks and syncs may legitimately take longer
  // From 2025-26 data: a median of 4 deadlines open at once in peak season, and CV windows that typically
  // close within a day of opening, so "urgent" means under 6 h (under 24 h would flag most of the list).
  const CLOSING_LIMIT = 5;
  const NOTICE_LIMIT = 3;
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const URGENT_MS = 6 * HOUR;
  const NOTICES_STALE_MS = 3 * HOUR; // the board's notice list older than this is worth saying

  let boardUrl = DEFAULT_BOARD_URL;

  /** Message to the service worker; resolves null on error, or after timeoutMs when given. */
  function send(action, extra = {}, timeoutMs = 0) {
    const reply = chrome.runtime.sendMessage({ action, ...extra }).catch(() => null);
    if (!timeoutMs) return reply;
    return Promise.race([reply, new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))]);
  }

  let toastTimer = 0;
  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // ---------- time (ERP times are IST) ----------

  function istDate(y, mo, d, h = "00", mi = "00") {
    const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:00+05:30`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  /** Job windows: "YYYY-MM-DD HH:MM". */
  function parseJobTime(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/.exec(String(text || "").trim());
    return m ? istDate(m[1], m[2], m[3], m[4], m[5]) : null;
  }

  /** Notices: "DD-MM-YYYY HH:MM". */
  function parseNoticeTime(text) {
    const m = /^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/.exec(String(text || "").trim());
    return m ? istDate(m[3], m[2], m[1], m[4], m[5]) : null;
  }

  const dayMonth = (date) => date.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const clock = (date) => date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

  function untilText(ms) {
    // Round once, then pick the unit: just under an hour reads "in 1 h", not "in 60 min".
    const minutes = Math.max(1, Math.round(ms / 60000));
    if (minutes < 60) return `in ${minutes} min`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `in ${hours} h`;
    const days = Math.round(hours / 24);
    return `in ${days} day${days === 1 ? "" : "s"}`;
  }

  /** "3 min ago", "Yesterday", "27 Oct"; inSentence gives "yesterday" and "on 27 Oct". */
  function agoText(date, inSentence = false) {
    const ms = Date.now() - date.getTime();
    const minutes = Math.max(1, Math.round(ms / 60000));
    if (minutes < 60) return `${minutes} min ago`;
    if (Math.round(minutes / 60) < 24) return `${Math.round(minutes / 60)} h ago`;
    if (ms < 2 * DAY) return inSentence ? "yesterday" : "Yesterday";
    return inSentence ? `on ${dayMonth(date)}` : dayMonth(date);
  }

  // ---------- rendering ----------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /** tags: [{ text, tone }] with tone "ok" (green), "warn" (maroon) or "note" (neutral). */
  function listItem({ title, sub, when, whenSmall, urgent, tags = [], onOpen }) {
    const li = el("li");
    const button = el("button", "item");
    button.type = "button";
    const titleEl = el("span", "item-title");
    titleEl.appendChild(el("span", "item-name", title)); // the name truncates; tags never do
    for (const tag of tags) titleEl.appendChild(el("span", `tag ${tag.tone}`, tag.text));
    const whenEl = el("span", `item-when${urgent ? " urgent" : ""}`, when);
    if (whenSmall) whenEl.appendChild(el("small", null, whenSmall));
    button.append(titleEl, whenEl, el("span", "item-sub", sub || ""));
    button.addEventListener("click", onOpen);
    li.appendChild(button);
    return li;
  }

  function showEmpty(list, message) {
    list.replaceChildren(el("li", "empty", message));
  }

  /** Pages on the CDC Board website (the old in-extension notices page no longer has data). */
  function openBoard(path = "") {
    chrome.tabs.create({ url: `${boardUrl}${path}` });
  }

  const openCompanyNotices = (company) => () => openBoard(`/notices?q=${encodeURIComponent(company)}`);

  /**
   * Open CV submissions: the job grid first (its end time follows extensions), then deadlines read from notices
   * for companies the grid doesn't have yet.
   */
  function openSubmissions(jobsById, noticesById, now) {
    const byKey = new Map(
      NoticeInsights.latestDeadlines(Object.values(noticesById || {}))
        .filter((d) => d.at.getTime() > now)
        .map((d) => [d.key, d]),
    );
    const rows = Object.values(jobsById || {}).map((job) => {
      const company = job.company || job.companyName || "Company";
      return {
        job,
        company,
        key: NoticeInsights.normalizeCompany(company),
        start: parseJobTime(job.resumeStartDate),
        end: parseJobTime(job.resumeEndDate),
      };
    });
    const latestGridEnd = new Map();
    for (const r of rows) {
      if (r.end && r.end > (latestGridEnd.get(r.key) || 0)) latestGridEnd.set(r.key, r.end);
    }

    const fromGrid = rows
      .filter(({ start, end }) => end && end.getTime() > now && (!start || start.getTime() <= now))
      .map(({ job, company, key, end }) => {
        const notice = byKey.get(key);
        // A later extension notice means this saved grid row is out of date; a matching one confirms it.
        const later = Boolean(notice && notice.extended && notice.at > end);
        const same = Boolean(notice && notice.extended && Math.abs(notice.at - end) <= HOUR);
        const link = String(job.moreDetailsLink || "");
        return {
          key,
          company,
          sub: job.designation || "",
          end: later ? notice.at : end,
          applied: Boolean(job.hasApplied),
          extended: later || same,
          open: link.startsWith("https://erp.iitkgp.ac.in/") ? () => chrome.tabs.create({ url: link }) : () => openBoard("/jobs"),
        };
      });
    const openKeys = new Set(fromGrid.map((s) => s.key));
    // Notices fill in companies the job grid doesn't have, or whose saved grid deadline the notice has since moved.
    const fromNotices = [...byKey.values()]
      .filter((d) => !openKeys.has(d.key) && (!latestGridEnd.has(d.key) || d.at > latestGridEnd.get(d.key)))
      .map((d) => ({
        key: d.key,
        company: d.company,
        sub: "From a CDC notice",
        end: d.at,
        applied: false,
        extended: d.extended,
        reopened: d.change === "reopened",
        open: openCompanyNotices(d.company),
      }));
    return [...fromGrid, ...fromNotices].sort((a, b) => a.end - b.end);
  }

  function renderClosing(jobsById, noticesById) {
    const list = $("closing");
    if (!Object.keys(jobsById || {}).length && !Object.keys(noticesById || {}).length) {
      showEmpty(list, "Nothing loaded yet. Sign in to ERP and it loads on its own.");
      return;
    }
    const now = Date.now();
    const allOpen = openSubmissions(jobsById, noticesById, now);
    const open = allOpen.slice(0, CLOSING_LIMIT);
    if (!open.length) {
      showEmpty(list, "No CV submissions are open right now.");
      return;
    }
    list.replaceChildren(
      ...open.map((s) => {
        const left = s.end.getTime() - now;
        const tags = [];
        if (s.extended) tags.push({ text: "Extended", tone: "note" });
        else if (s.reopened) tags.push({ text: "Reopened", tone: "note" });
        if (s.applied) tags.push({ text: "Applied", tone: "ok" });
        return listItem({
          title: s.company,
          sub: s.sub,
          when: untilText(left),
          whenSmall: `${dayMonth(s.end)}, ${clock(s.end)}`,
          urgent: left < URGENT_MS && !s.applied, // nothing left to do once applied
          tags,
          onOpen: s.open,
        });
      }),
    );
    const more = allOpen.length - open.length;
    if (more > 0) {
      const button = el("button", "more", `${more} more open`);
      button.type = "button";
      button.addEventListener("click", () => openBoard("/jobs"));
      list.appendChild(el("li")).appendChild(button);
    }
  }

  function renderNotices(noticesById) {
    const list = $("notices");
    const latest = Object.values(noticesById || {})
      .map((notice) => ({ notice, at: parseNoticeTime(notice.dateTime) }))
      .filter(({ at }) => at)
      .sort((a, b) => b.at - a.at)
      .slice(0, NOTICE_LIMIT);
    if (!latest.length) {
      showEmpty(list, "No notices yet. They appear on their own once you're signed in to ERP.");
      return;
    }
    list.replaceChildren(
      ...latest.map(({ notice, at }) => {
        const change = NoticeInsights.detectChange(notice.content);
        return listItem({
          title: notice.company || notice.title || "Notice",
          sub: `${notice.category || "Notice"}${/intern/i.test(notice.type || "") ? " (internship)" : ""}`,
          when: agoText(at),
          tags: change ? [CHANGE_TAGS[change]] : [],
          onOpen: openCompanyNotices(notice.company || ""),
        });
      }),
    );
  }

  // Changes that can make you miss something are maroon; the rest are neutral.
  const CHANGE_TAGS = {
    cancelled: { text: "Cancelled", tone: "warn" },
    postponed: { text: "Postponed", tone: "warn" },
    rescheduled: { text: "Rescheduled", tone: "warn" },
    reopened: { text: "Reopened", tone: "note" },
    extended: { text: "Extended", tone: "note" },
    revised: { text: "Revised", tone: "note" },
  };

  function setStatus(state, message) {
    $("status").dataset.state = state;
    $("statusText").textContent = message;
  }

  function renderStatus(status, lastCheck, sync, boardNotices) {
    if (!status) {
      setStatus("attention", "The extension isn't responding. Reload it from chrome://extensions.");
      return;
    }
    // Connected: the latest sync says whether ERP is signed in (the local check doesn't run then, so its last
    // result can be days old). The extension picks up a new ERP sign-in by itself.
    if (sync && sync.connected) {
      if (sync.noSessionStreak > 0) {
        setStatus("attention", "Not signed in to ERP. Sign in and it updates on its own.");
        return;
      }
      const when = sync.lastSiteContactAt ? ` ${agoText(new Date(sync.lastSiteContactAt), true)}` : "";
      const updated = boardNotices && boardNotices.updatedAt ? new Date(boardNotices.updatedAt) : null;
      if (updated && Date.now() - updated.getTime() > NOTICES_STALE_MS) {
        setStatus("attention", `Synced with the CDC Board${when}, but its notices were last updated ${agoText(updated, true)}.`);
        return;
      }
      setStatus("on", `Synced with the CDC Board${when}.`);
      return;
    }
    if (lastCheck && lastCheck.result === "no_session") {
      setStatus("attention", "Not signed in to ERP. Sign in and it updates on its own.");
      return;
    }
    if (!status.isMonitoring) {
      setStatus("off", "Not watching for new notices. Turn it on in settings.");
      return;
    }
    const checked = lastCheck ? ` Last checked ${agoText(new Date(lastCheck.at), true)}.` : "";
    setStatus("on", `Watching ERP.${checked}`);
  }

  function renderSettings(status, sync) {
    if (status) {
      $("watching").checked = Boolean(status.isMonitoring);
      $("alerts").checked = status.browserAlertsEnabled !== false;
      const minutes = String(Math.round(status.refreshIntervalMinutes || 5));
      const select = $("interval");
      if (![...select.options].some((o) => o.value === minutes)) {
        select.add(new Option(`${minutes} minute${minutes === "1" ? "" : "s"}`, minutes));
      }
      select.value = minutes;
    }

    const connected = Boolean(sync && sync.connected);
    boardUrl = (sync && sync.siteUrl) || DEFAULT_BOARD_URL;
    $("boardStatus").textContent = connected
      ? `Connected. You've shared ${sync.contributions || 0} update${sync.contributions === 1 ? "" : "s"}.` +
        (sync.lastResult ? ` Last sync: ${sync.lastResult}.` : "")
      : "Not connected. Connecting lets you read the board on your phone and get alerts there.";
    $("shareRow").hidden = !connected;
    $("share").checked = Boolean(sync && sync.contributor !== false);
    $("appliedRow").hidden = !connected;
    $("shareApplied").checked = !(sync && sync.shareApplied === false);
    $("connect").hidden = connected;
    $("disconnect").hidden = !connected;
    renderNoticeGridNote(connected && sync.lastNoticeGrid);
    $("connectCallout").hidden = connected || localStorage.getItem("connectCalloutDismissed") === "1";
  }

  // What ERP answered the last time this browser read its notice board for the CDC Board.
  const GRID_ANSWERS = {
    notices_grid: "it worked",
    empty_grid: "ERP sent an empty list even after its notice page was opened",
    no_session: "ERP wasn't signed in",
  };
  function renderNoticeGridNote(last) {
    const note = $("noticeGridNote");
    note.hidden = !last;
    if (last) {
      const answer = GRID_ANSWERS[last.kind] || "ERP sent an unexpected page";
      note.textContent = `Last read ERP's notice board for the CDC Board ${agoText(new Date(last.at))}: ${answer}.`;
    }
  }

  async function load() {
    const [status, sync, data] = await Promise.all([
      send("getStatus", {}, STATUS_TIMEOUT_MS),
      send("cdcSyncStatus", {}, STATUS_TIMEOUT_MS),
      chrome.storage.local.get(["lastNotices", "boardNotices", "jobs", "lastCheck"]),
    ]);
    // Connected, the board is the notice source; the extension's own notice list isn't refreshed then.
    const fromBoard = sync && sync.connected && data.boardNotices && data.boardNotices.items.length;
    const notices = fromBoard ? Object.fromEntries(data.boardNotices.items.map((n, i) => [n.id || i, n])) : data.lastNotices;
    renderStatus(status, data.lastCheck, sync, data.boardNotices);
    renderClosing(data.jobs, notices);
    renderNotices(notices);
    renderSettings(status, sync);
  }

  // ---------- actions ----------

  /** Runs a background action from a control, keeping it disabled until done. */
  async function run(control, action, extra, done) {
    const hadFocus = document.activeElement === control; // disabling a control drops its focus
    control.disabled = true;
    try {
      const reply = await send(action, extra);
      if (!reply || reply.success === false || reply.error) {
        toast(reply && reply.error ? reply.error : "Couldn't finish. Try again in a moment.");
        return null;
      }
      if (done) toast(typeof done === "function" ? done(reply) : done);
      return reply;
    } finally {
      control.disabled = false;
      await load();
      if (hadFocus) control.focus();
    }
  }

  function showView(id) {
    $("home").hidden = id !== "home";
    $("settings").hidden = id !== "settings";
    (id === "settings" ? $("closeSettings") : $("openSettings")).focus();
  }

  /** Connected: read ERP and sync with the board now. Not connected: check ERP from this browser. */
  async function checkNow() {
    const button = $("checkNow");
    button.setAttribute("aria-busy", "true");
    try {
      const sync = await send("cdcSyncStatus", {}, STATUS_TIMEOUT_MS);
      if (sync && sync.connected) await run(button, "cdcSyncRunNow", {}, (r) => r.lastResult || "Synced with the CDC Board.");
      else await run(button, "checkNow", {}, "Checked ERP.");
    } finally {
      button.removeAttribute("aria-busy");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("checkNow").addEventListener("click", checkNow);
    $("openSettings").addEventListener("click", () => showView("settings"));
    $("closeSettings").addEventListener("click", () => showView("home"));
    $("openJobs").addEventListener("click", () => openBoard("/jobs"));
    $("openNotices").addEventListener("click", () => openBoard("/notices"));

    $("watching").addEventListener("change", (e) =>
      run(e.currentTarget, e.currentTarget.checked ? "startMonitoring" : "stopMonitoring", {}, () =>
        $("watching").checked ? "Watching for new notices." : "Stopped watching.",
      ),
    );
    $("interval").addEventListener("change", (e) =>
      run(e.currentTarget, "setInterval", { minutes: Number(e.currentTarget.value) }, "Check interval saved."),
    );
    $("alerts").addEventListener("change", (e) => {
      const enabled = e.currentTarget.checked; // the service worker saves it; the popup only asks
      run(e.currentTarget, "setBrowserAlerts", { enabled }, enabled ? "Desktop alerts on." : "Desktop alerts off.");
    });

    const connect = (e) => run(e.currentTarget, "cdcSyncConnect", {}, "Connected to the CDC Board.");
    $("connect").addEventListener("click", connect);
    $("connectFromHome").addEventListener("click", connect);
    $("dismissConnect").addEventListener("click", () => {
      localStorage.setItem("connectCalloutDismissed", "1");
      $("connectCallout").hidden = true;
      $("openJobs").focus(); // the focused button just disappeared
    });
    $("shareApplied").addEventListener("change", (e) =>
      run(e.currentTarget, "cdcSyncSetShareApplied", { enabled: e.currentTarget.checked }, () =>
        $("shareApplied").checked ? "Your applications show on the board." : "Your applications were removed from the board.",
      ),
    );
    $("disconnect").addEventListener("click", (e) => run(e.currentTarget, "cdcSyncDisconnect", {}, "Disconnected."));
    $("share").addEventListener("change", (e) =>
      run(e.currentTarget, "cdcSyncSetContributor", { enabled: e.currentTarget.checked }, () =>
        $("share").checked ? "Sharing turned on." : "Sharing turned off.",
      ),
    );
    $("inspectTable").addEventListener("click", (e) =>
      run(e.currentTarget, "debugTable", {}, "Sent to the ERP tab. If its console shows nothing, reload that tab and try again."),
    );

    send("clearBadge");
    load().catch(() => renderStatus(null));

    // Stay current while open: the background refreshes jobs and notices on its own, e.g. right after ERP sign-in.
    let reloadTimer;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !["jobs", "lastNotices", "boardNotices", "lastCheck", "cdcSync"].some((k) => k in changes)) return;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => load().catch(() => renderStatus(null)), 300);
    });
  });
})();
