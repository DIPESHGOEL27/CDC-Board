import type { BoardJob } from "@/lib/board";
import type { JobSummary } from "@/lib/jobs/summary";

type Props = { job: BoardJob; summary: JobSummary; myDepartment: string };
type Row = [label: string, key: keyof JobSummary];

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

export function JobDetail({ job, summary, myDepartment }: Props) {
  if (!job.detail && !job.listing) {
    return <p className="muted small">Details arrive once an eligible contributor&apos;s extension syncs them.</p>;
  }
  const departments = job.listing?.departments ?? [];
  const allFields = Object.entries(job.detail?.fields ?? {}).filter(([, v]) => v);

  return (
    <div className="detail">
      {summary.eligibility && <p className="eligibility">{summary.eligibility}</p>}

      <section>
        <h3>Selection</h3>
        <Facts rows={SELECTION} summary={summary} />
      </section>

      <section>
        <h3>Pay</h3>
        <Facts rows={PAY} summary={summary} />
        {summary.ctcBreakup && <div className="desc small">{summary.ctcBreakup}</div>}
      </section>

      {summary.skills && (
        <section>
          <h3>Required skills</h3>
          <p>{summary.skills}</p>
        </section>
      )}

      {summary.description && (
        <section>
          <h3>Job description</h3>
          <div className="desc">{summary.description}</div>
        </section>
      )}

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
