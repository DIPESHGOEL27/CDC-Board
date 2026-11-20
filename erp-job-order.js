// How CDC Board orders and colours ERP's job grid (erp-job-grid.js): open jobs not applied to first, closing soonest
// at the top; then open jobs applied to, closing soonest; then jobs that open later; then closed ones, latest first.
// Pure (no DOM, no page state), so it is tested on its own: node --test tests/*.test.cjs
(function (root) {
  "use strict";

  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  // An open job not applied to that closes within a day is marked urgent.
  const URGENT_MS = 24 * 60 * 60 * 1000;
  const RANK = { open: 0, applied: 1, upcoming: 2, closed: 3, unknown: 4 };

  const plain = (value) =>
    String(value == null ? "" : value)
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;| /g, " ")
      .trim();

  /** ERP's grid time, "2026-11-20 18:00" (or "20-11-2026 18:00"), in IST, as epoch ms; null when there is none. */
  function parseIst(text) {
    const s = plain(text);
    let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - IST_OFFSET_MS;
    m = /^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2})/.exec(s);
    if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]) - IST_OFFSET_MS;
    return null;
  }

  /**
   * Where a job stands for the student: "open" (resume upload open, not applied), "applied" (open, applied),
   * "upcoming" (opens later), "closed", or "unknown" (no end time). urgent: open, not applied, closing within a day.
   */
  function classify(job, now) {
    const applied = plain(job.applied).toUpperCase() === "Y";
    const start = parseIst(job.start);
    const end = parseIst(job.end);
    let state;
    if (end === null) state = "unknown";
    else if (now >= end) state = "closed";
    else if (start !== null && now < start) state = "upcoming";
    else state = applied ? "applied" : "open";
    return { state, applied, start, end, urgent: state === "open" && end - now <= URGENT_MS };
  }

  function compare(a, b) {
    const byState = RANK[a.info.state] - RANK[b.info.state];
    if (byState) return byState;
    let byTime = 0;
    if (a.info.state === "open" || a.info.state === "applied") byTime = a.info.end - b.info.end;
    else if (a.info.state === "upcoming") byTime = (a.info.start || 0) - (b.info.start || 0);
    else if (a.info.state === "closed") byTime = b.info.end - a.info.end;
    return byTime || a.index - b.index; // ties keep ERP's order
  }

  /** ERP's grid rows (jqGrid data: apply, resumedeadline_st, resumedeadline) in CDC Board's order; a new array. */
  function orderRows(rows, now) {
    return rows
      .map((row, index) => ({
        row,
        index,
        info: classify({ applied: row.apply, start: row.resumedeadline_st, end: row.resumedeadline }, now),
      }))
      .sort(compare)
      .map((x) => x.row);
  }

  const api = { parseIst, classify, orderRows, URGENT_MS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CdcJobOrder = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
