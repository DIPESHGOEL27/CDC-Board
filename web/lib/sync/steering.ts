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

/** Window for counting active contributors; longer than the max interval so slow checkers still count. */
export const ACTIVE_WINDOW_MIN = 24 * 60;

/**
 * Each of N active contributors checks in every N × freshness, so the network as a whole checks in
 * about once per freshness window (clamped to [5 min, 6 h], jittered ±30%).
 * @param activeContributors distinct contributors with an ERP session seen in the last ACTIVE_WINDOW_MIN
 */
export function computeNextCheckinSec(activeContributors: number, freshnessMin: number, rand: () => number): number {
  const perClient = freshnessMin * 60 * Math.max(1, activeContributors);
  const jittered = perClient * (0.7 + 0.6 * rand());
  return Math.round(Math.min(MAX_CHECKIN_SEC, Math.max(MIN_CHECKIN_SEC, jittered)));
}

/** A contributor's own job list is due at most once per two freshness windows. */
export function isJobsDue(state: { jobsLastUploadAt: Date | null } | null, now: Date, freshnessMin: number): boolean {
  if (!state?.jobsLastUploadAt) return true;
  return now.getTime() - state.jobsLastUploadAt.getTime() >= 2 * freshnessMin * 60_000;
}
