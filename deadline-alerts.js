// Desktop alerts before CV submission deadlines, for jobs the student hasn't applied to (ERP's own status, which
// never leaves this browser). UMD: `DeadlineAlerts` in the service worker, module.exports under Node (tests).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeadlineAlerts = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  const THRESHOLDS_H = [24, 6, 1];
  const HOUR = 60 * 60 * 1000;
  const KEEP_MS = 7 * 24 * HOUR;
  const IST_OFFSET_MS = 5.5 * HOUR;

  /** ERP's "YYYY-MM-DD HH:MM" (IST) as a timestamp, or null. */
  function parseIst(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(text || "");
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - IST_OFFSET_MS : null;
  }

  /**
   * Alerts due now: for each open job not applied to, the tightest threshold (24, 6 or 1 hours before its deadline)
   * it has reached and not yet been alerted for, most urgent first and at most `max` of them. Jobs in `marked` (the
   * student's marks on the board, by board key "year-comId-jnfId") are skipped. Larger thresholds are
   * recorded too, so a job first seen 5 hours out alerts once ("6 h"), not twice. Alerts past `max` aren't recorded,
   * so the next check shows them. Records are per deadline, so a deadline CDC extends alerts again. Returns the
   * alerts and the updated record of sent alerts ("key|deadline|hours": time).
   */
  function dueDeadlineAlerts(jobs, sent, now, max = Infinity, marked = {}) {
    const record = Object.fromEntries(Object.entries(sent || {}).filter(([, at]) => now - at < KEEP_MS));
    const due = [];
    for (const [id, job] of Object.entries(jobs || {})) {
      if (!job || job.hasApplied || marked[`${job.year}-${job.comId}-${job.jnfId}`]) continue;
      const end = parseIst(job.resumeEndDate);
      const start = parseIst(job.resumeStartDate);
      if (end == null || end <= now || (start != null && start > now)) continue;
      const reached = THRESHOLDS_H.filter((h) => (end - now) / HOUR <= h);
      if (!reached.length) continue;
      const key = job.uniqueKey || id;
      const tightest = reached[reached.length - 1];
      if (record[`${key}|${end}|${tightest}`]) continue;
      due.push({ key, end, reached, hours: tightest, job });
    }
    const alerts = due.sort((x, y) => x.end - y.end).slice(0, max);
    for (const { key, end, reached } of alerts) for (const h of reached) record[`${key}|${end}|${h}`] = now;
    return { alerts: alerts.map(({ key, hours, job }) => ({ key, hours, job })), sent: record };
  }

  return { dueDeadlineAlerts, parseIst };
});
