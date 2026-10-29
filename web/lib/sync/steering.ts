// Server-steered check-in pacing (spec §6.4): the *global* check-in rate stays near one per
// freshness window no matter how many contributors are online, which keeps ERP load,
// Vercel invocations and Neon compute flat as installs grow.

export const MIN_CHECKIN_SEC = 300;
export const MAX_CHECKIN_SEC = 21_600;
const NIGHT_MULTIPLIER = 3;
const IST_OFFSET_MIN = 330;

export function freshnessFromEnv(): number {
  const value = Number(process.env.FRESHNESS_MINUTES ?? "10");
  return Number.isFinite(value) && value > 0 ? value : 10;
}

/** Base freshness by day; three times longer between 00:00 and 07:00 IST. */
export function effectiveFreshnessMin(now: Date, base: number): number {
  const istMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MIN) % 1440;
  return istMinutes < 7 * 60 ? base * NIGHT_MULTIPLIER : base;
}

/**
 * @param recentCheckins distinct contributors who checked in within the last `windowMin` minutes
 */
export function computeNextCheckinSec(
  recentCheckins: number,
  windowMin: number,
  freshnessMin: number,
  rand: () => number,
): number {
  const targetPerWindow = Math.max(windowMin / freshnessMin, 1);
  const perClient = freshnessMin * 60 * Math.max(1, recentCheckins / targetPerWindow);
  const jittered = perClient * (0.7 + 0.6 * rand());
  return Math.round(Math.min(MAX_CHECKIN_SEC, Math.max(MIN_CHECKIN_SEC, jittered)));
}

/** A contributor's own job list is due at most once per two freshness windows. */
export function isJobsDue(state: { jobsLastUploadAt: Date | null } | null, now: Date, freshnessMin: number): boolean {
  if (!state?.jobsLastUploadAt) return true;
  return now.getTime() - state.jobsLastUploadAt.getTime() >= 2 * freshnessMin * 60_000;
}
