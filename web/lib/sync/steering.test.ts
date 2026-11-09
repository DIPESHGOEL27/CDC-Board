import { describe, expect, it } from "vitest";
import {
  BOOST_FRESHNESS_MIN,
  capForNextBoost,
  computeNextCheckinSec,
  effectiveFreshnessMin,
  isJobsDue,
  isOnline,
  MAX_CHECKIN_SEC,
  MIN_CHECKIN_SEC,
} from "./steering";

describe("computeNextCheckinSec", () => {
  it("has a lone contributor check in once per freshness window", () => {
    expect(computeNextCheckinSec(0, 10, () => 0.5)).toBe(600);
    expect(computeNextCheckinSec(1, 10, () => 0.5)).toBe(600);
  });

  it("spreads five contributors so the network as a whole checks in about once per window", () => {
    expect(computeNextCheckinSec(5, 10, () => 0.5)).toBe(3000); // each every ~50 min
  });

  it("checks in every couple of minutes around a test", () => {
    expect(computeNextCheckinSec(1, BOOST_FRESHNESS_MIN, () => 0.5)).toBe(120);
  });

  it("always stays within the clamp, whatever the jitter", () => {
    for (const active of [0, 1, 10, 100, 10_000]) {
      for (const r of [0, 0.5, 0.999]) {
        const s = computeNextCheckinSec(active, 10, () => r);
        expect(s).toBeGreaterThanOrEqual(MIN_CHECKIN_SEC);
        expect(s).toBeLessThanOrEqual(MAX_CHECKIN_SEC);
      }
    }
    expect(computeNextCheckinSec(500, 10, () => 0.5)).toBe(MAX_CHECKIN_SEC);
  });
});

describe("isOnline", () => {
  const now = new Date("2026-11-09T06:00:00Z");
  const min = (m: number) => new Date(now.getTime() + m * 60_000);
  it("counts a contributor until their next check-in is due, plus a little grace", () => {
    // Told to come back in an hour, they're online for that hour even with many others around.
    expect(isOnline(min(45), now)).toBe(true);
    expect(isOnline(min(-5), now)).toBe(true);
    expect(isOnline(min(-20), now)).toBe(false); // missed it: laptop shut
    expect(isOnline(null, now)).toBe(false);
  });
});

describe("capForNextBoost", () => {
  const now = new Date("2026-11-09T12:00:00Z");
  const at = (min: number) => new Date(now.getTime() + min * 60_000);
  it("brings a contributor back when the next test's boost begins, spread over a minute", () => {
    // A test at +150 min boosts from +60 min: a wait of 3 hours is cut to about an hour.
    const sec = capForNextBoost(3 * 3600, now, [at(150)], () => 0.5);
    expect(sec).toBe(60 * 60 + 30);
    expect(capForNextBoost(600, now, [at(150)], () => 0.5)).toBe(600);
    expect(capForNextBoost(3 * 3600, now, [at(-200)], () => 0.5)).toBe(3 * 3600);
  });
});

describe("effectiveFreshnessMin", () => {
  it("triples freshness between midnight and 07:00 IST", () => {
    expect(effectiveFreshnessMin(new Date("2026-10-29T20:00:00Z"), 10)).toBe(30); // 01:30 IST
    expect(effectiveFreshnessMin(new Date("2026-10-30T01:29:00Z"), 10)).toBe(30); // 06:59 IST
    expect(effectiveFreshnessMin(new Date("2026-10-30T01:30:00Z"), 10)).toBe(10); // 07:00 IST
  });

  it("checks every couple of minutes from 90 minutes before a test to an hour after it starts, night or day", () => {
    // Room lists come out shortly before a test; late tests (00:30) are when the night slowdown hurt most.
    const now = new Date("2026-11-07T18:00:00Z"); // 23:30 IST
    const at = (min: number) => new Date(now.getTime() + min * 60_000);
    expect(effectiveFreshnessMin(now, 10, [at(60)])).toBe(BOOST_FRESHNESS_MIN);
    expect(effectiveFreshnessMin(now, 10, [at(-45)])).toBe(BOOST_FRESHNESS_MIN);
    expect(effectiveFreshnessMin(new Date("2026-10-29T20:00:00Z"), 10, [new Date("2026-10-29T20:30:00Z")])).toBe(
      BOOST_FRESHNESS_MIN,
    );
    expect(effectiveFreshnessMin(now, 10, [at(120)])).toBe(10);
    expect(effectiveFreshnessMin(now, 10, [at(-90)])).toBe(10);
  });
});

describe("isJobsDue", () => {
  const now = new Date("2026-10-30T06:00:00Z");
  it("is due for a first upload and after two freshness windows", () => {
    expect(isJobsDue(null, now, 10)).toBe(true);
    expect(isJobsDue({ jobsLastUploadAt: new Date(now.getTime() - 19 * 60_000) }, now, 10)).toBe(false);
    expect(isJobsDue({ jobsLastUploadAt: new Date(now.getTime() - 20 * 60_000) }, now, 10)).toBe(true);
  });
});
