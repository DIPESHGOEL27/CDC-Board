import { describe, expect, it } from "vitest";
import { parseIstDateTime } from "./time";

describe("parseIstDateTime", () => {
  it("parses the notice format DD-MM-YYYY HH:MM as IST", () => {
    expect(parseIstDateTime("27-07-2025 13:48")?.toISOString()).toBe("2025-07-27T08:18:00.000Z");
  });

  it("parses the job grid format YYYY-MM-DD HH:MM as IST, crossing midnight UTC correctly", () => {
    expect(parseIstDateTime("2026-10-29 23:59")?.toISOString()).toBe("2026-10-29T18:29:00.000Z");
  });

  it("returns null for text that is not a date", () => {
    expect(parseIstDateTime("garbage")).toBeNull();
    expect(parseIstDateTime("")).toBeNull();
  });

  it("returns null for impossible calendar dates instead of rolling over", () => {
    expect(parseIstDateTime("31-02-2026 10:00")).toBeNull();
    expect(parseIstDateTime("2026-13-01 10:00")).toBeNull();
  });
});
