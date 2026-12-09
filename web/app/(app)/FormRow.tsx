import Link from "next/link";
import { formState, type Todo } from "@/lib/actions/todos";
import { formatDuration } from "@/lib/format";

const URGENT_HOURS = 6;
const HOUR_MS = 60 * 60 * 1000;
const UNCONFIRMED = "Only one student's copy of this notice so far. Check the notice if the link looks wrong.";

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

export const formWhat = (todo: Todo) => (todo.kind === "form" ? "Fill the form" : "Apply on the portal");
/** What screen readers hear for a row's buttons: a checklist can hold several look-alike rows. */
export const formLabel = (todo: Todo, withCompany: boolean) =>
  `${withCompany ? `${todo.company}: ` : ""}${formWhat(todo)}, ${where(todo)}${todo.posted ? `, notice of ${todo.posted}` : ""}`;

/** Open the form or portal (when there's a link), read the notice, and tick it off. */
export function FormActions({ todo, done, onDone, label }: { todo: Todo; done: boolean; onDone: (done: boolean) => void; label: string }) {
  return (
    <div className="todo-actions">
      {todo.url && (
        // A link no second student has confirmed yet looks and reads as such: one student could have planted it.
        <a
          className={todo.confirmed ? "btn" : "btn ghost"}
          href={todo.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${todo.kind}${todo.confirmed ? "" : ", unconfirmed link"}: ${label}`}
          title={todo.confirmed ? undefined : UNCONFIRMED}
        >
          Open {todo.kind}
          {!todo.confirmed && <span className="unconfirmed"> · unconfirmed</span>}
        </a>
      )}
      {/* Without a link (an unknown site, not yet confirmed by a second student) the notice is where it is. */}
      <Link prefetch={false} className="btn ghost" href={`/notices?q=${encodeURIComponent(todo.company)}`} aria-label={`Notice: ${label}`}>
        Notice
      </Link>
      <button type="button" className="btn ghost mark-btn" aria-pressed={done} aria-label={`Done: ${label}`} onClick={() => onDone(!done)}>
        {done ? "✓ Done" : "Done"}
      </button>
    </div>
  );
}

/** Where the form is: "Google Form", or the site's name. */
export function FormWhere({ todo }: { todo: Todo }) {
  return <>{where(todo)}</>;
}

/** A form or portal CDC asked students to fill: where it is, its deadline, and a Done tick. */
export function FormRow({ todo, doneWhen, now, onDone, showCompany = true }: Props) {
  const done = doneWhen !== undefined;
  const what = formWhat(todo);
  const label = formLabel(todo, showCompany);
  return (
    <li className={`todo${done ? " is-done" : ""}`}>
      <div className="todo-main">
        {showCompany ? (
          <>
            <span>
              <span className="company">{todo.company}</span>
              {todo.extended && <span className="badge source">Extended</span>}
            {todo.onlyIfNoLink && <span className="badge closed">Only if your link didn&apos;t arrive</span>}
              {todo.relevance === "applied" && <span className="badge open">You applied</span>}
              {todo.relevance === "shown" && <span className="badge upcoming">Shown to you</span>}
            </span>
            <span className="small muted">
              {what} · <FormWhere todo={todo} />
            </span>
          </>
        ) : (
          <span>
            <span className="company">
              {what} · {where(todo)}
            </span>
            {todo.extended && <span className="badge source">Extended</span>}
            {todo.onlyIfNoLink && <span className="badge closed">Only if your link didn&apos;t arrive</span>}
          </span>
        )}
        <span className="small">
          <When todo={todo} doneWhen={doneWhen} now={now} />
          {!showCompany && todo.posted && <span className="muted"> · notice of {todo.posted}</span>}
        </span>
      </div>
      <FormActions todo={todo} done={done} onDone={onDone} label={label} />
    </li>
  );
}
