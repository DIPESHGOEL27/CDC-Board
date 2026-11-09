// Server-steered check-in pacing (spec §6.4): the *global* check-in rate stays near one per
// freshness window no matter how many contributors are online, which keeps ERP load,
// Vercel invocations and Neon compute flat as installs grow.

export const MIN_CHECKIN_SEC = 120;
export const MAX_CHECKIN_SEC = 21_600;
/** Around a test, the board checks every couple of minutes: CDC posts room lists shortly before it. */
export const BOOST_FRESHNESS_MIN = 2;
const BOOST_BEFORE_MIN = 90;
const BOOST_AFTER_MIN = 60;
const NIGHT_MULTIPLIER = 3;
const IST_OFFSET_MIN = 330;

export function freshnessFromEnv(): number {
  const value = Number(process.env.FRESHNESS_MINUTES ?? "10");
  return Number.isFinite(value) && value > 0 ? value : 10;
}

/**
 * Base freshness by day; three times longer between 00:00 and 07:00 IST. From 90 minutes before a scheduled test
 * until an hour after it starts, every couple of minutes, night or day: that's when its room list comes out.
 */
export function effectiveFreshnessMin(now: Date, base: number, testStarts: Date[] = []): number {
  const t = now.getTime();
  const nearTest = testStarts.some(
    (start) => start.getTime() - t <= BOOST_BEFORE_MIN * 60_000 && t - start.getTime() <= BOOST_AFTER_MIN * 60_000,
  );
  if (nearTest) return BOOST_FRESHNESS_MIN;
  const istMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MIN) % 1440;
  return istMinutes < 7 * 60 ? base * NIGHT_MULTIPLIER : base;
}

/** How late a contributor can be for their next check-in and still count as online (alarm and network delays). */
const ONLINE_GRACE_MS = 10 * 60_000;

/**
 * Online: due back for their next check-in (with an ERP session) no more than a few minutes ago. Counting everyone seen
 * in the last day, as before, told one open laptop to wait as if a dozen were (an hour or more between checks).
 */
export function isOnline(nextCheckinAt: Date | null, now: Date): boolean {
  return nextCheckinAt !== null && now.getTime() - nextCheckinAt.getTime() <= ONLINE_GRACE_MS;
}

/**
 * A wait that would run past the start of the next test's boost ends there instead (spread over a minute), so the
 * board checks every couple of minutes for the whole 90 minutes before the test.
 */
export function capForNextBoost(sec: number, now: Date, testStarts: Date[], rand: () => number): number {
  const t = now.getTime();
  const boosts = testStarts.map((s) => s.getTime() - BOOST_BEFORE_MIN * 60_000).filter((b) => b > t);
  if (!boosts.length) return sec;
  const untilBoost = (Math.min(...boosts) - t) / 1000;
  return sec > untilBoost ? Math.round(untilBoost + rand() * 60) : sec;
}

/**
 * Each of N online contributors checks in every N × freshness, so the network as a whole checks in
 * about once per freshness window (clamped to [2 min, 6 h], jittered ±30%).
 * @param activeContributors contributors online (isOnline), this one included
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
