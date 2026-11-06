"use client";

import type { Todo } from "@/lib/actions/todos";
import { FormRow } from "./FormRow";
import { useDoneMarks } from "./useDoneMarks";
import { useNow } from "./useNow";

/** Forms and portals CDC asked students to fill, with their deadlines; ticking one off stops its reminders. */
export function TodoList({ todos, now }: { todos: Todo[]; now: string }) {
  const { done, toggle } = useDoneMarks(todos.flatMap((t) => (t.doneWhen ? [[t.key, t.doneWhen] as [string, string]] : [])));
  const at = useNow(now);

  const mine = todos.filter((t) => t.relevance && !done.has(t.key));
  const others = todos.filter((t) => !t.relevance && !done.has(t.key));
  const finished = todos.filter((t) => done.has(t.key));
  const row = (t: Todo) => <FormRow key={t.key} todo={t} doneWhen={done.get(t.key)} now={at} onDone={(v) => toggle(t.key, v)} />;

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
          <summary>{others.length} more for other companies</summary>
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
