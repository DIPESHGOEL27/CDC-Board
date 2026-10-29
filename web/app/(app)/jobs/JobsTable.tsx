"use client";

import { useMemo, useState } from "react";
import type { BoardJob } from "@/lib/board";
import { formatCtc, formatDuration, formatIst, hoursLeft } from "@/lib/format";

type Props = { jobs: BoardJob[]; focusKey: string | null };
type Sort = "endDesc" | "endAsc" | "ctc" | "company";

const KEY_FIELDS = [
  "Is there a CGPA Criteria?",
  "If Yes, minimum CGPA required",
  "Backlog Eligibility",
  "Bonds",
  "Is the position also open to PwD/ DAP?",
  "Written Test",
  "Shortlist from resumes",
];
const SOON_HOURS = 48;
const INR_PER_LPA = 100_000;

// No FX rates here, so never compare across currencies: INR first, then others.
const byCtc = (a: BoardJob, b: BoardJob) =>
  Number(b.currency === "INR") - Number(a.currency === "INR") ||
  a.currency.localeCompare(b.currency) ||
  (b.ctc ?? -1) - (a.ctc ?? -1);
const byEnd = (a: BoardJob, b: BoardJob) => (a.resumeEnd ?? "").localeCompare(b.resumeEnd ?? "");
const SORTERS: Record<Sort, (a: BoardJob, b: BoardJob) => number> = {
  endDesc: (a, b) => byEnd(b, a),
  endAsc: byEnd,
  ctc: byCtc,
  company: (a, b) => a.company.localeCompare(b.company),
};

function StatusBadge({ job }: { job: BoardJob }) {
  const left = hoursLeft(job.status === "upcoming" ? job.resumeStart : job.resumeEnd);
  if (job.status === "open" && left != null) {
    return (
      <>
        <span className={`badge ${left <= SOON_HOURS ? "urgent" : "open"}`}>Open</span>
        <div className="small muted">{formatDuration(left)} left</div>
      </>
    );
  }
  if (job.status === "upcoming" && left != null) {
    return (
      <>
        <span className="badge upcoming">Upcoming</span>
        <div className="small muted">opens in {formatDuration(left)}</div>
      </>
    );
  }
  return <span className={`badge ${job.status}`}>{job.status}</span>;
}

function JobDetail({ job }: { job: BoardJob }) {
  if (!job.detail) {
    return <p className="muted small">Details arrive once an eligible contributor&apos;s extension syncs them.</p>;
  }
  const { fields, description, formType } = job.detail;
  const chips = KEY_FIELDS.filter((k) => fields[k]);
  const rest = Object.entries(fields).filter(([k, v]) => v && !KEY_FIELDS.includes(k));
  return (
    <div className="detail">
      {chips.length > 0 && (
        <div className="chips">
          {chips.map((k) => (
            <span key={k} className="chip">
              <b>{k.replace(/\?$/, "")}</b>
              {fields[k]}
            </span>
          ))}
        </div>
      )}
      {description && <div className="desc">{description}</div>}
      {rest.length > 0 && (
        <dl className="fields">
          {rest.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="small muted">
        {formType || "—"} · Company {job.comId} · JNF {job.jnfId} · {job.year}
      </div>
    </div>
  );
}

export function JobsTable({ jobs, focusKey }: Props) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [currency, setCurrency] = useState("");
  const [minLpa, setMinLpa] = useState("");
  const [sort, setSort] = useState<Sort>("endDesc");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(focusKey ? [focusKey] : []));
  const [starred, setStarred] = useState<Set<string>>(() => new Set(jobs.filter((j) => j.starred).map((j) => j.jobKey)));

  const currencies = useMemo(() => [...new Set(jobs.map((j) => j.currency).filter(Boolean))].sort(), [jobs]);

  const now = new Date();
  const q = query.trim().toLowerCase();
  const min = parseFloat(minLpa);
  const visible = jobs
    .filter((j) => {
      if (status === "soon") {
        const left = hoursLeft(j.resumeEnd, now);
        if (j.status !== "open" || left == null || left > SOON_HOURS) return false;
      } else if (status !== "all" && j.status !== status) return false;
      if (mineOnly && !j.sighted && !starred.has(j.jobKey)) return false;
      if (currency && j.currency !== currency) return false;
      if (!Number.isNaN(min) && (j.currency !== "INR" || j.ctc == null || j.ctc / INR_PER_LPA < min)) return false;
      if (!q) return true;
      return `${j.company} ${j.profile} ${j.detail?.description ?? ""}`.toLowerCase().includes(q);
    })
    .sort(SORTERS[sort]);

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  async function toggleStar(key: string) {
    const isStarred = starred.has(key);
    setStarred((prev) => {
      const next = new Set(prev);
      if (isStarred) next.delete(key);
      else next.add(key);
      return next;
    });
    const res = await fetch(`/api/jobs/${encodeURIComponent(key)}/star`, { method: isStarred ? "DELETE" : "PUT" });
    if (!res.ok) {
      setStarred((prev) => {
        const next = new Set(prev);
        if (isStarred) next.add(key);
        else next.delete(key);
        return next;
      });
    }
  }

  return (
    <>
      <div className="toolbar">
        <input
          type="search"
          placeholder="Search company, profile, description…"
          aria-label="Search jobs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="open">Open now</option>
          <option value="soon">Closing ≤ 48 h</option>
          <option value="upcoming">Upcoming</option>
          <option value="closed">Closed</option>
        </select>
        <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          <option value="">All currencies</option>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={0}
          placeholder="Min LPA (INR)"
          aria-label="Minimum CTC in lakhs per annum"
          value={minLpa}
          onChange={(e) => setMinLpa(e.target.value)}
          style={{ width: 140 }}
        />
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="endDesc">Deadline: latest first</option>
          <option value="endAsc">Deadline: soonest first</option>
          <option value="ctc">CTC: high to low</option>
          <option value="company">Company A–Z</option>
        </select>
        <label className="check">
          <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
          Eligible for me / starred
        </label>
        <a className="btn" href={`/api/jobs/export${mineOnly ? "?scope=eligible" : ""}`}>
          Download Excel
        </a>
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th aria-label="Details" />
              <th>Company</th>
              <th className="hide-sm">Profile</th>
              <th>CTC</th>
              <th className="hide-sm">Resume window (IST)</th>
              <th>Status</th>
              <th aria-label="Star" />
            </tr>
          </thead>
          <tbody>
            {visible.map((j) => {
              const isOpen = expanded.has(j.jobKey);
              const isStarred = starred.has(j.jobKey);
              return [
                <tr key={j.jobKey} className="job">
                  <td>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? "Hide" : "Show"} details for ${j.company}`}
                      onClick={() => toggle(j.jobKey)}
                    >
                      {isOpen ? "▾" : "▸"}
                    </button>
                  </td>
                  <td>
                    <div className="company">{j.company}</div>
                    <div className="small">
                      {j.verified ? (
                        <span className="badge verified">✓ verified</span>
                      ) : (
                        <span className="badge source">1 source</span>
                      )}
                      {j.sighted && <span className="muted"> · eligible</span>}
                    </div>
                  </td>
                  <td className="hide-sm">{j.profile}</td>
                  <td className="mono">{formatCtc(j.ctc, j.currency)}</td>
                  <td className="mono hide-sm">
                    {formatIst(j.resumeStart)}
                    <div className="muted">→ {formatIst(j.resumeEnd)}</div>
                  </td>
                  <td>
                    <StatusBadge job={j} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-pressed={isStarred}
                      aria-label={isStarred ? `Unstar ${j.company}` : `Star ${j.company}`}
                      onClick={() => toggleStar(j.jobKey)}
                    >
                      {isStarred ? "★" : "☆"}
                    </button>
                  </td>
                </tr>,
                isOpen ? (
                  <tr key={`${j.jobKey}-detail`}>
                    <td />
                    <td colSpan={6}>
                      <div className="small muted" style={{ marginBottom: 8 }}>
                        {j.profile}
                      </div>
                      <JobDetail job={j} />
                    </td>
                  </tr>
                ) : null,
              ];
            })}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className="empty">
            {jobs.length ? "No jobs match these filters." : "No jobs yet. They appear once a contributor's extension syncs."}
          </p>
        )}
      </div>
    </>
  );
}
