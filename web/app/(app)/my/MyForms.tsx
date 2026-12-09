"use client";

import type { Todo } from "@/lib/actions/todos";
import { FormRow } from "../FormRow";
import { useDoneMarks } from "../useDoneMarks";
import { useNow } from "../useNow";

export function MyForms({ forms, now: renderedAt }: { forms: (Todo & { shortlistPref?: boolean })[]; now: string }) {
  const now = useNow(renderedAt);
  const initialTicks = forms.flatMap((t) => (t.doneWhen ? [[t.key, t.doneWhen] as [string, string]] : []));
  const { done, toggle } = useDoneMarks(initialTicks);
  const open = forms.filter((t) => !done.has(t.key));
  const finished = forms.filter((t) => done.has(t.key));

  if (!forms.length) return null;

  return (
    <section className="card" id="forms" aria-labelledby="my-forms-heading">
      <div className="card-pad">
        <h2 id="my-forms-heading">Forms &amp; portals for your companies</h2>
        <p className="small muted card-note">Deadlines and preference forms matching companies you applied to or got shortlisted for.</p>
      </div>
      {open.length > 0 && (
        <ul className="list">
          {open.map((t) => (
            <FormRow key={t.key} todo={t} doneWhen={done.get(t.key)} now={now} onDone={(v) => toggle(t.key, v)} />
          ))}
        </ul>
      )}
      {finished.length > 0 && (
        <details className="card-pad more-todos" open={open.length === 0}>
          <summary>Ticked off ({finished.length})</summary>
          <ul className="list">
            {finished.map((t) => (
              <FormRow key={t.key} todo={t} doneWhen={done.get(t.key)} now={now} onDone={(v) => toggle(t.key, v)} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
