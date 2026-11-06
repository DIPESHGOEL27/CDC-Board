"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { Todo } from "@/lib/actions/todos";
import { formatDuration } from "@/lib/format";

const URGENT_HOURS = 6;
const HOUR_MS = 60 * 60 * 1000;

const where = (t: Todo) => (t.kind === "form" && (t.host === "forms.gle" || t.host === "docs.google.com") ? "Google Form" : t.host);

function Row({ todo, now, onDone }: { todo: Todo; now: number; onDone: (done: boolean) => void }) {
  const left = todo.deadline ? (new Date(todo.deadline).getTime() - now) / HOUR_MS : null;
  const what = todo.kind === "form" ? "Fill the form" : "Apply on the portal";
  return (
    <li className={`todo${todo.done ? " is-done" : ""}`}>
      <div className="todo-main">
        <span>
          <span className="company">{todo.company}</span>
          {todo.extended && <span className="badge source">Extended</span>}
          {todo.relevance === "applied" && <span className="badge open">You applied</span>}
          {todo.relevance === "shown" && <span className="badge upcoming">Shown to you</span>}
        </span>
        <span className="small muted">
          {what} · {where(todo)}
        </span>
        <span className="small">
          {left == null ? (
            <span className="muted">No deadline given</span>
          ) : (
            <>
              <span className={`badge countdown ${left <= URGENT_HOURS && !todo.done ? "urgent" : "open"}`}>
                {formatDuration(left)} left
              </span>{" "}
              <span className="muted">due {todo.due}</span>
            </>
          )}
        </span>
      </div>
      <div className="todo-actions">
        {todo.url ? (
          <a className="btn ghost" href={todo.url} target="_blank" rel="noopener noreferrer">
            Open {todo.kind}
          </a>
        ) : (
          // The link shows here once a second student's extension confirms the notice.
          <Link className="btn ghost" href={`/notices?q=${encodeURIComponent(todo.company)}`}>
            See notice
          </Link>
        )}
        <button type="button" className="btn ghost mark-btn" aria-pressed={todo.done} onClick={() => onDone(!todo.done)}>
          {todo.done ? "✓ Done" : "Done"}
        </button>
      </div>
    </li>
  );
}

/** Forms and portals CDC asked students to fill, with their deadlines; ticking one off stops its reminders. */
export function TodoList({ todos, now }: { todos: Todo[]; now: string }) {
  const [done, setDone] = useState(() => new Set(todos.filter((t) => t.done).map((t) => t.key)));
  // One request per to-do at a time, in click order (as with job marks).
  const queue = useRef(new Map<string, Promise<unknown>>());
  const clicks = useRef(new Map<string, number>());
  const at = new Date(now).getTime();

  async function toggle(key: string, value: boolean) {
    const click = (clicks.current.get(key) ?? 0) + 1;
    clicks.current.set(key, click);
    const apply = (v: boolean) =>
      setDone((prev) => {
        const next = new Set(prev);
        if (v) next.add(key);
        else next.delete(key);
        return next;
      });
    apply(value);
    const send = () =>
      fetch("/api/actions/done", {
        method: value ? "PUT" : "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key }),
      }).then((res) => res.ok, () => false);
    const saved = (queue.current.get(key) ?? Promise.resolve()).then(send);
    queue.current.set(key, saved);
    if (!(await saved) && clicks.current.get(key) === click) apply(!value);
  }

  const shown = todos.map((t) => ({ ...t, done: done.has(t.key) }));
  const mine = shown.filter((t) => t.relevance && !t.done);
  const others = shown.filter((t) => !t.relevance && !t.done);
  const finished = shown.filter((t) => t.done);
  const row = (t: Todo) => <Row key={t.key} todo={t} now={at} onDone={(v) => toggle(t.key, v)} />;

  return (
    <section className="card" id="todo" aria-labelledby="todo-title">
      <div className="card-pad">
        <h2 id="todo-title">To do</h2>
        <p className="small muted card-note">Forms and portals from CDC&apos;s notices, with their deadlines.</p>
      </div>
      {mine.length ? (
        <ul className="list">{mine.map(row)}</ul>
      ) : (
        <p className="empty">Nothing to fill for companies you applied to or that ERP shows you.</p>
      )}
      {others.length > 0 && (
        <details className="card-pad more-todos">
          <summary>
            {others.length} more for other companies
          </summary>
          <ul className="list">{others.map(row)}</ul>
        </details>
      )}
      {finished.length > 0 && (
        <details className="card-pad more-todos">
          <summary>Done ({finished.length})</summary>
          <ul className="list">{finished.map(row)}</ul>
        </details>
      )}
    </section>
  );
}
