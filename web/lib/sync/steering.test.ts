import { describe, expect, it } from "vitest";
import { computeNextCheckinSec, effectiveFreshnessMin, isJobsDue, MAX_CHECKIN_SEC, MIN_CHECKIN_SEC } from "./steering";

describe("computeNextCheckinSec", () => {
  it("checks in about once per freshness window when the network is quiet", () => {
    expect(computeNextCheckinSec(0, 60, 10, () => 0.5)).toBe(600);
  });

  it("spreads contributors out as more of them are online", () => {
    expect(computeNextCheckinSec(600, 60, 10, () => 0.5)).toBeGreaterThan(3000);
  });

  it("always stays within the clamp, whatever the jitter", () => {
    for (const recent of [0, 1, 10, 100, 10_000]) {
      for (const r of [0, 0.5, 0.999]) {
        const s = computeNextCheckinSec(recent, 60, 10, () => r);
        expect(s).toBeGreaterThanOrEqual(MIN_CHECKIN_SEC);
        expect(s).toBeLessThanOrEqual(MAX_CHECKIN_SEC);
      }
    }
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
