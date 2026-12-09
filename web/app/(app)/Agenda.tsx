"use client";

import Link from "next/link";
import type { Todo } from "@/lib/actions/todos";
import { formatDuration } from "@/lib/format";
import type { Agenda as AgendaData, AgendaCv, AgendaForm, AgendaRoom, AgendaSession, AgendaShortlist } from "@/lib/home/agenda";
import { FormActions, FormRow, FormWhere, formLabel, formWhat } from "./FormRow";
import { TestLinkPrompt } from "./TestLinkPrompt";
import { useDoneMarks } from "./useDoneMarks";
import { useNow } from "./useNow";

const HOUR_MS = 3_600_000;
const URGENT_HOURS = 6;

function Countdown({ until, now, quiet }: { until: string; now: number; quiet?: boolean }) {
  const left = (new Date(until).getTime() - now) / HOUR_MS;
  if (left <= 0) return <span className="badge closed">Closed</span>;
  const tone = quiet ? "closed" : left <= URGENT_HOURS ? "urgent" : "open";
  return <span className={`badge countdown ${tone}`}>{formatDuration(left)} left</span>;
}

/** The student's room; room "" is a test shortlist that names no rooms, so they're on it with the room to come. */
function Room({ room }: { room: string }) {
  if (!room) {
    return (
      <div className="agenda-room">
        <span className="small muted">You&apos;re on the</span>
        <span className="room-no shortlisted">Shortlist</span>
      </div>
    );
  }
  return (
    <div className="agenda-room">
      <span className="small muted">Your room</span>
      <span className="room-no">{room}</span>
    </div>
  );
}

function SessionItem({ item, now }: { item: AgendaSession; now: number }) {
  const live = new Date(item.startsAt).getTime() <= now && now < new Date(item.endsAt).getTime();
  return (
    <li className="agenda-item mine">
      <span className="agenda-time">{item.time}</span>
      <div className="agenda-main">
        <span>
          <span className={`badge ${item.type === "test" ? "upcoming" : "source"}`}>{item.type === "test" ? "Test" : "PPT"}</span>{" "}
          <span className="company">{item.company}</span>
          {item.profile && <span className="muted"> · {item.profile}</span>}
          {item.note && <span className="muted"> · {item.note}</span>}
        </span>
        <span className="small muted">{live ? <b className="live">On now</b> : "You applied"}</span>
        {item.link && <TestLinkPrompt testKey={item.link.key} report={item.link.report} formUrl={item.link.formUrl} />}
      </div>
      {item.room && <Room room={item.room.room} />}
      {!item.room && item.notListed !== null && (
        <div className="agenda-room not-listed">
          <span className="room-no">Not on the {item.notListedFrom ?? "room list"}</span>
          <span className="small muted">
            CDC&apos;s list has {item.notListed} students. Check the PDF on ERP.
          </span>
        </div>
      )}
    </li>
  );
}

function ShortlistItem({ item }: { item: AgendaShortlist }) {
  return (
    <li className="agenda-item mine">
      <span className="agenda-time">{item.time}</span>
      <div className="agenda-main">
        <span>
          <span className="badge open">Interview</span> <span className="company">{item.company}</span>
          {item.role && <span className="muted"> · {item.role}</span>}
        </span>
        <span className="small muted">You&apos;re on the interview shortlist</span>
      </div>
      <div className="agenda-room">
        <span className="room-no shortlisted">Shortlisted</span>
      </div>
    </li>
  );
}

function RoomItem({ item }: { item: AgendaRoom }) {
  return (
    <li className="agenda-item mine">
      <span className="agenda-time">{item.time}</span>
      <div className="agenda-main">
        <span>
          <span className="badge upcoming">{item.room ? "Room" : "Shortlist"}</span> <span className="company">{item.what}</span>
        </span>
        {item.where && <span className="small muted">{item.where}</span>}
      </div>
      <Room room={item.room} />
    </li>
  );
}

function CvItem({ item, now }: { item: AgendaCv; now: number }) {
  return (
    <li className="agenda-item">
      <span className="agenda-time">{item.time}</span>
      <div className="agenda-main">
        <span>
          <span className="badge source">CV</span> <span className="company">{item.company}</span>
          <span className="muted"> · {item.profile}</span>
        </span>
        <span className="small">
          <Countdown until={item.closesAt} now={now} /> <span className="muted">CV submission closes · {item.ctc}</span>
        </span>
      </div>
      <div className="todo-actions">
        <Link prefetch={false} className="btn ghost" href={`/jobs?job=${encodeURIComponent(item.jobKey)}`}>
          View job
        </Link>
      </div>
    </li>
  );
}

function FormItem({ item, now, doneWhen, onDone }: { item: AgendaForm; now: number; doneWhen?: string; onDone: (done: boolean) => void }) {
  const { todo } = item;
  const done = doneWhen !== undefined;
  return (
    <li className={`agenda-item form-item${done ? " is-done" : ""}`}>
      <span className="agenda-time">{item.time}</span>
      <div className="agenda-main">
        <span>
          <span className="badge source">{todo.kind === "form" ? "Form" : "Portal"}</span> <span className="company">{todo.company}</span>
          {todo.extended && <span className="badge source extended">Extended</span>}
        </span>
        <span className="small muted">
          {formWhat(todo)} · <FormWhere todo={todo} />
        </span>
        <span className="small">
          {done ? <span className="done-when">✓ Ticked off {doneWhen}</span> : <Countdown until={todo.deadline as string} now={now} />}
        </span>
      </div>
      <FormActions todo={todo} done={done} onDone={onDone} label={formLabel(todo, true)} />
    </li>
  );
}

const initialTicks = (agenda: AgendaData): [string, string][] => {
  const all: Todo[] = [
    ...agenda.days.flatMap((d) => d.items.flatMap((i) => (i.kind === "form" ? [i.todo] : []))),
    ...agenda.later,
    ...agenda.others,
    ...agenda.done,
  ];
  return all.flatMap((t) => (t.doneWhen ? [[t.key, t.doneWhen] as [string, string]] : []));
};

/**
 * The home page's "Coming up": the next three days by day: the student's tests and talks (with their room), forms and
 * portals closing, and CV submissions closing for jobs they haven't applied to. A ticked form stays where it is, struck
 * through, so a slip can be undone there.
 */
export function Agenda({ agenda, now: renderedAt, hasRoll }: { agenda: AgendaData; now: string; hasRoll: boolean }) {
  const now = useNow(renderedAt);
  const { done, toggle } = useDoneMarks(initialTicks(agenda));
  const hasTests = agenda.days.some((d) => d.items.some((i) => i.kind === "session" && i.type === "test"));
  const row = (t: Todo) => <FormRow key={t.key} todo={t} doneWhen={done.get(t.key)} now={now} onDone={(v) => toggle(t.key, v)} />;

  return (
    // id="todo": form reminders on phones open here.
    <section className="card agenda" id="todo" aria-labelledby="agenda-title">
      <div className="card-pad">
        <h2 id="agenda-title">Coming up</h2>
        <p className="small muted card-note">Your tests, form deadlines and CV deadlines for the next three days.</p>
      </div>

      {agenda.days.length ? (
        agenda.days.map((d) => (
          <section key={d.day} aria-labelledby={`agenda-${d.day}`}>
            <h3 className="agenda-day" id={`agenda-${d.day}`}>
              {d.label}
            </h3>
            <ul className="list">
              {d.items.map((item) => {
                if (item.kind === "shortlist") return <ShortlistItem key={`sl-${item.key}`} item={item} />;
                if (item.kind === "session") return <SessionItem key={`s-${item.key}`} item={item} now={now} />;
                if (item.kind === "room") return <RoomItem key={`r-${item.key}`} item={item} />;
                if (item.kind === "cv") return <CvItem key={`c-${item.key}`} item={item} now={now} />;
                return <FormItem key={`f-${item.key}`} item={item} now={now} doneWhen={done.get(item.key)} onDone={(v) => toggle(item.key, v)} />;
              })}
            </ul>
          </section>
        ))
      ) : (
        <p className="empty">Nothing due from you in the next three days.</p>
      )}

      {hasTests && !hasRoll && (
        <p className="card-pad small muted agenda-hint">
          <Link prefetch={false} href="/alerts#rooms-title">Save your roll number</Link> to see your test room here, and get it on your phone
          when CDC posts the room list.
        </p>
      )}
      {agenda.later.length > 0 && (
        <details className="card-pad more-todos">
          <summary>Later or without a deadline ({agenda.later.length})</summary>
          <ul className="list">{agenda.later.map(row)}</ul>
        </details>
      )}
      {agenda.others.length > 0 && (
        <details className="card-pad more-todos">
          <summary>{agenda.others.length} forms for other companies</summary>
          <ul className="list">{agenda.others.map(row)}</ul>
        </details>
      )}
      {agenda.done.length > 0 && (
        <details className="card-pad more-todos">
          <summary>Forms you ticked off ({agenda.done.length})</summary>
          <ul className="list">{agenda.done.map(row)}</ul>
        </details>
      )}
      <div className="card-pad agenda-links">
        <Link prefetch={false} href="/my">My hub</Link>
        <Link prefetch={false} href="/schedule">Schedule</Link>
        <Link prefetch={false} href="/jobs">All jobs</Link>
      </div>
    </section>
  );
}
