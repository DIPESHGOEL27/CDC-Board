import Link from "next/link";
import type { CompanyProgress, Phase, Stage, You } from "@/lib/companies/progress";

const PHASES: { phase: Phase; title: string; note: string }[] = [
  { phase: "offers", title: "Results out", note: "CDC has posted the offers." },
  { phase: "interviews", title: "Interviews", note: "The interview shortlist is out; results pending." },
  { phase: "test_upcoming", title: "Test coming up", note: "A test is scheduled or its shortlist just came out." },
  { phase: "test_done", title: "Test done, waiting", note: "No interview shortlist or results yet." },
  { phase: "cv_open", title: "CV submission open", note: "Still taking applications." },
  { phase: "cv_closed", title: "CV closed, waiting", note: "No test or interview shortlist yet." },
];

const STAGE_LABEL: Record<Stage, [past: string, future: string]> = {
  cv: ["CV closed", "CV closes"],
  ppt: ["PPT", "PPT"],
  test_shortlist: ["Test shortlist", "Test shortlist"],
  test: ["Test", "Test"],
  interview_shortlist: ["Interview shortlist", "Interview shortlist"],
  offers: ["Offers", "Offers"],
};

const YOU_CHIP: Record<NonNullable<You>, { label: string; tone: string }> = {
  applied: { label: "Applied", tone: "open" },
  not_interested: { label: "Not interested", tone: "closed" },
  open_to_you: { label: "Open to you", tone: "upcoming" },
  not_for_you: { label: "Not open to you", tone: "closed" },
  not_applied: { label: "Not applied", tone: "closed" },
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function Trail({ company }: { company: CompanyProgress }) {
  return (
    <ol className="trail" aria-label={`Stages at ${company.name}`}>
      {company.steps.map((s, i) => (
        <li key={`${s.stage}-${s.at}-${i}`} className={s.past ? "past" : "next"}>
          {s.past ? "✓ " : <span className="sr-only">Upcoming: </span>}
          {STAGE_LABEL[s.stage][s.past ? 0 : 1]} <span className="muted">{day(s.at)}</span>
        </li>
      ))}
    </ol>
  );
}

function Row({ company }: { company: CompanyProgress }) {
  const chip = company.you ? YOU_CHIP[company.you] : null;
  return (
    <li className="progress-row">
      <div className="progress-name">
        <Link className="company" href={`/jobs?job=${encodeURIComponent(company.jobKeys[0])}`}>
          {company.name}
        </Link>
        {chip && <span className={`badge ${chip.tone}`}>{chip.label}</span>}
        {company.profiles.length > 0 && <span className="small muted">{company.profiles.join(" · ")}</span>}
      </div>
      <Trail company={company} />
    </li>
  );
}

/** Where every company's process stands, grouped by stage, with the student's own companies counted first. */
export function CompanyProgressView({ companies, mineOnly }: { companies: CompanyProgress[]; mineOnly: boolean }) {
  const applied = companies.filter((c) => c.you === "applied");
  const shown = mineOnly ? applied : companies;
  const count = (phase: Phase) => applied.filter((c) => c.phase === phase).length;

  return (
    <>
      {applied.length > 0 && (
        <section className="card card-pad progress-summary" aria-labelledby="mine-summary">
          <h2 id="mine-summary">The {applied.length} companies you applied to</h2>
          <dl className="pulse compact">
            {PHASES.map(({ phase, title }) => (
              <div key={phase} className={count(phase) ? undefined : "zero"}>
                <dt>{title}</dt>
                <dd>{count(phase)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="toolbar">
        <Link className={`btn${mineOnly ? " ghost" : ""}`} href="/jobs?view=companies" aria-current={mineOnly ? undefined : "page"}>
          All companies ({companies.length})
        </Link>
        <Link className={`btn${mineOnly ? "" : " ghost"}`} href="/jobs?view=companies&mine=1" aria-current={mineOnly ? "page" : undefined}>
          Applied ({applied.length})
        </Link>
      </div>

      {PHASES.map(({ phase, title, note }) => {
        const rows = shown.filter((c) => c.phase === phase);
        if (!rows.length) return null;
        return (
          <section key={phase} className="card progress-group" aria-labelledby={`phase-${phase}`}>
            <div className="card-pad">
              <h2 id={`phase-${phase}`}>
                {title} <span className="muted">({rows.length})</span>
              </h2>
              <p className="small muted card-note">{note}</p>
            </div>
            <ul className="list">
              {rows.map((c) => (
                <Row key={c.key} company={c} />
              ))}
            </ul>
          </section>
        );
      })}
      {!shown.length && (
        <p className="empty">{mineOnly ? "No companies you applied to yet." : "No companies on the board yet."}</p>
      )}
      <p className="small muted">
        Read from CDC&apos;s notices and schedule: test shortlists, room lists, interview shortlists and offers. A company
        whose notices CDC hasn&apos;t posted yet stays at its last known stage.
      </p>
    </>
  );
}
