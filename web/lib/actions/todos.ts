import { sameCompanyName, type MatchJob } from "@/lib/schedule/match";
import type { NoticeAction } from "./extract";

/** A to-do as the home page and job checklists show it (plain data: it crosses to the browser). */
export type Todo = {
  key: string;
  company: string;
  kind: NoticeAction["kind"];
  url: string | null;
  /** A second student confirmed the notice the link came from. */
  confirmed: boolean;
  host: string;
  deadline: string | null;
  /** "6 Nov, 8:00 pm" in IST, formatted here so the browser shows exactly what the server rendered. */
  due: string | null;
  extended: boolean;
  /** Only for students whose test or registration link didn't arrive (lib/actions/extract.ts). */
  onlyIfNoLink: boolean;
  /** applied: a job they applied to there; shown: ERP shows them one of its jobs. */
  relevance: "applied" | "shown" | null;
  done: boolean;
  /** When the student ticked it off, in IST, so they don't fill it twice. */
  doneWhen: string | null;
  /** The day CDC first posted it ("4 Nov"), which tells apart forms that look alike. */
  posted: string | null;
  postedAt: string | null;
};

/** done: ticked off; open: before its deadline; missed: closed without a tick; undated: the notice gave no deadline. */
export type FormState = "done" | "open" | "missed" | "undated";

type TodoJob = Pick<MatchJob, "jobKey" | "company" | "applied" | "mark" | "sighted">;

const UNDATED_MS = 3 * 24 * 60 * 60 * 1000; // a to-do without a deadline stays this long after its notice
const istText = (d: Date) =>
  d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const istDay = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const byDeadline = (a: NoticeAction, b: NoticeAction) =>
  (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity);

function toTodo(a: NoticeAction, relevance: Todo["relevance"], doneAt: Date | undefined): Todo {
  return {
    key: a.key,
    company: a.company,
    kind: a.kind,
    url: a.url,
    confirmed: a.confirmed,
    host: a.host,
    deadline: a.deadline?.toISOString() ?? null,
    due: a.deadline ? istText(a.deadline) : null,
    extended: a.extended,
    onlyIfNoLink: a.onlyIfNoLink,
    relevance,
    done: doneAt !== undefined,
    doneWhen: doneAt ? istText(doneAt) : null,
    posted: a.postedAt ? istDay(a.postedAt) : null,
    postedAt: a.postedAt?.toISOString() ?? null,
  };
}

const stillOpen = (deadline: number | null, postedAt: number | null, now: number) =>
  deadline != null ? deadline > now : (postedAt ?? 0) > now - UNDATED_MS;

export function formState(todo: Pick<Todo, "deadline">, done: boolean, now: number): FormState {
  if (done) return "done";
  if (!todo.deadline) return "undated";
  return new Date(todo.deadline).getTime() > now ? "open" : "missed";
}

/**
 * Still to fill: not ticked, and before its deadline (or, without one, within days of its notice). A form for missing
 * test links is for the few it concerns, so it never counts.
 */
export function isToFill(todo: Pick<Todo, "deadline" | "postedAt"> & { onlyIfNoLink?: boolean }, done: boolean, now: number): boolean {
  const time = (iso: string | null) => (iso ? new Date(iso).getTime() : null);
  return !todo.onlyIfNoLink && !done && stillOpen(time(todo.deadline), time(todo.postedAt), now);
}

/**
 * Open to-dos (deadline ahead, or no deadline and recent), soonest first, those without a deadline last. Forms for
 * missing test links aren't everyone's to-do: the test's "Got your link?" prompt offers them.
 */
export function buildTodos(actions: NoticeAction[], jobs: TodoJob[], done: Map<string, Date>, now: Date): Todo[] {
  return actions
    .filter((a) => !a.onlyIfNoLink)
    .filter((a) => stillOpen(a.deadline?.getTime() ?? null, a.postedAt?.getTime() ?? null, now.getTime()))
    .sort(byDeadline)
    .map((a) => {
      const there = jobs.filter((j) => j.mark !== "not_interested" && sameCompanyName(a.company, j.company));
      const relevance = there.some((j) => j.applied || j.mark === "applied") ? "applied" : there.some((j) => j.sighted) ? "shown" : null;
      return toTodo(a, relevance, done.get(a.key));
    });
}

/**
 * Each job's checklist: every form and portal CDC asked for at its company, closed ones included (so a missed one
 * shows), soonest deadline first. Jobs without any are left out.
 */
export function buildChecklists(
  actions: NoticeAction[],
  jobs: Pick<TodoJob, "jobKey" | "company">[],
  done: Map<string, Date>,
): Record<string, Todo[]> {
  const sorted = [...actions].sort(byDeadline);
  const lists: Record<string, Todo[]> = {};
  for (const job of jobs) {
    const mine = sorted.filter((a) => sameCompanyName(a.company, job.company));
    if (mine.length) lists[job.jobKey] = mine.map((a) => toTodo(a, null, done.get(a.key)));
  }
  return lists;
}
