import type { NoticeRecord } from "@/lib/erp/notices";

export const COVERAGE_MIN_STORED = 100;
export const COVERAGE_MIN_RATIO = 0.9;
export const NEW_JOBS_CAP = 15;

/**
 * A genuine notices response is the whole board, so it must contain most notices we already
 * know. Fabricated or partial payloads fail. Skipped until the board has enough rows.
 */
export function checkNoticeCoverage(storedKeys: Set<string>, incoming: NoticeRecord[]): { ok: boolean; ratio: number } {
  if (storedKeys.size < COVERAGE_MIN_STORED) return { ok: true, ratio: 1 };
  const incomingKeys = new Set(incoming.map((n) => n.noticeKey));
  let present = 0;
  for (const key of storedKeys) if (incomingKeys.has(key)) present += 1;
  const ratio = present / storedKeys.size;
  return { ok: ratio >= COVERAGE_MIN_RATIO, ratio };
}

/**
 * A contributor may introduce at most `cap` never-seen jobs per 30 minutes with alerts;
 * the rest are stored unverified and silent until a second contributor sees them.
 */
export function limitNewJobs(
  newKeys: string[],
  recentNewByUser: number,
  cap = NEW_JOBS_CAP,
): { accepted: string[]; unverified: string[] } {
  const room = Math.max(0, cap - recentNewByUser);
  return { accepted: newKeys.slice(0, room), unverified: newKeys.slice(room) };
}
