import type { Todo } from "@/lib/actions/todos";
import type { BoardJob } from "@/lib/board";
import type { JobMark } from "@/lib/db/schema";
import type { MyJobState } from "@/lib/jobs/my-state";
import { summarizeJob, type JobSummary } from "@/lib/jobs/summary";
// Job text comes from one contributor's upload, so web addresses in it stay plain text (never links).
import { unwrapLines } from "@/lib/text/format";
import { FormRow } from "../FormRow";
import type { PagesState } from "./useJobPages";

/** The forms CDC's notices asked for at this company, with the student's ticks. */
export type FormChecklist = {
  items: Todo[];
  done: Map<string, string>;
  onDone: (key: string, done: boolean) => void;
  now: number;
};

/** The student's applied roles at this company, and which one they put first on its preference form. */
export type PreferenceChoice = {
  roles: { jobKey: string; profile: string }[];
  preferred: string | null;
  /** CDC posted a preference form for this company. */
  hasForm: boolean;
  onChoose: (jobKey: string | null) => void;
};

type Props = {
  /** The job as the list has it (trimmed: no JD, department names only); `pages` brings the rest. */
  job: BoardJob;
  pages: PagesState;
  summary: JobSummary;
  myDepartment: string;
  mark: JobMark | null;
  onMark: (mark: JobMark | null) => void;
  /** Where the job stands for the student (lib/jobs/my-state.ts), and whether they can mark it. */
  state: MyJobState;
  markable: boolean;
  forms: FormChecklist;
  /** Shown when the student applied to two or more of the company's roles. */
  preference: PreferenceChoice | null;
};

/**
 * Which role the student put first on the company's preference form: CDC considers them for that role only, and
 * students forget which one they picked. Tapping the marked role again clears it.
 */
function Preference({ roles, preferred, hasForm, onChoose }: PreferenceChoice) {
  return (
    <section className="preference">
      <h3>Your preference at this company</h3>
      <p className="small muted">
        {hasForm
          ? "CDC's preference form asks which of these roles you want; you're considered for that one only."
          : "If CDC asks for a preference form, you're considered only for the role you put first."}{" "}
        Mark it here so you remember.
      </p>
      <div className="preference-roles" role="radiogroup" aria-label="Preferred role">
        {roles.map((r) => {
          const chosen = preferred === r.jobKey;
          return (
            <button
              key={r.jobKey}
              type="button"
              role="radio"
              aria-checked={chosen}
              className={`btn small${chosen ? "" : " ghost"}`}
              onClick={() => onChoose(chosen ? null : r.jobKey)}
            >
              {chosen ? "✓ " : ""}
              {r.profile || "This role"}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Every form and portal for the company, closed ones too, so a forgotten form shows up before it's filled twice. */
function Checklist({ items, done, onDone, now }: FormChecklist) {
  if (!items.length) return null;
  // Forms for missing test links concern a few students, so they don't count towards "done".
  const counted = items.filter((t) => !t.onlyIfNoLink);
  const ticked = counted.filter((t) => done.has(t.key)).length;
  return (
    <section className="checklist">
      <h3>
        Forms for this company{counted.length > 0 && ` · ${ticked} of ${counted.length} done`}
      </h3>
      <ul className="list">
        {items.map((t) => (
          <FormRow
            key={t.key}
            todo={t}
            doneWhen={done.get(t.key)}
            now={now}
            onDone={(v) => onDone(t.key, v)}
            showCompany={false}
          />
        ))}
      </ul>
      <p className="small muted">From CDC&apos;s notices. Tick each one once you&apos;ve filled it; ticked forms get no reminders.</p>
    </section>
  );
}
type Row = [label: string, key: keyof JobSummary];

type MarkProps = { mark: JobMark | null; onMark: (mark: JobMark | null) => void; appliedOnErp: boolean; state: MyJobState; markable: boolean };

const NOTHING_TO_DO: Partial<Record<MyJobState, string>> = {
  not_for_you: "ERP doesn't show you this job, so there's nothing to apply to. It's here for reference.",
  not_applied: "CV submission closed without an application from you.",
};

/** The student's own note on the job, pressed again to clear. Marked jobs send no more reminders. */
function MarkButtons({ mark, onMark, appliedOnErp, state, markable }: MarkProps) {
  if (appliedOnErp) {
    return (
      <div className="mark-row">
        <span className="badge open">Applied on ERP</span>
        <span className="small muted">No more reminders for this job.</span>
      </div>
    );
  }
  if (!markable) {
    const why = NOTHING_TO_DO[state];
    return why ? <p className="small muted mark-row">{why}</p> : null;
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

export function JobDetail({ job: listed, pages, summary: listedSummary, myDepartment, mark, onMark, state, markable, forms, preference }: Props) {
  if (pages.status !== "ready") {
    return (
      <div className="detail">
        <MarkButtons mark={mark} onMark={onMark} appliedOnErp={listed.applied} state={state} markable={markable} />
        <Checklist {...forms} />
      {preference && <Preference {...preference} />}
        <Documents job={listed} />
        <p className="muted small" role="status">
          {pages.status === "loading"
            ? "Loading the job description and details…"
            : "Couldn't load this job's details. Close it and open it again to retry."}
        </p>
      </div>
    );
  }
  const job: BoardJob = { ...listed, ...pages.pages, trimmed: false };
  const summary = listed.trimmed ? summarizeJob(job, myDepartment) : listedSummary;
  if (!job.detail && !job.listing) {
    return (
      <div className="detail">
        <MarkButtons mark={mark} onMark={onMark} appliedOnErp={job.applied} state={state} markable={markable} />
        <Checklist {...forms} />
      {preference && <Preference {...preference} />}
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
      <MarkButtons mark={mark} onMark={onMark} appliedOnErp={job.applied} state={state} markable={markable} />
      <Checklist {...forms} />
      {preference && <Preference {...preference} />}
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
