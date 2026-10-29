import { describe, expect, it } from "vitest";
import { isAllowedEmail } from "./auth";

describe("isAllowedEmail", () => {
  it("accepts a verified kgpian address, case-insensitively", () => {
    expect(isAllowedEmail("a@kgpian.iitkgp.ac.in", true)).toBe(true);
    expect(isAllowedEmail("A.B@KGPIAN.IITKGP.AC.IN", true)).toBe(true);
  });

  it("rejects other domains, unverified emails and look-alike domains", () => {
    expect(isAllowedEmail("a@gmail.com", true)).toBe(false);
    expect(isAllowedEmail("a@kgpian.iitkgp.ac.in", false)).toBe(false);
    expect(isAllowedEmail("a@kgpian.iitkgp.ac.in.evil.com", true)).toBe(false);
    expect(isAllowedEmail("a@evil.com@kgpian.iitkgp.ac.in", true)).toBe(false);
    expect(isAllowedEmail("@kgpian.iitkgp.ac.in", true)).toBe(false);
    expect(isAllowedEmail(null, true)).toBe(false);
  });
});
