import type { BoardJob } from "@/lib/board";
import type { JobMark } from "@/lib/db/schema";
import type { JobSummary } from "@/lib/jobs/summary";
// Job text comes from one contributor's upload, so web addresses in it stay plain text (never links).
import { unwrapLines } from "@/lib/text/format";

type Props = {
  job: BoardJob;
  summary: JobSummary;
  myDepartment: string;
  mark: JobMark | null;
  onMark: (mark: JobMark | null) => void;
};
type Row = [label: string, key: keyof JobSummary];

type MarkProps = { mark: JobMark | null; onMark: (mark: JobMark | null) => void; appliedOnErp: boolean };

/** The student's own note on the job, pressed again to clear. Marked jobs send no more reminders. */
function MarkButtons({ mark, onMark, appliedOnErp }: MarkProps) {
  if (appliedOnErp) {
    return (
      <div className="mark-row">
        <span className="badge open">Applied on ERP</span>
        <span className="small muted">No more reminders for this job.</span>
      </div>
    );
  }
  const button = (value: JobMark, label: string) => (
    <button type="button" className="btn ghost mark-btn" aria-pressed={mark === value} onClick={() => onMark(mark === value ? null : value)}>
      {mark === value ? `✓ ${label}` : label}
    </button>
  );
  return (
    <div className="mark-row">
      {button("applied", "Applied")}
      {button("not_interested", "Not interested")}
      <span className="small muted">
        {mark ? "No more reminders for this job." : "Mark it to stop its reminders on your phone."}
      </span>
    </div>
  );
}

// Same facts, in the same order, as the "Listings" sheet students keep for themselves.
const SELECTION: Row[] = [
  ["CGPA cut-off", "cgpaCutoff"],
  ["Shortlist from resumes", "shortlistFromResumes"],
  ["Written test", "writtenTest"],
  ["Test mode", "testMode"],
  ["Backlog eligibility", "backlog"],
  ["Open to PwD/DAP", "pwd"],
  ["Bond", "bond"],
];
const PAY: Row[] = [
  ["Gross (p.a.)", "gross"],
  ["Base salary", "base"],
  ["Joining bonus", "joiningBonus"],
  ["Relocation bonus", "relocationBonus"],
  ["Retention bonus", "retentionBonus"],
  ["1st year CTC", "firstYearCtc"],
];

function Facts({ rows, summary }: { rows: Row[]; summary: JobSummary }) {
  const filled = rows.filter(([, key]) => summary[key]);
  if (!filled.length) return null;
  return (
    <dl className="facts">
      {filled.map(([label, key]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>{String(summary[key])}</dd>
        </div>
      ))}
    </dl>
  );
}

function Documents({ job }: { job: BoardJob }) {
  if (!job.documents.length) return null;
  return (
    <section>
      <h3>Files on ERP</h3>
      <ul className="documents">
        {job.documents.map((d) => (
          <li key={d.kind}>
            <a href={d.url} target="_blank" rel="noopener noreferrer">
              {d.label} (PDF)
            </a>
          </li>
        ))}
      </ul>
      <p className="muted small">Opens ERP&apos;s copy in a new tab; sign in to ERP in this browser first.</p>
    </section>
  );
}

function Description({ job, summary }: { job: BoardJob; summary: JobSummary }) {
  const hasPdf = job.documents.some((d) => d.kind === "jd");
  return (
    <section>
      <h3>Job description</h3>
      {summary.description ? (
        <div className="jd">{unwrapLines(summary.description)}</div>
      ) : (
        <p className="muted small">
          {hasPdf ? "The job description is in the PDF above." : "ERP has no written job description for this listing."}
        </p>
      )}
    </section>
  );
}

export function JobDetail({ job, summary, myDepartment, mark, onMark }: Props) {
  if (!job.detail && !job.listing) {
    return (
      <div className="detail">
        <MarkButtons mark={mark} onMark={onMark} appliedOnErp={job.applied} />
        <Documents job={job} />
        <p className="muted small">Details arrive once an eligible contributor&apos;s extension syncs them.</p>
      </div>
    );
  }
  const departments = job.listing?.departments ?? [];
  const allFields = Object.entries(job.detail?.fields ?? {}).filter(([, v]) => v);

  // The JD gets the wide column; the facts students compare across jobs sit beside it.
  return (
    <div className="detail">
      <MarkButtons mark={mark} onMark={onMark} appliedOnErp={job.applied} />
      {summary.eligibility && <p className="eligibility">{summary.eligibility}</p>}

      <div className="detail-grid">
        <div className="detail-main">
          <Description job={job} summary={summary} />
          {summary.skills && (
            <section>
              <h3>Required skills</h3>
              <p>{summary.skills}</p>
            </section>
          )}
        </div>

        <aside className="detail-side">
          <Documents job={job} />
          <section>
            <h3>Selection</h3>
            <Facts rows={SELECTION} summary={summary} />
          </section>
          <section>
            <h3>Pay</h3>
            <Facts rows={PAY} summary={summary} />
            {summary.ctcBreakup && <div className="desc small">{summary.ctcBreakup}</div>}
          </section>
        </aside>
      </div>

      {departments.length > 0 && (
        <details>
          <summary>Allowed departments and degrees ({departments.length})</summary>
          <ul className="departments">
            {departments.map((d) => (
              <li key={d.name} className={d.name === myDepartment ? "mine" : undefined}>
                <b>{d.name}</b>
                <ul>
                  {d.programs.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}

      {allFields.length > 0 && (
        <details>
          <summary>Everything on ERP&apos;s details page</summary>
          <dl className="fields">
            {allFields.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <div className="small muted">
        {job.detail?.formType || "—"} · Company {job.comId} · JNF {job.jnfId} · {job.year}
      </div>
    </div>
  );
}
