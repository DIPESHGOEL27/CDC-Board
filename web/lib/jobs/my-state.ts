// Where a job stands for the student, in one word on the board: what they did, or why there's nothing to do.

import type { JobMark } from "@/lib/db/schema";
import type { JobStatus } from "@/lib/board";

/**
 * Whether ERP shows the student this job: yes once their extension saw it (or they starred it); no once their
 * extension read ERP's job list after the job appeared and it wasn't there; unknown otherwise (no extension yet, or a
 * job newer than their last read).
 */
export function forMe(
  job: { sighted: boolean; starred: boolean; firstSeenAt: Date },
  myLastJobsRead: Date | null,
): boolean | null {
  if (job.sighted || job.starred) return true;
  if (myLastJobsRead && job.firstSeenAt < myLastJobsRead) return false;
  return null;
}

/**
 * applied: on ERP or marked here; not_interested: marked; not_for_you: ERP doesn't show it to them; not_applied:
 * closed without an application; to_act: open or upcoming, theirs to apply to.
 */
export type MyJobState = "applied" | "not_interested" | "not_for_you" | "not_applied" | "to_act";

type JobLike = { applied: boolean; mark: JobMark | null; status: JobStatus; forMe: boolean | null };

export function myJobState(job: JobLike): MyJobState {
  if (job.applied || job.mark === "applied") return "applied";
  if (job.mark === "not_interested") return "not_interested";
  if (job.forMe === false) return "not_for_you";
  // Only the extension tells the board what a student applied to on ERP; without it, a closed job stays theirs to mark.
  if (job.status === "closed" && job.forMe !== null) return "not_applied";
  return "to_act";
}

/** The applied / not interested buttons: where there's something to decide, or to undo the student's own mark. */
export const canMark = (job: JobLike) => !job.applied && (job.mark !== null || myJobState(job) === "to_act");

export const STATE_CHIP: Record<MyJobState, { label: string; tone: string } | null> = {
  applied: { label: "Applied", tone: "open" },
  not_interested: { label: "Not interested", tone: "closed" },
  not_for_you: { label: "Not open to you", tone: "closed" },
  not_applied: { label: "Not applied", tone: "closed" },
  to_act: null,
};
