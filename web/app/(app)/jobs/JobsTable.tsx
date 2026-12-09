"use client";

import { type MouseEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isToFill, type Todo } from "@/lib/actions/todos";
import type { BoardJob } from "@/lib/board";
import type { CompanyDriveLabel } from "@/lib/companies/labels";
import type { JobMark } from "@/lib/db/schema";
import { formatCtc, formatDuration, formatIst, hoursLeft } from "@/lib/format";
import { canMark, myJobState, STATE_CHIP, type MyJobState } from "@/lib/jobs/my-state";
import { companyKeyOf, effectiveApplied } from "@/lib/jobs/preferences";
import { departmentOptions, summarizeJob, type JobSummary } from "@/lib/jobs/summary";
import { companyNameKey } from "@/lib/schedule/match";
import { useCountEveryRole } from "../useCountEveryRole";
import { useDoneMarks } from "../useDoneMarks";
import { useNow } from "../useNow";
import { JobDetail, type PreferenceChoice } from "./JobDetail";
import { useJobPages } from "./useJobPages";

type Props = {
  jobs: BoardJob[];
  /** Each job's forms from CDC's notices (lib/actions/todos.ts buildChecklists). */
  forms: Record<string, Todo[]>;
  /** The student's preferred role per company (company key → job key), and companies with a preference form. */
  preferences: Record<string, string>;
  preferenceCompanies: string[];
  driveLabels?: Record<string, CompanyDriveLabel>;
  now: string;
  focusKey: string | null;
  /** Admins also get the Excel downloads. */
  isAdmin: boolean;
};
type Sort = "endDesc" | "endAsc" | "ctc" | "company";
type Status = "all" | "open" | "soon" | "early" | "upcoming" | "applied" | "forms" | "closed";

const PAGE_SIZE = 25;
const STATUSES: { value: Status; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open now" },
  { value: "soon", label: "Closing ≤ 48 h" },
  { value: "early", label: "Day 0–2" },
  { value: "upcoming", label: "Upcoming" },
  { value: "applied", label: "Applied" },
  { value: "forms", label: "Forms to fill" },
  { value: "closed", label: "Closed" },
];

const SOON_HOURS = 48;
const FORM_URGENT_HOURS = 6;
const NO_FORMS: Todo[] = [];
const DEPARTMENT_KEY = "cdc.myDepartment"; // kept in this browser only
const DEPARTMENT_EVENT = "cdc:department";
let memoryDepartment = ""; // used when the browser blocks storage

function subscribeDepartment(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(DEPARTMENT_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(DEPARTMENT_EVENT, onChange);
  };
}

function readDepartment(): string {
  try {
    return localStorage.getItem(DEPARTMENT_KEY) ?? "";
  } catch {
    return memoryDepartment;
  }
}

function saveDepartment(value: string) {
  memoryDepartment = value;
  try {
    if (value) localStorage.setItem(DEPARTMENT_KEY, value);
    else localStorage.removeItem(DEPARTMENT_KEY);
  } catch {
    // storage blocked: memoryDepartment keeps it for this visit
  }
  window.dispatchEvent(new Event(DEPARTMENT_EVENT));
}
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

function StatusBadge({ job, state }: { job: BoardJob; state: MyJobState }) {
  const left = hoursLeft(job.status === "upcoming" ? job.resumeStart : job.resumeEnd);
  if (job.status === "open" && left != null) {
    return (
      <>
        {/* Only a job still the student's to apply to is urgent. */}
        <span className={`badge ${left <= SOON_HOURS && state === "to_act" ? "urgent" : "open"}`}>Open</span>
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

/** "Forms 1/2" under the company: red while one closes within hours, green once all are ticked. */
function FormsBadge({ items, done, now }: { items: Todo[]; done: Map<string, string>; now: number }) {
  if (!items.length) return null;
  const ticked = items.filter((t) => done.has(t.key)).length;
  const toFill = items.filter((t) => isToFill(t, done.has(t.key), now));
  const soon = toFill.some((t) => t.deadline && new Date(t.deadline).getTime() - now <= FORM_URGENT_HOURS * 3_600_000);
  const tone = ticked === items.length ? "open" : soon ? "urgent" : toFill.length ? "upcoming" : "closed";
  return (
    <span className={`badge ${tone}`} title={`${ticked} of ${items.length} forms for this company ticked off`}>
      Forms {ticked}/{items.length}
    </span>
  );
}

/** One line of what the student checks first: cut-off, test, resume shortlisting. */
function SelectionLine({ summary }: { summary: JobSummary }) {
  const parts = [
    summary.cgpaCutoff && `CGPA ${summary.cgpaCutoff}`,
    summary.writtenTest && `Test: ${/^yes$/i.test(summary.writtenTest) ? summary.testMode || "yes" : "no"}`,
    summary.shortlistFromResumes && `Resume shortlist: ${summary.shortlistFromResumes.toLowerCase()}`,
  ].filter(Boolean);
  return parts.length ? <>{parts.join(" · ")}</> : <span className="muted">—</span>;
}

export function JobsTable({ jobs, forms, preferences, preferenceCompanies, driveLabels = {}, now: renderedAt, focusKey, isAdmin }: Props) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status>("all");
  // Every job shows, labelled "Not for you" where ERP doesn't show it; hiding those is the student's choice.
  const [mineOnly, setMineOnly] = useState(false);
  const [currency, setCurrency] = useState("");
  const [minLpa, setMinLpa] = useState("");
  const [sort, setSort] = useState<Sort>("endDesc");
  const myDepartment = useSyncExternalStore(subscribeDepartment, readDepartment, () => "");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(focusKey ? [focusKey] : []));
  // The list is trimmed; an open job's JD, every detail field and the departments' degrees load when it opens.
  const { load: loadPages, pagesOf } = useJobPages();
  useEffect(() => {
    if (focusKey) loadPages(focusKey);
  }, [focusKey, loadPages]);
  const [starred, setStarred] = useState<Set<string>>(() => new Set(jobs.filter((j) => j.starred).map((j) => j.jobKey)));
  const [marks, setMarks] = useState<Map<string, JobMark>>(
    () => new Map(jobs.flatMap((j) => (j.mark ? [[j.jobKey, j.mark] as const] : []))),
  );
  const [hideNotInterested, setHideNotInterested] = useState(false);
  const [prefs, setPrefs] = useState<Record<string, string>>(preferences);
  const prefForms = useMemo(() => new Set(preferenceCompanies), [preferenceCompanies]);
  const [countEveryRole, setCountEveryRole] = useCountEveryRole();
  const notInterested = [...marks.values()].filter((m) => m === "not_interested").length;
  // Forms are shared by a company's jobs, so one tick shows on all of them.
  const { done: formsDone, toggle: toggleFormDone } = useDoneMarks(
    Object.values(forms).flatMap((items) => items.flatMap((t) => (t.doneWhen ? [[t.key, t.doneWhen] as [string, string]] : []))),
  );
  const formsAt = useNow(renderedAt);
  const formsOf = (j: BoardJob) => forms[j.jobKey] ?? NO_FORMS;
  const hasFormToFill = (j: BoardJob) => formsFor(j).some((t) => isToFill(t, formsDone.has(t.key), formsAt));

  const currencies = useMemo(() => [...new Set(jobs.map((j) => j.currency).filter(Boolean))].sort(), [jobs]);
  const departments = useMemo(() => departmentOptions(jobs), [jobs]);
  const summaries = useMemo(
    () => new Map(jobs.map((j) => [j.jobKey, summarizeJob(j, myDepartment)])),
    [jobs, myDepartment],
  );
  // Applied on ERP (from the student's extension) or marked applied here.
  const isApplied = (j: BoardJob) => j.applied || marks.get(j.jobKey) === "applied";
  const stateOf = (j: BoardJob) => ({ applied: j.applied, mark: marks.get(j.jobKey) ?? null, status: j.status, forMe: j.forMe });
  // Forms matter for jobs the student applied to or can still apply to.
  const formsFor = (j: BoardJob) => (["applied", "to_act"].includes(myJobState(stateOf(j))) ? formsOf(j) : NO_FORMS);
  const allowedForMe = (j: BoardJob) => summaries.get(j.jobKey)?.eligibility.startsWith("Allowed for") ?? false;

  // The student's preferred role at a company (marked here): one request each, rolled back if it fails.
  async function choosePreference(company: string, jobKey: string | null, viaJob: string) {
    const before = prefs;
    const next = { ...prefs };
    if (jobKey) next[company] = jobKey;
    else delete next[company];
    setPrefs(next);
    const res = await fetch(`/api/jobs/${encodeURIComponent(jobKey ?? viaJob)}/preference`, { method: jobKey ? "PUT" : "DELETE" }).catch(
      () => null,
    );
    if (!res?.ok) setPrefs(before);
  }
  const preferenceFor = (j: BoardJob): PreferenceChoice | null => {
    if (!isApplied(j)) return null;
    const company = companyKeyOf(j.company);
    const roles = jobs.filter((o) => isApplied(o) && companyKeyOf(o.company) === company);
    if (roles.length < 2) return null;
    return {
      roles: roles.map((o) => ({ jobKey: o.jobKey, profile: o.profile })),
      preferred: prefs[company] ?? null,
      hasForm: prefForms.has(company),
      onChoose: (key) => choosePreference(company, key, j.jobKey),
    };
  };
  function PreferenceBadge({ job }: { job: BoardJob }) {
    const preferred = prefs[companyKeyOf(job.company)];
    if (!preferred || !isApplied(job)) return null;
    return preferred === job.jobKey ? (
      <span className="badge open">Your preference</span>
    ) : (
      <span className="badge closed">Not preferred</span>
    );
  }

  const now = new Date();
  const q = query.trim().toLowerCase();
  const min = parseFloat(minLpa);
  const driveFor = (j: BoardJob) => driveLabels[companyNameKey(j.company)];
  const matchesStatus = (j: BoardJob, s: Status) => {
    if (s === "all") return true;
    if (s === "soon") {
      const left = hoursLeft(j.resumeEnd, now);
      return j.status === "open" && left != null && left <= SOON_HOURS;
    }
    if (s === "early") {
      const d = driveFor(j);
      return Boolean(d?.inEarlyBasket || d?.day);
    }
    if (s === "applied") return isApplied(j);
    // An open row stays while its last form is ticked, so a slip can be undone where it happened.
    if (s === "forms") return hasFormToFill(j) || (expanded.has(j.jobKey) && formsFor(j).length > 0);
    return j.status === s;
  };
  // Every filter but the status: the status chips count what each would show with them.
  const matchesOthers = (j: BoardJob) => {
    if (mineOnly && j.forMe === false && !starred.has(j.jobKey) && !isApplied(j)) return false;
    if (hideNotInterested && marks.get(j.jobKey) === "not_interested") return false;
    // A job still waiting for its department list stays, marked "dept list pending"; so do jobs applied to or starred.
    if (myDepartment && j.listing && !allowedForMe(j) && !starred.has(j.jobKey) && !isApplied(j)) return false;
    if (currency && j.currency !== currency) return false;
    if (!Number.isNaN(min) && (j.currency !== "INR" || j.ctc == null || j.ctc / INR_PER_LPA < min)) return false;
    if (!q) return true;
    return `${j.company} ${j.profile} ${j.detail?.designation ?? ""}`.toLowerCase().includes(q);
  };
  const base = jobs.filter(matchesOthers);
  const counts = Object.fromEntries(STATUSES.map(({ value }) => [value, base.filter((j) => matchesStatus(j, value)).length]));
  // Applications counted the effective way unless the student chose every role (lib/jobs/preferences.ts).
  const effective = effectiveApplied(base.filter(isApplied), { preferenceCompanies: prefForms, preferences: prefs });
  const chipCount = (value: Status) => (value === "applied" && !countEveryRole ? effective : counts[value]);
  const visible = base.filter((j) => matchesStatus(j, status)).sort(SORTERS[sort]);

  // Pages of 25; any change of filters or sort goes back to the first page.
  const filtersKey = JSON.stringify([q, status, sort, myDepartment, currency, minLpa, mineOnly, hideNotInterested]);
  // A job linked from elsewhere (a push, the home page) opens on its own page until the student turns a page.
  const focusIndex = focusKey ? visible.findIndex((j) => j.jobKey === focusKey) : -1;
  const focusPage = focusIndex > 0 ? Math.floor(focusIndex / PAGE_SIZE) : 0;
  const [paging, setPaging] = useState<{ key: string; page: number } | null>(null);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const page = Math.min(paging ? (paging.key === filtersKey ? paging.page : 0) : focusPage, pages - 1);
  const goTo = (next: number) => {
    setPaging({ key: filtersKey, page: next });
    const results = document.getElementById("jobs-results");
    results?.scrollIntoView({ block: "start" });
    results?.focus({ preventScroll: true });
  };
  const shown = visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const filtered = Boolean(q || myDepartment || currency || minLpa || mineOnly || hideNotInterested || status !== "all");
  const clearFilters = () => {
    setQuery("");
    setStatus("all");
    setCurrency("");
    setMinLpa("");
    setMineOnly(false);
    setHideNotInterested(false);
    saveDepartment("");
  };

  const toggle = (key: string) => {
    if (!expanded.has(key)) loadPages(key);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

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

  /** Sets (or, with null, clears) the student's own mark; shown at once, undone if the board refuses. */
  // One request per job at a time, in click order, so the saved mark is the last one clicked.
  const markQueue = useRef(new Map<string, Promise<unknown>>());
  const markClicks = useRef(new Map<string, number>());

  async function setMark(key: string, mark: JobMark | null) {
    const before = marks.get(key) ?? null;
    const click = (markClicks.current.get(key) ?? 0) + 1;
    markClicks.current.set(key, click);
    const apply = (value: JobMark | null) =>
      setMarks((prev) => {
        const next = new Map(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      });
    apply(mark);
    const url = `/api/jobs/${encodeURIComponent(key)}/mark`;
    const send = () =>
      (mark
        ? fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ mark }) })
        : fetch(url, { method: "DELETE" })
      ).then((res) => res.ok, () => false);
    const saved = (markQueue.current.get(key) ?? Promise.resolve()).then(send);
    markQueue.current.set(key, saved);
    // Not saved (offline, signed out): show the mark it had, unless a later click has replaced this one.
    if (!(await saved) && markClicks.current.get(key) === click) apply(before);
  }

  return (
    <>
      <div className="jobs-filters">
        <div className="jobs-filters-row">
          <input
            type="search"
            placeholder="Search company, profile, description…"
            aria-label="Search jobs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select aria-label="Department" value={myDepartment} onChange={(e) => saveDepartment(e.target.value)}>
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="endDesc">Deadline: latest first</option>
            <option value="endAsc">Deadline: soonest first</option>
            <option value="ctc">CTC: high to low</option>
            <option value="company">Company A–Z</option>
          </select>
        </div>

        <div className="status-chips" role="group" aria-label="Status">
          {STATUSES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className="status-chip"
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
            >
              {label} <span className="chip-count">{chipCount(value)}</span>
            </button>
          ))}
        </div>
        {effective !== counts.applied && (
          <p className="small muted count-note">
            {countEveryRole
              ? `Applied counts every role: ${counts.applied}.`
              : `Applied counts ${effective} for your ${counts.applied} roles: a company with a preference form counts once.`}{" "}
            <button type="button" className="link-undo" onClick={() => setCountEveryRole(!countEveryRole)}>
              {countEveryRole ? "Count the effective way" : "Count every role"}
            </button>
          </p>
        )}

        <details className="more-filters">
          <summary>More filters</summary>
          <div className="filters">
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
            <label className="check">
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
              Hide jobs not open to me
            </label>
            {notInterested > 0 && (
              <label className="check">
                <input type="checkbox" checked={hideNotInterested} onChange={(e) => setHideNotInterested(e.target.checked)} />
                Hide not interested ({notInterested})
              </label>
            )}
          </div>
        </details>

        <p className="results-line" id="jobs-results" aria-live="polite" tabIndex={-1}>
          {visible.length
            ? `Showing ${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + shown.length} of ${visible.length} job${visible.length === 1 ? "" : "s"}`
            : "No jobs match"}
          {filtered && <span className="muted"> · filtered from {jobs.length}</span>}
          {filtered && (
            <button type="button" className="link-btn" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </p>

        {isAdmin && (
          <div className="admin-exports">
            <span className="small muted">Admin:</span>
            <a className="btn ghost small-btn" href={`/api/jobs/export?${new URLSearchParams({ scope: "open", dept: myDepartment })}`}>
              Open listings (Excel)
            </a>
            <a className="btn ghost small-btn" href={`/api/jobs/export?${new URLSearchParams({ scope: "all", dept: myDepartment })}`}>
              All jobs (Excel)
            </a>
          </div>
        )}
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th aria-label="Details" />
              <th>Company</th>
              <th className="hide-sm">Profile</th>
              <th>CTC</th>
              <th className="hide-sm">Selection</th>
              <th className="hide-sm">Resume window (IST)</th>
              <th>Status</th>
              <th aria-label="Star" />
            </tr>
          </thead>
          <tbody>
            {shown.map((j) => {
              const isOpen = expanded.has(j.jobKey);
              const state = myJobState(stateOf(j));
              const chip = STATE_CHIP[state];
              const summary = summaries.get(j.jobKey)!;
              const drive = driveFor(j);
              const hasBond = /^yes/i.test(summary.bond);
              const isStarred = starred.has(j.jobKey);
              const jdPdf = j.documents.find((d) => d.kind === "jd");
              // The whole row opens the details; its own buttons and links keep their meaning.
              const openFromRow = (e: MouseEvent) => {
                if (!(e.target as HTMLElement).closest("a, button, input, select")) toggle(j.jobKey);
              };
              return [
                <tr key={j.jobKey} className={isOpen ? "job is-open" : "job"} onClick={openFromRow}>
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
                    <div className="chips">
                      {chip && <span className={`badge ${chip.tone}`}>{chip.label}</span>}
                      {drive?.day && (
                        <span className={`badge ${drive.day === "Day 0" ? "urgent" : "upcoming"}`} title={drive.detail}>
                          {drive.day}
                        </span>
                      )}
                      {hasBond && (
                        <span className="badge urgent" title={`Bond: ${summary.bond}`}>
                          Bond
                        </span>
                      )}
                      <FormsBadge items={formsFor(j)} done={formsDone} now={formsAt} />
                      <PreferenceBadge job={j} />
                      {myDepartment && state !== "not_for_you" && (
                        <span className={`badge ${!j.listing ? "upcoming" : allowedForMe(j) ? "open" : "closed"}`}>
                          {!j.listing ? "dept list pending" : allowedForMe(j) ? "my dept" : "not my dept"}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="hide-sm">
                    {j.profile}
                    {jdPdf && (
                      <div>
                        <a className="doc-link" href={jdPdf.url} target="_blank" rel="noopener noreferrer">
                          JD (PDF)
                        </a>
                      </div>
                    )}
                  </td>
                  <td className="mono">{formatCtc(j.ctc, j.currency)}</td>
                  <td className="small hide-sm">
                    <SelectionLine summary={summaries.get(j.jobKey)!} />
                  </td>
                  <td className="mono hide-sm">
                    {formatIst(j.resumeStart)}
                    <div className="muted">→ {formatIst(j.resumeEnd)}</div>
                  </td>
                  <td>
                    <StatusBadge job={j} state={state} />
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
                    <td colSpan={8} className="detail-cell">
                      <div className="small muted" style={{ marginBottom: 8 }}>
                        {j.profile}
                      </div>
                      <JobDetail
                        job={j}
                        pages={pagesOf(j)}
                        summary={summaries.get(j.jobKey)!}
                        myDepartment={myDepartment}
                        mark={marks.get(j.jobKey) ?? null}
                        onMark={(mark) => setMark(j.jobKey, mark)}
                        state={state}
                        markable={canMark(stateOf(j))}
                        forms={{ items: formsFor(j), done: formsDone, onDone: toggleFormDone, now: formsAt }}
                        preference={preferenceFor(j)}
                      />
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

      {pages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" className="btn ghost" onClick={() => goTo(page - 1)} disabled={page === 0}>
            Previous
          </button>
          <span className="small">
            Page {page + 1} of {pages}
          </span>
          <button type="button" className="btn ghost" onClick={() => goTo(page + 1)} disabled={page >= pages - 1}>
            Next
          </button>
        </nav>
      )}
    </>
  );
}
