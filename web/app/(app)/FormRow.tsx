import Link from "next/link";
import { formState, type Todo } from "@/lib/actions/todos";
import { formatDuration } from "@/lib/format";

const URGENT_HOURS = 6;
const HOUR_MS = 60 * 60 * 1000;

const where = (t: Todo) => (t.kind === "form" && (t.host === "forms.gle" || t.host === "docs.google.com") ? "Google Form" : t.host);

type Props = {
  todo: Todo;
  /** When it was ticked off; undefined while it isn't. */
  doneWhen: string | undefined;
  now: number;
  onDone: (done: boolean) => void;
  /** On the home page; a job's own checklist leaves the company out. */
  showCompany?: boolean;
};

function When({ todo, doneWhen, now }: Pick<Props, "todo" | "doneWhen" | "now">) {
  const state = formState(todo, doneWhen !== undefined, now);
  if (state === "done") return <span className="done-when">✓ Ticked off {doneWhen === "just now" ? "just now" : doneWhen}</span>;
  if (state === "undated") return <span className="muted">No deadline given</span>;
  if (state === "missed") {
    return (
      <>
        <span className="badge urgent">Missed?</span> <span className="muted">closed {todo.due}</span>
      </>
    );
  }
  const left = (new Date(todo.deadline as string).getTime() - now) / HOUR_MS;
  return (
    <>
      <span className={`badge countdown ${left <= URGENT_HOURS ? "urgent" : "open"}`}>{formatDuration(left)} left</span>{" "}
      <span className="muted">due {todo.due}</span>
    </>
  );
}

/** A form or portal CDC asked students to fill: where it is, its deadline, and a Done tick. */
export function FormRow({ todo, doneWhen, now, onDone, showCompany = true }: Props) {
  const done = doneWhen !== undefined;
  const what = todo.kind === "form" ? "Fill the form" : "Apply on the portal";
  // A checklist can hold several look-alike rows; screen readers hear which form each button is for.
  const label = `${showCompany ? `${todo.company}: ` : ""}${what}, ${where(todo)}${todo.posted ? `, notice of ${todo.posted}` : ""}`;
  return (
    <li className={`todo${done ? " is-done" : ""}`}>
      <div className="todo-main">
        {showCompany ? (
          <>
            <span>
              <span className="company">{todo.company}</span>
              {todo.extended && <span className="badge source">Extended</span>}
              {todo.relevance === "applied" && <span className="badge open">You applied</span>}
              {todo.relevance === "shown" && <span className="badge upcoming">Shown to you</span>}
            </span>
            <span className="small muted">
              {what} · {where(todo)}
            </span>
          </>
        ) : (
          <span>
            <span className="company">
              {what} · {where(todo)}
            </span>
            {todo.extended && <span className="badge source">Extended</span>}
          </span>
        )}
        <span className="small">
          <When todo={todo} doneWhen={doneWhen} now={now} />
          {!showCompany && todo.posted && <span className="muted"> · notice of {todo.posted}</span>}
        </span>
      </div>
      <div className="todo-actions">
        {todo.url ? (
          <a className="btn ghost" href={todo.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${todo.kind}: ${label}`}>
            Open {todo.kind}
          </a>
        ) : (
          // The link shows here once a second student's extension confirms the notice.
          <Link className="btn ghost" href={`/notices?q=${encodeURIComponent(todo.company)}`} aria-label={`See notice: ${label}`}>
            See notice
          </Link>
        )}
        <button
          type="button"
          className="btn ghost mark-btn"
          aria-pressed={done}
          aria-label={`Done: ${label}`}
          onClick={() => onDone(!done)}
        >
          {done ? "✓ Done" : "Done"}
        </button>
      </div>
    </li>
  );
}
