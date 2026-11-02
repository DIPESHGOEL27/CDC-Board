// Contributor mode: fetch ERP in this browser's own session and upload the data (never cookies)
// to the CDC Board, when the server says it's this browser's turn. Loaded by background.js.
(() => {
  const { siteUrl, vapidPublicKey } = self.CDC_SYNC_CONFIG;
  const ERP = "https://erp.iitkgp.ac.in/TrainingPlacementSSO";
  const ALARM = "cdc-sync";
  const STATE_KEY = "cdcSync";
  const NO_SESSION_BACKOFF_MS = [15 * 60 * 1000, 60 * 60 * 1000, 6 * 60 * 60 * 1000];
  const ERROR_BACKOFF_MS = 10 * 60 * 1000;
  const SITE_FRESH_MS = 30 * 60 * 1000;
  const LOCAL_POLL_MIN_MS = 15 * 60 * 1000;
  const MAX_DETAILS = 5;
  const MAX_NOTICE_PAGES = 10;
  const SKIP_MS = 24 * 60 * 60 * 1000;
  const NUDGE_GAP_MS = 5 * 60 * 1000; // an ERP page load triggers at most one extra check this often
  const BOARD_NOTICES_EVERY_MS = 10 * 60 * 1000;
  const LOCAL_JOBS_STALE_MS = 30 * 60 * 1000;
  const DEADLINE_ALARM = "cdc-deadlines";
  const MAX_DEADLINE_ALERTS = 5; // per check, most urgent first, so a first run doesn't flood the screen
  const APPLIED_RESEND_MS = 24 * 60 * 60 * 1000; // the applied list is sent when it changes, and at least daily
  const VERSION = chrome.runtime.getManifest().version;

  const gridUrl = (id) =>
    `${ERP}/ERPMonitoring.htm?action=fetchData&jqqueryid=${id}&_search=false&nd=${Date.now()}` +
    "&rows=500&page=1&sidx=&sord=asc&totalrows=500";

  async function getState() {
    const { [STATE_KEY]: state = {} } = await chrome.storage.local.get(STATE_KEY);
    return { contributor: true, contributions: 0, ...state };
  }

  // "Show my applications on the board" ({ share, deletePending, hash, sentAt }) lives outside the sync state: the
  // cycle rewrites that whole object, so a write it started earlier could switch the setting back on.
  const APPLIED_KEY = "appliedSync";
  async function getApplied() {
    const { [APPLIED_KEY]: applied = {} } = await chrome.storage.local.get(APPLIED_KEY);
    return { share: true, ...applied };
  }
  async function setApplied(patch) {
    await chrome.storage.local.set({ [APPLIED_KEY]: { ...(await getApplied()), ...patch } });
  }
  // Sends, the setting's changes and disconnecting run one at a time, in order: no send can land after a delete.
  let appliedQueue = Promise.resolve();
  function inAppliedQueue(task) {
    const run = appliedQueue.then(task, task);
    appliedQueue = run.catch(() => {});
    return run;
  }

  async function setState(patch) {
    const current = await getState();
    await chrome.storage.local.set({ [STATE_KEY]: { ...current, ...patch } });
  }

  async function api(path, { method = "GET", body, headers = {} } = {}) {
    const { apiKey } = await getState();
    const res = await fetch(`${siteUrl}${path}`, {
      method,
      body,
      headers: { Authorization: `Bearer ${apiKey}`, ...headers },
    });
    if (res.status === 401 || res.status === 403) {
      await setState({ apiKey: null }); // key revoked, or account banned
      throw new Error("Disconnected: the board no longer accepts this extension's key");
    }
    await setState({ lastSiteContactAt: Date.now() });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  }

  const postJson = (path, payload) =>
    api(path, { method: "POST", body: JSON.stringify(payload), headers: { "Content-Type": "application/json" } });

  /** Service-worker fetch first; if ERP doesn't see a session there, fetch inside an open ERP tab. */
  async function fetchErp(url) {
    try {
      const { text, kind } = await SyncCore.readErpResponse(await fetch(url, SyncCore.ERP_FETCH_INIT));
      if (kind !== "no_session" && kind !== "unknown") return { text, kind };
    } catch (err) {
      console.warn("CDC sync: service-worker ERP fetch failed", err);
    }
    const tabs = await chrome.tabs.query({ url: "https://erp.iitkgp.ac.in/*" });
    for (const tab of tabs) {
      try {
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          // Runs in the page, so it can't use SyncCore; same rule: never follow ERP's redirect to logout.htm.
          func: async (u) => {
            const res = await fetch(u, { credentials: "include", redirect: "manual" });
            if (res.type === "opaqueredirect") return "";
            // ERP's pages are ISO-8859-1; .text() would assume UTF-8.
            const charset = (/charset=([\w-]+)/i.exec(res.headers.get("content-type") || "") || [])[1];
            if (!charset || /^utf-?8$/i.test(charset)) return res.text();
            return new TextDecoder(charset).decode(await res.arrayBuffer());
          },
          args: [url],
        });
        const text = typeof result?.result === "string" ? result.result : "";
        const kind = SyncCore.classifyErpResponse(text);
        if (kind !== "no_session" && kind !== "unknown") return { text, kind };
      } catch (err) {
        console.warn("CDC sync: in-tab ERP fetch failed", err);
      }
    }
    return { text: "", kind: "no_session" };
  }

  /** While someone is on ERP's sign-in page, send ERP nothing: requests to lapsed apps make ERP issue new login tokens. */
  async function erpSignInOpen() {
    const tabs = await chrome.tabs.query({ url: "https://erp.iitkgp.ac.in/SSOAdministration/*" });
    return tabs.some((tab) => SyncCore.isErpLoginUrl(tab.url));
  }

  async function upload(kind, text, extraHeaders = {}) {
    const sha = await SyncCore.sha256Hex(text);
    const body = await SyncCore.gzip(text);
    return api("/api/sync/upload", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/octet-stream", "X-Kind": kind, "X-Sha256": sha, ...extraHeaders },
    });
  }

  async function syncOrUnchanged(kind, text, knownHash, extraHeaders = {}, leaseId) {
    const sha = await SyncCore.sha256Hex(text);
    if (knownHash && sha === knownHash) return postJson("/api/sync/unchanged", { kind, leaseId, sha256: sha });
    return upload(kind, text, extraHeaders);
  }

  /** Roll number comes from job data the existing job-board scraper stored locally; it's never uploaded. */
  async function getRollNo() {
    const { jobs = {} } = await chrome.storage.local.get("jobs");
    const job = Object.values(jobs).find((j) => j && (j.rollNo || j.rollno));
    return job ? job.rollNo || job.rollno : "";
  }

  // ERP fills a CDC grid only after its page has been opened in the session: after each new sign-in it answers an
  // empty grid until then. Query 37 is the job list (TPStudent.jsp), 54 the notice board (Notice.jsp).
  const GRIDS = {
    37: { page: "TPStudent.jsp", kind: "jobs_grid" },
    54: { page: "Notice.jsp", kind: "notices_grid" },
  };

  /** Opens a grid's ERP page (never following a redirect), from the service worker or else from ERP tabs. */
  async function openGridPage(id, { fromTabs = true } = {}) {
    const url = `${ERP}/${GRIDS[id].page}`;
    try {
      await fetch(url, SyncCore.ERP_FETCH_INIT);
    } catch (err) {
      console.warn(`CDC sync: couldn't open ${GRIDS[id].page}`, err);
    }
    if (!fromTabs) return;
    // The service worker may not share the tab's ERP session: open the page from the ERP tabs too.
    const tabs = await chrome.tabs.query({ url: "https://erp.iitkgp.ac.in/*" });
    for (const tab of tabs) {
      await chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          func: async (u) => {
            await fetch(u, { credentials: "include", redirect: "manual" });
          },
          args: [url],
        })
        .catch((err) => console.warn(`CDC sync: couldn't open ${GRIDS[id].page} in a tab`, err));
    }
  }

  /** A grid, opening its ERP page first when ERP answers it empty. */
  async function fetchGridAfterOpeningPage(id) {
    const { kind } = GRIDS[id];
    await openGridPage(id, { fromTabs: false });
    const grid = await fetchErp(gridUrl(id));
    if (grid.kind === kind) return grid;
    await openGridPage(id);
    const again = await fetchErp(gridUrl(id));
    return again.kind === kind ? again : grid;
  }

  /** Pages that failed here recently, per store ("listingSkips", "noticeSkips"): { id: skippedAt }, a day at most. */
  async function recentSkips(store) {
    const { [store]: skips = {} } = await getState();
    return Object.fromEntries(Object.entries(skips).filter(([, at]) => Date.now() - at < SKIP_MS));
  }

  async function skip(store, ids) {
    const now = Date.now();
    await setState({ [store]: { ...(await recentSkips(store)), ...Object.fromEntries(ids.map((id) => [id, now])) } });
  }

  /** This browser's own job list, with ERP's applied status (never uploaded), for the popup and deadline alerts. */
  async function refreshLocalJobs(gridText) {
    const fresh = extractJobsFromGridData(parseJobGridXml(gridText), await getRollNo());
    if (!fresh.length) return;
    const { jobs = {}, jobsCache = {} } = await chrome.storage.local.get(["jobs", "jobsCache"]);
    await chrome.storage.local.set({ jobs: mergeJobs(jobs, fresh), jobsCache: mergeJobs(jobsCache, fresh), lastJobUpdate: Date.now() });
    await checkDeadlineAlerts();
    await sendAppliedJobs().catch((err) => console.warn("CDC sync: couldn't send the applied list", err));
  }

  /**
   * The jobs ERP shows this student applied to, sent to their own board account (unless they turned off "Show my
   * applications on the board"), so the board marks them applied, skips their reminders and highlights their tests.
   */
  async function sendAppliedNow({ force = false } = {}) {
    const [state, applied] = await Promise.all([getState(), getApplied()]);
    if (!state.apiKey) return;
    if (!applied.share) {
      if (applied.deletePending) await deleteAppliedOnBoard();
      return;
    }
    const { jobs = {} } = await chrome.storage.local.get("jobs");
    if (!Object.keys(jobs).length) return; // nothing read from ERP yet: don't clear the board's copy
    const keys = SyncCore.appliedJobKeys(jobs);
    const hash = await SyncCore.sha256Hex(keys.join(","));
    if (!force && hash === applied.hash && Date.now() - (applied.sentAt || 0) < APPLIED_RESEND_MS) return;
    const { ok, data } = await api("/api/sync/applied", {
      method: "PUT",
      body: JSON.stringify({ jobKeys: keys }),
      headers: { "Content-Type": "application/json" },
    });
    // Jobs the board hasn't seen yet are dropped there: send again next time rather than a day later.
    if (ok) await setApplied({ hash: data.stored === keys.length ? hash : null, sentAt: Date.now() });
  }

  /** True once the board has deleted the list; otherwise it stays owed and the next sync tries again. */
  async function deleteAppliedOnBoard() {
    const { ok } = await api("/api/sync/applied", { method: "DELETE" });
    await setApplied({ deletePending: !ok, hash: null });
    return ok;
  }

  const sendAppliedJobs = (options) => inAppliedQueue(() => sendAppliedNow(options));

  const setShareApplied = (enabled) =>
    inAppliedQueue(async () => {
      await setApplied({ share: enabled, hash: null, deletePending: !enabled });
      if (enabled) return sendAppliedNow({ force: true });
      if (!(await deleteAppliedOnBoard())) {
        throw new Error("Couldn't reach the CDC Board. Your applications will be removed on the next sync.");
      }
    });

  async function localJobsStale() {
    const { lastJobUpdate = 0 } = await chrome.storage.local.get("lastJobUpdate");
    return Date.now() - lastJobUpdate > LOCAL_JOBS_STALE_MS;
  }

  /**
   * Desktop alerts 24, 6 and 1 hours before a CV deadline, for jobs ERP shows as not applied. The board sends the
   * same reminders to phones, but not to this extension, since only the extension knows what was applied to.
   */
  async function checkDeadlineAlerts() {
    const data = await chrome.storage.local.get(["jobs", "deadlineAlertsSent", "browserAlertsEnabled", "boardMarks"]);
    // With alerts off, everything due is recorded as seen, so turning them on later doesn't replay old ones.
    const quiet = data.browserAlertsEnabled === false;
    const { alerts, sent } = DeadlineAlerts.dueDeadlineAlerts(
      data.jobs,
      data.deadlineAlertsSent,
      Date.now(),
      quiet ? Infinity : MAX_DEADLINE_ALERTS,
      data.boardMarks?.marks,
    );
    await chrome.storage.local.set({ deadlineAlertsSent: sent });
    if (quiet) return;
    for (const { key, hours, job } of alerts) {
      chrome.notifications.create(`cdc-deadline:${key}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: `⏰ ${job.company || "CV deadline"}`,
        message: `${job.designation ? `${job.designation}: ` : ""}CV submission closes in about ${hours === 1 ? "1 hour" : `${hours} hours`}, and you haven't applied.`,
        priority: hours === 1 ? 2 : 1,
      });
    }
  }

  /**
   * While connected: the board's latest notices for the popup (ERP's own notice list isn't read then), and the jobs
   * the student marked applied or not interested on the board, which the desktop deadline alerts skip.
   */
  async function refreshBoardNotices({ force = false } = {}) {
    const state = await getState();
    if (!state.apiKey || (!force && Date.now() - (state.boardNoticesAt || 0) < BOARD_NOTICES_EVERY_MS)) return;
    await setState({ boardNoticesAt: Date.now() });
    const [notices, marks] = await Promise.all([api("/api/board/notices?limit=30"), api("/api/board/marks")]);
    if (marks.ok && marks.data.marks && typeof marks.data.marks === "object") {
      await chrome.storage.local.set({ boardMarks: { at: Date.now(), marks: marks.data.marks } });
    }
    if (!notices.ok || !Array.isArray(notices.data.items)) return;
    // updatedAt: when the board last took ERP's notice list, so the popup can say when that's old.
    const items = notices.data.items.map(SyncCore.boardNoticeToLocal);
    await chrome.storage.local.set({ boardNotices: { at: Date.now(), updatedAt: notices.data.updatedAt || null, items } });
  }

  /**
   * An ERP page other than the sign-in page finished loading, so the student is signed in. Connected: if the last
   * cycle found no session (it then waits up to 6 h), check in now; otherwise keep the board's pace and only refresh
   * this browser's job list when it is half an hour old ("board"). Not connected: refresh this browser's job list;
   * the caller runs the local notice check ("local"). At most once per NUDGE_GAP_MS, never alongside a running
   * cycle ("skip").
   */
  async function onErpPageLoaded() {
    const state = await getState();
    const now = Date.now();
    if (cycleInFlight || now - (state.lastNudgeAt || 0) < NUDGE_GAP_MS) return "skip";
    await setState({ lastNudgeAt: now });
    const connected = state.apiKey && state.contributor;
    if (connected && state.noSessionStreak) {
      await setState({ nextCheckinAt: 0, noSessionStreak: 0 });
      await runCycle();
      return "board";
    }
    if (await erpSignInOpen()) return "skip";
    if (!connected || (await localJobsStale())) await refreshLocalFromErp({ openPage: await localJobsStale() });
    return connected ? "board" : "local";
  }

  /** This browser's own job list from ERP; openPage opens ERP's job page first if ERP answers the list empty. */
  async function refreshLocalFromErp({ openPage = true } = {}) {
    let grid = await fetchErp(gridUrl(37));
    if (grid.kind === "empty_grid" && openPage) grid = await fetchGridAfterOpeningPage(37);
    if (grid.kind === "jobs_grid") await refreshLocalJobs(grid.text);
  }

  let cycleInFlight = null;
  /** One cycle at a time: the minute alarm and an ERP page load can both start one. */
  function runCycle() {
    if (!cycleInFlight) cycleInFlight = cycle().finally(() => (cycleInFlight = null));
    return cycleInFlight;
  }

  async function cycle() {
    const state = await getState();
    if (!state.apiKey || !state.contributor || Date.now() < (state.nextCheckinAt || 0)) return;
    if (await erpSignInOpen()) return; // retried by the next minute's alarm
    await setState({ nextCheckinAt: Date.now() + ERROR_BACKOFF_MS }); // overwritten on success

    try {
      const jobsGrid = await fetchErp(gridUrl(37));
      const erpSession = jobsGrid.kind === "jobs_grid" || jobsGrid.kind === "empty_grid";
      if (!erpSession) {
        // Not logged into ERP: don't check in at all; back off 15 min, then 1 h, then 6 h.
        const streak = (state.noSessionStreak || 0) + 1;
        const wait = NO_SESSION_BACKOFF_MS[Math.min(streak, NO_SESSION_BACKOFF_MS.length) - 1];
        await setState({ nextCheckinAt: Date.now() + wait, noSessionStreak: streak, lastResult: "Not logged into ERP" });
        return;
      }
      const { data: plan } = await postJson("/api/sync/checkin", { extVersion: VERSION, erpSession });
      await setState({ nextCheckinAt: Date.now() + (plan.nextCheckinSec || 600) * 1000, noSessionStreak: 0 });

      let contributed = 0;
      if (plan.notices?.granted) {
        let notices = await fetchErp(gridUrl(54));
        if (notices.kind === "empty_grid") notices = await fetchGridAfterOpeningPage(54);
        // For Troubleshooting: what ERP answered last time this browser read the notice board for everyone.
        await setState({ lastNoticeGrid: { at: Date.now(), kind: notices.kind } });
        if (notices.kind === "notices_grid") {
          const text = SyncCore.redactNoticesXml(notices.text);
          const { ok } = await syncOrUnchanged("notices", text, plan.notices.contentHash, { "X-Lease-Id": plan.notices.leaseId }, plan.notices.leaseId);
          if (ok) contributed += 1;
        }
      }
      let jobsNote = "";
      // ERP fills the job grid only after its job page was opened in the session: open it when the board wants the
      // list, or when this browser's own list (for the popup and deadline alerts) is half an hour old.
      const grid =
        jobsGrid.kind === "empty_grid" && (plan.jobs?.due || (await localJobsStale()))
          ? await fetchGridAfterOpeningPage(37)
          : jobsGrid;
      if (grid.kind === "jobs_grid") {
        await refreshLocalJobs(grid.text).catch((err) => console.warn("CDC sync: couldn't update this browser's job list", err));
      }
      if (plan.jobs?.due) {
        if (grid.kind === "jobs_grid") {
          const { ok } = await syncOrUnchanged("jobs", SyncCore.redactJobListXml(grid.text), plan.jobs.lastHash);
          if (ok) contributed += 1;
        } else {
          // Never sync an empty grid: it would mark the job list fresh with nothing in it.
          jobsNote = " Jobs not loaded: open CDC, then Application of Placement/Internship, in ERP once.";
        }
      }

      const rollNo = await getRollNo();
      for (const jobKey of (plan.detailsWanted || []).slice(0, MAX_DETAILS)) {
        const parts = SyncCore.parseJobKey(jobKey);
        if (!rollNo || !parts) break;
        const url =
          `${ERP}/JnfMoreDet.jsp?mode=jnfMoreDet&rollno=${encodeURIComponent(rollNo)}` +
          `&year=${parts.year}&com_id=${parts.comId}&jnf_id=${parts.jnfId}`;
        const detail = await fetchErp(url);
        if (detail.kind !== "job_detail" || SyncCore.containsRollNumber(detail.text, rollNo)) continue;
        const { ok } = await upload("jobDetail", detail.text, { "X-Job-Key": jobKey });
        if (ok) contributed += 1;
      }

      // Listing pages: CGPA cut-off, full JD and allowed departments. Only the section from "Company :" on is
      // uploaded (the Apply / View applied Resume buttons above it would reveal this student's application), with
      // the roll number ERP echoes in links removed. Pages that fail are skipped for a day so they can't block others.
      const skips = await recentSkips("listingSkips");
      const wanted = (plan.listingsWanted || []).filter((key) => !skips[key]).slice(0, MAX_DETAILS);
      for (const jobKey of wanted) {
        const parts = SyncCore.parseJobKey(jobKey);
        if (!rollNo || !parts) break;
        const url =
          `${ERP}/TPJNFView.jsp?jnf_id=${parts.jnfId}&com_id=${parts.comId}&yop=${parts.year}` +
          `&user_type=SU&rollno=${encodeURIComponent(rollNo)}`;
        const page = await fetchErp(url);
        const html = page.kind === "job_listing" ? SyncCore.stripRollNumber(SyncCore.listingSection(page.text), rollNo) : "";
        if (!html || SyncCore.containsRollNumber(html, rollNo)) {
          await skip("listingSkips", [jobKey]);
          continue;
        }
        const { ok } = await upload("jobListing", html, { "X-Job-Key": jobKey });
        if (ok) contributed += 1;
        else await skip("listingSkips", [jobKey]);
      }

      // Notice pages keep the line breaks the notice grid strips. Only the notice's own div is uploaded, all in one
      // batch; the board stores a page only if it matches the notice. A page naming this student is left for someone
      // else, so without a known roll number none are sent. Pages tried are skipped here for a day, so one that fails
      // can't block the rest; if the ERP session drops, the rest wait for the next cycle.
      const noticeSkips = await recentSkips("noticeSkips");
      const noticesWanted = (rollNo ? plan.noticeBodiesWanted || [] : [])
        .filter((n) => /^\d{4}-\d{4}$/.test(n.year) && /^\d{1,10}$/.test(n.id) && !noticeSkips[`${n.year}/${n.id}`])
        .slice(0, MAX_NOTICE_PAGES);
      const pages = [];
      const tried = [];
      for (const { year, id } of noticesWanted) {
        const page = await fetchErp(`${ERP}/ShowContent.jsp?year=${year}&id=${id}`);
        if (page.kind === "no_session") break;
        tried.push(`${year}/${id}`);
        const html = page.kind === "notice_detail" ? SyncCore.noticeSection(page.text) : "";
        if (html && !SyncCore.containsRollNumber(html, rollNo)) pages.push({ year, id, html });
      }
      if (pages.length) {
        const { ok } = await upload("noticeBodies", JSON.stringify({ pages }));
        if (ok) contributed += 1;
      }
      if (tried.length) await skip("noticeSkips", tried);

      const after = await getState();
      await setState({
        lastResult: (contributed ? `Contributed ${contributed} update(s)` : "Board already fresh") + jobsNote,
        lastContributionAt: contributed ? Date.now() : after.lastContributionAt,
        contributions: after.contributions + contributed,
      });
    } catch (err) {
      console.warn("CDC sync cycle failed", err);
      await setState({ lastResult: `Error: ${err.message}` });
    }
  }

  function base64UrlToBytes(value) {
    const pad = "=".repeat((4 - (value.length % 4)) % 4);
    return Uint8Array.from(atob((value + pad).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  }

  async function subscribePush() {
    if (!vapidPublicKey || !self.registration?.pushManager) return false;
    try {
      const sub =
        (await self.registration.pushManager.getSubscription()) ||
        (await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(vapidPublicKey),
        }));
      const { ok } = await postJson("/api/push/subscribe", { subscription: sub.toJSON(), kind: "extension" });
      return ok;
    } catch (err) {
      console.warn("CDC sync: push subscription failed", err);
      return false;
    }
  }

  async function connect() {
    const redirectUri = chrome.identity.getRedirectURL();
    const responseUrl = await chrome.identity.launchWebAuthFlow({
      url: `${siteUrl}/extension/connect?redirect_uri=${encodeURIComponent(redirectUri)}`,
      interactive: true,
    });
    const key = new URLSearchParams(new URL(responseUrl).hash.slice(1)).get("key");
    if (!key) throw new Error("The board did not return a key");
    await setState({ apiKey: key, contributor: true, nextCheckinAt: 0, lastResult: "Connected" });
    await setApplied({ hash: null }); // a new connection gets the applied list again
    await chrome.alarms.create(ALARM, { periodInMinutes: 1 });
    const pushOk = await subscribePush();
    runCycle();
    return { pushOk };
  }

  async function disconnect() {
    // Revoking the key also deletes the applied list on the board; queued so no send is still on its way.
    await inAppliedQueue(async () => {
      try {
        await api("/api/extension/revoke", { method: "POST" });
      } catch (err) {
        console.warn("CDC sync: could not revoke the key on the board", err);
      }
      await setApplied({ hash: null });
    });
    await chrome.alarms.clear(ALARM);
    await setState({ apiKey: null, lastResult: "Disconnected" });
    const sub = await self.registration?.pushManager?.getSubscription();
    if (sub) await sub.unsubscribe();
  }

  /**
   * Gate for the existing local ERP polling in background.js. Connected and the board was reachable
   * recently: skip (the board is the source). Otherwise allow, but at most every 15 minutes.
   */
  async function shouldSkipLocalPolling() {
    const state = await getState();
    if (await erpSignInOpen()) return true;
    if (state.apiKey && Date.now() - (state.lastSiteContactAt || 0) < SITE_FRESH_MS) return true;
    if (Date.now() - (state.lastLocalPollAt || 0) < LOCAL_POLL_MIN_MS) return true;
    await setState({ lastLocalPollAt: Date.now() });
    return false;
  }

  // Push from the board → desktop notification; clicking opens the board.
  self.addEventListener("push", (event) => {
    let data = {};
    try {
      data = event.data ? event.data.json() : {};
    } catch {
      data = { title: "CDC Board", body: event.data ? event.data.text() : "" };
    }
    const path = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";
    event.waitUntil(
      chrome.notifications.create(`cdc-board:${Date.now()}:${path}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: data.title || "CDC Board",
        message: data.body || "",
      }),
    );
  });

  chrome.notifications.onClicked.addListener((id) => {
    if (!id.startsWith("cdc-board:")) return;
    const path = id.split(":").slice(2).join(":") || "/";
    chrome.tabs.create({ url: `${siteUrl}${path}` });
    chrome.notifications.clear(id);
  });

  // A deadline alert opens the job's ERP page, where the student applies.
  chrome.notifications.onClicked.addListener(async (id) => {
    if (!id.startsWith("cdc-deadline:")) return;
    const key = id.slice("cdc-deadline:".length);
    const { jobs = {} } = await chrome.storage.local.get("jobs");
    const job = Object.values(jobs).find((j) => j && j.uniqueKey === key);
    const link = String((job && job.moreDetailsLink) || "");
    chrome.tabs.create({ url: link.startsWith("https://erp.iitkgp.ac.in/") ? link : "https://erp.iitkgp.ac.in/IIT_ERP3/" });
    chrome.notifications.clear(id);
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) {
      runCycle();
      refreshBoardNotices().catch((err) => console.warn("CDC sync: couldn't load the board's notices", err));
    }
    if (alarm.name === DEADLINE_ALARM) checkDeadlineAlerts();
  });

  async function ensureAlarm() {
    // Deadline alerts run whether or not the board is connected: they read this browser's own job list.
    if (!(await chrome.alarms.get(DEADLINE_ALARM))) await chrome.alarms.create(DEADLINE_ALARM, { periodInMinutes: 10 });
    if (!(await getState()).apiKey) return;
    if (!(await chrome.alarms.get(ALARM))) await chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  }
  chrome.runtime.onStartup.addListener(ensureAlarm);
  chrome.runtime.onInstalled.addListener(ensureAlarm); // updates clear alarms
  ensureAlarm();

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    const handlers = {
      cdcSyncStatus: async () => {
        const [state, applied] = await Promise.all([getState(), getApplied()]);
        return { ...state, apiKey: undefined, connected: Boolean(state.apiKey), shareApplied: applied.share, siteUrl };
      },
      cdcSyncConnect: connect,
      cdcSyncDisconnect: disconnect,
      cdcSyncSetContributor: async () => setState({ contributor: Boolean(request.enabled) }),
      cdcSyncSetShareApplied: async () => setShareApplied(Boolean(request.enabled)),
      // The popup's refresh button: read ERP and sync now, then reload the board's notices and marks.
      cdcSyncRunNow: async () => {
        // Say why nothing ran instead of repeating an older result.
        const state = await getState();
        if (!state.apiKey) return { lastResult: "Not connected to the CDC Board." };
        if (await erpSignInOpen()) return { lastResult: "Paused while you sign in to ERP." };
        if (state.contributor) {
          await setState({ nextCheckinAt: 0, noSessionStreak: 0 });
          await runCycle();
        } else {
          await refreshLocalFromErp(); // not sharing: still bring this browser's job list up to date
        }
        await refreshBoardNotices({ force: true });
        return getState().then((s) => ({ lastResult: state.contributor ? s.lastResult : "Board notices reloaded." }));
      },
    };
    const handler = handlers[request?.action];
    if (!handler) return false;
    handler()
      .then((result) => sendResponse({ success: true, ...(result || {}) }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  });

  self.CDCSync = { shouldSkipLocalPolling, runCycle, onErpPageLoaded, openNoticeBoard: () => openGridPage(54) };
})();
