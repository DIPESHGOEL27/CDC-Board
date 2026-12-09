"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CompanyDriveLabel } from "@/lib/companies/labels";
import type { CompanyProgress as FullProgress, Phase, Stage, TrackStep, You } from "@/lib/companies/progress";

/** What the view needs: the track, not the raw steps it was built from (less to send to the phone). */
export type CompanyProgress = Omit<FullProgress, "steps"> & { drive?: CompanyDriveLabel | null };

const PAGE = 20;

type Filter = "all" | "early" | "cv_open" | "test_pending" | "test_done" | "interviews" | "offers";

const FILTERS: { value: Filter; label: string; phases: Phase[] }[] = [
  { value: "all", label: "All", phases: [] },
  { value: "early", label: "Day 0–2", phases: [] },
  { value: "cv_open", label: "CV open", phases: ["cv_open"] },
  { value: "test_pending", label: "Test pending", phases: ["cv_closed", "test_upcoming"] },
  { value: "test_done", label: "Test done", phases: ["test_done"] },
  { value: "interviews", label: "Interviews", phases: ["interviews"] },
  { value: "offers", label: "Results out", phases: ["offers"] },
];

const STAGE_LABEL: Record<Stage, string> = {
  ppt: "PPT",
  cv: "CV",
  test_shortlist: "Test shortlist",
  test: "Test",
  round2_shortlist: "Round 2 shortlist",
  round2: "Round 2",
  interview_shortlist: "Interview shortlist",
  offers: "Offers",
};

const STATE_MARK: Record<TrackStep["state"], string> = { done: "✓", open: "●", upcoming: "◷", waiting: "○", skipped: "–" };
const STATE_WORD: Record<TrackStep["state"], string> = {
  done: "done",
  open: "open now",
  upcoming: "coming up",
  waiting: "not yet",
  skipped: "skipped",
};

const YOU_CHIP: Record<NonNullable<You>, { label: string; tone: string }> = {
  applied: { label: "Applied", tone: "open" },
  not_interested: { label: "Not interested", tone: "closed" },
  open_to_you: { label: "Open to you", tone: "upcoming" },
  not_for_you: { label: "Not for you", tone: "closed" },
  not_applied: { label: "Not applied", tone: "closed" },
};

// CDC posts the final interview shortlists just before the placement season opens.
const INTERVIEW_SHORTLIST_HINT = "usually late November";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function nextLine(next: TrackStep | null): string {
  if (!next) return "Results out";
  const label = STAGE_LABEL[next.stage];
  if (next.state === "open") return next.at ? `CV submission open till ${day(next.at)}` : "CV submission open";
  if (next.state === "upcoming") return next.at ? `${label} on ${day(next.at)}` : `${label} coming up`;
  const hint = next.stage === "interview_shortlist" ? ` · ${INTERVIEW_SHORTLIST_HINT}` : "";
  return `Waiting for ${label.toLowerCase()}${hint}`;
}

function Track({ company }: { company: CompanyProgress }) {
  return (
    <ol className="track" aria-label={`Stages at ${company.name}`}>
      {company.track.map((s) => (
        <li key={s.stage} className={`track-step ${s.state}`} title={`${STAGE_LABEL[s.stage]}: ${STATE_WORD[s.state]}`}>
          <span aria-hidden="true">{STATE_MARK[s.state]}</span> {STAGE_LABEL[s.stage]}
          {s.at && s.state !== "skipped" && <span className="track-date">{day(s.at)}</span>}
          <span className="sr-only">, {STATE_WORD[s.state]}</span>
        </li>
      ))}
    </ol>
  );
}

// Roles shown before "+N more": some companies list a dozen long role names, which made their row very tall.
const ROLES_SHOWN = 2;

/** The company's roles, two lines at most until opened; the toggle sits outside the clamp so it never gets cut off. */
function Roles({ profiles }: { profiles: string[] }) {
  const [open, setOpen] = useState(false);
  if (!profiles.length) return null;
  const all = profiles.join(" · ");
  const hidden = profiles.length - ROLES_SHOWN;
  const text = open || hidden <= 0 ? all : profiles.slice(0, ROLES_SHOWN).join(" · ");
  return (
    <span className="small muted progress-roles">
      <span className={open ? undefined : "clamped"} title={open ? undefined : all}>
        {text}
      </span>
      {hidden > 0 && (
        <button type="button" className="link-undo roles-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : `+${hidden} more ${hidden === 1 ? "role" : "roles"}`}
        </button>
      )}
    </span>
  );
}

function Row({ company }: { company: CompanyProgress }) {
  const chip = company.you ? YOU_CHIP[company.you] : null;
  const waiting = company.next?.state === "waiting";
  return (
    <li className="progress-row">
      <div className="progress-name">
        <Link prefetch={false} className="company" href={`/jobs?job=${encodeURIComponent(company.jobKeys[0])}`}>
          {company.name}
        </Link>
        {company.drive?.day && (
          <span className={`badge ${company.drive.day === "Day 0" ? "urgent" : "upcoming"}`} title={company.drive.detail}>
            {company.drive.day}
          </span>
        )}
        {company.drive?.intraday?.reportingRoom && (
          <span className="badge source" title={company.drive.intraday.allottedRooms || company.drive.intraday.mode}>
            {company.drive.intraday.mode ? `${company.drive.intraday.mode} · ` : ""}Report {company.drive.intraday.reportingRoom}
          </span>
        )}
        {chip && <span className={`badge ${chip.tone}`}>{chip.label}</span>}
        <Roles profiles={company.profiles} />
        <span className={`progress-next${waiting ? " waiting" : ""}`}>Next: {nextLine(company.next)}</span>
      </div>
      <Track company={company} />
    </li>
  );
}

/** Every company's hiring track (PPT, CV, tests, round 2, interviews, offers), filterable by where it stands. */
export function CompanyProgressView({ companies, mineOnly }: { companies: CompanyProgress[]; mineOnly: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [appliedOnly, setAppliedOnly] = useState(mineOnly);
  const [query, setQuery] = useState("");
  // Rows render a page at a time as the student scrolls; a new search or filter starts from the first page.
  const [paging, setPaging] = useState<{ key: string; count: number }>({ key: "", count: PAGE });
  const sentinel = useRef<HTMLLIElement>(null);

  const q = query.trim().toLowerCase();
  const base = companies.filter((c) => (!appliedOnly || c.you === "applied") && (!q || c.name.toLowerCase().includes(q)));
  const inFilter = (c: CompanyProgress, f: Filter) =>
    f === "all" ||
    (f === "early" ? Boolean(c.drive?.inEarlyBasket || c.drive?.day) : FILTERS.find((x) => x.value === f)!.phases.includes(c.phase));
  const matching = base.filter((c) => inFilter(c, filter));
  const pagingKey = JSON.stringify([q, filter, appliedOnly]);
  const count = paging.key === pagingKey ? paging.count : PAGE;
  const shown = matching.slice(0, count);
  const more = matching.length > shown.length;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setPaging({ key: pagingKey, count: count + PAGE });
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [more, pagingKey, count]);
  const applied = companies.filter((c) => c.you === "applied").length;

  return (
    <>
      <div className="toolbar progress-toolbar">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a company…"
          aria-label="Search companies"
        />
        <label className="toggle">
          <input type="checkbox" checked={appliedOnly} onChange={(e) => setAppliedOnly(e.target.checked)} /> Only the {applied}{" "}
          I applied to
        </label>
      </div>
      <div className="status-chips" role="group" aria-label="Where the company stands">
        {FILTERS.map(({ value, label }) => (
          <button key={value} type="button" className="status-chip" aria-pressed={filter === value} onClick={() => setFilter(value)}>
            {label} <span className="chip-count">{base.filter((c) => inFilter(c, value)).length}</span>
          </button>
        ))}
      </div>

      <section className="card progress-group" aria-label="Companies">
        {shown.length ? (
          <ul className="list">
            {shown.map((c) => (
              <Row key={c.key} company={c} />
            ))}
            {more && (
              <li ref={sentinel} className="progress-more small muted" aria-live="polite">
                Showing {shown.length} of {matching.length}…
              </li>
            )}
          </ul>
        ) : (
          <p className="empty">{appliedOnly ? "None of the companies you applied to are here." : "No companies match."}</p>
        )}
      </section>

      <p className="small muted">
        ✓ done · ● open now · ◷ coming up · ○ not yet · – skipped. Read from CDC&apos;s schedule and notices: test
        shortlists, room lists, round 2, interview shortlists and offers. A company stays at its last known stage until CDC
        posts the next.
      </p>
    </>
  );
}
