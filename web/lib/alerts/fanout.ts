import type { PushPrefs } from "@/lib/db/schema";
import type { IngestEvent } from "@/lib/sync/ingest";

export type Sub = { id: number; userId: string; prefs: PushPrefs; kind: "web" | "extension" };
/** urgent: a room or a deadline, sent at high urgency so an idle phone shows it at once. */
export type PushMessage = { subId: number; title: string; body: string; url: string; urgent?: boolean };

export const MAX_PER_INGEST = 5;
export const MAX_PER_HOUR = 20;
const INR_PER_LPA = 100_000;

const isJobEvent = (type: string) => type === "job.new" || type === "job.window_changed";
const isDeadline = (type: string) => type.startsWith("deadline.");

function passesFilters(event: IngestEvent, prefs: PushPrefs): boolean {
  const company = (event.meta.company ?? "").toLowerCase();
  if (prefs.companyContains && !company.includes(prefs.companyContains.toLowerCase())) return false;
  if (event.type === "notice.new" && prefs.noticeTypes.length) {
    return prefs.noticeTypes.includes(event.meta.noticeType ?? "");
  }
  if (isJobEvent(event.type) && prefs.minCtcLpa != null) {
    if (event.meta.currency !== "INR" || event.meta.ctc == null) return false;
    return event.meta.ctc / INR_PER_LPA >= prefs.minCtcLpa;
  }
  return true;
}

function wants(event: IngestEvent, sub: Sub, sighted: Set<string>, starred: Set<string>, done: Set<string>): boolean {
  const { prefs } = sub;
  // Alerts come from the CDC Board app only; extensions up to 3.8 subscribed too and piled alerts up on wake.
  if (sub.kind === "extension") return false;
  const relevant = sighted.has(event.refKey) || starred.has(event.refKey);
  if (event.type === "notice.new") return prefs.types.includes("notice.new") && passesFilters(event, prefs);
  // Nothing more about a job the student marked applied or not interested.
  if (done.has(event.refKey)) return false;
  if (isDeadline(event.type)) return prefs.types.includes("deadline") && relevant;
  if (isJobEvent(event.type)) {
    if (!prefs.types.includes(event.type)) return false;
    if (prefs.jobsScope === "eligible") return relevant;
    return passesFilters(event, prefs);
  }
  return false;
}

function urlFor(event: IngestEvent): string {
  if (event.type === "notice.new") return "/notices";
  if (event.refKey.startsWith("form:")) return "/#todo"; // a form or portal: the to-do list on the home page
  return `/jobs?job=${encodeURIComponent(event.refKey)}`;
}

function summary(subId: number, n: number): PushMessage {
  return {
    subId,
    title: "CDC board updated",
    body: `${n} new update${n === 1 ? "" : "s"} on the CDC board`,
    url: "/",
  };
}

/**
 * Decides who gets which push (spec §10) with a per-recipient circuit breaker:
 * ≤ 5 per ingest and ≤ 20 per rolling hour, otherwise one summary push.
 */
export function planFanout(
  events: IngestEvent[],
  subs: Sub[],
  eligibility: Map<string, Set<string>>,
  stars: Map<string, Set<string>>,
  sentLastHour: Map<number, number>,
  summaryOnly: boolean,
  marked: Map<string, Set<string>> = new Map(),
): PushMessage[] {
  const messages: PushMessage[] = [];
  const none = new Set<string>();

  for (const sub of subs) {
    const sentSoFar = sentLastHour.get(sub.id) ?? 0;
    if (sentSoFar >= MAX_PER_HOUR) continue;

    const sighted = eligibility.get(sub.userId) ?? none;
    const starred = stars.get(sub.userId) ?? none;
    const done = marked.get(sub.userId) ?? none;
    const matched = events.filter((e) => wants(e, sub, sighted, starred, done));
    if (!matched.length) continue;

    if (summaryOnly || matched.length > MAX_PER_INGEST || sentSoFar + matched.length > MAX_PER_HOUR) {
      messages.push(summary(sub.id, matched.length));
      continue;
    }
    for (const e of matched) {
      messages.push({ subId: sub.id, title: e.title, body: e.body, url: urlFor(e), urgent: isDeadline(e.type) });
    }
  }
  return messages;
}
