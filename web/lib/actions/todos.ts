import { sameCompanyName, type MatchJob } from "@/lib/schedule/match";
import type { NoticeAction } from "./extract";

/** A to-do as the home page shows it (plain data: it crosses to the browser). */
export type Todo = {
  key: string;
  company: string;
  kind: NoticeAction["kind"];
  url: string | null;
  host: string;
  deadline: string | null;
  /** "6 Nov, 8:00 pm" in IST, formatted here so the browser shows exactly what the server rendered. */
  due: string | null;
  extended: boolean;
  /** applied: a job they applied to there; shown: ERP shows them one of its jobs. */
  relevance: "applied" | "shown" | null;
  done: boolean;
};

const UNDATED_DAYS = 3; // a to-do without a deadline stays this long after its notice
const dueText = (d: Date) =>
  d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Open to-dos (deadline ahead, or no deadline and recent), soonest first, those without a deadline last. */
export function buildTodos(
  actions: NoticeAction[],
  jobs: Pick<MatchJob, "company" | "applied" | "mark" | "sighted">[],
  done: Set<string>,
  now: Date,
): Todo[] {
  const recent = now.getTime() - UNDATED_DAYS * 24 * 60 * 60 * 1000;
  return actions
    .filter((a) => (a.deadline ? a.deadline > now : (a.postedAt?.getTime() ?? 0) > recent))
    .sort((a, b) => (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity))
    .map((a) => {
      const there = jobs.filter((j) => j.mark !== "not_interested" && sameCompanyName(a.company, j.company));
      const relevance = there.some((j) => j.applied || j.mark === "applied") ? "applied" : there.some((j) => j.sighted) ? "shown" : null;
      return {
        key: a.key,
        company: a.company,
        kind: a.kind,
        url: a.url,
        host: a.host,
        deadline: a.deadline?.toISOString() ?? null,
        due: a.deadline ? dueText(a.deadline) : null,
        extended: a.extended,
        relevance,
        done: done.has(a.key),
      };
    });
}
