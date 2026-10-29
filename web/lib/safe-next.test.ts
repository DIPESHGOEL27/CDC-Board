import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps same-site relative paths", () => {
    expect(safeNext("/jobs?job=2026-2027-171-3")).toBe("/jobs?job=2026-2027-171-3");
  });

  it("falls back to / for anything that could leave the site", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil.com", "/a\nb", "/\tx", undefined, ["/a"]]) {
      expect(safeNext(bad as string | string[] | undefined)).toBe("/");
    }
  });
});
