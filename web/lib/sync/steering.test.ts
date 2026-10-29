import { describe, expect, it } from "vitest";
import { computeNextCheckinSec, effectiveFreshnessMin, isJobsDue, MAX_CHECKIN_SEC, MIN_CHECKIN_SEC } from "./steering";

describe("computeNextCheckinSec", () => {
  it("has a lone contributor check in once per freshness window", () => {
    expect(computeNextCheckinSec(0, 10, () => 0.5)).toBe(600);
    expect(computeNextCheckinSec(1, 10, () => 0.5)).toBe(600);
  });

  it("spreads five contributors so the network as a whole checks in about once per window", () => {
    expect(computeNextCheckinSec(5, 10, () => 0.5)).toBe(3000); // each every ~50 min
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

describe("effectiveFreshnessMin", () => {
  it("triples freshness between midnight and 07:00 IST", () => {
    expect(effectiveFreshnessMin(new Date("2026-10-29T20:00:00Z"), 10)).toBe(30); // 01:30 IST
    expect(effectiveFreshnessMin(new Date("2026-10-30T01:29:00Z"), 10)).toBe(30); // 06:59 IST
    expect(effectiveFreshnessMin(new Date("2026-10-30T01:30:00Z"), 10)).toBe(10); // 07:00 IST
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
