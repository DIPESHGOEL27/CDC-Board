// =============================================================================
// job-status.js — Resume-window status for a job listing
// ERP shows times in IST, so parse them with an explicit +05:30 offset.
// =============================================================================
const MS_PER_HOUR = 60 * 60 * 1000;

function parseIST(dateTime) {
  if (!dateTime) return null;
  const date = new Date(`${dateTime.replace(" ", "T")}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * @param {{resumeStart: string|null, resumeEnd: string|null}} job
 * @param {Date} [now]
 * @returns {{status: 'upcoming'|'open'|'closed'|'unknown', hoursLeft: number|null}}
 */
function jobStatus(job, now = new Date()) {
  const start = parseIST(job.resumeStart);
  const end = parseIST(job.resumeEnd);
  if (!end) return { status: "unknown", hoursLeft: null };
  if (start && now < start) {
    return { status: "upcoming", hoursLeft: (start - now) / MS_PER_HOUR };
  }
  if (now <= end) return { status: "open", hoursLeft: (end - now) / MS_PER_HOUR };
  return { status: "closed", hoursLeft: null };
}

module.exports = { jobStatus, parseIST };
