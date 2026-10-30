import { describe, expect, it } from "vitest";
import { formatDuration } from "./format";

const MIN = 1 / 60;

describe("formatDuration", () => {
  it("rounds once, so a nearly whole hour or day carries over instead of showing 60 min or 24 h", () => {
    expect(formatDuration(29 + 59.7 * MIN)).toBe("30 h");
    expect(formatDuration(4 * 24 + 23.8)).toBe("5 d");
    expect(formatDuration(59.7 * MIN)).toBe("1 h");
  });

  it("shows minutes under an hour, hours and minutes under two days, then days and hours", () => {
    expect(formatDuration(0.2 * MIN)).toBe("1 min");
    expect(formatDuration(25 * MIN)).toBe("25 min");
    expect(formatDuration(5 + 30 * MIN)).toBe("5 h 30 min");
    expect(formatDuration(47 + 59 * MIN)).toBe("47 h 59 min");
    expect(formatDuration(3 * 24 + 5)).toBe("3 d 5 h");
  });
});
